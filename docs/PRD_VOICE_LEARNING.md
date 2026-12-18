# 오늘의 문장 — 음성 학습 기능 고도화 PRD

| 항목 | 내용 |
|---|---|
| 프로젝트명 | 오늘의 문장 (Daily English Sentence) |
| 문서 버전 | v1.19 |
| 작성일 | 2026-12-11 |
| 이전 버전 | v1.0 초안, v1.1 코드베이스 정합, v1.2~v1.9 결정·구현 반영 |
| 부속 문서 | [`voice/UI_SPEC.md`](voice/UI_SPEC.md), [`voice/COPY.md`](voice/COPY.md), [`voice/PHONEME_GUIDE.md`](voice/PHONEME_GUIDE.md), [`voice/PRIVACY_AMENDMENT.md`](voice/PRIVACY_AMENDMENT.md) |
| 프로젝트 유형 | 기존 서비스 기능 고도화 |
| 앱 | Expo SDK 56 + React Native 0.85 (Expo Prebuild, `ios/`·`android/` Git 미추적) |
| 출시 | 단일 릴리스 (앱 2.0.0), iOS(App Store)·Android(Google Play) 동시 |
| 백엔드 | Supabase (PostgreSQL, Edge Functions, Storage, pg_cron, pg_net, Vault) |
| TTS | Google Cloud Text-to-Speech, 문장·핵심 표현·예문 × 여성·남성 |
| 발음 평가 | Azure AI Speech Pronunciation Assessment (Short Audio REST, Korea Central) |
| 녹음 | `expo-audio` `useAudioStream` (PCM) + 앱에서 WAV 인코딩 |
| 광고 | Google AdMob 보상형 광고 + 서버 측 확인(SSV) |
| 개발 범위 | MVP |

---

## 0. 이전 버전 대비 변경 요약

### 0.1 확정된 결정

| ID | 결정 | 근거 |
|---|---|---|
| D-01 | 원어민 음성 듣기는 게스트 포함 전원, 발음 평가는 로그인 사용자만 | 게스트(기기 저장 모드)는 Supabase 세션이 없어 서버 측 사용자별 한도를 적용할 수 없다. 인증 구조를 바꾸지 않는다. |
| D-02 | TTS는 콘텐츠 게시 시점에 생성하고, 게시 후 문장이 수정되면 재생성 | 콘텐츠는 주 1회 LLM 생성 → 관리자 검수·수정 → 승인 → 게시 흐름이다. |
| D-03 | iOS·Android 동시 출시 | 앱은 이미 두 스토어에 배포 중이다. |
| D-04 | 발음 평가는 하루 기본 2회, 이후 보상형 광고 시청으로 추가 | 무료 제공량 안에서 운영하면서 이용량을 늘린다. 보상은 AdMob SSV로 서버에서 검증한다. R-138부터는 광고가 끝나면 앱의 시청 완료 신호로 먼저 지급하고 SSV로 사후 확인한다(DEC-32). |
| D-05 | 단일 릴리스 (TTS와 발음 평가를 함께 출시) | v1.2 결정 |
| D-06 | 녹음은 최대 10초 | v1.2 결정. 월 분석 예산 효율을 높인다. |
| D-07 | TTS 음성은 여성 1종, 남성 1종이며 설정 화면에서 선택 | v1.2 결정 |
| D-08 | Azure Speech 리전은 Korea Central | v1.2 결정. 한국 리전에서 Pronunciation Assessment를 지원한다. |
| D-09 | 녹음은 `expo-audio`의 `useAudioStream`으로 PCM을 받아 앱에서 WAV로 만든다 | `expo-audio` 56.0.0에 추가된 실시간 PCM 캡처 API. iOS·Android 모두 int16 PCM과 샘플레이트 지정을 지원한다(5.5절). |
| D-10 | 발음 평가 결과는 서버에 저장한다. PK·FK로 평가한 사용자 본인에게만 귀속시키고, 회원탈퇴 시까지 보관한다 | v1.3 결정. 재요청 시 결과를 재사용하고(AC-17), 향후 기록·복습 기능의 기반이 된다. |
| D-11 | 발음 평가는 하루 기본 2회 + 보상형 광고 최대 3회, 하루 최대 5회 | v1.4 결정. 광고 1회당 1회 추가. |
| D-12 | TTS 대상은 메인 카드의 문장(`sentence`), 핵심 표현(`keyword`), 예문(`example`) 3종이다 | v1.5 결정. 예: "Let's narrow down our options." / "narrow down" / "We narrowed the list down to three candidates." |
| D-13 | 녹음 음성은 그 평가 요청을 처리하는 동안에만 쓰고, 피드백을 만든 즉시 폐기한다. 서버·Storage·DB·로그·Azure 어디에도 보관하지 않는다 | v1.6 결정. Apple 기준상 요청 처리 후 즉시 폐기하는 데이터는 App Store 개인정보 라벨의 "수집"에 해당하지 않는다(12.3절). |
| D-14 | 발음 평가를 처음 이용할 때 음성 데이터 처리 내용을 안내하고, 동의한 사용자만 이용할 수 있다. 서버가 동의 여부를 확인한다 | v1.6 결정 |
| D-15 | Google TTS 인증은 서비스 계정 키 대신 TTS 전용으로 제한한 API 키를 쓴다 | v1.7. 조직 정책 `iam.disableServiceAccountKeyCreation`(보안 기본 설정)으로 서비스 계정 키를 만들 수 없다. 정책을 끄지 않는다. |

### 0.2 코드베이스와 맞춘 주요 변경 (v1.0 대비)

| v1.0 | 현재 | 이유 |
|---|---|---|
| `sentences` 테이블, `sentence_id` | `contents` 테이블, `content_id`(= `contents.id`, bigint) | 실제 문장 테이블은 `public.contents`이다. |
| 앱이 문장 ID를 안다고 가정 | 앱은 `content_index`를 표현 ID로 사용한다. 음성·평가용으로 `contents.id`를 추가로 조회한다. | 기존 라우팅·학습 로직을 유지한다. |
| `sentences`에 음성 컬럼 추가 | 별도 테이블 `content_audios` (콘텐츠 × 대상 × 음성) | 대상 3종, 음성 2종이다(D-07, D-12). |
| 버킷 `sentence-audios`, 경로 `sentences/{id}/v{n}.mp3` | 버킷 `content-audios`, 경로 `contents/{content_id}/{target}/{voice}/v{n}-{시도ID}.mp3` | 대상 3종(D-12) × 음성 2종(D-07). 시도ID는 R-88 |
| 함수 `generate-sentence-audio`, `backfill-sentence-audios` | `generate-content-audio`, `backfill-content-audios`, `admob-reward-callback` | 기존 `generate-weekly-content` 명명 규칙을 따른다. |
| 하루 신규 문장 10개 | 주 1회 8개 게시 (월 약 35개) | |
| 사용자별 일일 3회 | 기본 2회 + 보상형 광고 (D-04) | |
| 일일 한도 초기화: 한국 시간 자정 | 사용자 학습일 기준(`profiles.timezone`, 기본 `Asia/Seoul`) | 기존 학습일 계산과 일치시킨다. |
| 녹음 최대 30초, 2MB | 최대 10초, 400KB | D-06. 10초 × 16kHz × 16bit × mono ≈ 320KB |
| 녹음 라이브러리 "검증 후 선정" | `expo-audio` `useAudioStream` | D-09. 같은 모듈의 파일 녹음기(`useAudioRecorder`)는 Android에서 MediaRecorder를 써서 WAV를 만들 수 없으므로 사용하지 않는다. |
| 음소 예시 `θ` (암묵적 IPA) | `PhonemeAlphabet: "IPA"`를 명시 | Azure en-US 기본 음소 표기는 SAPI이다. |
| 기기 음성 캐싱 | 음성 파일만 캐시 금지 정책의 예외로 허용 | README 정책: "콘텐츠 캐시를 영구 저장하지 않는다" |
| Google Play 개인정보만 언급 | 앱 내 개인정보처리방침, App Store 라벨, Google Play 데이터 보안을 모두 갱신 | |
| "LLM API 미사용" | "음성 기능에 LLM 미사용" | 콘텐츠 생성에는 이미 OpenAI를 사용 중이다. |
| 지표·모니터링 수단 미정 | Firebase Analytics 이벤트, 기존 Discord 알림 | 이미 연동되어 있다. |

---

## 1. 프로젝트 개요

### 1.1 배경

오늘의 문장은 하루 한 문장의 영어 표현과 번역, 활용 정보를 제공하는 콘텐츠 중심 학습 앱이다. 현재 학습 방식은 읽고 이해하는 데 집중되어 있어, 실제 발음을 듣거나 직접 말한 결과에 대한 피드백을 받을 수 없다.

AI 음성 합성과 발음 평가를 도입해 듣기와 말하기를 포함한 능동적인 학습 환경을 제공한다.

### 1.2 목적

- 메인 카드의 문장·핵심 표현·예문에 자연스러운 원어민 수준의 AI 음성을 여성·남성 2종으로 제공한다.
- 사용자가 직접 발음하고 객관적인 평가 결과를 확인할 수 있게 한다.
- 문장 중심 학습을 듣기·말하기·반복 학습이 가능한 서비스로 확장한다.
- 기존 Supabase 인프라와 운영 방식을 유지하며 외부 API 비용을 무료 제공량 안에서 관리한다.

### 1.3 핵심 학습 사이클

문장 학습 → 원어민 발음 청취 → 직접 말하기 → AI 발음 평가 → 교정 및 반복 학습

---

## 2. 개발 범위

### 2.1 MVP 포함 범위

| ID | 기능 | 대상 | 우선순위 |
|---|---|---|---|
| TTS-01 | 콘텐츠 게시 시 TTS 음성 생성 (문장·핵심 표현·예문 × 여성·남성) | 서버 | P0 |
| TTS-02 | 기존 게시 콘텐츠 음성 일괄 생성 | 서버 | P0 |
| TTS-03 | 음성 파일 저장 및 재사용 | 서버 | P0 |
| TTS-04 | 문장·핵심 표현·예문별 음성 재생 및 정지 | 전원 | P0 |
| TTS-05 | 재생 속도 조절 | 전원 | P1 |
| TTS-06 | 기기 내부 음성 캐싱 | 전원 | P1 |
| TTS-07 | 게시 후 문장·핵심 표현·예문 수정 시 해당 음성 재생성 | 서버 | P0 |
| TTS-08 | 설정에서 원어민 음성(여성·남성) 선택 | 전원 | P0 |
| PA-01 | 마이크 권한 및 녹음 (최대 10초) | 로그인 | P0 |
| PA-02 | 내 녹음 다시 듣기 | 로그인 | P1 |
| PA-03 | Azure 기반 발음 평가 | 로그인 | P0 |
| PA-04 | 문장 단위 종합 평가 | 로그인 | P0 |
| PA-05 | 단어별 발음 평가 | 로그인 | P0 |
| PA-06 | 음소별 발음 평가 | 로그인 | P1 |
| PA-07 | 규칙 기반 한국어 피드백 | 로그인 | P0 |
| PA-08 | 평가 결과 서버 저장 | 서버 | P0 |
| PA-09 | 게스트의 평가 진입 시 로그인 안내 | 게스트 | P0 |
| PA-10 | 최초 이용 시 음성 데이터 처리 안내·동의, 설정에서 철회 | 로그인 | P0 |
| SYS-01 | 사용자별 일일 평가 한도 (기본 2회) | 서버 | P0 |
| SYS-02 | 보상형 광고 시청 시 평가 횟수 추가 (SSV 검증) | 로그인 | P0 |
| SYS-03 | 서비스 전체 월간 분석 예산 | 서버 | P0 |
| SYS-04 | API 사용량·오류 모니터링 및 Discord 알림 | 서버 | P0 |
| SYS-05 | 기능 긴급 차단 스위치 (TTS·평가 개별) | 서버 | P0 |
| SYS-06 | Firebase Analytics 이벤트 | 앱 | P1 |

PA-08이 P0인 이유: 같은 평가 요청이 다시 들어왔을 때(예: 응답을 받기 직전 네트워크가 끊겨 앱이 재시도하는 경우) Azure를 다시 호출하지 않고 저장된 결과를 돌려주려면 결과가 저장되어 있어야 한다(AC-17).

- 저장된 결과는 평가한 사용자 본인에게만 귀속되고, 회원탈퇴 시까지 보관한다(D-10, 7.2절).
- 지난 평가 기록을 보여주는 **조회 화면**은 범위에 포함하지 않는다.

- P0: 출시 필수
- P1: P0 완료 후 같은 릴리스 안에서 구현

### 2.2 개발 제외 범위

- LLM 기반 자유 형식 발음 코칭
- 실시간 AI 음성 대화, 자유 발화 평가
- 문법·어휘 평가
- 운율(Prosody) 평가
- 영국식 등 복수 악센트, 3종 이상의 음성
- 음성 선택의 계정 간 동기화 (기기별 설정)
- 상세 화면의 추가 예문(`extra_examples`)과 단어 단위 음성
- 게스트의 발음 평가, 게스트용 익명 로그인
- 프리미엄(구독)과의 연동. 현재 프리미엄은 mock 상태다.
- 위젯 음성 재생, 백그라운드 재생·녹음
- 오프라인 재생. 앱은 `ConnectivityGate`로 인터넷 연결을 필수로 요구한다.
- 평가 기록 조회 화면, 발음 성장 통계
- 자체 음성 모델, 별도 백엔드 서버

---

## 3. 시스템 아키텍처

### 3.1 기술 스택

| 영역 | 기술 | 비고 |
|---|---|---|
| 앱 | Expo SDK 56, Expo Router, Zustand | 기존 유지 |
| 인증 | Supabase Auth (Apple·Google·카카오) + 게스트 모드 | 변경 없음 |
| DB | Supabase PostgreSQL | 마이그레이션 파일로 관리 |
| 서버리스 | Supabase Edge Functions (Deno) | |
| 비동기 호출 | pg_net + Vault | 기존 주간 생성·Discord 알림과 같은 패턴 |
| 스케줄 | pg_cron | 기존 주간 생성과 같은 패턴 |
| 파일 저장 | Supabase Storage (Public bucket) | |
| 음성 합성 | Google Cloud TTS REST | |
| 발음 평가 | Azure Speech Short Audio REST, Korea Central | |
| 재생 | `expo-audio` (`useAudioPlayer`) | 신규 설치. `expo-av`는 지원 종료되어 사용하지 않는다 |
| 녹음 | `expo-audio` (`useAudioStream`, int16 PCM) | 신규 설치. 같은 모듈을 쓰므로 녹음용 라이브러리를 따로 추가하지 않는다 |
| 파일 | `expo-file-system` | 신규 설치. 음성 캐시와 녹음 임시 파일 |
| 광고 | `react-native-google-mobile-ads` | 기존 사용 중 |
| 분석 | `@react-native-firebase/analytics` | 기존 사용 중 |
| 알림 | Discord Webhook (Vault) | 기존 사용 중 |
| 비밀 키 | Supabase Edge Function Secrets, Database Vault | |

### 3.2 설계 원칙

1. 기존 학습 로직(`complete_current_content`, `get_review_queue` 등), 콘텐츠 게시 함수(`publish_content_release`), 인증 흐름의 **본문을 수정하지 않는다**. 필요한 연동은 트리거와 신규 함수로 추가한다.
2. 외부 AI API는 Edge Function을 통해서만 호출하며, 인증 정보는 앱에 포함하지 않는다.
3. TTS 음성은 콘텐츠·대상·음성 단위의 공용 리소스이다.
4. 발음 평가는 로그인 사용자의 요청에 대해서만 수행한다.
5. 사용자 녹음은 서버·Storage·Azure 어디에도 영구 저장하지 않는다.
6. 음성 기능의 실패가 콘텐츠 게시와 문장 학습을 실패시키지 않는다.
7. 네이티브 설정은 `app.config.js`와 config plugin으로만 변경한다(`ios/`, `android/` 직접 수정 금지).
8. 음성 기능에는 LLM을 사용하지 않는다.
9. 서버 변경은 기존 앱(1.0.5)과 호환되어야 한다. 신규 테이블·컬럼 추가만 하므로, 앱 출시 전에 서버를 먼저 배포할 수 있다.

### 3.3 전체 흐름

```text
[게시] publish_content_release()
   └─ contents.status → published
        └─ (트리거) content_audios(sentence·keyword·example × female·male) = pending → pg_net → generate-content-audio
              └─ 입력 정규화 → Google TTS × 최대 6 → Storage(content-audios) → content_audios 갱신

[안전망] pg_cron (매일) → backfill-content-audios → 누락·실패·음성 변경분 재처리

[듣기] 앱 → contents + content_audios 조회
   └─ 대상(문장·핵심 표현·예문) 버튼 → 설정한 음성 선택 → 캐시 확인 → 없으면 Public URL 다운로드 → expo-audio 재생

[녹음] expo-audio useAudioStream(16kHz, mono, int16) → PCM 버퍼 누적(최대 10초)
   └─ 앱에서 WAV 헤더 작성 → 임시 파일

[평가] 앱(로그인) → assess-pronunciation (JWT)
   └─ 검증 → 한도 예약 → Azure(Korea Central) → 정규화·피드백 → pronunciation_attempts 저장 → 응답

[보상] 앱 → issue_assessment_reward_token() → 보상형 광고(SSV customData = token)
   ├─ 보상 이벤트 → 앱 → claim_assessment_reward(token) → 즉시 지급 [R-138]
   └─ AdMob → admob-reward-callback → 서명 검증 → 지급 확인(앱이 claim하지 않았으면 지급)
```

---

## 4. Feature 1 — 원어민 AI 발음 제공

### 4.1 기능 정의

Google Cloud TTS로 게시된 콘텐츠의 메인 카드 텍스트 3종을 여성·남성 2종의 음성으로 변환한다(D-12). 사용자는 설정에서 고른 음성으로 각각 반복해서 들을 수 있다.

| 대상(`target`) | 원본 컬럼 | 메인 카드 위치 | 예시 |
|---|---|---|---|
| `sentence` | `contents.sentence` | 카드 상단 문장 | Let's narrow down our options. |
| `keyword` | `contents.keyword` | KEY EXPRESSION 박스 | narrow down |
| `example` | `contents.example` | 예문 박스 | We narrowed the list down to three candidates. |

- 콘텐츠 하나당 최대 6개 파일이다(3대상 × 2음성).
- `keyword`나 `example`이 NULL이거나 빈 문자열이면 그 대상의 음성은 만들지 않고, 앱에서 해당 재생 버튼을 숨긴다 [R-76].
- 상세 화면의 추가 예문(`extra_examples`)은 대상이 아니다.
- 발음 평가(Feature 2)의 기준 문장은 `sentence`만 사용한다 [R-74].

### 4.2 핵심 정책

- 음성은 콘텐츠·대상·음성 조합별 공용 리소스이다.
- 재생할 때마다 TTS API를 호출하지 않는다.
- 게시되지 않은 콘텐츠(`draft`, `reviewing`, `approved`, `rejected`)의 음성은 만들지 않는다. 따라서 Public bucket을 사용해도 미게시 콘텐츠가 노출되지 않는다.
- 음성 종류는 `female`, `male` 두 개로 고정한다. 실제 Google 음성 이름은 서버 설정(`speech_settings.tts_voices`)으로 관리한다.

### 4.3 게시 시점 음성 생성 (TTS-01)

`publish_content_release()`는 수정하지 않는다. 대신 `contents`에 트리거를 추가한다.

1. 관리자가 `publish_content_release(release_id)`를 실행한다.
2. `contents.status`가 `published`로 바뀌는 행마다, 트리거가 텍스트가 있는 대상(`sentence`, `keyword`, `example`) × 음성(`female`, `male`)의 `content_audios` 행을 `pending`으로 만든다. 이미 있으면 유지한다.
3. 트리거가 pg_net으로 `generate-content-audio`를 호출한다(콘텐츠당 1회). pg_net 요청은 트랜잭션이 커밋된 뒤에 전송된다.
4. Edge Function이 대상·음성 조합마다 원자적으로 선점한다(`processing`). 동시 호출이 와도 한 번만 생성된다.
5. 원본 텍스트를 TTS 입력으로 정규화하고(4.7절), Google TTS를 호출해 Base64 응답을 MP3 바이너리로 변환한다.
6. `content-audios/contents/{content_id}/{target}/{voice}/v{audio_version}-{claim_token 앞 8자}.mp3`에 업로드한다(`upsert: false`) [R-88].
7. `tts_text`, `audio_path`, `voice_name`, `duration_ms`, `generated_at`을 기록하고 `ready`로 바꾼다.
8. 같은 조합의 이전 버전 파일을 삭제한다.

트리거 요구사항:

- Vault 설정(`daily_english_project_url`, 크론 시크릿)이 없으면 **예외 없이 건너뛴다**. 기존 Discord 알림 트리거와 같은 방식이며, 게시 트랜잭션을 절대 실패시키지 않는다. 로컬 pgTAP 테스트 환경도 이 경로를 탄다.
- 트리거에서 TTS 결과를 기다리지 않는다. 실패하면 `failed`로 남고 백필이 재처리한다.

### 4.4 게시 후 텍스트 수정 시 재생성 (TTS-07)

관리자는 Table Editor나 마이그레이션으로 게시된 콘텐츠를 직접 수정할 수 있다.

- 게시 상태에서 `sentence`, `keyword`, `example` 중 값이 **실제로 바뀐 컬럼의 대상만** 처리한다: 그 대상의 두 음성 행에서 `audio_version += 1`, `pending`으로 설정하고 생성 함수를 호출한다.
  - 예: `keyword`만 고치면 `keyword` 음성 2개만 다시 만든다.
