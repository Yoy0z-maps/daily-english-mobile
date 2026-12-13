import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Circle } from 'react-native-svg';

import type { AppTheme } from '@/theme/colors';
import { useThemeColors } from '@/theme/useThemeColors';

import type { AssessmentResult } from '../assessment';
import { assessCopy, speechCopy } from '../copy';
import {
  alignWordsToReference,
  displayScore,
  formatScoreDiff,
  scoreBand,
  wordStatus,
  type DisplayWord
} from '../speakingRules';
import { scoreColor } from './scoreColors';

const RING_SIZE = 120;
const RING_STROKE = 10;

type AssessmentResultViewProps = {
  result: AssessmentResult;
  previousScore: number | null;
  onWordPress: (word: DisplayWord) => void;
  onRetry: () => void;
  onListen: () => void;
};

const ScoreRing = ({ score, colors }: { score: number | null; colors: AppTheme }) => {
  const radius = (RING_SIZE - RING_STROKE) / 2;
  const circumference = 2 * Math.PI * radius;
  const progress = score === null ? 0 : Math.min(Math.max(score, 0), 100) / 100;
  const color = scoreColor(colors, scoreBand(score));

  return (
    <View style={{ alignItems: 'center', height: RING_SIZE, justifyContent: 'center', width: RING_SIZE }}>
      <Svg width={RING_SIZE} height={RING_SIZE} style={StyleSheet.absoluteFill}>
        <Circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={radius} stroke={colors.surfaceMuted} strokeWidth={RING_STROKE} fill="none" />
        <Circle
          cx={RING_SIZE / 2}
          cy={RING_SIZE / 2}
          r={radius}
          stroke={color}
          strokeWidth={RING_STROKE}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - progress)}
          transform={`rotate(-90 ${RING_SIZE / 2} ${RING_SIZE / 2})`}
        />
      </Svg>
      <Text style={{ color: colors.text, fontSize: 36, fontVariant: ['tabular-nums'], fontWeight: '900' }}>
        {score ?? '-'}
      </Text>
    </View>
  );
};

