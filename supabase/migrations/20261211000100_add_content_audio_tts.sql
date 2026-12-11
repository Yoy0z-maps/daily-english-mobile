-- Voice learning Phase 1: TTS audio for published contents (PRD_VOICE_LEARNING.md 4, 7.1, 7.3, 7.5, 8).
-- Each published content gets audio for sentence, keyword and example (D-12) in female and male voices (D-07).
begin;

-- ---------------------------------------------------------------------------
-- Settings (single row, tuned with SQL in operation)
-- ---------------------------------------------------------------------------
create table public.speech_settings (
  id boolean primary key default true check (id),
  tts_enabled boolean not null default true,
  assessment_enabled boolean not null default true,
  -- Voices decided in Q-01. Changing a value regenerates that voice (PRD 4.5).
  tts_voices jsonb not null default '{"female": "en-US-Chirp3-HD-Aoede", "male": "en-US-Neural2-D"}'::jsonb,
  daily_free_assessments smallint not null default 2 check (daily_free_assessments >= 0),
  reward_assessments_per_ad smallint not null default 1 check (reward_assessments_per_ad >= 0),
  max_rewarded_assessments_per_day smallint not null default 3 check (max_rewarded_assessments_per_day >= 0),
  max_assessment_calls_per_day smallint not null default 10 check (max_assessment_calls_per_day >= 0),
  monthly_assessment_budget_ms bigint not null default 16200000 check (monthly_assessment_budget_ms >= 0),
  max_recording_ms integer not null default 10000 check (max_recording_ms > 0),
  max_audio_bytes integer not null default 409600 check (max_audio_bytes > 0),
  budget_alert_ratio numeric(3, 2) not null default 0.80 check (budget_alert_ratio between 0 and 1),
  speech_consent_version integer not null default 1 check (speech_consent_version > 0),
  updated_at timestamptz not null default now(),
  constraint speech_settings_tts_voices_check check (
    jsonb_typeof(tts_voices) = 'object'
    and coalesce(btrim(tts_voices ->> 'female'), '') <> ''
    and coalesce(btrim(tts_voices ->> 'male'), '') <> ''
  )
);

insert into public.speech_settings default values;

create trigger set_speech_settings_updated_at
before update on public.speech_settings
for each row execute function public.set_updated_at();

alter table public.speech_settings enable row level security;
revoke all on public.speech_settings from anon, authenticated;
grant all on public.speech_settings to service_role;

-- ---------------------------------------------------------------------------
-- Usage ledger for cost estimation (TTS now, assessment in Phase 3)
-- ---------------------------------------------------------------------------
create table public.speech_api_usage (
  id uuid primary key default gen_random_uuid(),
  -- Operational ledger: keep rows after account deletion so the monthly budget stays correct.
  user_id uuid references public.profiles(id) on delete set null,
  request_id uuid not null,
  content_id bigint references public.contents(id) on delete set null,
  target text check (target is null or target in ('sentence', 'keyword', 'example')),
  voice_key text check (voice_key is null or voice_key in ('female', 'male')),
  provider text not null check (provider in ('google', 'azure')),
  operation text not null check (operation in ('tts', 'assessment')),
  usage_amount bigint not null default 0 check (usage_amount >= 0),
  usage_unit text not null check (usage_unit in ('characters', 'milliseconds')),
  status text not null check (status in ('reserved', 'success', 'no_result', 'failed', 'unknown')),
  learning_date date,
  billing_month date not null default (date_trunc('month', timezone('utc', now())))::date,
  error_code text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint speech_api_usage_request_key unique (provider, operation, request_id)
);

create index speech_api_usage_billing_idx
  on public.speech_api_usage (operation, billing_month, status);

create trigger set_speech_api_usage_updated_at
before update on public.speech_api_usage
for each row execute function public.set_updated_at();

alter table public.speech_api_usage enable row level security;
revoke all on public.speech_api_usage from anon, authenticated;
grant all on public.speech_api_usage to service_role;

-- ---------------------------------------------------------------------------
-- Content audio
-- ---------------------------------------------------------------------------
create table public.content_audios (
  content_id bigint not null references public.contents(id) on delete cascade,
  target text not null check (target in ('sentence', 'keyword', 'example')),
  voice_key text not null check (voice_key in ('female', 'male')),
  voice_name text,
  tts_text text,
  audio_version integer not null default 1 check (audio_version > 0),
  audio_path text,
  audio_status text not null default 'pending'
    check (audio_status in ('pending', 'processing', 'ready', 'failed', 'obsolete')),
  duration_ms integer check (duration_ms is null or duration_ms > 0),
  generated_at timestamptz,
  status_changed_at timestamptz not null default now(),
  -- Lease for one generation attempt. Completion only applies with the same token, so a text
  -- edit during generation can never be overwritten by audio of the old text.
  claim_token uuid,
  claimed_until timestamptz,
  attempts smallint not null default 0 check (attempts >= 0),
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (content_id, target, voice_key),
  constraint content_audios_ready_check
    check (audio_status <> 'ready' or (audio_path is not null and voice_name is not null))
);

