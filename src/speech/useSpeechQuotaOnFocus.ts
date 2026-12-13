import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';

import { useAuth } from '@/auth/AuthProvider';

import { refreshSpeechQuota, useSpeechQuota, type SpeechQuota } from './assessment';

/**
 * The signed-in user's quota, refreshed whenever the screen gains focus (UI_SPEC 3, 4.2, R-20).
 * Guests get null. A snapshot of another account is never returned.
 */
export const useSpeechQuotaOnFocus = (): { quota: SpeechQuota | null; failed: boolean; userId: string | null } => {
  const { session } = useAuth();
  const userId = session?.user.id ?? null;
  const quota = useSpeechQuota((state) => (userId && state.userId === userId ? state.quota : null));
  const failed = useSpeechQuota((state) => Boolean(userId) && state.userId === userId && state.error);

  useFocusEffect(
    useCallback(() => {
      if (userId) void refreshSpeechQuota(userId);
    }, [userId])
  );

  return { quota, failed, userId };
};
