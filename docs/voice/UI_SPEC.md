# 음성 학습 UI 명세

- 기준 문서: [`../PRD_VOICE_LEARNING.md`](../PRD_VOICE_LEARNING.md) v1.10
- 화면 문구: [`COPY.md`](COPY.md)의 키로 참조한다 (예: `listen.play`).
- `[R-xx]`는 임의로 정한 항목이다. 근거와 대안은 PRD 22장 "권장 고려 사항"에 있다.
- 디자인은 기존 앱의 카드 스타일을 따른다: `borderRadius` 26~28, `colors.surface`, `colors.border`, 섹션 kicker + 굵은 제목.

---

## 1. 공통

### 1.1 코드 위치 [R-34]

| 경로 | 역할 |
|---|---|
| `src/speech/audioPlayer.ts` | 전역 단일 플레이어(`playContentAudio`, `stopAudio`, `restorePlaybackAudioMode`), Public URL |
| `src/speech/audioCache.ts` | 캐시 파일 관리(LRU 30MB), 다운로드 |
| `src/speech/audioSelection.ts` | `content_audios` 파싱, 대상·음성 선택(대체 포함), 배속 순환 |
| `src/speech/useSpeechPreferences.ts` | 음성·배속 설정(기기 저장) [R-95] |
| `src/speech/useStopAudioOnBlur.ts` | 화면 포커스를 잃으면 정지 |
| `src/speech/recorder.ts` | `useAudioStream` 래퍼: 버퍼 누적, 10초 종료, 다운샘플링, WAV 작성, 레벨·무음 판정 |
| `src/speech/assessment.ts` | `assess-pronunciation` 호출, 할당량 RPC, 보상 토큰 |
| `src/speech/components/*` | 아래 공통 컴포넌트(`AudioPlayButton`, `PlaybackRateButton`, `VoicePreferenceRow`) |
| `src/speech/copy.ts` | `COPY.md`의 문구 상수 |
| `app/speaking/[id].tsx` | 말하기 화면 |

### 1.2 `AudioPlayButton`

원어민 음성을 재생하는 버튼이다. 표시 방식은 두 가지다.

| variant | 모양 | 사용처 |
|---|---|---|
| `icon` | 36×36 원형, 배경 `primarySoft`, 아이콘 `primary` 19pt | 카드 헤더(`sentence`) |
| `mini` | 28×28 원형, 배경 투명, 아이콘 `primary` 16pt, 터치 영역은 44×44로 확장 | 핵심 표현 박스·예문 박스(`keyword`, `example`) [R-73] |
| `pill` | 높이 44, `borderRadius` 999, 아이콘 + 라벨 | 상세 "Listen & Speak", 말하기 화면(`sentence`) [R-75] |

- props: `expression`, `target: 'sentence' | 'keyword' | 'example'`, `variant`
- 해당 대상의 음성이 하나도 없으면(텍스트가 비어 있거나 `ContentProvider`가 `sentence`로 대체 표시한 경우) 버튼을 **렌더링하지 않는다** [R-76]. 생성 중이라 아직 없는 경우와는 구분한다. 생성 중이면 `unavailable`로 표시한다.

상태별 표시:

| 상태 | 조건 | 아이콘(Ionicons) | pill 라벨 | 동작 |
|---|---|---|---|---|
| `unavailable` | 두 음성 모두 준비 안 됨 | `volume-mute-outline` | `listen.unavailable` | 비활성 |
| `idle` | 재생 가능 | `volume-high-outline` | `listen.play` | 탭하면 재생 |
| `loading` | 다운로드 중 | `ActivityIndicator` | `listen.loading` | 비활성 |
| `playing` | 재생 중 | `stop` | `listen.stop` | 탭하면 정지 |
| `error` | 재생·다운로드 실패 | `refresh` | `listen.retry` | 탭하면 재시도 |

- 정지하면 처음으로 돌아간다. 일시정지는 두지 않는다 [R-35]. 문장이 짧아 이어 듣기의 이점이 적기 때문이다.
- `pill` 라벨 뒤에 실제 재생되는 음성을 표시한다: `listen.voice_suffix` (예: "원어민 발음 듣기 · 여성"). 다른 음성으로 대체 재생할 때도 실제 음성을 표시한다 [R-36].
- 카드 전체가 눌리는 `ExpressionCard` 안에 들어가므로, 버튼은 자체 `Pressable`로 탭을 처리해 카드의 상세 이동이 함께 실행되지 않게 한다.

