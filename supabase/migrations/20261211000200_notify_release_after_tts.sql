-- Announce a published release on Discord only after its TTS audio is done (PRD 9.5).
-- Publishing still happens at once; only the notification waits for the audio.
begin;

alter table public.content_releases
  add column if not exists publish_notified_at timestamptz;

comment on column public.content_releases.publish_notified_at is
  'When the "published" Discord notification was sent. Null while TTS audio is still being generated.';

-- Releases published before this change were already announced.
update public.content_releases
   set publish_notified_at = coalesce(published_at, now())
 where status = 'published'
   and publish_notified_at is null;

-- Sends the publish notification once, when every audio row of the release is ready or has given up.
-- p_force sends it even if some audio is still waiting (used by the daily backfill for late releases).
create or replace function public.notify_content_release_published(
  p_release_id uuid,
  p_force boolean default false
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_release public.content_releases%rowtype;
  v_tts_enabled boolean;
  v_published_count integer;
  v_total integer;
  v_ready integer;
  v_failed integer;
  v_waiting integer;
  v_all_ready boolean;
  v_audio_summary text;
begin
  -- Lock first, then count: a concurrent completion either commits before this count or
  -- runs its own check after this transaction, so the last completion always sees every row.
  select *
    into v_release
    from public.content_releases r
   where r.id = p_release_id
   for update;

  if not found
     or v_release.status <> 'published'
     or v_release.publish_notified_at is not null then
    return false;
  end if;

  select coalesce(bool_or(s.tts_enabled), false)
    into v_tts_enabled
    from public.speech_settings s
   where s.id;

  select count(*)::integer
    into v_published_count
    from public.contents c
   where c.release_id = p_release_id
     and c.status = 'published'::public.content_status;

  select count(*)::integer,
         count(*) filter (where a.audio_status = 'ready')::integer,
         count(*) filter (where a.audio_status = 'failed' and a.attempts >= 5)::integer,
         count(*) filter (
           where a.audio_status in ('pending', 'processing')
              or (a.audio_status = 'failed' and a.attempts < 5)
         )::integer
    into v_total, v_ready, v_failed, v_waiting
    from public.content_audios a
    join public.contents c
      on c.id = a.content_id
   where c.release_id = p_release_id
     and c.status = 'published'::public.content_status
     and a.audio_status <> 'obsolete';

  if v_tts_enabled and v_waiting > 0 and not p_force then
    return false;
  end if;

  v_all_ready := not v_tts_enabled or v_ready = v_total;
  v_audio_summary := case
    when not v_tts_enabled then '생성 꺼짐'
    when v_total = 0 then '생성 대상 없음'
    else v_ready::text || '/' || v_total::text || '개 준비'
      || case when v_failed > 0 then ' · 실패 ' || v_failed::text || '개' else '' end
      || case when v_waiting > 0 then ' · 대기 ' || v_waiting::text || '개' else '' end
  end;

  perform public.enqueue_discord_content_notification(
    case when v_all_ready then '🚀 콘텐츠 게시 완료' else '⚠️ 콘텐츠 게시 완료 (음성 확인 필요)' end,
    case
      when not v_tts_enabled then '검수와 승인이 끝난 콘텐츠가 앱에 게시되었습니다. 원어민 음성 생성은 꺼져 있습니다.'
      when v_all_ready then '검수와 승인이 끝난 콘텐츠가 앱에 게시되었고, 원어민 음성도 모두 준비되었습니다.'
      else '콘텐츠는 게시되었지만 일부 원어민 음성이 준비되지 않았습니다. content_audios를 확인해 주세요.'
    end,
    case when v_all_ready then 5793266 else 15105570 end,
    jsonb_build_array(
      jsonb_build_object('name', '릴리스', 'value', left(coalesce(v_release.title, v_release.release_key), 1024), 'inline', false),
      jsonb_build_object('name', '릴리스 ID', 'value', v_release.id::text, 'inline', false),
      jsonb_build_object('name', '게시 콘텐츠', 'value', v_published_count::text || '개', 'inline', true),
      jsonb_build_object('name', '원어민 음성', 'value', v_audio_summary, 'inline', true),
      jsonb_build_object('name', '게시 시각', 'value', coalesce(v_release.published_at::text, now()::text), 'inline', false)
    )
  );

  update public.content_releases
     set publish_notified_at = now()
   where id = p_release_id;

  return true;
end;
$$;

-- Daily backfill fallback: announces releases still waiting long after publishing.
create or replace function public.notify_overdue_content_releases(p_min_age_minutes integer default 360)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_release_id uuid;
  v_sent integer := 0;
begin
  for v_release_id in
    select r.id
      from public.content_releases r
     where r.status = 'published'
       and r.publish_notified_at is null
       and r.published_at < now() - make_interval(mins => greatest(coalesce(p_min_age_minutes, 360), 0))
     order by r.published_at
  loop
    if public.notify_content_release_published(v_release_id, true) then
      v_sent := v_sent + 1;
    end if;
  end loop;

  return v_sent;
end;
$$;

-- Publishing no longer announces at once. With TTS off (or nothing to generate) it still does.
create or replace function public.notify_discord_on_content_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.status is not distinct from new.status or new.status <> 'published' then
    return new;
  end if;

  perform public.notify_content_release_published(new.id);
  return new;
end;
$$;

-- Same as 20261211000100, plus the release check after a successful completion.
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
  v_release_id uuid;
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

  select c.release_id into v_release_id from public.contents c where c.id = p_content_id;
  if v_release_id is not null then
    perform public.notify_content_release_published(v_release_id);
  end if;

  return jsonb_build_object(
    'completed', true,
    'previous_path', case when v_previous_path is distinct from p_audio_path then v_previous_path end
  );
end;
$$;

-- Same as 20261211000100, plus the release check once retries are exhausted.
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
  v_release_id uuid;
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
    select sentence, release_id into v_sentence, v_release_id from public.contents where id = p_content_id;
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

    if v_release_id is not null then
      perform public.notify_content_release_published(v_release_id);
    end if;
  end if;

  return jsonb_build_object('recorded', true, 'attempts', v_attempts);
end;
$$;

revoke all on function public.notify_content_release_published(uuid, boolean) from public, anon, authenticated;
revoke all on function public.notify_overdue_content_releases(integer) from public, anon, authenticated;
grant execute on function public.notify_content_release_published(uuid, boolean) to service_role;
grant execute on function public.notify_overdue_content_releases(integer) to service_role;

commit;
