import { mp3DurationMs } from '../../supabase/functions/_shared/audio/mp3Duration';
import { normalizeTtsText } from '../../supabase/functions/_shared/tts/normalizeTtsText';

describe('normalizeTtsText', () => {
  it('reads sentences and examples as written, tidying whitespace only', () => {
    expect(normalizeTtsText('sentence', "  Let's   narrow down our options.  ")).toBe(
      "Let's narrow down our options."
    );
    expect(normalizeTtsText('example', 'Wait... (really)?')).toBe('Wait... (really)?');
  });

  it('keeps plain key expressions unchanged', () => {
    expect(normalizeTtsText('keyword', 'narrow down')).toBe('narrow down');
  });

  it('turns dictionary-style key expressions into speakable text', () => {
    expect(normalizeTtsText('keyword', 'give (someone) a hand ~')).toBe('give someone a hand');
    expect(normalizeTtsText('keyword', 'be down for ~')).toBe('be down for');
    expect(normalizeTtsText('keyword', 'remind sb of sth')).toBe('remind somebody of something');
    expect(normalizeTtsText('keyword', "take sb.'s word for it")).toBe("take somebody's word for it");
    expect(normalizeTtsText('keyword', 'look into / check out')).toBe('look into, check out');
    expect(normalizeTtsText('keyword', 'get back to...')).toBe('get back to');
  });

  it('returns null when nothing speakable remains', () => {
    expect(normalizeTtsText('keyword', ' ~ ... ')).toBeNull();
    expect(normalizeTtsText('example', '   ')).toBeNull();
    expect(normalizeTtsText('keyword', null)).toBeNull();
  });
});

// MPEG-2 Layer III, 24 kHz mono frames like Google TTS output.
const mpeg2Frame = (bitrateIndex: number) => {
  const bitrateKbps = [0, 8, 16, 24, 32, 40, 48, 56, 64][bitrateIndex];
  const length = Math.floor((72 * bitrateKbps * 1000) / 24000);
  const frame = new Uint8Array(length);
  frame[0] = 0xff;
  frame[1] = 0xf3; // sync, MPEG-2, Layer III, no CRC
  frame[2] = (bitrateIndex << 4) | (1 << 2); // bitrate, 24 kHz, no padding
  frame[3] = 0xc4; // mono
  return frame;
};

const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
};

describe('mp3DurationMs', () => {
  it('counts frames instead of guessing from the bitrate', () => {
    // 72 frames x 576 samples / 24000 Hz = 1728 ms at 32 kbps (Chirp 3: HD sample).
    expect(mp3DurationMs(concat(Array.from({ length: 72 }, () => mpeg2Frame(4))))).toBe(1728);
    // 90 frames at 64 kbps = 2160 ms (Neural2 sample).
    expect(mp3DurationMs(concat(Array.from({ length: 90 }, () => mpeg2Frame(8))))).toBe(2160);
  });

  it('skips an ID3v2 tag and a Xing info frame', () => {
    const id3 = new Uint8Array(20);
    id3.set([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 10]);
    const info = mpeg2Frame(4);
    info.set([0x58, 0x69, 0x6e, 0x67], 4 + 9); // "Xing" after mono MPEG-2 side info
    const frames = Array.from({ length: 10 }, () => mpeg2Frame(4));
    expect(mp3DurationMs(concat([id3, info, ...frames]))).toBe(240);
  });

  it('returns null for data without MP3 frames', () => {
    expect(mp3DurationMs(new Uint8Array([1, 2, 3, 4, 5, 6]))).toBeNull();
  });
});
