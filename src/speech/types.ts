export type TtsTarget = 'sentence' | 'keyword' | 'example';
export type VoiceKey = 'female' | 'male';
export type PlaybackRate = 0.75 | 1 | 1.25;

export type AudioRef = {
  /** Storage path inside the content-audios bucket. */
  path: string;
  version: number;
};

/** Ready audio only, by target and voice (PRD 4.8). */
export type ExpressionAudios = Partial<Record<TtsTarget, Partial<Record<VoiceKey, AudioRef>>>>;

export const TTS_TARGETS: readonly TtsTarget[] = ['sentence', 'keyword', 'example'];
export const VOICE_KEYS: readonly VoiceKey[] = ['female', 'male'];
