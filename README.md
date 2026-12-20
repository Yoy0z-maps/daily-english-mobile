# 오늘의 문장 (Daily English Sentence)

하루 한 문장으로 실제 회화 표현을 익히는 영어 학습 앱입니다. 매주 생성형 AI가 학습 콘텐츠를 만들고 운영자가 검수해 게시하며, 사용자는 문장을 읽고, 원어민 AI 음성으로 듣고, 직접 말해 AI 발음 평가를 받습니다.

| 문서                       | 내용                                                         |
| -------------------------- | ------------------------------------------------------------ |
| [PRD.md](PRD.md)           | 프로젝트 목적, 주요 기능, 요구사항, 제약조건, 향후 개선 사항 |
| [DECISION.md](DECISION.md) | 모호한 요구사항, 요구사항 변경, 의사결정과 근거              |
| [CLAUDE.md](CLAUDE.md)     | 개발 규칙과 AI Agent 작업 지침                               |
| [docs/](docs/)             | 음성 학습 상세 PRD, 운영 매뉴얼, 장애 분석 기록              |

## 주요 기능

**학습**

- **오늘의 문장**: 사용자 시간대 기준 하루 1문장. 문장, 한국어 뜻, 핵심 표현, 예문, 레벨(CEFR A2~C1), 카테고리(Daily·Business·Travel·Developer·OPIc)
- **표현 상세**: 사용 상황, 추가 예문, Speaking tip(어조), AI 설명
- **학습 완료와 스트릭**: 현재·최장 스트릭, 누적 학습 수
- **저장**: 문장 저장과 사용자 카테고리 분류
- **복습 퀴즈와 오답노트**: 완료한 표현 중 최대 5문제, 틀린 문제를 먼저 출제하고 2회 연속 맞히면 숙달 처리

**음성 학습 (2.0.0 신규)**

- **원어민 AI 음성**: 문장·핵심 표현·예문을 여성·남성 음성으로 듣기, 재생 속도 0.75x~1.25x
- **AI 발음 평가**: 최대 10초 녹음 → 종합·정확도·유창성·완성도 점수, 단어별·음소별(IPA) 결과, 한국어 교정 피드백
- **이용 한도**: 하루 2회 + 보상형 광고 시청 시 최대 3회 추가

**재방문 유도**

- **홈·잠금 화면 위젯**: iOS(WidgetKit)와 Android에서 오늘의 문장 표시, 날짜가 바뀌면 자동 갱신
- **학습 알림**: 학습하지 않은 날 저녁 8시에 로컬 알림
- **딥링크**: `dailyenglish:///home`, `dailyenglish:///expression/{id}`

**계정**

- Apple(iOS)·Google·카카오 로그인, 또는 로그인 없이 시작(기기 저장 모드). 로그인하면 기기 기록을 계정으로 병합
- 회원탈퇴 시 학습·평가 기록 삭제. Apple 로그인 계정은 Apple 토큰도 해지

**콘텐츠 운영 (관리자)**

- 매주 월요일 OpenAI로 후보 생성 → 중복·품질 필터 → 8개 검수 대기 → 운영자 승인 후 게시
- 게시하면 원어민 음성 자동 생성, Discord로 생성·게시·장애 알림

## 기술 스택

| 영역      | 기술                                                                                                |
| --------- | --------------------------------------------------------------------------------------------------- |
| 앱        | Expo SDK 56, React Native 0.85, React 19, TypeScript, Expo Router                                   |
| 상태 관리 | Zustand + AsyncStorage persist                                                                      |
| 백엔드    | Supabase — PostgreSQL(RLS), Auth, Edge Functions(Deno), Storage, pg_cron, pg_net, Vault             |
| 인증      | Supabase Auth (Apple, Google, 카카오)                                                               |
| 생성형 AI | OpenAI Responses API (Structured Outputs), `text-embedding-3-small` 임베딩으로 중복 판정            |
| 음성      | Google Cloud Text-to-Speech, Azure AI Speech Pronunciation Assessment (Korea Central), `expo-audio` |
| 위젯      | iOS WidgetKit(SwiftUI, App Group), Android AppWidget(Kotlin)                                        |
| 광고·분석 | Google AdMob (배너, 보상형 + 서버 측 확인 SSV), Firebase Analytics                                  |
| 알림      | Expo Notifications (로컬 예약), Discord Webhook (운영 알림)                                         |
| 테스트    | Jest, React Native Testing Library, pgTAP                                                           |

