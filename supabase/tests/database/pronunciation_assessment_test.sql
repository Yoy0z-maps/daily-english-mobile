begin;

create extension if not exists pgtap with schema extensions;

select plan(45);

-- Schema and privileges -------------------------------------------------------
select has_table('public', 'pronunciation_attempts', 'pronunciation_attempts exists');
select has_table('public', 'speech_consents', 'speech_consents exists');
select has_table('public', 'ad_reward_grants', 'ad_reward_grants exists');
select has_table('public', 'speech_quota_overrides', 'speech_quota_overrides exists');
select ok(
  has_table_privilege('authenticated', 'public.pronunciation_attempts', 'SELECT')
  and not has_table_privilege('authenticated', 'public.pronunciation_attempts', 'INSERT')
  and not has_table_privilege('authenticated', 'public.pronunciation_attempts', 'UPDATE')
  and not has_table_privilege('anon', 'public.pronunciation_attempts', 'SELECT'),
  'clients can only read attempts, and only when signed in'
);
select ok(
  not has_table_privilege('authenticated', 'public.ad_reward_grants', 'SELECT')
  and not has_table_privilege('authenticated', 'public.speech_quota_overrides', 'SELECT')
  and not has_table_privilege('authenticated', 'public.speech_consents', 'INSERT'),
  'reward grants and overrides are server-only; consents are written by RPC only'
);
select ok(
  has_function_privilege('authenticated', 'public.get_pronunciation_quota()', 'EXECUTE')
  and not has_function_privilege('anon', 'public.get_pronunciation_quota()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.reserve_pronunciation_assessment(uuid,uuid,bigint,integer)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.credit_ad_reward(uuid,text)', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.record_pronunciation_attempt(uuid,real,real,real,real,text,jsonb,jsonb)', 'EXECUTE'),
  'clients can read their quota but cannot reserve, record or credit'
);

-- Fixtures --------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'aaaaaaaa-1111-4111-8111-111111111111', 'authenticated',
   'authenticated', 'speech-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'bbbbbbbb-2222-4222-8222-222222222222', 'authenticated',
   'authenticated', 'speech-b@example.com', '', now(), '{}', '{}', now(), now());

-- Isolate the monthly budget from local runs (rolled back at the end).
delete from public.speech_api_usage where operation = 'assessment';

create temporary table ids (label text primary key, value jsonb) on commit drop;
insert into ids values (
  'content',
  to_jsonb((select id from public.contents where status = 'published' order by content_index limit 1))
);

