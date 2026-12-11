// Pronunciation assessment (PRD 5.6, 9.3). verify_jwt = true; the owner is always the verified user.
//
// Audio handling (D-13): the WAV is read into memory, checked, sent to Azure once and dropped.
// It is never written to Storage, the database or logs. Logs carry sizes, durations and status
// codes only, never the recognized text.

import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';

import { measurePcm16Level, parseWav, WavFormatError } from '../_shared/audio/wav.ts';
import { splitInsertedWords, type AssessedWord, type AssessmentScores } from '../_shared/azure/normalize.ts';
import { assessPronunciation } from '../_shared/azure/pronunciation.ts';
import { createServiceClient, jsonResponse } from '../_shared/http.ts';
import { buildFeedback, type PronunciationFeedback } from '../_shared/pronunciation/feedback.ts';

const MIN_DURATION_MS = 1000;
// Recording limit 10 s plus 0.5 s for header/rounding slack (PRD 5.6).
const DURATION_SLACK_MS = 500;
const HARD_MAX_DURATION_MS = 10500;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

type Quota = Record<string, unknown>;

type ErrorCode =
  | 'AUTH_REQUIRED'
  | 'CONSENT_REQUIRED'
  | 'FEATURE_DISABLED'
  | 'INVALID_REQUEST'
  | 'INVALID_AUDIO'
  | 'AUDIO_TOO_SHORT'
  | 'AUDIO_TOO_LONG'
  | 'SILENT_AUDIO'
  | 'CONTENT_NOT_FOUND'
  | 'REQUEST_IN_PROGRESS'
  | 'DAILY_LIMIT_REACHED'
  | 'CALL_LIMIT_REACHED'
  | 'MONTHLY_BUDGET_EXHAUSTED'
  | 'NO_SPEECH_DETECTED'
  | 'RATE_LIMITED'
  | 'UPSTREAM_TIMEOUT'
  | 'UPSTREAM_ERROR'
  | 'INTERNAL_ERROR';

const HTTP_STATUS: Record<ErrorCode, number> = {
  AUTH_REQUIRED: 401,
  CONSENT_REQUIRED: 403,
  FEATURE_DISABLED: 503,
  INVALID_REQUEST: 400,
  INVALID_AUDIO: 400,
  AUDIO_TOO_SHORT: 400,
  AUDIO_TOO_LONG: 400,
  SILENT_AUDIO: 400,
  CONTENT_NOT_FOUND: 404,
  REQUEST_IN_PROGRESS: 409,
  DAILY_LIMIT_REACHED: 429,
  CALL_LIMIT_REACHED: 429,
  MONTHLY_BUDGET_EXHAUSTED: 429,
  NO_SPEECH_DETECTED: 422,
  RATE_LIMITED: 429,
  UPSTREAM_TIMEOUT: 504,
  UPSTREAM_ERROR: 502,
  INTERNAL_ERROR: 500
};

// The app shows its own copy per code (COPY.md 5); this message is for logs and debugging only.
const errorResponse = (code: ErrorCode, quota?: Quota | null) =>
  jsonResponse(
    { success: false, error: { code, message: code.toLowerCase().replace(/_/g, ' '), ...(quota ? { quota } : {}) } },
    HTTP_STATUS[code]
  );

const log = (event: string, fields: Record<string, unknown>) =>
  console.log(JSON.stringify({ fn: 'assess-pronunciation', event, ...fields }));

type AttemptRow = {
  id: string;
  content_id: number;
  pronunciation_score: number | null;
  accuracy_score: number | null;
  fluency_score: number | null;
  completeness_score: number | null;
  recognized_text: string | null;
  word_details: AssessedWord[];
  feedback: PronunciationFeedback;
  created_at: string;
};

const resultResponse = ({
  attemptId,
  contentId,
  referenceText,
  recognizedText,
  scores,
  wordDetails,
  feedback,
  quota,
  replayed
}: {
  attemptId: string;
  contentId: number;
  referenceText: string;
  recognizedText: string;
  scores: AssessmentScores;
  wordDetails: AssessedWord[];
  feedback: PronunciationFeedback;
  quota: Quota | null;
  replayed: boolean;
}) => {
  const { words, insertedWords } = splitInsertedWords(wordDetails);

  return jsonResponse({
    success: true,
    data: {
      attempt_id: attemptId,
      content_id: contentId,
      reference_text: referenceText,
      recognized_text: recognizedText,
      scores,
      words,
      inserted_words: insertedWords,
      feedback,
      quota,
      replayed
    }
  });
};

