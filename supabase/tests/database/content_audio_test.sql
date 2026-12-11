begin;

create extension if not exists pgtap with schema extensions;

select plan(34);

-- Schema and privileges -------------------------------------------------------
select has_table('public', 'content_audios', 'content_audios exists');
select has_table('public', 'speech_settings', 'speech_settings exists');
select has_table('public', 'speech_api_usage', 'speech_api_usage exists');
select ok(
  (select relrowsecurity from pg_class where oid = 'public.content_audios'::regclass),
  'content_audios has RLS enabled'
);
select ok(
  has_column_privilege('anon', 'public.content_audios', 'audio_path', 'SELECT'),
  'anon can read the audio path'
);
select ok(
  not has_column_privilege('anon', 'public.content_audios', 'tts_text', 'SELECT')
  and not has_column_privilege('anon', 'public.content_audios', 'claim_token', 'SELECT'),
  'anon cannot read tts_text or claim tokens'
);
select ok(
  not has_table_privilege('authenticated', 'public.content_audios', 'INSERT')
  and not has_table_privilege('authenticated', 'public.content_audios', 'UPDATE'),
  'clients cannot write content_audios'
);
select ok(
  not has_table_privilege('anon', 'public.speech_settings', 'SELECT')
  and not has_table_privilege('authenticated', 'public.speech_api_usage', 'SELECT'),
  'clients cannot read settings or usage'
);
select ok(
  not has_function_privilege('authenticated', 'public.claim_content_audio(bigint,text,text)', 'EXECUTE'),
  'clients cannot claim audio generation'
);
select ok(
  (select public from storage.buckets where id = 'content-audios'),
  'content-audios bucket is public'
);

-- Publish creates rows for non-empty targets ---------------------------------
-- Isolate from rows a local backfill may have created (rolled back at the end).
delete from public.content_audios;

insert into public.contents (id, content_index, sentence, normalized_sentence, meaning, keyword, example, status)
overriding system value
values
  (990001, 990001, 'Let''s narrow down our options.', 'lets narrow down our options test', '선택지를 좁혀 보자.',
   'narrow down test', 'We narrowed the list down to three candidates.', 'approved'),
  (990002, 990002, 'Keyword is missing here.', 'keyword is missing here test', '핵심 표현이 없다.',
   null, '   ', 'approved');

select is(
  (select count(*)::integer from public.content_audios where content_id in (990001, 990002)),
  0,
  'unpublished contents get no audio rows'
);

update public.contents set status = 'published' where id in (990001, 990002);

select is(
  (select count(*)::integer from public.content_audios where content_id = 990001 and audio_status = 'pending'),
  6,
  'publishing creates 3 targets x 2 voices as pending'
);
select is(
  (select array_agg(target || ':' || voice_key order by target, voice_key) from public.content_audios where content_id = 990002),
  array['sentence:female', 'sentence:male'],
  'empty keyword and blank example get no rows'
);

-- Claim / complete lifecycle ---------------------------------------------------
create temporary table claim_results (label text primary key, result jsonb) on commit drop;

insert into claim_results
select 'first', public.claim_content_audio(990001, 'keyword', 'female');
insert into claim_results
select 'second', public.claim_content_audio(990001, 'keyword', 'female');

select is((select result ->> 'claimed' from claim_results where label = 'first'), 'true', 'first claim succeeds');
select is((select result ->> 'source_text' from claim_results where label = 'first'), 'narrow down test', 'claim returns the keyword text');
select is((select result ->> 'target_version' from claim_results where label = 'first'), '1', 'first generation targets v1');
select is((select result ->> 'reason' from claim_results where label = 'second'), 'in_progress', 'concurrent claim is rejected');
select is(
  (select audio_status from public.content_audios where content_id = 990001 and target = 'keyword' and voice_key = 'female'),
  'processing',
  'claimed pending row is processing'
);

select is(
  public.complete_content_audio(
    990001, 'keyword', 'female', gen_random_uuid(),
    'contents/990001/keyword/female/v1.mp3', 1, 'voice-a', 'narrow down test', 900
  ) ->> 'completed',
  'false',
  'completion with a wrong token is rejected'
);

select is(
  public.complete_content_audio(
    990001, 'keyword', 'female', ((select result ->> 'claim_token' from claim_results where label = 'first'))::uuid,
    'contents/990001/keyword/female/v1.mp3', 1, 'en-US-Chirp3-HD-Aoede', 'narrow down test', 900
  ) ->> 'completed',
  'true',
  'completion with the claim token succeeds'
);

