// Pure rules for the speaking screen (UI_SPEC 4-6, PRD 17). Kept free of React and native modules.

import type { AssessedWord, AssessmentErrorCode, SpeechQuota } from './assessment';

export type ScoreBand = 'excellent' | 'good' | 'fair' | 'poor' | 'none';
export type WordStatus = ScoreBand | 'omitted';

/** 90+ excellent, 80+ good, 60+ fair, else poor (PRD 5.9). */
export const scoreBand = (score: number | null | undefined): ScoreBand => {
  if (score === null || score === undefined || !Number.isFinite(score)) return 'none';
  if (score >= 90) return 'excellent';
  if (score >= 80) return 'good';
  if (score >= 60) return 'fair';
  return 'poor';
};

export const wordStatus = (word: Pick<AssessedWord, 'accuracy' | 'error_type'>): WordStatus =>
  word.error_type === 'Omission' ? 'omitted' : scoreBand(word.accuracy);

/** Scores are shown as integers (R-26). */
export const displayScore = (score: number | null | undefined) =>
  score === null || score === undefined ? null : Math.round(score);

export type DisplayWord = AssessedWord & { display: string; index: number };

/**
 * Shows the reference sentence's own spelling ("I'll", punctuation) when the word count matches;
 * Azure returns lexical forms ("i'll"). Falls back to Azure's words otherwise.
 */
export const alignWordsToReference = (referenceText: string, words: AssessedWord[]): DisplayWord[] => {
  const tokens = referenceText.trim().split(/\s+/).filter(Boolean);
  const aligned = tokens.length === words.length;
  return words.map((word, index) => ({ ...word, index, display: aligned ? tokens[index] : word.word }));
};

// ---------------------------------------------------------------------------
// Limits
// ---------------------------------------------------------------------------
export type LimitReason = 'daily' | 'calls' | 'monthly' | 'disabled';

export const limitReasonForCode = (code: AssessmentErrorCode): LimitReason | null => {
  switch (code) {
    case 'DAILY_LIMIT_REACHED':
      return 'daily';
    case 'CALL_LIMIT_REACHED':
      return 'calls';
    case 'MONTHLY_BUDGET_EXHAUSTED':
      return 'monthly';
    case 'FEATURE_DISABLED':
      return 'disabled';
    default:
      return null;
  }
};

/** Before submitting: which limit (if any) already blocks an evaluation. */
export const limitReasonForQuota = (quota: SpeechQuota | null): LimitReason | null => {
  if (!quota) return null;
  if (quota.monthly_budget_exhausted) return 'monthly';
  if (!quota.assessment_available) return 'disabled';
  if (quota.calls_remaining_today <= 0) return 'calls';
  if (quota.remaining_today <= 0) return 'daily';
  return null;
};

export type LimitCardKind = 'daily_reward' | 'daily_done' | 'calls' | 'monthly' | 'disabled';

/** UI_SPEC 4.5: the reward button only when the server says a reward is possible and ads can show. */
export const limitCardKind = (reason: LimitReason, quota: SpeechQuota | null, adsAllowed: boolean): LimitCardKind => {
  if (reason === 'monthly') return 'monthly';
  if (reason === 'disabled') return 'disabled';
  if (reason === 'calls') return 'calls';
  return adsAllowed && quota?.reward_available ? 'daily_reward' : 'daily_done';
};

/**
 * R-137: the free evaluations are used up but an ad can still add one, so the screen says so in a
 * gray note. Replaces the "오늘 남은 평가 n회 · 광고로 n회 더" chip.
 */
export const showsRewardNote = (quota: SpeechQuota | null, adsAllowed: boolean) =>
  limitReasonForQuota(quota) === 'daily' && limitCardKind('daily', quota, adsAllowed) === 'daily_reward';

/** The SSV credit shows up as one more reward or a free evaluation left (R-118). */
export const isRewardCredited = (latest: SpeechQuota | null, rewardedBefore: number) =>
  Boolean(latest && (latest.rewarded_today > rewardedBefore || latest.remaining_today > 0));

// ---------------------------------------------------------------------------
// Analytics buckets (PRD 17: ranges only, never raw values)
// ---------------------------------------------------------------------------
export const durationBucket = (ms: number) => {
  if (ms < 2000) return '<2s';
  if (ms < 4000) return '2-4s';
  if (ms < 6000) return '4-6s';
  if (ms < 8000) return '6-8s';
  return '8-10s';
};

export const scoreBucket = (score: number | null | undefined) => {
  if (score === null || score === undefined) return 'none';
  if (score >= 90) return '90-100';
  if (score >= 80) return '80-89';
  if (score >= 60) return '60-79';
  return '0-59';
};

export const latencyBucket = (ms: number) => {
  if (ms < 1000) return '<1s';
  if (ms < 2000) return '1-2s';
  if (ms < 4000) return '2-4s';
  if (ms < 8000) return '4-8s';
  return '8s+';
};

// Why a reward ad failed (R-135). The SDK reports a wrong ad-unit format as `no-fill`, so the
// message is checked first: that was the iOS 2.0.0 outage, and a plain no-fill hid it.
export type RewardAdFailReason =
  | 'format_mismatch'
  | 'no_fill'
  | 'network'
  | 'invalid_request'
  | 'timeout'
  | 'show_failed'
  | 'other';

export const rewardAdErrorCode = (error: unknown) => {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' ? code : undefined;
};

export const classifyRewardAdLoadError = (error: unknown): RewardAdFailReason => {
  const message = (error as { message?: unknown } | null)?.message;
  if (typeof message === 'string' && /doesn't match format/i.test(message)) return 'format_mismatch';
  const code = rewardAdErrorCode(error)?.replace(/^googleMobileAds\//, '');
  if (code === 'no-fill') return 'no_fill';
  if (code === 'network-error') return 'network';
  if (code === 'timeout') return 'timeout';
  if (code === 'invalid-request' || code === 'invalid-argument' || code === 'app-id-missing') {
    return 'invalid_request';
  }
  return 'other';
};

/** "+8" / "-3" / "±0" for the comparison line (UI_SPEC 5, R-07). */
export const formatScoreDiff = (previous: number, current: number) => {
  const diff = Math.round(current) - Math.round(previous);
  return diff > 0 ? `+${diff}` : diff < 0 ? `${diff}` : '±0';
};
