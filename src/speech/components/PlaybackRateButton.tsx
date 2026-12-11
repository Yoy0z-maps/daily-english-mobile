import { Pressable, StyleSheet, Text } from 'react-native';

import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';

import { nextPlaybackRate } from '../audioSelection';
import { setActivePlaybackRate } from '../audioPlayer';
import { speechCopy } from '../copy';
import { useSpeechPreferences } from '../useSpeechPreferences';

/** Cycles 1.0x → 0.75x → 1.25x. Pitch-corrected playback, no extra files (PRD 4.9). */
export const PlaybackRateButton = () => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const rate = useSpeechPreferences((state) => state.playbackRate);
  const setPlaybackRate = useSpeechPreferences((state) => state.setPlaybackRate);

  return (
    <Pressable
      accessibilityLabel={speechCopy.a11y.rate(rate)}
      accessibilityRole="button"
      hitSlop={4}
      onPress={() => {
        const next = nextPlaybackRate(rate);
        setPlaybackRate(next);
        setActivePlaybackRate(next);
      }}
      style={({ pressed }) => [styles.button, pressed ? styles.pressed : null]}
    >
      <Text style={styles.text}>{rate === 1 ? '1.0' : rate}x</Text>
    </Pressable>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    button: {
      alignItems: 'center',
      backgroundColor: colors.surfaceMuted,
      borderRadius: 999,
      justifyContent: 'center',
      height: 36,
      minWidth: 64,
      paddingHorizontal: 14
    },
    pressed: {
      opacity: 0.7
    },
    text: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '900'
    }
  });