### 1.3 `PlaybackRateButton`

- 높이 36의 pill이며 현재 배속을 표시한다(`1.0x`).
- 탭할 때마다 `1.0x → 0.75x → 1.25x → 1.0x` 순으로 바뀐다 [R-37]. 학습자는 느리게 듣기를 더 자주 쓰므로 0.75x를 바로 다음에 둔다.
- 값은 전역으로 저장한다(Zustand persist `playbackRate`). 설정 화면에는 항목을 두지 않는다 [R-12].
- 재생 중에 바꾸면 즉시 적용한다.

### 1.4 전역 플레이어 규칙

- 동시에 하나만 재생한다. 재생 키는 `{contentId}:{target}`이다. 새 재생 요청이 오면(같은 카드의 다른 대상 포함) 기존 재생을 멈춘다.
- 다음 경우에 멈춘다.
  - 화면 포커스를 잃을 때(`useFocusEffect` cleanup)
  - 앱이 백그라운드로 갈 때(`AppState`)
  - 녹음을 시작하기 전
  - 보상형 광고를 표시하기 전
- 오디오 모드: 첫 재생 직전과 녹음이 끝난 뒤 `setAudioModeAsync({ playsInSilentMode: true, allowsRecording: false, interruptionMode: 'duckOthers', shouldPlayInBackground: false })`를 적용한다 [R-17, R-94]. 녹음 화면은 `restorePlaybackAudioMode()`를 호출한다.

### 1.5 점수 색상 토큰 [R-09]

`src/theme/colors.ts`의 `AppTheme`에 추가한다.

| 토큰 | 구간 | light | dark |
|---|---|---|---|
| `scoreExcellent` | 90~100 | `#16A34A` | `#4ADE80` |
| `scoreGood` | 80~89 | `#65A30D` | `#A3E635` |
| `scoreFair` | 60~79 | `#EA580C` | `#FB923C` |
| `scorePoor` | 0~59 | `#DC2626` | `#F87171` |
| `scoreNone` | 평가 불가·빠뜨림 | `#9CA3AF` | `#6B7280` |

색상만으로 상태를 구분하지 않는다 [R-10].

- 60점 미만 단어는 밑줄을 함께 표시한다.
- 빠뜨린 단어는 취소선으로 표시한다.
- 단어 상세 시트에는 상태 라벨을 글자로 보여준다.

---

## 2. 홈 (`app/(tabs)/home.tsx`) [R-01]

오늘의 문장 카드(`ExpressionCard`)에서 세 대상을 각각 재생할 수 있다(D-12).

| 대상 | 위치 | variant |
|---|---|---|
| `sentence` | 헤더의 북마크 버튼 **왼쪽** | `icon` |
| `keyword` | KEY EXPRESSION 박스 오른쪽 위, `KEY EXPRESSION` 라벨과 같은 줄 | `mini` [R-73] |
| `example` | 예문 박스 오른쪽 위, 예문 첫 줄과 같은 높이 | `mini` [R-73] |

- `ExpressionCard`에 `audioEnabled?: boolean` prop을 추가한다. `true`일 때만 세 버튼을 렌더링한다. 홈의 오늘의 문장 카드와 상세 화면에서 `true`로 쓴다.
- 지난 문장 카드(`compact`)에는 버튼을 넣지 않는다.
- 버튼은 자체 `Pressable`로 탭을 처리해 카드 전체의 상세 이동이 실행되지 않게 한다.
- 예문 박스는 `compact`가 아닐 때만 보이므로, `example` 버튼도 그때만 나온다.
- 홈에는 속도 조절과 "말하기" 진입점을 두지 않는다 [R-18].

