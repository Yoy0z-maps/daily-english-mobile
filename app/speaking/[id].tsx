import { Ionicons } from '@expo/vector-icons';
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { useNavigation, usePreventRemove } from 'expo-router/react-navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  AppState,
  Linking,
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  View
} from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import { useAdMob } from '@/ads/AdMobProvider';
import { logAnalyticsEvent } from '@/analytics/AnalyticsProvider';
import { useContent } from '@/content/ContentProvider';
import {
  claimRewardToken,
  grantSpeechConsent,
  isRetryableCode,
  issueRewardToken,
  needsNewRecording,
  refreshSpeechQuota,
  setSpeechQuota,
  SPEECH_CONSENT_VERSION,
  submitAssessment,
  type AssessmentErrorCode,
  type AssessmentResult,
  type FocusWord,
  type SpeechQuota
} from '@/speech/assessment';
import { stopAudio, playLocalAudio, useAudioPlayerState } from '@/speech/audioPlayer';
import { AssessmentResultView } from '@/speech/components/AssessmentResultView';
import { AudioPlayButton } from '@/speech/components/AudioPlayButton';
import { ConsentSheet } from '@/speech/components/ConsentSheet';
import { PlaybackRateButton } from '@/speech/components/PlaybackRateButton';
import { WordDetailSheet } from '@/speech/components/WordDetailSheet';
import { assessCopy, speechCopy } from '@/speech/copy';
import { MAX_RECORDING_MS } from '@/speech/pcm';
import { playExpressionAudio } from '@/speech/playExpression';
import {
  deleteRecording,
  getMicrophonePermission,
  PronunciationRecorder,
  purgeRecordings,
  RecorderStartError,
  requestMicrophonePermission
} from '@/speech/recorder';
import {
  displayScore,
  durationBucket,
  isRewardCredited,
  latencyBucket,
  limitCardKind,
  limitReasonForCode,
  limitReasonForQuota,
  scoreBucket,
  showsRewardNote,
  type DisplayWord,
  type LimitReason
} from '@/speech/speakingRules';
import { useSpeechPreferences } from '@/speech/useSpeechPreferences';
import { useSpeechQuotaOnFocus } from '@/speech/useSpeechQuotaOnFocus';
import { useSpeechRewardAd } from '@/speech/useSpeechRewardAd';
import { useStopAudioOnBlur } from '@/speech/useStopAudioOnBlur';
import { useAppStore } from '@/store/useAppStore';
import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';
import { showToast } from '@/ui/Toast';

// UI_SPEC 4.2. "loading" is the moment between signing in and the first quota answer.
type Phase =
  | 'loading'
  | 'guest'
  | 'consent_required'
  | 'idle'
  | 'requesting_permission'
  | 'starting'
  | 'permission_denied'
  | 'recording'
  | 'recorded'
  | 'analyzing'
  | 'completed'
  | 'error'
  | 'limit_reached'
  | 'reward_loading'
  | 'reward_pending';

type Recording = { uri: string; durationMs: number; requestId: string };
type RewardCredit = { credited: boolean; quota: SpeechQuota | null };

// Phases whose card already explains the limit, or that come before the quota matters (R-137).
const REWARD_NOTE_HIDDEN = new Set<Phase>([
  'loading',
  'guest',
  'consent_required',
  'analyzing',
  'limit_reached',
  'reward_loading',
  'reward_pending'
]);

const MY_RECORDING_KEY = 'speaking:my-recording';
const REWARD_POLL_MS = 1500;
// Fallback when the claim fails (R-138): the learner records while this runs, so it can wait
// longer than the old 10 s spinner (R-137).
const REWARD_WAIT_MS = 30_000;
const STOP_ENABLE_MS = 1000;
const LEVEL_BARS = 9;
const COUNTDOWN_SIZE = 148;
const COUNTDOWN_STROKE = 8;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Where a signed-in learner starts: consent first, then any limit that already blocks evaluation. */
const entryPhase = (quota: SpeechQuota): { phase: Phase; limit: LimitReason | null } => {
  if (!quota.consent_granted) return { phase: 'consent_required', limit: null };
  const limit = limitReasonForQuota(quota);
  return limit ? { phase: 'limit_reached', limit } : { phase: 'idle', limit: null };
};