create index content_audios_work_idx
  on public.content_audios (audio_status)
  where audio_status <> 'ready';

create trigger set_content_audios_updated_at
before update on public.content_audios
for each row execute function public.set_updated_at();

alter table public.content_audios enable row level security;

create policy "Ready audio of published contents is publicly readable"
on public.content_audios for select
to anon, authenticated
using (
  audio_status = 'ready'
  and exists (
    select 1
      from public.contents c
     where c.id = content_audios.content_id
       and c.status = 'published'::public.content_status
  )
);

-- Clients only see what the player needs. tts_text, errors and leases stay server-side.
revoke all on public.content_audios from anon, authenticated;
grant select (content_id, target, voice_key, audio_version, audio_path, audio_status, duration_ms)
  on public.content_audios to anon, authenticated;
grant all on public.content_audios to service_role;

-- ---------------------------------------------------------------------------
-- Storage bucket (public: only published contents ever get audio)
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('content-audios', 'content-audios', true, 1048576, array['audio/mpeg'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------------------
-- Calling Edge Functions through pg_net (skips quietly without Vault secrets)
-- ---------------------------------------------------------------------------
create or replace function public.invoke_content_audio_function(p_function text, p_body jsonb)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project_url text;
  v_cron_secret text;
  v_request_id bigint;
begin
  select decrypted_secret
    into v_project_url
    from vault.decrypted_secrets
   where name = 'daily_english_project_url'
   limit 1;

  select decrypted_secret
    into v_cron_secret
    from vault.decrypted_secrets
   where name = 'daily_english_content_audio_cron_secret'
   limit 1;

  -- Never fail the caller (for example a publish transaction) because audio cannot be queued.
  if coalesce(btrim(v_project_url), '') = '' or coalesce(btrim(v_cron_secret), '') = '' then
    return null;
  end if;

  -- pg_net sends queued requests only after the surrounding transaction commits.
  select net.http_post(
    url := rtrim(v_project_url, '/') || '/functions/v1/' || p_function,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-cron-secret', v_cron_secret
    ),
    body := coalesce(p_body, '{}'::jsonb),
    timeout_milliseconds := 150000
  )
  into v_request_id;

  return v_request_id;
exception
  when others then
    raise warning 'Content audio function % could not be queued: %', p_function, sqlerrm;
    return null;
end;
$$;

create or replace function public.content_audio_source_text(
  p_target text,
  p_sentence text,
  p_keyword text,
  p_example text
)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(btrim(case p_target
    when 'sentence' then p_sentence
    when 'keyword' then p_keyword
    when 'example' then p_example
  end), '');
$$;

-- Keeps content_audios in step with publish state and text edits (PRD 4.3, 4.4).
create or replace function public.sync_content_audio_rows()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_was_published boolean := tg_op = 'UPDATE' and old.status = 'published'::public.content_status;
  v_is_published boolean := new.status = 'published'::public.content_status;
  v_target text;
  v_new_text text;
  v_old_text text;
begin
  if not v_is_published then
    if v_was_published then
      update public.content_audios
         set audio_status = 'obsolete',
             claim_token = null,
             claimed_until = null,
             status_changed_at = now()
       where content_id = new.id
         and audio_status <> 'obsolete';
    end if;
    return new;
  end if;

  foreach v_target in array array['sentence', 'keyword', 'example'] loop
    v_new_text := public.content_audio_source_text(v_target, new.sentence, new.keyword, new.example);

    if v_was_published then
      v_old_text := public.content_audio_source_text(v_target, old.sentence, old.keyword, old.example);
      if v_old_text is not distinct from v_new_text then
        continue;
      end if;
    end if;

    if v_new_text is null then
      update public.content_audios
         set audio_status = 'obsolete',
             claim_token = null,
             claimed_until = null,
             status_changed_at = now()
       where content_id = new.id
         and target = v_target
         and audio_status <> 'obsolete';
      continue;
    end if;

    -- Newly published: create rows, revive obsolete ones. Text edited while published: new version.
    insert into public.content_audios as existing (content_id, target, voice_key)
    select new.id, v_target, voice.voice_key
      from unnest(array['female', 'male']) as voice(voice_key)
    on conflict (content_id, target, voice_key) do update
      set audio_version = case
            when v_was_published or existing.audio_status = 'obsolete'
              then existing.audio_version + 1
            else existing.audio_version
          end,
          audio_status = case
            when v_was_published or existing.audio_status = 'obsolete' then 'pending'
            else existing.audio_status
          end,
          attempts = case
            when v_was_published or existing.audio_status = 'obsolete' then 0
            else existing.attempts
          end,
          last_error = case
            when v_was_published or existing.audio_status = 'obsolete' then null
            else existing.last_error
          end,
          claim_token = case
            when v_was_published or existing.audio_status = 'obsolete' then null
            else existing.claim_token
          end,
          claimed_until = case
            when v_was_published or existing.audio_status = 'obsolete' then null
            else existing.claimed_until
          end,
          status_changed_at = now();
  end loop;

  if exists (
    select 1
      from public.content_audios
     where content_id = new.id
       and audio_status = 'pending'
  ) then
    perform public.invoke_content_audio_function(
      'generate-content-audio',
      jsonb_build_object('content_id', new.id)
    );
  end if;

  return new;
end;
$$;

create trigger contents_sync_content_audios
after insert or update of status, sentence, keyword, example on public.contents
for each row execute function public.sync_content_audio_rows();

-- ---------------------------------------------------------------------------
-- Generation lifecycle (service_role only)
-- ---------------------------------------------------------------------------
create or replace function public.claim_content_audio(
  p_content_id bigint,
  p_target text,
  p_voice_key text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_voice_name text;
  v_token uuid := gen_random_uuid();
  v_status text;
  v_version integer;
  v_path text;
  v_text text;
  v_claimed_until timestamptz;
  v_attempts smallint;
begin
  select btrim(s.tts_voices ->> p_voice_key)
    into v_voice_name
    from public.speech_settings s
   where s.id;

  if coalesce(v_voice_name, '') = '' then
    return jsonb_build_object('claimed', false, 'reason', 'voice_not_configured');
  end if;

  update public.content_audios a
     set claim_token = v_token,
         claimed_until = now() + interval '10 minutes',
         -- A voice change keeps serving the current file until the new one is ready (PRD 4.5).
         audio_status = case when a.audio_status = 'ready' then 'ready' else 'processing' end,
         status_changed_at = case when a.audio_status = 'ready' then a.status_changed_at else now() end
    from public.contents c
   where a.content_id = p_content_id
     and a.target = p_target
     and a.voice_key = p_voice_key
     and c.id = a.content_id
     and c.status = 'published'::public.content_status
     and (a.claimed_until is null or a.claimed_until < now())
     and (
       a.audio_status in ('pending', 'processing')
       or (a.audio_status = 'failed' and a.attempts < 5)
       or (a.audio_status = 'ready' and a.voice_name is distinct from v_voice_name and a.attempts < 5)
     )
  returning a.audio_status, a.audio_version, a.audio_path,
            public.content_audio_source_text(a.target, c.sentence, c.keyword, c.example)
    into v_status, v_version, v_path, v_text;

  if not found then
    select a.audio_status, a.claimed_until, a.attempts
      into v_status, v_claimed_until, v_attempts
      from public.content_audios a
     where a.content_id = p_content_id
       and a.target = p_target
       and a.voice_key = p_voice_key;

    return jsonb_build_object(
      'claimed', false,
      'reason', case
        when not found then 'not_found'
        when v_status = 'obsolete' then 'obsolete'
        when v_claimed_until is not null and v_claimed_until >= now() then 'in_progress'
        when v_attempts >= 5 then 'max_attempts'
        when v_status = 'ready' then 'already_ready'
        else 'not_published'
      end
    );
  end if;

  return jsonb_build_object(
    'claimed', true,
    'claim_token', v_token,
    'source_text', v_text,
    'voice_name', v_voice_name,
    'target_version', case when v_status = 'ready' then v_version + 1 else v_version end,
    'previous_path', v_path
  );
end;
$$;

create or replace function public.complete_content_audio(
  p_content_id bigint,
  p_target text,
  p_voice_key text,
  p_claim_token uuid,
  p_audio_path text,
  p_audio_version integer,
  p_voice_name text,
  p_tts_text text,
  p_duration_ms integer
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous_path text;
begin
  select audio_path
    into v_previous_path
    from public.content_audios
   where content_id = p_content_id
     and target = p_target
     and voice_key = p_voice_key
     and claim_token = p_claim_token
   for update;

  if not found then
    return jsonb_build_object('completed', false, 'reason', 'stale_claim');
  end if;

  update public.content_audios
     set audio_status = 'ready',
         audio_path = p_audio_path,
         audio_version = p_audio_version,
         voice_name = p_voice_name,
         tts_text = p_tts_text,
         duration_ms = p_duration_ms,
         generated_at = now(),
         status_changed_at = now(),
         claim_token = null,
         claimed_until = null,
         attempts = 0,
         last_error = null
   where content_id = p_content_id
     and target = p_target
     and voice_key = p_voice_key;

  return jsonb_build_object(
    'completed', true,
    'previous_path', case when v_previous_path is distinct from p_audio_path then v_previous_path end
  );
end;
$$;

create or replace function public.fail_content_audio(
  p_content_id bigint,
  p_target text,
  p_voice_key text,
  p_claim_token uuid,
  p_error text
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_attempts smallint;
  v_sentence text;
begin
  update public.content_audios
     set attempts = attempts + 1,
         last_error = left(p_error, 500),
         audio_status = case when audio_status = 'ready' then 'ready' else 'failed' end,
         status_changed_at = case when audio_status = 'ready' then status_changed_at else now() end,
         claim_token = null,
         claimed_until = null
   where content_id = p_content_id
     and target = p_target
     and voice_key = p_voice_key
     and claim_token = p_claim_token
  returning attempts into v_attempts;

  if not found then
    return jsonb_build_object('recorded', false, 'reason', 'stale_claim');
  end if;

  if v_attempts = 5 then
    select sentence into v_sentence from public.contents where id = p_content_id;
    perform public.enqueue_discord_content_notification(
      '⚠️ TTS 음성 생성 5회 연속 실패',
      '자동 재시도를 멈췄습니다. 원인을 확인한 뒤 attempts를 0으로 되돌리면 다시 생성합니다.',
      15548997,
      jsonb_build_array(
        jsonb_build_object('name', '콘텐츠 ID', 'value', p_content_id::text, 'inline', true),
        jsonb_build_object('name', '대상', 'value', p_target, 'inline', true),
        jsonb_build_object('name', '음성', 'value', p_voice_key, 'inline', true),
        jsonb_build_object('name', '문장', 'value', left(coalesce(v_sentence, '-'), 1024), 'inline', false),
        jsonb_build_object('name', '오류', 'value', left(coalesce(p_error, '-'), 1024), 'inline', false)
      )
    );
  end if;

  return jsonb_build_object('recorded', true, 'attempts', v_attempts);
end;
$$;

-- Backfill: creates missing rows and marks rows that should no longer exist (PRD 4.6).
create or replace function public.sync_all_content_audio_rows()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_created integer;
  v_obsoleted integer;
begin
  insert into public.content_audios (content_id, target, voice_key)
  select c.id, t.target, voice.voice_key
    from public.contents c
   cross join lateral (
     values ('sentence', c.sentence), ('keyword', c.keyword), ('example', c.example)
   ) as t(target, source_text)
   cross join unnest(array['female', 'male']) as voice(voice_key)
   where c.status = 'published'::public.content_status
     and nullif(btrim(t.source_text), '') is not null
  on conflict (content_id, target, voice_key) do nothing;
  get diagnostics v_created = row_count;

  update public.content_audios a
     set audio_status = 'obsolete',
         claim_token = null,
         claimed_until = null,
         status_changed_at = now()
    from public.contents c
   where c.id = a.content_id
     and a.audio_status <> 'obsolete'
     and (
       c.status <> 'published'::public.content_status
       or public.content_audio_source_text(a.target, c.sentence, c.keyword, c.example) is null
     );
  get diagnostics v_obsoleted = row_count;

  return jsonb_build_object('created', v_created, 'obsoleted', v_obsoleted);
end;
$$;

create or replace function public.list_content_audio_jobs(p_limit integer default 20)
returns table (content_id bigint, target text, voice_key text)
language sql
stable
security definer
set search_path = ''
as $$
  select a.content_id, a.target, a.voice_key
    from public.content_audios a
    join public.contents c
      on c.id = a.content_id
     and c.status = 'published'::public.content_status
   cross join public.speech_settings s
   where s.id
     and (a.claimed_until is null or a.claimed_until < now())
     and (
       a.audio_status in ('pending', 'processing')
       or (a.audio_status = 'failed' and a.attempts < 5)
       or (
         a.audio_status = 'ready'
         and a.voice_name is distinct from btrim(s.tts_voices ->> a.voice_key)
         and a.attempts < 5
       )
     )
   order by c.content_index, a.target, a.voice_key
   limit least(greatest(coalesce(p_limit, 20), 1), 50);
$$;

-- Deletes obsolete rows and hands their files to the caller for Storage cleanup.
create or replace function public.take_obsolete_content_audios(p_limit integer default 50)
returns table (content_id bigint, target text, voice_key text, audio_path text)
language sql
security definer
set search_path = ''
as $$
  delete from public.content_audios a
   using (
     select o.content_id, o.target, o.voice_key
       from public.content_audios o
      where o.audio_status = 'obsolete'
      order by o.status_changed_at
      limit least(greatest(coalesce(p_limit, 50), 1), 200)
      for update skip locked
   ) picked
   where a.content_id = picked.content_id
     and a.target = picked.target
     and a.voice_key = picked.voice_key
     and a.audio_status = 'obsolete'
  returning a.content_id, a.target, a.voice_key, a.audio_path;
$$;

create or replace function public.invoke_content_audio_backfill()
returns bigint
language sql
security definer
set search_path = ''
as $$
  select public.invoke_content_audio_function(
    'backfill-content-audios',
    jsonb_build_object('batch_size', 30, 'source', 'supabase-cron')
  );
$$;

revoke all on function public.invoke_content_audio_function(text, jsonb) from public;
revoke all on function public.content_audio_source_text(text, text, text, text) from public;
revoke all on function public.sync_content_audio_rows() from public;
revoke all on function public.claim_content_audio(bigint, text, text) from public;
revoke all on function public.complete_content_audio(bigint, text, text, uuid, text, integer, text, text, integer) from public;
revoke all on function public.fail_content_audio(bigint, text, text, uuid, text) from public;
revoke all on function public.sync_all_content_audio_rows() from public;
revoke all on function public.list_content_audio_jobs(integer) from public;
revoke all on function public.take_obsolete_content_audios(integer) from public;
revoke all on function public.invoke_content_audio_backfill() from public;

revoke all on function public.invoke_content_audio_function(text, jsonb) from anon, authenticated;
revoke all on function public.content_audio_source_text(text, text, text, text) from anon, authenticated;
revoke all on function public.sync_content_audio_rows() from anon, authenticated;
revoke all on function public.claim_content_audio(bigint, text, text) from anon, authenticated;
revoke all on function public.complete_content_audio(bigint, text, text, uuid, text, integer, text, text, integer) from anon, authenticated;
revoke all on function public.fail_content_audio(bigint, text, text, uuid, text) from anon, authenticated;
revoke all on function public.sync_all_content_audio_rows() from anon, authenticated;
revoke all on function public.list_content_audio_jobs(integer) from anon, authenticated;
revoke all on function public.take_obsolete_content_audios(integer) from anon, authenticated;
revoke all on function public.invoke_content_audio_backfill() from anon, authenticated;

grant execute on function public.content_audio_source_text(text, text, text, text) to service_role;
grant execute on function public.claim_content_audio(bigint, text, text) to service_role;
grant execute on function public.complete_content_audio(bigint, text, text, uuid, text, integer, text, text, integer) to service_role;
grant execute on function public.fail_content_audio(bigint, text, text, uuid, text) to service_role;
grant execute on function public.sync_all_content_audio_rows() to service_role;
grant execute on function public.list_content_audio_jobs(integer) to service_role;
grant execute on function public.take_obsolete_content_audios(integer) to service_role;
grant execute on function public.invoke_content_audio_backfill() to service_role;

-- Daily safety net: 19:30 UTC = 04:30 Asia/Seoul, away from the Monday 03:10 KST content generation.
do $$
declare
  v_job_id bigint;
begin
  select jobid
    into v_job_id
    from cron.job
   where jobname = 'daily-english-content-audio-backfill'
   limit 1;

  if v_job_id is not null then
    perform cron.unschedule(v_job_id);
  end if;

  perform cron.schedule(
    'daily-english-content-audio-backfill',
    '30 19 * * *',
    'select public.invoke_content_audio_backfill()'
  );
end;
$$;

commit;

comment on table public.content_audios is
  'TTS audio per published content, target (sentence/keyword/example) and voice. Files live in the content-audios bucket.';
comment on table public.speech_settings is
  'Single-row runtime settings for TTS and pronunciation assessment. Tune with SQL; do not hardcode in functions.';
comment on table public.speech_api_usage is
  'Operational usage ledger for Google TTS and Azure assessment cost estimation. user_id is nulled on account deletion.';
