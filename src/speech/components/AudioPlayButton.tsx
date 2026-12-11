import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text } from 'react-native';

import { logAnalyticsEvent } from '@/analytics/AnalyticsProvider';
import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';
import type { EnglishExpression } from '@/types/expression';
import { showToast } from '@/ui/Toast';

import { audioPlaybackKey, resolveAudio } from '../audioSelection';
import { getAudioErrorReason, playContentAudio, stopAudio, useAudioPlayerState } from '../audioPlayer';
import { speechCopy } from '../copy';
import type { TtsTarget } from '../types';
import { useSpeechPreferences } from '../useSpeechPreferences';

type AudioPlayButtonProps = {
  expression: EnglishExpression;
  target: TtsTarget;
  /** icon: card header, mini: keyword/example boxes, pill: detail and speaking screens (UI_SPEC 1.2). */
  variant?: 'icon' | 'mini' | 'pill';
};

export const AudioPlayButton = ({ expression, target, variant = 'icon' }: AudioPlayButtonProps) => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const preferredVoice = useSpeechPreferences((state) => state.ttsVoice);
  const rate = useSpeechPreferences((state) => state.playbackRate);
  const availability = resolveAudio(expression, target, preferredVoice);
  const playbackKey = expression.contentId ? audioPlaybackKey(expression.contentId, target) : '';
  const status = useAudioPlayerState((state) => (state.activeKey === playbackKey ? state.status : 'idle'));

  if (availability.state === 'hidden' || !expression.contentId) {
    return null;
  }

  const contentId = expression.contentId;
  const isUnavailable = availability.state === 'preparing';
  const isLoading = status === 'loading';

  const handlePress = () => {
    if (availability.state !== 'ready' || isLoading) return;
    if (status === 'playing') {
      stopAudio();
      return;
    }

    if (availability.isFallbackVoice) {
      showToast(speechCopy.listen.fallbackToast(availability.voice));
    }

    void playContentAudio({
      playbackKey,
      contentId,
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
  };

  // UI_SPEC 1.2 state table.
  const iconName: keyof typeof Ionicons.glyphMap = isUnavailable
    ? 'volume-mute-outline'
    : status === 'playing'
      ? 'stop'
      : status === 'error'
        ? 'refresh'
        : 'volume-high-outline';
  const label = isUnavailable
    ? speechCopy.listen.unavailable
    : status === 'loading'
      ? speechCopy.listen.loading
      : status === 'playing'
        ? speechCopy.listen.stop
        : status === 'error'
          ? speechCopy.listen.retry
          : speechCopy.listen.play;
  const accessibilityLabel = isUnavailable
    ? speechCopy.listen.unavailable
    : status === 'playing'
      ? speechCopy.a11y.stop
      : status === 'loading'
        ? speechCopy.listen.loading
        : speechCopy.a11y.play(target, availability.voice);

  const content =
    isLoading ? (
      <ActivityIndicator color={variant === 'pill' ? '#FFFFFF' : colors.primary} size="small" />
    ) : (
      <Ionicons
        color={variant === 'pill' ? '#FFFFFF' : isUnavailable ? colors.textMuted : colors.primary}
        name={iconName}
        size={variant === 'mini' ? 16 : 19}
      />
    );

  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="button"
      accessibilityState={{ disabled: isUnavailable || isLoading, busy: isLoading }}
      disabled={isUnavailable || isLoading}
      hitSlop={variant === 'mini' ? 8 : 4}
      onPress={handlePress}
      style={({ pressed }) => [
        variant === 'pill' ? styles.pill : variant === 'mini' ? styles.mini : styles.icon,
        isUnavailable && variant === 'pill' ? styles.pillUnavailable : null,
        pressed ? styles.pressed : null
      ]}
    >
      {content}
      {variant === 'pill' ? (
        <Text style={styles.pillText}>
          {isUnavailable ? label : speechCopy.listen.voiceSuffix(label, availability.voice)}
        </Text>
      ) : null}
    </Pressable>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    icon: {
      alignItems: 'center',
      backgroundColor: colors.primarySoft,
      borderRadius: 999,
      height: 36,
      justifyContent: 'center',
      width: 36
    },
    mini: {
      alignItems: 'center',
      borderRadius: 999,
      height: 28,
      justifyContent: 'center',
      width: 28
    },
    pill: {
      alignItems: 'center',
      alignSelf: 'flex-start',
      backgroundColor: colors.primary,
      borderRadius: 999,
      flexDirection: 'row',
      gap: 10,
      minHeight: 44,
      paddingHorizontal: 18,
      paddingVertical: 8
    },
    pillText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '900'
    },
    pillUnavailable: {
      backgroundColor: colors.textMuted
    },
    pressed: {
      opacity: 0.7
    }
  });
