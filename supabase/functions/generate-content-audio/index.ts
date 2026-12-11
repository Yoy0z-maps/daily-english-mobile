// Generates TTS audio for one published content (PRD 9.1).
// Called by the contents trigger through pg_net, or manually with the cron secret.
import { createServiceClient, hasValidCronSecret, jsonResponse } from '../_shared/http.ts';
import {
  isTtsEnabled,
  processContentAudio,
  sortByTarget,
  type ContentAudioResult
} from '../_shared/tts/contentAudio.ts';
import { isTtsTarget, isVoiceKey } from '../_shared/tts/normalizeTtsText.ts';

Deno.serve(async (request) => {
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
  const contentId = Number(body.content_id);
  if (!Number.isSafeInteger(contentId) || contentId <= 0) {
    return jsonResponse({ error: 'content_id must be a positive integer' }, 400);
  }
  if (body.target !== undefined && !isTtsTarget(body.target)) {
    return jsonResponse({ error: 'target must be sentence, keyword or example' }, 400);
  }
  if (body.voice_key !== undefined && !isVoiceKey(body.voice_key)) {
    return jsonResponse({ error: 'voice_key must be female or male' }, 400);
  }

  try {
    if (!(await isTtsEnabled(supabase))) {
      return jsonResponse({ success: true, content_id: contentId, skipped: 'tts_disabled', results: [] });
    }

    let query = supabase
      .from('content_audios')
      .select('target, voice_key')
      .eq('content_id', contentId)
      .neq('audio_status', 'obsolete');
    if (isTtsTarget(body.target)) query = query.eq('target', body.target);
    if (isVoiceKey(body.voice_key)) query = query.eq('voice_key', body.voice_key);

    const { data: rows, error } = await query;
    if (error) {
      throw new Error(error.message);
    }

    const results: ContentAudioResult[] = [];
    // Sequential on purpose: at most six short calls, and one failure must not stop the rest (R-77).
    for (const row of sortByTarget(rows ?? [])) {
      if (!isTtsTarget(row.target) || !isVoiceKey(row.voice_key)) continue;
      results.push(await processContentAudio(supabase, { contentId, target: row.target, voiceKey: row.voice_key }, apiKey));
    }

    return jsonResponse({ success: true, content_id: contentId, results });
  } catch (error) {
    console.error('generate-content-audio failed', error);
    return jsonResponse({ success: false, error: 'INTERNAL_ERROR' }, 500);
  }
});