```text
┌───────────────────────────────────────────┐
│ [Daily] [B1]                  (🔊) (🔖)   │ ← sentence
│ Let's narrow down our options.            │
│ 선택지를 좁혀 보자.                         │
│ ┌ KEY EXPRESSION ─────────────────── 🔊 ┐ │ ← keyword
│ │ narrow down                           │ │
│ │ 범위를 좁히다                           │ │
│ └───────────────────────────────────────┘ │
│ ┌──────────────────────────────────── 🔊 ┐ │ ← example
│ │ We narrowed the list down to three    │ │
│ │ candidates.                           │ │
│ │ 우리는 후보를 세 명으로 좁혔어요.          │ │
│ └───────────────────────────────────────┘ │
│ [저장하기]                    자세히 보기 → │
└───────────────────────────────────────────┘
```

---

## 3. 표현 상세 (`app/expression/[id].tsx`) [R-02]

`ExpressionCard` 바로 아래, "Usage" 카드 위에 "Listen & Speak" 카드를 새로 둔다. 기존 `detailCard` 스타일을 쓴다.

```text
┌───────────────────────────────────────┐
│ LISTEN & SPEAK                        │
│ 듣고 따라 말해보기                       │
│ [🔊 원어민 발음 듣기 · 여성]   [1.0x]   │
│ [        🎙 직접 말해보기        ]      │
│ 오늘 2회 평가할 수 있어요                │
└───────────────────────────────────────┘
```

- kicker: `detail.kicker` / 제목: `detail.title`
- 상단의 `ExpressionCard`는 `audioEnabled`로 세 대상 버튼을 그대로 보여준다.
- 카드는 DB 콘텐츠면 항상 보인다. 1행은 음성이 있을 때만 둔다 [R-113].
- 1행: `AudioPlayButton variant="pill" target="sentence"` + `PlaybackRateButton` [R-75]
- 2행: primary 버튼 `detail.speak_cta` → `router.push('/speaking/{content_index}')`
- 3행(보조 문구):
  - 로그인 사용자: 남은 횟수(`quota.remaining_short`). 화면에 들어올 때 `get_pronunciation_quota()`로 조회한다.
  - 게스트: `detail.guest_hint`
  - 평가가 꺼져 있거나 월 예산이 소진됨: `detail.unavailable_hint`. 버튼은 그대로 두고 말하기 화면에서 안내한다.
- `Stack` 등록: `speaking/[id]`는 `presentation: "card"`, 제목은 `speaking.screen_title`이다 [R-03].

---

## 4. 말하기 화면 (`app/speaking/[id].tsx`)

### 4.1 레이아웃

스크롤 화면 하나에 위에서부터 다음 영역을 둔다. 결과는 별도 라우트 없이 같은 화면 하단에 표시한다 [R-03].

1. **문장 카드**: 영어 문장(22pt, 굵게), 한국어 뜻, `AudioPlayButton pill` + `PlaybackRateButton`
2. **녹음 영역**: 상태별 내용(4.3절)
3. **결과 영역**: `completed`일 때만 표시(5장)
4. **광고 안내 문구**: 무료 평가를 다 쓰고 광고 보상이 남아 있으면(`remaining_today = 0`, `reward_available`, 광고 표시 가능) 맨 아래에 회색 글씨로 `quota.exhausted_note`를 보여준다. 한도 카드(같은 내용을 이미 안내한다), 광고·반영 대기 중, 게스트·동의 전에는 숨긴다 [R-137]. 남은 횟수 칩은 두지 않는다.

### 4.2 상태 머신