- `keyword`나 `example`이 NULL·빈 문자열로 바뀌면 그 대상의 행을 정리 대상으로 표시하고, 백필이 Storage 파일과 함께 삭제한다. 반대로 값이 생기면 행을 새로 만든다.
- `meaning`, `keyword_meaning`, `example_meaning`, `extra_examples` 등 다른 컬럼을 수정할 때는 재생성하지 않는다.
- 재생성이 끝나기 전까지 앱은 그 대상의 재생 버튼을 비활성화한다. 이전 텍스트의 음성을 재생하지 않기 위해서다.
- 게시가 취소되면(`published`에서 다른 상태로) 그 콘텐츠의 Storage 파일을 모두 삭제한다(백필 작업에서 정리).

### 4.5 음성 설정 변경 시 재생성

- 운영자가 `speech_settings.tts_voices`의 `female` 또는 `male` 음성 이름을 바꾸면, 백필이 `content_audios.voice_name`이 설정값과 다른 행을 찾아 버전을 올리고 재생성한다.
- 재생성이 끝나기 전까지는 기존 음성을 계속 제공한다. 텍스트 내용은 같기 때문이다.

### 4.6 기존 콘텐츠 음성 생성 (TTS-02)

- 대상: 게시된 콘텐츠의 대상·음성 조합 중 다음에 해당하는 것
  - `content_audios` 행이 없는 경우(텍스트가 있는 대상만)
  - `pending`인 경우
  - `failed`이고 `attempts < 5`인 경우
  - `processing` 상태로 10분 넘게 멈춘 경우
  - `voice_name`이 현재 설정과 다른 경우(4.5절)
- 정리 대상(텍스트가 없어진 대상, 게시가 취소된 콘텐츠)의 파일과 행을 삭제한다.
- `content_index` 순으로 `batch_size`만큼 처리하고 `has_more`를 반환한다.
- 4.3절의 선점·생성 절차를 재사용한다.
- 수동 실행과 pg_cron 일일 실행(안전망)을 모두 지원한다.
- 예상 규모: 기존 게시 콘텐츠 약 150~200개 × (문장 약 45자 + 핵심 표현 약 12자 + 예문 약 60자) × 2종 ≈ 5만 자 → 무료 제공량 범위.
- 앱 출시 전에 백필을 끝내, 출시 시점에 모든 게시 콘텐츠의 3개 대상에 음성이 준비되어 있어야 한다.

### 4.7 TTS 설정과 입력 정규화

| 항목 | 초기 설정 |
|---|---|
| Provider | Google Cloud TTS (`text:synthesize`) |
| Model | Chirp 3: HD 또는 Neural2. 두 음성은 같은 모델 계열을 쓴다 (Q-01) |
| Language | en-US |
| Voice | `female` 1종, `male` 1종. `speech_settings.tts_voices`로 관리 |
| Audio Encoding | MP3 |
| Storage `cacheControl` | 1년. 버전이 경로에 포함되어 불변이다 |

생성량이 월 약 210건(35콘텐츠 × 3대상 × 2종)이지만 글자 수가 적어 비용 차이가 거의 없으므로, 음질을 기준으로 고른다.

**TTS 입력 정규화** [R-72]

원본 텍스트를 그대로 읽으면 어색한 기호가 있어, 생성 전에 다음 규칙을 적용한다. 결과는 `content_audios.tts_text`에 저장해 운영자가 확인할 수 있게 한다.

| 규칙 | 예시 |
|---|---|
| 앞뒤 공백 제거, 연속 공백 하나로 | |
| `~`, `…`, `...` 제거 | `be down for ~` → `be down for` |
| 괄호는 지우고 안의 단어는 남김 | `give (someone) a hand` → `give someone a hand` |
| `sb`·`sth`·`sb.`·`sth.`을 단어로 바꿈 | `remind sb of sth` → `remind somebody of something` |
| ` / `로 나열된 대안은 쉼표로 이어 읽음 | `look into / check out` → `look into, check out` |
| 정규화 후 영문자가 없으면 생성하지 않고 `failed`(`last_error = 'EMPTY_TTS_TEXT'`) | |

- `sentence`와 `example`은 문장 그대로 읽는다. 위 규칙은 주로 `keyword`에 해당한다.
- 콘텐츠 검수 문서(`docs/CONTENT_REVIEW_AND_PUBLISH.md`)에 "핵심 표현은 소리 내어 읽을 수 있는 형태인지" 확인 항목을 추가한다.

### 4.8 재생 요구사항 (TTS-04)

배치 위치:

| 화면 | 요소 |
|---|---|
| 홈 오늘의 문장 카드 (`ExpressionCard`) | 문장·핵심 표현·예문 각각의 재생·정지 버튼 |
| 표현 상세 (`app/expression/[id].tsx`) | `ExpressionCard`의 3개 재생 버튼 + "Listen & Speak" 카드(문장 재생, 속도 조절, "직접 말해보기") |
| 말하기 화면 (신규) | 문장 재생·정지, 속도 조절 |
| 설정 (`app/(tabs)/settings.tsx`) | 원어민 음성 선택, 미리 듣기 (4.10절) |

동작:

- 설정에서 고른 음성을 재생한다.
- 고른 음성이 준비되지 않았고 다른 음성이 준비되어 있으면, 다른 음성으로 재생한다. 이 판단은 대상마다 따로 한다.
- 두 음성 모두 준비되지 않았으면 그 대상의 버튼을 비활성화하고 "음성 준비 중"으로 안내한다.
- 앱 전체에서 플레이어는 하나만 사용한다. 다른 대상이나 다른 콘텐츠를 재생하면 기존 재생을 멈춘다.
- 화면을 떠나거나 앱이 백그라운드로 가면 재생을 멈춘다.
- 보상형 광고를 표시하기 전과 녹음을 시작하기 전에 재생을 멈춘다.
- 다운로드 중에는 로딩 상태를 표시한다.
- 재생에 실패하면 재시도할 수 있다.
- iOS 무음 모드에서도 재생한다(Q-05).

앱 데이터:

- `ContentProvider` select에 `id`와 `content_audios(target, voice_key, audio_path, audio_status, audio_version)` 관계 조회를 추가한다.
- `EnglishExpression`에 다음을 추가한다. 기존 `id`(= `content_index`)는 그대로 둔다.
  - `contentId: number`
  - `audios: Partial<Record<'sentence' | 'keyword' | 'example', Partial<Record<'female' | 'male', { path: string; version: number }>>>>` (준비된 음성만)
- `ContentProvider`는 `keyword`·`example`이 비어 있으면 `sentence`로 대체해 표시한다(기존 동작). 이 경우 대체된 텍스트에는 `keyword`·`example` 음성이 없으므로 버튼을 숨긴다.
- 재생 URL은 `{SUPABASE_URL}/storage/v1/object/public/content-audios/{audio_path}`이다.
- 콘텐츠 목록은 앱을 시작할 때 한 번 불러온다. 게시 직후에는 음성이 아직 준비되지 않았을 수 있으며, 다음 새로고침 때 반영된다.

### 4.9 재생 속도 (TTS-05)

- 0.75x / 1.0x / 1.25x. 버튼을 누를 때마다 순환한다.
- `expo-audio`의 `setPlaybackRate`로 피치를 보정해 재생하며, 새 음성 파일을 만들지 않는다.
- 선택한 속도는 기기에 저장하고(Zustand persist), 3개 대상 모두에 적용한다.

### 4.10 원어민 음성 선택 (TTS-08)

- 설정 화면에 "원어민 음성" 항목을 추가한다: `여성` / `남성`.
- 미리 듣기 버튼으로 오늘의 문장(`sentence`)을 선택한 음성으로 재생한다.
- 선택값은 Zustand persist(`ttsVoice`)로 기기에 저장하며, 게스트도 사용할 수 있다. 서버에는 저장하지 않는다.
- 기본값은 `여성`이다(Q-09).
- 음성을 바꾸면 재생 중인 음성을 멈추고, 다음 재생부터 3개 대상 모두 새 음성을 쓴다.

### 4.11 기기 캐싱 (TTS-06)

README의 "콘텐츠 캐시 영구 저장 금지" 정책에 다음 예외를 추가한다.

> TTS 음성 파일은 학습 기록이 아닌 공용 정적 리소스이므로 기기 캐시 디렉터리에 보관할 수 있다.

- 캐시 디렉터리의 `audio/` 아래에 `{content_id}-{target}-{voice}-v{audio_version}.mp3`로 저장한다.
- 버전이 파일명에 들어가므로 텍스트가 수정되면 자동으로 무효화된다. 새 버전을 받으면 같은 조합의 이전 버전 파일을 삭제한다.
- 용량 한도는 30MB이고, 넘으면 가장 오래 사용하지 않은 파일부터 지운다.
- OS가 캐시를 비워도 다시 다운로드하면 되므로 문제없다.

---

## 5. Feature 2 — 직접 말하기 및 AI 발음 평가

### 5.1 기능 정의

로그인 사용자가 학습 문장을 직접 발음하면 최대 10초까지 녹음한다. 녹음은 Azure Pronunciation Assessment로 정확도, 유창성, 완성도를 평가하고 한국어 피드백을 제공한다.

### 5.2 평가 방식

- Scripted Assessment를 사용하며, 기준 문장(ReferenceText)은 서버가 `contents.sentence`에서 조회한다.
- STT 결과를 원문과 단순 비교하는 방식은 사용하지 않는다.

### 5.3 사용자 흐름

1. 표현 상세에서 "직접 말해보기"를 누른다. 신규 화면 `app/speaking/[id].tsx`로 이동한다(`[id]` = `content_index`).
2. **게스트**는 "발음 평가는 로그인 후 이용할 수 있어요" 안내와 로그인 버튼을 본다(PA-09). 원어민 음성 듣기는 그대로 가능하다.
3. 남은 평가 횟수와 동의 여부를 조회한다(`get_pronunciation_quota()`).
4. **동의하지 않은 사용자**는 음성 데이터 처리 안내를 보고 동의해야 녹음할 수 있다(5.11절, PA-10). 동의하지 않으면 평가 기능만 막히고, 원어민 음성 듣기는 그대로 가능하다.
5. 마이크 권한을 확인한다. OS 권한 요청은 동의 다음에 한다.
6. 녹음한다. 10초가 되면 자동으로 끝난다. 평가를 요청하기 전에는 내 녹음을 다시 들을 수 있다.
7. 평가를 요청하면 결과와 피드백을 표시한다. 결과를 받는 즉시 기기의 녹음 파일을 삭제한다(D-13).
8. 다시 말하기나 원어민 음성 다시 듣기로 반복한다.
9. 남은 횟수가 0이면 보상형 광고로 추가할 수 있다(5.10절).

### 5.4 마이크·녹음 요구사항

- 음성 데이터 처리에 동의한 뒤(5.11절), 처음 녹음할 때 `requestRecordingPermissionsAsync()`로 권한을 요청한다. 거부되면 설정 앱으로 이동하도록 안내한다.
- 녹음 시작·종료 상태, 경과 시간과 남은 시간(10초 카운트다운), 입력 레벨을 표시한다.
- 녹음 중에는 원어민 음성 재생을 막는다.
- 10초가 되면 자동으로 종료한다. 기준은 받은 샘플 수이다.
- 기기의 녹음 버퍼와 임시 파일은 다음 중 가장 먼저 일어나는 시점에 삭제한다(D-13) [R-83].
  - 평가 결과를 받았을 때. 결과 화면에서는 내 녹음을 다시 들을 수 없다.
  - 다시 녹음하거나 녹음을 취소할 때
  - 화면을 떠날 때
  - 앱이 백그라운드로 갈 때(녹음 중이면 녹음도 중단)
- 재시도 가능한 오류(타임아웃 등)가 나면, 같은 `request_id`로 다시 보낼 수 있도록 위 시점까지만 파일을 유지한다.
- 1초 미만 녹음과 무음(버퍼 RMS가 기준 미만)은 서버로 보내지 않고 다시 녹음하도록 안내한다.

### 5.5 녹음 구현과 파일 규격

**규격**

| 항목 | 요구사항 |
|---|---|
| 형식 | WAV (RIFF, 44바이트 헤더), PCM |
| Sample Rate | 16,000Hz |
| Channels | Mono |
| Bit Depth | 16bit (little-endian) |
| 길이 | 1초 이상, 10초 이하 |
| 최대 크기 | 400KB (10초 = 320,044바이트) |
| 저장 | 기기 임시 파일만. 평가가 끝나거나 취소되면 삭제 |

**구현: `expo-audio` `useAudioStream`**

`expo-audio` 56.0.0에 추가된 실시간 PCM 캡처 API를 사용한다. 패키지 소스(56.0.13)를 확인한 결과는 다음과 같다.

| 플랫폼 | 네이티브 구현 | 16kHz 처리 |
|---|---|---|
| iOS | `AVAudioEngine` input tap | 하드웨어 샘플레이트에서 `AVAudioConverter`로 요청한 샘플레이트·int16으로 변환한다 |
| Android | `AudioRecord` (`AudioSource.MIC`, `ENCODING_PCM_16BIT`) | 요청한 샘플레이트를 기기가 지원하지 않으면 다른 샘플레이트로 대체한다 |

구현 절차:

1. `useAudioStream({ sampleRate: 16000, channels: 1, encoding: 'int16', onBuffer })`로 스트림을 만든다.
2. `stream.start()` 뒤에 `stream.sampleRate`와 `stream.channels`를 확인한다. 16000Hz mono가 아니면 앱에서 16kHz mono로 다운샘플링한다. Phase 0에서 실제 기기의 발생 빈도를 확인한다.
3. `onBuffer`의 `ArrayBuffer`를 메모리에 누적한다(10초 ≈ 320KB). 샘플 수가 10초 분량에 도달하면 `stream.stop()`을 호출한다.
4. 버퍼의 RMS로 입력 레벨 표시와 무음 판정을 한다.
5. 44바이트 WAV 헤더와 PCM 데이터를 합쳐 `expo-file-system`으로 캐시 디렉터리에 임시 파일을 쓴다. 이 파일을 내 녹음 재생과 업로드에 쓴다.

같은 모듈의 파일 녹음기(`useAudioRecorder`)는 사용하지 않는다. Android의 `AndroidOutputFormat`에 WAV가 없기 때문이다(MediaRecorder 기반).

**주의 사항**

- **iOS 오디오 세션**: `AudioStream.start()`는 세션을 `.record`·`.measurement`로 바꾸고, `stop()`할 때 세션을 비활성화한다. 녹음 후 원어민 음성이나 내 녹음을 재생하기 전에 `setAudioModeAsync`로 재생 모드를 다시 설정해야 한다. 설정하지 않으면 소리가 나지 않거나 수화부로 재생될 수 있다.
- **Android 마이크 점유**: 다른 앱이 마이크를 쓰고 있으면 `AudioRecord` 초기화가 실패한다. "다른 앱이 마이크를 사용 중이에요"로 안내한다.
- **config plugin**: `app.config.js`에 다음처럼 추가한다.

  ```js
  ["expo-audio", {
    microphonePermission: "영어 문장을 직접 발음하고 발음 평가를 받기 위해 마이크를 사용합니다.",
    recordAudioAndroid: true,
    enableBackgroundPlayback: false,
    enableBackgroundRecording: false
  }]
  ```

  플러그인 기본값은 `enableBackgroundPlayback: true`이다. 이 값을 끄지 않으면 iOS 백그라운드 오디오 모드와 Android 포그라운드 서비스가 추가되어 심사에서 문제가 될 수 있다.
- **신규 API**: SDK 56에서 처음 추가된 API이므로, Phase 0에서 iOS·Android 실기기와 릴리스 빌드(`enableMinifyInReleaseBuilds`)로 검증한다.
- **긴 문장**: 생성 문장은 최대 120자(약 20단어)이다. 학습자가 천천히 말하면 10초에 가까울 수 있다. TTS 1.0x 길이(`content_audios.duration_ms`)를 Phase 0에서 확인해 10초 한도가 충분한지 판단한다(Q-10).
- M4A·AAC를 확장자만 바꾸는 방식은 허용하지 않는다. 서버가 WAV 헤더를 파싱해 검증한다.

### 5.6 평가 요청 처리 (`assess-pronunciation`)

1. JWT를 검증하고(`verify_jwt = true`) 검증된 토큰에서 `user_id`를 추출한다.
2. 평가 기능이 꺼져 있으면(`speech_settings.assessment_enabled = false`) `FEATURE_DISABLED`를 반환한다.
   - 현재 버전의 음성 데이터 처리 동의가 없으면 오디오를 읽지 않고 `CONSENT_REQUIRED`를 반환한다(D-14).
3. multipart에서 `content_id`, `request_id`(uuid), `audio`를 읽는다.
4. 같은 사용자의 같은 `request_id`를 처리한다.
   - 완료된 기록이 있으면 저장된 결과를 반환한다.
   - 처리 중이면 `REQUEST_IN_PROGRESS`를 반환한다.
5. 크기(≤ 400KB)를 검증하고 WAV 헤더를 파싱한다(RIFF/WAVE, PCM=1, 16000Hz, 1ch, 16bit). 재생 시간은 데이터 크기로 **서버에서 계산**하며, 1초 이상 10.5초 이하(여유 0.5초)만 허용한다.
6. 무음 검사: RMS가 기준값보다 낮으면 Azure를 호출하지 않고 `SILENT_AUDIO`를 반환한다.
7. `contents`에서 `id = content_id`이고 `status = 'published'`인 문장을 조회한다.
8. `reserve_pronunciation_assessment()`로 한도를 원자적으로 예약한다(7.6절, 11.3절).
9. Azure를 호출한다. 타임아웃은 20초다.
10. 응답을 정규화하고 규칙 기반 피드백을 만든다.
11. `pronunciation_attempts`에 저장하고 사용량 상태를 확정한다.
12. 표준 응답을 반환한다.

오디오 폐기 규칙(D-13):

- Edge Function은 오디오를 메모리에서만 다룬다. 파일·Storage·DB에 쓰지 않는다.
- 로그에는 오디오 바이트, Base64, 인식된 문장 원문을 남기지 않는다. 길이·상태 코드만 남긴다.
- 응답을 만든 뒤 오디오 버퍼 참조를 해제한다. 오류가 나도 같다.
- Azure Speech 리소스는 데이터 로깅을 끄고 운영한다. Short Audio REST는 요청 처리 후 오디오를 보관하지 않는다는 점을 Phase 0에서 공식 문서로 확인한다.
- 저장하는 것은 오디오에서 파생된 평가 결과(`pronunciation_attempts`)뿐이다.

Azure 호출 결과에 따른 처리:

| 결과 | 사용량 상태 | 일일 횟수 차감 | 월 예산 차감 | 응답 |
|---|---|---|---|---|
| 성공(점수 있음) | `success` | O | O | 결과 |
| `NoMatch`, `InitialSilenceTimeout` | `no_result` | X | O | `NO_SPEECH_DETECTED` |
| 타임아웃·네트워크 오류(전송 이후) | `unknown` | X | O | `UPSTREAM_TIMEOUT` |
| 400, 429 | `failed` | X | X | `UPSTREAM_ERROR`, `RATE_LIMITED` |
| 401, 403 | `failed` | X | X | `UPSTREAM_ERROR` + Discord 알림 |

일일 횟수가 차감되지 않는 실패를 악용하지 못하도록, 사용자당 하루 Azure 호출 상한(`max_assessment_calls_per_day`, 기본 10)을 별도로 둔다.

### 5.7 Azure 설정

| 항목 | 값 |
|---|---|
| API | Speech to text REST API for short audio |
| 리전 | Korea Central (`koreacentral`) |
| Endpoint | `https://koreacentral.stt.speech.microsoft.com/speech/recognition/conversation/cognitiveservices/v1?language=en-US&format=detailed` |
| Content-Type | `audio/wav; codecs=audio/pcm; samplerate=16000` |
| `Pronunciation-Assessment` 헤더 | 아래 JSON을 Base64로 인코딩 |
| ReferenceText | 서버에서 조회한 `contents.sentence` |
| GradingSystem | `HundredMark` |
| Granularity | `Phoneme` |
| Dimension | `Comprehensive` |
| EnableMiscue | `true` |
| PhonemeAlphabet | `IPA` |
| Prosody | 비활성 |

실제 필드명과 자료형은 공식 명세를 기준으로 구현한다. Short Audio REST의 최대 길이(60초) 안에 들어온다.

**Phase 0 확인 결과** (2026-12-11, Korea Central, F0, TTS로 만든 16kHz WAV 11건)

- 위 헤더 그대로 HTTP 200, 응답 시간 0.4~0.75초.
- 점수 필드는 하위 객체 없이 `NBest[0]`(`AccuracyScore`, `FluencyScore`, `CompletenessScore`, `PronScore`)와 `Words[]`(`AccuracyScore`, `ErrorType`, `Phonemes[]`, `Syllables[]`)에 바로 있다. 파서는 `PronunciationAssessment` 하위 객체가 있는 형식도 함께 받는다.
- 최상위에 `SNR`(신호 대 잡음비)이 온다. 저장하지 않고, 결과 분석·튜닝용 로그 지표로만 쓴다.
- `Omission`은 정상 표시된다(단어 하나를 빼면 해당 단어 `Omission`, Completeness 80).
- **`Insertion`은 오지 않았다.** 단어를 더 말하면 인접 단어가 `Mispronunciation`(예: 18점)으로 표시되고, `Display`에서도 추가 단어가 빠진다. 5.8절 참고.
- `Display`·`ITN`은 숫자를 바꾼다(three → 3). 인식 문장은 `Lexical`을 쓴다 [R-85].

