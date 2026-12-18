import {
  isRetryableCode,
  needsNewRecording,
  parseAssessmentResponse,
  type SpeechQuota
} from '@/speech/assessment';
import {
  alignWordsToReference,
  classifyRewardAdLoadError,
  displayScore,
  durationBucket,
  formatScoreDiff,
  isRewardCredited,
  latencyBucket,
  limitCardKind,
  limitReasonForCode,
  limitReasonForQuota,
  scoreBand,
  scoreBucket,
  showsRewardNote,
  wordStatus
} from '@/speech/speakingRules';

const quota = (overrides: Partial<SpeechQuota> = {}): SpeechQuota => ({
  learning_date: '2026-12-13',
  daily_limit: 2,
  used_today: 0,
  rewarded_today: 0,
  remaining_today: 2,
  rewarded_remaining_today: 3,
  calls_remaining_today: 10,
  monthly_budget_exhausted: false,
  assessment_available: true,
  reward_available: false,
  consent_granted: true,
  consent_version: 1,
  consent_agreed_at: '2026-12-13T00:00:00Z',
  ...overrides
});

describe('parseAssessmentResponse', () => {
  it('reads a successful result', () => {
    const response = parseAssessmentResponse(200, {
      success: true,
      data: {
        attempt_id: 'a',
        content_id: 1,
        reference_text: "I'll look into it.",
        recognized_text: "i'll look into it",
        scores: { pronunciation: 97, accuracy: 95, fluency: 100, completeness: 100 },
        words: [{ word: "i'll", accuracy: 94, error_type: 'None', phonemes: [] }],
        inserted_words: [],
        feedback: { summary: 's', focus_words: [], omitted_words: [], no_focus_message: null },
        quota: quota({ used_today: 1, remaining_today: 1 }),
        replayed: false
      }
    });
    expect(response.ok).toBe(true);
    if (response.ok) {
      expect(response.result.scores.pronunciation).toBe(97);
      expect(response.result.quota?.remaining_today).toBe(1);
    }
  });

  it('reads error codes and the quota that comes with them', () => {
    expect(
      parseAssessmentResponse(429, { success: false, error: { code: 'DAILY_LIMIT_REACHED', message: 'x', quota: quota({ remaining_today: 0 }) } })
    ).toEqual({ ok: false, code: 'DAILY_LIMIT_REACHED', quota: expect.objectContaining({ remaining_today: 0 }) });
    expect(parseAssessmentResponse(400, { success: false, error: { code: 'SOMETHING_NEW' } })).toEqual({
      ok: false,
      code: 'UNKNOWN',
      quota: null
    });
    expect(parseAssessmentResponse(401, { msg: 'Invalid JWT' })).toEqual({ ok: false, code: 'AUTH_REQUIRED', quota: null });
    expect(parseAssessmentResponse(502, null)).toEqual({ ok: false, code: 'UNKNOWN', quota: null });
  });

  it('separates retry-with-same-recording from record-again errors', () => {
    expect(isRetryableCode('UPSTREAM_TIMEOUT')).toBe(true);
    expect(isRetryableCode('NETWORK_ERROR')).toBe(true);
    expect(isRetryableCode('NO_SPEECH_DETECTED')).toBe(false);
    expect(needsNewRecording('NO_SPEECH_DETECTED')).toBe(true);
    expect(needsNewRecording('SILENT_AUDIO')).toBe(true);
    expect(needsNewRecording('UPSTREAM_ERROR')).toBe(false);
  });
});

describe('scores and words', () => {
  it('uses the PRD 5.9 bands and integer display', () => {
    expect([95, 90, 89.9, 80, 79, 60, 59.9, 0, null].map(scoreBand)).toEqual([
      'excellent',
      'excellent',
      'good',
      'good',
      'fair',
      'fair',
      'poor',
      'poor',
      'none'
    ]);
    expect(displayScore(84.6)).toBe(85);
    expect(displayScore(null)).toBeNull();
    expect(wordStatus({ accuracy: null, error_type: 'Omission' })).toBe('omitted');
    expect(wordStatus({ accuracy: 58, error_type: 'Mispronunciation' })).toBe('poor');
  });

  it("shows the reference sentence's spelling when the word count matches", () => {
    const words = [
      { word: "i'll", accuracy: 94, error_type: 'None' as const, phonemes: [] },
      { word: 'look', accuracy: 100, error_type: 'None' as const, phonemes: [] },
      { word: 'into', accuracy: null, error_type: 'Omission' as const, phonemes: [] },
      { word: 'it', accuracy: 88, error_type: 'None' as const, phonemes: [] }
    ];
    expect(alignWordsToReference("I'll look into it.", words).map((word) => word.display)).toEqual([
      "I'll",
      'look',
      'into',
      'it.'
    ]);
    expect(alignWordsToReference('Something else entirely here now.', words).map((word) => word.display)).toEqual([
      "i'll",
      'look',
      'into',
      'it'
    ]);
  });
});

