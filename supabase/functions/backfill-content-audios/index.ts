// Creates missing TTS audio, retries failures, applies voice changes and cleans up obsolete files (PRD 9.2).
// Run manually until has_more is false, and daily by pg_cron as a safety net.
import { createServiceClient, hasValidCronSecret, jsonResponse } from '../_shared/http.ts';
import { CONTENT_AUDIO_BUCKET, isTtsEnabled, processContentAudio } from '../_shared/tts/contentAudio.ts';
import { isTtsTarget, isVoiceKey } from '../_shared/tts/normalizeTtsText.ts';

// Stop starting new work well before the Edge Function wall-clock limit.
const TIME_BUDGET_MS = 100_000;
// A release still unannounced this long after publishing gets a "check audio" notification.
const RELEASE_NOTIFY_OVERDUE_MINUTES = 360;

type JobRow = { content_id: number; target: string; voice_key: string };
type ObsoleteRow = JobRow & { audio_path: string | null };
type ServiceClient = NonNullable<ReturnType<typeof createServiceClient>>;

// Runs after retries, so a late release is reported with the audio state this run produced.
const notifyOverdueReleases = async (supabase: ServiceClient) => {
  const { data, error } = await supabase.rpc('notify_overdue_content_releases', {
    p_min_age_minutes: RELEASE_NOTIFY_OVERDUE_MINUTES
  });
  if (error) {
    console.warn('Overdue release notifications could not be sent', error.message);
    return 0;
  }
  return typeof data === 'number' ? data : 0;
};

Deno.serve(async (request) => {
  const startedAt = Date.now();

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (!hasValidCronSecret(request, 'CONTENT_AUDIO_CRON_SECRET')) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const supabase = createServiceClient();
  const apiKey = Deno.env.get('TTS_GENERATOR_API_KEY')?.trim();
  if (!supabase || !apiKey) {
    return jsonResponse({ error: 'TTS service configuration is missing' }, 500);
  }

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const requested = Number(body.batch_size ?? 20);
  const batchSize = Number.isFinite(requested) ? Math.min(Math.max(Math.trunc(requested), 1), 50) : 20;

  try {
    if (!(await isTtsEnabled(supabase))) {
      const notifiedReleases = await notifyOverdueReleases(supabase);
      return jsonResponse({ success: true, skipped: 'tts_disabled', notified_releases: notifiedReleases });
    }

    const { data: sync, error: syncError } = await supabase.rpc('sync_all_content_audio_rows');
    if (syncError) throw new Error(syncError.message);

    const { data: obsoleteRows, error: obsoleteError } = await supabase.rpc('take_obsolete_content_audios', {
      p_limit: 100
    });
    if (obsoleteError) throw new Error(obsoleteError.message);
    const obsoletePaths = ((obsoleteRows ?? []) as ObsoleteRow[])
      .map((row) => row.audio_path)
      .filter((path): path is string => Boolean(path));
    if (obsoletePaths.length > 0) {
      const { error: removeError } = await supabase.storage.from(CONTENT_AUDIO_BUCKET).remove(obsoletePaths);
      if (removeError) {
        console.warn('Obsolete TTS files could not be removed', removeError.message);
      }
    }

    const { data: jobData, error: jobsError } = await supabase.rpc('list_content_audio_jobs', { p_limit: batchSize });
    if (jobsError) throw new Error(jobsError.message);

    const counts = { processed: 0, succeeded: 0, failed: 0, skipped: 0 };
    const failures: Array<JobRow & { error?: string }> = [];
    let stoppedEarly = false;

    for (const job of (jobData ?? []) as JobRow[]) {
      if (Date.now() - startedAt > TIME_BUDGET_MS) {
        stoppedEarly = true;
        break;
      }
      if (!isTtsTarget(job.target) || !isVoiceKey(job.voice_key)) continue;

      const result = await processContentAudio(
        supabase,
        { contentId: Number(job.content_id), target: job.target, voiceKey: job.voice_key },
        apiKey
      );
      counts.processed += 1;
      if (result.audio_status === 'ready') counts.succeeded += 1;
      else if (result.audio_status === 'failed') {
        counts.failed += 1;
        failures.push({ ...job, error: result.error });
      } else counts.skipped += 1;
    }

    const { data: remaining, error: remainingError } = await supabase.rpc('list_content_audio_jobs', { p_limit: 1 });
    if (remainingError) throw new Error(remainingError.message);
    const hasMore = stoppedEarly || (remaining ?? []).length > 0;
    const notifiedReleases = hasMore ? 0 : await notifyOverdueReleases(supabase);

    return jsonResponse({
      success: true,
      ...counts,
      created_rows: (sync as { created?: number } | null)?.created ?? 0,
      obsoleted_rows: (sync as { obsoleted?: number } | null)?.obsoleted ?? 0,
      removed_files: obsoletePaths.length,
      failures,
      notified_releases: notifiedReleases,
      has_more: hasMore
    });
  } catch (error) {
    console.error('backfill-content-audios failed', error);
    return jsonResponse({ success: false, error: 'INTERNAL_ERROR' }, 500);
  }
});
