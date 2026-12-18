-- R-138: a rewarded-ad evaluation counts as soon as the app claims the token; SSV confirms it later.
begin;

create extension if not exists pgtap with schema extensions;

select plan(23);

select has_function('public', 'claim_assessment_reward', array['uuid'], 'claim_assessment_reward exists');
select ok(
  has_function_privilege('authenticated', 'public.claim_assessment_reward(uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.claim_assessment_reward(uuid)', 'EXECUTE'),
  'signed-in users can claim; anonymous callers cannot'
);

-- Fixtures --------------------------------------------------------------------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', 'cccccccc-3333-4333-8333-333333333333', 'authenticated',
   'authenticated', 'claim-a@example.com', '', now(), '{}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', 'dddddddd-4444-4444-8444-444444444444', 'authenticated',
   'authenticated', 'claim-b@example.com', '', now(), '{}', '{}', now(), now());

-- No free evaluations, so every evaluation needs a reward. Budget isolated from local runs.
insert into public.speech_quota_overrides (user_id, daily_limit, reason)
values ('cccccccc-3333-4333-8333-333333333333', 0, 'claim test'),
       ('dddddddd-4444-4444-8444-444444444444', 0, 'claim test');
delete from public.speech_api_usage where operation = 'assessment';

create temporary table ids (label text primary key, value jsonb) on commit drop;

create or replace function pg_temp.as_user(p_user uuid) returns void language sql as
  $$ select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true) $$;
create or replace function pg_temp.token(p_label text) returns uuid language sql as
  $$ select (value ->> 'token')::uuid from ids where label = p_label $$;
create or replace function pg_temp.quota(p_user uuid, p_key text) returns integer language sql as
  $$ select (public.speech_quota_state(p_user) ->> p_key)::integer $$;

-- Claim -------------------------------------------------------------------------
select pg_temp.as_user('cccccccc-3333-4333-8333-333333333333');
insert into ids select 'a1', public.issue_assessment_reward_token();
select is((select value ->> 'ok' from ids where label = 'a1'), 'true', 'a token is issued at zero remaining');

select is(public.claim_assessment_reward(pg_temp.token('a1')) ->> 'ok', 'true', 'the app claims the watched ad');
select is(pg_temp.quota('cccccccc-3333-4333-8333-333333333333', 'remaining_today'), 1, 'the claim adds an evaluation at once');
select is(
  (select status || ':' || (claimed_at is not null)::text from public.ad_reward_grants where id = pg_temp.token('a1')),
  'claimed:true',
  'the grant is marked claimed with its time'
);

select is(public.claim_assessment_reward(pg_temp.token('a1')) ->> 'ok', 'true', 'claiming again succeeds');
select is(pg_temp.quota('cccccccc-3333-4333-8333-333333333333', 'rewarded_today'), 1, 'claiming again adds nothing');

select is(
  public.reserve_pronunciation_assessment(
    'cccccccc-3333-4333-8333-333333333333', '00000000-0000-4000-8000-0000000000c1',
    (select id from public.contents where status = 'published' order by content_index limit 1), 3000
  ) ->> 'ok',
  'true',
  'the evaluation can be reserved before SSV arrives'
);

-- Ownership -----------------------------------------------------------------------
select pg_temp.as_user('dddddddd-4444-4444-8444-444444444444');
select is(public.claim_assessment_reward(pg_temp.token('a1')) ->> 'code', 'UNKNOWN_TOKEN', 'another user cannot claim the token');
select is(pg_temp.quota('dddddddd-4444-4444-8444-444444444444', 'rewarded_today'), 0, 'the other user gets nothing');

select set_config('request.jwt.claims', '', true);
select throws_ok(
  $$ select public.claim_assessment_reward('00000000-0000-4000-8000-000000000000') $$,
  '28000',
  'AUTH_REQUIRED',
  'claiming needs a signed-in user'
);

