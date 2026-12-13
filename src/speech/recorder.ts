// Microphone capture for pronunciation assessment (PRD 5.4, 5.5, UI_SPEC 4.2).
//
// expo-audio's AudioStream delivers int16 PCM buffers. They are kept in memory, stopped at 10 s of
// received samples, converted to 16 kHz mono when the device delivered something else, and written
// as a WAV into the cache directory only for "my recording" playback and the upload. The file is
// deleted as soon as the result arrives, on re-record, cancel, leaving the screen or backgrounding.
// The native module is loaded on first use, like playback (R-94).

import { Platform } from 'react-native';

import { releasePlaybackForRecording, restorePlaybackAudioMode } from './audioPlayer';
import {
  concatInt16,
  durationMsOf,
  encodeWav,
  isSilentPcm,
  MAX_RECORDING_MS,
  meterLevel,
  MIN_RECORDING_MS,
  resampleInt16,
  rmsOf,
  TARGET_SAMPLE_RATE,
  toMonoInt16
} from './pcm';

type ExpoAudioModule = typeof import('expo-audio');
type FileSystemModule = typeof import('expo-file-system');
type NativeStream = InstanceType<ExpoAudioModule['AudioModule']['AudioStream']>;
type StreamBuffer = { data: ArrayBuffer; sampleRate: number; channels: number };

const loadExpoAudio = () => require('expo-audio') as ExpoAudioModule;
const loadFileSystem = () => require('expo-file-system') as FileSystemModule;

const RECORDINGS_DIRECTORY = 'recordings';
// The stream must deliver its first buffer within this time, or it is reopened once (R-125).
const FIRST_BUFFER_TIMEOUT_MS = 1500;
const REOPEN_WAIT_MS = 300;

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export type MicrophonePermission = 'granted' | 'denied' | 'undetermined';

export const getMicrophonePermission = async (): Promise<MicrophonePermission> => {
  const response = await loadExpoAudio().getRecordingPermissionsAsync();
  if (response.granted) return 'granted';
  return response.canAskAgain ? 'undetermined' : 'denied';
};

export const requestMicrophonePermission = async () => (await loadExpoAudio().requestRecordingPermissionsAsync()).granted;

export type FinishedRecording =
  | { kind: 'ok'; uri: string; durationMs: number; autoStopped: boolean }
  | { kind: 'too_short' }
  | { kind: 'silent' };

export class RecorderStartError extends Error {
  constructor(readonly reason: 'mic_busy' | 'failed', cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'RecorderStartError';
  }
}

type RecorderListeners = {
  onLevel?: (level: number) => void;
  onProgress?: (elapsedMs: number) => void;
  /** Reached 10 s; call finish() to get the recording. */
  onLimitReached?: () => void;
};

const getRecordingsDirectory = () => {
  const { Directory, Paths } = loadFileSystem();
  return new Directory(Paths.cache, RECORDINGS_DIRECTORY);
};

/** Deletes one recording file. Never throws. */
export const deleteRecording = (uri: string | null | undefined) => {
  if (!uri) return;
  try {
    const { File } = loadFileSystem();
    const file = new File(uri);
    if (file.exists) file.delete();
  } catch {
    // Already gone or the cache was cleared by the OS.
  }
};

/** Removes every leftover recording (e.g. after a crash). Never throws. */
export const purgeRecordings = () => {
  try {
    const directory = getRecordingsDirectory();
    if (directory.exists) directory.delete();
  } catch {
    // Nothing to remove.
  }
};

const writeRecording = (samples: Int16Array, name: string) => {
  const { File } = loadFileSystem();
  const directory = getRecordingsDirectory();
  directory.create({ intermediates: true, idempotent: true });
  const file = new File(directory, `${name}.wav`);
  if (!file.exists) file.create();
  file.write(encodeWav(samples));
  return file.uri;
};

/** One recording session. Create a new instance per recording. */
export class PronunciationRecorder {
  private stream: NativeStream | null = null;
  private subscription: { remove: () => void } | null = null;
  private chunks: Int16Array[] = [];
  private receivedSamples = 0;
  private sourceRate = TARGET_SAMPLE_RATE;
  private active = false;
  private limitReached = false;
  private firstBuffer: (() => void) | null = null;

  constructor(private readonly listeners: RecorderListeners = {}) {}

