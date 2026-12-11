// Azure Short Audio pronunciation assessment response → internal format (PRD 5.7, 5.8, 9.3).
// Pure module so it can be tested against the Phase 0 fixtures.

export type WordErrorType = 'None' | 'Mispronunciation' | 'Omission' | 'Insertion' | 'Other';

export type AssessedPhoneme = {
  phoneme: string;
  accuracy: number | null;
};

export type AssessedWord = {
  word: string;
  accuracy: number | null;
  error_type: WordErrorType;
  phonemes: AssessedPhoneme[];
};

export type AssessmentScores = {
  pronunciation: number | null;
  accuracy: number | null;
  fluency: number | null;
  completeness: number | null;
};

export type NormalizedAssessment = {
  scores: AssessmentScores;
  recognizedText: string;
  // Every word in Azure order, insertions included. Stored as word_details.
  words: AssessedWord[];
};

export type AzureRecognitionOutcome =
  | { kind: 'success'; assessment: NormalizedAssessment; snr: number | null }
  | { kind: 'no_result'; recognitionStatus: string }
  | { kind: 'error'; recognitionStatus: string };

type RawRecord = Record<string, unknown>;

const isRecord = (value: unknown): value is RawRecord =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const score = (value: unknown): number | null => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return null;
  }

  return Math.round(Math.min(100, Math.max(0, value)) * 10) / 10;
};

// Scores are flat on NBest[0]/Words[] in Short Audio REST (Phase 0), but the SDK format nests them
// under PronunciationAssessment. Accept both.
const pick = (source: RawRecord, key: string) => {
  const nested = source.PronunciationAssessment;
  if (isRecord(nested) && key in nested) {
    return nested[key];
  }
  return source[key];
};

const ERROR_TYPES = new Set(['None', 'Mispronunciation', 'Omission', 'Insertion']);

const toErrorType = (value: unknown): WordErrorType =>
  typeof value === 'string' && ERROR_TYPES.has(value) ? (value as WordErrorType) : value == null ? 'None' : 'Other';

const toWord = (raw: unknown): AssessedWord | null => {
  if (!isRecord(raw) || typeof raw.Word !== 'string' || raw.Word.trim() === '') {
    return null;
  }

  const phonemes = Array.isArray(raw.Phonemes)
    ? raw.Phonemes.filter(isRecord)
        .filter((phoneme) => typeof phoneme.Phoneme === 'string' && phoneme.Phoneme !== '')
        .map((phoneme) => ({
          phoneme: phoneme.Phoneme as string,
          accuracy: score(pick(phoneme, 'AccuracyScore'))
        }))
    : [];

  const errorType = toErrorType(pick(raw, 'ErrorType'));

  return {
    word: raw.Word.trim().slice(0, 64),
    // An omitted word was not spoken: Azure sends 0, which is not a real accuracy.
    accuracy: errorType === 'Omission' ? null : score(pick(raw, 'AccuracyScore')),
    error_type: errorType,
    phonemes: errorType === 'Omission' ? [] : phonemes.slice(0, 32)
  };
};

const NO_RESULT_STATUSES = new Set(['NoMatch', 'InitialSilenceTimeout', 'BabbleTimeout']);

export const normalizeAzureResponse = (body: unknown): AzureRecognitionOutcome => {
  if (!isRecord(body)) {
    return { kind: 'error', recognitionStatus: 'InvalidResponse' };
  }

  const status = typeof body.RecognitionStatus === 'string' ? body.RecognitionStatus : 'Unknown';

  if (NO_RESULT_STATUSES.has(status)) {
    return { kind: 'no_result', recognitionStatus: status };
  }

  if (status !== 'Success') {
    return { kind: 'error', recognitionStatus: status };
  }

  const best = Array.isArray(body.NBest) && isRecord(body.NBest[0]) ? body.NBest[0] : null;
  if (!best) {
    return { kind: 'no_result', recognitionStatus: 'EmptyNBest' };
  }

  const words = (Array.isArray(best.Words) ? best.Words : []).map(toWord).filter((word): word is AssessedWord => word !== null);
  const scores: AssessmentScores = {
    pronunciation: score(pick(best, 'PronScore')),
    accuracy: score(pick(best, 'AccuracyScore')),
    fluency: score(pick(best, 'FluencyScore')),
    completeness: score(pick(best, 'CompletenessScore'))
  };

  if (Object.values(scores).every((value) => value === null) && words.length === 0) {
    return { kind: 'no_result', recognitionStatus: 'NoScores' };
  }

  // Lexical keeps numbers as words and has no punctuation (R-85).
  const recognizedText = typeof best.Lexical === 'string' ? best.Lexical.trim().slice(0, 1000) : '';
  const snr = typeof body.SNR === 'number' && Number.isFinite(body.SNR) ? Math.round(body.SNR * 10) / 10 : null;

  return { kind: 'success', assessment: { scores, recognizedText, words }, snr };
};

// Splits stored word_details into reference-order words and words the speaker added.
export const splitInsertedWords = (words: AssessedWord[]) => ({
  words: words.filter((word) => word.error_type !== 'Insertion'),
  insertedWords: words.filter((word) => word.error_type === 'Insertion')
});
