// Rule-based feedback (docs/voice/COPY.md 6). Stored with the attempt and returned unchanged on retries.

import type { AssessedWord, AssessmentScores } from '../azure/normalize.ts';
import { findPhonemeGuide, normalizePhonemeSymbol } from './phonemeGuide.ts';

export const FEEDBACK_COPY = {
  band: {
    excellent: '매우 자연스럽고 정확한 발음이에요!',
    good: '전반적으로 잘 발음했어요. 일부 단어를 다시 확인해 보세요.',
    fair: '개선이 필요한 단어를 집중적으로 연습해 보세요.',
    poor: '원어민 음성을 0.75배속으로 천천히 듣고 다시 따라 해보세요.',
    none: '이번에는 점수를 매기기 어려웠어요. 다시 녹음해 주세요.'
  },
  dim: {
    accuracy: '단어의 소리를 정확하게 내는 연습이 필요해요. 빨간색·주황색 단어를 원어민 음성과 비교해 보세요.',
    fluency: '중간에 멈추거나 끊기는 부분이 있었어요. 문장을 한 호흡에 자연스럽게 이어서 말해 보세요.',
    completeness: '빠뜨린 단어가 있었어요. 회색으로 표시된 단어까지 모두 읽어 보세요.'
  },
  offScript: '화면의 문장과 다르게 말한 것 같아요. 문장을 그대로 읽어 주세요.',
  word: {
    noneLow: '조금 더 또렷하게 발음해 보세요.',
    mispronunciation: '해당 단어의 발음을 다시 연습해 보세요.',
    omission: '기준 문장에서 해당 단어를 빠뜨렸어요.',
    insertion: '기준 문장에 없는 단어를 발음했어요.',
    unknown: '해당 발음을 정확하게 평가하기 어려워요.'
  },
  noFocus: '따로 연습할 단어가 없어요. 다른 속도로 듣고 더 자연스럽게 말해 보세요.'
} as const;

export const OFF_SCRIPT_COMPLETENESS = 50;
export const DIMENSION_THRESHOLD = 80;
export const FOCUS_WORD_THRESHOLD = 80;
export const FOCUS_WORD_LIMIT = 3;
export const PHONEME_TIP_THRESHOLD = 60;

export type FocusWord = {
  word: string;
  // Position in the reference-order word list, so the app can highlight the right occurrence.
  index: number;
  accuracy: number | null;
  message: string;
  phoneme: string | null;
  tip: string | null;
};

export type PronunciationFeedback = {
  summary: string;
  focus_words: FocusWord[];
  omitted_words: string[];
  no_focus_message: string | null;
};

const bandMessage = (pronunciation: number | null) => {
  if (pronunciation === null) return FEEDBACK_COPY.band.none;
  if (pronunciation >= 90) return FEEDBACK_COPY.band.excellent;
  if (pronunciation >= 80) return FEEDBACK_COPY.band.good;
  if (pronunciation >= 60) return FEEDBACK_COPY.band.fair;
  return FEEDBACK_COPY.band.poor;
};

// Lowest dimension under 80; ties go completeness > accuracy > fluency (R-22).
const weakestDimension = (scores: AssessmentScores) => {
  const ordered = [
    ['completeness', scores.completeness],
    ['accuracy', scores.accuracy],
    ['fluency', scores.fluency]
  ] as const;
  let weakest: (typeof ordered)[number] | null = null;

  for (const entry of ordered) {
    const value = entry[1];
    if (value === null || value >= DIMENSION_THRESHOLD) continue;
    if (weakest === null || value < (weakest[1] as number)) {
      weakest = entry;
    }
  }

  return weakest ? FEEDBACK_COPY.dim[weakest[0]] : null;
};

export const buildSummary = (scores: AssessmentScores) => {
  if (scores.completeness !== null && scores.completeness < OFF_SCRIPT_COMPLETENESS) {
    return FEEDBACK_COPY.offScript;
  }

  const band = bandMessage(scores.pronunciation);
  if (scores.pronunciation === null || scores.pronunciation >= 90) {
    return band;
  }

  const dimension = weakestDimension(scores);
  return dimension ? `${band} ${dimension}` : band;
};

export const wordMessage = (word: Pick<AssessedWord, 'error_type' | 'accuracy'>) => {
  switch (word.error_type) {
    case 'Mispronunciation':
      return FEEDBACK_COPY.word.mispronunciation;
    case 'Omission':
      return FEEDBACK_COPY.word.omission;
    case 'Insertion':
      return FEEDBACK_COPY.word.insertion;
    case 'None':
      return word.accuracy !== null && word.accuracy < FOCUS_WORD_THRESHOLD
        ? FEEDBACK_COPY.word.noneLow
        : FEEDBACK_COPY.word.unknown;
    default:
      return FEEDBACK_COPY.word.unknown;
  }
};

// `words` must be the reference-order list (no insertions).
export const buildFeedback = ({
  scores,
  words
}: {
  scores: AssessmentScores;
  words: AssessedWord[];
}): PronunciationFeedback => {
  // Off script (completeness < 50): the words were not an attempt at this sentence, so word-level
  // practice cards and the omitted-word line would only be noise. The summary says it all [R-104].
  if (scores.completeness !== null && scores.completeness < OFF_SCRIPT_COMPLETENESS) {
    return { summary: FEEDBACK_COPY.offScript, focus_words: [], omitted_words: [], no_focus_message: null };
  }

  // R-24: Mispronunciation or accuracy < 80, never Omission/Insertion; lowest first, then sentence order.
  const candidates = words
    .map((word, index) => ({ word, index }))
    .filter(
      ({ word }) =>
        word.error_type !== 'Omission' &&
        word.error_type !== 'Insertion' &&
        (word.error_type === 'Mispronunciation' || (word.accuracy !== null && word.accuracy < FOCUS_WORD_THRESHOLD))
    )
    .sort((left, right) => {
      const leftScore = left.word.accuracy ?? Number.POSITIVE_INFINITY;
      const rightScore = right.word.accuracy ?? Number.POSITIVE_INFINITY;
      return leftScore - rightScore || left.index - right.index;
    })
    .slice(0, FOCUS_WORD_LIMIT);

  // R-25: per word, the lowest phoneme under 60 with a guide; a guide is used once per result.
  const usedGuides = new Set<string>();
  const focusWords: FocusWord[] = candidates.map(({ word, index }) => {
    const weakest = word.phonemes
      .filter((phoneme) => phoneme.accuracy !== null && phoneme.accuracy < PHONEME_TIP_THRESHOLD)
      .reduce<(typeof word.phonemes)[number] | null>(
        (lowest, phoneme) => (lowest === null || (phoneme.accuracy as number) < (lowest.accuracy as number) ? phoneme : lowest),
        null
      );
    const guide = weakest ? findPhonemeGuide(weakest.phoneme) : null;
    const showTip = guide !== null && !usedGuides.has(guide.ipa);

    if (guide && showTip) {
      usedGuides.add(guide.ipa);
    }

    return {
      word: word.word,
      index,
      accuracy: word.accuracy,
      message: wordMessage(word),
      phoneme: showTip && weakest ? normalizePhonemeSymbol(weakest.phoneme) : null,
      tip: showTip && guide ? guide.tip : null
    };
  });

  return {
    summary: buildSummary(scores),
    focus_words: focusWords,
    omitted_words: words.filter((word) => word.error_type === 'Omission').map((word) => word.word),
    no_focus_message:
      focusWords.length === 0 && scores.pronunciation !== null && scores.pronunciation >= 80
        ? FEEDBACK_COPY.noFocus
        : null
  };
};
