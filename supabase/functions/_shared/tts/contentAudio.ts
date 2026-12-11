import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { mp3DurationMs } from '../audio/mp3Duration.ts';
import { synthesizeSpeech, TtsError } from './googleTts.ts';
import { normalizeTtsText, TTS_TARGETS, type TtsTarget, type VoiceKey } from './normalizeTtsText.ts';

export const CONTENT_AUDIO_BUCKET = 'content-audios';
const ONE_YEAR_SECONDS = '31536000';

export type ContentAudioKey = {
  contentId: number;
  target: TtsTarget;
  voiceKey: VoiceKey;
};

export type ContentAudioResult = {
  target: TtsTarget;
  voice_key: VoiceKey;
  audio_status: 'ready' | 'failed' | 'skipped';
  audio_path?: string;
  audio_version?: number;
  duration_ms?: number | null;
  reason?: string;
  error?: string;
};

type ClaimResponse =
  | { claimed: false; reason: string }
  | {
      claimed: true;
      claim_token: string;
      source_text: string | null;
      voice_name: string;
      target_version: number;
      previous_path: string | null;
    };

type CompletionResponse = { completed: boolean; reason?: string; previous_path?: string | null };

export const sortByTarget = <T extends { target: string; voice_key: string }>(rows: T[]) =>
  [...rows].sort(
    (left, right) =>
      TTS_TARGETS.indexOf(left.target as TtsTarget) - TTS_TARGETS.indexOf(right.target as TtsTarget) ||
      left.voice_key.localeCompare(right.voice_key)
  );

export const isTtsEnabled = async (supabase: SupabaseClient) => {
  const { data, error } = await supabase.from('speech_settings').select('tts_enabled').eq('id', true).maybeSingle();
  if (error) {
    throw new Error(`speech_settings could not be read: ${error.message}`);
  }
  return data?.tts_enabled === true;
};

const recordUsage = async (
  supabase: SupabaseClient,
  key: ContentAudioKey,
  usage: { requestId: string; characters: number; status: 'success' | 'failed'; errorCode?: string }
) => {
  const { error } = await supabase.from('speech_api_usage').insert({
    request_id: usage.requestId,
    content_id: key.contentId,
    target: key.target,
    voice_key: key.voiceKey,
    provider: 'google',
    operation: 'tts',
    usage_amount: usage.characters,
    usage_unit: 'characters',
    status: usage.status,
    error_code: usage.errorCode ?? null
  });
  if (error) {
    console.warn('TTS usage could not be recorded', error.message);
  }
};

/**
 * Claims one content/target/voice combination, synthesizes it, uploads it and marks it ready.
 * Upload happens before the DB update; a rejected completion deletes the uploaded file (PRD 9.1).
 */
export const processContentAudio = async (
  supabase: SupabaseClient,
  key: ContentAudioKey,
  apiKey: string
): Promise<ContentAudioResult> => {
  const base = { target: key.target, voice_key: key.voiceKey } as const;
  const keyParams = { p_content_id: key.contentId, p_target: key.target, p_voice_key: key.voiceKey };

  const { data: claimData, error: claimError } = await supabase.rpc('claim_content_audio', keyParams);
  if (claimError) {
    console.error('claim_content_audio failed', claimError.message);
    return { ...base, audio_status: 'failed', error: 'CLAIM_FAILED' };
  }

  const claim = claimData as ClaimResponse;
  if (!claim.claimed) {
    return { ...base, audio_status: 'skipped', reason: claim.reason };
  }

  const fail = async (code: string, detail: string): Promise<ContentAudioResult> => {
    console.error(`TTS ${code} for content ${key.contentId} ${key.target}/${key.voiceKey}: ${detail}`);
    const { error } = await supabase.rpc('fail_content_audio', {
      ...keyParams,
      p_claim_token: claim.claim_token,
      p_error: `${code}: ${detail}`.slice(0, 500)
    });
    if (error) {
      console.error('fail_content_audio failed', error.message);
    }
    return { ...base, audio_status: 'failed', error: code };
  };

  const ttsText = normalizeTtsText(key.target, claim.source_text);
  if (!ttsText) {
    return fail('EMPTY_TTS_TEXT', 'Nothing speakable after normalization');
  }

  const requestId = crypto.randomUUID();
  let mp3: Uint8Array;
  try {
    mp3 = await synthesizeSpeech({ apiKey, text: ttsText, voiceName: claim.voice_name });
  } catch (error) {
    const code = error instanceof TtsError ? error.code : 'TTS_UPSTREAM_ERROR';
    await recordUsage(supabase, key, { requestId, characters: 0, status: 'failed', errorCode: code });
    return fail(code, error instanceof Error ? error.message : String(error));
  }
  await recordUsage(supabase, key, { requestId, characters: ttsText.length, status: 'success' });

  const durationMs = mp3DurationMs(mp3);
  const version = Number(claim.target_version);
  // The attempt suffix keeps concurrent or stale attempts from ever writing the same object.
  const audioPath =
    `contents/${key.contentId}/${key.target}/${key.voiceKey}/v${version}-${claim.claim_token.slice(0, 8)}.mp3`;
  const storage = supabase.storage.from(CONTENT_AUDIO_BUCKET);

  const { error: uploadError } = await storage.upload(audioPath, mp3, {
    contentType: 'audio/mpeg',
    cacheControl: ONE_YEAR_SECONDS,
    upsert: false
  });
  if (uploadError) {
    return fail('STORAGE_UPLOAD_FAILED', uploadError.message);
  }

  const { data: completionData, error: completeError } = await supabase.rpc('complete_content_audio', {
    ...keyParams,
    p_claim_token: claim.claim_token,
    p_audio_path: audioPath,
    p_audio_version: version,
    p_voice_name: claim.voice_name,
    p_tts_text: ttsText,
    p_duration_ms: durationMs
  });
  const completion = completionData as CompletionResponse | null;

  if (completeError || !completion?.completed) {
    const { error: removeError } = await storage.remove([audioPath]);
    if (removeError) {
      console.warn('Orphan TTS file could not be removed', audioPath, removeError.message);
    }
    if (completeError) {
      return fail('DB_UPDATE_FAILED', completeError.message);
    }
    return { ...base, audio_status: 'skipped', reason: completion?.reason ?? 'stale_claim' };
  }

  if (completion.previous_path) {
    const { error: removeError } = await storage.remove([completion.previous_path]);
    if (removeError) {
      console.warn('Previous TTS file could not be removed', completion.previous_path, removeError.message);
    }
  }

  return { ...base, audio_status: 'ready', audio_path: audioPath, audio_version: version, duration_ms: durationMs };
};