## 아키텍처

```text
앱 (Expo) ── supabase-js ──▶ Supabase
                               ├ PostgreSQL: 학습 정책 함수(RPC), RLS, 트리거
                               ├ Edge Functions
                               │   generate-weekly-content   OpenAI로 주간 콘텐츠 생성
                               │   generate-content-audio    Google TTS로 음성 생성
                               │   backfill-content-audios   누락 음성 일일 복구
                               │   assess-pronunciation      Azure 발음 평가
                               │   admob-reward-callback     광고 보상 서버 검증
                               │   delete-account            회원탈퇴
                               ├ pg_cron: 주간 생성(월 03:10 KST), 음성 백필(매일 04:30 KST)
                               └ Storage: 원어민 음성 MP3
```

로그인 사용자의 학습 기록은 서버가 기준입니다. 날짜·스트릭·복습 규칙은 DB 함수에서 처리하고, 외부 AI API 키는 Edge Function에만 있습니다. 자세한 구조는 [PRD.md 6장](PRD.md#6-시스템-구성)을 참고하세요.

## 폴더 구조

```text
app/                 Expo Router 화면 (탭: 홈·저장·설정, 표현 상세, 말하기, 복습, 오답노트, 로그인, 온보딩)
src/
  auth/              소셜 로그인, 세션
  content/           게시 콘텐츠 조회
  learning/          게스트 학습 규칙, 복습 문항
  sync/              서버 동기화, 낙관적 업데이트
  speech/            음성 재생·캐시, 녹음(PCM→WAV), 발음 평가, 동의
  widget/            위젯 데이터 저장·갱신
  ads/ analytics/ notifications/ legal/ store/ theme/ ui/
native/              iOS·Android 위젯과 브리지 원본 소스
plugins/             Expo config plugin (위젯 타깃, SceneDelegate, Pod 설정, Android 릴리스 서명)
supabase/
  migrations/        DB 스키마·정책 함수
  functions/         Edge Functions (_shared: TTS·Azure·피드백·SSV 공용 모듈)
  tests/             pgTAP 테스트, 동시성 확인 스크립트
tests/               Jest 단위·통합 테스트
scripts/             iOS 빌드 보조, 음성 PoC, 데이터 수정 SQL
docs/                상세 PRD, 운영 매뉴얼, 장애 분석
```

## 설치 및 실행

### 요구 사항

- Node.js, npm
- iOS: Xcode, CocoaPods / Android: Android Studio, **JDK 17**
- DB 테스트: Docker (로컬 Supabase)

### 1. 설치

```sh
git clone https://github.com/Yoy0z-maps/daily-english-mobile.git
cd daily-english-mobile
npm install
npx expo install --fix
```

### 2. 환경 변수

`.env.example`을 복사해 `.env`를 만들고 값을 채웁니다.

```sh
cp .env.example .env
```

| 변수                                                                   | 설명                                                                     |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `EXPO_PUBLIC_SUPABASE_URL`                                             | Supabase 프로젝트 URL                                                    |
| `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY`                                 | Supabase publishable(anon) 키                                            |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` | Google 로그인 OAuth 클라이언트 ([설정 방법](docs/GOOGLE_LOGIN_SETUP.md)) |
| `FIREBASE_IOS_CONFIG`, `FIREBASE_ANDROID_CONFIG`                       | Firebase 설정 파일 경로. 파일이 없으면 Analytics 없이 빌드됩니다         |
| `EXPO_PUBLIC_ANALYTICS_DEBUG`                                          | 개발 빌드에서 Firebase DebugView 확인용                                  |
| `EXPO_PUBLIC_ADMOB_*` (선택)                                           | 광고 단위 ID 덮어쓰기. 기본값은 코드에 있는 운영 ID                      |

`.env`, `GoogleService-Info.plist`, `google-services.json`, 서명 키는 Git에 올리지 않습니다.

### 3. 앱 실행

AdMob·위젯 등 네이티브 모듈이 있어 **Expo Go에서는 실행되지 않습니다.** 개발 빌드로 실행합니다.

```sh
npm run ios       # iOS 개발 빌드 실행
npm run android   # Android 개발 빌드 실행
```

`ios/`, `android/`는 Expo Prebuild가 만드는 산출물이라 Git에서 추적하지 않습니다. 처음 받았거나 `app.config.js`·`plugins/`를 바꿨다면 `npx expo prebuild`로 다시 생성하세요.

개발 빌드에서는 Google 테스트 광고가 표시됩니다.

#### Android 릴리스 서명

`plugins/withAndroidReleaseSigning.js`가 prebuild 때 `android/app/build.gradle`에 릴리스 서명 설정을 넣습니다. 프로젝트 루트에 `keystore.properties`(`storeFile`, `storePassword`, `keyAlias`, `keyPassword`)와 키스토어(`*.jks`)를 두면 `./gradlew bundleRelease`가 바로 업로드 키로 서명합니다. `storeFile`은 절대 경로, `keystore.properties` 기준 상대 경로, 또는 파일 이름만 맞아도 됩니다. 두 파일이 없으면 debug 키로 서명하지 않고 릴리스 빌드를 멈춥니다. 디버그 빌드는 영향이 없습니다.

#### 한글 경로에서 iOS 빌드가 실패할 때

프로젝트 경로에 한글이 있으면 `pod install`이 `React-Core-prebuilt` / `Missing required attribute source` 오류로 실패할 수 있습니다. ASCII 경로 복사본을 만들어 빌드합니다.

```sh
npm run ios:prepare-ascii
```

그다음 Xcode에서 `/private/tmp/dailyenglish-ios-build/ios/app.xcworkspace`를 엽니다. 위젯 타깃 연결은 [docs/IOS_WIDGET_SETUP.md](docs/IOS_WIDGET_SETUP.md)를 참고하세요.

### 4. 백엔드 (Supabase)

```sh
npx supabase start                         # 로컬 Supabase (Docker)
npx supabase db reset --local --no-seed    # 마이그레이션 적용
npx supabase functions serve               # Edge Functions 로컬 실행
```

Edge Function 시크릿은 `supabase/functions/.env.example`을 참고해 `supabase/functions/.env`(로컬) 또는 `npx supabase secrets set`(운영)으로 넣습니다. OpenAI, Google TTS, Azure, AdMob SSV, Apple 로그인 키가 필요한 기능만 해당 키가 있어야 동작합니다.

운영 배포 순서와 Vault 시크릿은 아래 운영 문서를 따릅니다.

## 테스트

```sh
npm run typecheck          # TypeScript 정적 검사
npm run test:unit          # 단위 테스트 (학습·복습 규칙, PCM·WAV, 피드백, SSV, 위젯 등)
npm run test:integration   # 앱 ↔ Supabase 호출 계약 테스트
npm run test:db            # 로컬 Supabase pgTAP 테스트 (Docker 필요)
npm run test:coverage      # 커버리지 리포트
```

## 주요 정책

- **학습 기록**: 로그인 사용자의 학습 완료, 스트릭, 저장, 복습, 오답 상태는 Supabase가 기준입니다. 앱은 학습 기록과 콘텐츠를 영구 저장하지 않으며 인터넷 연결이 필요합니다. 게스트는 기록을 기기에만 저장합니다.
- **음성 캐시**: 원어민 음성 파일은 공용 정적 리소스라 예외로 기기에 최대 30MB까지 보관하고, 넘으면 오래 쓰지 않은 파일부터 지웁니다.
- **녹음**: 발음 평가 녹음은 평가 직후 폐기하며 서버·Azure 어디에도 저장하지 않습니다. 처음 이용할 때 동의를 받습니다.
- **연령·광고**: 만 14세 이상만 이용할 수 있고 생년월일은 받지 않습니다. 모든 광고 요청에 미성년자 보호 설정을 적용하고 광고 등급은 최대 PG로 제한합니다. iOS ATT 권한은 요청하지 않고, 미성년 처리 신호를 쓰는 동안 UMP 동의 양식도 조회하지 않습니다. 성인 대상 개인 맞춤 광고를 도입하려면 [docs/ADMOB_RELEASE_CHECKLIST.md](docs/ADMOB_RELEASE_CHECKLIST.md)의 절차를 먼저 따릅니다.

### Google AdMob 광고 단위

배포 빌드는 아래 운영 광고 단위를 쓰고, `ADMOB_*`·`EXPO_PUBLIC_ADMOB_*` 환경 변수로 덮어쓸 수 있습니다. 앱 ID를 바꾸면 `npx expo prebuild` 후 다시 빌드해야 합니다.

| 플랫폼  | 앱 ID                                    | 배너           | 보상형 (복습)  | 보상형 (발음 평가, SSV) |
| ------- | ---------------------------------------- | -------------- | -------------- | ----------------------- |
| Android | `ca-app-pub-3780332868290454~6325666938` | `…/6054204198` | `…/4748715599` | `…/3774392658`          |
| iOS     | `ca-app-pub-3780332868290454~1675975485` | `…/2306530874` | `…/2314123942` | `…/5243562002`          |

광고 단위 ID의 앞부분은 `ca-app-pub-3780332868290454`입니다.

## 운영 문서

| 문서                                                                                                         | 내용                                                        |
| ------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------- |
| [docs/PRD_VOICE_LEARNING.md](docs/PRD_VOICE_LEARNING.md)                                                     | 음성 학습 상세 PRD (설계, DB, 인수 테스트, 결정 R-01~R-133) |
| [docs/CONTENT_REVIEW_AND_PUBLISH.md](docs/CONTENT_REVIEW_AND_PUBLISH.md)                                     | 주간 콘텐츠 검수·승인·게시, Discord 알림 설정               |
| [supabase/functions/generate-weekly-content/README.md](supabase/functions/generate-weekly-content/README.md) | 주간 생성 함수 시크릿·cron·수동 실행                        |
| [docs/VOICE_OPERATIONS.md](docs/VOICE_OPERATIONS.md)                                                         | TTS·발음 평가 시크릿, 배포 순서, 설정값, 운영 SQL           |
| [docs/GOOGLE_LOGIN_SETUP.md](docs/GOOGLE_LOGIN_SETUP.md)                                                     | Google 로그인 설정                                          |
| [docs/APPLE_SIGN_IN_SETUP.md](docs/APPLE_SIGN_IN_SETUP.md)                                                   | Apple 로그인과 탈퇴 시 토큰 해지 설정                       |
| [docs/ADMOB_RELEASE_CHECKLIST.md](docs/ADMOB_RELEASE_CHECKLIST.md)                                           | AdMob 심사·광고 게재 확인                                   |
| [docs/IOS_WIDGET_SETUP.md](docs/IOS_WIDGET_SETUP.md), [docs/android-widget.md](docs/android-widget.md)       | 위젯 설정                                                   |
| [docs/STUDY_REMINDERS.md](docs/STUDY_REMINDERS.md)                                                           | 학습 알림 동작과 실기기 확인                                |
| [docs/firebase-analytics.md](docs/firebase-analytics.md)                                                     | 분석 지표 확인 방법                                         |
| [docs/diagnostics/](docs/diagnostics/)                                                                       | 장애 원인 분석 기록                                         |

## 향후 개선 사항

자세한 내용과 이유는 [PRD.md 10장](PRD.md#10-향후-개선-사항)에 있습니다.

- **단기**: 반려 항목 보충 생성, 오류 수집 도구(Crashlytics/Sentry), 생성 콘텐츠 LLM 자동 검수 보조
- **중기**: 발음 평가 기록·취약점 복습, 프리미엄 구독 연동, 원격 푸시, 관리자 웹
- **장기**: Airflow 기반 생성형 AI 워크플로우 관리(도입 조건 정리), 운율·자유 발화 평가, LLM 코칭, 개인화 추천
