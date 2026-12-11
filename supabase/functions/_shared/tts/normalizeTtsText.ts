// Pure module (no imports) so it runs in Deno and in the app's jest suite.

export type TtsTarget = 'sentence' | 'keyword' | 'example';
export type VoiceKey = 'female' | 'male';

export const TTS_TARGETS: readonly TtsTarget[] = ['sentence', 'keyword', 'example'];
export const VOICE_KEYS: readonly VoiceKey[] = ['female', 'male'];

export const isTtsTarget = (value: unknown): value is TtsTarget =>
  typeof value === 'string' && (TTS_TARGETS as readonly string[]).includes(value);

export const isVoiceKey = (value: unknown): value is VoiceKey =>
  typeof value === 'string' && (VOICE_KEYS as readonly string[]).includes(value);

const collapseWhitespace = (value: string) => value.replace(/\s+/g, ' ').trim();

/**
 * Turns dictionary-style key expressions into speakable text (PRD 4.7, R-72).
 * Sentences and examples are read as written; only whitespace is tidied.
 * Returns null when nothing speakable remains (stored as EMPTY_TTS_TEXT).
 */
export const normalizeTtsText = (target: TtsTarget, source: string | null | undefined): string | null => {
  if (typeof source !== 'string') {
    return null;
  }

  let text = source.normalize('NFKC');

  if (target === 'keyword') {
    text = text
      .replace(/[~〜～]/g, ' ')
      .replace(/…|\.{3,}/g, ' ')
      .replace(/[()[\]{}]/g, ' ')
      .replace(/\bsb\b\.?/gi, 'somebody')
      .replace(/\bsth\b\.?/gi, 'something')
      .replace(/\s*\/\s*/g, ', ');
    text = collapseWhitespace(text)
      .replace(/\s+([,.!?])/g, '$1')
      .replace(/,{2,}/g, ',')
      .replace(/^[,\s]+|[,\s]+$/g, '');
  }

  text = collapseWhitespace(text);

  return /[A-Za-z]/.test(text) ? text : null;
};