| 상태 | 진입 조건 | 녹음 영역 표시 | 허용 동작 → 다음 상태 |
|---|---|---|---|
| `guest` | 세션 없음 | 로그인 안내 카드 [R-13] | 로그인하기 → `/login` (모달) → 돌아오면 `idle` |
| `consent_required` | 로그인 상태이고 현재 버전의 동의가 없음(`quota.consent_granted = false`), 또는 `CONSENT_REQUIRED` 응답 | 동의 안내 카드(4.6절) [R-82] | 내용 확인하고 동의하기 → 동의 시트 / 시트에서 동의 성공 → `idle` / 동의하지 않음 → 그대로 |
| `idle` | 기본(동의 완료) | 마이크 버튼(72pt 원형, `primary`), `record.idle_hint` | 마이크 탭 → 권한 미확정 `requesting_permission` / 권한 있음 → `recording` [R-80] |
| `requesting_permission` | 권한 미확정 | 스피너 | 허용 → `recording` / 거부 → `permission_denied` |
| `permission_denied` | 권한 거부 | `permission.denied_*` 카드 + 설정 열기 | 설정 열기 → `Linking.openSettings()` / 화면 복귀 시 다시 확인 |
| `recording` | 녹음 중 | 정지 버튼(빨강), 10초 링 카운트다운, 레벨 막대, 남은 초 | 정지 → `recorded` / 10초 도달 → `recorded` + 토스트 `record.auto_stopped` [R-15] / 취소 → `idle` |
| `recorded` | 녹음 완료 | 내 녹음 듣기, 다시 녹음, primary "발음 평가 받기", `record.discard_hint` | 평가 → `analyzing` / 다시 녹음 → `idle`(기존 녹음 삭제) |
| `analyzing` | 업로드·분석 중 | 스피너 + `analyze.progress`, 모든 버튼 비활성 | 성공 → `completed` / 실패 → `error` / 한도 → `limit_reached` |
| `completed` | 결과 수신. **진입 즉시 녹음 버퍼·파일 삭제** (D-13) [R-83] | 녹음 영역 숨김, 결과 영역 표시. 내 녹음 듣기는 없다 | 다시 말하기 → `idle` (새 `request_id`) |
| `error` | 오류. 재시도할 수 있도록 녹음은 유지 | 오류 문구(`COPY.md` 5장) + 재시도·다시 녹음 | 재시도 → `analyzing` (같은 `request_id`) / 다시 녹음 → `idle` / `CONSENT_REQUIRED` → `consent_required`(녹음 삭제) |
| `limit_reached` | 일일·호출·예산 한도 | 한도 카드(4.5절) | 광고 보기 → `reward_loading` |
| `reward_loading` | 광고 로드·표시 중 | 스피너 `reward.loading` | 보상 이벤트 → 토스트 `reward.credited` + `recorded`(녹음이 있으면) 또는 `idle`, 서버 반영은 뒤에서 확인 [R-137] / 실패 → `limit_reached` + 토스트 |
| `reward_pending` | 광고 뒤 "발음 평가 받기"를 눌렀는데 서버 반영이 아직 확인되지 않음 | 스피너 `reward.pending` | 반영 확인 → `analyzing` / 광고 뒤 30초가 지나도 미반영 → `limit_reached`(녹음 유지) + 토스트 `reward.delayed` [R-137] |

세부 규칙:

- `uploading`과 `analyzing`은 화면에서 하나로 보인다 [R-05]. 내부 상태는 PRD 10.4절처럼 나눠도 된다.
- 녹음 시작 직후 1초 동안은 정지 버튼을 비활성화한다 [R-04]. 카운트다운 없이 탭하면 바로 녹음을 시작한다.
- 1초 미만이거나 무음이면 서버를 호출하지 않는다. `recorded`로 가지 않고 `idle`로 돌아가며 `record.too_short`나 `record.silent`를 토스트로 보여준다.
- 할당량과 동의 여부는 화면에 들어올 때 `get_pronunciation_quota()` 한 번으로 조회하고, 평가 응답과 오류 응답의 `quota`로 갱신한다 [R-20].
- 녹음 버퍼·파일은 `completed` 진입, 다시 녹음, 취소, 화면 이탈, 백그라운드 전환 중 가장 먼저 일어나는 시점에 삭제한다(PRD 5.4절).
- `recorded` 상태에서 "발음 평가 받기"를 누르기 전에 남은 횟수가 0이면 바로 `limit_reached`로 간다. 녹음은 유지해서, 광고를 본 뒤 그대로 평가할 수 있게 한다.
- 화면에 들어올 때와 "다시 말하기"를 누를 때 이미 평가할 수 없으면 녹음 전에 `limit_reached`로 간다 [R-112].
- 광고 보상은 광고를 끝까지 본 즉시 반영된 것으로 보고 녹음 화면으로 돌아간다. 뒤에서 `claim_assessment_reward()`로 즉시 지급받는다(1초 미만, R-138). claim이 실패했을 때만 서버 반영(SSV)을 1.5초 간격으로 최대 30초 동안 뒤에서 확인한다. 반영 전에 평가를 요청하면 `reward_pending`에서 기다린다. 30초 안에 반영되지 않으면 토스트 `reward.delayed`를 보여주고, 마이크 앞(`idle`)이면 `limit_reached`로 돌아간다. 녹음 중이면 그대로 두고 평가 요청 때 한도 카드로 보낸다 [R-137].