export default function SpeakingScreen() {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const navigation = useNavigation();
  const params = useLocalSearchParams<{ id: string }>();
  const { isLoading: isContentLoading, getExpressionById } = useContent();
  const expression = getExpressionById(Number(params.id ?? 0));
  const contentId = expression?.contentId ?? null;
  const { quota, failed: quotaFailed, userId } = useSpeechQuotaOnFocus();
  const { isReady: isAdReady } = useAdMob();
  const isAdminMode = useAppStore((state) => state.isAdminMode);
  const preferredVoice = useSpeechPreferences((state) => state.ttsVoice);
  const rate = useSpeechPreferences((state) => state.playbackRate);
  const myRecordingStatus = useAudioPlayerState((state) => (state.activeKey === MY_RECORDING_KEY ? state.status : 'idle'));
  const { watch } = useSpeechRewardAd();
  useStopAudioOnBlur();

  // Demo account (isAdminMode) has ads off, so it never sees the reward button (UI_SPEC 4.5).
  const adsAllowed = isAdReady && !isAdminMode && Platform.OS !== 'web';

  const [phase, setPhase] = useState<Phase>(userId ? 'loading' : 'guest');
  const [recording, setRecording] = useState<Recording | null>(null);
  const [result, setResult] = useState<AssessmentResult | null>(null);
  const [previousScore, setPreviousScore] = useState<number | null>(null);
  const [errorCode, setErrorCode] = useState<AssessmentErrorCode | null>(null);
  const [limitReason, setLimitReason] = useState<LimitReason | null>(null);
  const [isConsentSheetVisible, setIsConsentSheetVisible] = useState(false);
  const [isSavingConsent, setIsSavingConsent] = useState(false);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [levels, setLevels] = useState<number[]>(() => Array(LEVEL_BARS).fill(0));
  const [canStop, setCanStop] = useState(false);
  const [selectedWord, setSelectedWord] = useState<DisplayWord | null>(null);
  const [isRewardPending, setIsRewardPending] = useState(false);

  const mountedRef = useRef(true);
  const rewardCreditRef = useRef<Promise<RewardCredit> | null>(null);
  const phaseRef = useRef<Phase>(phase);
  const recorderRef = useRef<PronunciationRecorder | null>(null);
  const recordingRef = useRef<Recording | null>(null);
  const stopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startingRef = useRef(false);
  phaseRef.current = phase;
  recordingRef.current = recording;

  const changePhase = useCallback((next: Phase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  /** Deletes the recording file (PRD 5.4: result, re-record, cancel, leaving, backgrounding). */
  const discardRecording = useCallback(() => {
    const current = recordingRef.current;
    if (!current) return;
    if (useAudioPlayerState.getState().activeKey === MY_RECORDING_KEY) stopAudio();
    deleteRecording(current.uri);
    recordingRef.current = null;
    setRecording(null);
  }, []);

  const cancelRecorder = useCallback(() => {
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
    recorderRef.current?.cancel();
    recorderRef.current = null;
  }, []);

  const enterLimit = useCallback(
    (reason: LimitReason, latest: SpeechQuota | null) => {
      setLimitReason(reason);
      changePhase('limit_reached');
      logAnalyticsEvent('assessment_limit_reached', { rewarded_remaining: latest?.rewarded_remaining_today ?? 0 });
    },
    [changePhase]
  );

  // ---------------------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------------------
  useEffect(() => {
    mountedRef.current = true;
    purgeRecordings();
    logAnalyticsEvent('speaking_open', { is_guest: !userId });
    return () => {
      mountedRef.current = false;
      if (stopTimerRef.current) clearTimeout(stopTimerRef.current);
      recorderRef.current?.cancel();
      recorderRef.current = null;
      // A request in flight deletes its own file when it returns.
      if (phaseRef.current !== 'analyzing' && recordingRef.current) deleteRecording(recordingRef.current.uri);
    };
    // Logged once per visit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signing in or out (the login modal returns here).
  useEffect(() => {
    if (!userId) {
      cancelRecorder();
      discardRecording();
      changePhase('guest');
    } else if (phaseRef.current === 'guest') {
      changePhase('loading');
    }
  }, [userId, cancelRecorder, discardRecording, changePhase]);

  // First quota answer decides consent / idle / limit.
  useEffect(() => {
    if (phase === 'loading' && quota) {
      const next = entryPhase(quota);
      if (next.limit) enterLimit(next.limit, quota);
      else changePhase(next.phase);
    }
  }, [phase, quota, enterLimit, changePhase]);

  // Backgrounding stops and drops a recording; an analysis in flight continues (UI_SPEC 4.4).
  // Reward phases are skipped: on Android the ad activity puts the app in the background.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const current = phaseRef.current;
      if (state === 'background') {
        if (current === 'recording') {
          cancelRecorder();
          changePhase('idle');
        }
        if (current === 'recorded' || current === 'error') {
          discardRecording();
          setErrorCode(null);
          changePhase('idle');
        } else if (current === 'limit_reached') {
          discardRecording();
        }
      }
      if (state === 'active' && current === 'permission_denied') {
        void getMicrophonePermission().then((permission) => {
          if (permission !== 'denied' && mountedRef.current && phaseRef.current === 'permission_denied') {
            changePhase('idle');
          }
        });
      }
    });
    return () => subscription.remove();
  }, [cancelRecorder, discardRecording, changePhase]);

  // Leaving while analyzing asks first; the server still finishes and counts it (R-06).
  usePreventRemove(phase === 'analyzing', ({ data }) => {
    Alert.alert(assessCopy.analyze.leaveTitle, assessCopy.analyze.leaveBody, [
      { text: assessCopy.analyze.leaveCancel, style: 'cancel' },
      { text: assessCopy.analyze.leaveConfirm, style: 'destructive', onPress: () => navigation.dispatch(data.action) }
    ]);
  });

  // ---------------------------------------------------------------------------
  // Consent
  // ---------------------------------------------------------------------------
  const handleAgree = async () => {
    if (!userId || isSavingConsent) return;
    setIsSavingConsent(true);
    try {
      const latest = await grantSpeechConsent(userId, SPEECH_CONSENT_VERSION, Constants.expoConfig?.version ?? null);
      logAnalyticsEvent('speech_consent_result', { agreed: true });
      if (!mountedRef.current) return;
      setIsConsentSheetVisible(false);
      const next = latest ? entryPhase(latest) : { phase: 'idle' as Phase, limit: null };
      if (next.limit) enterLimit(next.limit, latest);
      else changePhase(next.phase === 'consent_required' ? 'idle' : next.phase);
    } catch {
      showToast(assessCopy.consent.saveFailed);
    } finally {
      if (mountedRef.current) setIsSavingConsent(false);
    }
  };

  const handleDecline = () => {
    logAnalyticsEvent('speech_consent_result', { agreed: false });
    setIsConsentSheetVisible(false);
  };

  // ---------------------------------------------------------------------------
  // Recording
  // ---------------------------------------------------------------------------
  const finishRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (!recorder) return;
    recorderRef.current = null;
    if (stopTimerRef.current) clearTimeout(stopTimerRef.current);

    const requestId = Crypto.randomUUID();
    let outcome: ReturnType<PronunciationRecorder['finish']>;
    try {
      outcome = recorder.finish(requestId);
    } catch {
      showToast(assessCopy.record.failed);
      changePhase('idle');
      return;
    }

    // Too short or silent: no server call, back to idle (UI_SPEC 4.2).
    if (outcome.kind !== 'ok') {
      showToast(outcome.kind === 'too_short' ? assessCopy.record.tooShort : assessCopy.record.silent);
      changePhase('idle');
      return;
    }

    const next = { uri: outcome.uri, durationMs: outcome.durationMs, requestId };
    recordingRef.current = next;
    setRecording(next);
    changePhase('recorded');
    logAnalyticsEvent('recording_complete', {
      duration_bucket: durationBucket(outcome.durationMs),
      auto_stopped: outcome.autoStopped
    });
    if (outcome.autoStopped) showToast(assessCopy.record.autoStopped);
  }, [changePhase]);

  const startRecording = async () => {
    // A second tap while the microphone is opening must not start another recorder.
    if (startingRef.current) return;
    if (phaseRef.current !== 'idle' && phaseRef.current !== 'permission_denied') return;
    startingRef.current = true;
    try {
      await openRecorder();
    } finally {
      startingRef.current = false;
    }
  };

  const openRecorder = async () => {
    // Playback is stopped by the recorder itself, timed against expo-audio's session release.

    let permission = await getMicrophonePermission();
    if (permission === 'undetermined') {
      changePhase('requesting_permission');
      permission = (await requestMicrophonePermission()) ? 'granted' : 'denied';
    }
    if (!mountedRef.current) return;
    if (permission !== 'granted') {
      changePhase('permission_denied');
      return;
    }

    setElapsedMs(0);
    setLevels(Array(LEVEL_BARS).fill(0));
    setCanStop(false);
    // Opening the microphone waits for the audio session and the first buffer (R-125).
    changePhase('starting');
    const recorder = new PronunciationRecorder({
      onLevel: (level) => setLevels((previous) => [...previous.slice(1), level]),
      onProgress: setElapsedMs,
      // Called from the audio callback: finish on the next tick.
      onLimitReached: () => setTimeout(finishRecording, 0)
    });
    recorderRef.current = recorder;

    try {
      await recorder.start();
    } catch (error) {
      recorderRef.current = null;
      showToast(error instanceof RecorderStartError && error.reason === 'mic_busy' ? assessCopy.record.micBusy : assessCopy.record.failed);
      changePhase('idle');
      return;
    }

    if (!mountedRef.current || AppState.currentState === 'background' || recorderRef.current !== recorder) {
      recorder.cancel();
      return;
    }
    changePhase('recording');
    // The stop button stays disabled for the first second (R-04).
    stopTimerRef.current = setTimeout(() => setCanStop(true), STOP_ENABLE_MS);
  };

  const cancelRecording = () => {
    cancelRecorder();
    changePhase('idle');
  };

  const redo = () => {
    discardRecording();
    setErrorCode(null);
    changePhase('idle');
  };

  const toggleMyRecording = () => {
    if (!recording) return;
    if (myRecordingStatus === 'playing' || myRecordingStatus === 'loading') {
      stopAudio();
      return;
    }
    void playLocalAudio(MY_RECORDING_KEY, recording.uri).catch(() => showToast(speechCopy.listen.errorToast));
  };

  // ---------------------------------------------------------------------------
  // Assessment
  // ---------------------------------------------------------------------------
  const submit = async () => {
    const current = recordingRef.current;
    if (!current || !userId || contentId === null) return;

    // Right after an ad the SSV credit may still be on its way: wait for it here rather than
    // before recording (R-137).
    let known = quota;
    const pendingCredit = rewardCreditRef.current;
    if (pendingCredit && limitReasonForQuota(known) === 'daily') {
      stopAudio();
      changePhase('reward_pending');
      known = (await pendingCredit).quota ?? known;
      if (!mountedRef.current || phaseRef.current !== 'reward_pending') return;
    }

    // No call when the quota already says no; the recording stays for after the ad (UI_SPEC 4.2).
    const blocked = limitReasonForQuota(known);
    if (blocked) {
      enterLimit(blocked, known);
      return;
    }

    stopAudio();
    setErrorCode(null);
    changePhase('analyzing');
    const startedAt = Date.now();
    const response = await submitAssessment({ contentId, requestId: current.requestId, uri: current.uri });

    const latest = response.ok ? response.result.quota : response.quota;
    if (latest) setSpeechQuota(userId, latest);

    if (!mountedRef.current) {
      deleteRecording(current.uri);
      return;
    }

    if (response.ok) {
      discardRecording();
      setPreviousScore(result ? displayScore(result.scores.pronunciation) : null);
      setResult(response.result);
      changePhase('completed');
      logAnalyticsEvent('assessment_result', {
        score_bucket: scoreBucket(response.result.scores.pronunciation),
        latency_bucket: latencyBucket(Date.now() - startedAt)
      });
      return;
    }

    logAnalyticsEvent('assessment_error', { code: response.code });

    if (response.code === 'CONSENT_REQUIRED') {
      discardRecording();
      void refreshSpeechQuota(userId);
      changePhase('consent_required');
      return;
    }

    const limit = limitReasonForCode(response.code);
    if (limit) {
      enterLimit(limit, latest);
      return;
    }

    if (needsNewRecording(response.code)) discardRecording();
    setErrorCode(response.code);
    changePhase('error');
  };

  const retryAfterResult = () => {
    setSelectedWord(null);
    stopAudio();
    // Nothing to record for when no evaluation is left: show the limit card first (R-112).
    const limit = limitReasonForQuota(quota);
    if (limit) enterLimit(limit, quota);
    else changePhase('idle');
  };

  // ---------------------------------------------------------------------------
  // Rewarded ad (PRD 5.10)
  // ---------------------------------------------------------------------------
  const backToRecording = () => {
    setLimitReason(null);
    changePhase(recordingRef.current ? 'recorded' : 'idle');
  };

  /**
   * Claims the watched ad so the server counts the evaluation at once (R-138). Only when the claim
   * fails (no connection, an old server) does it poll until AdMob's SSV callback credits the
   * reward, or REWARD_WAIT_MS passes (R-137).
   */
  const waitForRewardCredit = async (id: string, token: string, rewardedBefore: number): Promise<RewardCredit> => {
    const startedAt = Date.now();
    const claim = await claimRewardToken(token);
    if (claim.quota) setSpeechQuota(id, claim.quota);
    if (claim.ok) {
      logAnalyticsEvent('assessment_reward_credited', { latency_bucket: latencyBucket(Date.now() - startedAt), via: 'claim' });
      return { credited: true, quota: claim.quota };
    }
    console.warn('발음 평가 광고 보상을 바로 반영하지 못해 AdMob 확인을 기다립니다.', claim.code);

    let latest: SpeechQuota | null = claim.quota;
    while (Date.now() - startedAt < REWARD_WAIT_MS) {
      await sleep(REWARD_POLL_MS);
      if (!mountedRef.current) break;
      latest = (await refreshSpeechQuota(id)) ?? latest;
      if (isRewardCredited(latest, rewardedBefore)) {
        logAnalyticsEvent('assessment_reward_credited', { latency_bucket: latencyBucket(Date.now() - startedAt), via: 'ssv' });
        return { credited: true, quota: latest };
      }
    }
    return { credited: false, quota: latest };
  };

  const watchRewardAd = async () => {
    if (!userId || phaseRef.current !== 'limit_reached') return;
    stopAudio();
    changePhase('reward_loading');
    const rewardedBefore = quota?.rewarded_today ?? 0;

    const issued = await issueRewardToken();
    if (issued.quota) setSpeechQuota(userId, issued.quota);
    if (!mountedRef.current) return;
    if (!issued.ok) {
      if (issued.code === 'REWARD_NOT_NEEDED') {
        backToRecording();
        return;
      }
      // Same toast as an ad failure, so log the server code to tell the two apart (R-135).
      console.warn('발음 평가 보상 토큰을 받지 못했습니다.', issued.code);
      showToast(assessCopy.reward.noFillToast);
      changePhase('limit_reached');
      return;
    }

    const { outcome, filled, failReason } = await watch(issued.token);
    logAnalyticsEvent('assessment_reward_offer', {
      shown: outcome !== 'no_fill',
      filled,
      ...(failReason ? { fail_reason: failReason } : {})
    });
    if (!mountedRef.current) return;
    if (outcome !== 'earned') {
      showToast(outcome === 'no_fill' ? assessCopy.reward.noFillToast : assessCopy.reward.notCompletedToast);
      changePhase('limit_reached');
      return;
    }

    // Go straight back to recording while the claim runs in the background (well under a second);
    // submit() waits for it if the learner is faster (R-137, R-138).
    const credit = waitForRewardCredit(userId, issued.token, rewardedBefore);
    rewardCreditRef.current = credit;
    setIsRewardPending(true);
    showToast(assessCopy.reward.creditedToast);
    backToRecording();

    const { credited, quota: latest } = await credit;
    if (rewardCreditRef.current !== credit) return;
    rewardCreditRef.current = null;
    if (!mountedRef.current) return;
    setIsRewardPending(false);
    // Read again: the phase has moved on since the check at the top of this function.
    const phaseNow = phaseRef.current as Phase;
    if (credited || phaseNow === 'guest') return;
    // Not credited in time (rolled back, as for any optimistic update). A learner still at the
    // microphone goes back to the limit card; a recording in progress is caught by submit().
    showToast(assessCopy.reward.delayedToast);
    if (phaseNow === 'idle') enterLimit(limitReasonForQuota(latest) ?? 'daily', latest);
  };

  // ---------------------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------------------
  if (!expression || contentId === null) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <Stack.Screen options={{ title: assessCopy.screenTitle }} />
        <View style={styles.centered}>
          {isContentLoading ? (
            <ActivityIndicator color={colors.primary} />
          ) : (
            <Text style={styles.mutedText}>{assessCopy.error.CONTENT_NOT_FOUND}</Text>
          )}
        </View>
      </SafeAreaView>
    );
  }

  const listenSentence = () => {
    if (!playExpressionAudio(expression, 'sentence', preferredVoice, rate)) {
      showToast(speechCopy.listen.unavailable);
    }
  };

  const remainingSeconds = Math.max(0, Math.ceil((MAX_RECORDING_MS - elapsedMs) / 1000));
  // While a credit is on its way the quota still reads 0, so the note would be wrong (R-137).
  const showRewardNote =
    Boolean(userId && quota?.consent_granted) &&
    !isRewardPending &&
    !REWARD_NOTE_HIDDEN.has(phase) &&
    showsRewardNote(quota, adsAllowed);
  const focusForSelected: FocusWord | null =
    selectedWord && result ? result.feedback.focus_words.find((focus) => focus.index === selectedWord.index) ?? null : null;

  const renderPanel = () => {
    switch (phase) {
      case 'loading':
        if (quotaFailed && !quota) {
          return (
            <View style={styles.panel}>
              <Text style={styles.panelBody}>{assessCopy.error.NETWORK_ERROR}</Text>
              <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => userId && void refreshSpeechQuota(userId)}>
                <Text style={styles.primaryText}>{assessCopy.errorButton.retry}</Text>
              </Pressable>
            </View>
          );
        }
        return (
          <View style={[styles.panel, styles.panelCentered]}>
            <ActivityIndicator color={colors.primary} />
          </View>
        );

      case 'guest':
        return (
          <View style={styles.panel}>
            <Ionicons name="person-circle-outline" size={32} color={colors.primary} />
            <Text style={styles.panelTitle}>{assessCopy.guest.title}</Text>
            <Text style={styles.panelBody}>{assessCopy.guest.body}</Text>
            <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => router.push('/login')}>
              <Text style={styles.primaryText}>{assessCopy.guest.cta}</Text>
            </Pressable>
          </View>
        );

      case 'consent_required':
        return (
          <View style={styles.panel}>
            <Ionicons name="shield-checkmark-outline" size={30} color={colors.primary} />
            <Text style={styles.panelTitle}>{assessCopy.consent.cardTitle}</Text>
            <Text style={styles.panelBody}>{assessCopy.consent.cardBody}</Text>
            <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => setIsConsentSheetVisible(true)}>
              <Text style={styles.primaryText}>{assessCopy.consent.cardCta}</Text>
            </Pressable>
          </View>
        );

      case 'idle':
        return (
          <View style={[styles.panel, styles.panelCentered]}>
            <Pressable
              style={styles.micButton}
              accessibilityRole="button"
              accessibilityLabel={speechCopy.a11y.recordStart}
              onPress={() => void startRecording()}
            >
              <Ionicons name="mic" size={34} color="#FFFFFF" />
            </Pressable>
            <Text style={styles.panelHint}>{assessCopy.record.idleHint}</Text>
            <Text style={styles.panelSub}>{assessCopy.record.idleSub}</Text>
          </View>
        );

      case 'requesting_permission':
        return (
          <View style={[styles.panel, styles.panelCentered]}>
            <ActivityIndicator color={colors.primary} />
          </View>
        );

      case 'permission_denied':
        return (
          <View style={styles.panel}>
            <Ionicons name="mic-off-outline" size={30} color={colors.danger} />
            <Text style={styles.panelTitle}>{assessCopy.permission.deniedTitle}</Text>
            <Text style={styles.panelBody}>{assessCopy.permission.deniedBody}</Text>
            <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => void Linking.openSettings()}>
              <Text style={styles.primaryText}>{assessCopy.permission.openSettings}</Text>
            </Pressable>
          </View>
        );

      // While the microphone opens (about 0.3 s) the recording layout is already shown, so the tap
      // answers at once; only the label says it is not listening yet (R-132).
      case 'starting':
      case 'recording': {
        const preparing = phase === 'starting';
        const radius = (COUNTDOWN_SIZE - COUNTDOWN_STROKE) / 2;
        const circumference = 2 * Math.PI * radius;
        const progress = Math.min(elapsedMs / MAX_RECORDING_MS, 1);
        const announce = !preparing && (remainingSeconds === 5 || remainingSeconds === 3 || remainingSeconds === 0);
        return (
          <View style={[styles.panel, styles.panelCentered]}>
            <Text
              style={styles.countdownText}
              accessibilityLiveRegion={announce ? 'polite' : 'none'}
              accessibilityLabel={preparing ? assessCopy.record.preparing : speechCopy.a11y.remaining(remainingSeconds)}
            >
              {preparing ? assessCopy.record.preparing : assessCopy.record.remaining(remainingSeconds)}
            </Text>
            <View style={styles.countdown}>
              <Svg width={COUNTDOWN_SIZE} height={COUNTDOWN_SIZE} style={StyleSheet.absoluteFill}>
                <Circle
                  cx={COUNTDOWN_SIZE / 2}
                  cy={COUNTDOWN_SIZE / 2}
                  r={radius}
                  stroke={colors.surfaceMuted}
                  strokeWidth={COUNTDOWN_STROKE}
                  fill="none"
                />
                <Circle
                  cx={COUNTDOWN_SIZE / 2}
                  cy={COUNTDOWN_SIZE / 2}
                  r={radius}
                  stroke={colors.danger}
                  strokeWidth={COUNTDOWN_STROKE}
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={`${circumference} ${circumference}`}
                  strokeDashoffset={circumference * progress}
                  transform={`rotate(-90 ${COUNTDOWN_SIZE / 2} ${COUNTDOWN_SIZE / 2})`}
                />
              </Svg>
              <Pressable
                style={[styles.stopButton, !canStop && styles.disabled]}
                disabled={!canStop}
                accessibilityRole="button"
                accessibilityLabel={speechCopy.a11y.recordStop}
                accessibilityState={{ disabled: !canStop }}
                onPress={finishRecording}
              >
                <Ionicons name="stop" size={30} color="#FFFFFF" />
              </Pressable>
            </View>
            <View style={styles.levelRow} importantForAccessibility="no-hide-descendants">
              {levels.map((level, index) => (
                <View key={index} style={[styles.levelBar, { height: 6 + Math.round(level * 30) }]} />
              ))}
            </View>
            <Pressable style={styles.textButton} accessibilityRole="button" onPress={cancelRecording}>
              <Text style={styles.textButtonText}>{assessCopy.record.cancel}</Text>
            </Pressable>
          </View>
        );
      }

      case 'recorded':
        return (
          <View style={styles.panel}>
            <View style={styles.rowButtons}>
              <Pressable style={styles.secondaryButton} accessibilityRole="button" onPress={toggleMyRecording}>
                <Ionicons
                  name={myRecordingStatus === 'playing' ? 'stop' : 'play'}
                  size={18}
                  color={colors.primary}
                />
                <Text style={styles.secondaryText}>{assessCopy.record.playMine}</Text>
              </Pressable>
              <Pressable style={styles.secondaryButton} accessibilityRole="button" onPress={redo}>
                <Ionicons name="refresh" size={18} color={colors.primary} />
                <Text style={styles.secondaryText}>{assessCopy.record.redo}</Text>
              </Pressable>
            </View>
            <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => void submit()}>
              <Text style={styles.primaryText}>{assessCopy.record.submit}</Text>
            </Pressable>
            <Text style={styles.panelSub}>{assessCopy.record.discardHint}</Text>
          </View>
        );

      case 'analyzing':
        return (
          <View style={[styles.panel, styles.panelCentered]} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.panelHint}>{assessCopy.analyze.progress}</Text>
          </View>
        );

      case 'error': {
        const code = errorCode ?? 'UNKNOWN';
        const canRetry = Boolean(recording) && isRetryableCode(code);
        return (
          <View style={styles.panel}>
            <Ionicons name="alert-circle-outline" size={30} color={colors.danger} />
            <Text style={styles.panelBody}>{assessCopy.error[code] ?? assessCopy.error.UNKNOWN}</Text>
            {code === 'AUTH_REQUIRED' ? (
              <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => router.push('/login')}>
                <Text style={styles.primaryText}>{assessCopy.errorButton.login}</Text>
              </Pressable>
            ) : null}
            {canRetry ? (
              <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => void submit()}>
                <Text style={styles.primaryText}>{assessCopy.errorButton.retry}</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={canRetry || code === 'AUTH_REQUIRED' ? styles.textButton : styles.primaryButton}
              accessibilityRole="button"
              onPress={redo}
            >
              <Text style={canRetry || code === 'AUTH_REQUIRED' ? styles.textButtonText : styles.primaryText}>
                {assessCopy.errorButton.rerecord}
              </Text>
            </Pressable>
          </View>
        );
      }

      case 'limit_reached': {
        const kind = limitCardKind(limitReason ?? 'daily', quota, adsAllowed);
        const content = {
          daily_reward: {
            title: assessCopy.limit.dailyTitle,
            body: assessCopy.limit.rewardBody(quota?.rewarded_remaining_today ?? 0)
          },
          daily_done: { title: assessCopy.limit.dailyTitle, body: assessCopy.limit.comeBack },
          calls: { title: assessCopy.limit.callsTitle, body: assessCopy.limit.comeBack },
          monthly: { title: assessCopy.limit.monthlyTitle, body: assessCopy.limit.monthlyBody },
          disabled: { title: assessCopy.limit.disabledTitle, body: assessCopy.limit.disabledBody }
        }[kind];
        return (
          <View style={styles.panel}>
            <Ionicons name="hourglass-outline" size={28} color={colors.primary} />
            <Text style={styles.panelTitle}>{content.title}</Text>
            <Text style={styles.panelBody}>{content.body}</Text>
            {kind === 'daily_reward' ? (
              <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={() => void watchRewardAd()}>
                <Ionicons name="play-circle" size={18} color="#FFFFFF" />
                <Text style={styles.primaryText}>{assessCopy.limit.rewardCta}</Text>
              </Pressable>
            ) : null}
          </View>
        );
      }

      case 'reward_loading':
      case 'reward_pending':
        return (
          <View style={[styles.panel, styles.panelCentered]} accessibilityLiveRegion="polite">
            <ActivityIndicator color={colors.primary} size="large" />
            <Text style={styles.panelHint}>
              {phase === 'reward_loading' ? assessCopy.reward.loading : assessCopy.reward.pending}
            </Text>
          </View>
        );

      case 'completed':
        return null;
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <Stack.Screen options={{ title: assessCopy.screenTitle }} />
      <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
        <View style={styles.sentenceCard}>
          <Text style={styles.sentence}>{expression.sentence}</Text>
          <Text style={styles.meaning}>{expression.meaning}</Text>
          <View style={styles.listenRow}>
            <AudioPlayButton expression={expression} target="sentence" variant="pill" />
            <PlaybackRateButton />
          </View>
        </View>

        {phase === 'completed' && result ? (
          <AssessmentResultView
            result={result}
            previousScore={previousScore}
            onWordPress={setSelectedWord}
            onRetry={retryAfterResult}
            onListen={listenSentence}
          />
        ) : (
          renderPanel()
        )}

        {showRewardNote ? <Text style={styles.rewardNote}>{assessCopy.quota.exhaustedNote}</Text> : null}
      </ScrollView>

      <ConsentSheet
        visible={isConsentSheetVisible}
        isSaving={isSavingConsent}
        onAgree={() => void handleAgree()}
        onDecline={handleDecline}
        onDismiss={() => setIsConsentSheetVisible(false)}
      />
      <WordDetailSheet
        word={selectedWord}
        focus={focusForSelected}
        onListen={listenSentence}
        onClose={() => setSelectedWord(null)}
      />
    </SafeAreaView>
  );
}

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    centered: {
      alignItems: 'center',
      flex: 1,
      justifyContent: 'center',
      padding: 24
    },
    content: {
      gap: 14,
      padding: 20,
      paddingBottom: 40
    },
    countdown: {
      alignItems: 'center',
      height: COUNTDOWN_SIZE,
      justifyContent: 'center',
      marginTop: 10,
      width: COUNTDOWN_SIZE
    },
    countdownText: {
      color: colors.text,
      fontSize: 16,
      fontVariant: ['tabular-nums'],
      fontWeight: '900'
    },
    disabled: {
      opacity: 0.45
    },
    levelBar: {
      backgroundColor: colors.danger,
      borderRadius: 999,
      width: 6
    },
    levelRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 5,
      height: 40,
      marginTop: 12
    },
    listenRow: {
      alignItems: 'center',
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 10,
      marginTop: 14
    },
    meaning: {
      color: colors.textMuted,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 22,
      marginTop: 8
    },
    micButton: {
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: 999,
      height: 72,
      justifyContent: 'center',
      width: 72
    },
    mutedText: {
      color: colors.textMuted,
      fontSize: 15,
      fontWeight: '700',
      textAlign: 'center'
    },
    panel: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 28,
      borderWidth: 1,
      gap: 10,
      padding: 20
    },
    panelBody: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '700',
      lineHeight: 21
    },
    panelCentered: {
      alignItems: 'center',
      minHeight: 200,
      justifyContent: 'center'
    },
    panelHint: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '800',
      marginTop: 8,
      textAlign: 'center'
    },
    panelSub: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      textAlign: 'center'
    },
    panelTitle: {
      color: colors.text,
      fontSize: 18,
      fontWeight: '900',
      letterSpacing: -0.3
    },
    primaryButton: {
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: 18,
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      marginTop: 4,
      minHeight: 50,
      paddingHorizontal: 16
    },
    primaryText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '900'
    },
    rewardNote: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 19,
      paddingHorizontal: 8,
      textAlign: 'center'
    },
    rowButtons: {
      flexDirection: 'row',
      gap: 10
    },
    safeArea: {
      backgroundColor: colors.background,
      flex: 1
    },
    secondaryButton: {
      alignItems: 'center',
      backgroundColor: colors.primarySoft,
      borderRadius: 18,
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      minHeight: 48
    },
    secondaryText: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '900'
    },
    sentence: {
      color: colors.text,
      fontSize: 22,
      fontWeight: '900',
      letterSpacing: -0.4,
      lineHeight: 30
    },
    sentenceCard: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 28,
      borderWidth: 1,
      padding: 20
    },
    stopButton: {
      alignItems: 'center',
      backgroundColor: colors.danger,
      borderRadius: 999,
      height: 76,
      justifyContent: 'center',
      width: 76
    },
    textButton: {
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: 12
    },
    textButtonText: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '800'
    }
  });
