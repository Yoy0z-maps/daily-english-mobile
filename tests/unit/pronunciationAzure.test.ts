import exactSentence from '../fixtures/azure/exact-sentence.json';
import insertion from '../fixtures/azure/insertion.json';
import omission from '../fixtures/azure/omission.json';
import { normalizeAzureResponse, splitInsertedWords } from '../../supabase/functions/_shared/azure/normalize';
import { assessPronunciation, buildAssessmentHeader } from '../../supabase/functions/_shared/azure/pronunciation';

const successOf = (body: unknown) => {
  const outcome = normalizeAzureResponse(body);
  if (outcome.kind !== 'success') {
    throw new Error(`expected success, got ${outcome.kind}`);
  }
  return outcome;
};

describe('normalizeAzureResponse (Phase 0 fixtures, flat Short Audio format)', () => {
  it('reads scores, Lexical text, words and phonemes', () => {
    const { assessment, snr } = successOf(exactSentence);
    expect(assessment.scores).toEqual({ pronunciation: 99.4, accuracy: 99, fluency: 100, completeness: 100 });
    expect(assessment.recognizedText).toBe("let's narrow down our options");
    expect(assessment.words.map((word) => word.word)).toEqual(["let's", 'narrow', 'down', 'our', 'options']);
    expect(assessment.words[1].phonemes).toEqual([
      { phoneme: 'n', accuracy: 100 },
      { phoneme: 'ɛɹ', accuracy: 100 },
      { phoneme: 'oʊ', accuracy: 100 }
    ]);
    expect(typeof snr).toBe('number');
  });

  it('keeps an omitted word in place without a fake 0 accuracy', () => {
    const { assessment } = successOf(omission);
    expect(assessment.scores.completeness).toBe(80);
    expect(assessment.words[2]).toEqual({ word: 'down', accuracy: null, error_type: 'Omission', phonemes: [] });
  });

  it('shows an extra spoken word as a low-scored neighbour (no Insertion from Short Audio)', () => {
    const { assessment } = successOf(insertion);
    expect(assessment.words.find((word) => word.word === 'our')).toMatchObject({ accuracy: 18, error_type: 'Mispronunciation' });
    expect(splitInsertedWords(assessment.words).insertedWords).toEqual([]);
  });
});

describe('normalizeAzureResponse (other shapes)', () => {
  it('accepts the nested PronunciationAssessment format and separates insertions', () => {
    const { assessment } = successOf({
      RecognitionStatus: 'Success',
      NBest: [
        {
          Lexical: 'i think so really',
          PronunciationAssessment: { AccuracyScore: 70, FluencyScore: 90, CompletenessScore: 100, PronScore: 76.04 },
          Words: [
            { Word: 'i', PronunciationAssessment: { AccuracyScore: 95, ErrorType: 'None' } },
            { Word: 'think', PronunciationAssessment: { AccuracyScore: 42, ErrorType: 'Mispronunciation' }, Phonemes: [{ Phoneme: 'θ', PronunciationAssessment: { AccuracyScore: 20 } }] },
            { Word: 'so', PronunciationAssessment: { AccuracyScore: 88, ErrorType: 'None' } },
            { Word: 'really', PronunciationAssessment: { AccuracyScore: 0, ErrorType: 'Insertion' } }
          ]
        }
      ]
    });

    expect(assessment.scores.pronunciation).toBe(76);
    expect(assessment.words[1].phonemes).toEqual([{ phoneme: 'θ', accuracy: 20 }]);
    const { words, insertedWords } = splitInsertedWords(assessment.words);
    expect(words.map((word) => word.word)).toEqual(['i', 'think', 'so']);
    expect(insertedWords.map((word) => word.word)).toEqual(['really']);
  });

  it('leaves scores Azure did not return as null', () => {
    const { assessment } = successOf({
      RecognitionStatus: 'Success',
      NBest: [{ Lexical: 'hello', AccuracyScore: 80, Words: [{ Word: 'hello', AccuracyScore: 80 }] }]
    });
    expect(assessment.scores).toEqual({ pronunciation: null, accuracy: 80, fluency: null, completeness: null });
  });

  it.each([
    [{ RecognitionStatus: 'NoMatch' }, 'no_result'],
    [{ RecognitionStatus: 'InitialSilenceTimeout' }, 'no_result'],
    [{ RecognitionStatus: 'Success', NBest: [] }, 'no_result'],
    [{ RecognitionStatus: 'Success', NBest: [{ Lexical: '' }] }, 'no_result'],
    [{ RecognitionStatus: 'Error' }, 'error'],
    ['not json', 'error']
  ])('classifies %j as %s', (body, kind) => {
    expect(normalizeAzureResponse(body).kind).toBe(kind);
  });
});

describe('assessPronunciation', () => {
  const audio = new Uint8Array([1, 2, 3]);
  const call = (fetchImpl: typeof fetch, timeoutMs?: number) =>
    assessPronunciation({ apiKey: 'test-key', region: 'koreacentral', referenceText: 'Café time.', audio, fetchImpl, timeoutMs });
  const respond = (status: number, body: unknown) =>
    jest.fn(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status })) as unknown as typeof fetch;

  it('sends the documented request and maps a scored response to success', async () => {
    const fetchImpl = respond(200, exactSentence);
    const result = await call(fetchImpl);

    expect(result.kind).toBe('success');
    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0];
    expect(url).toBe(
      'https://koreacentral.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed'
    );
    expect(init.headers['Content-Type']).toBe('audio/wav; codecs=audio/pcm; samplerate=16000');
    expect(init.body).toBe(audio);
  });

  it('encodes the assessment settings as UTF-8 base64 JSON', () => {
    const binary = atob(buildAssessmentHeader('Café time.'));
    const decoded = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0))));
    expect(decoded).toEqual({
      ReferenceText: 'Café time.',
      GradingSystem: 'HundredMark',
      Granularity: 'Phoneme',
      Dimension: 'Comprehensive',
      EnableMiscue: true,
      PhonemeAlphabet: 'IPA'
    });
  });

  it.each([
    [429, 'rate_limited'],
    [401, 'auth_error'],
    [403, 'auth_error'],
    [400, 'upstream_error'],
    [500, 'upstream_error']
  ])('maps HTTP %s to %s', async (status, kind) => {
    expect((await call(respond(status, { error: 'x' }))).kind).toBe(kind);
  });

  it('maps NoMatch to no_result and an unreadable body to upstream_error', async () => {
    expect((await call(respond(200, { RecognitionStatus: 'NoMatch' }))).kind).toBe('no_result');
    expect((await call(respond(200, '<html>'))).kind).toBe('upstream_error');
  });

  it('treats a timeout or network failure as unknown (timeout)', async () => {
    const hanging = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => init.signal?.addEventListener('abort', () => reject(new Error('aborted'))))
    ) as unknown as typeof fetch;
    expect((await call(hanging, 10)).kind).toBe('timeout');

    const offline = jest.fn(async () => {
      throw new TypeError('network');
    }) as unknown as typeof fetch;
    expect((await call(offline)).kind).toBe('timeout');
  });
});
