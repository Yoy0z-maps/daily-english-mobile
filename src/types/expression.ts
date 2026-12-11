import type { ExpressionAudios, TtsTarget } from '@/speech/types';

export type ExpressionCategory = 'Daily' | 'Business' | 'Travel' | 'Developer' | 'OPIc';

export type EnglishExpression = {
  /** content_index: the app-facing ID used by learning state and routes. */
  id: number;
  /** contents.id: the database key that TTS audio is attached to. */
  contentId?: number;
  /** Ready TTS audio by target and voice (PRD 4.8). */
  audios?: ExpressionAudios;
  /** Targets with their own text; keyword/example shown as a sentence fallback have no audio (R-76). */
  audioTargets?: TtsTarget[];
  sentence: string;
  meaning: string;
  keyword: string;
  keywordMeaning: string;
  example: string;
  exampleMeaning: string;
  level: 'A2' | 'B1' | 'B2' | 'C1';
  category: ExpressionCategory;
  usageSituations?: string[];
  extraExamples?: Array<{
    sentence: string;
    meaning: string;
  }>;
  toneTip?: string | null;
  aiExplanation?: string | null;
};