### 5.8 평가 결과 항목

| 항목 | 설명 |
|---|---|
| Pronunciation | 종합 점수 |
| Accuracy | 정확도 |
| Fluency | 유창성 |
| Completeness | 기준 문장 발화 완성도 |
| Word Accuracy | 단어별 정확도 |
| Phoneme Accuracy | 음소별 정확도 (IPA) |
| Error Type | `None`, `Mispronunciation`, `Omission`, `Insertion` |

- 점수는 0~100이다. 반환되지 않은 항목은 임의로 채우지 않고 `null`로 둔다.
- `Insertion`은 Short Audio REST에서 실제로 오지 않을 수 있다(5.7절). "추가로 말한 단어" 영역은 `Insertion`이 있을 때만 보여준다 [R-86].
- 인식된 문장(`recognized_text`)은 `NBest[0].Lexical`(소문자, 문장부호 없음, 숫자를 단어로 유지)을 저장한다 [R-85].
- 기준 문장의 단어는 원래 순서대로 표시한다. `Insertion` 단어는 "추가로 말한 단어" 영역에 따로 표시한다.

### 5.9 단어별 시각화

| 점수 | 상태 | 색상 |
|---|---|---|
| 90~100 | 매우 정확함 | 초록 |
| 80~89 | 정확함 | 연두 |
| 60~79 | 추가 연습 권장 | 주황 |
| 0~59 | 집중 연습 권장 | 빨강 |
| 평가 불가 / Omission | 데이터 없음 / 빠뜨림 | 회색 / 회색 취소선 |

- 앱 내부 시각화 기준이며 Azure 공식 등급이 아니다.
- 색상은 `src/theme/colors.ts`에 토큰으로 추가하고, 다크 모드에서도 구분할 수 있어야 한다.
- 단어를 누르면 정확도, 오류 유형, 음소별 점수를 보여준다.

### 5.10 보상형 광고로 평가 횟수 추가 (SYS-02)

**정책 (기본값, `speech_settings`로 조정)**

| 항목 | 기본값 |
|---|---|
| 하루 기본 제공 | 2회 |
| 광고 1회 시청당 추가 | 1회 |
| 하루 광고 보상 상한 | 3회 (하루 최대 5회) |
| 보상 토큰 유효 시간 | 30분 |

**노출 조건**: 다음을 모두 만족할 때만 "광고 보고 1회 더 평가하기" 버튼을 보여준다.

- 남은 횟수가 0이다.
- 오늘 받을 수 있는 광고 보상이 남아 있다.
- 월 예산이 남아 있다.
- 평가 기능이 켜져 있다.

월 예산이 소진되면 광고를 보여주지 않는다. 쓸 수 없는 기능을 위해 광고를 보게 하지 않는다.

**흐름**

1. 앱이 `issue_assessment_reward_token()`을 호출한다. 서버는 상한과 예산을 확인한 뒤 토큰(uuid)을 발급한다(`issued`).
2. 앱이 발음 평가 전용 보상형 광고 단위를 로드한다.
   - `serverSideVerificationOptions`에 `{ customData: <token> }`만 넣는다. 로그인 계정 ID(`userId`)는 광고 사업자에게 보내지 않는다 [R-40]. 토큰으로 서버에서 사용자를 찾는다.
   - 리뷰 종료 광고와 같은 광고 단위를 쓰지 않는다. SSV 콜백 URL을 별도로 설정해야 하기 때문이다.
3. 광고가 보상 이벤트를 보내면 앱이 바로 `claim_assessment_reward(token)`을 호출한다. 서버는 토큰이 이 사용자의 것이고 `issued` 상태이며 만료되지 않았고 하루 보상 상한 안인지 확인한 뒤 `claimed`로 바꾼다. `claimed`는 그 즉시 평가 횟수에 들어간다 [R-138].
4. 이와 별도로 AdMob이 `admob-reward-callback`을 호출한다(몇 초에서 몇 분 뒤).
5. 함수가 검증을 수행한다.
   - Google 공개 키로 ECDSA 서명을 검증한다(키는 캐시).
   - 광고 단위 ID가 설정값과 일치하는지 확인한다.
   - `transaction_id`가 처음 들어온 값인지 확인한다.
   - 토큰이 `claimed`이면 이미 지급한 것이므로 만료·상한을 보지 않고 `credited`로 바꿔 확인만 기록한다(중복 지급 없음).
   - 토큰이 `issued`이면(앱이 claim하지 못했거나 claim하지 않는 2.0.0 앱) 만료되지 않았는지 확인하고 보상은 토큰의 `user_id`에게 지급한다. 모두 통과하면 `credited`로 바꾼다.
6. 앱은 보상 이벤트를 받으면 바로 녹음 화면으로 돌아가고, 3단계 claim을 뒤에서 처리한다(1초 미만). 평가 요청이 claim보다 빠르면 claim이 끝날 때까지 기다린다. claim이 실패하면(연결 끊김 등) 최대 30초 동안 `get_pronunciation_quota()`로 SSV 지급을 기다리고, 그래도 없으면 "잠시 후 반영돼요"로 안내하고 한도 카드로 돌아간다(R-137). 같은 학습일 안에 지급되면 유효하다.
7. 광고를 불러오지 못하면 "지금은 광고를 불러올 수 없어요"로 안내하고 횟수를 지급하지 않는다.

**광고 설정**: 기존 `AdMobProvider` 설정(PG 등급, `tagForUnderAgeOfConsent`)을 그대로 따른다. 개발 빌드는 테스트 광고 단위를 사용한다. 광고를 보여주기 전에 재생 중인 음성을 멈춘다.

**예외 계정**: App Store 심사용 데모 계정은 광고가 숨겨지므로(`isAdminMode`) 보상을 받을 수 없다. 서버의 `speech_quota_overrides`에 데모 계정의 일일 한도(기본 20)를 등록한다. 클라이언트 플래그는 신뢰하지 않는다.

---

### 5.11 음성 데이터 처리 동의 (PA-10, D-14)

**시점**

- 로그인 사용자가 말하기 화면에 들어왔을 때 현재 버전의 동의가 없으면, 녹음 영역 대신 동의 안내 카드를 보여준다.
- 카드의 버튼으로 동의 시트를 열어 전문을 보여준다 [R-82].
- 동의는 계정 단위로 서버에 저장하므로, 기기를 바꿔도 다시 묻지 않는다 [R-78].
- 처리 내용(항목, 목적, 위탁 사업자, 보관 방식)이 바뀌면 `speech_settings.speech_consent_version`을 올려 다시 동의를 받는다 [R-79].

**안내 내용** (개인정보 보호법상 동의 시 알려야 할 사항 + 처리위탁. 문안은 `voice/COPY.md` 4.3절)

| 항목 | 내용 |
|---|---|
| 목적 | 영어 문장 발음 평가와 교정 피드백 제공 |
| 처리 항목 | 발음 평가 시 녹음한 음성 |
| 처리 방식·보유 기간 | 평가를 처리하는 동안에만 사용하고 피드백을 만든 즉시 폐기. 운영자 서버와 발음 평가 사업자에 저장하지 않음. 저장하는 것은 평가 결과(점수, 인식된 문장, 단어·음소별 결과)이며 회원탈퇴 시까지 보관 |
| 처리 위탁 | Microsoft Corporation (Azure AI Speech), 처리 지역 대한민국(Korea Central) |
| 거부 권리와 불이익 | 동의하지 않을 수 있으며, 이 경우 발음 평가만 이용할 수 없고 원어민 음성 듣기 등 다른 기능은 그대로 이용할 수 있음 |

**흐름**

1. 동의 안내 카드 → "내용 확인하고 동의하기"를 누르면 동의 시트가 열린다.
2. "동의하고 시작하기"를 누르면 `grant_speech_consent(version)`을 호출하고, 성공하면 `idle`로 간다. 그다음 녹음 버튼을 누를 때 OS 마이크 권한을 요청한다 [R-80].
3. "동의하지 않음"을 누르면 시트를 닫고 안내 카드를 그대로 둔다. 다시 누르면 언제든 동의할 수 있다.

**철회** [R-81]

- 설정의 계정 섹션에 "음성 데이터 처리 동의" 행을 둔다(로그인 사용자만). 동의 상태와 동의 일자를 보여주고, "동의 철회" 버튼을 둔다.
- 철회하면 `revoke_speech_consent()`를 호출한다. 이후 평가 요청은 서버에서 `CONSENT_REQUIRED`로 거부되고, 말하기 화면은 다시 동의 안내 카드를 보여준다.
- 철회해도 이미 저장된 평가 결과는 삭제하지 않는다. 평가 결과는 회원탈퇴 시 삭제된다(D-10).
- 철회는 OS 마이크 권한과 별개다. 안내 문구에서 두 가지를 구분해 설명한다.

## 6. 규칙 기반 피드백

### 6.1 설계 목적

Azure의 정형 데이터만으로 한국어 피드백을 만든다. LLM은 사용하지 않는다. 피드백 규칙과 음소 가이드는 Edge Function의 별도 모듈(`_shared/pronunciation/`)로 관리한다.

### 6.2 종합 점수 기반

| 점수 | 피드백 |
|---|---|
| 90~100 | 매우 자연스럽고 정확한 발음이에요! |
| 80~89 | 전반적으로 잘 발음했어요. 일부 단어를 다시 확인해 보세요. |
| 60~79 | 개선이 필요한 단어를 집중적으로 연습해 보세요. |
| 0~59 | 원어민 음성을 천천히(0.75x) 듣고 다시 따라 해보세요. |

### 6.3 오류 유형 기반

| Error Type | 피드백 |
|---|---|
| None | 별도의 오류가 발견되지 않았어요. |
| Mispronunciation | 해당 단어의 발음을 다시 연습해 보세요. |
| Omission | 기준 문장에서 해당 단어를 빠뜨렸어요. |
| Insertion | 기준 문장에 없는 단어를 발음했어요. |
| 그 외 | 해당 발음을 정확하게 평가하기 어려워요. |

### 6.4 음소별 교정 가이드

- en-US 40개 음소의 가이드 데이터는 [`voice/PHONEME_GUIDE.md`](voice/PHONEME_GUIDE.md)에 있다.
- 키는 Azure IPA 출력 기호와 **같은 문자열**을 쓰고, 표기 차이에 대비해 별칭을 둔다(예: `ɹ`/`r`, `i`/`iː`).
- Phase 0에서 수집한 46개 기호로 키를 확정했다. `g`는 ASCII, `i`·`u`는 길이 기호 없음, r 색채 모음(`ɑɹ` 등)과 `ju`는 한 단위로 온다.

### 6.5 생성 정책

세부 규칙과 문구는 [`voice/COPY.md`](voice/COPY.md) 6장에 있다.

- 종합 점수 피드백을 먼저 보여준다.
- 점수가 낮은 평가 항목을 우선 안내한다.
- 개선이 필요한 단어는 최대 3개(정확도 낮은 순)까지 보여준다.
- 음소 점수가 있으면 가장 낮은 음소의 가이드를 보여준다. 가이드가 없는 음소는 생략한다.
- `Omission`은 발음 오류와 구분해 표시한다.
- 데이터가 없으면 교정 내용을 만들지 않는다.
- "~해 보세요" 같은 권유형으로 표현하고, 오류를 단정하지 않는다.

---

## 7. 데이터베이스 설계

모든 변경은 `supabase/migrations/`의 새 마이그레이션으로 추가한다. 새 테이블은 기존 이벤트 트리거(`ensure_rls`)가 RLS를 자동으로 켜므로, 정책이 없으면 접근이 막힌다. 필요한 정책과 GRANT를 명시한다. `contents` 테이블에는 컬럼을 추가하지 않는다.

### 7.1 `content_audios` (신규)

콘텐츠 하나에 대상 3종(`sentence`, `keyword`, `example`) × 음성 2종(`female`, `male`)을 저장한다.

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `content_id` | bigint | `contents(id) on delete cascade` |
| `target` | text | `sentence`, `keyword`, `example` (CHECK) |
| `voice_key` | text | `female`, `male` (CHECK) |
| `voice_name` | text | 생성에 사용한 Google 음성 이름 |
| `tts_text` | text | 정규화 후 실제로 합성한 텍스트(4.7절) |
| `audio_version` | integer, 기본 1 | 원본 텍스트 수정·음성 변경 시 증가 |
| `audio_path` | text | Storage 내부 경로 |
| `audio_status` | text | `pending`, `processing`, `ready`, `failed`, `obsolete`(정리 대상) |
| `duration_ms` | integer | 1.0x 기준 음성 길이 |
| `generated_at` | timestamptz | 생성 완료 시각 |
| `status_changed_at` | timestamptz | 마지막 상태 변경 시각 |
| `claim_token` | uuid | 생성 시도 하나의 토큰. 완료·실패는 같은 토큰일 때만 반영된다 [R-89] |
| `claimed_until` | timestamptz | 선점 만료 시각(선점 후 10분). 지나면 다른 작업이 다시 선점할 수 있다 |
| `attempts` | smallint, 기본 0 | 연속 실패 횟수 |
| `last_error` | text | 마지막 오류 요약(민감 정보 제외) |
| `created_at`, `updated_at` | timestamptz | |

- PK: `(content_id, target, voice_key)`
- CHECK: `ready`이면 `audio_path`가 반드시 있어야 한다.
- RLS: `anon`과 `authenticated`는 게시된 콘텐츠의 `ready` 행만 SELECT할 수 있다(`exists (select 1 from contents c where c.id = content_id and c.status = 'published')`). 쓰기는 `service_role`만 가능하다.
- 트리거(`contents`에 추가)
  - 게시 전이: 텍스트가 있는 대상 × 설정된 음성 키마다 `pending` 행을 upsert하고, pg_net으로 생성 함수를 콘텐츠당 1회 호출한다.
  - `sentence`·`keyword`·`example` 변경(게시 상태): 바뀐 컬럼의 대상 행만 버전을 올리고 `pending`으로 바꾼다. 값이 비면 `obsolete`로 바꾼다. 그다음 생성 함수를 호출한다.
  - 게시 취소: 그 콘텐츠의 모든 행을 `obsolete`로 바꾼다.
  - Vault가 없으면 호출을 건너뛴다.
- 함수 (모두 `service_role` 전용, 구현: `supabase/migrations/20261211000100_add_content_audio_tts.sql`)
  - `claim_content_audio(p_content_id, p_target, p_voice_key)`: 원자적 선점. `{claimed, claim_token, source_text, voice_name, target_version, previous_path}` 또는 `{claimed: false, reason}`(`in_progress`, `already_ready`, `max_attempts`, `obsolete`, `not_found`, `not_published`, `voice_not_configured`)을 반환한다. 음성 변경 재생성은 `ready`를 유지한 채 선점한다(4.5절).
  - `complete_content_audio(..., p_claim_token, p_audio_path, p_audio_version, p_voice_name, p_tts_text, p_duration_ms)`: 토큰이 같을 때만 `ready`로 바꾸고, 지울 이전 파일 경로를 돌려준다. 그사이 텍스트가 수정됐으면 `stale_claim`으로 거부한다.
  - `fail_content_audio(..., p_claim_token, p_error)`: 실패 횟수 증가. 5회째에 Discord로 알린다.
  - `notify_content_release_published(p_release_id, p_force)`, `notify_overdue_content_releases(p_min_age_minutes)`: 게시 알림(9.5절). 구현: `supabase/migrations/20261211000200_notify_release_after_tts.sql`
  - `sync_all_content_audio_rows()`, `list_content_audio_jobs(p_limit)`, `take_obsolete_content_audios(p_limit)`: 백필용
  - `invoke_content_audio_function(p_function, p_body)`: Vault 설정이 없으면 조용히 건너뛰는 pg_net 호출
- 클라이언트 권한: `anon`·`authenticated`에게 `content_id, target, voice_key, audio_version, audio_path, audio_status, duration_ms` 열만 SELECT로 허용한다. `tts_text`, `last_error`, 선점 정보는 서버 전용이다 [R-93].

### 7.2 `pronunciation_attempts`

평가 결과는 평가한 사용자 본인에게만 귀속되며, 회원탈퇴 시까지 보관한다(D-10).

| 컬럼 | 타입 | 키·제약 | 설명 |
|---|---|---|---|
| `id` | uuid, 기본 `gen_random_uuid()` | **PK** | 평가 결과 식별자(응답의 `attempt_id`) |
| `user_id` | uuid, NOT NULL | **FK** → `profiles(id)` on delete cascade | 결과의 소유자 |
| `content_id` | bigint, NOT NULL | **FK** → `contents(id)` on delete cascade | 평가한 문장 |
| `request_id` | uuid, NOT NULL | UNIQUE (`user_id`, `request_id`) | 재요청 판별용. 사용자 범위 안에서만 유일하다 |
| `pronunciation_score` | real | CHECK 0~100 또는 NULL | 종합 점수 |
| `accuracy_score` | real | CHECK 0~100 또는 NULL | 정확도 |
| `fluency_score` | real | CHECK 0~100 또는 NULL | 유창성 |
| `completeness_score` | real | CHECK 0~100 또는 NULL | 완성도 |
| `recognized_text` | text | | 인식된 문장 |
| `word_details` | jsonb, NOT NULL | | 정규화된 단어·음소 결과 |
| `feedback` | jsonb, NOT NULL | | 응답에 담긴 피드백(재요청 시 그대로 반환) |
| `duration_ms` | integer, NOT NULL | CHECK 1000~10500 | 서버가 계산한 녹음 길이 |
| `provider` | text, NOT NULL | | `azure` |
| `created_at` | timestamptz, NOT NULL | | 평가 시각 |

**소유권 체인**: `auth.users(id)` → `profiles(id)` (기존 FK, on delete cascade) → `pronunciation_attempts.user_id` (on delete cascade)

**귀속 보장 규칙**

- **소유자 결정**: `user_id`는 Edge Function이 검증된 JWT에서 꺼낸 값으로만 채운다. 요청 본문으로 사용자 ID를 받지 않는다.
- **읽기**: `authenticated`에 SELECT만 GRANT하고, RLS 정책 `using ((select auth.uid()) = user_id)`로 본인 행만 보이게 한다. `anon`은 접근할 수 없다.
- **쓰기**: `anon`과 `authenticated`에는 INSERT·UPDATE·DELETE를 GRANT하지 않는다. INSERT는 `service_role`만 할 수 있다.
- **변경 불가**: 결과는 한 번 쓰면 수정하지 않는다. BEFORE UPDATE 트리거로 `user_id`, `content_id`, `request_id`, 점수 컬럼의 변경을 거부한다. `service_role`도 소유자를 바꿀 수 없다.
- **재요청 조회**: 항상 `user_id`와 `request_id`를 함께 조건으로 조회한다. 다른 사용자의 `request_id`와 값이 겹쳐도 그 사용자의 결과를 돌려주지 않는다.
- **ID로 접근 불가**: 응답에 포함된 `attempt_id`를 알아도, RLS 때문에 다른 사용자의 결과는 조회할 수 없다.
- **인덱스**: `(user_id, created_at desc)`, `(user_id, content_id)`

**보관과 삭제**

- 회원탈퇴 시까지 보관하며, 자동 만료 삭제는 하지 않는다.
- 탈퇴 경로는 다음과 같다. 별도 삭제 작업은 없다.
  1. 기존 `delete-account` 함수가 `auth.users`를 삭제한다.
  2. `profiles`가 cascade로 삭제된다.
  3. `pronunciation_attempts`가 cascade로 삭제된다.
- 문장 행이 삭제되면 해당 문장의 평가 결과도 삭제된다. 기존 `learning_logs`의 `contents` FK와 같은 정책이다. 운영에서는 문장을 삭제하지 않고 게시를 취소하므로 실제로 일어날 일은 드물다.

### 7.3 `speech_api_usage`

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `id` | uuid PK | |
| `user_id` | uuid, NULL 허용 | `profiles(id) on delete set null` |
| `request_id` | uuid | UNIQUE (`provider`, `operation`과 함께) |
| `content_id` | bigint, NULL 허용 | |
| `voice_key` | text, NULL 허용 | TTS일 때 |
| `provider` | text | `google`, `azure` |
| `operation` | text | `tts`, `assessment` |
| `usage_amount` | bigint | 글자 수 또는 ms |
| `usage_unit` | text | `characters`, `milliseconds` |
| `status` | text | `reserved`, `success`, `no_result`, `failed`, `unknown` |
| `learning_date` | date | 사용자 학습일(일일 한도 계산용) |
| `billing_month` | date | UTC 기준 월 1일(월 예산 계산용) |
| `error_code` | text | |
| `created_at`, `updated_at` | timestamptz | |

- 클라이언트는 접근할 수 없다(정책 없음, GRANT 없음).
- 내부 집계는 비용 추정용이다. 실제 과금은 각 클라우드의 청구 내역으로 확인한다.
- 평가 결과(7.2절)와 달리 사용자 학습 데이터가 아닌 운영 집계이다. 회원탈퇴 시 행을 지우지 않고 `user_id`만 NULL로 바꿔, 해당 월의 예산 계산이 틀어지지 않게 한다.

### 7.4 `ad_reward_grants`