const readQuota = async (supabase: SupabaseClient, userId: string): Promise<Quota | null> => {
  const { data, error } = await supabase.rpc('speech_quota_state', { p_user_id: userId });
  return error ? null : (data as Quota);
};

const replayStoredAttempt = async (supabase: SupabaseClient, userId: string, requestId: string) => {
  // Always scoped by user_id AND request_id (PRD 7.2).
  const { data, error } = await supabase
    .from('pronunciation_attempts')
    .select(
      'id, content_id, pronunciation_score, accuracy_score, fluency_score, completeness_score, recognized_text, word_details, feedback, created_at, contents(sentence)'
    )
    .eq('user_id', userId)
    .eq('request_id', requestId)
    .maybeSingle();

  if (error) {
    throw new Error(`stored attempt lookup failed: ${error.code ?? 'unknown'}`);
  }

  if (!data) {
    return null;
  }

  // Many-to-one embed: an object at runtime, typed as an array without generated types.
  const row = data as unknown as AttemptRow & { contents: { sentence: string } | { sentence: string }[] | null };
  const embedded = Array.isArray(row.contents) ? row.contents[0] : row.contents;

  return resultResponse({
    attemptId: row.id,
    contentId: row.content_id,
    referenceText: embedded?.sentence ?? '',
    recognizedText: row.recognized_text ?? '',
    scores: {
      pronunciation: row.pronunciation_score,
      accuracy: row.accuracy_score,
      fluency: row.fluency_score,
      completeness: row.completeness_score
    },
    wordDetails: row.word_details ?? [],
    feedback: row.feedback,
    quota: await readQuota(supabase, userId),
    replayed: true
  });
};

const finalizeUsage = async (
  supabase: SupabaseClient,
  usageId: string,
  status: 'no_result' | 'failed' | 'unknown',
  errorCode: string
): Promise<Quota | null> => {
  const { data, error } = await supabase.rpc('finalize_pronunciation_usage', {
    p_usage_id: usageId,
    p_status: status,
    p_error_code: errorCode
  });

  if (error) {
    log('finalize_failed', { status, db_error: error.code ?? 'unknown' });
    return null;
  }

  return ((data as { quota?: Quota }).quota ?? null) as Quota | null;
};

