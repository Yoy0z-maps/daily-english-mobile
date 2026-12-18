// Pronunciation assessment API (PRD 7.6, 9.3): quota, consent, reward tokens and evaluation.
// The Supabase client is required lazily so unit tests of the pure helpers need no env.

import { Platform } from 'react-native';
import { create } from 'zustand';

/**
 * The consent text this build shows (assessCopy.consent). Agreeing sends this version, so a newer
 * server version is refused (CONSENT_VERSION_MISMATCH) instead of being agreed with old text.
 */
export const SPEECH_CONSENT_VERSION = 1;

type SupabaseModule = typeof import('@/lib/supabase');
const getSupabase = () => (require('@/lib/supabase') as SupabaseModule).supabase;

export type SpeechQuota = {
  learning_date: string;
  daily_limit: number;
  used_today: number;
  rewarded_today: number;
  remaining_today: number;
  rewarded_remaining_today: number;
  calls_remaining_today: number;
  monthly_budget_exhausted: boolean;
  assessment_available: boolean;
  reward_available: boolean;
  consent_granted: boolean;
  consent_version: number;
  consent_agreed_at: string | null;
};

export type WordErrorType = 'None' | 'Mispronunciation' | 'Omission' | 'Insertion' | 'Other';

export type AssessedWord = {
  word: string;
  accuracy: number | null;
  error_type: WordErrorType;
  phonemes: { phoneme: string; accuracy: number | null }[];
};

export type AssessmentScores = {
  pronunciation: number | null;
  accuracy: number | null;
  fluency: number | null;
  completeness: number | null;
};

export type FocusWord = {
  word: string;
  index: number;
  accuracy: number | null;
  message: string;
  phoneme: string | null;
  tip: string | null;
};

export type AssessmentResult = {
  attempt_id: string;
  content_id: number;
  reference_text: string;
  recognized_text: string;
  scores: AssessmentScores;
  words: AssessedWord[];
  inserted_words: AssessedWord[];
  feedback: {
    summary: string;
    focus_words: FocusWord[];
    omitted_words: string[];
    no_focus_message: string | null;
  };
  quota: SpeechQuota | null;
  replayed: boolean;
};

export type AssessmentErrorCode =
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
  | 'INTERNAL_ERROR'
  // Client-side: the request did not get a usable answer (offline, timeout, unreadable body).
  | 'NETWORK_ERROR'
  | 'UNKNOWN';

export type AssessmentResponse =
  | { ok: true; result: AssessmentResult }
  | { ok: false; code: AssessmentErrorCode; quota: SpeechQuota | null };

const KNOWN_CODES = new Set<AssessmentErrorCode>([
  'AUTH_REQUIRED',
  'CONSENT_REQUIRED',
  'FEATURE_DISABLED',
  'INVALID_REQUEST',
  'INVALID_AUDIO',
  'AUDIO_TOO_SHORT',
  'AUDIO_TOO_LONG',
  'SILENT_AUDIO',
  'CONTENT_NOT_FOUND',
  'REQUEST_IN_PROGRESS',
  'DAILY_LIMIT_REACHED',
  'CALL_LIMIT_REACHED',
  'MONTHLY_BUDGET_EXHAUSTED',
  'NO_SPEECH_DETECTED',
  'RATE_LIMITED',
  'UPSTREAM_TIMEOUT',
  'UPSTREAM_ERROR',
  'INTERNAL_ERROR'
]);

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export const parseQuota = (value: unknown): SpeechQuota | null =>
  isRecord(value) && typeof value.remaining_today === 'number' ? (value as SpeechQuota) : null;

/** Maps an Edge Function answer to a result or an error code (pure, tested). */
export const parseAssessmentResponse = (httpStatus: number, body: unknown): AssessmentResponse => {
  if (isRecord(body) && body.success === true && isRecord(body.data) && isRecord(body.data.scores)) {
    const data = body.data as unknown as AssessmentResult;
    return {
      ok: true,
      result: {
        ...data,
        words: Array.isArray(data.words) ? data.words : [],
        inserted_words: Array.isArray(data.inserted_words) ? data.inserted_words : [],
        quota: parseQuota(data.quota)
      }
    };
  }

  if (isRecord(body) && isRecord(body.error)) {
    const code = body.error.code as AssessmentErrorCode;
    return { ok: false, code: KNOWN_CODES.has(code) ? code : 'UNKNOWN', quota: parseQuota(body.error.quota) };
  }

  // The gateway answers 401 without our JSON shape when the session token is not accepted.
  if (httpStatus === 401) {
    return { ok: false, code: 'AUTH_REQUIRED', quota: null };
  }

  return { ok: false, code: 'UNKNOWN', quota: null };
};

/** Codes where retrying with the same recording and request_id makes sense (COPY.md 5). */
export const isRetryableCode = (code: AssessmentErrorCode) =>
  code === 'UPSTREAM_TIMEOUT' ||
  code === 'UPSTREAM_ERROR' ||
  code === 'RATE_LIMITED' ||
  code === 'NETWORK_ERROR' ||
  code === 'INTERNAL_ERROR' ||
  code === 'REQUEST_IN_PROGRESS' ||
  code === 'UNKNOWN';

