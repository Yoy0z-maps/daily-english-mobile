# CLAUDE.md

이 저장소에서 작업하는 개발자와 AI Agent(Claude Code 등)를 위한 개발 규칙과 작업 지침이다.

**오늘의 문장**은 하루 한 문장 영어 학습 앱이다. Expo(React Native) 앱 + Supabase 백엔드로 구성되고, iOS·Android에서 1.0.5를 운영 중이며, 2.0.0 대규모 업데이트(원어민 음성·발음 평가)를 출시 준비 중이다. 생성형 AI(OpenAI)로 주간 콘텐츠를 만들고 운영자가 검수해 게시하며, 원어민 음성(Google TTS)과 발음 평가(Azure)를 제공한다.

## 먼저 읽을 문서

| 알고 싶은 것 | 문서 |
|---|---|
| 기능, 요구사항, 제약조건, 범위 밖 | [`PRD.md`](PRD.md) |
| 왜 이렇게 만들었는지 | [`DECISION.md`](DECISION.md) |
| 음성 학습 상세(설계, DB, 에러 코드, 인수 테스트, R-번호 결정) | [`docs/PRD_VOICE_LEARNING.md`](docs/PRD_VOICE_LEARNING.md), `docs/voice/*` |
| 콘텐츠 생성·검수·게시 운영 | [`docs/CONTENT_REVIEW_AND_PUBLISH.md`](docs/CONTENT_REVIEW_AND_PUBLISH.md) |
| 음성 운영(시크릿, 설정값, SQL) | [`docs/VOICE_OPERATIONS.md`](docs/VOICE_OPERATIONS.md) |
| 과거 장애 원인 | `docs/diagnostics/` |

## 명령어

```sh
npm run ios | npm run android    # 개발 빌드 실행 (Expo Go 불가)
npm run typecheck                # TypeScript 검사
npm run test:unit                # Jest 단위 테스트
npm run test:integration         # 앱 ↔ Supabase 호출 계약 테스트
npm run test:db                  # pgTAP (Docker + 로컬 Supabase 필요)
npx supabase start && npx supabase db reset --local --no-seed   # 로컬 DB 준비
npm run ios:prepare-ascii        # 한글 경로에서 pod install 실패 시
```

## AI Agent 작업 지침

1. **작업 전에 확인한다.** 관련 코드와 위 문서를 먼저 읽는다. 기존 결정(DECISION.md, 음성은 PRD_VOICE_LEARNING 0장·22장)에 답이 있으면 그것을 따른다.
2. **요청 범위만 구현한다.** PRD의 "범위 밖" 기능이나 요청하지 않은 리팩터링을 하지 않는다.
3. **모호하면 정하고 기록한다.** 정책·비용·개인정보·사용자 경험이 바뀌는 선택은 사용자에게 묻는다. 그 밖의 세부는 합리적인 기본안을 정해 진행하고, 무엇을 왜 정했는지 결과 보고와 DECISION.md에 남긴다.
4. **결정과 변경을 문서에 반영한다.**
   - 새 결정·요구사항 변경 → `DECISION.md`에 항목 추가(배경 → 선택지 → 결정 → 근거 → 영향).
   - 음성 기능 → `docs/PRD_VOICE_LEARNING.md` 22장에 다음 R-번호, 변경 이력 갱신.
   - 기능·실행 방법이 바뀌면 `PRD.md`, `README.md`, 해당 운영 문서도 갱신한다.
   - 장애를 분석했으면 `docs/diagnostics/`에 증상 → 원인 → 수정 → 결과로 남긴다.
5. **검증하고 정직하게 보고한다.** 변경 후 `typecheck`와 관련 테스트를 실행한다. DB를 바꿨으면 `test:db`도 실행한다. 실행하지 못한 검증(실기기 녹음, 위젯, 알림, 광고 SSV 등)은 "확인하지 못했다"고 명시한다.
6. **운영 환경은 확인 후에만 건드린다.** 운영 DB 마이그레이션 적용, 함수 배포, 시크릿 설정, 운영 SQL 실행, 스토어 제출은 사용자 확인을 받은 뒤 한다.
7. **커밋·푸시는 사용자가 요청할 때만 한다.**

## 반드시 지킬 규칙