### 4.3 녹음 영역 와이어프레임

```text
[idle]                         [recording]                    [recorded]
┌─────────────────────┐        ┌─────────────────────┐        ┌─────────────────────┐
│        (🎙)          │        │   ◜  7초 남음  ◝      │        │ [▶ 내 녹음 듣기]       │
│ 버튼을 누르고 문장을  │        │      (■ 정지)         │        │ [↺ 다시 녹음]          │
│ 소리 내어 읽어 주세요 │        │   ▁▃▅▇▅▃▁ (레벨)     │        │ [   발음 평가 받기   ]  │
│ 최대 10초까지 녹음돼요 │        │     [녹음 취소]       │        │ 평가 후 녹음은 삭제돼요  │
└─────────────────────┘        └─────────────────────┘        └─────────────────────┘
```

### 4.4 화면 이탈

- 녹음 중에 이탈하면 녹음을 중단하고 버퍼를 버린다. 확인 창은 띄우지 않는다.
- 분석 중에 이탈하려 하면 확인 창(`Alert`)을 띄운다: `analyze.leave_title`, `analyze.leave_body` [R-06]. "나가기"를 고르면 요청은 서버에서 계속 처리되어 결과가 저장되고 횟수도 차감되지만, 화면에서는 볼 수 없다.
- 백그라운드로 전환되면 녹음을 중단하고 버린다. 분석 요청은 그대로 진행한다.

### 4.5 한도 카드 [R-14]

```text
┌───────────────────────────────────────┐
│ 오늘 평가를 모두 사용했어요              │
│ 광고를 보면 1번 더 평가할 수 있어요      │
│ (오늘 2번 더 받을 수 있어요)             │
│ [  ▶ 광고 보고 1회 더 평가하기  ]       │
└───────────────────────────────────────┘
```

| 조건 | 제목 / 본문 | 버튼 |
|---|---|---|
| 일일 한도 + 광고 보상 남음 | `limit.daily_title` / `limit.reward_body` | `limit.reward_cta` |
| 일일 한도 + 광고 보상 소진 | `limit.daily_title` / `limit.come_back` | 없음 |
| 하루 호출 상한 | `limit.calls_title` / `limit.come_back` | 없음 |
| 월 예산 소진 | `limit.monthly_title` / `limit.monthly_body` | 없음(광고 숨김) |
| 기능 차단 | `limit.disabled_title` / `limit.disabled_body` | 없음 |

데모 계정(`isAdminMode`)은 광고가 꺼져 있으므로 광고 버튼을 표시하지 않는다.

### 4.6 동의 안내 카드와 동의 시트 (D-14) [R-82]

로그인 사용자가 현재 버전에 동의하지 않았으면, 녹음 영역에 마이크 버튼 대신 안내 카드를 둔다. 문장 카드의 원어민 음성 재생은 그대로 쓸 수 있다.

```text
[녹음 영역: consent_required]          [동의 시트 (바텀시트, 최대 높이 85%)]
┌───────────────────────────────┐     ┌─────────────────────────────────┐
│ 🛡 발음 평가를 시작하기 전에     │     │ 음성 데이터 처리 안내              │
│   확인해 주세요                  │     │ 발음 평가를 위해 아래와 같이 ...   │
│ 발음을 평가하려면 녹음한 목소리를│     │ ─────────────────────────────── │
│ 분석해야 해요. 음성은 평가에만   │     │ 이용 목적   발음 평가와 교정 피드백 │
│ 쓰고 바로 폐기돼요.             │     │ 처리 항목   녹음한 음성            │
│ [  내용 확인하고 동의하기  ]     │     │ 보유 기간   피드백 생성 즉시 폐기   │
└───────────────────────────────┘     │ 저장 정보   평가 결과(탈퇴 시 삭제) │
                                      │ 처리 위탁   Microsoft (대한민국)   │
                                      │ 동의 거부   평가만 이용 불가        │
                                      │ 철회 방법 안내 · 처리방침 전문 보기  │
                                      │ [      동의하고 시작하기      ]    │
                                      │ [        동의하지 않음        ]    │
                                      └─────────────────────────────────┘
```

