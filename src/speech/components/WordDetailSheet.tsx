import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';

import type { FocusWord } from '../assessment';
import { assessCopy } from '../copy';
import { findPhonemeGuide } from '../phonemeGuide';
import { displayScore, scoreBand, wordStatus, type DisplayWord } from '../speakingRules';
import { scoreColor } from './scoreColors';
import { SpeechSheet } from './SpeechSheet';

type WordDetailSheetProps = {
  word: DisplayWord | null;
  focus: FocusWord | null;
  onListen: () => void;
  onClose: () => void;
};

/** UI_SPEC 6: phoneme bars and a tip for the lowest phoneme. */
export const WordDetailSheet = ({ word, focus, onListen, onClose }: WordDetailSheetProps) => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const copy = assessCopy.result;

  if (!word) {
    return <SpeechSheet visible={false} onClose={onClose} />;
  }

  const status = wordStatus(word);
  const score = displayScore(word.accuracy);
  const phonemes = word.error_type === 'Omission' ? [] : word.phonemes.filter((item) => item.phoneme);
  const lowest = phonemes
    .filter((item) => item.accuracy !== null)
    .reduce<(typeof phonemes)[number] | null>(
      (min, item) => (min === null || (item.accuracy ?? 100) < (min.accuracy ?? 100) ? item : min),
      null
    );
  // Only weak sounds get a tip, as in the server feedback (< 60).
  const guide = lowest && (lowest.accuracy ?? 100) < 60 ? findPhonemeGuide(lowest.phoneme) : null;
  const statusLine = [copy.wordStatus[status], copy.errorType[word.error_type]].filter(Boolean).join(' · ');

  return (
    <SpeechSheet
      visible
      onClose={onClose}
      footer={
        <View style={styles.footerRow}>
          <Pressable style={styles.listenButton} accessibilityRole="button" onPress={onListen}>
            <Ionicons name="volume-high" size={18} color={colors.primary} />
            <Text style={styles.listenText}>{copy.sheetListen}</Text>
          </Pressable>
          <Pressable style={styles.closeButton} accessibilityRole="button" onPress={onClose}>
            <Text style={styles.closeText}>{copy.sheetClose}</Text>
          </Pressable>
        </View>
      }
    >
      <View style={styles.header}>
        <Text style={styles.word} accessibilityRole="header">
          {word.display}
        </Text>
        {score !== null ? (
          <Text style={[styles.score, { color: scoreColor(colors, status) }]}>{score}점</Text>
        ) : null}
      </View>
      <Text style={styles.status}>{statusLine}</Text>
      {focus?.message ? <Text style={styles.message}>{focus.message}</Text> : null}

      {phonemes.length > 0 ? (
        <View style={styles.phonemes}>
          {phonemes.map((item, index) => {
            const value = displayScore(item.accuracy);
            const color = scoreColor(colors, scoreBand(item.accuracy));
            return (
              <View
                key={`${item.phoneme}-${index}`}
                style={styles.phonemeRow}
                accessible
                accessibilityLabel={`${item.phoneme}, ${value === null ? copy.scoreMissing : `${value}점`}`}
              >
                <Text style={styles.phonemeSymbol}>/{item.phoneme}/</Text>
                <View style={styles.track}>
                  <View style={[styles.fill, { backgroundColor: color, width: `${Math.max(value ?? 0, 2)}%` }]} />
                </View>
                <Text style={styles.phonemeScore}>{value ?? '-'}</Text>
              </View>
            );
          })}
        </View>
      ) : null}

      {guide && lowest ? (
        <View style={styles.tipBox}>
          <Text style={styles.tipTitle}>{copy.phonemeTipTitle(lowest.phoneme)}</Text>
          <Text style={styles.tipBody}>{guide.tip}</Text>
          {guide.examples.length > 0 ? (
            <Text style={styles.tipExamples}>{copy.phonemeExamples(guide.examples.join(', '))}</Text>
          ) : null}
        </View>
      ) : null}
    </SpeechSheet>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    closeButton: {
      alignItems: 'center',
      borderColor: colors.border,
      borderRadius: 18,
      borderWidth: 1,
      flex: 1,
      justifyContent: 'center',
      minHeight: 48
    },
    closeText: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '900'
    },
    fill: {
      borderRadius: 999,
      height: '100%'
    },
    footerRow: {
      flexDirection: 'row',
      gap: 10
    },
    header: {
      alignItems: 'baseline',
      flexDirection: 'row',
      justifyContent: 'space-between'
    },
    listenButton: {
      alignItems: 'center',
      backgroundColor: colors.primarySoft,
      borderRadius: 18,
      flex: 1.4,
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      minHeight: 48
    },
    listenText: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '900'
    },
    message: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 21,
      marginTop: 10
    },
    phonemeRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 10
    },
    phonemeScore: {
      color: colors.text,
      fontSize: 13,
      fontVariant: ['tabular-nums'],
      fontWeight: '800',
      textAlign: 'right',
      width: 30
    },
    phonemeSymbol: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '800',
      width: 52
    },
    phonemes: {
      borderTopColor: colors.border,
      borderTopWidth: 1,
      gap: 10,
      marginTop: 16,
      paddingTop: 16
    },
    score: {
      fontSize: 20,
      fontWeight: '900'
    },
    status: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '800',
      marginTop: 4
    },
    tipBody: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 21,
      marginTop: 6
    },
    tipBox: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 18,
      marginTop: 16,
      padding: 14
    },
    tipExamples: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      marginTop: 8
    },
    tipTitle: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '900'
    },
    track: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 999,
      flex: 1,
      height: 8,
      overflow: 'hidden'
    },
    word: {
      color: colors.text,
      fontSize: 26,
      fontWeight: '900',
      letterSpacing: -0.5
    }
  });
