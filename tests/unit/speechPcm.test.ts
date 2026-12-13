import { measurePcm16Level, parseWav } from '../../supabase/functions/_shared/audio/wav';
import {
  concatInt16,
  encodeWav,
  isSilentPcm,
  meterLevel,
  resampleInt16,
  rmsOf,
  toMonoInt16,
  voicedMsOf
} from '@/speech/pcm';

const tone = (seconds: number, amplitude: number, sampleRate = 16000, frequency = 220) => {
  const samples = new Int16Array(Math.round(seconds * sampleRate));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.round(Math.sin((2 * Math.PI * frequency * index) / sampleRate) * amplitude * 32767);
  }
  return samples;
};

describe('encodeWav', () => {
  it('writes a 16 kHz mono 16-bit WAV that the server parser accepts', () => {
    const samples = tone(2.5, 0.1);
    const info = parseWav(encodeWav(samples));
    expect(info).toMatchObject({ sampleRate: 16000, channels: 1, bitsPerSample: 16, dataOffset: 44, dataBytes: 80000 });
    expect(info.durationMs).toBe(2500);
  });
});

describe('silence rule (same as the server, R-102)', () => {
  const cases: [string, Int16Array][] = [
    ['digital silence', new Int16Array(32000)],
    ['noise floor', tone(2, 0.001)],
    ['quiet speech level', tone(2, 0.05)],
    ['a short click', (() => {
      const samples = new Int16Array(32000);
      samples.set(tone(0.06, 0.5), 8000);
      return samples;
    })()],
    ['speech after a pause', (() => {
      const samples = new Int16Array(48000);
      samples.set(tone(0.2, 0.05), 16000);
      return samples;
    })()]
  ];

  it.each(cases)('agrees with the server for %s', (_label, samples) => {
    const bytes = encodeWav(samples);
    const server = measurePcm16Level(bytes, parseWav(bytes));
    expect(isSilentPcm(samples)).toBe(server.silent);
    expect(voicedMsOf(samples)).toBe(server.voicedMs);
  });
});

describe('format conversion', () => {
  it('mixes interleaved stereo down to mono', () => {
    const stereo = new Int16Array([100, 300, -200, -400, 0, 10]);
    expect(Array.from(toMonoInt16(stereo.buffer, 2))).toEqual([200, -300, 5]);
    expect(Array.from(toMonoInt16(new Int16Array([1, 2, 3]).buffer, 1))).toEqual([1, 2, 3]);
  });

  it('downsamples 48 kHz to 16 kHz with the same duration and level', () => {
    const source = tone(1, 0.2, 48000);
    const output = resampleInt16(source, 48000, 16000);
    expect(output.length).toBe(16000);
    expect(Math.abs(rmsOf(output) - rmsOf(source))).toBeLessThan(0.01);
  });

  it('removes content above the new Nyquist instead of folding it back (R-111)', () => {
    // A 12 kHz tone at 48 kHz would alias to 4 kHz after a plain 48 → 16 kHz average.
    const high = resampleInt16(tone(1, 0.5, 48000, 12000), 48000, 16000);
    expect(rmsOf(high.subarray(200, -200))).toBeLessThan(0.005);
    const voiceBand = resampleInt16(tone(1, 0.5, 44100, 3000), 44100, 16000);
    expect(voiceBand.length).toBe(16000);
    expect(Math.abs(rmsOf(voiceBand.subarray(200, -200)) - rmsOf(tone(1, 0.5, 16000, 3000)))).toBeLessThan(0.01);
  });

  it('upsamples 8 kHz to 16 kHz and leaves 16 kHz untouched', () => {
    const source = tone(0.5, 0.2, 8000);
    expect(resampleInt16(source, 8000, 16000).length).toBe(8000);
    const same = tone(0.5, 0.2);
    expect(resampleInt16(same, 16000, 16000)).toBe(same);
  });

  it('concatenates chunks in order', () => {
    expect(Array.from(concatInt16([new Int16Array([1, 2]), new Int16Array([]), new Int16Array([3])]))).toEqual([1, 2, 3]);
  });

  it('maps RMS to a 0..1 meter on a -60..0 dBFS scale', () => {
    expect(meterLevel(0)).toBe(0);
    expect(meterLevel(1)).toBe(1);
    expect(meterLevel(0.001)).toBe(0);
    expect(meterLevel(10 ** (-30 / 20))).toBeCloseTo(0.5, 5);
  });
});
