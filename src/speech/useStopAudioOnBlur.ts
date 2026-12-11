import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { stopAudio } from './audioPlayer';

/** Stops playback when the screen loses focus (PRD 4.8). Backgrounding is handled by the player. */
export const useStopAudioOnBlur = () => {
  useFocusEffect(
    useCallback(
      () => () => {
        stopAudio();
      },
      []
    )
  );
};
