-- Pronunciation assessment: results, consent, daily quota, rewarded ads and monthly budget
-- (PRD 5, 7.2-7.7, 11.3-11.4). Audio itself is never stored (D-13).
begin;

-- ---------------------------------------------------------------------------
-- Settings and usage ledger additions
-- ---------------------------------------------------------------------------
alter table public.speech_settings
  add column if not exists reward_token_ttl_minutes smallint not null default 30
    check (reward_token_ttl_minutes between 1 and 1440),
  -- A reservation older than this is treated as an unknown call (the function died mid-request).
  add column if not exists stale_reservation_seconds integer not null default 120
    check (stale_reservation_seconds between 30 and 3600);

-- One usage row per Azure call. A retry with the same client request_id is a new call (R-100).
alter table public.speech_api_usage
  add column if not exists client_request_id uuid;

create index if not exists speech_api_usage_user_day_idx
  on public.speech_api_usage (user_id, operation, learning_date)
  where user_id is not null;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.speech_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  consent_version integer not null check (consent_version > 0),
  agreed_at timestamptz not null default now(),
  revoked_at timestamptz,
  platform text check (platform is null or platform in ('ios', 'android')),
  app_version text check (app_version is null or char_length(app_version) <= 32),
  check (revoked_at is null or revoked_at >= agreed_at)
);

create unique index speech_consents_active_idx
  on public.speech_consents (user_id, consent_version)
  where revoked_at is null;

create table public.pronunciation_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  content_id bigint not null references public.contents(id) on delete cascade,
  request_id uuid not null,
  pronunciation_score real check (pronunciation_score between 0 and 100),
  accuracy_score real check (accuracy_score between 0 and 100),
  fluency_score real check (fluency_score between 0 and 100),
  completeness_score real check (completeness_score between 0 and 100),
  recognized_text text check (recognized_text is null or char_length(recognized_text) <= 1000),
  word_details jsonb not null default '[]'::jsonb check (jsonb_typeof(word_details) = 'array'),
  feedback jsonb not null check (jsonb_typeof(feedback) = 'object'),
  duration_ms integer not null check (duration_ms between 1000 and 10500),
  provider text not null default 'azure' check (provider = 'azure'),
  created_at timestamptz not null default now(),
  constraint pronunciation_attempts_user_request_key unique (user_id, request_id)
);

create index pronunciation_attempts_user_created_idx
  on public.pronunciation_attempts (user_id, created_at desc);
create index pronunciation_attempts_user_content_idx
  on public.pronunciation_attempts (user_id, content_id);

create table public.ad_reward_grants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  learning_date date not null,
  status text not null default 'issued' check (status in ('issued', 'credited', 'expired')),
  ad_transaction_id text unique check (ad_transaction_id is null or char_length(ad_transaction_id) <= 200),
  expires_at timestamptz not null,
  credited_at timestamptz,
  created_at timestamptz not null default now(),
  check (status <> 'credited' or (credited_at is not null and ad_transaction_id is not null))
);

create index ad_reward_grants_user_day_idx
  on public.ad_reward_grants (user_id, learning_date, status);

