// Rewarded ad for one extra pronunciation assessment (PRD 5.10, UI_SPEC 4.2 reward states).
//
// The server issues a one-time token first; it travels as SSV customData so the AdMob callback can
// credit exactly that user and day. No user id is sent to AdMob (R-40). A new ad is created per
// watch because the SSV options are fixed when the ad loads.

import { useCallback, useEffect, useRef } from 'react';
import { AdEventType, RewardedAd, RewardedAdEventType } from 'react-native-google-mobile-ads';

import { speechRewardedAdUnitId } from '@/ads/adUnits';
import { classifyRewardAdLoadError, rewardAdErrorCode, type RewardAdFailReason } from '@/speech/speakingRules';

export type RewardWatchOutcome = 'earned' | 'not_completed' | 'no_fill';
export type RewardWatchResult = { outcome: RewardWatchOutcome; filled: boolean; failReason?: RewardAdFailReason };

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

        // failReason is set only when the ad itself failed, not when the user closed it early.
        const finish = (outcome: RewardWatchOutcome, failReason?: RewardAdFailReason, error?: unknown) => {
          if (settled) return;
          settled = true;
          clearTimeout(loadTimer);
          unsubscribe();
          cleanupRef.current = null;
          if (failReason) {
            // Every no-fill toast looked the same, which hid a wrong ad-unit format (R-135).
            // Only the SDK's code and message are logged, never the SSV token.
            console.warn('발음 평가 보상형 광고를 보여주지 못했습니다.', {
              reason: failReason,
              code: rewardAdErrorCode(error),
              message: (error as { message?: unknown } | null)?.message
            });
          }
          resolve({ outcome, filled: loaded, ...(failReason ? { failReason } : {}) });
        };

        const loadTimer = setTimeout(() => {
          if (!loaded) finish('no_fill', 'timeout');
        }, LOAD_TIMEOUT_MS);

        const unsubscribe = ad.addAdEventsListener(({ type, payload }) => {
          if (type === RewardedAdEventType.LOADED) {
            loaded = true;
            clearTimeout(loadTimer);
            ad.show().catch((error: unknown) => finish('no_fill', 'show_failed', error));
          } else if (type === RewardedAdEventType.EARNED_REWARD) {
            earned = true;
          } else if (type === AdEventType.CLOSED) {
            finish(earned ? 'earned' : 'not_completed');
          } else if (type === AdEventType.ERROR) {
            if (earned) finish('earned');
            else if (loaded) finish('not_completed', 'show_failed', payload);
            else finish('no_fill', classifyRewardAdLoadError(payload), payload);
          }
        });

        cleanupRef.current = () => finish(earned ? 'earned' : 'not_completed');

        try {
          ad.load();
        } catch (error) {
          finish('no_fill', classifyRewardAdLoadError(error), error);
        }
      }),
    []
  );

  return { watch };
};