/** Codes that need a new recording. */
export const needsNewRecording = (code: AssessmentErrorCode) =>
  code === 'INVALID_AUDIO' ||
  code === 'AUDIO_TOO_SHORT' ||
  code === 'AUDIO_TOO_LONG' ||
  code === 'SILENT_AUDIO' ||
  code === 'NO_SPEECH_DETECTED';

const REQUEST_TIMEOUT_MS = 40_000;

export const submitAssessment = async (input: {
  contentId: number;
  requestId: string;
  uri: string;
}): Promise<AssessmentResponse> => {
  const supabase = getSupabase();
  const { data } = await supabase.auth.getSession();
  const accessToken = data.session?.access_token;
  if (!accessToken) {
    return { ok: false, code: 'AUTH_REQUIRED', quota: null };
  }

  // Expo's fetch (installed globally since SDK 52) does not read React Native's { uri, name, type }
  // parts; it reads any part with bytes(), which expo-file-system's File provides (R-126).
  const { File } = require('expo-file-system') as typeof import('expo-file-system');
  const audio = new File(input.uri);
  if (!audio.exists) {
    return { ok: false, code: 'INVALID_AUDIO', quota: null };
  }
  const form = new FormData();
  form.append('content_id', String(input.contentId));
  form.append('request_id', input.requestId);
  form.append('audio', audio as unknown as Blob);

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(`${process.env.EXPO_PUBLIC_SUPABASE_URL}/functions/v1/assess-pronunciation`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${accessToken}`,
        apikey: process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? ''
      },
      body: form,
      signal: controller.signal
    });
    const body = await response.json().catch(() => null);
    return parseAssessmentResponse(response.status, body);
  } catch {
    return { ok: false, code: 'NETWORK_ERROR', quota: null };
  } finally {
    clearTimeout(timer);
  }
};

// ---------------------------------------------------------------------------
// Quota store: one snapshot shared by the detail card, the speaking screen and settings.
// ---------------------------------------------------------------------------
type QuotaState = { userId: string | null; quota: SpeechQuota | null; error: boolean };

export const useSpeechQuota = create<QuotaState>(() => ({ userId: null, quota: null, error: false }));

export const setSpeechQuota = (userId: string, quota: SpeechQuota | null) => {
  if (quota) useSpeechQuota.setState({ userId, quota, error: false });
};

export const clearSpeechQuota = () => useSpeechQuota.setState({ userId: null, quota: null, error: false });

export const refreshSpeechQuota = async (userId: string): Promise<SpeechQuota | null> => {
  const { data, error } = await getSupabase().rpc('get_pronunciation_quota');
  const quota = error ? null : parseQuota(data);
  if (quota) {
    setSpeechQuota(userId, quota);
  } else if (useSpeechQuota.getState().userId === userId) {
    useSpeechQuota.setState({ error: true });
  } else {
    useSpeechQuota.setState({ userId, quota: null, error: true });
  }
  return quota;
};

export const grantSpeechConsent = async (userId: string, version: number, appVersion: string | null) => {
  const { data, error } = await getSupabase().rpc('grant_speech_consent', {
    p_version: version,
    p_platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : null,
    p_app_version: appVersion
  });
  if (error) throw error;
  const quota = parseQuota(data);
  setSpeechQuota(userId, quota);
  return quota;
};

export const revokeSpeechConsent = async (userId: string) => {
  const { data, error } = await getSupabase().rpc('revoke_speech_consent');
  if (error) throw error;
  const quota = parseQuota(data);
  setSpeechQuota(userId, quota);
  return quota;
};

export type RewardTokenResult =
  | { ok: true; token: string; quota: SpeechQuota | null }
  | { ok: false; code: string; quota: SpeechQuota | null };

export const issueRewardToken = async (): Promise<RewardTokenResult> => {
  const { data, error } = await getSupabase().rpc('issue_assessment_reward_token');
  if (error || !isRecord(data)) {
    return { ok: false, code: 'UNKNOWN', quota: null };
  }
  if (data.ok === true && typeof data.token === 'string') {
    return { ok: true, token: data.token, quota: parseQuota(data.quota) };
  }
  return { ok: false, code: typeof data.code === 'string' ? data.code : 'UNKNOWN', quota: parseQuota(data.quota) };
};

export type RewardClaimResult = { ok: boolean; code: string | null; quota: SpeechQuota | null };

/**
 * Reports that the rewarded ad granted its reward. The server counts the evaluation at once instead
 * of waiting for AdMob's SSV callback, which confirms it later (R-138).
 */
export const claimRewardToken = async (token: string): Promise<RewardClaimResult> => {
  const { data, error } = await getSupabase().rpc('claim_assessment_reward', { p_token: token });
  if (error || !isRecord(data)) {
    return { ok: false, code: 'UNKNOWN', quota: null };
  }
  return {
    ok: data.ok === true,
    code: typeof data.code === 'string' ? data.code : null,
    quota: parseQuota(data.quota)
  };
};