| 컬럼 | 타입 | 설명 |
|---|---|---|
| `id` | uuid PK | SSV `custom_data`로 전달하는 토큰 |
| `user_id` | uuid | `profiles(id) on delete cascade` |
| `learning_date` | date | 발급 시점의 학습일 |
| `status` | text | `issued`, `claimed`(앱이 시청 완료를 알림, 횟수에 포함) [R-138], `credited`(SSV 확인), `expired` |
| `ad_transaction_id` | text, UNIQUE | SSV `transaction_id` |
| `expires_at` | timestamptz | |
| `credited_at` | timestamptz | |
| `claimed_at` | timestamptz | 앱이 시청 완료를 알린 시각 [R-138]. SSV가 끝내 오지 않으면 `claimed`로 남는다 |
| `created_at` | timestamptz | |

### 7.5 설정 테이블

`speech_settings` (단일 행. 하드코딩을 금지하고 운영 중 SQL로 조정한다)

| 키 | 기본값 |
|---|---|
| `tts_enabled` | true |
| `assessment_enabled` | true |
| `tts_voices` | `{"female": "en-US-Chirp3-HD-Aoede", "male": "en-US-Neural2-D"}` |
| `daily_free_assessments` | 2 |
| `reward_assessments_per_ad` | 1 |
| `max_rewarded_assessments_per_day` | 3 |
| `max_assessment_calls_per_day` | 10 |
| `monthly_assessment_budget_ms` | 16,200,000 (4.5시간) |
| `max_recording_ms` | 10,000 |
| `max_audio_bytes` | 409,600 |
| `budget_alert_ratio` | 0.8 |
| `speech_consent_version` | 1 |

`speech_quota_overrides`: `user_id`(PK, cascade), `daily_limit`, `reason`. 데모 계정 등록에 쓴다.

### 7.6 DB 함수

| 함수 | 호출 주체 | 역할 |
|---|---|---|
| `get_pronunciation_quota()` | authenticated | 아래 필드 반환 |
| `grant_speech_consent(p_version)` | authenticated | 현재 버전 동의 기록. `p_version`이 현재 버전과 다르면 거부 |
| `revoke_speech_consent()` | authenticated | 유효한 동의에 `revoked_at` 기록 |
| `has_speech_consent(p_user_id)` | service_role | 평가 요청 시 동의 확인 |
| `issue_assessment_reward_token()` | authenticated | 상한·예산 확인 후 토큰 발급 |
| `claim_assessment_reward(p_token)` | authenticated | 광고 보상 이벤트 직후 즉시 지급(`claimed`). `{ok, code?, quota}`, 코드는 `UNKNOWN_TOKEN`·`TOKEN_EXPIRED`·`REWARD_LIMIT_REACHED`. 다시 불러도 결과가 같다 [R-138] |
| `reserve_pronunciation_assessment(p_user_id, p_request_id, p_content_id, p_duration_ms)` | service_role | 원자적 예약 |
| `record_pronunciation_attempt(p_usage_id, 점수…, p_word_details, p_feedback)` | service_role | 성공 결과 저장과 사용량 `success` 확정을 한 트랜잭션으로 처리 |
| `finalize_pronunciation_usage(p_usage_id, p_status, p_error_code)` | service_role | 실패·무응답 사용량 상태 확정(`no_result`·`failed`·`unknown`) |
| `speech_quota_state(p_user_id)` | service_role | 한도 스냅샷(앱 RPC·예약·함수 응답이 같은 값을 씀) |
| `send_speech_alert(p_alert_key, p_min_interval, …)` | service_role | 운영 알림. `speech_alerts`로 같은 키를 간격 안에 다시 보내지 않음 |
| `credit_ad_reward(p_token, p_transaction_id)` | service_role | 보상 지급(토큰 소유자에게). `claimed` 토큰은 확인만 기록(`claim_confirmed`) [R-138] |
| `claim_content_audio(p_content_id, p_target, p_voice_key)` 외 TTS 함수 | service_role | TTS 선점·완료·실패·백필(7.1절) |

`get_pronunciation_quota()` 반환 필드:

- `daily_limit`
- `used_today`
- `rewarded_today`
- `remaining_today`
- `rewarded_remaining_today`
- `assessment_available`
- `consent_granted`, `consent_version`, `consent_agreed_at`
- `learning_date`, `calls_remaining_today`, `monthly_budget_exhausted`, `reward_available`(광고 버튼 노출 여부) [R-110]

`reserve_pronunciation_assessment` 동작:

- 사용자 단위 advisory lock과 월 예산용 전역 advisory lock을 잡는다.
- 다음 순서로 검사한다.
  1. `request_id` 중복
  2. 진행 중인 요청(사용자당 1건)
  3. 하루 호출 상한
  4. 일일 한도: `daily_limit + rewarded_today - used_today > 0`
  5. 월 예산: 이번 달 `reserved`·`success`·`no_result`·`unknown` 합계 + 요청 길이 ≤ 예산
- 통과하면 `reserved` 행을 넣는다. 실패하면 코드(`DAILY_LIMIT_REACHED`, `MONTHLY_BUDGET_EXHAUSTED` 등)를 반환한다.
- 검사 전에 `stale_reservation_seconds`(기본 120초)보다 오래된 `reserved` 행을 `unknown`으로 바꾼다. 함수가 도중에 끝나도 사용자가 막히지 않는다 [R-101].
- 동시성은 `supabase/tests/concurrency/pronunciation_reserve.sh`로 확인한다(같은 사용자 8건 동시 → 1건 예약, 예산 3건 남음 + 8명 동시 → 3건 예약).

계산 기준:

- 학습일: 기존 `complete_current_content`와 같은 방식이다(`profiles.timezone`, 유효하지 않으면 `Asia/Seoul`). 기존 함수는 수정하지 않고 같은 계산을 새 헬퍼로 구현한다.
- `used_today`: 오늘 학습일의 `assessment` 중 상태가 `reserved` 또는 `success`인 건수
- `daily_limit`: 기본값은 `speech_settings.daily_free_assessments`이며, `speech_quota_overrides`에 등록된 사용자는 그 값을 쓴다.

### 7.7 `speech_consents` (신규)

음성 데이터 처리 동의 기록이다(D-14). 동의·철회 이력을 남기기 위해 행을 덮어쓰지 않고 새로 추가한다 [R-78].

| 컬럼 | 타입 | 키·제약 | 설명 |
|---|---|---|---|
| `id` | uuid, 기본 `gen_random_uuid()` | **PK** | |
| `user_id` | uuid, NOT NULL | **FK** → `profiles(id)` on delete cascade | 동의한 사용자 |
| `consent_version` | integer, NOT NULL | | 동의한 안내 문서 버전 |
| `agreed_at` | timestamptz, NOT NULL | | 동의 시각 |
| `revoked_at` | timestamptz | | 철회 시각(유효하면 NULL) |
| `platform` | text | `ios`, `android` | 동의한 앱 플랫폼 |
| `app_version` | text | | 동의 당시 앱 버전 |

- 유효한 동의: `consent_version = speech_settings.speech_consent_version`이고 `revoked_at IS NULL`인 행
- UNIQUE 부분 인덱스: `(user_id, consent_version) where revoked_at is null`. 같은 버전의 유효한 동의는 하나만 있다.
- RLS: 본인 행 SELECT만 허용한다. INSERT·UPDATE는 `grant_speech_consent`, `revoke_speech_consent` RPC(security definer, `auth.uid()` 사용)로만 할 수 있다. 클라이언트에는 테이블 쓰기 GRANT를 주지 않는다.
- 보관: 회원탈퇴 시 cascade로 삭제된다.

---

## 8. Storage 설계

| 항목 | 값 |
|---|---|
| Bucket | `content-audios` (Public) |
| 경로 | `contents/{content_id}/{target}/{voice_key}/v{audio_version}-{claim_token 앞 8자}.mp3` [R-88] |
| 예시 | `contents/1024/sentence/female/v1.mp3`, `contents/1024/keyword/male/v1.mp3`, `contents/1024/example/female/v2.mp3` |
| 쓰기 | `service_role`만 |
| `cacheControl` | `31536000` |

- Public으로 결정한 근거: 게시된 콘텐츠는 이미 anon에게 공개되어 있고(`Published contents are publicly readable`), 미게시 문장의 음성은 만들지 않는다. 따라서 Signed URL이 필요 없다.
- DB에는 전체 URL이 아닌 경로만 저장한다.
- 사용자 녹음은 Storage에 올리지 않는다.
- 이전 버전, `obsolete` 행, 게시 취소 콘텐츠의 파일은 생성 함수와 백필이 정리한다.

---

## 9. Edge Functions 설계

공통 사항:

- 공용 코드는 `supabase/functions/_shared/`에 둔다: Google 인증, TTS 클라이언트, Azure 클라이언트, WAV 파서, 피드백 규칙, 응답 형식.
- 외부 응답은 내부 표준 형식으로 변환한다.
- `supabase/config.toml`에 함수별 `verify_jwt`를 명시한다.

| 함수 | `verify_jwt` | 인증 방식 |
|---|---|---|
| `generate-content-audio` | false | `x-cron-secret` (전용 시크릿, Vault와 Edge Function Secrets에 등록) |
| `backfill-content-audios` | false | `x-cron-secret` |
| `assess-pronunciation` | true | 사용자 JWT (`delete-account`와 같은 패턴) |
| `admob-reward-callback` | false | AdMob ECDSA 서명 |

### 9.1 `generate-content-audio`

- 요청: `POST { "content_id": 1024, "target": "keyword", "voice_key": "female" }`. `target`과 `voice_key`는 선택이며, 생략하면 그 콘텐츠의 `pending`인 모든 조합을 처리한다.
- 응답:

  ```json
  {
    "success": true,
    "content_id": 1024,
    "results": [
      { "target": "sentence", "voice_key": "female", "audio_status": "ready", "audio_path": "contents/1024/sentence/female/v1.mp3", "audio_version": 1 },
      { "target": "keyword", "voice_key": "female", "audio_status": "ready", "audio_path": "contents/1024/keyword/female/v1.mp3", "audio_version": 1 },
      { "target": "example", "voice_key": "male", "audio_status": "failed", "error": "TTS_UPSTREAM_ERROR" }
    ]
  }
  ```

- `tts_enabled`가 false면 건너뛴다.
- 조합마다 `claim_content_audio`로 선점하고, 실패하면 `already_ready` 또는 `in_progress`로 표시한다.
- 원본 텍스트를 4.7절 규칙으로 정규화해 `tts_text`로 저장한 뒤 합성한다.
- 조합 하나가 실패해도 나머지 조합은 계속 처리한다.
- Google 인증: Cloud Text-to-Speech API로만 제한한 API 키를 `X-Goog-Api-Key` 헤더로 보낸다(D-15). URL 쿼리(`?key=`)는 로그에 남을 수 있어 쓰지 않는다.
- 순서는 업로드 → DB 갱신이다. DB 갱신이 실패하면 업로드한 파일을 삭제한다.
- MP3 길이(`duration_ms`)를 계산해 저장한다.
- TTS 사용량을 `speech_api_usage`에 기록한다.
- 실패 시 `attempts += 1`, `failed`로 바꾸고, 5회 연속 실패하면 Discord로 알린다.

### 9.2 `backfill-content-audios`

- 요청: `POST { "batch_size": 20 }` (최대 50, 단위는 콘텐츠·대상·음성 조합)
- 응답: `{ "processed": 20, "succeeded": 18, "failed": 2, "has_more": true }`
- 대상은 4.6절과 같다.
- Edge Function 실행 시간 제한 안에서 끝나도록 순차 처리하고, 남은 시간이 부족하면 중단한 뒤 `has_more`를 반환한다.
- pg_cron으로 매일 1회 실행한다. 시각은 주간 생성 작업과 겹치지 않게 정한다.
- 남은 작업이 없으면(`has_more: false`) 게시 후 6시간이 지나도 알리지 못한 릴리스를 `⚠️ 콘텐츠 게시 완료 (음성 확인 필요)`로 알린다(9.5절). 응답의 `notified_releases`가 보낸 수다.

### 9.3 `assess-pronunciation`

`POST multipart/form-data`

| 필드 | 타입 | 설명 |
|---|---|---|
| `content_id` | string(bigint) | `contents.id` |
| `request_id` | uuid | 앱이 녹음 1건마다 생성. 재시도할 때 그대로 쓴다 |
| `audio` | file | WAV, 최대 10초 |

성공 응답 예시 (Azure 원본이 아닌 내부 표준 형식):

```json
{
  "success": true,
  "data": {
    "attempt_id": "uuid",
    "content_id": 1024,
    "reference_text": "I think this is a good idea.",
    "recognized_text": "I think this is a good idea.",
    "scores": { "pronunciation": 84, "accuracy": 82, "fluency": 88, "completeness": 100 },
    "words": [
      {
        "word": "think",
        "accuracy": 58,
        "error_type": "Mispronunciation",
        "phonemes": [{ "phoneme": "θ", "accuracy": 35 }]
      }
    ],
    "inserted_words": [],
    "feedback": {
      "summary": "전반적으로 잘 발음했어요. 일부 단어를 다시 확인해 보세요.",
      "focus_words": [
        { "word": "think", "message": "해당 단어의 발음을 다시 연습해 보세요.", "tip": "혀끝을 치아 사이에 가볍게 두고 공기를 내보내세요." }
      ]
    },
    "quota": { "daily_limit": 2, "used_today": 1, "rewarded_today": 0, "remaining_today": 1, "rewarded_remaining_today": 3 }
  }
}
```

오류 응답 형식: `{ "success": false, "error": { "code": "DAILY_LIMIT_REACHED", "message": "...", "quota": { ... } } }`

구현에서 추가한 항목 [R-106, R-110]:

- `data.replayed`: 같은 `request_id`로 저장된 결과를 돌려준 경우 `true`
- `feedback.focus_words[]`에 `index`(기준 문장 단어 위치), `accuracy`, `phoneme`(팁을 붙인 음소, 없으면 `null`)을 넣는다. `tip`이 없으면 `null`
- `feedback.omitted_words`(빠뜨린 단어 목록), `feedback.no_focus_message`(연습 단어가 없고 종합 80점 이상일 때 문구)
- `words[].accuracy`는 `Omission`이면 `null`이다(Azure가 보내는 0은 실제 점수가 아니다) [R-105]
- 오류 코드 `INVALID_REQUEST`(400, `content_id`·`request_id` 형식 오류), `INTERNAL_ERROR`(500). 앱은 `error.unknown` 문구를 쓴다

| code | HTTP | 앱 처리 |
|---|---|---|
| `AUTH_REQUIRED` | 401 | 로그인 안내 |
| `CONSENT_REQUIRED` | 403 | 동의 안내 카드 표시 |
| `FEATURE_DISABLED` | 503 | "잠시 이용할 수 없어요" |
| `INVALID_AUDIO` | 400 | 다시 녹음 |
| `AUDIO_TOO_SHORT`, `AUDIO_TOO_LONG` | 400 | 다시 녹음 |
| `SILENT_AUDIO` | 400 | "목소리가 들리지 않았어요" |
| `CONTENT_NOT_FOUND` | 404 | 오류 화면 |
| `REQUEST_IN_PROGRESS` | 409 | 대기 |
| `DAILY_LIMIT_REACHED` | 429 | 광고 보상 버튼 또는 "내일 다시" |
| `CALL_LIMIT_REACHED` | 429 | "내일 다시" |
| `MONTHLY_BUDGET_EXHAUSTED` | 429 | "이번 달 평가가 마감되었어요" |
| `NO_SPEECH_DETECTED` | 422 | 다시 녹음(횟수 차감 없음 안내) |
| `RATE_LIMITED` | 429 | 잠시 후 재시도 |
| `UPSTREAM_TIMEOUT`, `UPSTREAM_ERROR` | 502·504 | 재시도 안내(같은 `request_id`) |

### 9.4 `admob-reward-callback`

- AdMob SSV GET 콜백을 받는다.
- `signature`, `key_id`로 서명을 검증한다. 공개 키(`https://www.gstatic.com/admob/reward/verifier-keys.json`)는 캐시한다.
- `ad_unit`이 설정된 발음 평가 광고 단위인지 확인한다.
- `credit_ad_reward(custom_data, transaction_id)`를 호출한다. 콜백의 `user_id` 파라미터는 사용하지 않는다(보내지 않음) [R-40].
- 서명 검증에 실패한 요청은 403으로 응답한다. 짧은 시간에 반복되면 Discord로 알린다.
- 이미 처리한 거래에는 200으로 응답한다. AdMob 재전송에도 결과가 같아야 한다.

### 9.5 게시 알림과 TTS [R-99]

- 릴리스를 게시해도 Discord 게시 알림을 바로 보내지 않는다. 그 릴리스 콘텐츠의 음성 행이 모두 `ready`이거나 5회 실패로 재시도를 멈췄을 때 보낸다.
  - 모두 `ready`: `🚀 콘텐츠 게시 완료`, "원어민 음성 N/N개 준비"
  - 일부 최종 실패: `⚠️ 콘텐츠 게시 완료 (음성 확인 필요)`, 준비·실패 개수
  - 게시 후 6시간이 지나도 끝나지 않음: 일일 백필이 같은 경고로 알린다(준비·대기 개수).
  - TTS가 꺼져 있거나 만들 음성이 없으면 게시 즉시 `🚀 콘텐츠 게시 완료`로 알린다.
- 판단은 `complete_content_audio`(성공 시)와 `fail_content_audio`(5회째)가 호출하는 `notify_content_release_published`가 한다. 릴리스 행을 먼저 잠근 뒤 개수를 세므로, 동시에 끝나는 마지막 두 작업 중 하나는 반드시 모든 완료를 본다.
- 보낸 시각은 `content_releases.publish_notified_at`에 남겨 한 번만 보낸다. 이 기능 이전에 게시된 릴리스는 마이그레이션에서 보낸 것으로 표시했다.

---

## 10. UI/UX 요구사항

화면별 레이아웃, 상태 머신, 컴포넌트, 색상 토큰은 [`voice/UI_SPEC.md`](voice/UI_SPEC.md), 문구는 [`voice/COPY.md`](voice/COPY.md)에 있다. 이 장은 요약이다.

### 10.1 기존 화면 변경

| 화면 | 변경 |
|---|---|
| 홈 (`app/(tabs)/home.tsx`) 오늘의 문장 카드 | 문장·핵심 표현·예문 재생 버튼 3개 |
| 홈 지난 문장 카드 | 변경 없음 |
| 표현 상세 (`app/expression/[id].tsx`) | 재생, 속도, "직접 말해보기" 버튼 |
| 설정 (`app/(tabs)/settings.tsx`) | Preferences: "원어민 음성" 여성·남성 선택, 미리 듣기 / 계정: "음성 데이터 처리 동의" 상태와 철회 |
| 저장, 복습, 오답노트, 위젯 | 변경 없음 |

### 10.2 말하기 화면 (`app/speaking/[id].tsx`, 신규)

- 학습 문장과 번역
- 원어민 음성 재생(설정한 음성)과 속도 조절
- 녹음 버튼, 10초 카운트다운, 입력 레벨 표시, 종료·취소
- 내 녹음 다시 듣기
- 평가 요청 버튼
- 남은 횟수 표시 (예: "오늘 1회 남음")
- 남은 횟수가 0일 때: 광고 보상 버튼 또는 마감 안내
- 게스트: 로그인 안내 카드

### 10.3 결과 화면 (말하기 화면 하단 또는 같은 라우트의 결과 상태)

- 종합 점수와 3개 세부 점수
- 단어별 색상 표시와 단어 상세(바텀시트)
- 개선 단어 최대 3개와 음소 가이드
- 다시 말하기, 원어민 음성 다시 듣기 버튼

### 10.4 화면 상태

`guest` · `idle` · `requesting_permission` · `permission_denied` · `recording` · `recorded` · `uploading` · `analyzing` · `completed` · `error` · `limit_reached` · `reward_loading` · `reward_pending`

- `uploading`과 `analyzing` 중에는 평가 버튼을 비활성화한다.
- 네트워크 오류로 재시도할 때는 같은 `request_id`를 사용한다.

---

## 11. 비용 및 사용량 관리

### 11.1 Google Cloud TTS

| 모델 | 월 무료 제공량 참고 | 초과 요금 참고 |
|---|---:|---:|
| WaveNet | 400만 자 | $4 / 100만 자 |
| Neural2 | 100만 자 | $16 / 100만 자 |
| Chirp 3: HD | 100만 자 | $30 / 100만 자 |

- 신규: 월 약 35콘텐츠 × (문장 45자 + 핵심 표현 12자 + 예문 60자) × 2종 ≈ 8,500자
- 초기 백필: 약 5만 자
- 어느 모델이든 무료 범위 안이다.

### 11.2 Azure Pronunciation Assessment

- 초기 요금제는 F0(Korea Central)이며, 표준 음성 분석 무료 제공량은 월 5시간(18,000초)으로 참고한다.
- 내부 월 예산은 4.5시간(16,200초)이다.
- 녹음이 최대 10초이고 평균 5초로 가정하면 월 약 3,200회를 평가할 수 있다. 사용자 1명의 하루 최대 사용량은 5회 × 10초 = 50초이다.
- F0는 동시 요청과 분당 요청 한도가 낮다. Phase 0에서 실제 수치를 확인하고, 429 응답을 `RATE_LIMITED`로 처리한다.
- **S0 전환 기준**: 월 예산 소진이 2개월 연속 발생하면 S0 요금과 보상형 광고 수익을 비교해 결정한다.

### 11.3 사용량 제한 정책

| 항목 | 설정 |
|---|---|
| 일일 기본 평가 | 2회 |
| 광고 보상 | 1회당 +1, 하루 최대 +3 |
| 사용자당 하루 Azure 호출 상한 | 10회 |
| 동시 진행 | 사용자당 1건 |
| 1회 최대 녹음 | 10초 / 400KB |
| 월 예산 | 4.5시간 |
| 일일 초기화 | 사용자 학습일 기준 |
| 월 초기화 | UTC 기준 매월 1일 |