- 시트 내용은 스크롤된다. 두 버튼은 하단에 고정한다.
- "동의하고 시작하기"와 "동의하지 않음"은 같은 크기·같은 위계로 두지 않는다. 다만 "동의하지 않음"을 숨기거나 흐리게 하지 않는다(텍스트 버튼, `colors.text`).
- 체크박스는 두지 않는다. 버튼 탭 자체가 명시적 동의 행위다.
- "동의하고 시작하기" → `grant_speech_consent(version)` 호출 중 버튼에 스피너 → 성공하면 시트를 닫고 `idle` / 실패하면 토스트 `consent.save_failed`, 시트 유지.
- "동의하지 않음" → 시트를 닫고 카드를 유지한다. 다시 묻는 팝업은 띄우지 않는다.
- "개인정보처리방침 전문 보기"는 기존 법적 고지 화면(`app/legal/...`)의 개인정보처리방침으로 이동한다.
- 이전 버전에 동의했던 사용자에게는 카드 제목을 `consent.updated_title`로 바꾼다 [R-79]. 동의 버전 2를 도입할 때 구현한다 [R-114].

---

## 5. 결과 영역

```text
┌───────────────────────────────────────┐
│            ( 84 )  종합 점수            │
│   지난 시도 76점 → 이번 84점 (+8)        │  ← 같은 화면에서 2회째부터 [R-07]
│ 정확도   ████████░░  82               │
│ 유창성   █████████░  88               │
│ 완성도   ██████████ 100               │
├───────────────────────────────────────┤
│ 전반적으로 잘 발음했어요. ...           │  ← 요약 피드백
├───────────────────────────────────────┤
│ I  think  this  is  a  good  idea.    │  ← 단어별 색상, 탭하면 상세
│    ‾‾‾‾‾                              │
│ 추가로 말한 단어: [really]              │
│ 빠뜨린 단어: good                       │
├───────────────────────────────────────┤
│ 이 단어를 연습해 보세요                  │
│ ┌ think · 58점 ─────────────────────┐ │
│ │ 해당 단어의 발음을 다시 연습해 보세요. │ │
│ │ /θ/ 혀끝을 윗니 아래에 가볍게 대고... │ │
│ └───────────────────────────────────┘ │
├───────────────────────────────────────┤
│ [↺ 다시 말하기]   [🔊 원어민 발음 듣기]  │
└───────────────────────────────────────┘
```

- **종합 점수**: 원형 링(지름 120), 숫자는 정수로 반올림한다 [R-26]. 링 색은 점수 구간 토큰을 쓴다.
- **세부 점수**: 가로 막대 3개. 값이 `null`이면 막대 없이 `result.score_missing`을 표시한다.
- **이전 시도 비교**: 같은 화면 세션 안의 직전 점수만 메모리에 둔다. 서버 기록은 조회하지 않는다(기록 화면은 범위 밖).
- **요약 피드백**: 서버 응답의 `feedback.summary`를 그대로 표시한다. 규칙은 `COPY.md` 6장에 있다.
- **단어 줄**: 기준 문장 순서대로 표시한다. `Insertion`은 "추가로 말한 단어" 칩으로, `Omission`은 "빠뜨린 단어" 한 줄로 따로 모은다 [R-24].
- **연습 카드**: `feedback.focus_words`(최대 3개). 음소 팁이 있으면 IPA 기호와 함께 보여준다.
- **버튼**: "다시 말하기"(primary), "원어민 발음 듣기"(secondary)

---

## 6. 단어 상세 시트 [R-08]

기존 `SaveToCategoryModal`처럼 `Modal` 기반 바텀시트로 만든다.

