// PCM helpers for pronunciation recording (PRD 5.5). Pure functions: no native modules.
// The silence rule mirrors the server (supabase/functions/_shared/audio/wav.ts, R-102) so a
// recording the app accepts is not rejected as SILENT_AUDIO by the server.

export const TARGET_SAMPLE_RATE = 16000;
export const MAX_RECORDING_MS = 10000;
export const MIN_RECORDING_MS = 1000;

const SILENCE_FRAME_MS = 20;
const SILENCE_THRESHOLD = 10 ** (-50 / 20);
const MIN_VOICED_MS = 100;

/** Interleaved little-endian int16 → mono, averaging channels. */
export const toMonoInt16 = (data: ArrayBuffer, channels: number): Int16Array => {
  const interleaved = new Int16Array(data.slice(0, data.byteLength - (data.byteLength % 2)));
  if (channels <= 1) {
    return interleaved;
  }

  const frames = Math.floor(interleaved.length / channels);
  const mono = new Int16Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      sum += interleaved[frame * channels + channel];
    }
    mono[frame] = Math.round(sum / channels);
  }
  return mono;
};

export const concatInt16 = (chunks: Int16Array[]): Int16Array => {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const output = new Int16Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    output.set(chunk, offset);
    offset += chunk.length;
  }
  return output;
};

// Windowed-sinc kernel, tabulated once per ratio: 10 zero crossings each side, Blackman window.
const KERNEL_ZERO_CROSSINGS = 10;
const KERNEL_STEPS_PER_SAMPLE = 512;
const kernelCache = new Map<number, { table: Float32Array; halfWidth: number }>();

const sinc = (x: number) => (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x));

const getKernel = (ratio: number) => {
  const cached = kernelCache.get(ratio);
  if (cached) return cached;

  // Cut off a little under the new Nyquist so the band edge does not alias back.
  const cutoff = (0.5 / Math.max(ratio, 1)) * 0.92;
  const halfWidth = Math.ceil(KERNEL_ZERO_CROSSINGS / (2 * cutoff));
  const size = halfWidth * KERNEL_STEPS_PER_SAMPLE + 1;
  const table = new Float32Array(size);
  for (let step = 0; step < size; step += 1) {
    const distance = step / KERNEL_STEPS_PER_SAMPLE;
    const window = 0.42 + 0.5 * Math.cos((Math.PI * distance) / halfWidth) + 0.08 * Math.cos((2 * Math.PI * distance) / halfWidth);
    table[step] = 2 * cutoff * sinc(2 * cutoff * distance) * window;
  }
  const kernel = { table, halfWidth };
  kernelCache.set(ratio, kernel);
  return kernel;
};

/**
 * Resamples mono int16 audio with a windowed-sinc low-pass (band-limited interpolation). Used when
 * the device delivers 44.1/48 kHz instead of 16 kHz (PRD 5.5). A plain average aliases the
 * consonant bursts above 8 kHz into the band Azure listens to and lowers word scores (R-111).
 */
export const resampleInt16 = (input: Int16Array, fromRate: number, toRate = TARGET_SAMPLE_RATE): Int16Array => {
  if (fromRate === toRate || input.length === 0) {
    return input;
  }

  const ratio = fromRate / toRate;
  const { table, halfWidth } = getKernel(ratio);
  const outputLength = Math.floor(input.length / ratio);
  const output = new Int16Array(outputLength);

  for (let index = 0; index < outputLength; index += 1) {
    const center = index * ratio;
    const from = Math.max(0, Math.ceil(center - halfWidth));
    const to = Math.min(input.length - 1, Math.floor(center + halfWidth));
    let sum = 0;
    let weightSum = 0;
    for (let source = from; source <= to; source += 1) {
      const weight = table[Math.round(Math.abs(source - center) * KERNEL_STEPS_PER_SAMPLE)] ?? 0;
      sum += input[source] * weight;
      weightSum += weight;
    }
    // Normalising by the weights keeps the level right at the edges, where the kernel is cut.
    const value = weightSum > 0 ? sum / weightSum : 0;
    output[index] = Math.max(-32768, Math.min(32767, Math.round(value)));
  }

  return output;
};

export const durationMsOf = (samples: number, sampleRate = TARGET_SAMPLE_RATE) =>
  Math.round((samples / sampleRate) * 1000);

/** RMS of a buffer, 0..1. */
export const rmsOf = (samples: Int16Array) => {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const value = samples[index] / 32768;
    sumSquares += value * value;
  }
  return Math.sqrt(sumSquares / samples.length);
};

/** Input level for the meter: -60 dBFS → 0, 0 dBFS → 1. */
export const meterLevel = (rms: number) => {
  if (rms <= 0) return 0;
  const dbfs = 20 * Math.log10(rms);
  return Math.min(1, Math.max(0, (dbfs + 60) / 60));
};

/** Milliseconds of 20 ms frames at or above -50 dBFS. */
export const voicedMsOf = (samples: Int16Array, sampleRate = TARGET_SAMPLE_RATE) => {
  const frameSize = Math.round((sampleRate * SILENCE_FRAME_MS) / 1000);
  let voicedFrames = 0;
  for (let start = 0; start + frameSize <= samples.length; start += frameSize) {
    if (rmsOf(samples.subarray(start, start + frameSize)) >= SILENCE_THRESHOLD) {
      voicedFrames += 1;
    }
  }
  return voicedFrames * SILENCE_FRAME_MS;
};

export const isSilentPcm = (samples: Int16Array, sampleRate = TARGET_SAMPLE_RATE) =>
  voicedMsOf(samples, sampleRate) < MIN_VOICED_MS;

/** 44-byte RIFF header + PCM, 16-bit mono (PRD 5.5). */
export const encodeWav = (samples: Int16Array, sampleRate = TARGET_SAMPLE_RATE): Uint8Array => {
  const dataBytes = samples.length * 2;
  const bytes = new Uint8Array(44 + dataBytes);
  const view = new DataView(bytes.buffer);
  const writeTag = (offset: number, tag: string) => {
    for (let index = 0; index < tag.length; index += 1) {
      view.setUint8(offset + index, tag.charCodeAt(index));
    }
  };

  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + dataBytes, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeTag(36, 'data');
  view.setUint32(40, dataBytes, true);
  for (let index = 0; index < samples.length; index += 1) {
    view.setInt16(44 + index * 2, samples[index], true);
  }

  return bytes;
};
