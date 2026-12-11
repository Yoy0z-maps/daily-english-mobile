import { measurePcm16Level, parseWav, WavFormatError } from '../../supabase/functions/_shared/audio/wav';

const buildWav = ({
  samples,
  sampleRate = 16000,
  channels = 1,
  bitsPerSample = 16,
  audioFormat = 1,
  extraChunk = false,
  dataSizeOverride
}: {
  samples: Int16Array;
  sampleRate?: number;
  channels?: number;
  bitsPerSample?: number;
  audioFormat?: number;
  extraChunk?: boolean;
  dataSizeOverride?: number;
}) => {
  const dataBytes = samples.length * 2;
  const listChunk = extraChunk ? 8 + 4 : 0;
  const buffer = new ArrayBuffer(44 + listChunk + dataBytes);
  const view = new DataView(buffer);
  const writeTag = (offset: number, tag: string) => [...tag].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  const blockAlign = (channels * bitsPerSample) / 8;

  writeTag(0, 'RIFF');
  view.setUint32(4, 36 + listChunk + dataBytes, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, audioFormat, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  let offset = 36;
  if (extraChunk) {
    writeTag(offset, 'LIST');
    view.setUint32(offset + 4, 4, true);
    writeTag(offset + 8, 'INFO');
    offset += 12;
  }
  writeTag(offset, 'data');
  view.setUint32(offset + 4, dataSizeOverride ?? dataBytes, true);
  samples.forEach((sample, index) => view.setInt16(offset + 8 + index * 2, sample, true));
  return new Uint8Array(buffer);
};

const tone = (seconds: number, amplitude: number, sampleRate = 16000) => {
  const samples = new Int16Array(Math.round(seconds * sampleRate));
  for (let index = 0; index < samples.length; index += 1) {
    samples[index] = Math.round(Math.sin((2 * Math.PI * 220 * index) / sampleRate) * amplitude * 32767);
  }
  return samples;
};

describe('parseWav', () => {
  it('reads 16 kHz mono PCM and computes the duration from the data size', () => {
    const info = parseWav(buildWav({ samples: tone(2.5, 0.1) }));
    expect(info).toMatchObject({ sampleRate: 16000, channels: 1, bitsPerSample: 16, dataOffset: 44, dataBytes: 80000 });
    expect(info.durationMs).toBe(2500);
  });

  it('walks past extra chunks and trusts the bytes sent over a streaming size', () => {
    expect(parseWav(buildWav({ samples: tone(1, 0.1), extraChunk: true })).durationMs).toBe(1000);
    expect(parseWav(buildWav({ samples: tone(1.2, 0.1), dataSizeOverride: 0xffffffff })).durationMs).toBe(1200);
    // A header that claims more data than was uploaded cannot stretch the duration.
    expect(parseWav(buildWav({ samples: tone(1, 0.1), dataSizeOverride: 10_000_000 })).durationMs).toBe(1000);
  });

  it.each([
    ['other sample rate', { sampleRate: 44100 }, 'unsupported_format'],
    ['stereo', { channels: 2 }, 'unsupported_format'],
    ['8-bit', { bitsPerSample: 8 }, 'unsupported_format'],
    ['compressed', { audioFormat: 3 }, 'not_pcm']
  ])('rejects %s audio', (_label, options, reason) => {
    expect(() => parseWav(buildWav({ samples: tone(1, 0.1), ...options }))).toThrow(
      expect.objectContaining({ code: 'INVALID_AUDIO', reason })
    );
  });

  it('rejects files that are not RIFF/WAVE, such as a renamed M4A', () => {
    const m4a = new Uint8Array(64);
    m4a.set([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70, 0x4d, 0x34, 0x41, 0x20]);
    expect(() => parseWav(m4a)).toThrow(WavFormatError);
    expect(() => parseWav(new Uint8Array(10))).toThrow(expect.objectContaining({ reason: 'too_small' }));
  });
});

describe('measurePcm16Level', () => {
  const level = (samples: Int16Array) => {
    const bytes = buildWav({ samples });
    return measurePcm16Level(bytes, parseWav(bytes));
  };

  it('treats digital silence and a near-silent noise floor as silent', () => {
    expect(level(new Int16Array(16000 * 2)).silent).toBe(true);
    expect(level(tone(2, 0.001)).silent).toBe(true); // about -63 dBFS
  });

  it('accepts quiet speech-level audio, even if only part of the clip is voiced', () => {
    expect(level(tone(2, 0.05)).silent).toBe(false);

    const mostlySilent = new Int16Array(16000 * 3);
    mostlySilent.set(tone(0.2, 0.05), 16000);
    const result = level(mostlySilent);
    expect(result.silent).toBe(false);
    expect(result.voicedMs).toBe(200);
  });

  it('needs at least 100 ms of voiced audio', () => {
    const click = new Int16Array(16000 * 2);
    click.set(tone(0.06, 0.5), 8000);
    expect(level(click).silent).toBe(true);
  });
});
