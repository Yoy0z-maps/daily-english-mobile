// WAV (RIFF, PCM 16-bit) parsing and silence detection for pronunciation assessment uploads.
// Pure module (no Deno APIs) so it can be unit-tested from Jest. Audio bytes are only read here,
// never copied or logged (D-13).

export const ASSESSMENT_SAMPLE_RATE = 16000;
export const ASSESSMENT_CHANNELS = 1;
export const ASSESSMENT_BITS_PER_SAMPLE = 16;

export type WavInfo = {
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  dataOffset: number;
  dataBytes: number;
  durationMs: number;
};

export type WavErrorCode = 'INVALID_AUDIO';

export class WavFormatError extends Error {
  readonly code: WavErrorCode = 'INVALID_AUDIO';

  constructor(readonly reason: string) {
    super(`Invalid WAV: ${reason}`);
    this.name = 'WavFormatError';
  }
}

const readTag = (view: DataView, offset: number) =>
  String.fromCharCode(
    view.getUint8(offset),
    view.getUint8(offset + 1),
    view.getUint8(offset + 2),
    view.getUint8(offset + 3)
  );

// Walks the RIFF chunks instead of assuming a 44-byte header, so a LIST chunk does not break it.
// Only uncompressed PCM, 16 kHz, mono, 16-bit is accepted (PRD 5.5): anything else is rejected
// rather than converted, so a renamed M4A/AAC file cannot pass.
export const parseWav = (bytes: Uint8Array): WavInfo => {
  if (bytes.byteLength < 44) {
    throw new WavFormatError('too_small');
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  if (readTag(view, 0) !== 'RIFF' || readTag(view, 8) !== 'WAVE') {
    throw new WavFormatError('not_riff_wave');
  }

  let offset = 12;
  let format: { audioFormat: number; channels: number; sampleRate: number; bitsPerSample: number; blockAlign: number } | null =
    null;

  while (offset + 8 <= bytes.byteLength) {
    const chunkId = readTag(view, offset);
    const chunkSize = view.getUint32(offset + 4, true);
    const bodyOffset = offset + 8;

    if (chunkId === 'fmt ') {
      if (chunkSize < 16 || bodyOffset + 16 > bytes.byteLength) {
        throw new WavFormatError('bad_fmt_chunk');
      }

      format = {
        audioFormat: view.getUint16(bodyOffset, true),
        channels: view.getUint16(bodyOffset + 2, true),
        sampleRate: view.getUint32(bodyOffset + 4, true),
        blockAlign: view.getUint16(bodyOffset + 12, true),
        bitsPerSample: view.getUint16(bodyOffset + 14, true)
      };
    } else if (chunkId === 'data') {
      if (!format) {
        throw new WavFormatError('data_before_fmt');
      }

      if (format.audioFormat !== 1) {
        throw new WavFormatError('not_pcm');
      }

      if (
        format.sampleRate !== ASSESSMENT_SAMPLE_RATE ||
        format.channels !== ASSESSMENT_CHANNELS ||
        format.bitsPerSample !== ASSESSMENT_BITS_PER_SAMPLE ||
        format.blockAlign !== (ASSESSMENT_CHANNELS * ASSESSMENT_BITS_PER_SAMPLE) / 8
      ) {
        throw new WavFormatError('unsupported_format');
      }

      // Streaming writers may leave the size as 0 or 0xFFFFFFFF; trust the bytes actually sent.
      const available = bytes.byteLength - bodyOffset;
      const declared = chunkSize === 0 || chunkSize === 0xffffffff ? available : chunkSize;
      const dataBytes = Math.min(declared, available) - (Math.min(declared, available) % format.blockAlign);
      const bytesPerSecond = format.sampleRate * format.blockAlign;

      return {
        sampleRate: format.sampleRate,
        channels: format.channels,
        bitsPerSample: format.bitsPerSample,
        dataOffset: bodyOffset,
        dataBytes,
        durationMs: Math.round((dataBytes / bytesPerSecond) * 1000)
      };
    }

    // Chunks are word-aligned.
    offset = bodyOffset + chunkSize + (chunkSize % 2);
  }

  throw new WavFormatError(format ? 'missing_data_chunk' : 'missing_fmt_chunk');
};

// Silence detection [R-102]: 20 ms frames; a frame is "voiced" when its RMS is at or above
// -50 dBFS. The recording counts as silent when voiced frames add up to less than 100 ms.
// Deliberately loose: the server check only stops recordings with no input at all (muted mic,
// lost permission). Quiet or noisy speech goes to Azure, which answers NoMatch if needed.
export const SILENCE_FRAME_MS = 20;
export const SILENCE_THRESHOLD_DBFS = -50;
export const MIN_VOICED_MS = 100;

export type AudioLevel = {
  peakFrameDbfs: number;
  voicedMs: number;
  silent: boolean;
};

export const measurePcm16Level = (bytes: Uint8Array, info: WavInfo): AudioLevel => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const samplesPerFrame = Math.round((info.sampleRate * SILENCE_FRAME_MS) / 1000);
  const totalSamples = Math.floor(info.dataBytes / 2);
  const threshold = 10 ** (SILENCE_THRESHOLD_DBFS / 20);
  let voicedFrames = 0;
  let peakFrameRms = 0;

  for (let start = 0; start + samplesPerFrame <= totalSamples; start += samplesPerFrame) {
    let sumSquares = 0;

    for (let index = 0; index < samplesPerFrame; index += 1) {
      const sample = view.getInt16(info.dataOffset + (start + index) * 2, true) / 32768;
      sumSquares += sample * sample;
    }

    const rms = Math.sqrt(sumSquares / samplesPerFrame);
    peakFrameRms = Math.max(peakFrameRms, rms);

    if (rms >= threshold) {
      voicedFrames += 1;
    }
  }

  const voicedMs = voicedFrames * SILENCE_FRAME_MS;

  return {
    peakFrameDbfs: peakFrameRms > 0 ? Math.round(20 * Math.log10(peakFrameRms) * 10) / 10 : -Infinity,
    voicedMs,
    silent: voicedMs < MIN_VOICED_MS
  };
};