- 모든 값은 `speech_settings`로 관리하며 코드에 하드코딩하지 않는다.
- 예약은 DB 함수에서 advisory lock으로 원자적으로 처리한다.
- 결과가 불확실한 호출(`unknown`)도 월 예산에서 차감한다.

### 11.4 모니터링·알림 (SYS-04)

기존 `enqueue_discord_content_notification()`을 재사용한다.

| 이벤트 | 알림 |
|---|---|
| 월 예산 80% 도달 | 1회 |
| 월 예산 100% 도달 | 1회 |
| Azure 401·403 | 1시간에 1회까지 |
| TTS 5회 연속 실패 | 콘텐츠·대상·음성별 1회 |
| SSV 서명 검증 실패가 반복됨 | 1시간에 1회까지 |

운영 조회용 SQL(월별 사용량, 실패율, 상위 사용자, 음성 준비 현황)은 `docs/VOICE_OPERATIONS.md`에 정리한다.

---

## 12. 보안 및 개인정보 보호

### 12.1 비밀 정보

| 이름 | 저장소 |
|---|---|
| `TTS_GENERATOR_API_KEY` | Edge Function Secrets (Google TTS API 키) |
| `AZURE_SPEECH_API_KEY` | Edge Function Secrets |
| `AZURE_SPEECH_REGION` (`koreacentral`) | Edge Function Secrets |
| `ADMOB_ASSESSMENT_REWARDED_AD_UNIT_IDS` | Edge Function Secrets (SSV 검증용, iOS·Android 쉼표로 구분) |
| `CONTENT_AUDIO_CRON_SECRET` | Edge Function Secrets + Database Vault `daily_english_content_audio_cron_secret` (트리거·크론 호출용, 같은 값) |

- 앱 빌드에는 외부 API 키를 넣지 않는다. 광고 단위 ID는 기존처럼 앱에 포함된다.
- Google TTS는 API 키를 쓴다(D-15). 키 설정:
  - API 제한: Cloud Text-to-Speech API 하나만 허용한다.
  - 애플리케이션 제한: 없음. Edge Function의 송신 IP가 고정되어 있지 않아 IP 제한을 걸 수 없다.
  - 키가 유출돼도 피해가 TTS 요금으로 한정되도록, Cloud TTS API 할당량(분당 요청 수 등)을 실제 사용량보다 조금 높게 낮춰 둔다 [R-84].
  - 예산 알림을 설정한다. 예산 알림은 비용을 막지 않으므로 할당량 제한과 함께 쓴다.

### 12.2 API 보안

- 사용자 ID는 검증된 JWT에서만 추출한다.
- 기준 문장은 서버에서 조회한다.
- 파일 크기, 형식, 길이를 서버에서 검증한다.
- 관리용 함수는 시크릿 헤더 없이 호출할 수 없다.
- 녹음, 인증 정보, API 키를 로그에 남기지 않는다.
- 클라이언트의 `isAdminMode`, `isPremium`은 한도 판단에 사용하지 않는다.

### 12.3 개인정보 보호

**앱 내 개인정보처리방침 (`src/legal/documents.ts`) 개정**

조항별 개정 문안과 스토어 신고 답변은 [`voice/PRIVACY_AMENDMENT.md`](voice/PRIVACY_AMENDMENT.md)에 있다.

- 수집 항목에 다음을 추가한다.
  - "발음 평가 시 녹음한 음성(평가 즉시 처리, 저장하지 않음)"
  - "발음 평가 결과(점수, 인식된 문장, 단어·음소별 평가)"
- 보유 기간: 평가 결과는 회원탈퇴 시까지 보관하고, 녹음은 저장하지 않는다.
- 외부 서비스·처리위탁
  - Microsoft Corporation(Azure AI Speech, 발음 평가)을 추가한다. 처리 지역은 대한민국(Korea Central 리전)이다.
  - Google Cloud TTS는 학습 문장만 처리하므로 위탁 목록에 추가하지 않는다 [R-41].
  - Google LLC 항목에 "보상형 광고 보상 지급 확인"을 추가한다.
- 회원탈퇴 문구: "발음 평가 기록"을 삭제 대상에 추가한다.
- 이용약관 버전과 시행일을 갱신한다.

**스토어**

- **App Store 개인정보 라벨**
  - 오디오 데이터는 "수집"으로 신고하지 않는다(D-13). Apple App Privacy Details 문서의 수집 정의와 예시가 근거다: "if data is sent to your servers then immediately discarded after servicing the request, you do not need to disclose this".
  - 이 예외는 운영자와 제3자 파트너(Azure) 모두 보관하지 않아야 성립한다. 5.6절의 폐기 규칙과 Azure 데이터 로깅 off를 출시 조건으로 둔다.
  - 저장되는 평가 결과(점수, 인식된 문장, 단어·음소 결과)는 "기타 사용자 콘텐츠"로 신고한다(사용자와 연결, 앱 기능).
- **Google Play 데이터 보안**
  - Play는 일시 처리 데이터도 양식에 포함하도록 요구한다. "음성 또는 녹음 파일"을 수집으로 입력하고 "일시적으로 처리" 질문에 "예"로 답한다. 기준을 충족하면 스토어 페이지에는 공개 표시되지 않는다.
  - 평가 결과는 "기타 사용자 생성 콘텐츠"로 신고한다. Microsoft는 운영자를 대신해 처리하는 서비스 제공업체이므로 "공유"가 아니다.
- **동의**: 개인정보처리방침 고지와 별개로, 최초 이용 시 동의를 받는다(5.11절).

---

## 13. 예외 처리

| 상황 | 처리 |
|---|---|
| TTS 생성 실패 | 문장 학습 영향 없음. `failed` 기록, 백필이 재시도 |
| 선택한 음성만 미준비 | 다른 음성으로 재생 |
| 두 음성 모두 미준비 | 재생 버튼 비활성, "음성 준비 중" |
| 문장 수정 후 재생성 중 | 재생 버튼 비활성(이전 음성 재생 금지) |
| 음성 다운로드 실패 | 재시도 버튼 |
| 게스트가 평가에 진입 | 로그인 안내 |
| 음성 데이터 처리 미동의·거부 | 동의 안내 카드. 평가만 불가, 듣기는 가능 |
| 동의 철회 후 평가 요청 | `CONSENT_REQUIRED`, 동의 안내 카드 |
| 동의 버전 변경 | 다음 진입 시 새 안내로 다시 동의 |
| 마이크 권한 거부 | 설정 이동 안내 |
| 다른 앱이 마이크 사용 중 | 안내 후 재시도 |
| 녹음 중 백그라운드 전환·화면 이탈 | 녹음 중단, 버퍼·임시 파일 삭제 |
| 1초 미만 또는 무음 | 다시 녹음 안내(서버 미호출) |
| 10초 도달 | 자동 종료 |
| 기기 샘플레이트가 16kHz가 아님 | 앱에서 다운샘플링 |
| 형식 오류 | `INVALID_AUDIO` |
| 녹음 후 재생 시 소리가 나지 않음(iOS) | 재생 전에 오디오 모드를 다시 설정(5.5절) |
| 일일 한도 초과 | 광고 보상 버튼 또는 내일 안내 |
| 광고 로드 실패·미노출 | 보상 없음 안내 |
| 광고 보상 지급 지연 | "잠시 후 반영돼요", 남은 횟수 다시 조회 |
| 월 예산 소진 | 평가와 광고 보상 버튼 모두 숨김, 마감 안내 |
| Azure 인증 실패 | `UPSTREAM_ERROR`, Discord 알림 |
| Azure 응답 지연(20초) | `UPSTREAM_TIMEOUT`, 같은 `request_id`로 재시도 |
| 음성 미인식 | `NO_SPEECH_DETECTED`, 횟수 차감 없음 |
| 중복 요청 | 저장된 결과 반환 또는 `REQUEST_IN_PROGRESS` |
| 긴급 차단 | `tts_enabled` 또는 `assessment_enabled`를 false로 |
| 오프라인 | 기존 `ConnectivityGate`가 처리 |

외부 API는 Edge Function 안에서 자동으로 재시도하지 않는다. 앱의 재시도는 같은 `request_id`로만 한다.

---

## 14. 비기능 요구사항

### 14.1 성능 (목표값, 실측으로 검증)

- 캐시된 음성 재생 시작: 0.5초 이내
- 네트워크 음성 재생 시작: 2초 이내
- 10초 녹음 평가: 5초 이내 목표, 최대 대기 30초(앱 타임아웃)

### 14.2 안정성

- 음성 기능 장애가 게시, 학습 완료, 복습, 위젯에 영향을 주지 않는다.
- 외부 API가 실패해도 앱이 종료되지 않는다.
- DB와 Storage가 어긋나면 백필이 복구한다.
- 중복 요청으로 중복 과금되지 않는다.

### 14.3 유지보수성

- TTS, 평가, 광고 보상 모듈을 분리한다.
- 피드백 규칙과 음소 가이드를 데이터 모듈로 분리한다.
- 모델, 음성, 한도는 설정으로 관리한다.
- WAV 인코딩·다운샘플링은 순수 함수로 분리해 단위 테스트한다.

### 14.4 테스트

기존 테스트 체계를 따른다.

| 종류 | 대상 |
|---|---|
| pgTAP (`supabase/tests/database`) | 트리거(게시·문장 수정), 선점 함수, 예약·확정 함수(한도·예산·동시성·멱등성), 보상 지급, RLS, 평가 결과 귀속(타인 조회 불가, 변경 불가 트리거, 탈퇴 시 cascade 삭제) |
| Jest unit (`tests/unit`) | 피드백 규칙, WAV 헤더 작성·검증, 다운샘플링, 캐시 키·LRU, 음성 선택·대체 규칙, 상태 머신 |
| Jest integration (`tests/integration`) | 앱 ↔ Edge Function·RPC 호출 계약 |

기존 테스트(`npm run test:db`)가 모두 통과해야 한다. 특히 `publish_content_release` 관련 테스트가 깨지지 않아야 한다.

---

## 15. 개발 단계

### 출시 전략

단일 릴리스(앱 2.0.0)로 TTS와 발음 평가를 함께 출시한다.

- 서버 변경은 기존 앱과 호환되므로 먼저 배포하고, TTS 백필을 끝낸 뒤 앱을 제출한다.
- 마이크 권한, 개인정보처리방침 개정, 스토어 라벨, AdMob SSV 설정이 모두 출시 전에 준비되어야 한다.
- 네이티브 모듈(`expo-audio`, `expo-file-system`)이 추가되므로 새 네이티브 빌드로 배포한다.

### Phase 0. PoC

- [ ] `expo-audio` `useAudioStream`: iOS·Android 실기기에서 16kHz mono int16 수신, 실제 `sampleRate`, 10초 녹음 → WAV → Azure 평가 성공까지 확인. 릴리스 빌드에서도 확인한다.
- [ ] iOS: 녹음 후 `setAudioModeAsync`로 재생 모드 복귀, 무음 모드 재생 확인
- [ ] `expo-audio` 재생 속도·피치 보정 확인
- [x] Google TTS: API 키로 MP3 생성(`scripts/voice-poc/tts-samples.mjs`). 출력은 24kHz mono MP3, 비트레이트는 음성마다 다름(Chirp 3: HD 32kbps, Neural2 64kbps) → `duration_ms`는 MP3 프레임 수로 계산
- [x] 여성·남성 음성 후보 청취 비교 (Q-01: Aoede / Neural2-D)
- [ ] 게시 문장의 TTS 1.0x 길이 분포 확인 (Q-10)
- [x] Azure Korea Central: `PhonemeAlphabet: IPA` 응답 확인(`scripts/voice-poc/azure-assess.mjs`, 5.7절 결과)
- [ ] Azure F0 동시·분당 한도 확인
- [x] Azure 응답의 IPA 기호 목록 수집(46개, `voice/PHONEME_GUIDE.md` 반영)
- [ ] AdMob 테스트 광고에서 SSV 콜백 수신과 서명 검증 확인
- [ ] pg_net 트리거가 게시 트랜잭션 커밋 후에만 호출되는지 확인

**완료 조건**: 두 외부 API를 Supabase 환경에서 호출할 수 있고, iOS·Android 실기기에서 `useAudioStream`으로 만든 WAV를 Azure가 평가하며, SSV 콜백을 검증할 수 있다.

### Phase 1. TTS 백엔드

- [x] 마이그레이션: `content_audios`, `contents` 트리거, `claim_content_audio`, `speech_settings`, `speech_api_usage`
- [x] Storage bucket `content-audios`
- [x] `_shared/tts`, `_shared/audio`, `generate-content-audio`, `backfill-content-audios` (로컬 E2E: 게시 → 4초 내 6개 생성, 수정 → 해당 대상만 재생성, 게시 취소 → 정리)
- [x] pg_cron 일일 백필(04:30 KST) [R-92]
- [ ] 운영 Vault 시크릿·Edge Function Secrets 등록(사용자)
- [x] Discord 알림 연동
- [x] pgTAP 테스트(`supabase/tests/database/content_audio_test.sql`, 34개), 단위 테스트(`tests/unit/contentAudioTts.test.ts`)
- [ ] 운영 백필 실행 및 결과 검증(모든 게시 콘텐츠 × 3대상 × 2종). Q-01 음성 확정 후
- [ ] `tts_text` 정규화 결과 검수(특히 `keyword`)

### Phase 2. TTS 프론트엔드

- [x] `expo-audio`, `expo-file-system` 설치, `app.config.js` 플러그인 설정(백그라운드 비활성)
- [x] `ContentProvider`와 타입 확장
- [x] 전역 오디오 플레이어(단일 재생, 화면 이탈·백그라운드 정지)
- [x] `ExpressionCard`의 문장·핵심 표현·예문 재생 버튼, 상세 "Listen & Speak" 카드, 속도 조절
- [x] 설정 화면 음성 선택과 미리 듣기
- [x] 음성 캐시(LRU)
- [x] README 캐시 정책 예외 문구 반영
- [x] Firebase 이벤트
- [ ] 개발 빌드로 실기기 확인(무음 모드 재생, 배속, 화면 이탈·백그라운드 정지, 캐시 재사용). 네이티브 모듈이 추가되어 개발 빌드를 새로 만들어야 한다
- [x] 운영 백필 완료: 게시 콘텐츠 116개 × 6 = 696개 `ready`, 길이 0.6~4.7초. 현재 `keyword`에는 정규화 대상 패턴이 없어 `tts_text`가 원문과 같다

### Phase 3. 발음 평가 백엔드

- [x] 마이그레이션(`20261211000300_add_pronunciation_assessment.sql`): `pronunciation_attempts`, `ad_reward_grants`, `speech_quota_overrides`, `speech_consents`, `speech_alerts`, 한도·보상·동의 함수
- [x] `_shared/azure`(호출·정규화), `_shared/audio/wav.ts`, `_shared/pronunciation`(피드백, 음소 가이드), `_shared/admob/ssv.ts`
- [x] `assess-pronunciation`
- [x] `admob-reward-callback`
- [ ] AdMob 콘솔: 발음 평가 보상형 광고 단위(iOS·Android)의 SSV URL에 `https://<project>.supabase.co/functions/v1/admob-reward-callback` 설정, 보상 항목 `평가`·`1`
- [x] 데모 계정을 `speech_quota_overrides`에 등록(마이그레이션이 `app-review@dailyenglish.app` 계정이 있으면 20회로 등록. 운영 적용 후 확인)
- [x] pgTAP 테스트 45건, 동시성 확인 스크립트, Jest 단위 테스트(WAV·Azure 정규화·피드백·음소·SSV)
- [x] 로컬 E2E(실제 Azure): 정확히 읽기 97점(0.47초), 재요청 시 저장 결과 반환, Omission 표시, 일일 한도 429, 보상 지급 후 1회 추가, 다른 문장 읽기 안내, 무음·동의 없음·비로그인 거부, 위조 SSV 403
- [ ] 운영 적용: 마이그레이션, 함수 2종 배포, 시크릿(`AZURE_SPEECH_API_KEY`, `AZURE_SPEECH_REGION`, `ADMOB_ASSESSMENT_REWARDED_AD_UNIT_IDS`)

### Phase 4. 발음 평가 프론트엔드

- [x] 음성 데이터 처리 동의 카드·시트, 설정의 동의 상태·철회 (`ConsentSheet`, 설정 Account 행)
- [x] 녹음 모듈(버퍼 누적, 10초 종료, 다운샘플링, WAV 작성, 레벨·무음 판정, 결과 수신 시 즉시 삭제) — `src/speech/recorder.ts`, `src/speech/pcm.ts`. `useAudioStream` 훅 대신 같은 네이티브 객체(`AudioModule.AudioStream`)를 직접 쓴다. 무음 판정은 서버(R-102)와 같은 규칙이며 테스트로 일치를 확인한다
- [x] 마이크 권한 흐름, 내 녹음 재생 (`playLocalAudio`)
- [x] 말하기 화면과 상태 머신 (`app/speaking/[id].tsx`)
- [x] 결과 UI(점수, 단어 색상, 단어 상세, 음소 가이드) — 음소 가이드는 서버 모듈을 그대로 가져온다(R-115)
- [x] 남은 횟수 표시와 광고 보상 흐름 (`useSpeechRewardAd`, 표현 상세 보조 문구, 할당량 칩 → R-137에서 무료 평가 소진 안내 문구로 교체)
- [x] 게스트 로그인 안내
- [x] Firebase 이벤트 (17장 9종)
- [x] 표현 상세 "직접 말해보기", 회원탈퇴 문구, 점수 색상 토큰, 발음 평가 전용 보상형 광고 단위
- [x] 검증: 단위 테스트(PCM·서버 무음 판정 일치, 응답 파싱, 한도·점수 규칙), 로컬 서버에 앱 PCM 경로로 만든 WAV 평가(48kHz 스테레오 → 16kHz), iOS 시뮬레이터 화면 확인(게스트·상세·결과·단어 상세·동의 시트)
- [ ] 실기기 녹음 확인(샘플레이트, 무음, 블루투스, 전화 수신, 마이크 점유)과 운영 광고 단위의 보상 지급 확인 — Phase 5

### Phase 5. 통합 테스트 및 배포

- [ ] iOS·Android 실기기 테스트(무음 모드, 블루투스 이어폰, 전화 수신 중단, 다른 앱 마이크 점유)
- [ ] 기존 학습·복습·위젯·게스트 동기화 회귀 테스트
- [ ] 한도, 동시 요청, 중복 요청, 보상 중복 지급 테스트
- [ ] RLS와 관리용 함수 접근 차단 검증
- [ ] 개인정보처리방침·약관 개정, App Store 라벨·Google Play 데이터 보안 갱신
- [ ] `docs/VOICE_OPERATIONS.md`, README 갱신
- [ ] App Store 심사 메모에 데모 계정의 발음 평가 사용 방법 기재
- [ ] 서버 배포 → 백필 완료 확인 → 앱 2.0.0 제출

---

## 16. 인수 테스트 및 완료 기준

