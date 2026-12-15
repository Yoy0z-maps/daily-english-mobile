# iOS 발음 평가 보상형 광고가 항상 실패하던 문제 — 2026-12-14

## 요약

- **증상:** iPhone 릴리스 빌드(2.0.0)에서 말하기 화면의 "광고 보고 1회 더" 버튼을 누르면 매번 "지금은 광고를 불러올 수 없어요. 잠시 후 다시 시도해 주세요."만 떴다. 같은 앱의 배너 광고는 정상이었다.
- **원인:** iOS 발음 평가 광고 단위 `ca-app-pub-3780332868290454/2468840418`가 AdMob에 **보상형 전면 광고(Rewarded Interstitial)** 형식으로 만들어져 있었다. 앱은 이 단위를 **보상형(`RewardedAd`)**으로 불러서, SDK가 매번 `Ad unit doesn't match format` 오류를 돌려줬다. 앱은 로드 전 오류를 모두 no-fill로 처리해 원인이 드러나지 않았다.
- **수정:** AdMob에서 보상형 단위를 새로 만들어 iOS(`…/5243562002`)와 Android(`…/3774392658`) 모두 교체했다(R-135). 이전 iOS 단위는 보관처리했다. 광고 실패 원인을 경고 로그와 `assessment_reward_offer`의 `fail_reason`으로 남긴다.
- **결과:** 새 iOS 단위가 시뮬레이터에서 보상형(SSV 포함)으로 로드되는 것을 확인했다. 2.0.1 배포 전이다. 기존 2.0.0 iOS 앱은 단위가 앱에 들어 있어 업데이트 전까지 광고 보상을 받을 수 없다.

## 흐름

1. 한도에 도달하면 보상 버튼을 보여준다(`limitCardKind`, 서버의 `reward_available`).
2. 버튼을 누르면 서버에서 1회용 토큰을 받는다(`issue_assessment_reward_token`).
3. `RewardedAd.createForAdRequest(speechRewardedAdUnitId, { serverSideVerificationOptions: { customData: token } })`로 광고를 불러 바로 보여준다(`src/speech/useSpeechRewardAd.ts`).
4. 보상을 받으면 AdMob이 SSV 콜백(`admob-reward-callback`)으로 횟수를 지급한다.

2단계 실패와 3단계 로드 실패는 같은 토스트(`reward.noFillToast`)를 보여주고, 둘 다 오류 코드를 어디에도 남기지 않았다.

## 원인 찾기

- **서버 토큰 발급은 원인이 아니었다.** 보상 버튼은 서버가 `reward_available`일 때만 보이고, 토큰 발급 조건도 같다. 함수는 pgTAP(`pronunciation_assessment_test.sql`)으로 검증되어 있다.
- **코드는 정상이었다.** 개발 빌드는 Google 테스트 단위(`TestIds.REWARDED`)를 쓰므로(R-123) 운영 단위를 출시 전에 한 번도 불러 본 적이 없었다.
- **운영 단위를 직접 불러 봤다.** 시뮬레이터(iPhone 18 Pro, 개발 빌드)에 임시 진단 화면을 띄워 각 단위를 로드만 했다. 시뮬레이터는 자동으로 테스트 기기라서, 단위 설정이 맞으면 운영 단위에서도 테스트 광고가 나온다. 앱의 광고 요청 설정(미성년자 보호, PG)은 그대로 적용된 상태다.

| 단위 | 불러온 형식 | 결과 |
|---|---|---|
| 발음 평가 iOS `…/2468840418` (SSV 포함) | 보상형 | `googleMobileAds/no-fill` "Ad unit doesn't match format." |
| 발음 평가 iOS `…/2468840418` (SSV 없음) | 보상형 | 같은 오류 |
| 발음 평가 iOS `…/2468840418` | 보상형 전면 광고 | 로드 성공(보상 `Reward` 1) |
| 복습 종료 iOS `…/2314123942` | 보상형 | 로드 성공 |
| Google 테스트 보상형 | 보상형 | 로드 성공 |