```text
┌───────────────────────────────────────┐
│ think                         58점    │
│ 추가 연습 권장 · 발음 오류              │
│ 해당 단어의 발음을 다시 연습해 보세요.   │
│ ───────────────────────────────────── │
│ /θ/  ███░░░░░░░  35                   │
│ /ɪ/  ████████░░  81                   │
│ /ŋ/  █████████░  90                   │
│ /k/  █████████░  92                   │
│ ───────────────────────────────────── │
│ /θ/ 발음 팁                            │
│ 혀끝을 윗니 아래에 가볍게 대고 ...       │
│ 예시: think, three, thank              │
│ [🔊 문장 다시 듣기]          [닫기]      │
└───────────────────────────────────────┘
```

- 음소가 없으면(PA-06 미구현, 빠뜨린 단어 등) 음소 영역을 숨긴다.
- 팁은 가장 낮은 음소 1개만 보여준다. 가이드가 없는 음소면 팁 영역을 숨긴다.
- 단어 단위 음성은 MVP에 없으므로 "문장 다시 듣기"를 제공한다.

---

## 7. 설정 (`app/(tabs)/settings.tsx`) [R-11]

"Preferences" 섹션의 학습 알림 아래에 행을 추가한다.

```text
원어민 음성
문장 듣기와 말하기 연습에 사용할 음성을 골라요.
[ 여성 | 남성 ]                     [▶ 미리 듣기]
```

- 세그먼트 컨트롤(두 칸). 선택한 칸은 배경 `primary`, 글자 흰색이다.
- 미리 듣기는 선택한 음성으로 오늘의 문장을 재생한다. 그 음성이 준비되지 않았으면 비활성화한다.
- 선택은 Zustand persist의 `ttsVoice`(`'female' | 'male'`)에 저장하며, 기본값은 `'female'`이다 [R-19].
- 기존 Preferences 행 스타일(`settingRow`, `settingTitle`, `settingDescription`)을 재사용한다.

### 7.1 음성 데이터 처리 동의 (Account 섹션) [R-81]

로그인 사용자에게만, "Account" 섹션의 계정 정보 아래·로그아웃 위에 행을 추가한다.

```text
음성 데이터 처리 동의                        [동의 철회]
2027년 1월 5일에 동의함
발음 평가에 녹음한 음성을 쓰는 것에 대한 동의예요. 마이크 권한은 기기 설정에서 따로 관리해요.
```

- 동의하지 않은 상태면 `settings.consent.not_agreed`를 보여주고 버튼은 두지 않는다. 동의는 말하기 화면에서 한다.
- "동의 철회" → 확인 창(`Alert`): `settings.consent.revoke_*` → 철회 성공 시 토스트 `settings.consent.revoked`.
- 회원탈퇴 확인 문구에 발음 평가 기록과 동의 기록을 추가한다(`COPY.md` 9장).

---

## 8. 접근성

- 모든 아이콘 버튼에 `accessibilityLabel`을 단다(`COPY.md` 9장).
- 녹음 중 남은 시간은 화면 낭독기가 매초 읽지 않도록 5초, 3초, 0초에만 알린다(`accessibilityLiveRegion="polite"`).
- 결과가 나오면 종합 점수와 요약 피드백을 한 번 읽어준다.
- 단어 칩은 "think, 58점, 추가 연습 권장"처럼 점수와 상태를 함께 읽는다.
- 터치 영역은 최소 44×44pt를 지킨다.

---

## 9. 분석 이벤트 발생 위치

| 이벤트 (PRD 17장) | 발생 위치 |
|---|---|
| `tts_play` | `AudioPlayButton` 재생 시작 (`target` 포함) |
| `tts_play_error` | 다운로드·재생 실패 |
| `tts_voice_change` | 설정 세그먼트 변경 |
| `speaking_open` | 말하기 화면 진입 |
| `speech_consent_result` | 동의 시트에서 버튼 선택(`agreed: true/false`) |
| `speech_consent_revoke` | 설정에서 철회 성공 |
| `recording_complete` | `recorded` 진입(자동 종료 여부 포함) |
| `assessment_result` / `assessment_error` | 평가 응답 |
| `assessment_limit_reached` | `limit_reached` 진입 |
| `assessment_reward_offer` | 광고 버튼 노출·광고 로드 결과 |
| `assessment_reward_credited` | 광고 뒤 서버 반영 확인(뒤에서 확인, R-137) |