-- SSV after the claim ------------------------------------------------------------------
select is(
  public.credit_ad_reward(pg_temp.token('a1'), 'txn-claim-1') ->> 'reason',
  'claim_confirmed',
  'SSV confirms a claimed grant'
);
select is(
  (select status from public.ad_reward_grants where id = pg_temp.token('a1')),
  'credited',
  'the confirmed grant is credited'
);
select is(pg_temp.quota('cccccccc-3333-4333-8333-333333333333', 'rewarded_today'), 1, 'SSV after a claim does not count twice');
select is(
  public.credit_ad_reward(pg_temp.token('a1'), 'txn-claim-1') ->> 'reason',
  'duplicate_transaction',
  'AdMob retries stay idempotent'
);
select pg_temp.as_user('cccccccc-3333-4333-8333-333333333333');
select is(public.claim_assessment_reward(pg_temp.token('a1')) ->> 'ok', 'true', 'a late claim after SSV changes nothing');

-- Expiry and the daily reward cap ---------------------------------------------------------
insert into public.ad_reward_grants (id, user_id, learning_date, expires_at)
values ('00000000-0000-4000-8000-0000000000c2', 'cccccccc-3333-4333-8333-333333333333',
        public.speech_learning_date('cccccccc-3333-4333-8333-333333333333'), now() - interval '1 minute');
select is(
  public.claim_assessment_reward('00000000-0000-4000-8000-0000000000c2') ->> 'code',
  'TOKEN_EXPIRED',
  'an expired token cannot be claimed'
);

update public.speech_settings set max_rewarded_assessments_per_day = 1 where id;
insert into public.ad_reward_grants (id, user_id, learning_date, expires_at)
values ('00000000-0000-4000-8000-0000000000c3', 'cccccccc-3333-4333-8333-333333333333',
        public.speech_learning_date('cccccccc-3333-4333-8333-333333333333'), now() + interval '10 minutes');
select is(
  public.claim_assessment_reward('00000000-0000-4000-8000-0000000000c3') ->> 'code',
  'REWARD_LIMIT_REACHED',
  'a claim cannot go past the daily reward cap'
);

-- User B: an unconfirmed claim fills the cap, so SSV for another token is refused.
select pg_temp.as_user('dddddddd-4444-4444-8444-444444444444');
update public.speech_settings set max_rewarded_assessments_per_day = 3 where id;
insert into ids select 'b1', public.issue_assessment_reward_token();
select public.claim_assessment_reward(pg_temp.token('b1'));
update public.speech_settings set max_rewarded_assessments_per_day = 1 where id;
insert into public.ad_reward_grants (id, user_id, learning_date, expires_at)
values ('00000000-0000-4000-8000-0000000000d2', 'dddddddd-4444-4444-8444-444444444444',
        public.speech_learning_date('dddddddd-4444-4444-8444-444444444444'), now() + interval '10 minutes');
select is(
  public.credit_ad_reward('00000000-0000-4000-8000-0000000000d2', 'txn-claim-2') ->> 'reason',
  'limit_reached',
  'claimed grants count toward the cap when SSV credits another token'
);
select is(
  public.credit_ad_reward(pg_temp.token('b1'), 'txn-claim-3') ->> 'credited',
  'true',
  'a claimed grant is still confirmed when the cap is full'
);
update public.speech_settings set max_rewarded_assessments_per_day = 3 where id;

-- An unclaimed token keeps the SSV-only path (apps that do not claim) ------------------------
insert into public.ad_reward_grants (id, user_id, learning_date, expires_at)
values ('00000000-0000-4000-8000-0000000000d3', 'dddddddd-4444-4444-8444-444444444444',
        public.speech_learning_date('dddddddd-4444-4444-8444-444444444444'), now() + interval '10 minutes');
select is(pg_temp.quota('dddddddd-4444-4444-8444-444444444444', 'rewarded_today'), 1, 'an issued token is not counted yet');
select is(
  public.credit_ad_reward('00000000-0000-4000-8000-0000000000d3', 'txn-claim-4') ->> 'reason',
  'credited',
  'SSV still credits a token the app never claimed'
);

select * from finish();
rollback;