SDK는 형식 불일치를 `no-fill` 코드로 보낸다. 그래서 코드만 봐서는 실제 광고 재고 부족과 구분되지 않고, 메시지를 봐야 한다.

## 수정

### 선택지

| | 방법 | 판단 |
|---|---|---|
| A | AdMob에서 iOS **보상형** 단위를 새로 만들고 앱 기본값과 SSV 허용 목록을 바꾼다 | **채택** |
| B | 코드에서 iOS만 `RewardedInterstitialAd`로 불러온다 | AdMob 작업은 없지만 플랫폼마다 형식이 달라지고, 보상형 전면 광고는 사용자가 고르지 않은 전환 시점용 형식이라 버튼을 눌러 보는 이 기능과 맞지 않는다 |

AdMob 단위 형식은 만든 뒤 바꿀 수 없다. 둘 다 앱 코드가 바뀌므로 새 빌드(2.0.1)가 필요하다(OTA 업데이트 없음).

### 앱 코드

- `src/speech/speakingRules.ts`: `classifyRewardAdLoadError()` 추가. 메시지에 "doesn't match format"이 있으면 `format_mismatch`, 그 밖에는 SDK 코드로 `no_fill`, `network`, `invalid_request`, `timeout`, `other`로 나눈다.
- `src/speech/useSpeechRewardAd.ts`: 결과에 `failReason`을 더한다. 로드 시간 초과는 `timeout`, 로드 뒤 표시 실패는 `show_failed`. 실패하면 SDK 코드와 메시지만 경고 로그로 남긴다(SSV 토큰은 남기지 않는다). 사용자가 광고를 닫은 경우(`not_completed`)는 실패가 아니라 `failReason`이 없다.
- `app/speaking/[id].tsx`: `assessment_reward_offer`에 `fail_reason`을 보낸다. 토큰 발급 실패는 서버 코드(`FEATURE_DISABLED` 등)를 경고 로그로 남긴다.
- `src/ads/adUnits.ts`: 발음 평가 단위 기본값을 새 보상형 단위로 바꿨다(iOS `…/5243562002`, Android `…/3774392658`). README 광고 단위 표도 같이 바꿨다.

### 운영

- AdMob: iOS·Android 앱에 보상형 단위 생성, 서버 측 확인 콜백 URL 설정과 "URL 확인". 이전 iOS 단위 보관처리
- Supabase 시크릿 `ADMOB_ASSESSMENT_REWARDED_AD_UNIT_IDS`에 새 단위 ID 2개 추가(2026-12-15 운영 적용, 적용 후 값의 해시가 기대값과 일치하는 것 확인). 이전 iOS 단위는 보상 콜백이 올 수 없어 빼도 되지만, 같은 값에 있는 Android ID를 실수로 지우지 않도록 남겨 둔다
- `docs/VOICE_OPERATIONS.md` 3장에 형식 확인과 출시 전 운영 단위 로드 확인을 추가했다

## 재발 방지

- 운영 문서에 "광고 단위 형식은 보상형"과 "출시 전 운영 단위 로드 확인"을 배포 순서로 넣었다.
- 광고 실패 원인이 Analytics(`fail_reason`)와 기기 로그에 남는다. 운영에서 `format_mismatch`나 `invalid_request`가 보이면 단위 설정 문제다.

## 확인한 것

- 시뮬레이터에서 운영 단위 로드 결과(위 표)
- 교체 후 시뮬레이터 재확인(2026-12-15): 새 iOS 단위 `…/5243562002`를 보상형 + SSV로 불러 로드 성공(보상 `Reward` 1). 이전 iOS 단위는 보관처리 뒤 `Publisher data not found`
- `npm run typecheck`, `npm run test:unit`

## 확인하지 못한 것

- **Android 단위.** 에뮬레이터 개발 빌드가 개발 서버에서 JS를 불러오지 못해(`Unable to load script`), 이전 단위(`…/1971368150`)의 형식도 새 단위(`…/3774392658`)의 로드도 확인하지 못했다.
- 새 단위의 실기기 광고 노출과 SSV 보상 지급. 릴리스 빌드에서만 확인된다.
