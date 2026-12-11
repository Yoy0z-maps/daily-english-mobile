import AsyncStorage from '@react-native-async-storage/async-storage';
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import type { PlaybackRate, VoiceKey } from './types';

type SpeechPreferences = {
  /** Device-only, also for guests (PRD 4.10). Not synced to the server. */
  ttsVoice: VoiceKey;
  playbackRate: PlaybackRate;
  setTtsVoice: (voice: VoiceKey) => void;
  setPlaybackRate: (rate: PlaybackRate) => void;
};

const isVoice = (value: unknown): value is VoiceKey => value === 'female' || value === 'male';
const isRate = (value: unknown): value is PlaybackRate => value === 0.75 || value === 1 || value === 1.25;

// Kept apart from the learning store so audio preferences can never disturb learning-state hydration.
export const useSpeechPreferences = create<SpeechPreferences>()(
  persist(
    (set) => ({
      ttsVoice: 'female',
      playbackRate: 1,
      setTtsVoice: (ttsVoice) => set({ ttsVoice }),
      setPlaybackRate: (playbackRate) => set({ playbackRate })
    }),
    {
      name: 'daily-english-speech-preferences-v1',
      version: 1,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ ttsVoice: state.ttsVoice, playbackRate: state.playbackRate }),
      merge: (persisted, current) => {
        const saved = (persisted ?? {}) as Partial<SpeechPreferences>;
        return {
          ...current,
          ttsVoice: isVoice(saved.ttsVoice) ? saved.ttsVoice : current.ttsVoice,
          playbackRate: isRate(saved.playbackRate) ? saved.playbackRate : current.playbackRate
        };
      }
    }
  )
);
