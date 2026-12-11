begin;

create extension if not exists pgtap with schema extensions;

select plan(20);

-- Isolate from rows a local backfill may have created (rolled back at the end).
delete from public.content_audios;

-- Capture Discord requests: a test webhook URL lives only inside this transaction.
select vault.create_secret('https://discord.test/webhook', 'daily_english_discord_content_webhook_url');

create temporary view discord_messages as
select convert_from(q.body, 'UTF8')::jsonb -> 'embeds' -> 0 ->> 'title' as title,
       convert_from(q.body, 'UTF8')::jsonb -> 'embeds' -> 0 -> 'fields' as fields
  from net.http_request_queue q
 where q.url like 'https://discord.test/%';

create temporary table claim_results (label text primary key, result jsonb) on commit drop;

-- Schema and privileges -------------------------------------------------------
select has_column('public', 'content_releases', 'publish_notified_at', 'releases track the publish notification');
select is(
  (select count(*)::integer from public.content_releases where status = 'published' and publish_notified_at is null),
  0,
  'releases published before this change count as announced'
);
select ok(
  not has_function_privilege('authenticated', 'public.notify_content_release_published(uuid,boolean)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.notify_overdue_content_releases(integer)', 'EXECUTE'),
  'clients cannot send release notifications'
);

-- Release A: announced only after the last audio is ready --------------------
insert into public.content_releases (id, release_key, title, kind, planned_count)
values ('00000000-0000-4000-8000-00000000000a', 'test:release-a', 'Test release A', 'manual', 2);

insert into public.contents (id, sentence, normalized_sentence, meaning, keyword, example, status, release_id, release_position)
overriding system value
values
  (991001, 'Let''s wrap this up.', 'lets wrap this up release test', '이제 마무리하자.',
   'wrap up', 'We wrapped up the meeting early.', 'approved', '00000000-0000-4000-8000-00000000000a', 1),
  (991002, 'Only a sentence here.', 'only a sentence here release test', '문장만 있다.',
   null, null, 'approved', '00000000-0000-4000-8000-00000000000a', 2);

select is(public.publish_content_release('00000000-0000-4000-8000-00000000000a'), 2, 'release A is published');
select is(
  (select publish_notified_at from public.content_releases where id = '00000000-0000-4000-8000-00000000000a'),
  null,
  'publishing alone does not announce while audio is pending'
);
select is(
  (select count(*)::integer from public.content_audios where content_id in (991001, 991002) and audio_status = 'pending'),
  8,
  'release A has 6 + 2 pending audio rows'
);
select is((select count(*)::integer from discord_messages where title like '%콘텐츠 게시 완료%'), 0, 'no publish message yet');

update public.content_audios
   set audio_status = 'ready',
       audio_path = 'test/' || content_id || '/' || target || '/' || voice_key || '.mp3',
       voice_name = 'test-voice'
 where content_id in (991001, 991002)
   and not (content_id = 991001 and target = 'example' and voice_key = 'male');

select is(
  public.notify_content_release_published('00000000-0000-4000-8000-00000000000a'),
  false,
  'a release with one audio still pending is not announced'
);

insert into claim_results select 'a', public.claim_content_audio(991001, 'example', 'male');
select is(
  public.complete_content_audio(
    991001, 'example', 'male', ((select result from claim_results where label = 'a') ->> 'claim_token')::uuid,
    'test/991001/example/male.mp3', 1, 'test-voice', 'We wrapped up the meeting early.', 1200
  ) ->> 'completed',
  'true',
  'the last audio completes'
);
select isnt(
  (select publish_notified_at from public.content_releases where id = '00000000-0000-4000-8000-00000000000a'),
  null,
  'the last completion announces the release'
);
select ok(
  (select fields @> '[{"name": "원어민 음성", "value": "8/8개 준비"}]'::jsonb
     from discord_messages where title = '🚀 콘텐츠 게시 완료'),
  'the publish message reports every audio as ready'
);
select is(
  public.notify_content_release_published('00000000-0000-4000-8000-00000000000a'),
  false,
  'a release is announced only once'
);