### 네이티브·빌드
- `ios/`, `android/`는 Expo Prebuild 산출물이며 Git에서 추적하지 않는다. **직접 수정하지 않는다.** 네이티브 변경은 `app.config.js`, `plugins/`(config plugin), `native/`(위젯·브리지 원본)로만 한다.
- config plugin이 생성 코드를 고칠 때 다른 플러그인이 넣은 `@generated` 블록을 지우지 않는다(R-128: Firebase 초기화가 사라진 사례).
- Expo Go로 실행된다고 가정하지 않는다. 네이티브 모듈을 추가하면 새 개발 빌드가 필요하다고 알린다.

### 비밀 정보
- `.env`, `supabase/functions/.env`, `GoogleService-Info.plist`, `google-services.json`, 키스토어·인증서는 커밋하지 않는다.
- OpenAI, Google TTS, Azure 키는 Edge Function Secrets에, Discord Webhook과 cron 시크릿은 Database Vault에 둔다. **외부 API 키를 앱 코드나 `EXPO_PUBLIC_*` 변수에 넣지 않는다.**
- 녹음, 인증 토큰, API 키를 로그에 남기지 않는다.

### 데이터베이스 (Supabase)
- 스키마·함수 변경은 `supabase/migrations/`에 **새 마이그레이션 파일**로 한다(`YYYYMMDDHHMMSS_설명.sql`). 이미 적용된 마이그레이션은 고치지 않는다.
- 새 테이블에는 RLS 정책과 GRANT를 명시한다. 함수는 `security definer`와 `set search_path = ''`를 쓰고, 실행 권한을 `revoke`/`grant`로 명시한다.
- 사용자 ID는 `auth.uid()`(검증된 JWT)에서만 얻는다.
- 핵심 함수 `publish_content_release`, `complete_current_content`, `get_review_queue` 등 복습 함수, 게스트 병합(`import_guest_learning_state`)의 동작을 바꾸지 않는다. 새 기능은 트리거와 신규 함수로 연동한다. 버그 수정으로 본문을 꼭 바꿔야 하면 기존 pgTAP 테스트를 모두 통과시키고 회귀 테스트를 추가한다.
- VOLATILE 함수를 조인 조건이나 행 단위 식 안에서 부르지 않는다. 한 번 조회해 변수에 담는다(DEC-28: statement timeout 사례).
- 서버 변경은 이미 배포된 앱(1.0.5 등 이전 버전)과 호환되어야 한다. 컬럼 삭제·이름 변경보다 추가를 우선한다.
- 한도·예산·음성·모델 값은 `speech_settings` 같은 설정 테이블이나 환경 변수로 관리하고 코드에 하드코딩하지 않는다.

### Edge Functions
- 사용자용 함수는 `verify_jwt = true`, 관리용(cron·트리거 호출) 함수는 `verify_jwt = false` + `x-cron-secret` 헤더 검사, 외부 콜백(`admob-reward-callback`)은 `verify_jwt = false` + 서명 검증으로 보호한다. 설정은 `supabase/config.toml`에 함수별로 둔다.
- 공용 로직은 `supabase/functions/_shared/`에 둔다. 앱과 함께 쓰는 순수 모듈(예: `_shared/pronunciation/phonemeGuide.ts`)에는 Deno 전용 코드를 넣지 않는다.
- 비동기 외부 호출은 pg_net, 스케줄은 pg_cron, 운영 알림은 `enqueue_discord_content_notification()`을 재사용한다.
- 과금되는 외부 API는 함수 안에서 자동 재시도하지 않는다. 재요청은 같은 `request_id`(멱등 키)로 받아 저장된 결과를 돌려준다.
- 음성 기능(TTS·평가)의 실패가 콘텐츠 게시와 학습을 실패시키지 않게 한다.

### 앱
- 학습 규칙을 바꾸면 **서버 SQL과 게스트용 `src/learning/localLearning.ts`를 함께** 바꾸고 양쪽 테스트를 갱신한다.
- 위젯 데이터 형식을 바꾸면 iOS(`native/ios`)와 Android(`native/android`)를 함께 바꾸고 `tests/unit/widgetPayload.test.ts`를 갱신한다.
- `EnglishExpression.id`는 `content_index`다. 의미를 바꾸지 않는다. DB의 `contents.id`가 필요하면 따로 조회한다.
- 클라이언트의 `isPremium`, `isAdminMode`는 화면 표시에만 쓰고 서버 판단 근거로 보내지 않는다.
- 서버 데이터 변경은 낙관적 업데이트로 즉시 반영하고, 실패하면 원복하고 토스트로 알린다.
- 녹음 파일은 결과를 받는 즉시 지운다. 녹음을 기기·서버 어디에도 보관하지 않는다(D-13).
- 업로드 `FormData`에는 `expo-file-system`의 `File` 객체를 넣는다. `{ uri, name, type }` 형식은 Expo `fetch`가 지원하지 않는다(R-126).
- 오디오 재생 직후 녹음 세션 순서는 R-125·R-127을 확인하고 바꾼다.

