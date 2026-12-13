// Rewarded ad for one extra pronunciation assessment (PRD 5.10, UI_SPEC 4.2 reward states).
//
// The server issues a one-time token first; it travels as SSV customData so the AdMob callback can
// credit exactly that user and day. No user id is sent to AdMob (R-40). A new ad is created per
// watch because the SSV options are fixed when the ad loads.

import { useCallback, useEffect, useRef } from 'react';
import { AdEventType, RewardedAd, RewardedAdEventType } from 'react-native-google-mobile-ads';

import { speechRewardedAdUnitId } from '@/ads/adUnits';

export type RewardWatchOutcome = 'earned' | 'not_completed' | 'no_fill';
export type RewardWatchResult = { outcome: RewardWatchOutcome; filled: boolean };

const LOAD_TIMEOUT_MS = 15_000;

export const useSpeechRewardAd = () => {
  const cleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupRef.current?.(), []);

  const watch = useCallback(
    (token: string) =>
      new Promise<RewardWatchResult>((resolve) => {
        cleanupRef.current?.();

        let settled = false;
        let loaded = false;
        let earned = false;
        const ad = RewardedAd.createForAdRequest(speechRewardedAdUnitId, {
          serverSideVerificationOptions: { customData: token }
        });

        const finish = (outcome: RewardWatchOutcome) => {
          if (settled) return;
          settled = true;
          clearTimeout(loadTimer);
          unsubscribe();
          cleanupRef.current = null;
          resolve({ outcome, filled: loaded });
        };

        const loadTimer = setTimeout(() => {
          if (!loaded) finish('no_fill');
        }, LOAD_TIMEOUT_MS);

        const unsubscribe = ad.addAdEventsListener(({ type }) => {
          if (type === RewardedAdEventType.LOADED) {
            loaded = true;
            clearTimeout(loadTimer);
            ad.show().catch(() => finish('no_fill'));
          } else if (type === RewardedAdEventType.EARNED_REWARD) {
            earned = true;
          } else if (type === AdEventType.CLOSED) {
            finish(earned ? 'earned' : 'not_completed');
          } else if (type === AdEventType.ERROR) {
            finish(earned ? 'earned' : loaded ? 'not_completed' : 'no_fill');
          }
        });

        cleanupRef.current = () => finish(earned ? 'earned' : 'not_completed');

        try {
          ad.load();
        } catch {
          finish('no_fill');
        }
      }),
    []
  );

  return { watch };
};