const handle = async (request: Request): Promise<Response> => {
  if (request.method !== 'POST') {
    return jsonResponse({ success: false, error: { code: 'METHOD_NOT_ALLOWED', message: 'method not allowed' } }, 405);
  }

  const supabase = createServiceClient();
  if (!supabase) {
    log('config_missing', { what: 'supabase' });
    return errorResponse('INTERNAL_ERROR');
  }

  // 1. Verified user. The gateway already checked the JWT; this resolves who it belongs to.
  const authorization = request.headers.get('Authorization') ?? '';
  const accessToken = authorization.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
  const { data: userData } = accessToken ? await supabase.auth.getUser(accessToken) : { data: { user: null } };
  const user = userData.user;

  if (!user || user.is_anonymous) {
    return errorResponse('AUTH_REQUIRED');
  }

  const userId = user.id;

  // 2. Feature switch, then consent before touching the audio (D-14).
  const { data: settings, error: settingsError } = await supabase
    .from('speech_settings')
    .select('assessment_enabled, max_recording_ms, max_audio_bytes')
    .eq('id', true)
    .maybeSingle();

  if (settingsError || !settings) {
    log('settings_unavailable', { db_error: settingsError?.code ?? 'missing' });
    return errorResponse('INTERNAL_ERROR');
  }

  const azureKey = Deno.env.get('AZURE_SPEECH_API_KEY') ?? '';
  const azureRegion = Deno.env.get('AZURE_SPEECH_REGION') ?? '';

  if (!settings.assessment_enabled) {
    return errorResponse('FEATURE_DISABLED', await readQuota(supabase, userId));
  }

  if (!azureKey || !azureRegion) {
    log('config_missing', { what: 'azure' });
    return errorResponse('FEATURE_DISABLED', await readQuota(supabase, userId));
  }

  const { data: consented, error: consentError } = await supabase.rpc('has_speech_consent', { p_user_id: userId });
  if (consentError) {
    log('consent_check_failed', { db_error: consentError.code ?? 'unknown' });
    return errorResponse('INTERNAL_ERROR');
  }
  if (!consented) {
    return errorResponse('CONSENT_REQUIRED');
  }

  // Reject oversized bodies before buffering them.
  const maxAudioBytes = Number(settings.max_audio_bytes) || 409600;
  const declaredLength = Number(request.headers.get('content-length') ?? '0');
  if (declaredLength > maxAudioBytes + 16 * 1024) {
    return errorResponse('AUDIO_TOO_LONG');
  }

  // 3. Multipart fields.
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return errorResponse('INVALID_REQUEST');
  }

  const contentIdText = String(form.get('content_id') ?? '');
  const requestId = String(form.get('request_id') ?? '').toLowerCase();
  const audioField = form.get('audio');

  if (!/^[1-9]\d{0,17}$/.test(contentIdText) || !UUID_PATTERN.test(requestId)) {
    return errorResponse('INVALID_REQUEST');
  }

  const contentId = Number(contentIdText);

  // 4. Same request again: return the stored result without calling Azure.
  try {
    const replay = await replayStoredAttempt(supabase, userId, requestId);
    if (replay) {
      log('replayed', {});
      return replay;
    }
  } catch (error) {
    log('replay_lookup_failed', { message: error instanceof Error ? error.message : 'unknown' });
    return errorResponse('INTERNAL_ERROR');
  }

  if (!(audioField instanceof Blob)) {
    return errorResponse('INVALID_AUDIO');
  }

  if (audioField.size > maxAudioBytes) {
    return errorResponse('AUDIO_TOO_LONG');
  }

  // 5-6. WAV format, server-side duration and silence.
  let audio: Uint8Array | null = new Uint8Array(await audioField.arrayBuffer());
  let durationMs: number;

  try {
    const info = parseWav(audio);
    durationMs = info.durationMs;
    const maxDurationMs = Math.min((Number(settings.max_recording_ms) || 10000) + DURATION_SLACK_MS, HARD_MAX_DURATION_MS);

    if (durationMs < MIN_DURATION_MS) {
      return errorResponse('AUDIO_TOO_SHORT');
    }
    if (durationMs > maxDurationMs) {
      return errorResponse('AUDIO_TOO_LONG');
    }

    const level = measurePcm16Level(audio, info);
    if (level.silent) {
      log('silent_audio', { duration_ms: durationMs, peak_dbfs: level.peakFrameDbfs, voiced_ms: level.voicedMs });
      return errorResponse('SILENT_AUDIO');
    }
  } catch (error) {
    if (error instanceof WavFormatError) {
      log('invalid_audio', { reason: error.reason, bytes: audio.byteLength });
      return errorResponse('INVALID_AUDIO');
    }
    throw error;
  }

  // 7. Published sentence (reference text comes from the server, never from the client).
  const { data: content, error: contentError } = await supabase
    .from('contents')
    .select('id, sentence')
    .eq('id', contentId)
    .eq('status', 'published')
    .maybeSingle();

  if (contentError) {
    log('content_lookup_failed', { db_error: contentError.code ?? 'unknown' });
    return errorResponse('INTERNAL_ERROR');
  }
  if (!content) {
    return errorResponse('CONTENT_NOT_FOUND');
  }

  // 8. Atomic reservation: duplicate, in-flight, daily calls, daily quota, monthly budget.
  const { data: reservation, error: reserveError } = await supabase.rpc('reserve_pronunciation_assessment', {
    p_user_id: userId,
    p_request_id: requestId,
    p_content_id: contentId,
    p_duration_ms: durationMs
  });

  if (reserveError) {
    log('reserve_failed', { db_error: reserveError.code ?? 'unknown' });
    return errorResponse('INTERNAL_ERROR');
  }

  const reserved = reservation as { ok: boolean; code?: string; usage_id?: string; quota?: Quota };

  if (!reserved.ok) {
    if (reserved.code === 'ALREADY_COMPLETED') {
      const replay = await replayStoredAttempt(supabase, userId, requestId);
      if (replay) return replay;
    }

    const code = (
      [
        'FEATURE_DISABLED',
        'CONTENT_NOT_FOUND',
        'REQUEST_IN_PROGRESS',
        'CALL_LIMIT_REACHED',
        'DAILY_LIMIT_REACHED',
        'MONTHLY_BUDGET_EXHAUSTED',
        'INVALID_REQUEST'
      ] as const
    ).find((candidate) => candidate === reserved.code);

    log('reservation_refused', { code: reserved.code ?? 'unknown' });
    return errorResponse(code ?? 'INTERNAL_ERROR', reserved.quota ?? (await readQuota(supabase, userId)));
  }

  const usageId = reserved.usage_id as string;

  // 9. Azure (20 s timeout). The buffer reference is dropped right after the call.
  const result = await assessPronunciation({
    apiKey: azureKey,
    region: azureRegion,
    referenceText: content.sentence,
    audio
  });
  audio = null;

  switch (result.kind) {
    case 'no_result': {
      log('azure_no_result', { status: result.recognitionStatus, elapsed_ms: result.elapsedMs, duration_ms: durationMs });
      return errorResponse('NO_SPEECH_DETECTED', await finalizeUsage(supabase, usageId, 'no_result', result.recognitionStatus));
    }
    case 'timeout': {
      log('azure_timeout', { elapsed_ms: result.elapsedMs, duration_ms: durationMs });
      return errorResponse('UPSTREAM_TIMEOUT', await finalizeUsage(supabase, usageId, 'unknown', 'UPSTREAM_TIMEOUT'));
    }
    case 'rate_limited': {
      log('azure_rate_limited', { http_status: result.httpStatus, elapsed_ms: result.elapsedMs });
      return errorResponse('RATE_LIMITED', await finalizeUsage(supabase, usageId, 'failed', 'RATE_LIMITED'));
    }
    case 'auth_error': {
      log('azure_auth_error', { http_status: result.httpStatus });
      const quota = await finalizeUsage(supabase, usageId, 'failed', `AZURE_HTTP_${result.httpStatus}`);
      await supabase.rpc('send_speech_alert', {
        p_alert_key: 'azure-speech-auth',
        p_min_interval: '1 hour',
        p_title: '🚨 Azure 발음 평가 인증 실패',
        p_description: 'Azure Speech가 인증 오류를 돌려주었습니다. 키·리전·구독 상태를 확인해 주세요.',
        p_fields: [{ name: 'HTTP', value: String(result.httpStatus), inline: true }]
      });
      return errorResponse('UPSTREAM_ERROR', quota);
    }
    case 'upstream_error': {
      log('azure_error', { http_status: result.httpStatus, detail: result.detail, elapsed_ms: result.elapsedMs });
      return errorResponse(
        'UPSTREAM_ERROR',
        await finalizeUsage(supabase, usageId, 'failed', result.httpStatus ? `AZURE_HTTP_${result.httpStatus}` : result.detail)
      );
    }
  }

  // 10-11. Feedback, then save the result and mark the call used in one transaction.
  const { assessment } = result;
  const { words } = splitInsertedWords(assessment.words);
  const feedback = buildFeedback({ scores: assessment.scores, words });

  const { data: recorded, error: recordError } = await supabase.rpc('record_pronunciation_attempt', {
    p_usage_id: usageId,
    p_pronunciation_score: assessment.scores.pronunciation,
    p_accuracy_score: assessment.scores.accuracy,
    p_fluency_score: assessment.scores.fluency,
    p_completeness_score: assessment.scores.completeness,
    p_recognized_text: assessment.recognizedText,
    p_word_details: assessment.words,
    p_feedback: feedback
  });

  const saved = recorded as { ok: boolean; attempt_id?: string; quota?: Quota } | null;

  if (recordError || !saved?.ok || !saved.attempt_id) {
    log('record_failed', { db_error: recordError?.code ?? (saved?.ok === false ? 'not_reserved' : 'unknown') });
    // Azure was billed; keep it in the budget without using the daily quota.
    await finalizeUsage(supabase, usageId, 'unknown', 'RECORD_FAILED');
    return errorResponse('INTERNAL_ERROR');
  }

  log('assessed', {
    duration_ms: durationMs,
    elapsed_ms: result.elapsedMs,
    snr: result.snr,
    pronunciation: assessment.scores.pronunciation,
    words: assessment.words.length
  });

  // 12. Standard response.
  return resultResponse({
    attemptId: saved.attempt_id,
    contentId,
    referenceText: content.sentence,
    recognizedText: assessment.recognizedText,
    scores: assessment.scores,
    wordDetails: assessment.words,
    feedback,
    quota: saved.quota ?? null,
    replayed: false
  });
};

Deno.serve(async (request) => {
  try {
    return await handle(request);
  } catch (error) {
    log('unhandled', { message: error instanceof Error ? error.name : 'unknown' });
    return errorResponse('INTERNAL_ERROR');
  }
});
