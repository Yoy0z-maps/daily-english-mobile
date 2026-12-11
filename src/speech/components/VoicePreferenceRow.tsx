import { Ionicons } from '@expo/vector-icons';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';

import { logAnalyticsEvent } from '@/analytics/AnalyticsProvider';
import { useContent } from '@/content/ContentProvider';
import { useAppStore } from '@/store/useAppStore';
import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';
import { showToast } from '@/ui/Toast';

import { playContentAudio, stopAudio, useAudioPlayerState } from '../audioPlayer';
import { speechCopy, voiceLabel } from '../copy';
import { VOICE_KEYS, type VoiceKey } from '../types';
import { useSpeechPreferences } from '../useSpeechPreferences';

const PREVIEW_KEY = 'settings:voice-preview';

/** Settings > Preferences: voice choice with a preview of today's sentence (UI_SPEC 7, PRD 4.10). */
export const VoicePreferenceRow = () => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const ttsVoice = useSpeechPreferences((state) => state.ttsVoice);
  const setTtsVoice = useSpeechPreferences((state) => state.setTtsVoice);
  const rate = useSpeechPreferences((state) => state.playbackRate);
  const currentExpressionId = useAppStore((state) => state.currentExpressionId);
  const { expressions, getExpressionById } = useContent();
  const status = useAudioPlayerState((state) => (state.activeKey === PREVIEW_KEY ? state.status : 'idle'));

  const todayExpression = getExpressionById(currentExpressionId) ?? expressions[0];
  // Preview plays exactly the chosen voice, so it is disabled rather than falling back.
  const previewAudio = todayExpression?.audios?.sentence?.[ttsVoice];
  const isLoading = status === 'loading';
  const isPlaying = status === 'playing';

  const handleVoiceChange = (voice: VoiceKey) => {
    if (voice === ttsVoice) return;
    stopAudio();
    setTtsVoice(voice);
    logAnalyticsEvent('tts_voice_change', { voice });
  };

  const handlePreview = () => {
    if (isLoading) return;
    if (isPlaying) {
      stopAudio();
      return;
    }
    if (!todayExpression?.contentId || !previewAudio) return;

    void playContentAudio({
      playbackKey: PREVIEW_KEY,
      contentId: todayExpression.contentId,
      target: 'sentence',
      voice: ttsVoice,
      path: previewAudio.path,
      version: previewAudio.version,
      rate
    }).catch(() => showToast(speechCopy.listen.errorToast));
  };

  return (
    <View style={styles.row}>
      <Text style={styles.title}>{speechCopy.settings.voiceTitle}</Text>
      <Text style={styles.description}>{speechCopy.settings.voiceDescription}</Text>
      <View style={styles.controls}>
        <View accessibilityRole="radiogroup" style={styles.segment}>
          {VOICE_KEYS.map((voice) => {
            const isSelected = voice === ttsVoice;
            return (
              <Pressable
                accessibilityRole="radio"
                accessibilityState={{ selected: isSelected }}
                key={voice}
                onPress={() => handleVoiceChange(voice)}
                style={[styles.segmentItem, isSelected ? styles.segmentItemSelected : null]}
              >
                <Text style={[styles.segmentText, isSelected ? styles.segmentTextSelected : null]}>
                  {voiceLabel[voice]}
                </Text>
              </Pressable>
            );
          })}
        </View>
        <Pressable
          accessibilityLabel={isPlaying ? speechCopy.a11y.stop : `${speechCopy.settings.preview}, ${voiceLabel[ttsVoice]} 음성`}
          accessibilityRole="button"
          accessibilityState={{ disabled: !previewAudio || isLoading, busy: isLoading }}
          disabled={!previewAudio || isLoading}
          onPress={handlePreview}
          style={[styles.preview, !previewAudio ? styles.previewDisabled : null]}
        >
          {isLoading ? (
            <ActivityIndicator color={colors.primary} size="small" />
          ) : (
            <Ionicons color={colors.primary} name={isPlaying ? 'stop' : 'play'} size={16} />
          )}
          <Text style={styles.previewText}>
            {previewAudio ? speechCopy.settings.preview : speechCopy.listen.unavailable}
          </Text>
        </Pressable>
      </View>
    </View>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    controls: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 10,
      justifyContent: 'space-between',
      marginTop: 12
    },
    description: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 19,
      marginTop: 4
    },
    preview: {
      alignItems: 'center',
      backgroundColor: colors.primarySoft,
      borderRadius: 999,
      flexDirection: 'row',
      gap: 6,
      minHeight: 40,
      paddingHorizontal: 14
    },
    previewDisabled: {
      opacity: 0.5
    },
    previewText: {
      color: colors.primary,
      fontSize: 14,
      fontWeight: '900'
    },
    row: {
      borderTopColor: colors.border,
      borderTopWidth: 1,
      paddingVertical: 15
    },
    segment: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 999,
      flexDirection: 'row',
      padding: 3
    },
    segmentItem: {
      alignItems: 'center',
      borderRadius: 999,
      justifyContent: 'center',
      minHeight: 36,
      minWidth: 64,
      paddingHorizontal: 14
    },
    segmentItemSelected: {
      backgroundColor: colors.primary
    },
    segmentText: {
      color: colors.textMuted,
      fontSize: 14,
      fontWeight: '900'
    },
    segmentTextSelected: {
      color: '#FFFFFF'
    },
    title: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '900'
    }
  });