-- Release B: exhausted retries still announce, flagged for checking ---------
insert into public.content_releases (id, release_key, title, kind, planned_count)
values ('00000000-0000-4000-8000-00000000000b', 'test:release-b', 'Test release B', 'manual', 1);
insert into public.contents (id, sentence, normalized_sentence, meaning, status, release_id, release_position)
overriding system value
values (991003, 'This one fails.', 'this one fails release test', '이건 실패한다.', 'approved',
        '00000000-0000-4000-8000-00000000000b', 1);
select public.publish_content_release('00000000-0000-4000-8000-00000000000b');

update public.content_audios
   set audio_status = 'ready', audio_path = 'test/991003/sentence/female.mp3', voice_name = 'test-voice'
 where content_id = 991003 and voice_key = 'female';
update public.content_audios
   set audio_status = 'failed', attempts = 4
 where content_id = 991003 and voice_key = 'male';

insert into claim_results select 'b', public.claim_content_audio(991003, 'sentence', 'male');
select is(
  public.fail_content_audio(
    991003, 'sentence', 'male', ((select result from claim_results where label = 'b') ->> 'claim_token')::uuid, 'boom'
  ) ->> 'attempts',
  '5',
  'the fifth failure stops retries'
);
select ok(
  (select fields @> '[{"name": "원어민 음성", "value": "1/2개 준비 · 실패 1개"}]'::jsonb
     from discord_messages where title = '⚠️ 콘텐츠 게시 완료 (음성 확인 필요)'),
  'exhausted retries announce the release with the failure count'
);
select is(
  (select count(*)::integer from discord_messages where title = '⚠️ TTS 음성 생성 5회 연속 실패'),
  1,
  'the per-audio failure alert is still sent'
);

-- Release C: the daily backfill announces releases stuck for hours -----------
insert into public.content_releases (id, release_key, title, kind, planned_count)
values ('00000000-0000-4000-8000-00000000000c', 'test:release-c', 'Test release C', 'manual', 1);
insert into public.contents (id, sentence, normalized_sentence, meaning, status, release_id, release_position)
overriding system value
values (991004, 'This one waits.', 'this one waits release test', '이건 기다린다.', 'approved',
        '00000000-0000-4000-8000-00000000000c', 1);
select public.publish_content_release('00000000-0000-4000-8000-00000000000c');

select is(public.notify_overdue_content_releases(360), 0, 'a fresh release is not overdue');

update public.content_releases
   set published_at = now() - interval '7 hours'
 where id = '00000000-0000-4000-8000-00000000000c';

select is(public.notify_overdue_content_releases(360), 1, 'a release waiting 7 hours is announced');
select ok(
  exists (
    select 1 from discord_messages
     where title = '⚠️ 콘텐츠 게시 완료 (음성 확인 필요)'
       and fields @> '[{"name": "원어민 음성", "value": "0/2개 준비 · 대기 2개"}]'::jsonb
  ),
  'the overdue message reports the waiting audio'
);
select is(public.notify_overdue_content_releases(360), 0, 'an overdue release is announced only once');

-- Release D: with TTS off, publishing announces at once ----------------------
update public.speech_settings set tts_enabled = false where id;
insert into public.content_releases (id, release_key, title, kind, planned_count)
values ('00000000-0000-4000-8000-00000000000d', 'test:release-d', 'Test release D', 'manual', 1);
insert into public.contents (id, sentence, normalized_sentence, meaning, status, release_id, release_position)
overriding system value
values (991005, 'No audio today.', 'no audio today release test', '오늘은 음성이 없다.', 'approved',
        '00000000-0000-4000-8000-00000000000d', 1);
select public.publish_content_release('00000000-0000-4000-8000-00000000000d');

select ok(
  (select publish_notified_at is not null from public.content_releases where id = '00000000-0000-4000-8000-00000000000d')
  and exists (
    select 1 from discord_messages
     where title = '🚀 콘텐츠 게시 완료'
       and fields @> '[{"name": "원어민 음성", "value": "생성 꺼짐"}]'::jsonb
  ),
  'with TTS off the release is announced when published'
);

select * from finish();
rollback;
