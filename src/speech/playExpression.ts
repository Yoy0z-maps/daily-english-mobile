import { logAnalyticsEvent } from '@/analytics/AnalyticsProvider';
import type { EnglishExpression } from '@/types/expression';
import { showToast } from '@/ui/Toast';

import { audioPlaybackKey, resolveAudio } from './audioSelection';
import { getAudioErrorReason, playContentAudio } from './audioPlayer';
import { speechCopy } from './copy';
import type { PlaybackRate, TtsTarget, VoiceKey } from './types';

/**
 * Plays one target of an expression with the preferred voice (or its fallback), with the same
 * toasts and analytics everywhere (UI_SPEC 1.2). Returns false when there is nothing to play.
 */
export const playExpressionAudio = (
  expression: EnglishExpression,
  target: TtsTarget,
  preferredVoice: VoiceKey,
  rate: PlaybackRate
) => {
  const availability = resolveAudio(expression, target, preferredVoice);
  if (availability.state !== 'ready' || !expression.contentId) return false;

  if (availability.isFallbackVoice) {
    showToast(speechCopy.listen.fallbackToast(availability.voice));
  }

  void playContentAudio({
    playbackKey: audioPlaybackKey(expression.contentId, target),
    contentId: expression.contentId,
    target,
    voice: availability.voice,
    path: availability.path,
    version: availability.version,
    rate
  })
    .then((result) => {
      if (!result) return;
      logAnalyticsEvent('tts_play', {
        content_index: expression.id,
        target,
        voice: availability.voice,
        cached: result.cached,
        rate
      });
    })
    .catch((error: unknown) => {
      showToast(speechCopy.listen.errorToast);
      logAnalyticsEvent('tts_play_error', { reason: getAudioErrorReason(error), target });
    });
  return true;
};