select results_eq(
  $$ select audio_status, audio_version, audio_path from public.content_audios
      where content_id = 990001 and target = 'keyword' and voice_key = 'female' $$,
  $$ values ('ready'::text, 1, 'contents/990001/keyword/female/v1.mp3'::text) $$,
  'completed row is ready with its path'
);

-- Anonymous readers only see ready audio of published contents
set local role anon;
select is(
  (select count(*)::integer from public.content_audios where content_id = 990001),
  1,
  'anon sees only the ready row'
);
reset role;

-- Text edit while published: only that target gets a new version --------------
insert into claim_results
select 'sentence', public.claim_content_audio(990001, 'sentence', 'male');

update public.contents set keyword = 'narrow it down test' where id = 990001;

select results_eq(
  $$ select audio_status, audio_version from public.content_audios
      where content_id = 990001 and target = 'keyword' order by voice_key $$,
  $$ values ('pending'::text, 2), ('pending'::text, 2) $$,
  'editing the keyword bumps both keyword voices to a new pending version'
);
select is(
  (select audio_status from public.content_audios where content_id = 990001 and target = 'sentence' and voice_key = 'male'),
  'processing',
  'editing the keyword leaves the sentence generation untouched'
);

-- A generation that started before an edit cannot complete with old text
insert into claim_results
select 'before-edit', public.claim_content_audio(990001, 'example', 'female');
update public.contents set example = 'We narrowed the list down to two candidates.' where id = 990001;
select is(
  public.complete_content_audio(
    990001, 'example', 'female', ((select result ->> 'claim_token' from claim_results where label = 'before-edit'))::uuid,
    'contents/990001/example/female/v1.mp3', 1, 'en-US-Chirp3-HD-Aoede', 'old text', 900
  ) ->> 'reason',
  'stale_claim',
  'completion after a text edit is rejected as stale'
);

-- Voice change keeps serving the old file while regenerating -------------------
update public.content_audios
   set audio_status = 'ready', audio_path = 'contents/990002/sentence/female/v1.mp3',
       voice_name = 'en-US-Chirp3-HD-Aoede', audio_version = 1
 where content_id = 990002 and target = 'sentence' and voice_key = 'female';
update public.speech_settings set tts_voices = '{"female": "en-US-Neural2-F", "male": "en-US-Neural2-D"}';

select ok(
  exists (select 1 from public.list_content_audio_jobs(50) j where j.content_id = 990002 and j.target = 'sentence' and j.voice_key = 'female'),
  'a ready row with an old voice is listed for regeneration'
);
insert into claim_results
select 'voice', public.claim_content_audio(990002, 'sentence', 'female');
select is((select result ->> 'target_version' from claim_results where label = 'voice'), '2', 'voice regeneration writes a new version');
select is(
  (select audio_status from public.content_audios where content_id = 990002 and target = 'sentence' and voice_key = 'female'),
  'ready',
  'the old voice stays ready during regeneration'
);

-- Failures stop automatic retries after five attempts --------------------------
update public.content_audios set attempts = 4
 where content_id = 990001 and target = 'sentence' and voice_key = 'female';
insert into claim_results
select 'fail', public.claim_content_audio(990001, 'sentence', 'female');
select is(
  public.fail_content_audio(
    990001, 'sentence', 'female', ((select result ->> 'claim_token' from claim_results where label = 'fail'))::uuid,
    'TTS_UPSTREAM_ERROR'
  ) ->> 'attempts',
  '5',
  'failure increments attempts'
);
select ok(
  not exists (select 1 from public.list_content_audio_jobs(50) j where j.content_id = 990001 and j.target = 'sentence' and j.voice_key = 'female'),
  'a row with five failures is no longer retried'
);
select is(
  public.claim_content_audio(990001, 'sentence', 'female') ->> 'reason',
  'max_attempts',
  'claim explains why a failed row is skipped'
);

-- Unpublish marks everything obsolete and cleanup returns the files ------------
update public.contents set status = 'approved' where id = 990001;
select is(
  (select count(*)::integer from public.content_audios where content_id = 990001 and audio_status <> 'obsolete'),
  0,
  'unpublishing marks all rows obsolete'
);
select ok(
  'contents/990001/keyword/female/v1.mp3' in (select audio_path from public.take_obsolete_content_audios(200)),
  'cleanup returns obsolete file paths'
);
select is(
  (select count(*)::integer from public.content_audios where content_id = 990001),
  0,
  'cleanup deletes obsolete rows'
);

select * from finish();

rollback;