| ID | 테스트 | 완료 조건 |
|---|---|---|
| AC-01 | 게시 시 음성 생성 | `publish_content_release` 실행 후 8개 콘텐츠 × 3대상 × 2종(텍스트가 있는 대상만)이 모두 `ready`가 되고 파일이 존재한다 |
| AC-02 | 게시 트랜잭션 격리 | Vault 미설정·TTS 장애 상황에서도 게시가 성공한다 |
| AC-03 | 텍스트 수정 재생성 | 게시된 `keyword`만 수정하면 `keyword`의 두 음성만 버전이 올라가고, 새 파일이 생기고, 이전 파일이 삭제된다. `sentence`·`example` 음성과 다른 컬럼 수정은 영향이 없다 |
| AC-04 | 기존 문장 백필 | 음성이 없는 게시 문장을 배치로 처리하고, 다시 실행하면 성공한 조합을 건너뛴다 |
| AC-05 | 중복 생성 방지 | 같은 콘텐츠·대상·음성에 동시 요청 시 TTS 호출이 1회만 일어난다 |
| AC-06 | 재생 | 게스트·로그인 사용자 모두 문장·핵심 표현·예문을 각각 재생·정지·속도 조절할 수 있고, 다른 대상을 재생하면 기존 재생이 멈춘다 |
| AC-07 | 음성 선택 | 설정에서 여성·남성을 바꾸면 이후 재생에 반영되고, 앱을 다시 실행해도 유지된다 |
| AC-08 | 음성 대체 | 선택한 음성만 준비되지 않았을 때 다른 음성으로 재생된다 |
| AC-09 | 캐시 | 두 번째 재생부터 다운로드가 일어나지 않는다. 버전이 바뀌면 새로 받는다 |
| AC-10 | 녹음 | iOS·Android에서 16kHz mono 16bit PCM WAV가 만들어지고, 10초에 자동 종료된다 |
| AC-11 | 녹음 후 재생 | iOS에서 녹음 직후 원어민 음성과 내 녹음이 스피커로 정상 재생된다 |
| AC-12 | 발음 평가 | 서버가 조회한 기준 문장으로 점수, 단어, 음소(IPA) 결과를 반환한다 |
| AC-13 | 피드백 | 점수와 오류 유형에 맞는 한국어 피드백을 보여주고, 데이터가 없으면 만들지 않는다 |
| AC-14 | 게스트 차단 | 게스트는 평가 API를 호출할 수 없고 로그인 안내를 본다 |
| AC-15 | 일일 한도 | 3번째 요청이 `DAILY_LIMIT_REACHED`로 거부된다(동시 요청 포함) |
| AC-16 | 광고 보상 | SSV 검증을 통과한 광고 1회당 정확히 1회가 추가되고, 하루 3회를 넘지 않는다 |
| AC-17 | 멱등성 | 같은 `request_id`로 Azure가 두 번 호출되지 않고, 두 번째 요청은 저장된 결과를 받는다 |
| AC-18 | 보상 위조 방지 | 서명이 틀리거나, `transaction_id`가 재사용되거나, 다른 사용자의 토큰이면 지급되지 않는다 |
| AC-19 | 월 예산 | 동시 요청을 포함해 예산을 넘는 예약이 생기지 않고, 소진되면 광고 버튼이 숨겨진다 |
| AC-20 | 녹음 즉시 폐기 | 평가가 끝나면 서버 Storage·DB·로그·Azure 어디에도 녹음이 남지 않고, 기기의 임시 파일도 결과 수신 시점에 삭제되어 있다 |
| AC-21 | RLS | 다른 사용자의 평가 기록, 사용량, 보상 데이터에 접근할 수 없다 |
| AC-22 | 장애 격리 | Azure·Google 장애 중에도 학습 완료, 복습, 위젯이 정상 동작한다 |
| AC-23 | 키 보호 | 앱 번들에 Google·Azure 인증 정보가 없다 |
| AC-24 | 회원탈퇴 | 탈퇴하면 평가 기록과 보상 기록이 삭제되고, 사용량 기록의 `user_id`는 NULL이 된다 |
| AC-25 | 긴급 차단 | 설정값만으로 TTS와 평가를 각각 끌 수 있다 |
| AC-26 | 데모 계정 | 광고 없이 일일 한도(override)까지 평가할 수 있다 |
| AC-27 | 하위 호환 | 서버 배포 후에도 기존 앱 1.0.5가 정상 동작한다 |
| AC-28 | 결과 귀속 | 사용자 A는 B의 `attempt_id`나 `request_id`를 알아도 B의 결과를 조회·수정·삭제할 수 없다. 저장된 결과의 `user_id`는 `service_role`로도 바꿀 수 없다 |
| AC-29 | 결과 보관 | 평가 결과는 시간이 지나도 삭제되지 않고, 회원탈퇴 시에만 삭제된다 |
| AC-30 | 텍스트 없는 대상 | `keyword`나 `example`이 비어 있는 콘텐츠는 해당 음성을 만들지 않고, 앱에서 해당 재생 버튼이 보이지 않는다 |
| AC-31 | 입력 정규화 | `give (someone) a hand ~` 같은 핵심 표현이 `give someone a hand`로 합성되고 `tts_text`에 기록된다 |
| AC-32 | 동의 필수 | 동의하지 않은 사용자의 평가 요청은 서버가 오디오를 읽지 않고 `CONSENT_REQUIRED`로 거부한다 |
| AC-33 | 동의 철회 | 설정에서 철회하면 이후 평가가 거부되고, 다시 동의하면 이용할 수 있다. 기존 평가 결과는 유지된다 |
| AC-34 | 동의 버전 | `speech_consent_version`을 올리면 기존 동의자도 다시 동의해야 평가할 수 있다 |

---

## 17. 성공 지표

Firebase Analytics 이벤트로 수집한다. 기존 개인정보처리방침에 따라 계정 ID, 문장 원문, 녹음 관련 원시 데이터는 넣지 않고 구간값만 보낸다.

| 이벤트 | 파라미터 |
|---|---|
| `tts_play` | `content_index`, `target`, `voice`, `cached`, `rate` |
| `tts_play_error` | `reason` |
| `tts_voice_change` | `voice` |
| `speaking_open` | `is_guest` |
| `speech_consent_result` | `agreed` (동의 시트에서 고른 결과) |
| `speech_consent_revoke` | — |
| `recording_complete` | `duration_bucket`, `auto_stopped` |
| `assessment_result` | `score_bucket`, `latency_bucket` |
| `assessment_error` | `code` |
| `assessment_limit_reached` | `rewarded_remaining` |
| `assessment_reward_offer` | `shown`, `filled`, `fail_reason`(광고가 실패했을 때만, R-135) |
| `assessment_reward_credited` | `latency_bucket`, `via`(`claim` 즉시 지급 / `ssv` AdMob 확인으로 지급, R-138) |

| 지표 | 정의 |
|---|---|
| TTS 이용률 | 문장 학습 사용자 중 `tts_play` 사용자 비율, 대상별(문장·핵심 표현·예문) 재생 비율 |
| 음성 선호 | `tts_play`의 `voice` 비율 |
| 발음 연습 참여율 | 로그인 학습 사용자 중 `assessment_result` 사용자 비율 |
| 게스트 → 로그인 전환 | `speaking_open(is_guest)` 이후 로그인 비율 |
| 평가 성공률 | 평가 요청 중 결과 반환 비율 |
| 10초 자동 종료 비율 | `recording_complete` 중 `auto_stopped` 비율 (한도 적정성 판단) |
| 반복 연습률 | 같은 문장을 두 번 이상 평가한 사용자 비율 (DB 기준) |
| 광고 보상 이용률 | 한도 도달 사용자 중 광고를 시청한 비율 |
| 사용자당 평균 분석 시간 | `speech_api_usage` 기준 |
| TTS 재사용률 | 재생 중 캐시 적중 비율 |

목표 수치는 출시 4주 후에 설정한다.

---

## 18. 향후 확장

- v1.2: 평가 기록 조회, 취약 단어 복습(기존 오답노트와 연계 검토), 추가 예문(`extra_examples`) 음성, 예문 발음 평가, 음성 선택의 계정 동기화
- v1.3: 프리미엄 연동(광고 없이 추가 횟수), 취약 음소 분석, 발음 성장 리포트, 영국식 음성
- v2.0: 운율 평가, 자유 발화 평가, LLM 코칭, 실시간 회화

---

## 19. 개발 에이전트 구현 지침

1. 구현 전에 부속 문서(`docs/voice/*`)와 관련 코드를 확인한다: `src/content/ContentProvider.tsx`, `app/expression/[id].tsx`, `app/(tabs)/settings.tsx`, `supabase/migrations/`, `supabase/functions/`, `docs/CONTENT_REVIEW_AND_PUBLISH.md`
2. 기존 패턴을 따른다.
   - 관리용 함수는 Vault와 `x-cron-secret`
   - 사용자 함수는 `verify_jwt`
   - 비동기 호출은 pg_net
   - 알림은 `enqueue_discord_content_notification`
   - 테스트는 pgTAP과 Jest
3. `publish_content_release`, `complete_current_content`, 복습 함수, 인증·게스트 동기화 로직의 본문을 수정하지 않는다. `contents`에는 컬럼을 추가하지 않고 트리거만 추가한다.
4. `EnglishExpression.id`(= `content_index`)의 의미를 바꾸지 않는다.
5. 네이티브 설정은 `app.config.js`와 config plugin으로만 변경한다. `expo-audio` 플러그인의 백그라운드 옵션은 끈다.
6. 녹음은 `expo-audio`의 `useAudioStream`을 사용한다. 별도 녹음 라이브러리를 추가하지 않는다. Phase 0에서 불가능하다고 판명되면 이 문서를 먼저 개정한다.
7. DB 변경은 마이그레이션으로 관리하고, 새 테이블에는 RLS 정책과 GRANT를 명시한다.
8. 한도, 음성, 모델 값은 `speech_settings`로 관리하고 하드코딩하지 않는다.
9. MVP 범위 밖 기능은 구현하지 않는다.
10. 구현 중 발견한 제약과 PRD 변경 사항은 이 문서의 변경 이력에 기록한다.
11. 완료 시 README와 `docs/VOICE_OPERATIONS.md`에 다음을 정리한다: 환경 변수, Vault 시크릿, 마이그레이션, 함수 배포, AdMob SSV 설정, 운영 SQL

---

## 20. 미결 사항

| ID | 항목 | 상태 | 결정 시점 | 기본안 |
|---|---|---|---|---|
| Q-01 | TTS 모델과 여성·남성 음성 각 1종 선택 | **결정(2026-12-11)**: 여성 `en-US-Chirp3-HD-Aoede`, 남성 `en-US-Neural2-D` | Phase 0 청취 테스트 | 두 음성의 계열이 달라 비트레이트(32/64kbps)와 음색 차이가 있다. 사용자 선택 |
| Q-02 | 녹음 라이브러리 | 해결 | — | `expo-audio` `useAudioStream` (D-09) |
| Q-03 | Azure 리전 | 해결 | — | Korea Central (D-08). F0 한도 수치만 Phase 0에서 확인 |
| Q-04 | 광고 보상 수치 | 해결 | — | 기본 2회 + 광고 최대 3회 = 하루 5회 (D-11) |
| Q-05 | iOS 무음 모드에서 TTS 재생 여부 | 기본안 진행 | Phase 2 | 재생 (R-17) |
| Q-06 | 홈 카드에 "말하기" 진입점 추가 여부 | 기본안 진행 | Phase 4 | 상세 화면에만 (R-18) |
| Q-07 | 개인정보처리방침·동의 문안 법률 검토. 특히 동의 철회 시 기존 평가 결과를 계속 보관해도 되는지(R-81) | 미결 | 출시 전 | — |
| Q-08 | S0 전환 | 미결 | 운영 2개월 후 | 11.2절 기준 |
| Q-09 | 기본 음성 | 기본안 진행 | Phase 2 | 여성 (R-19) |
| Q-10 | 긴 문장(최대 120자)과 10초 한도 | 미결 | Phase 0 | TTS 1.0x 길이가 7초를 넘는 문장이 많으면 한도 또는 생성 문장 길이 조정 검토 |
| Q-11 | 평가 결과 보관 기간 | 해결 | — | 회원탈퇴 시까지, 본인에게만 귀속 (D-10) |

---

## 21. 공식 기술 문서

- Google Cloud TTS 가격: https://cloud.google.com/text-to-speech/pricing
- Google Cloud TTS REST: https://cloud.google.com/text-to-speech/docs/reference/rest/v1/text/synthesize
- Google Cloud TTS 인증: https://cloud.google.com/text-to-speech/docs/authentication
- Azure Pronunciation Assessment: https://learn.microsoft.com/azure/ai-services/speech-service/how-to-pronunciation-assessment
- Azure Short Audio REST: https://learn.microsoft.com/azure/ai-services/speech-service/rest-speech-to-text-short
- Azure Speech 가격: https://azure.microsoft.com/pricing/details/speech/
- AdMob 보상형 광고 SSV: https://developers.google.com/admob/android/ssv
- react-native-google-mobile-ads 보상형 광고: https://docs.page/invertase/react-native-google-mobile-ads/displaying-ads#rewarded-ads
- Expo Audio (`useAudioStream`, `useAudioPlayer`, config plugin): https://docs.expo.dev/versions/latest/sdk/audio/
- Expo FileSystem: https://docs.expo.dev/versions/latest/sdk/filesystem/
- Supabase Edge Functions: https://supabase.com/docs/guides/functions
- Supabase Storage: https://supabase.com/docs/guides/storage
- Supabase pg_net: https://supabase.com/docs/guides/database/extensions/pg_net

요금, 무료 제공량, 리전 지원 범위는 바뀔 수 있으므로 리소스를 만들고 배포하기 전에 공식 문서에서 다시 확인한다.

---

## 22. 권장 고려 사항 (임의로 정한 항목)

확정된 결정(D-01~D-11)이 아니라 작성자가 임의로 정한 항목이다. 검토 후 바꿀 수 있다. 바꾸면 해당 문서와 이 표를 함께 고친다.

### 22.1 화면 (`voice/UI_SPEC.md`)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-01 | 홈에서는 오늘의 문장 카드에만 재생 버튼 3개(문장은 헤더 북마크 왼쪽, 핵심 표현·예문은 각 박스)를 두고, 지난 문장 카드에는 두지 않는다 | 홈은 가볍게 유지하고, 오늘의 문장에 집중시킨다 | 지난 문장 카드에도 재생 버튼 추가 |
| R-02 | 상세 화면의 `ExpressionCard` 바로 아래, Usage 위에 "Listen & Speak" 카드를 둔다 | 문장을 본 직후 듣기·말하기로 이어지게 한다 | 화면 하단 고정 버튼 |
| R-03 | 말하기는 별도 라우트(`app/speaking/[id].tsx`, card)로 두고, 결과는 같은 화면 하단에 표시한다 | 다시 말하기와 결과 비교를 한 화면에서 반복할 수 있다 | 결과 전용 라우트나 모달 |
| R-04 | 카운트다운 없이 탭하면 바로 녹음하고, 시작 후 1초 동안은 정지 버튼을 비활성화한다 | 10초 한도에서 대기 시간을 줄이고, 1초 미만 녹음을 줄인다 | 3-2-1 카운트다운 |
| R-05 | 업로드와 분석을 하나의 "분석 중" 상태로 보여준다 | 10초 녹음(약 320KB)은 업로드가 짧아 구분할 의미가 적다 | 단계별 진행 표시 |
| R-06 | 분석 중 이탈 시 확인 창을 띄운다 | 횟수가 차감되는데 결과를 못 보는 상황을 알린다 | 확인 없이 이탈 허용 |
| R-07 | 같은 화면에서 직전 시도 점수와 비교해 보여준다(메모리만, 서버 조회 없음) | 반복 연습 동기를 준다. 기록 화면은 범위 밖이다 | 비교 표시 없음 |
| R-08 | 단어 상세는 `Modal` 바텀시트로 띄운다 | 기존 `SaveToCategoryModal` 패턴과 같다 | 인라인 펼침 |
| R-09 | 점수 색상 토큰 5종과 light/dark hex 값 | 기존 `success`·`danger` 톤과 어울리고 다크 모드에서도 대비가 충분하다 | 디자이너 검토 |
| R-10 | 색상 외에 밑줄(60점 미만)·취소선(빠뜨림)·글자 라벨로도 구분한다 | 색각 이상 사용자를 고려한다 | 아이콘 배지 |
| R-11 | 설정 Preferences에 여성·남성 세그먼트와 "미리 듣기" 버튼 1개(선택한 음성, 오늘의 문장)를 둔다 | 기존 설정 행 패턴에 맞는 가장 단순한 형태 | 음성별 미리 듣기 버튼 2개 |
| R-12 | 재생 속도는 설정 화면이 아니라 플레이어 옆 버튼으로 바꾸고, 전역으로 저장한다 | 들으면서 바로 바꾸는 경우가 많다 | 설정에 기본 속도 항목 추가 |
| R-13 | 게스트도 말하기 화면에 들어올 수 있고, 녹음 영역 대신 로그인 카드를 보여준다 | 듣기는 그대로 쓰면서 로그인 동기를 준다 | 상세 화면에서 바로 로그인 화면으로 이동 |
| R-14 | 한도 카드 안에 광고 버튼을 primary로 두고, 남은 광고 보상 횟수를 표시한다 | 광고가 선택이라는 점과 남은 횟수를 분명히 알린다 | 바텀시트로 제안 |
| R-15 | 10초 자동 종료 시 토스트로 알린다 | 사용자가 직접 멈추지 않은 이유를 알린다 | 알림 없음 |
| R-16 | ~~최초 녹음 전 인라인 안내 카드~~ → D-14(동의 절차)로 대체 | — | — |
| R-17 | iOS 무음 모드에서도 TTS를 재생한다(`playsInSilentMode: true`, `duckOthers`) | 사용자가 직접 재생 버튼을 눌렀으므로 소리가 나야 한다 (Q-05) | 무음 모드 존중 |
| R-18 | 홈 카드에는 "말하기" 진입점을 두지 않는다 (Q-06) | 홈 카드가 복잡해지는 것을 피한다 | 홈 카드에 마이크 버튼 추가 |
| R-19 | 기본 음성은 여성이다 (Q-09) | 별도 근거가 없어 임의로 정했다 | 남성, 또는 첫 실행 시 선택 |
| R-20 | 할당량은 말하기 화면 진입 시 조회하고, 평가·오류 응답의 `quota`로 갱신한다 | 추가 호출 없이 최신 값을 유지한다 | 주기적 조회 |
| R-34 | 음성 관련 코드는 `src/speech/` 아래에 둔다 | 기존 `src/` 기능별 폴더 구조를 따른다 | 기존 폴더에 분산 |
| R-35 | 재생은 정지만 두고 일시정지는 두지 않는다 | 문장이 짧아 이어 듣기 이점이 적다 | 일시정지 추가 |
| R-36 | 재생 버튼 라벨에 실제로 재생되는 음성(여성·남성)을 표시한다 | 대체 재생 시 혼동을 막는다 | 표시 없음 |
| R-37 | 속도 순환 순서는 1.0x → 0.75x → 1.25x | 학습자는 느리게 듣기를 더 자주 쓴다 | 0.75 → 1.0 → 1.25 |

### 22.2 문구·피드백 (`voice/COPY.md`)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-21 | 해요체, 이모지 없음, 사용자를 탓하지 않는 표현 | 기존 앱 문구 톤과 같다 | — |
| R-22 | 정확도·유창성·완성도 중 80 미만인 가장 낮은 1개만 덧붙이고, 동점이면 완성도 > 정확도 > 유창성. 종합 90 이상이면 생략 | 한 번에 한 가지 개선점만 주는 편이 실행하기 쉽다. 빠뜨린 단어가 가장 바로 고칠 수 있다 | 모든 항목 안내 |
| R-23 | 완성도 50 미만이면 "문장과 다르게 말한 것 같아요" 문구만 보여준다 | 다른 문장을 읽은 경우 세부 피드백이 무의미하다 | 기준값 조정(PoC 데이터로 확인) |
| R-24 | 연습 단어는 Mispronunciation 또는 정확도 80 미만에서 고르고, 빠뜨린 단어는 한 줄로, 추가로 말한 단어는 칩으로 따로 보여준다 | 오류 성격이 달라 같은 카드로 보여주면 혼란스럽다 | 모두 연습 카드로 통합 |
| R-25 | 음소 팁은 연습 단어마다 60 미만 중 가장 낮은 1개, 같은 음소는 첫 단어에만 | 팁이 반복되지 않게 한다 | 단어당 여러 팁 |
| R-26 | 점수는 정수로 반올림해 표시한다 | 소수점은 학습자에게 의미가 적다 | 소수 첫째 자리 |
| R-27 | 요약은 최대 두 문장: 점수 구간 문구 + 세부 항목 문구 | 결과 화면 상단을 짧게 유지한다 | — |

### 22.3 음소 가이드 (`voice/PHONEME_GUIDE.md`)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-30 | IPA 기호를 키로 쓰고, 별칭(`ɹ`/`r`, `i`/`iː` 등)과 정규화 규칙을 둔다 | Azure IPA의 실제 표기가 확정되지 않았다 | Phase 0 응답으로 확정 후 별칭 정리 |
| R-31 | en-US 40개 음소 전체를 작성하고, 일반 팁 4개는 데이터만 준비하고 노출하지 않는다 | 음소 누락으로 팁이 빠지는 일을 막는다 | 자주 틀리는 음소만 작성 |
| R-32 | 팁은 1~2문장(입 모양 → 흔한 실수), 예시 단어 3개 | 결과 카드 공간이 좁다 | — |
| R-33 | 한글 소리 표기는 비교 설명에만 최소한으로 쓴다 | 한국어 소리와 같다고 오해하게 만들지 않기 위해서다 | 영어 발음 전문가 검수 |

### 22.4 개인정보·약관·스토어 (`voice/PRIVACY_AMENDMENT.md`)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-40 | AdMob SSV에 로그인 계정 ID를 보내지 않고 일회용 토큰만 보낸다 (PRD 5.10절, 9.4절 변경) | 광고 사업자에게 계정 식별자를 주지 않아도 토큰으로 사용자를 찾을 수 있다 | `userId` 전송(처리방침에 공유 고지 필요) |
| R-41 | Google Cloud TTS는 위탁 목록에 넣지 않는다 | 개인정보가 아닌 학습 문장만 처리한다 | 투명성을 위해 기재 |
| R-42 | ~~오디오 데이터 보수적 신고~~ → D-13으로 결정: 즉시 폐기하므로 App Store에는 신고하지 않음. 평가 결과는 신고 | — | — |
| R-43 | Play 데이터 보안에서 음성은 "수집·일시적 처리·선택"으로 신고한다 | Play는 일시 처리 데이터도 양식에 넣도록 요구한다. "일시적 처리"로 답하면 스토어 페이지에는 공개 표시되지 않는다 | — |
| R-44 | ~~고지만 하고 별도 동의 없음~~ → D-14로 결정: 최초 이용 시 동의한 사용자만 이용 | — | — |
| R-45 | 시행일은 2.0.0 출시일, 공고는 7일 전 | 일반적인 처리방침 변경 고지 관행 | 법률 검토 |
| R-46 | 이용량 기록은 탈퇴 시 계정 식별자를 지우고 보관한다고 명시한다 | 월 예산 계산 정합성과 고지 의무를 함께 충족한다 | 탈퇴 시 삭제 |
| R-47 | 약관 3조의 "유효한 로그인 세션이 있어야 사용" 문구를 함께 고친다 | 기존 게스트 모드와 맞지 않는 문구가 있다(음성 기능과 무관한 기존 불일치) | 별도 개정 |
| R-48 | 약관에 AI 음성·발음 점수 면책 문구를 추가한다 | 점수를 공인 평가로 오해하지 않게 한다 | — |