/** UI_SPEC 5: scores, summary, coloured words, extra and missed words, practice cards. */
export const AssessmentResultView = ({ result, previousScore, onWordPress, onRetry, onListen }: AssessmentResultViewProps) => {
  const colors = useThemeColors();
  const styles = createStyles(colors);
  const copy = assessCopy.result;
  const overall = displayScore(result.scores.pronunciation);
  const words = alignWordsToReference(result.reference_text, result.words);
  const omitted = words.filter((word) => word.error_type === 'Omission').map((word) => word.display);
  const bars: { label: string; value: number | null }[] = [
    { label: copy.accuracy, value: displayScore(result.scores.accuracy) },
    { label: copy.fluency, value: displayScore(result.scores.fluency) },
    { label: copy.completeness, value: displayScore(result.scores.completeness) }
  ];

  return (
    <View style={styles.card}>
      <View
        style={styles.scoreHeader}
        accessible
        accessibilityLiveRegion="polite"
        accessibilityLabel={speechCopy.a11y.result(overall, result.feedback.summary)}
      >
        <ScoreRing score={overall} colors={colors} />
        <Text style={styles.overallLabel}>{copy.overall}</Text>
        {previousScore !== null && overall !== null ? (
          <Text style={styles.compare}>{copy.compare(previousScore, overall, formatScoreDiff(previousScore, overall))}</Text>
        ) : null}
      </View>

      <View style={styles.bars}>
        {bars.map((bar) => (
          <View key={bar.label} style={styles.barRow}>
            <Text style={styles.barLabel}>{bar.label}</Text>
            {bar.value === null ? (
              <Text style={styles.barMissing}>{copy.scoreMissing}</Text>
            ) : (
              <>
                <View style={styles.track}>
                  <View
                    style={[
                      styles.fill,
                      { backgroundColor: scoreColor(colors, scoreBand(bar.value)), width: `${Math.max(bar.value, 2)}%` }
                    ]}
                  />
                </View>
                <Text style={styles.barValue}>{bar.value}</Text>
              </>
            )}
          </View>
        ))}
      </View>

      <View style={styles.section}>
        <Text style={styles.summary}>{result.feedback.summary}</Text>
      </View>

      {words.length > 0 ? (
        <View style={styles.section}>
          <View style={styles.wordWrap}>
            {words.map((word) => {
              const status = wordStatus(word);
              const score = displayScore(word.accuracy);
              const isWeak = status === 'poor' || status === 'fair';
              return (
                <Pressable
                  key={`${word.index}-${word.word}`}
                  style={styles.wordChip}
                  accessibilityRole="button"
                  accessibilityLabel={speechCopy.a11y.word(word.display, score, copy.wordStatus[status])}
                  onPress={() => onWordPress(word)}
                >
                  <Text
                    style={[
                      styles.wordText,
                      { color: scoreColor(colors, status) },
                      isWeak && styles.wordUnderline,
                      status === 'omitted' && styles.wordOmitted
                    ]}
                  >
                    {word.display}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          {result.inserted_words.length > 0 ? (
            <View style={styles.insertedRow}>
              <Text style={styles.metaLabel}>{copy.insertedLine}</Text>
              {result.inserted_words.map((word, index) => (
                <View key={`${word.word}-${index}`} style={styles.insertedChip}>
                  <Text style={styles.insertedText}>{word.word}</Text>
                </View>
              ))}
            </View>
          ) : null}
          {omitted.length > 0 ? <Text style={styles.metaLine}>{copy.omittedLine(omitted.join(', '))}</Text> : null}
        </View>
      ) : null}

      {result.feedback.focus_words.length > 0 ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>{copy.focusTitle}</Text>
          {result.feedback.focus_words.map((focus) => {
            const word = words[focus.index];
            return (
              <Pressable
                key={`${focus.index}-${focus.word}`}
                style={styles.focusCard}
                accessibilityRole="button"
                onPress={() => word && onWordPress(word)}
              >
                <Text style={styles.focusTitle}>{copy.focusScore(word?.display ?? focus.word, displayScore(focus.accuracy))}</Text>
                <Text style={styles.focusMessage}>{focus.message}</Text>
                {focus.phoneme && focus.tip ? (
                  <Text style={styles.focusTip}>
                    <Text style={styles.focusPhoneme}>/{focus.phoneme}/ </Text>
                    {focus.tip}
                  </Text>
                ) : null}
              </Pressable>
            );
          })}
        </View>
      ) : result.feedback.no_focus_message ? (
        <View style={styles.section}>
          <Text style={styles.metaLine}>{result.feedback.no_focus_message}</Text>
        </View>
      ) : null}

      <View style={styles.actions}>
        <Pressable style={styles.primaryButton} accessibilityRole="button" onPress={onRetry}>
          <Ionicons name="refresh" size={18} color="#FFFFFF" />
          <Text style={styles.primaryText}>{copy.retry}</Text>
        </Pressable>
        <Pressable style={styles.secondaryButton} accessibilityRole="button" onPress={onListen}>
          <Ionicons name="volume-high" size={18} color={colors.primary} />
          <Text style={styles.secondaryText}>{copy.listenAgain}</Text>
        </Pressable>
      </View>
    </View>
  );
};

const createStyles = (colors: AppTheme) =>
  StyleSheet.create({
    actions: {
      flexDirection: 'row',
      gap: 10,
      marginTop: 18
    },
    barLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '800',
      width: 48
    },
    barMissing: {
      color: colors.textMuted,
      flex: 1,
      fontSize: 13,
      fontWeight: '700'
    },
    barRow: {
      alignItems: 'center',
      flexDirection: 'row',
      gap: 10
    },
    barValue: {
      color: colors.text,
      fontSize: 13,
      fontVariant: ['tabular-nums'],
      fontWeight: '900',
      textAlign: 'right',
      width: 30
    },
    bars: {
      gap: 10,
      marginTop: 18
    },
    card: {
      backgroundColor: colors.surface,
      borderColor: colors.border,
      borderRadius: 28,
      borderWidth: 1,
      padding: 20
    },
    compare: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '800',
      marginTop: 6
    },
    fill: {
      borderRadius: 999,
      height: '100%'
    },
    focusCard: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 18,
      marginTop: 10,
      padding: 14
    },
    focusMessage: {
      color: colors.text,
      fontSize: 14,
      fontWeight: '600',
      lineHeight: 21,
      marginTop: 4
    },
    focusPhoneme: {
      color: colors.text,
      fontWeight: '900'
    },
    focusTip: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '600',
      lineHeight: 20,
      marginTop: 6
    },
    focusTitle: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '900'
    },
    insertedChip: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 999,
      paddingHorizontal: 10,
      paddingVertical: 4
    },
    insertedRow: {
      alignItems: 'center',
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      marginTop: 12
    },
    insertedText: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '800'
    },
    metaLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '800'
    },
    metaLine: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '700',
      lineHeight: 20,
      marginTop: 10
    },
    overallLabel: {
      color: colors.textMuted,
      fontSize: 13,
      fontWeight: '900',
      marginTop: 8
    },
    primaryButton: {
      alignItems: 'center',
      backgroundColor: colors.primary,
      borderRadius: 18,
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      minHeight: 50
    },
    primaryText: {
      color: '#FFFFFF',
      fontSize: 15,
      fontWeight: '900'
    },
    scoreHeader: {
      alignItems: 'center'
    },
    secondaryButton: {
      alignItems: 'center',
      backgroundColor: colors.primarySoft,
      borderRadius: 18,
      flex: 1,
      flexDirection: 'row',
      gap: 6,
      justifyContent: 'center',
      minHeight: 50
    },
    secondaryText: {
      color: colors.primary,
      fontSize: 15,
      fontWeight: '900'
    },
    section: {
      borderTopColor: colors.border,
      borderTopWidth: 1,
      marginTop: 18,
      paddingTop: 16
    },
    sectionTitle: {
      color: colors.text,
      fontSize: 16,
      fontWeight: '900'
    },
    summary: {
      color: colors.text,
      fontSize: 15,
      fontWeight: '700',
      lineHeight: 23
    },
    track: {
      backgroundColor: colors.surfaceMuted,
      borderRadius: 999,
      flex: 1,
      height: 10,
      overflow: 'hidden'
    },
    wordChip: {
      justifyContent: 'center',
      minHeight: 44,
      paddingHorizontal: 3
    },
    wordOmitted: {
      textDecorationLine: 'line-through'
    },
    wordText: {
      fontSize: 22,
      fontWeight: '900'
    },
    wordUnderline: {
      textDecorationLine: 'underline'
    },
    wordWrap: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 4
    }
  });