create or replace function pg_temp.content_id() returns bigint language sql as
  $$ select (value #>> '{}')::bigint from ids where label = 'content' $$;
create or replace function pg_temp.as_user(p_user uuid) returns void language sql as
  $$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;
create or replace function pg_temp.reserve(p_label text, p_user uuid, p_request uuid, p_ms integer default 3000)
returns jsonb language plpgsql as $$
declare v jsonb;
begin
  v := public.reserve_pronunciation_assessment(p_user, p_request, pg_temp.content_id(), p_ms);
  insert into ids values (p_label, v) on conflict (label) do update set value = excluded.value;
  return v;
end $$;
create or replace function pg_temp.usage(p_label text) returns uuid language sql as
  $$ select (value ->> 'usage_id')::uuid from ids where label = p_label $$;

-- Consent ---------------------------------------------------------------------
select pg_temp.as_user('aaaaaaaa-1111-4111-8111-111111111111');

select is(public.get_pronunciation_quota() ->> 'consent_granted', 'false', 'a new user has not consented');
select is((public.get_pronunciation_quota() ->> 'daily_limit')::integer, 2, 'the default daily limit is 2');
select throws_ok(
  $$ select public.grant_speech_consent(2) $$,
  '22023',
  'CONSENT_VERSION_MISMATCH',
  'consent for a different notice version is refused'
);
select is(public.grant_speech_consent(1, 'ios', '1.1.0') ->> 'consent_granted', 'true', 'consent is granted');
select public.grant_speech_consent(1, 'ios', '1.1.0');
select is(
  (select count(*)::integer from public.speech_consents where user_id = 'aaaaaaaa-1111-4111-8111-111111111111'),
  1,
  'granting twice keeps one active consent'
);
select ok(public.has_speech_consent('aaaaaaaa-1111-4111-8111-111111111111'), 'the server sees the consent');

-- Reservation order and results -----------------------------------------------
select is(pg_temp.reserve('r1', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000001') ->> 'ok', 'true', 'first reservation succeeds');
select is((ids.value -> 'quota' ->> 'remaining_today')::integer, 1, 'a reservation uses one daily assessment')
  from ids where label = 'r1';
select is(
  pg_temp.reserve('r2', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000002') ->> 'code',
  'REQUEST_IN_PROGRESS',
  'one request in flight per user'
);

select is(
  public.record_pronunciation_attempt(
    pg_temp.usage('r1'), 84, 82, 88, 100, 'i think this is a good idea',
    '[{"word": "think", "accuracy": 58, "error_type": "Mispronunciation"}]'::jsonb,
    '{"summary": "전반적으로 잘 발음했어요."}'::jsonb
  ) ->> 'ok',
  'true',
  'a successful result is recorded'
);
select is(
  (select user_id::text || ':' || request_id::text || ':' || duration_ms from public.pronunciation_attempts
    where request_id = '00000000-0000-4000-8000-000000000001'),
  'aaaaaaaa-1111-4111-8111-111111111111:00000000-0000-4000-8000-000000000001:3000',
  'the result belongs to the reserving user, with the server-side duration'
);
select is(
  (select status from public.speech_api_usage where id = pg_temp.usage('r1')),
  'success',
  'the usage row is marked successful in the same transaction'
);
select is(
  pg_temp.reserve('r1-again', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000001') ->> 'code',
  'ALREADY_COMPLETED',
  'a finished request_id is not evaluated again'
);

select is(pg_temp.reserve('r2', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000002') ->> 'ok', 'true', 'next request can reserve');
select is(public.finalize_pronunciation_usage(pg_temp.usage('r2'), 'no_result', 'NO_SPEECH_DETECTED') ->> 'ok', 'true', 'no speech is finalized');
select is(
  (public.speech_quota_state('aaaaaaaa-1111-4111-8111-111111111111') ->> 'remaining_today')::integer,
  1,
  'no speech does not use up the daily quota'
);
select is(pg_temp.reserve('r3', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000003') ->> 'ok', 'true', 'retry after no speech reserves again');
select public.record_pronunciation_attempt(pg_temp.usage('r3'), 70, 70, 70, 70, 'x', '[]', '{}');
select is(
  pg_temp.reserve('r4', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000004') ->> 'code',
  'DAILY_LIMIT_REACHED',
  'the third evaluation needs a reward'
);

-- Rewarded ads ------------------------------------------------------------------
select pg_temp.as_user('aaaaaaaa-1111-4111-8111-111111111111');
insert into ids select 'token', public.issue_assessment_reward_token();
select is((select value ->> 'ok' from ids where label = 'token'), 'true', 'a reward token is issued at zero remaining');
select is(
  public.issue_assessment_reward_token() ->> 'token',
  (select value ->> 'token' from ids where label = 'token'),
  'an open token is reused'
);
select is(
  public.credit_ad_reward((select (value ->> 'token')::uuid from ids where label = 'token'), 'txn-1') ->> 'credited',
  'true',
  'a verified ad credits the token owner'
);
select is(
  public.credit_ad_reward((select (value ->> 'token')::uuid from ids where label = 'token'), 'txn-1') ->> 'reason',
  'duplicate_transaction',
  'AdMob retries of the same transaction are idempotent'
);
select is(
  (public.speech_quota_state('aaaaaaaa-1111-4111-8111-111111111111') ->> 'remaining_today')::integer,
  1,
  'the reward adds one evaluation'
);
select is(public.issue_assessment_reward_token() ->> 'code', 'REWARD_NOT_NEEDED', 'no token while evaluations remain');

insert into public.ad_reward_grants (id, user_id, learning_date, expires_at)
values ('00000000-0000-4000-8000-0000000000ee', 'aaaaaaaa-1111-4111-8111-111111111111',
        public.speech_learning_date('aaaaaaaa-1111-4111-8111-111111111111'), now() - interval '1 minute');
select is(
  public.credit_ad_reward('00000000-0000-4000-8000-0000000000ee', 'txn-expired') ->> 'reason',
  'expired',
  'an expired token is not credited'
);

-- Daily call cap and monthly budget ---------------------------------------------
update public.speech_settings set max_assessment_calls_per_day = 3 where id;
select is(
  pg_temp.reserve('cap', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000005') ->> 'code',
  'CALL_LIMIT_REACHED',
  'the daily Azure call cap applies even with evaluations left'
);
update public.speech_settings set max_assessment_calls_per_day = 10 where id;

update public.speech_settings
   set monthly_assessment_budget_ms = public.speech_monthly_assessment_ms((date_trunc('month', timezone('utc', now())))::date) + 500
 where id;
select is(
  pg_temp.reserve('budget', 'aaaaaaaa-1111-4111-8111-111111111111', '00000000-0000-4000-8000-000000000006') ->> 'code',
  'MONTHLY_BUDGET_EXHAUSTED',
  'the monthly budget stops new evaluations'
);
select ok(
  exists (select 1 from public.speech_alerts where alert_key like 'assessment-budget-100:%'),
  'budget exhaustion raises a one-time alert'
);
select is(
  public.speech_quota_state('aaaaaaaa-1111-4111-8111-111111111111') ->> 'reward_available',
  'false',
  'no rewarded ad is offered when the budget is gone'
);
update public.speech_settings set monthly_assessment_budget_ms = 16200000 where id;

-- Stale reservations --------------------------------------------------------------
select is(pg_temp.reserve('b1', 'bbbbbbbb-2222-4222-8222-222222222222', '00000000-0000-4000-8000-0000000000b1') ->> 'ok', 'true', 'user B reserves');
update public.speech_api_usage set created_at = now() - interval '5 minutes' where id = pg_temp.usage('b1');
select is(pg_temp.reserve('b2', 'bbbbbbbb-2222-4222-8222-222222222222', '00000000-0000-4000-8000-0000000000b2') ->> 'ok', 'true', 'a stale reservation does not block');
select is(
  (select status || ':' || error_code from public.speech_api_usage where id = pg_temp.usage('b1')),
  'unknown:STALE_RESERVATION',
  'the stale call still counts toward the budget as unknown'
);

-- Ownership and immutability ------------------------------------------------------
select throws_ok(
  $$ update public.pronunciation_attempts set pronunciation_score = 100 where request_id = '00000000-0000-4000-8000-000000000001' $$,
  '42501',
  'pronunciation_attempts results are immutable',
  'saved scores cannot be changed'
);

set local role authenticated;
select pg_temp.as_user('aaaaaaaa-1111-4111-8111-111111111111');
select is((select count(*)::integer from public.pronunciation_attempts), 2, 'user A sees their own results');
select pg_temp.as_user('bbbbbbbb-2222-4222-8222-222222222222');
select is((select count(*)::integer from public.pronunciation_attempts), 0, 'user B cannot see user A results');
reset role;

-- Overrides and revocation ----------------------------------------------------------
insert into public.speech_quota_overrides (user_id, daily_limit, reason)
values ('bbbbbbbb-2222-4222-8222-222222222222', 20, 'test demo account');
select is(
  (public.speech_quota_state('bbbbbbbb-2222-4222-8222-222222222222') ->> 'daily_limit')::integer,
  20,
  'an override replaces the default daily limit'
);

select pg_temp.as_user('aaaaaaaa-1111-4111-8111-111111111111');
select is(public.revoke_speech_consent() ->> 'consent_granted', 'false', 'consent can be revoked');
select ok(
  not public.has_speech_consent('aaaaaaaa-1111-4111-8111-111111111111')
  and (select count(*) from public.pronunciation_attempts where user_id = 'aaaaaaaa-1111-4111-8111-111111111111') = 2,
  'after revoking, evaluation is refused but saved results stay'
);

select * from finish();
rollback;