### 22.5 PRD 본문의 정책 값 (v1.1~v1.3)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-50 | 점수가 나온 평가만 일일 횟수에서 차감한다. 음성 미인식·타임아웃은 차감하지 않지만 월 예산에서는 차감한다 | 사용자 공정성과 실제 과금을 함께 반영한다 | 모든 호출 차감 |
| R-51 | 사용자당 하루 Azure 호출 상한 10회 | R-50의 미차감 실패를 악용하는 것을 막는다 | 상한값 조정 |
| R-52 | 월 예산이 소진되면 광고 버튼도 숨긴다 | 쓸 수 없는 기능을 위해 광고를 보게 하지 않는다 | — |
| R-53 | 데모 계정 일일 한도 20회(서버 override) | 심사 중 반복 테스트에 충분한 값 | 무제한 |
| R-54 | 보상 토큰 유효 30분, 앱의 보상 반영 대기 10초 | 광고 시청 시간과 SSV 지연을 고려했다 | PoC에서 SSV 지연 측정 후 조정 |
| R-55 | 광고를 불러오지 못하면 보상을 지급하지 않는다 | AdMob 정책상 시청한 경우에만 보상한다 | 광고 미제공 시 무료 지급 |
| R-56 | 발음 평가 전용 보상형 광고 단위를 새로 만든다 | SSV 콜백을 기존 리뷰 종료 광고와 분리한다 | 기존 광고 단위 공유 |
| R-57 | Azure 타임아웃 20초, 앱 타임아웃 30초, Edge Function 내 자동 재시도 없음 | 중복 과금을 막는다 | PoC 응답 시간으로 조정 |
| R-58 | TTS 선점 시한 10분, 연속 5회 실패 시 자동 재시도 중단 + Discord 알림 | 무한 재시도와 비용 누수를 막는다 | — |
| R-59 | 백필 pg_cron 매일 1회, 배치 최대 50 | Edge Function 실행 시간 제한 안에서 처리한다 | — |
| R-60 | 음성 캐시 한도 30MB, LRU | 문장당 MP3 수십 KB × 2종이라 충분하다 | — |
| R-61 | 선택한 음성이 준비되지 않았으면 다른 음성으로 재생한다 | 재생 불가보다 낫다 | 비활성 처리 |
| R-62 | 문장 수정 후 재생성 중에는 재생을 비활성화한다 | 이전 문장의 음성을 재생하지 않는다 | 이전 음성 재생 허용 |
| R-63 | Storage는 Public bucket, `cacheControl` 1년 | 게시 콘텐츠는 이미 공개이고, 경로에 버전이 있어 불변이다 | Private + Signed URL |
| R-64 | 월 예산 80%·100% 도달 시 Discord 알림 | 소진 전에 대응할 시간을 확보한다 | 임계값 조정 |
| R-65 | 월 예산 초기화는 UTC 기준 매월 1일 | Azure 청구 주기와 맞추기 쉽다 | Azure 청구일 기준 |
| R-66 | 서버는 녹음 길이를 10.5초까지 허용한다 | 앱의 샘플 수 기준 종료와 헤더 오차를 흡수한다 | — |
| R-67 | 무음 판정을 앱과 서버 양쪽에서 한다(RMS 기준값은 PoC에서 결정) | Azure 비용을 아끼고 빠르게 안내한다 | 서버만 판정 |
| R-69 | 여성·남성 음성은 같은 모델 계열(예: 둘 다 Chirp 3: HD)을 쓴다 | 음질 차이로 한쪽이 어색하게 들리지 않게 한다 | 음성별 최적 모델 |
| R-70 | 음성 선택은 기기에만 저장하고 계정 간 동기화하지 않는다 | MVP 범위를 줄인다 | `profiles`에 저장 |
| R-71 | 평가 결과는 쓰기 후 수정하지 않는다(변경 불가 트리거) | 결과 귀속과 무결성을 보장한다(D-10) | — |

### 22.6 TTS 대상 3종 (v1.5, D-12 관련)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-72 | `keyword` 등 TTS 입력 정규화 규칙(괄호 해제, `~`·`...` 제거, `sb`/`sth` 확장, ` / ` → 쉼표)과 `tts_text` 저장 | 사전식 표기(`~`, `(someone)`, `sb`)를 그대로 읽으면 어색하다. 저장해 두면 검수할 수 있다 | 생성 프롬프트에서 읽을 수 있는 형태로만 만들게 제한 |
| R-73 | 핵심 표현·예문 재생 버튼은 각 박스 오른쪽 위의 작은 아이콘(28pt)으로 둔다 | 메인 카드 레이아웃을 크게 바꾸지 않는다 | 박스 전체를 눌러 재생 |
| R-74 | 발음 평가는 계속 `sentence`만 대상으로 한다 | 요구사항은 TTS 확장이며, 평가 대상을 늘리면 UI·한도 정책이 함께 바뀐다 | 예문 발음 평가 추가(v1.2 후보) |
| R-75 | 상세 화면 "Listen & Speak" 카드의 재생 버튼은 `sentence`를 재생한다 | 말하기 연습 대상과 같은 텍스트를 듣게 한다 | 대상 선택 탭 |
| R-76 | `keyword`·`example`이 비어 있으면 음성을 만들지 않고 버튼을 숨긴다. 앱이 `sentence`로 대체 표시하는 경우에도 숨긴다 | 화면 텍스트와 다른 음성이 나오지 않게 한다 | 대체 표시 텍스트로 `sentence` 음성 재생 |
| R-77 | 생성 함수는 콘텐츠당 1회 호출하고, 그 안에서 최대 6개 조합을 순차 처리한다. 한 조합이 실패해도 나머지는 계속한다 | pg_net 호출 수를 줄이고 부분 실패를 격리한다 | 조합마다 호출 |

### 22.7 녹음 폐기와 동의 (v1.6, D-13·D-14 관련)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-78 | 동의는 계정 단위로 서버(`speech_consents`)에 이력과 함께 저장하고, 탈퇴 시 삭제한다 | 기기가 바뀌어도 유지되고, 동의 증빙을 남긴다. 서버가 동의 여부를 강제할 수 있다 | 기기에만 저장(서버 강제 불가) |
| R-79 | 동의 문서에 버전을 두고, 처리 내용이 바뀌면 버전을 올려 다시 동의를 받는다 | 동의한 내용과 실제 처리가 어긋나지 않게 한다 | 버전 없이 1회 동의 |
| R-80 | 순서는 서비스 동의 → OS 마이크 권한 요청 | 무엇에 쓰는지 먼저 알린 뒤 권한을 요청해야 허용률이 높고, 동의 거부자에게 불필요한 권한 요청을 하지 않는다 | 권한 먼저 |
| R-81 | 철회는 설정 > 계정 섹션에서 한다. 철회해도 기존 평가 결과는 삭제하지 않는다(탈퇴 시 삭제) | 동의 대상은 음성 처리이고, 결과 보관은 D-10 정책을 따른다 | 철회 시 결과 삭제 여부를 선택하게 함 |
| R-82 | 말하기 화면 녹음 영역에 동의 안내 카드를 두고, 버튼으로 전문이 담긴 바텀시트를 연다. 버튼은 "동의하고 시작하기" / "동의하지 않음" | 필수 고지 항목을 한 화면에 모두 보여주면서 화면 흐름을 끊지 않는다 | 전체 화면 동의 페이지 |
| R-83 | 기기 녹음 파일은 평가 결과를 받는 즉시 삭제하므로, 결과 화면에서는 내 녹음을 다시 들을 수 없다 | D-13 "피드백 생성 후 폐기"를 기기에도 엄격히 적용한다 | 화면을 떠날 때 삭제(기기 안에서만 보관하므로 App Store 신고와는 무관). 결과와 내 녹음을 비교해 듣는 기능이 가능해진다 |
| R-84 | TTS API 키 유출 대비로 Cloud TTS 할당량을 낮춰 둔다(예: 분당 요청 60) | 생성은 게시·백필 때만 일어나 사용량이 적다. 유출 시 비용 상한 역할을 한다 | 할당량 기본값 유지 + 예산 알림만 |
| R-85 | 인식된 문장은 `Display`가 아닌 `Lexical`을 저장·표시한다 | `Display`는 숫자를 바꾸고(three → 3) 더 말한 단어를 빼서, 학습자가 틀렸다고 오해할 수 있다 | `Display` 사용 |
| R-86 | `Insertion`이 없어도 동작하도록 만들고, "추가로 말한 단어" 영역은 있을 때만 보여준다 | Phase 0에서 Short Audio REST가 `Insertion`을 돌려주지 않았다 | Speech SDK 연속 인식(서버 구현 복잡) |
| R-87 | 가이드에 없는 결합 음소는 `ɹ`로 끝나면 `ɹ` 팁, 아니면 앞에서부터 가장 길게 일치하는 키의 팁을 쓴다 | `aɪɹ`(fire) 같은 단위가 올 수 있다. 한국어 화자에게는 r 소리가 주된 문제다 | 팁 생략 |
| R-88 | 파일 이름에 생성 시도 토큰 앞 8자를 붙인다(`v2-1a2b3c4d.mp3`) | 음성 변경 재생성과 텍스트 수정이 겹치면 두 시도가 같은 경로를 쓰고, 실패한 쪽의 정리가 정상 파일을 지울 수 있다 | 경로를 버전만으로 구성 |
| R-89 | 선점마다 `claim_token`을 발급하고 완료·실패는 같은 토큰일 때만 반영한다. 텍스트 수정은 토큰을 무효화한다 | 생성 중에 텍스트가 바뀌면 예전 텍스트 음성이 `ready`가 되는 것을 막는다 | 상태값만으로 선점 |
| R-90 | ~~임시 음성~~ → Q-01 결정으로 마이그레이션 기본값을 확정 음성으로 설정 | — | — |
| R-91 | 입력 정규화 규칙(4.7절)은 `keyword`에만 적용하고, `sentence`·`example`은 공백만 정리한다 | 문장의 `...`·괄호는 의도된 표현일 수 있다 | 세 대상 모두 적용 |
| R-92 | 일일 백필은 19:30 UTC(04:30 KST)에 30건 단위로 실행하고, 함수는 100초가 지나면 새 작업을 시작하지 않는다 | 주간 생성(월 03:10 KST)과 겹치지 않고, Edge Function 실행 시간 제한 안에서 끝난다 | — |
| R-93 | `content_audios`는 재생에 필요한 열만 클라이언트에 공개한다(열 단위 GRANT) | 정규화 텍스트·오류·선점 정보는 운영 정보다 | 테이블 전체 SELECT |
| R-94 | 오디오 모드는 앱 시작 시가 아니라 첫 재생 직전에 적용하고, `expo-audio`·`expo-file-system`도 그때 불러온다 | 듣기를 쓰지 않는 사용자의 오디오 세션과 시작 시간에 영향을 주지 않는다 | 앱 시작 시 적용 |
| R-95 | 음성·배속 설정은 학습 상태 저장소와 분리된 별도 persist 저장소(`daily-english-speech-preferences-v1`)에 둔다 | 학습 상태 병합·마이그레이션 로직에 영향을 주지 않는다 | `useAppStore`에 추가 |
| R-96 | 캐시의 마지막 사용 시각은 AsyncStorage 색인에 저장하고, 첫 사용 시 실제 파일 목록과 맞춘다 | OS가 캐시를 비워도 색인이 어긋나지 않는다 | 파일 수정 시각 사용 |
| R-97 | 대체 음성으로 재생할 때마다 `listen.fallback_toast`를 띄운다 | 선택과 다른 목소리가 나오는 이유를 알린다. 대체는 생성 직후 잠깐만 생긴다 | 첫 1회만 안내 |
| R-98 | `tts_play_error.reason`은 `download`·`playback`·`unknown` 중 하나로 보낸다 | 네트워크 문제와 기기 재생 문제를 구분한다 | 오류 메시지 원문 |
| R-99 | 게시 알림은 음성 완료 후 보내고, 6시간이 지나도 끝나지 않은 릴리스는 일일 백필이 경고로 알린다 | 게시 생성은 보통 몇 초면 끝난다. 6시간이면 일시 장애를 넘긴 것이고, 매일 04:30 백필 뒤에 확인된다 | 게시 즉시 알림 + 별도 TTS 완료 알림 |

