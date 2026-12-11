import omission from '../fixtures/azure/omission.json';
import type { AssessedWord, AssessmentScores } from '../../supabase/functions/_shared/azure/normalize';
import { normalizeAzureResponse } from '../../supabase/functions/_shared/azure/normalize';
import { buildFeedback, buildSummary, FEEDBACK_COPY } from '../../supabase/functions/_shared/pronunciation/feedback';
import { findPhonemeGuide, PHONEME_GUIDES } from '../../supabase/functions/_shared/pronunciation/phonemeGuide';

const scores = (overrides: Partial<AssessmentScores>): AssessmentScores => ({
  pronunciation: 85,
  accuracy: 85,
  fluency: 85,
  completeness: 100,
  ...overrides
});

const word = (text: string, accuracy: number | null, errorType: AssessedWord['error_type'] = 'None', phonemes: AssessedWord['phonemes'] = []): AssessedWord => ({
  word: text,
  accuracy,
  error_type: errorType,
  phonemes
});

describe('buildSummary (COPY.md 6.1-6.3)', () => {
  it('uses only the off-script message when completeness is under 50', () => {
    expect(buildSummary(scores({ completeness: 40, pronunciation: 30 }))).toBe(FEEDBACK_COPY.offScript);
  });

  it('picks the band and appends the weakest dimension under 80', () => {
    expect(buildSummary(scores({ pronunciation: 95, accuracy: 70 }))).toBe(FEEDBACK_COPY.band.excellent);
    expect(buildSummary(scores({ pronunciation: 85 }))).toBe(FEEDBACK_COPY.band.good);
    expect(buildSummary(scores({ pronunciation: 70, accuracy: 72, fluency: 65 }))).toBe(
      `${FEEDBACK_COPY.band.fair} ${FEEDBACK_COPY.dim.fluency}`
    );
    expect(buildSummary(scores({ pronunciation: 50, accuracy: 60, fluency: 60, completeness: 60 }))).toBe(
      `${FEEDBACK_COPY.band.poor} ${FEEDBACK_COPY.dim.completeness}`
    );
    expect(buildSummary(scores({ pronunciation: 70, accuracy: 60, fluency: 60 }))).toBe(
      `${FEEDBACK_COPY.band.fair} ${FEEDBACK_COPY.dim.accuracy}`
    );
  });

  it('asks for a new recording when there is no overall score', () => {
    expect(buildSummary(scores({ pronunciation: null, accuracy: 50 }))).toBe(FEEDBACK_COPY.band.none);
  });
});

describe('buildFeedback (COPY.md 6.4-6.6)', () => {
  it('handles the Phase 0 omission fixture', () => {
    const outcome = normalizeAzureResponse(omission);
    if (outcome.kind !== 'success') throw new Error('fixture should succeed');
    const feedback = buildFeedback({ scores: outcome.assessment.scores, words: outcome.assessment.words });

    expect(feedback.summary).toBe(`${FEEDBACK_COPY.band.good} ${FEEDBACK_COPY.dim.accuracy}`);
    expect(feedback.omitted_words).toEqual(['down']);
    expect(feedback.focus_words).toEqual([]);
    expect(feedback.no_focus_message).toBe(FEEDBACK_COPY.noFocus);
  });

  it('gives only the off-script summary when another sentence was read', () => {
    expect(
      buildFeedback({
        scores: scores({ pronunciation: 0.2, accuracy: 1, fluency: 0, completeness: 0 }),
        words: [word("I'll", null, 'Omission'), word('into', 4, 'Mispronunciation', [{ phoneme: 'ɪ', accuracy: 3 }])]
      })
    ).toEqual({ summary: FEEDBACK_COPY.offScript, focus_words: [], omitted_words: [], no_focus_message: null });
  });

  it('picks up to three focus words, lowest first, ties in sentence order', () => {
    const feedback = buildFeedback({
      scores: scores({ pronunciation: 65 }),
      words: [
        word('i', 95),
        word('think', 58, 'Mispronunciation'),
        word('this', 70),
        word('is', 70),
        word('a', 82, 'Mispronunciation'),
        word('good', null, 'Omission'),
        word('idea', 40)
      ]
    });

    expect(feedback.focus_words.map((focus) => [focus.word, focus.index])).toEqual([
      ['idea', 6],
      ['think', 1],
      ['this', 2]
    ]);
    expect(feedback.focus_words.map((focus) => focus.message)).toEqual([
      FEEDBACK_COPY.word.noneLow,
      FEEDBACK_COPY.word.mispronunciation,
      FEEDBACK_COPY.word.noneLow
    ]);
    expect(feedback.omitted_words).toEqual(['good']);
    expect(feedback.no_focus_message).toBeNull();
  });

  it('adds the tip for the weakest phoneme under 60, once per phoneme', () => {
    const feedback = buildFeedback({
      scores: scores({ pronunciation: 60 }),
      words: [
        word('think', 30, 'Mispronunciation', [
          { phoneme: 'θ', accuracy: 20 },
          { phoneme: 'ɪ', accuracy: 50 },
          { phoneme: 'ŋ', accuracy: 90 }
        ]),
        word('three', 40, 'Mispronunciation', [
          { phoneme: 'θ', accuracy: 25 },
          { phoneme: 'r', accuracy: 70 }
        ]),
        word('girl', 50, 'Mispronunciation', [
          { phoneme: 'ɡ', accuracy: 45 },
          { phoneme: 'ɝ', accuracy: 70 }
        ]),
        word('ok', 79, 'None', [{ phoneme: 'oʊ', accuracy: 75 }])
      ]
    });

    expect(feedback.focus_words.map((focus) => [focus.word, focus.phoneme, Boolean(focus.tip)])).toEqual([
      ['think', 'θ', true],
      ['three', null, false],
      ['girl', 'g', true]
    ]);
    expect(feedback.focus_words[0].tip).toBe(findPhonemeGuide('θ')?.tip);
  });
});

describe('findPhonemeGuide (PHONEME_GUIDE.md 1, R-87)', () => {
  it('covers 40 phonemes plus 6 combined units', () => {
    expect(PHONEME_GUIDES).toHaveLength(46);
  });

  it.each([
    ['θ', 'θ'],
    ['ɡ', 'g'],
    ['g', 'g'],
    ['iː', 'i'],
    ['ɚ', 'ɝ'],
    ['ər', 'ɝ'],
    ['r', 'ɹ'],
    ['ɑɹ', 'ɑɹ'],
    ['ju', 'ju'],
    ['aɪɹ', 'ɹ'],
    ['eɪə', 'eɪ'],
    ['tʃ', 'tʃ']
  ])('maps %s to the %s guide', (symbol, ipa) => {
    expect(findPhonemeGuide(symbol)?.ipa).toBe(ipa);
  });

  it('returns null when nothing matches', () => {
    expect(findPhonemeGuide('x')).toBeNull();
    expect(findPhonemeGuide('')).toBeNull();
    expect(findPhonemeGuide(null)).toBeNull();
  });
});
