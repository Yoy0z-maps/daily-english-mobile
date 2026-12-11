import {
  audioCacheFileName,
  audioPlaybackKey,
  getAudioTargets,
  nextPlaybackRate,
  parseContentAudios,
  resolveAudio
} from '@/speech/audioSelection';

const readyRow = (target: string, voice: string, version = 1) => ({
  target,
  voice_key: voice,
  audio_path: `contents/10/${target}/${voice}/v${version}-abcd1234.mp3`,
  audio_status: 'ready',
  audio_version: version
});

describe('parseContentAudios', () => {
  it('keeps ready rows by target and voice', () => {
    expect(parseContentAudios([readyRow('sentence', 'female'), readyRow('sentence', 'male', 2)])).toEqual({
      sentence: {
        female: { path: 'contents/10/sentence/female/v1-abcd1234.mp3', version: 1 },
        male: { path: 'contents/10/sentence/male/v2-abcd1234.mp3', version: 2 }
      }
    });
  });

  it('drops rows that are not ready or are malformed', () => {
    expect(
      parseContentAudios([
        { ...readyRow('sentence', 'female'), audio_status: 'pending' },
        { ...readyRow('keyword', 'female'), audio_path: null },
        { ...readyRow('example', 'female'), audio_version: 0 },
        readyRow('title', 'female'),
        readyRow('sentence', 'child'),
        null
      ])
    ).toEqual({});
    expect(parseContentAudios(null)).toEqual({});
    expect(parseContentAudios('nope')).toEqual({});
  });
});

describe('getAudioTargets', () => {
  it('omits keyword and example when the row falls back to the sentence', () => {
    expect(getAudioTargets({ keyword: 'narrow down', example: 'We narrowed it down.' })).toEqual([
      'sentence',
      'keyword',
      'example'
    ]);
    expect(getAudioTargets({ keyword: '  ', example: null })).toEqual(['sentence']);
  });
});

describe('resolveAudio', () => {
  const expression = {
    contentId: 10,
    audioTargets: ['sentence', 'keyword'] as const,
    audios: parseContentAudios([readyRow('sentence', 'female'), readyRow('keyword', 'male')])
  };

  it('uses the preferred voice when it is ready', () => {
    expect(resolveAudio({ ...expression, audioTargets: [...expression.audioTargets] }, 'sentence', 'female')).toEqual({
      state: 'ready',
      voice: 'female',
      path: 'contents/10/sentence/female/v1-abcd1234.mp3',
      version: 1,
      isFallbackVoice: false
    });
  });

  it('falls back to the other voice and flags it', () => {
    expect(resolveAudio({ ...expression, audioTargets: [...expression.audioTargets] }, 'keyword', 'female')).toMatchObject({
      state: 'ready',
      voice: 'male',
      isFallbackVoice: true
    });
  });

  it('is preparing when the target has text but no ready audio, hidden when it has no text', () => {
    const withExample = { ...expression, audioTargets: ['sentence' as const, 'example' as const] };
    expect(resolveAudio(withExample, 'example', 'female')).toEqual({ state: 'preparing' });
    expect(resolveAudio({ ...expression, audioTargets: ['sentence'] }, 'example', 'female')).toEqual({ state: 'hidden' });
    expect(resolveAudio({ audios: expression.audios, audioTargets: ['sentence'] }, 'sentence', 'female')).toEqual({
      state: 'hidden'
    });
  });
});

describe('playback helpers', () => {
  it('cycles 1.0 → 0.75 → 1.25 → 1.0', () => {
    expect(nextPlaybackRate(1)).toBe(0.75);
    expect(nextPlaybackRate(0.75)).toBe(1.25);
    expect(nextPlaybackRate(1.25)).toBe(1);
  });

  it('names cache files and player keys by content, target, voice and version', () => {
    expect(audioCacheFileName(10, 'keyword', 'male', 3)).toBe('10-keyword-male-v3.mp3');
    expect(audioPlaybackKey(10, 'example')).toBe('10:example');
  });
});