### 22.8 발음 평가 백엔드 (v1.12, Phase 3)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-100 | `speech_api_usage`는 Azure 호출 1회당 1행이다. 앱의 `request_id`는 `client_request_id`에 두고, 실패 후 같은 `request_id`로 재시도하면 새 행이 생긴다 | 재시도도 실제 호출이므로 하루 호출 상한·월 예산에 들어가야 한다. 성공 결과의 중복은 `pronunciation_attempts`의 (`user_id`, `request_id`)가 막는다 | `request_id`당 1행(재시도 비용 누락) |
| R-101 | 120초(`stale_reservation_seconds`)가 지난 `reserved`는 다음 예약 때 `unknown`(`STALE_RESERVATION`)으로 바꾼다 | 함수가 Azure 호출 뒤 죽으면 사용자가 계속 `REQUEST_IN_PROGRESS`를 받는다. Azure 타임아웃 20초보다 충분히 길다 | 정리 cron |
| R-102 | 서버 무음 판정: 20ms 프레임 RMS가 -50dBFS 이상인 프레임의 합이 100ms 미만이면 `SILENT_AUDIO` | 마이크 음소거·권한 문제처럼 입력이 아예 없는 경우만 막고, 작은 목소리·소음은 Azure 판단(`NoMatch`)에 맡긴다. 실기기 PoC 후 조정 | 전체 RMS 평균(앞뒤 무음에 약함) |
| R-103 | 최소 1초는 앞뒤 무음을 포함한 녹음 길이다. 앱은 녹음 앞뒤를 자르지 않는다 | "I'll look into it." TTS가 0.996초였다. 사람이 말하면 더 길지만, 잘라내면 짧은 문장이 `AUDIO_TOO_SHORT`가 될 수 있다 | 최소 길이 0.5초 |
| R-104 | 완성도 50 미만(다른 문장 읽기)이면 피드백은 요약 문구만 담고 연습 단어·빠뜨린 단어는 비운다 | 다른 문장을 읽은 결과의 단어별 팁은 학습에 도움이 되지 않는다(E2E에서 확인) | 규칙대로 모두 표시 |
| R-105 | `Omission` 단어는 정확도 `null`, 음소 목록은 비운다 | Azure가 0을 보내지만 말하지 않은 단어의 점수가 아니다. 5.9절 회색 표시와 맞는다 | 0 그대로 |
| R-106 | Azure 5xx·응답 파싱 실패는 `failed`(예산 미차감)·`UPSTREAM_ERROR`, Azure 설정 누락은 `FEATURE_DISABLED`, Azure 성공 후 DB 저장 실패는 `unknown`·`INTERNAL_ERROR`, 형식 오류는 `INVALID_REQUEST` | 5xx는 과금되지 않는 것으로 보고, 저장 실패는 과금됐으므로 예산에 남긴다 | 5xx도 `unknown` |
| R-107 | 보상 토큰 유효 시간 30분(`reward_token_ttl_minutes`), 열린 토큰은 재사용한다. 만료·상한 초과 토큰은 거래 ID와 함께 `expired`로 남기고, 검증된 SSV에는 지급 여부와 관계없이 200, 설정 누락·DB 오류만 5xx로 응답한다 | 광고 버튼 연타로 토큰이 쌓이지 않는다. AdMob 재전송에 같은 답을 주고, 고칠 수 있는 오류만 재시도된다 | 토큰마다 새로 발급 |
| R-108 | SSV 서명 검증 실패는 횟수를 세지 않고 1건이라도 1시간에 1회까지 알린다 | 정상 AdMob 콜백은 서명 검증에 실패하지 않는다. 인스턴스 메모리 카운터는 서버리스에서 신뢰할 수 없다 | DB 카운터로 N회 이상일 때 알림 |
| R-109 | 주간 생성의 키워드 중복 비교는 대소문자·따옴표·괄호·`~`·하이픈·앞의 a/an/the/be·자리표시어(someone, something, one's, your 등)를 무시한 키로 하고, 같으면 유사도와 관계없이 제외한다 | 같은 표현의 변형(`make up one's mind`/`make up your mind`)이 정확 일치 검사를 통과했다. 후보 20개 중 1개를 잘못 버리는 비용은 작다 | 정확 일치만 |
| R-110 | 한도 응답에 `reward_available`·`calls_remaining_today`·`monthly_budget_exhausted`·`learning_date`를 더한다. 월 예산 알림은 80%(`budget_alert_ratio`)를 넘는 예약 때 1회, 예산 초과로 거절할 때 1회 보낸다 | 앱이 광고 버튼·마감 카드를 서버 값 하나로 고를 수 있다 | 앱에서 조합 계산 |

---

### 22.9 발음 평가 프론트엔드 (v1.13, Phase 4)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-111 | 16kHz가 아닌 입력은 windowed-sinc 저역 통과(Blackman, 양쪽 10개 영교차, 새 나이퀴스트의 92%)로 변환한다 | 단순 평균은 8kHz 위 성분을 접어 넣는다. 고주파 성분이 많은 48kHz 입력에서 단순 평균은 82점, sinc는 95.8점이었다(원본 16kHz 97점). 실제 48kHz 음성(`say`)은 둘 다 98.8점으로 같았다. 10초 48kHz 변환이 Node에서 12ms다 | 단순 평균(가벼움). 실기기에서 Hermes 변환 시간 확인 |
| R-112 | 화면에 들어올 때나 "다시 말하기"를 누를 때 이미 평가할 수 없는 상태(일일·호출·예산·차단)면 녹음 전에 한도 카드를 보여준다. 광고 보상이 가능하면 광고를 먼저 보고 녹음한다 | 보낼 수 없는 녹음을 하게 하지 않는다. 녹음 후 한도에 걸리는 경로(UI_SPEC 4.2)는 다른 기기에서 횟수를 쓴 경우처럼 그대로 남는다 | 명세대로 녹음 후 확인 |
| R-113 | 표현 상세의 "Listen & Speak" 카드는 DB 콘텐츠(`contentId`)면 항상 보인다. 듣기 줄은 음성이 있을 때만, "직접 말해보기"는 항상 둔다 | 발음 평가는 TTS 음성이 없어도 된다 | 음성이 없으면 카드 전체 숨김 |
| R-114 | 앱은 자기가 보여주는 동의 문구의 버전(`SPEECH_CONSENT_VERSION = 1`)으로 동의한다. 서버 버전이 더 높으면 `CONSENT_VERSION_MISMATCH`로 거부되고 `consent.save_failed`를 보여준다. `consent.updated_title`은 아직 쓰지 않는다 | 서버 버전을 그대로 보내면 옛 앱이 새 버전에 옛 문구로 동의하게 된다. 이전 버전 동의 여부는 한도 응답에 없다 | 동의 버전 2를 도입할 때 한도 응답에 이전 동의 여부를 더하고 업데이트 안내 문구를 추가 |
| R-115 | 앱의 음소 팁은 서버 모듈(`supabase/functions/_shared/pronunciation/phonemeGuide.ts`)을 그대로 가져와 쓴다. 단어 상세 시트의 팁은 가장 낮은 음소가 60점 미만일 때만 보인다 | 서버 피드백과 같은 문구·같은 기준. 그 모듈은 Deno 전용 코드가 없다 | 앱용 사본 |
| R-116 | 단어 줄은 단어 수가 같으면 기준 문장의 표기(대소문자, `I'll`, 마침표)를 쓰고, 다르면 Azure 단어를 쓴다 | Azure는 소문자·문장부호 없는 형태를 돌려준다 | 항상 Azure 단어 |
| R-117 | 백그라운드 전환 시 `recorded`·`error`·`limit_reached`의 녹음도 지운다. `analyzing`(업로드 중)과 광고 단계(`reward_loading`·`reward_pending`)는 예외다 | PRD 5.4절 삭제 시점. Android는 광고 화면이 앱을 백그라운드로 보내므로 광고 뒤 평가할 녹음이 사라지면 안 된다 | — |
| R-118 | 보상 반영 확인은 1.5초 간격으로 최대 10초, `rewarded_today` 증가나 `remaining_today > 0`이면 성공. 광고 로드는 15초가 지나면 no-fill로 본다. `assessment_reward_offer`는 광고 시도 1회마다 `filled`(로드 성공)·`shown`(표시됨)을 보낸다 | 5.10절 흐름. 버튼 노출마다 보내면 지표가 부풀려진다 | — |
| R-119 | 한도는 표현 상세·말하기·설정 화면이 포커스될 때마다 `get_pronunciation_quota()`로 갱신하고, 사용자 ID별로 하나만 메모리에 둔다 | 다른 기기 사용·광고 보상·자정 변경을 반영한다. 계정을 바꿔도 이전 계정 값이 보이지 않는다 | 앱 시작 시 1회 |
| R-120 | Android에서 녹음 시작이 실패하면 모두 `record.mic_busy`로 안내한다. iOS는 `record.failed` | expo-audio가 실패 사유를 구분해 주지 않는다. Android 실패의 대부분이 다른 앱의 마이크 점유다 | 실기기에서 다른 사유 확인 |
| R-121 | 평가 요청은 40초가 지나면 끊고 `NETWORK_ERROR`(앱 내부 코드)로 처리한다. 같은 녹음·같은 `request_id`로 다시 시도할 수 있다 | 서버의 Azure 타임아웃 20초 + 업로드 여유. 서버가 이미 처리했으면 재시도가 저장된 결과를 돌려준다(R-100) | — |
| R-122 | 오류 카드: 재시도할 수 있는 오류는 "다시 시도"(primary)와 "다시 녹음"(텍스트), 녹음을 바꿔야 하는 오류(`INVALID_AUDIO`, `AUDIO_TOO_SHORT`·`LONG`, `SILENT_AUDIO`, `NO_SPEECH_DETECTED`)는 녹음을 지우고 "다시 녹음"만, `AUTH_REQUIRED`는 "로그인하기"를 둔다 | 같은 녹음으로 다시 보내도 결과가 같은 오류에 재시도 버튼을 주지 않는다 | — |
| R-123 | 발음 평가 보상형 광고 단위는 코드 기본값에 운영 ID를 두고 `EXPO_PUBLIC_ADMOB_{IOS,ANDROID}_SPEECH_REWARDED_UNIT_ID`로 바꿀 수 있다. 개발 빌드는 Google 테스트 단위를 쓴다 | 기존 광고 단위와 같은 방식. 테스트 단위는 우리 SSV 콜백을 부르지 않으므로 보상 지급은 릴리스 빌드에서만 확인된다 | — |
| R-124 | 동의 시트의 바깥 영역·뒤로 가기·처리방침 링크는 응답 없이 닫는다. `speech_consent_result { agreed: false }`는 "동의하지 않음" 버튼만 보낸다 | 거부 의사와 단순 닫기를 구분한다 | 닫기도 거부로 집계 |
| R-125 | 녹음 시작 전에 재생을 멈추고, 재생기가 있었다면 300ms 기다린 뒤 마이크를 연다. 첫 버퍼가 1.5초 안에 오지 않으면 한 번 다시 열고, 그래도 없으면 `record.failed`로 안내한다. 첫 버퍼가 올 때까지 스피너를 보여준다(`starting`) | expo-audio는 `pause()` 0.1초 뒤 오디오 세션을 비활성화한다. 원어민 음성을 들은 직후 녹음하면 이 비활성화가 녹음 세션을 꺼서 버퍼가 0개였다(카운트다운 정지, 10초 자동 종료 안 됨). 시뮬레이터에서 재현·수정 확인 | 재생기를 `keepAudioSessionActive`로 생성(다른 앱 음악의 볼륨이 계속 줄어든 채 남음) |
| R-126 | 녹음 업로드는 `FormData`에 expo-file-system의 `File` 객체를 넣는다 | Expo SDK 52+는 전역 `fetch`를 Expo 구현으로 바꾸며, React Native의 `{ uri, name, type }` 파트를 지원하지 않는다(`Unsupported FormDataPart implementation`). 요청이 나가기 전에 실패해 `NETWORK_ERROR`로 보였다 | 바이트를 Blob으로 만들어 첨부 |
| R-127 | 녹음 시작 대기는 R-125의 "재생기가 있으면 항상 300ms" 대신, 마지막 재생 정지·종료 뒤 250ms가 지나지 않았을 때 남은 시간만 기다린다. 재생 중이 아니면 `pause()`도 부르지 않는다. 첫 버퍼 1.5초 감시는 `start()`가 끝난 뒤부터 센다 | 시뮬레이터 측정에서 마이크 준비(`start()` 약 120ms + 첫 버퍼 약 100ms)는 220~250ms였고, 음성을 한 번이라도 들은 뒤에는 고정 300ms가 더해져 530~640ms였다. 바꾼 뒤 재생 직후 560ms, 재생 3초 뒤 220ms, 재생 중 480ms이며 모두 녹음이 정상 진행됐다. 실기기(iPhone 16 Pro)의 실제 말하기 화면에서는 탭부터 녹음 화면까지 바꾸기 전 290~620ms(음성을 들은 뒤 약 600ms), 바꾼 뒤 290~350ms(재생 중 탭 600ms)였다. 샘플레이트 48kHz 요청이나 녹음 오디오 모드 미리 켜기는 280ms 안팎으로 차이가 없었다. 실기기의 세션 활성화(블루투스 경로 전환 등)는 더 느릴 수 있어, 감시 시간이 그 시간에 쓰이지 않게 했다. 상세 화면에서 마이크를 미리 여는 방식은 녹음 표시등이 켜지고 배터리를 써서 택하지 않았다 | 말하기 화면 진입 때 `allowsRecording` 오디오 모드를 미리 켜기(재생 음량 경로가 바뀜). 실기기에서 체감 지연 확인 |

### 22.10 출시 전 점검 (v1.15, 2.0.0)

| ID | 정한 내용 | 이유 | 대안·확인 방법 |
|---|---|---|---|
| R-128 | 씬 라이프사이클 플러그인이 AppDelegate의 시작 블록을 옮길 때, 다른 플러그인이 넣은 `@generated` 블록(`FirebaseApp.configure()`)을 `didFinishLaunching`에 남긴다 | Firebase 플러그인은 dangerous mod라 먼저 실행되어 시작 블록 안에 `FirebaseApp.configure()`를 넣는데, 씬 플러그인이 이 블록을 통째로 바꾸면서 지웠다. 그 결과 iOS에서 `No app has been configured yet`이 나오고 Analytics가 기록되지 않았다(씬 전환을 넣은 1.0.5부터로 추정). Android는 자동 초기화라 영향 없음 | Firebase 콘솔에서 iOS 이벤트가 1.0.5 이후 비었는지 확인 |
| R-129 | 위젯 확장의 빌드 번호(`CURRENT_PROJECT_VERSION`)를 앱의 `ios.buildNumber`와 같게 한다 | App Store Connect는 확장의 `CFBundleVersion`이 앱과 다르면 경고(ITMS-90473)를 보낸다. 지금까지는 1로 고정이었다 | 고정값 유지(경고만 받음) |
| R-130 | 루트 레이아웃에 `ErrorBoundary`를 두어, 화면 렌더링 오류 때 앱이 꺼지지 않고 "다시 시도" 화면을 보여준다 | 릴리스 빌드에서 렌더링 오류는 앱 전체를 종료시킨다. 이 화면은 모든 Provider 바깥에서 그려지므로 테마 저장소만 읽는다. 타이머·네이티브 이벤트 콜백 안의 예외는 잡지 못한다 | 오류 수집(Crashlytics·Sentry) 도입 |
| R-131 | 위젯 브리지는 저장 전에 `JSONSerialization.isValidJSONObject`로 검사하고, 실패하면 reject한다 | NaN 같은 값은 Objective-C 예외를 던지는데 Swift `do/catch`로 잡히지 않아 앱이 종료된다 | 없음 |
| R-132 | 마이크가 열리는 동안(`starting`) 스피너 대신 녹음 화면을 바로 보여주고, 남은 시간 자리에 "마이크 준비 중"을 표시한다. 정지 버튼은 R-04에 따라 비활성이다 | 패널 전체가 스피너로 바뀌었다가 녹음 화면으로 다시 바뀌어, 0.3초여도 로딩으로 느껴졌다. 남은 시간을 미리 보여주면 녹음 전에 말을 시작해 앞부분이 잘릴 수 있어 문구로 구분한다 | 스피너 유지. 실기기에서 체감 확인 |
| R-133 | 블로그의 개인정보처리방침을 앱 안 방침과 같은 문장으로 바꾸고, 없던 이용약관 페이지(`/apps/daily-english-sentence/terms-of-use`)를 만든다. 블로그 문안은 앱 `src/legal/documents.ts`에서 생성한 데이터 파일을 쓴다 | 스토어에 등록하는 방침 주소는 블로그 페이지인데, 블로그 방침(2026-09-12)은 앱 방침보다 오래되어 Firebase Analytics, 만 14세 이상 조건 등이 빠져 있었다. 두 문서가 다르면 어느 쪽이 유효한지 불분명하다 | 블로그 문안을 따로 관리. 법률 검토(Q-07) 때 두 문서를 함께 확인 |
| R-134 | 2.0.0 스토어 스크린샷은 실제 앱 화면을 다시 찍어 만든다. 홈·상세 컷은 재생 아이콘과 듣고 따라 말해보기 카드가 보이게 교체하고, 녹음 중 화면과 결과 화면을 폰 두 대로 담은 말하기 컷을 새로 넣는다. 로컬 Supabase의 프리미엄 테스트 계정(광고 없음, 오늘 학습 완료 1·1·1, 문장 저장)으로 찍는다. 결과 화면의 점수와 단어는 서버 피드백 규칙(`buildFeedback`)으로 만든 예시 결과(종합 86, look·I'll 연습)를 넣는다. Android 녹음 컷은 상태 표시줄의 마이크 표시만 같은 배경 캡처의 상태 표시줄로 바꾼다. 원본은 `store-assets/app-store/raw/`, `store-assets/play/screenshots/raw/`. Figma(오늘의 문장 - App Store Screenshots, Store Assets 페이지)는 홈 프레임 화면을 교체하고 `Screenshot 2 - Listen (Detail)`, `Screenshot 6 - Speaking`, `Android Screenshot 5 - Listen (Detail)`, `Android Screenshot 6 - Speaking`을 추가했다. Android 프레임에는 Android 캡처를 넣고 상태 표시줄이 보이게 위쪽 기준으로 자른다. iOS 프레임 내보내기는 `src/assets/screenshots/` | 운영 데이터를 만들지 않기로 했고 로컬에는 Azure 키가 없어, 사용자가 결과 화면을 예시 데이터로 찍기로 정했다. 상세 컷이 이제 듣기 기능을 보여 주므로 Play 문구도 "원어민 음성으로 듣고 따라 말해요"로 바꿨다 | 운영 계정으로 실제 평가 실행, 로컬에 Azure 키를 넣고 실제 평가 |
| R-135 | 발음 평가 보상형 광고 단위를 AdMob에서 **보상형** 형식으로 새로 만들어 iOS(`…/5243562002`)·Android(`…/3774392658`) 모두 교체한다(R-123의 기본값 변경). 2.0.0의 iOS 단위(`…/2468840418`)는 보상형 전면 광고 형식이라 앱의 `RewardedAd` 로드가 매번 `Ad unit doesn't match format`으로 실패했고, 앱은 이를 no-fill로 처리해 "지금은 광고를 불러올 수 없어요"만 보였다. 광고 실패 원인은 `assessment_reward_offer`의 `fail_reason`(`format_mismatch`, `no_fill`, `network`, `invalid_request`, `timeout`, `show_failed`, `other`)과 경고 로그로 남기고, 보상 토큰 발급 실패도 서버 코드를 로그로 남긴다. SDK는 형식 불일치를 `no-fill` 코드로 보내므로 메시지로 먼저 구분한다 | AdMob 광고 단위 형식은 만든 뒤 바꿀 수 없다. 코드에서 iOS만 보상형 전면 광고로 불러오면 플랫폼마다 형식이 달라지고, 보상형 전면 광고는 사용자가 고르지 않은 전환 시점에 띄우는 형식이라 사용자가 버튼을 눌러 보는 이 기능과 맞지 않는다. 개발 빌드는 테스트 단위만 써서(R-123) 출시 전에 운영 단위를 불러 본 적이 없었다. 기존 2.0.0 iOS 앱은 업데이트 전까지 광고 보상을 받을 수 없다. 이전 iOS 단위는 보관처리했다. 이전 Android 단위(`…/1971368150`)의 형식은 확인하지 못했지만 두 플랫폼을 같은 시점에 만든 보상형 단위로 맞췄다. 기록: `docs/diagnostics/ios-speech-reward-ad-format-mismatch.md` | iOS만 `RewardedInterstitialAd`로 로드 |
| R-136 | Play 휴대전화 스크린샷 6장(1080×1920, 9:16)은 Figma의 Android 프레임을 Galaxy 스타일 기기 목업으로 다시 만든다. 기기는 로컬 컴포넌트 `Device / Galaxy (Android)`(얇은 베젤, 메탈 테두리, 오른쪽 측면 버튼, 가운데 펀치홀 카메라, Android 상태 표시줄)이고 화면만 인스턴스마다 바꾼다. 화면에는 Android 캡처(1080×2400)를 자르지 않고 9:20 그대로 넣고, 캡처에 들어 있던 iPhone식 상태 표시줄은 지운 뒤 목업의 상태 표시줄을 쓴다. 저장함·위젯·복습 컷에 들어 있던 iPhone 캡처는 Android 캡처로 바꾸고, 위젯 컷은 홈 화면 1대로 바꿔 문구에서 "잠금화면"을 뺀다. 상표(로고)는 넣지 않는다. 내보낸 파일은 `store-assets/play/screenshots/figma/`, 올리는 순서는 iOS와 같다(홈 → 듣기 → 저장함 → 위젯 → 복습 → 말하기) | 기존 프레임은 iPhone 비율의 둥근 화면에 캡처를 잘라 넣어 상태 표시줄이 모서리에 걸리고 아래쪽이 잘렸으며, 6장 중 3장은 iPhone 화면이었다. Android 잠금 화면 위젯 캡처는 없어 홈 화면만 보여준다 | HTML 렌더러 결과(`store-assets/play/screenshots/out/`) 사용, 기존 프레임 유지 |
| R-137 | 광고를 끝까지 보면(보상 이벤트) 서버 반영을 기다리지 않고 바로 녹음 화면(`recorded` 또는 `idle`)으로 돌아가고 토스트 `reward.credited`를 보여준다. 반영 확인은 1.5초 간격으로 최대 30초 동안 뒤에서 한다(R-54·R-118의 10초 대기를 대체). 반영 전에 "발음 평가 받기"를 누르면 `reward_pending`에서 반영을 기다린 뒤 보낸다. 30초 안에 반영되지 않으면 `reward.delayed` 토스트를 보여주고, 마이크 앞이면 한도 카드로 돌아간다(녹음 중이면 평가 요청 때 한도 카드로 가고 녹음은 유지). 말하기 화면의 할당량 칩("오늘 남은 평가 n회 · 광고로 n회 더")은 없애고, 무료 평가를 다 쓰고 광고 보상이 남아 있을 때만 화면 맨 아래에 회색 글씨로 `quota.exhausted_note`("오늘 기회를 다 소진했어요. 광고 시청을 통해 계속 진행할 수 있어요.")를 보여준다. 한도 카드·광고·반영 대기 화면에서는 같은 내용을 이미 안내하므로 숨긴다. 서버와 지급 규칙(SSV 콜백만 횟수를 지급)은 바꾸지 않는다(R-138에서 즉시 지급으로 변경) | 실기기에서 광고를 다 봤는데 10초 대기가 끝나 "잠시 후 반영돼요"만 보이고 말하기를 이어갈 수 없었다(사용자 요청). 녹음에 몇 초가 걸리므로 그동안 SSV가 도착하면 기다림이 보이지 않는다. 서버가 보상 이벤트만 믿고 횟수를 주면 광고를 보지 않고 토큰만 받아 평가할 수 있어 SSV가 무의미해진다. 개발 빌드는 Google 테스트 단위라 SSV가 오지 않으므로(R-123) 이 흐름은 여전히 릴리스 빌드에서만 끝까지 확인된다 | 대기 시간만 늘리기(스피너가 더 길어진다), 보상 이벤트로 서버가 임시 지급(광고 미시청 악용 가능) |
| R-138 | 광고가 보상 이벤트를 보내면 앱이 `claim_assessment_reward(token)`을 호출하고, 서버는 그 토큰을 `claimed`로 바꿔 **즉시** 평가 횟수에 넣는다. AdMob SSV 콜백은 나중에 와서 `claimed`를 `credited`로 바꿔 확인만 기록한다(중복 지급 없음, 만료·상한 확인 없음). claim이 실패하면 R-137의 SSV 대기로 넘어간다. claim 가능 조건은 토큰이 본인 것이고 `issued`이며 만료 전(30분)이고 같은 학습일이며 하루 보상 상한(3회) 안일 때다. 하루 보상 상한은 `claimed`와 `credited`를 합쳐 센다. 2.0.0 앱은 claim하지 않으므로 SSV로만 지급되는 이전 동작 그대로다. `assessment_reward_credited`에 `via`(`claim`·`ssv`)를 더하고, SSV가 끝내 오지 않은 `claimed` 건수를 운영 SQL로 본다(VOICE_OPERATIONS 7.4) | 실기기에서 광고를 다 본 뒤 SSV가 늦어 평가를 바로 받지 못했다. 사용자 경험을 우선하고 오류는 드물게 감수하기로 사용자가 정했다(DEC-32). D-04·DEC-19의 "앱 신호는 믿지 않는다"를 바꾼 것이다. 앱을 조작하면 광고 없이 하루 최대 3회를 더 받을 수 있지만, 토큰은 무료 횟수를 다 썼을 때만 발급되고 월 예산 상한은 그대로라 Azure 비용은 늘지 않는다. 손해는 그 사용자의 광고 수익이다 | SSV만으로 지급(기다림), 대기 시간만 늘리기 |


## 변경 이력

| 버전 | 날짜 | 내용 |
|---|---|---|
| v1.0 | 2026-12-11 | 초안 |
| v1.1 | 2026-12-11 | 코드베이스 분석 반영. 결정 D-01~D-04, `contents` 기반 설계, 게시 시점 TTS, iOS 포함, 보상형 광고(SSV) 한도 정책, 개인정보·스토어 대응, 테스트·모니터링을 기존 체계에 맞춤 |
| v1.2 | 2026-12-11 | 단일 릴리스(D-05), 녹음 최대 10초(D-06), TTS 여성·남성 2종과 설정 선택(D-07, `content_audios` 테이블로 분리), Azure Korea Central(D-08), `expo-audio` `useAudioStream` 녹음(D-09) |
| v1.3 | 2026-12-11 | 평가 결과 저장·귀속·보관 정책 확정(D-10). `pronunciation_attempts`의 PK·FK 소유권 체인, 사용자 범위 `request_id` 유일성, 변경 불가 트리거 명시. AC-28·29 추가 |
| v1.4 | 2026-12-11 | 일일 한도 2+3회 확정(D-11). 부속 문서 4종 추가(UI 명세, 문구, 음소 가이드, 개인정보·약관 개정안). SSV에서 계정 ID 제거(R-40). 22장 권장 고려 사항 신설 |
| v1.5 | 2026-12-11 | TTS 대상을 문장·핵심 표현·예문 3종으로 확대(D-12). `content_audios`에 `target`·`tts_text` 추가, Storage 경로·트리거·생성 함수·백필·캐시·비용·AC 갱신, 입력 정규화 규칙 추가. R-72~R-77 추가 |
| v1.6 | 2026-12-11 | 녹음 즉시 폐기(D-13)와 App Store·Play 신고 기준 확정, 최초 이용 시 음성 데이터 처리 동의(D-14, PA-10, `speech_consents`, `CONSENT_REQUIRED`) 추가. R-16·R-42·R-44를 결정으로 대체, R-78~R-83 추가 |
| v1.7 | 2026-12-11 | Google TTS 인증을 API 키로 변경(D-15). 시크릿 `GOOGLE_SERVICE_ACCOUNT_JSON` → `GOOGLE_TTS_API_KEY`. R-84 추가 |
| v1.8 | 2026-12-11 | Phase 0 결과 반영: Azure 응답 구조·IPA 기호(6.4), Insertion 미반환, 인식 문장 `Lexical`, TTS MP3 형식. R-85~R-87 추가 |
| v1.19 | 2026-12-18 | 광고 보상 이벤트 직후 앱의 claim으로 평가 횟수를 즉시 지급하고 SSV는 사후 확인으로 변경(R-138, DEC-32). `ad_reward_grants.status`에 `claimed`, `claim_assessment_reward()` 추가 |
| v1.18 | 2026-12-16 | 광고 시청 직후 녹음 화면으로 바로 돌아가고 서버 반영은 뒤에서 최대 30초 확인, 할당량 칩을 무료 평가 소진 안내 문구로 교체(R-137) |
| v1.17 | 2026-12-15 | Play 휴대전화 스크린샷을 Galaxy 스타일 기기 목업과 Android 캡처로 다시 제작(R-136) |
| v1.16 | 2026-12-14 | iOS 발음 평가 보상형 광고 단위 형식 오류(보상형 전면 광고로 생성됨) 수정. iOS·Android 발음 평가 광고 단위 교체와 광고 실패 원인 기록(R-135) |
| v1.15 | 2026-12-13 | 녹음 시작 지연 단축(R-127). 출시 전 점검 반영: iOS Firebase 초기화 복구, 위젯 빌드 번호, 루트 오류 화면, 위젯 브리지 검사(R-128~R-131), 마이크 준비 중 화면(R-132), 방침·약관 반영과 블로그 문서 통일(R-133), 2.0.0 스토어 스크린샷(R-134) |
| v1.14 | 2026-12-13 | 녹음이 멈추는 문제(재생 직후 세션 비활성화)와 업로드 실패(Expo fetch의 FormData) 수정. R-125, R-126 추가 |
| v1.13 | 2026-12-13 | Phase 4 구현 반영: 체크리스트, R-111~R-124 추가. 출시 버전을 2.0.0으로 변경 |
| v1.12 | 2026-12-11 | Phase 3 구현 반영: DB 함수 목록(7.6), 응답 추가 항목(9.3), 체크리스트, 운영 문서(`VOICE_OPERATIONS.md`). 주간 생성 키워드 변형 중복 제외. R-100~R-110 추가 |
| v1.11 | 2026-12-11 | 게시 Discord 알림을 TTS 완료 후로 변경(9.5절, `publish_notified_at`). R-99 추가 |
| v1.10 | 2026-12-11 | Phase 2 구현 반영: 운영 백필 완료, 오디오 모드 적용 시점, 설정 저장소 분리, 캐시 색인, 대체 음성 안내, 오류 사유. R-94~R-98 추가 |
| v1.9 | 2026-12-11 | Phase 1 구현 반영: 시크릿 이름(`TTS_GENERATOR_API_KEY`, `AZURE_SPEECH_API_KEY`), 파일 이름 시도ID, `claim_token`·`claimed_until`, TTS 함수 목록, 열 단위 권한. R-88~R-93 추가 |
