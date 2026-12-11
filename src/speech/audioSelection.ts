import type { EnglishExpression } from '@/types/expression';

import {
  TTS_TARGETS,
  VOICE_KEYS,
  type ExpressionAudios,
  type PlaybackRate,
  type TtsTarget,
  type VoiceKey
} from './types';

type ContentAudioRow = {
  target?: unknown;
  voice_key?: unknown;
  audio_path?: unknown;
  audio_status?: unknown;
  audio_version?: unknown;
};

const isTarget = (value: unknown): value is TtsTarget =>
  typeof value === 'string' && (TTS_TARGETS as readonly string[]).includes(value);

const isVoice = (value: unknown): value is VoiceKey =>
  typeof value === 'string' && (VOICE_KEYS as readonly string[]).includes(value);

/** Keeps only ready, well-formed rows from the content_audios embed. */
export const parseContentAudios = (rows: unknown): ExpressionAudios => {
  const audios: ExpressionAudios = {};
  if (!Array.isArray(rows)) {
    return audios;
  }

  for (const row of rows as ContentAudioRow[]) {
    if (
      !row ||
      row.audio_status !== 'ready' ||
      !isTarget(row.target) ||
      !isVoice(row.voice_key) ||
      typeof row.audio_path !== 'string' ||
      row.audio_path.trim() === '' ||
      typeof row.audio_version !== 'number' ||
      !Number.isInteger(row.audio_version) ||
      row.audio_version < 1
    ) {
      continue;
    }

    audios[row.target] = {
      ...audios[row.target],
      [row.voice_key]: { path: row.audio_path, version: row.audio_version }
    };
  }

  return audios;
};

/** Targets whose own text exists. Fallback text (keyword missing → sentence) has no audio of its own. */
export const getAudioTargets = (row: { keyword: string | null; example: string | null }): TtsTarget[] => [
  'sentence',
  ...(row.keyword?.trim() ? (['keyword'] as const) : []),
  ...(row.example?.trim() ? (['example'] as const) : [])
];

export type AudioAvailability =
  | { state: 'hidden' }
  | { state: 'preparing' }
  | { state: 'ready'; voice: VoiceKey; path: string; version: number; isFallbackVoice: boolean };

/**
 * Picks the audio to play for one target (PRD 4.8):
 * hidden when the target has no text of its own (R-76), the preferred voice when ready,
 * otherwise the other voice, otherwise "preparing".
 */
export const resolveAudio = (
  expression: Pick<EnglishExpression, 'contentId' | 'audios' | 'audioTargets'>,
  target: TtsTarget,
  preferredVoice: VoiceKey
): AudioAvailability => {
  if (!expression.contentId || !expression.audioTargets?.includes(target)) {
    return { state: 'hidden' };
  }

  const byVoice = expression.audios?.[target];
  const preferred = byVoice?.[preferredVoice];
  if (preferred) {
    return { state: 'ready', voice: preferredVoice, ...preferred, isFallbackVoice: false };
  }

  const otherVoice: VoiceKey = preferredVoice === 'female' ? 'male' : 'female';
  const other = byVoice?.[otherVoice];
  if (other) {
    return { state: 'ready', voice: otherVoice, ...other, isFallbackVoice: true };
  }

  return { state: 'preparing' };
};

export const audioPlaybackKey = (contentId: number, target: TtsTarget) => `${contentId}:${target}`;

/** Cache file stem. The version is part of the name, so edited text never reuses an old file (PRD 4.11). */
export const audioCacheStem = (contentId: number, target: TtsTarget, voice: VoiceKey) =>
  `${contentId}-${target}-${voice}`;

export const audioCacheFileName = (contentId: number, target: TtsTarget, voice: VoiceKey, version: number) =>
  `${audioCacheStem(contentId, target, voice)}-v${version}.mp3`;

/** 1.0 → 0.75 → 1.25 → 1.0 (UI_SPEC 1.3). */
export const nextPlaybackRate = (rate: PlaybackRate): PlaybackRate => {
  if (rate === 1) return 0.75;
  if (rate === 0.75) return 1.25;
  return 1;
};