### 생성형 AI 콘텐츠
- 생성 콘텐츠는 `reviewing`으로만 저장한다. **사람 검수 없이 자동 게시하는 경로를 만들지 않는다.**
- 품질 규칙은 프롬프트(예방)와 코드 검증(차단)에 함께 둔다(DEC-08, DEC-26).
- 키워드 중복 비교는 `_shared/content/keywordKey.ts`를 쓴다.
- 학습자용 설명 필드는 한국어여야 한다. 14세 이상에게 부적절한 표현을 금지한다.
- 모델 이름은 환경 변수(`OPENAI_GENERATION_MODEL`, `OPENAI_EMBEDDING_MODEL`)로 관리한다.
- 음성 기능(발음 피드백 등)에는 LLM을 쓰지 않는다. 바꾸려면 PRD를 먼저 개정한다.

### 개인정보·분석
- Firebase Analytics 이벤트에 계정 ID, 이메일, 문장 원문, 녹음 관련 원시 값을 넣지 않는다. 필요하면 구간값을 쓴다.
- 처리하는 개인정보가 바뀌면 `src/legal/documents.ts`(앱 방침·약관)를 고치고, 블로그 문서와 스토어 신고도 함께 바꿔야 한다고 알린다(DEC-30).

## 코드 스타일

- TypeScript `strict`. 경로 별칭 `@/` = `src/`.
- 작은따옴표, 세미콜론, 2칸 들여쓰기. 주변 코드의 스타일을 따른다.
- 화면은 `app/`(Expo Router), 로직은 `src/<기능>/`에 둔다. 음성 관련은 `src/speech/`.
- WAV 인코딩, 다운샘플링, 피드백 규칙, 캐시 같은 순수 로직은 함수로 분리하고 단위 테스트를 쓴다.
- 주석에는 "왜"를 쓰고, 근거가 되는 결정 ID나 PRD 절을 붙인다. 예: `// ... (PRD 5.10)`, `// R-127`.
- 앱 문구는 한국어 해요체, 이모지 없음, 사용자를 탓하지 않는 표현. 음성 기능 문구는 `docs/voice/COPY.md`를 따른다.

## 커밋 메시지

```text
<type>: <한국어 요약> (관련 결정 ID)

- 무엇을 왜 바꿨는지
- 검증 결과 (실행한 테스트, 측정값)
```

- type: `feat`, `fix`, `docs`, `chore`, `refactor`, `test`, `build`, `style`
- 예: `fix: 학습 데이터 동기화가 statement timeout으로 실패하는 문제 수정`, `docs: 방침·약관 반영 현황과 블로그 문서 통일 결정 기록 (R-133)`

## 테스트 기준

| 변경 | 실행할 테스트 |
|---|---|
| 학습·복습·스트릭 규칙 | `test:unit`, `test:db` |
| 앱 ↔ Supabase 호출 형태(RPC 이름, 인자, 응답) | `test:integration` |
| 마이그레이션, RLS, DB 함수 | `test:db` (기존 `publish_content_release` 테스트 포함) |
| 음성(PCM, WAV, 피드백, SSV, 캐시) | `test:unit` |
| config plugin | `test:unit` (`sceneLifecycle`, `podDeploymentTarget` 등) |
| 녹음, 위젯, 알림, 광고 보상 | 자동 테스트 범위 밖. 실기기 확인이 필요하다고 보고 |

## 알려진 함정

- 프로젝트 경로에 한글이 있으면 iOS `pod install`이 실패한다 → `npm run ios:prepare-ascii`.
- Android 빌드는 JDK 17을 쓴다.
- iOS 27 SDK부터 UIScene 라이프사이클이 필수다. SceneDelegate는 `plugins/withSceneLifecycle.js`가 유지한다.
- `expo-audio`는 재생 `pause()` 0.1초 뒤 오디오 세션을 비활성화해, 직후 시작한 녹음을 끌 수 있다(R-125).
- Supabase RPC는 statement timeout(8초)이 있다. 콘텐츠 수에 비례해 느려지는 쿼리를 만들지 않는다.
- 개발 빌드는 Google 테스트 광고 단위를 써서 AdMob SSV 콜백이 오지 않는다. 광고 보상은 릴리스 빌드에서만 확인된다.
