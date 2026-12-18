-- Rewarded-ad evaluations count as soon as the app reports the ad was watched (R-138, DEC-32).
--
-- AdMob's SSV callback can arrive seconds or minutes after the ad closes, and the learner should
-- not wait for it. The app now claims the token when the ad grants its reward: the claim counts
-- at once, and the SSV callback later marks the same grant credited. A tampered client can claim
-- without watching, at most max_rewarded_assessments_per_day times per learning day, and the
-- monthly budget still caps Azure spend. Apps that never claim (2.0.0) keep the SSV-only path.
begin;

-- ---------------------------------------------------------------------------
-- 'claimed': the app reported the ad; counted, waiting for SSV to confirm it
-- ---------------------------------------------------------------------------
alter table public.ad_reward_grants
  add column if not exists claimed_at timestamptz;

alter table public.ad_reward_grants drop constraint ad_reward_grants_status_check;
alter table public.ad_reward_grants
  add constraint ad_reward_grants_status_check
  check (status in ('issued', 'claimed', 'credited', 'expired'));
alter table public.ad_reward_grants
  add constraint ad_reward_grants_claimed_at_check
  check (status <> 'claimed' or claimed_at is not null);

-- ---------------------------------------------------------------------------
-- Quota: claimed grants count like credited ones (same output shape as before)
-- ---------------------------------------------------------------------------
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

  -- R-138: a claimed grant counts before SSV confirms it.
  select (count(*) * v_settings.reward_assessments_per_ad)::integer
    into v_rewarded
    from public.ad_reward_grants g
   where g.user_id = p_user_id
     and g.learning_date = v_learning_date
     and g.status in ('claimed', 'credited');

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
-- App RPC: the ad granted its reward (authenticated; the user is always auth.uid())
-- ---------------------------------------------------------------------------
create or replace function public.claim_assessment_reward(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_settings public.speech_settings%rowtype;
  v_grant public.ad_reward_grants%rowtype;
  v_learning_date date;
  v_rewarded integer;
begin
  if v_user_id is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  -- Same lock order as issue_assessment_reward_token and credit_ad_reward: user lock, then the row.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('daily-english-speech-user:' || v_user_id::text, 0));

  -- Another user's token looks the same as no token.
  select * into v_grant
    from public.ad_reward_grants g
   where g.id = p_token
     and g.user_id = v_user_id
   for update;

  if v_grant.id is null then
    return jsonb_build_object('ok', false, 'code', 'UNKNOWN_TOKEN', 'quota', public.speech_quota_state(v_user_id));
  end if;

  -- A repeated claim, or one after SSV already credited the grant, changes nothing.
  if v_grant.status in ('claimed', 'credited') then
    return jsonb_build_object('ok', true, 'quota', public.speech_quota_state(v_user_id));
  end if;

  select * into v_settings from public.speech_settings s where s.id;
  v_learning_date := public.speech_learning_date(v_user_id);

  if v_grant.status = 'expired'
     or v_grant.expires_at <= now()
     or v_grant.learning_date <> v_learning_date then
    return jsonb_build_object('ok', false, 'code', 'TOKEN_EXPIRED', 'quota', public.speech_quota_state(v_user_id));
  end if;

  select (count(*) * v_settings.reward_assessments_per_ad)::integer
    into v_rewarded
    from public.ad_reward_grants g
   where g.user_id = v_user_id
     and g.learning_date = v_learning_date
     and g.status in ('claimed', 'credited');

  if v_rewarded + v_settings.reward_assessments_per_ad > v_settings.max_rewarded_assessments_per_day then
    return jsonb_build_object('ok', false, 'code', 'REWARD_LIMIT_REACHED', 'quota', public.speech_quota_state(v_user_id));
  end if;

  update public.ad_reward_grants
     set status = 'claimed', claimed_at = now()
   where id = v_grant.id;

  return jsonb_build_object('ok', true, 'quota', public.speech_quota_state(v_user_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- SSV callback: confirms a claimed grant; unclaimed grants work as before
-- ---------------------------------------------------------------------------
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

  -- R-138: already counted when the app claimed it, so SSV only confirms it. No expiry or limit
  -- check: the learner may already have used the evaluation.
  if v_grant.status = 'claimed' then
    update public.ad_reward_grants
       set status = 'credited', credited_at = now(), ad_transaction_id = p_transaction_id
     where id = p_token;
    return jsonb_build_object('credited', true, 'reason', 'claim_confirmed');
  end if;

  select * into v_settings from public.speech_settings s where s.id;
  v_learning_date := public.speech_learning_date(v_user_id);

  select (count(*) * v_settings.reward_assessments_per_ad)::integer
    into v_rewarded
    from public.ad_reward_grants g
   where g.user_id = v_user_id
     and g.learning_date = v_learning_date
     and g.status in ('claimed', 'credited');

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
-- Privileges (create or replace keeps the existing grants of the replaced functions)
-- ---------------------------------------------------------------------------
revoke all on function public.claim_assessment_reward(uuid) from public, anon;
grant execute on function public.claim_assessment_reward(uuid) to authenticated;

commit;

comment on column public.ad_reward_grants.claimed_at is
  'When the app reported the rewarded ad as watched (R-138). Counted from then on; SSV confirms it later.';
comment on table public.ad_reward_grants is
  'Rewarded-ad tokens sent as SSV custom_data. Counted when the app claims them or when admob-reward-callback credits them (R-138).';