create table public.speech_quota_overrides (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  daily_limit smallint not null check (daily_limit >= 0),
  reason text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create trigger set_speech_quota_overrides_updated_at
before update on public.speech_quota_overrides
for each row execute function public.set_updated_at();

-- Throttle for operational Discord alerts (budget, Azure auth, SSV signature failures).
create table public.speech_alerts (
  alert_key text primary key,
  last_sent_at timestamptz not null
);

-- ---------------------------------------------------------------------------
-- Access: results and consents are readable by their owner only; everything else is server-only.
-- ---------------------------------------------------------------------------
alter table public.speech_consents enable row level security;
alter table public.pronunciation_attempts enable row level security;
alter table public.ad_reward_grants enable row level security;
alter table public.speech_quota_overrides enable row level security;
alter table public.speech_alerts enable row level security;

create policy "Users can read their own speech consents"
on public.speech_consents for select to authenticated
using ((select auth.uid()) = user_id);

create policy "Users can read their own pronunciation attempts"
on public.pronunciation_attempts for select to authenticated
using ((select auth.uid()) = user_id);

revoke all on public.speech_consents, public.pronunciation_attempts, public.ad_reward_grants,
  public.speech_quota_overrides, public.speech_alerts from anon, authenticated;
grant select on public.speech_consents, public.pronunciation_attempts to authenticated;
grant all on public.speech_consents, public.pronunciation_attempts, public.ad_reward_grants,
  public.speech_quota_overrides, public.speech_alerts to service_role;

-- Results are written once. Not even service_role may change the owner or the scores (D-10).
create or replace function public.prevent_pronunciation_attempt_changes()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.user_id is distinct from old.user_id
     or new.content_id is distinct from old.content_id
     or new.request_id is distinct from old.request_id
     or new.pronunciation_score is distinct from old.pronunciation_score
     or new.accuracy_score is distinct from old.accuracy_score
     or new.fluency_score is distinct from old.fluency_score
     or new.completeness_score is distinct from old.completeness_score then
    raise exception 'pronunciation_attempts results are immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger pronunciation_attempts_immutable
before update on public.pronunciation_attempts
for each row execute function public.prevent_pronunciation_attempt_changes();

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
-- Same learning-date rule as complete_current_content: profile timezone, else Asia/Seoul.
create or replace function public.speech_learning_date(p_user_id uuid)
returns date
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_timezone text;
begin
  select p.timezone into v_timezone from public.profiles p where p.id = p_user_id;

  if v_timezone is null
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = v_timezone) then
    v_timezone := 'Asia/Seoul';
  end if;

  return (pg_catalog.now() at time zone v_timezone)::date;
end;
$$;