  get isActive() {
    return this.active;
  }

  /** Resolves once audio is actually flowing, so the countdown never sits still. */
  async start() {
    await releasePlaybackForRecording();

    try {
      if (!(await this.openStream())) {
        // Something (an audio session change, a route change) stopped the input: reopen once.
        this.release();
        await sleep(REOPEN_WAIT_MS);
        if (!(await this.openStream())) {
          throw new Error('no audio buffers from the microphone');
        }
      }
    } catch (error) {
      this.release();
      this.chunks = [];
      this.receivedSamples = 0;
      void restorePlaybackAudioMode();
      // Android cannot open the microphone while another app holds it (PRD 5.5).
      throw new RecorderStartError(Platform.OS === 'android' ? 'mic_busy' : 'failed', error);
    }
  }

  /** Opens the native stream and waits for its first buffer. False when none arrives in time. */
  private async openStream() {
    const { AudioModule } = loadExpoAudio();
    const stream = new AudioModule.AudioStream({ sampleRate: TARGET_SAMPLE_RATE, channels: 1, encoding: 'int16' });
    this.stream = stream;
    this.chunks = [];
    this.receivedSamples = 0;
    this.limitReached = false;

    let received = false;
    let wake: (() => void) | null = null;
    this.firstBuffer = () => {
      received = true;
      wake?.();
    };

    this.subscription = stream.addListener('audioStreamBuffer', (buffer: StreamBuffer) => this.handleBuffer(buffer));
    this.active = true;
    await stream.start();
    this.sourceRate = stream.sampleRate || TARGET_SAMPLE_RATE;

    // The timeout counts from the moment the session is up: activating it can be slow on devices
    // (Bluetooth route changes), and that must not look like a dead input.
    if (!received) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      await new Promise<void>((resolve) => {
        wake = resolve;
        timer = setTimeout(resolve, FIRST_BUFFER_TIMEOUT_MS);
      });
      clearTimeout(timer);
    }
    this.firstBuffer = null;
    return received;
  }

  private handleBuffer(buffer: StreamBuffer) {
    if (!this.active || this.limitReached) return;

    if (buffer.sampleRate) this.sourceRate = buffer.sampleRate;
    const mono = toMonoInt16(buffer.data, buffer.channels || 1);
    const maxSamples = Math.round((this.sourceRate * MAX_RECORDING_MS) / 1000);
    const room = maxSamples - this.receivedSamples;
    const accepted = mono.length > room ? mono.subarray(0, Math.max(room, 0)) : mono;

    if (accepted.length > 0) {
      this.chunks.push(new Int16Array(accepted));
      this.receivedSamples += accepted.length;
      this.firstBuffer?.();
    }

    this.listeners.onLevel?.(meterLevel(rmsOf(mono)));
    this.listeners.onProgress?.(durationMsOf(this.receivedSamples, this.sourceRate));

    // The limit is counted in received samples, not wall-clock time (PRD 5.4).
    if (this.receivedSamples >= maxSamples) {
      this.limitReached = true;
      this.listeners.onLimitReached?.();
    }
  }

  private release() {
    this.active = false;
    this.subscription?.remove();
    this.subscription = null;
    try {
      this.stream?.stop();
    } catch {
      // Already stopped.
    }
    try {
      this.stream?.release();
    } catch {
      // Released by the hook owner or the OS.
    }
    this.stream = null;
  }

  /** Stops and discards everything (cancel, leaving the screen, backgrounding). */
  cancel() {
    this.release();
    this.chunks = [];
    this.receivedSamples = 0;
    void restorePlaybackAudioMode();
  }

  /** Stops and returns the recording, or why it cannot be sent (too short or silent: no server call). */
  finish(name: string): FinishedRecording {
    const autoStopped = this.limitReached;
    this.release();
    void restorePlaybackAudioMode();

    const samples = resampleInt16(concatInt16(this.chunks), this.sourceRate, TARGET_SAMPLE_RATE);
    this.chunks = [];
    this.receivedSamples = 0;

    const durationMs = durationMsOf(samples.length);
    if (durationMs < MIN_RECORDING_MS) {
      return { kind: 'too_short' };
    }
    if (isSilentPcm(samples)) {
      return { kind: 'silent' };
    }

    return { kind: 'ok', uri: writeRecording(samples, name), durationMs, autoStopped };
  }
}
