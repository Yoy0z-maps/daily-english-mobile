import { AppState, type NativeEventSubscription } from 'react-native';
import { create } from 'zustand';

import { getCachedAudioUri } from './audioCache';
import type { PlaybackRate, TtsTarget, VoiceKey } from './types';

type ExpoAudioModule = typeof import('expo-audio');
type AudioPlayer = import('expo-audio').AudioPlayer;

export const CONTENT_AUDIO_BUCKET = 'content-audios';

type PlayerStatus = 'idle' | 'loading' | 'playing' | 'error';

class AudioPlaybackError extends Error {
  constructor(readonly reason: 'download' | 'playback', cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause));
    this.name = 'AudioPlaybackError';
  }
}

/** `tts_play_error.reason` (PRD 17). */
export const getAudioErrorReason = (error: unknown) =>
  error instanceof AudioPlaybackError ? error.reason : 'unknown';

/** One player for the whole app (PRD 4.8): starting anything stops whatever was playing. */
export const useAudioPlayerState = create<{ activeKey: string | null; status: PlayerStatus }>(() => ({
  activeKey: null,
  status: 'idle'
}));

// Loaded on first playback so screens and tests that never play audio do not touch the native module.
const loadExpoAudio = () => require('expo-audio') as ExpoAudioModule;

let player: AudioPlayer | null = null;
let lastSessionReleaseAt = 0;
let playbackModeReady: Promise<void> | null = null;
let appStateSubscription: NativeEventSubscription | null = null;
let requestSequence = 0;

/**
 * Playback audio session. Also called after recording, because iOS leaves the session in
 * record mode when a recording stops (PRD 5.5).
 */
export const restorePlaybackAudioMode = () => {
  playbackModeReady = loadExpoAudio()
    .setAudioModeAsync({
      playsInSilentMode: true,
      interruptionMode: 'duckOthers',
      allowsRecording: false,
      shouldPlayInBackground: false
    })
    .catch(() => undefined);
  return playbackModeReady;
};

const getPlayer = async () => {
  if (!playbackModeReady) {
    void restorePlaybackAudioMode();
  }
  await playbackModeReady;

  if (!player) {
    player = loadExpoAudio().createAudioPlayer(null, { updateInterval: 250 });
    player.addListener('playbackStatusUpdate', (status) => {
      // Only a finished playback resets the state; a newer request that is still loading keeps its state.
      if (status.didJustFinish) {
        // expo-audio also releases the session 0.1 s after a playback ends.
        lastSessionReleaseAt = Date.now();
      }
      if (status.didJustFinish && useAudioPlayerState.getState().status === 'playing') {
        useAudioPlayerState.setState({ activeKey: null, status: 'idle' });
      }
    });
  }

  if (!appStateSubscription) {
    appStateSubscription = AppState.addEventListener('change', (state) => {
      // iOS also reports 'inactive' for Notification Center; only leaving the app stops playback.
      if (state === 'background') stopAudio();
    });
  }

  return player;
};

export const stopAudio = () => {
  requestSequence += 1;
  try {
    if (player) {
      player.pause();
      // pause() makes expo-audio release the session 0.1 s later (see releasePlaybackForRecording).
      lastSessionReleaseAt = Date.now();
    }
  } catch {
    // The player may already be released by the OS; the next play recreates the state.
  }
  if (useAudioPlayerState.getState().activeKey !== null) {
    useAudioPlayerState.setState({ activeKey: null, status: 'idle' });
  }
};

// expo-audio deactivates the iOS audio session 0.1 s after pause() (unless something is playing).
// Opening the microphone inside that window lets the late deactivation shut the recording down.
const SESSION_RELEASE_WAIT_MS = 250;

/**
 * Before the microphone opens: stops playback if any is going on, then waits only for what is left
 * of expo-audio's delayed release (usually nothing when the last playback ended a while ago).
 */
export const releasePlaybackForRecording = async () => {
  if (!player) return;
  const { status } = useAudioPlayerState.getState();
  if (status === 'playing' || status === 'loading' || player.playing) {
    stopAudio();
  }
  const wait = lastSessionReleaseAt + SESSION_RELEASE_WAIT_MS - Date.now();
  if (wait > 0) {
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
};

export const setActivePlaybackRate = (rate: PlaybackRate) => {
  try {
    player?.setPlaybackRate(rate, 'high');
  } catch {
    // Applied again on the next play.
  }
};

export const getContentAudioUrl = (path: string) => {
  // Required lazily: importing the client needs Supabase env, which screens get but unit tests do not.
  const { supabase } = require('@/lib/supabase') as typeof import('@/lib/supabase');
  return supabase.storage.from(CONTENT_AUDIO_BUCKET).getPublicUrl(path).data.publicUrl;
};

/** Plays a local file at normal speed, e.g. the learner's own recording before assessment. */
export const playLocalAudio = async (playbackKey: string, uri: string) => {
  const sequence = ++requestSequence;
  useAudioPlayerState.setState({ activeKey: playbackKey, status: 'loading' });

  try {
    const audioPlayer = await getPlayer();
    if (sequence !== requestSequence) return;
    audioPlayer.pause();
    audioPlayer.replace({ uri });
    audioPlayer.setPlaybackRate(1, 'high');
    audioPlayer.play();
    useAudioPlayerState.setState({ activeKey: playbackKey, status: 'playing' });
  } catch (error) {
    if (sequence === requestSequence) {
      useAudioPlayerState.setState({ activeKey: playbackKey, status: 'error' });
    }
    throw error;
  }
};

/** Plays one target's audio. Resolves with whether it came from the device cache. */
export const playContentAudio = async (input: {
  playbackKey: string;
  contentId: number;
  target: TtsTarget;
  voice: VoiceKey;
  path: string;
  version: number;
  rate: PlaybackRate;
}): Promise<{ cached: boolean } | null> => {
  const sequence = ++requestSequence;
  useAudioPlayerState.setState({ activeKey: input.playbackKey, status: 'loading' });

  try {
    const audioPlayer = await getPlayer().catch((error: unknown) => {
      throw new AudioPlaybackError('playback', error);
    });
    audioPlayer.pause();

    const { uri, cached } = await getCachedAudioUri({
      contentId: input.contentId,
      target: input.target,
      voice: input.voice,
      version: input.version,
      url: getContentAudioUrl(input.path)
    }).catch((error: unknown) => {
      throw new AudioPlaybackError('download', error);
    });

    if (sequence !== requestSequence) {
      return null; // A newer play or a stop arrived while downloading.
    }

    try {
      // replace() loads a new item, so playback always starts from the beginning (R-35).
      audioPlayer.replace({ uri });
      audioPlayer.setPlaybackRate(input.rate, 'high');
      audioPlayer.play();
    } catch (error) {
      throw new AudioPlaybackError('playback', error);
    }
    useAudioPlayerState.setState({ activeKey: input.playbackKey, status: 'playing' });
    return { cached };
  } catch (error) {
    if (sequence === requestSequence) {
      useAudioPlayerState.setState({ activeKey: input.playbackKey, status: 'error' });
    }
    throw error;
  }
};