describe('limits (UI_SPEC 4.5)', () => {
  it('maps error codes to limit reasons', () => {
    expect(limitReasonForCode('DAILY_LIMIT_REACHED')).toBe('daily');
    expect(limitReasonForCode('CALL_LIMIT_REACHED')).toBe('calls');
    expect(limitReasonForCode('MONTHLY_BUDGET_EXHAUSTED')).toBe('monthly');
    expect(limitReasonForCode('FEATURE_DISABLED')).toBe('disabled');
    expect(limitReasonForCode('UPSTREAM_ERROR')).toBeNull();
  });

  it('checks the quota before submitting, budget first', () => {
    expect(limitReasonForQuota(quota())).toBeNull();
    expect(limitReasonForQuota(quota({ remaining_today: 0 }))).toBe('daily');
    expect(limitReasonForQuota(quota({ calls_remaining_today: 0 }))).toBe('calls');
    expect(limitReasonForQuota(quota({ monthly_budget_exhausted: true, assessment_available: false, remaining_today: 0 }))).toBe('monthly');
    expect(limitReasonForQuota(quota({ assessment_available: false }))).toBe('disabled');
    expect(limitReasonForQuota(null)).toBeNull();
  });

  it('offers the rewarded ad only when the server allows it and ads can show', () => {
    const rewardable = quota({ remaining_today: 0, reward_available: true });
    expect(limitCardKind('daily', rewardable, true)).toBe('daily_reward');
    expect(limitCardKind('daily', rewardable, false)).toBe('daily_done');
    expect(limitCardKind('daily', quota({ remaining_today: 0, reward_available: false }), true)).toBe('daily_done');
    expect(limitCardKind('monthly', rewardable, true)).toBe('monthly');
    expect(limitCardKind('calls', rewardable, true)).toBe('calls');
    expect(limitCardKind('disabled', rewardable, true)).toBe('disabled');
  });

  it('shows the reward note only when free evaluations are gone and an ad can add one (R-137)', () => {
    const rewardable = quota({ remaining_today: 0, reward_available: true });
    expect(showsRewardNote(rewardable, true)).toBe(true);
    expect(showsRewardNote(rewardable, false)).toBe(false);
    expect(showsRewardNote(quota({ remaining_today: 1, reward_available: false }), true)).toBe(false);
    expect(showsRewardNote(quota({ remaining_today: 0, reward_available: false }), true)).toBe(false);
    expect(showsRewardNote(quota({ remaining_today: 0, reward_available: true, calls_remaining_today: 0 }), true)).toBe(false);
    expect(showsRewardNote(quota({ remaining_today: 0, reward_available: true, monthly_budget_exhausted: true }), true)).toBe(false);
    expect(showsRewardNote(null, true)).toBe(false);
  });

  it('treats one more reward or a free evaluation left as credited', () => {
    expect(isRewardCredited(quota({ remaining_today: 0, rewarded_today: 1 }), 0)).toBe(true);
    expect(isRewardCredited(quota({ remaining_today: 1, rewarded_today: 1 }), 1)).toBe(true);
    expect(isRewardCredited(quota({ remaining_today: 0, rewarded_today: 1 }), 1)).toBe(false);
    expect(isRewardCredited(null, 0)).toBe(false);
  });
});

describe('analytics buckets', () => {
  it('reports ranges, not raw values', () => {
    expect([1500, 3000, 5000, 7000, 10000].map(durationBucket)).toEqual(['<2s', '2-4s', '4-6s', '6-8s', '8-10s']);
    expect([95, 85, 65, 10, null].map(scoreBucket)).toEqual(['90-100', '80-89', '60-79', '0-59', 'none']);
    expect([500, 1500, 3000, 6000, 9000].map(latencyBucket)).toEqual(['<1s', '1-2s', '2-4s', '4-8s', '8s+']);
    expect(formatScoreDiff(76, 84)).toBe('+8');
    expect(formatScoreDiff(84.4, 80)).toBe('-4');
    expect(formatScoreDiff(80, 80.2)).toBe('±0');
  });
});

describe('reward ad failure reasons (R-135)', () => {
  const sdkError = (code: string, message: string) => Object.assign(new Error(`[${code}] ${message}`), { code });

  it('reports a wrong ad-unit format separately even though the SDK calls it no-fill', () => {
    // Exact error the 2.0.0 iOS speech unit (a rewarded interstitial unit) returned.
    expect(
      classifyRewardAdLoadError(
        sdkError('googleMobileAds/no-fill', "Ad unit doesn't match format. <https://support.google.com/admob/answer/9905175#4>")
      )
    ).toBe('format_mismatch');
  });

  it('maps SDK codes to reasons', () => {
    expect(classifyRewardAdLoadError(sdkError('googleMobileAds/no-fill', 'No ad to show.'))).toBe('no_fill');
    expect(classifyRewardAdLoadError(sdkError('googleMobileAds/network-error', 'offline'))).toBe('network');
    expect(classifyRewardAdLoadError(sdkError('googleMobileAds/invalid-request', 'bad unit'))).toBe('invalid_request');
    expect(classifyRewardAdLoadError(sdkError('googleMobileAds/app-id-missing', 'missing'))).toBe('invalid_request');
    expect(classifyRewardAdLoadError(sdkError('googleMobileAds/internal-error', 'oops'))).toBe('other');
  });

  it('treats anything without a code as other', () => {
    expect(classifyRewardAdLoadError(undefined)).toBe('other');
    expect(classifyRewardAdLoadError(new Error('boom'))).toBe('other');
  });
});