create or replace function public.send_speech_alert(
  p_alert_key text,
  p_min_interval interval,
  p_title text,
  p_description text,
  p_fields jsonb default '[]'::jsonb
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sent boolean;
begin
  insert into public.speech_alerts as a (alert_key, last_sent_at)
  values (p_alert_key, now())
  on conflict (alert_key) do update
    set last_sent_at = excluded.last_sent_at
    where a.last_sent_at < now() - p_min_interval
  returning true into v_sent;

  if coalesce(v_sent, false) then
    perform public.enqueue_discord_content_notification(p_title, p_description, 15105570, p_fields);
    return true;
  end if;

  return false;
end;
$$;

create or replace function public.speech_monthly_assessment_ms(p_billing_month date)
returns bigint
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(sum(u.usage_amount), 0)::bigint
    from public.speech_api_usage u
   where u.operation = 'assessment'
     and u.billing_month = p_billing_month
     and u.status in ('reserved', 'success', 'no_result', 'unknown');
$$;

-- Quota snapshot shared by the app RPC, the reservation and the Edge Function responses.
create or replace function public.speech_quota_state(p_user_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_settings public.speech_settings%rowtype;
  v_learning_date date := public.speech_learning_date(p_user_id);
  v_billing_month date := (date_trunc('month', timezone('utc', now())))::date;
  v_daily_limit integer;
  v_used integer;
  v_calls integer;
  v_rewarded integer;
  v_remaining integer;
  v_rewarded_remaining integer;
  v_budget_left bigint;
  v_budget_exhausted boolean;
  v_consent public.speech_consents%rowtype;
begin
  select * into v_settings from public.speech_settings s where s.id;

  select coalesce(o.daily_limit, v_settings.daily_free_assessments)
    into v_daily_limit
    from (select 1) one
    left join public.speech_quota_overrides o on o.user_id = p_user_id;

  select count(*) filter (where u.status in ('reserved', 'success'))::integer,
         count(*)::integer
    into v_used, v_calls
    from public.speech_api_usage u
   where u.user_id = p_user_id
     and u.operation = 'assessment'
     and u.learning_date = v_learning_date;

  select (count(*) * v_settings.reward_assessments_per_ad)::integer
    into v_rewarded
    from public.ad_reward_grants g
   where g.user_id = p_user_id
     and g.learning_date = v_learning_date
     and g.status = 'credited';

  v_remaining := greatest(v_daily_limit + v_rewarded - v_used, 0);
  v_rewarded_remaining := greatest(v_settings.max_rewarded_assessments_per_day - v_rewarded, 0);
  v_budget_left := v_settings.monthly_assessment_budget_ms - public.speech_monthly_assessment_ms(v_billing_month);
  -- "Exhausted" once not even the shortest valid recording (1s) fits.
  v_budget_exhausted := v_budget_left < 1000;

  select * into v_consent
    from public.speech_consents c
   where c.user_id = p_user_id
     and c.consent_version = v_settings.speech_consent_version
     and c.revoked_at is null
   limit 1;

  return jsonb_build_object(
    'learning_date', v_learning_date,
    'daily_limit', v_daily_limit,
    'used_today', v_used,
    'rewarded_today', v_rewarded,
    'remaining_today', v_remaining,
    'rewarded_remaining_today', v_rewarded_remaining,
    'calls_remaining_today', greatest(v_settings.max_assessment_calls_per_day - v_calls, 0),
    'monthly_budget_exhausted', v_budget_exhausted,
    'assessment_available', v_settings.assessment_enabled and not v_budget_exhausted,
    'reward_available',
      v_settings.assessment_enabled
      and not v_budget_exhausted
      and v_remaining = 0
      and v_rewarded_remaining > 0
      and v_settings.reward_assessments_per_ad > 0,
    'consent_granted', v_consent.id is not null,
    'consent_version', v_settings.speech_consent_version,
    'consent_agreed_at', v_consent.agreed_at
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- App RPCs (authenticated; the user is always auth.uid())
-- ---------------------------------------------------------------------------
create or replace function public.get_pronunciation_quota()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  return public.speech_quota_state(v_user_id);
end;
$$;

create or replace function public.grant_speech_consent(
  p_version integer,
  p_platform text default null,
  p_app_version text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_version integer;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select s.speech_consent_version into v_current_version from public.speech_settings s where s.id;

  if p_version is distinct from v_current_version then
    raise exception 'CONSENT_VERSION_MISMATCH' using errcode = '22023',
      detail = format('current consent version is %s', v_current_version);
  end if;

  insert into public.speech_consents (user_id, consent_version, platform, app_version)
  values (
    v_user_id,
    v_current_version,
    case when p_platform in ('ios', 'android') then p_platform end,
    left(nullif(btrim(coalesce(p_app_version, '')), ''), 32)
  )
  on conflict (user_id, consent_version) where revoked_at is null do nothing;

  return public.speech_quota_state(v_user_id);
end;
$$;

create or replace function public.revoke_speech_consent()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  -- Results already saved stay until account deletion (R-81).
  update public.speech_consents
     set revoked_at = now()
   where user_id = v_user_id
     and revoked_at is null;

  return public.speech_quota_state(v_user_id);
end;
$$;

create or replace function public.issue_assessment_reward_token()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_settings public.speech_settings%rowtype;
  v_state jsonb;
  v_learning_date date;
  v_grant public.ad_reward_grants%rowtype;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('daily-english-speech-user:' || v_user_id::text, 0));

  select * into v_settings from public.speech_settings s where s.id;
  v_state := public.speech_quota_state(v_user_id);
  v_learning_date := (v_state ->> 'learning_date')::date;

  if not v_settings.assessment_enabled then
    return jsonb_build_object('ok', false, 'code', 'FEATURE_DISABLED', 'quota', v_state);
  elsif (v_state ->> 'monthly_budget_exhausted')::boolean then
    return jsonb_build_object('ok', false, 'code', 'MONTHLY_BUDGET_EXHAUSTED', 'quota', v_state);
  elsif (v_state ->> 'remaining_today')::integer > 0 then
    return jsonb_build_object('ok', false, 'code', 'REWARD_NOT_NEEDED', 'quota', v_state);
  elsif not (v_state ->> 'reward_available')::boolean then
    return jsonb_build_object('ok', false, 'code', 'REWARD_LIMIT_REACHED', 'quota', v_state);
  end if;

  update public.ad_reward_grants
     set status = 'expired'
   where user_id = v_user_id
     and status = 'issued'
     and (expires_at <= now() or learning_date <> v_learning_date);

  -- Reuse an open token so repeated taps do not pile up grants.
  select * into v_grant
    from public.ad_reward_grants g
   where g.user_id = v_user_id
     and g.status = 'issued'
   order by g.created_at desc
   limit 1;

  if v_grant.id is null then
    insert into public.ad_reward_grants (user_id, learning_date, expires_at)
    values (v_user_id, v_learning_date, now() + make_interval(mins => v_settings.reward_token_ttl_minutes))
    returning * into v_grant;
  end if;

  return jsonb_build_object(
    'ok', true,
    'token', v_grant.id,
    'expires_at', v_grant.expires_at,
    'quota', v_state
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Server RPCs (service_role; called by Edge Functions)
-- ---------------------------------------------------------------------------
create or replace function public.has_speech_consent(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.speech_consents c
      join public.speech_settings s on s.id and c.consent_version = s.speech_consent_version
     where c.user_id = p_user_id
       and c.revoked_at is null
  );
$$;

-- Atomic reservation before calling Azure (PRD 7.6). Checks run in the documented order.
create or replace function public.reserve_pronunciation_assessment(
  p_user_id uuid,
  p_request_id uuid,
  p_content_id bigint,
  p_duration_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.speech_settings%rowtype;
  v_state jsonb;
  v_learning_date date;
  v_billing_month date := (date_trunc('month', timezone('utc', now())))::date;
  v_month_used bigint;
  v_usage_id uuid;
  v_ratio numeric;
begin
  if p_user_id is null or p_request_id is null or p_content_id is null
     or p_duration_ms is null or p_duration_ms not between 1000 and 10500 then
    return jsonb_build_object('ok', false, 'code', 'INVALID_REQUEST');
  end if;

  select * into v_settings from public.speech_settings s where s.id;
  if not v_settings.assessment_enabled then
    return jsonb_build_object('ok', false, 'code', 'FEATURE_DISABLED');
  end if;

  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('daily-english-speech-user:' || p_user_id::text, 0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('daily-english-speech-monthly-budget', 0));

  -- A function that died mid-request must not block the user forever (R-101).
  update public.speech_api_usage
     set status = 'unknown',
         error_code = 'STALE_RESERVATION'
   where user_id = p_user_id
     and operation = 'assessment'
     and status = 'reserved'
     and created_at < now() - make_interval(secs => v_settings.stale_reservation_seconds);

  -- 1. Already evaluated: the Edge Function returns the stored result.
  if exists (
    select 1 from public.pronunciation_attempts a
     where a.user_id = p_user_id and a.request_id = p_request_id
  ) then
    return jsonb_build_object('ok', false, 'code', 'ALREADY_COMPLETED');
  end if;

  -- 2. One request in flight per user.
  if exists (
    select 1 from public.speech_api_usage u
     where u.user_id = p_user_id and u.operation = 'assessment' and u.status = 'reserved'
  ) then
    return jsonb_build_object('ok', false, 'code', 'REQUEST_IN_PROGRESS');
  end if;

  if not exists (
    select 1 from public.contents c
     where c.id = p_content_id and c.status = 'published'::public.content_status
  ) then
    return jsonb_build_object('ok', false, 'code', 'CONTENT_NOT_FOUND');
  end if;

  v_state := public.speech_quota_state(p_user_id);
  v_learning_date := (v_state ->> 'learning_date')::date;

  -- 3. Daily Azure call cap (covers failures that do not use up the daily quota).
  if (v_state ->> 'calls_remaining_today')::integer <= 0 then
    return jsonb_build_object('ok', false, 'code', 'CALL_LIMIT_REACHED', 'quota', v_state);
  end if;

  -- 4. Daily quota (free + rewarded).
  if (v_state ->> 'remaining_today')::integer <= 0 then
    return jsonb_build_object('ok', false, 'code', 'DAILY_LIMIT_REACHED', 'quota', v_state);
  end if;

  -- 5. Monthly budget (reserved, success, no_result and unknown all count).
  v_month_used := public.speech_monthly_assessment_ms(v_billing_month);
  if v_month_used + p_duration_ms > v_settings.monthly_assessment_budget_ms then
    perform public.send_speech_alert(
      'assessment-budget-100:' || v_billing_month::text,
      interval '400 days',
      '🛑 발음 평가 월 예산 소진',
      '이번 달 발음 평가 예산을 모두 사용해 새 평가를 받지 않습니다.',
      jsonb_build_array(
        jsonb_build_object('name', '월', 'value', v_billing_month::text, 'inline', true),
        jsonb_build_object('name', '사용량', 'value', round(v_month_used / 60000.0, 1)::text || '분', 'inline', true)
      )
    );
    return jsonb_build_object('ok', false, 'code', 'MONTHLY_BUDGET_EXHAUSTED', 'quota', v_state);
  end if;

  insert into public.speech_api_usage (
    user_id, request_id, client_request_id, content_id, provider, operation,
    usage_amount, usage_unit, status, learning_date, billing_month
  )
  values (
    p_user_id, gen_random_uuid(), p_request_id, p_content_id, 'azure', 'assessment',
    p_duration_ms, 'milliseconds', 'reserved', v_learning_date, v_billing_month
  )
  returning id into v_usage_id;

  v_ratio := (v_month_used + p_duration_ms)::numeric / nullif(v_settings.monthly_assessment_budget_ms, 0);
  if v_ratio >= v_settings.budget_alert_ratio then
    perform public.send_speech_alert(
      'assessment-budget-alert:' || v_billing_month::text,
      interval '400 days',
      '⚠️ 발음 평가 월 예산 ' || round(v_settings.budget_alert_ratio * 100)::text || '% 도달',
      '이번 달 발음 평가 사용량이 알림 기준을 넘었습니다.',
      jsonb_build_array(
        jsonb_build_object('name', '월', 'value', v_billing_month::text, 'inline', true),
        jsonb_build_object('name', '사용량', 'value', round((v_month_used + p_duration_ms) / 60000.0, 1)::text || '분', 'inline', true),
        jsonb_build_object('name', '예산', 'value', round(v_settings.monthly_assessment_budget_ms / 60000.0, 1)::text || '분', 'inline', true)
      )
    );
  end if;

  return jsonb_build_object('ok', true, 'usage_id', v_usage_id, 'quota', public.speech_quota_state(p_user_id));
end;
$$;

-- Saves a successful result and marks the call as used in one transaction.
create or replace function public.record_pronunciation_attempt(
  p_usage_id uuid,
  p_pronunciation_score real,
  p_accuracy_score real,
  p_fluency_score real,
  p_completeness_score real,
  p_recognized_text text,
  p_word_details jsonb,
  p_feedback jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usage public.speech_api_usage%rowtype;
  v_attempt public.pronunciation_attempts%rowtype;
begin
  select * into v_usage
    from public.speech_api_usage u
   where u.id = p_usage_id
     and u.operation = 'assessment'
   for update;

  if v_usage.id is null or v_usage.status <> 'reserved' or v_usage.user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_RESERVED');
  end if;

  insert into public.pronunciation_attempts (
    user_id, content_id, request_id, pronunciation_score, accuracy_score, fluency_score,
    completeness_score, recognized_text, word_details, feedback, duration_ms
  )
  values (
    v_usage.user_id, v_usage.content_id, v_usage.client_request_id, p_pronunciation_score, p_accuracy_score,
    p_fluency_score, p_completeness_score, left(p_recognized_text, 1000), coalesce(p_word_details, '[]'::jsonb),
    p_feedback, v_usage.usage_amount::integer
  )
  on conflict (user_id, request_id) do nothing
  returning * into v_attempt;

  if v_attempt.id is null then
    select * into v_attempt
      from public.pronunciation_attempts a
     where a.user_id = v_usage.user_id and a.request_id = v_usage.client_request_id;
  end if;

  update public.speech_api_usage
     set status = 'success', error_code = null
   where id = p_usage_id;

  return jsonb_build_object(
    'ok', true,
    'attempt_id', v_attempt.id,
    'created_at', v_attempt.created_at,
    'quota', public.speech_quota_state(v_usage.user_id)
  );
end;
$$;

create or replace function public.finalize_pronunciation_usage(
  p_usage_id uuid,
  p_status text,
  p_error_code text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid;
begin
  if p_status not in ('no_result', 'failed', 'unknown') then
    raise exception 'Unsupported usage status %', p_status using errcode = '22023';
  end if;

  update public.speech_api_usage
     set status = p_status,
         error_code = left(p_error_code, 60)
   where id = p_usage_id
     and operation = 'assessment'
     and status = 'reserved'
  returning user_id into v_user_id;

  if v_user_id is null then
    return jsonb_build_object('ok', false, 'code', 'NOT_RESERVED');
  end if;

  return jsonb_build_object('ok', true, 'quota', public.speech_quota_state(v_user_id));
end;
$$;

-- SSV callback: credits the token owner. Idempotent per AdMob transaction.
create or replace function public.credit_ad_reward(p_token uuid, p_transaction_id text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_settings public.speech_settings%rowtype;
  v_user_id uuid;
  v_grant public.ad_reward_grants%rowtype;
  v_existing public.ad_reward_grants%rowtype;
  v_learning_date date;
  v_rewarded integer;
begin
  if p_token is null or coalesce(btrim(p_transaction_id), '') = '' then
    return jsonb_build_object('credited', false, 'reason', 'invalid_request');
  end if;

  select * into v_existing from public.ad_reward_grants g where g.ad_transaction_id = p_transaction_id;
  if v_existing.id is not null then
    return jsonb_build_object(
      'credited', v_existing.id = p_token and v_existing.status = 'credited',
      'reason', 'duplicate_transaction'
    );
  end if;

  select g.user_id into v_user_id from public.ad_reward_grants g where g.id = p_token;
  if v_user_id is null then
    return jsonb_build_object('credited', false, 'reason', 'unknown_token');
  end if;

  -- Same lock order as issue_assessment_reward_token: user lock first, then the row.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('daily-english-speech-user:' || v_user_id::text, 0));

  select * into v_grant from public.ad_reward_grants g where g.id = p_token for update;

  if v_grant.status = 'credited' then
    return jsonb_build_object('credited', false, 'reason', 'token_used');
  end if;

  select * into v_settings from public.speech_settings s where s.id;
  v_learning_date := public.speech_learning_date(v_user_id);

  select (count(*) * v_settings.reward_assessments_per_ad)::integer
    into v_rewarded
    from public.ad_reward_grants g
   where g.user_id = v_user_id and g.learning_date = v_learning_date and g.status = 'credited';

  if v_grant.status = 'expired'
     or v_grant.expires_at <= now()
     or v_grant.learning_date <> v_learning_date
     or v_rewarded + v_settings.reward_assessments_per_ad > v_settings.max_rewarded_assessments_per_day then
    -- Keep the transaction id so AdMob retries get the same answer.
    update public.ad_reward_grants
       set status = 'expired', ad_transaction_id = p_transaction_id
     where id = p_token;
    return jsonb_build_object(
      'credited', false,
      'reason', case
        when v_rewarded + v_settings.reward_assessments_per_ad > v_settings.max_rewarded_assessments_per_day
          then 'limit_reached'
        else 'expired'
      end
    );
  end if;

  update public.ad_reward_grants
     set status = 'credited', credited_at = now(), ad_transaction_id = p_transaction_id
   where id = p_token;

  return jsonb_build_object('credited', true, 'reason', 'credited');
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges
-- ---------------------------------------------------------------------------
revoke all on function public.prevent_pronunciation_attempt_changes() from public, anon, authenticated;
revoke all on function public.speech_learning_date(uuid) from public, anon, authenticated;
revoke all on function public.send_speech_alert(text, interval, text, text, jsonb) from public, anon, authenticated;
revoke all on function public.speech_monthly_assessment_ms(date) from public, anon, authenticated;
revoke all on function public.speech_quota_state(uuid) from public, anon, authenticated;
revoke all on function public.get_pronunciation_quota() from public, anon;
revoke all on function public.grant_speech_consent(integer, text, text) from public, anon;
revoke all on function public.revoke_speech_consent() from public, anon;
revoke all on function public.issue_assessment_reward_token() from public, anon;
revoke all on function public.has_speech_consent(uuid) from public, anon, authenticated;
revoke all on function public.reserve_pronunciation_assessment(uuid, uuid, bigint, integer) from public, anon, authenticated;
revoke all on function public.record_pronunciation_attempt(uuid, real, real, real, real, text, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.finalize_pronunciation_usage(uuid, text, text) from public, anon, authenticated;
revoke all on function public.credit_ad_reward(uuid, text) from public, anon, authenticated;

grant execute on function public.get_pronunciation_quota() to authenticated;
grant execute on function public.grant_speech_consent(integer, text, text) to authenticated;
grant execute on function public.revoke_speech_consent() to authenticated;
grant execute on function public.issue_assessment_reward_token() to authenticated;

grant execute on function public.speech_learning_date(uuid) to service_role;
grant execute on function public.send_speech_alert(text, interval, text, text, jsonb) to service_role;
grant execute on function public.speech_monthly_assessment_ms(date) to service_role;
grant execute on function public.speech_quota_state(uuid) to service_role;
grant execute on function public.has_speech_consent(uuid) to service_role;
grant execute on function public.reserve_pronunciation_assessment(uuid, uuid, bigint, integer) to service_role;
grant execute on function public.record_pronunciation_attempt(uuid, real, real, real, real, text, jsonb, jsonb) to service_role;
grant execute on function public.finalize_pronunciation_usage(uuid, text, text) to service_role;
grant execute on function public.credit_ad_reward(uuid, text) to service_role;

-- ---------------------------------------------------------------------------
-- App Store review demo account: ads are hidden for it, so it gets a server-side daily limit (5.10).
-- ---------------------------------------------------------------------------
insert into public.speech_quota_overrides (user_id, daily_limit, reason)
select p.id, 20, 'App Store review demo account'
  from auth.users u
  join public.profiles p on p.id = u.id
 where lower(u.email) = 'app-review@dailyenglish.app'
on conflict (user_id) do nothing;

commit;

comment on table public.pronunciation_attempts is
  'Pronunciation assessment results. Owned by user_id, readable only by that user, kept until account deletion (D-10). Audio is never stored.';
comment on table public.speech_consents is
  'Voice data processing consent history (D-14). New row per grant; revoke sets revoked_at.';
comment on table public.ad_reward_grants is
  'Rewarded-ad tokens sent as SSV custom_data. Credited only by admob-reward-callback.';
comment on table public.speech_quota_overrides is
  'Per-user daily assessment limit overrides (e.g. the App Store review demo account).';
comment on column public.speech_api_usage.client_request_id is
  'Assessment only: the app request_id. One usage row per Azure call, so retries add rows.';
