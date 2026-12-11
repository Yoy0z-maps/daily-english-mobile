// Pure module (no imports): MP3 duration by walking MPEG audio frames.
// Google TTS returns 24 kHz mono MP3 whose bitrate differs per voice, so size-based estimates are wrong.

const BITRATES_V1_LAYER3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const BITRATES_V2_LAYER3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];
const SAMPLE_RATES: Record<number, number[]> = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000] // MPEG-2.5
};

const skipId3v2 = (bytes: Uint8Array) => {
  if (bytes.length < 10 || bytes[0] !== 0x49 || bytes[1] !== 0x44 || bytes[2] !== 0x33) {
    return 0;
  }
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const footer = bytes[5] & 0x10 ? 10 : 0;
  return 10 + size + footer;
};

const readAscii = (bytes: Uint8Array, offset: number, length: number) =>
  String.fromCharCode(...bytes.subarray(offset, offset + length));

/** Returns the playback length in milliseconds, or null when no Layer III frame is found. */
export const mp3DurationMs = (bytes: Uint8Array): number | null => {
  let offset = skipId3v2(bytes);
  let samples = 0;
  let sampleRate = 0;
  let isFirstFrame = true;

  while (offset + 4 <= bytes.length) {
    const b1 = bytes[offset + 1];
    const b2 = bytes[offset + 2];
    const b3 = bytes[offset + 3];

    if (bytes[offset] !== 0xff || (b1 & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }

    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const bitrateIndex = (b2 >> 4) & 0x0f;
    const sampleRateIndex = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (versionBits === 1 || layerBits !== 1 || bitrateIndex === 0 || bitrateIndex === 15 || sampleRateIndex === 3) {
      offset += 1;
      continue;
    }

    const isMpeg1 = versionBits === 3;
    const bitrate = (isMpeg1 ? BITRATES_V1_LAYER3 : BITRATES_V2_LAYER3)[bitrateIndex] * 1000;
    const frameSampleRate = SAMPLE_RATES[versionBits][sampleRateIndex];
    const frameLength = Math.floor(((isMpeg1 ? 144 : 72) * bitrate) / frameSampleRate) + padding;

    if (frameLength < 4) {
      offset += 1;
      continue;
    }

    let isInfoFrame = false;
    if (isFirstFrame) {
      isFirstFrame = false;
      const isMono = ((b3 >> 6) & 0x03) === 3;
      const sideInfo = isMpeg1 ? (isMono ? 17 : 32) : isMono ? 9 : 17;
      const tag = readAscii(bytes, offset + 4 + sideInfo, 4);
      isInfoFrame = tag === 'Xing' || tag === 'Info';
    }

    if (!isInfoFrame) {
      samples += isMpeg1 ? 1152 : 576;
      sampleRate = frameSampleRate;
    }
    offset += frameLength;
  }

  if (samples === 0 || sampleRate === 0) {
    return null;
  }

  return Math.round((samples / sampleRate) * 1000);
};
