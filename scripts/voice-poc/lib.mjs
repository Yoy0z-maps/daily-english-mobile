// Phase 0 PoC helpers: Google Cloud TTS and Azure pronunciation assessment.
// Keys come from process.env (run with `node --env-file=.env ...`) and are never printed.
import { mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_OUT_DIR = path.join(os.homedir(), 'Downloads', 'daily-english-voice-poc');

export const SAMPLE_TEXTS = {
  sentence: "Let's narrow down our options.",
  keyword: 'narrow down',
  example: 'We narrowed the list down to three candidates.'
};

const requireEnv = (name) => {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`${name} is not set. Run with: node --env-file=.env <script>`);
  }
  return value;
};

const googleHeaders = () => ({
  'Content-Type': 'application/json',
  // Header instead of ?key= so the key never lands in URLs or logs.
  'X-Goog-Api-Key': requireEnv('TTS_GENERATOR_API_KEY')
});

export const ensureDir = async (dir) => {
  await mkdir(dir, { recursive: true });
  return dir;
};

export const listGoogleVoices = async (languageCode = 'en-US') => {
  const response = await fetch(
    `https://texttospeech.googleapis.com/v1/voices?languageCode=${encodeURIComponent(languageCode)}`,
    { headers: googleHeaders() }
  );
  if (!response.ok) {
    throw new Error(`Google voices.list failed: ${response.status} ${await response.text()}`);
  }
  const body = await response.json();
  return body.voices ?? [];
};

/**
 * @param {{ text: string, voiceName: string, languageCode?: string, encoding?: 'MP3' | 'LINEAR16', sampleRateHertz?: number }} input
 * @returns {Promise<Buffer>}
 */
export const synthesizeGoogle = async ({
  text,
  voiceName,
  languageCode = 'en-US',
  encoding = 'MP3',
  sampleRateHertz
}) => {
  const audioConfig = { audioEncoding: encoding };
  if (sampleRateHertz) {
    audioConfig.sampleRateHertz = sampleRateHertz;
  }
  const response = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: googleHeaders(),
    body: JSON.stringify({
      input: { text },
      voice: { languageCode, name: voiceName },
      audioConfig
    })
  });
  if (!response.ok) {
    throw new Error(`Google synthesize failed for ${voiceName}: ${response.status} ${await response.text()}`);
  }
  const body = await response.json();
  return Buffer.from(body.audioContent, 'base64');
};

/**
 * Azure Speech-to-text REST API for short audio with pronunciation assessment.
 * @param {{ wav: Buffer, referenceText: string, sampleRate?: number }} input
 */
export const assessAzure = async ({ wav, referenceText, sampleRate = 16000 }) => {
  const region = requireEnv('AZURE_SPEECH_REGION');
  const params = {
    ReferenceText: referenceText,
    GradingSystem: 'HundredMark',
    Granularity: 'Phoneme',
    Dimension: 'Comprehensive',
    EnableMiscue: true,
    PhonemeAlphabet: 'IPA'
  };
  const url =
    `https://${region}.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1` +
    '?language=en-US&format=detailed';
  const startedAt = Date.now();
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Ocp-Apim-Subscription-Key': requireEnv('AZURE_SPEECH_API_KEY'),
      'Content-Type': `audio/wav; codecs=audio/pcm; samplerate=${sampleRate}`,
      Accept: 'application/json',
      'Pronunciation-Assessment': Buffer.from(JSON.stringify(params), 'utf8').toString('base64')
    },
    body: wav
  });
  const latencyMs = Date.now() - startedAt;
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // keep raw text
  }
  return { status: response.status, latencyMs, json, raw: json ? undefined : text };
};

/** Reads the RIFF header of a PCM WAV buffer. */
export const readWavInfo = (wav) => {
  if (wav.toString('ascii', 0, 4) !== 'RIFF' || wav.toString('ascii', 8, 12) !== 'WAVE') {
    return null;
  }
  let offset = 12;
  let fmt = null;
  while (offset + 8 <= wav.length) {
    const id = wav.toString('ascii', offset, offset + 4);
    const size = wav.readUInt32LE(offset + 4);
    if (id === 'fmt ') {
      fmt = {
        audioFormat: wav.readUInt16LE(offset + 8),
        channels: wav.readUInt16LE(offset + 10),
        sampleRate: wav.readUInt32LE(offset + 12),
        bitsPerSample: wav.readUInt16LE(offset + 22)
      };
    }
    if (id === 'data' && fmt) {
      const bytesPerSecond = fmt.sampleRate * fmt.channels * (fmt.bitsPerSample / 8);
      return { ...fmt, dataBytes: size, durationMs: Math.round((size / bytesPerSecond) * 1000) };
    }
    offset += 8 + size + (size % 2);
  }
  return fmt;
};
