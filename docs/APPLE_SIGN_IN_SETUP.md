# Apple 로그인 설정과 탈퇴 시 토큰 해지

앱은 iOS에서만 Apple 로그인을 제공합니다(`expo-apple-authentication`). Android 로그인 화면에는 Apple 버튼이 없습니다(DEC-33).

로그인은 Apple ID 토큰과 nonce를 Supabase `signInWithIdToken`에 넘기는 방식이라 별도 서버 키가 필요 없습니다. 회원탈퇴 때 Apple 토큰을 해지하는 기능만 Apple 키가 필요합니다(App Store 심사 지침 5.1.1(v)).

## 탈퇴 흐름

1. 설정 → 회원탈퇴하기 → 영구 삭제를 누르면, Apple 계정 사용자에게 Apple 확인 창이 한 번 열립니다.
2. 앱이 일회용 authorization code(5분 유효)를 `delete-account`에 보냅니다. Apple 토큰은 어디에도 저장하지 않습니다.
3. 함수가 code를 Apple 토큰으로 교환합니다. 응답 id_token의 Apple 사용자(`sub`)가 탈퇴할 계정의 Apple identity와 같을 때만 refresh token을 해지합니다.
4. 해지 결과와 관계없이 계정을 삭제합니다. 해지 실패는 로그로만 남깁니다.

Apple 확인 창을 닫으면 탈퇴하지 않습니다. 그 밖의 Apple 오류가 나면 code 없이 탈퇴를 진행합니다. 이전 앱(2.0.2 빌드 14까지)은 code를 보내지 않으므로 이전처럼 삭제만 합니다.

## 1. Apple 키 만들기 (직접 수행)

1. [Apple Developer → Certificates, Identifiers & Profiles → Keys](https://developer.apple.com/account/resources/authkeys/list)에서 `+`를 누릅니다.
2. 이름을 정하고 **Sign in with Apple**을 체크한 뒤 Configure에서 Primary App ID로 `com.dailyenglish.sentences`를 고릅니다.
3. 등록 후 `.p8` 파일을 내려받습니다. 한 번만 받을 수 있습니다. 화면의 **Key ID**를 적어 둡니다.

`.p8` 파일은 저장소에 넣지 않습니다.

## 2. Edge Function 시크릿 (운영 반영 전 확인)

| 이름 | 값 |
| --- | --- |
| `APPLE_SIGN_IN_TEAM_ID` | `GQM6B63P8T` |
| `APPLE_SIGN_IN_KEY_ID` | 1단계의 Key ID |
| `APPLE_SIGN_IN_CLIENT_ID` | `com.dailyenglish.sentences` (앱 번들 ID) |
| `APPLE_SIGN_IN_PRIVATE_KEY` | `.p8` 파일 내용 전체 |

대시보드(Edge Functions → Secrets)에는 `.p8` 내용을 그대로 붙여 넣습니다. CLI로 넣을 때는 줄바꿈을 `\n` 글자로 바꿔 한 줄로 넣습니다. 함수가 두 형식을 모두 읽습니다.

```sh
npx supabase secrets set --project-ref <ref> \
  APPLE_SIGN_IN_TEAM_ID=GQM6B63P8T \
  APPLE_SIGN_IN_KEY_ID=<Key ID> \
  APPLE_SIGN_IN_CLIENT_ID=com.dailyenglish.sentences \
  APPLE_SIGN_IN_PRIVATE_KEY="$(awk 'NF {printf "%s\\n", $0}' AuthKey_<Key ID>.p8)"
```

시크릿이 하나라도 없으면 함수는 해지를 건너뛰고 탈퇴만 처리합니다(`not_configured`).

### 키 확인

시크릿을 넣기 전에, 키로 만든 client secret과 일부러 틀린 code를 `https://appleid.apple.com/auth/token`에 보내 봅니다.

- `invalid_grant`: 키, Key ID, Team ID, Client ID가 맞습니다. code만 틀렸다는 뜻입니다.
- `invalid_client`: 넷 중 하나가 맞지 않습니다.

## 3. 배포 순서

1. 시크릿 설정
2. `npx supabase functions deploy delete-account --project-ref <ref>` (이전 앱과 호환되므로 앱보다 먼저 배포)
3. 새 앱 빌드 배포

운영 반영 기록:

- 2026-12-20: Key ID `HS675DBC2H`
  - 키 확인 결과 `invalid_grant`
  - 시크릿 4개 설정
  - `delete-account` 배포(version 6). 로그인 없는 호출이 401을 받는 것을 확인했습니다.

## 4. 확인

실기기에서 테스트용 Apple 계정으로 로그인한 뒤 탈퇴합니다.

- Apple 확인 창이 뜨고, 확인 후 온보딩으로 돌아가는지
- iPhone 설정 → Apple 계정 → 로그인 및 보안 → Apple로 로그인 목록에서 앱이 사라지는지
- Edge Function 로그에 `{"fn":"delete-account","event":"apple_revoke","outcome":"revoked"}`가 남는지
- 확인 창을 닫으면 "회원탈퇴를 멈췄어요"가 뜨고 계정이 그대로인지

| outcome | 뜻 | 조치 |
| --- | --- | --- |
| `revoked` | 해지 성공 | - |
| `no_code` | 이전 앱, 또는 Apple 확인 오류로 code 없이 탈퇴 | 이전 앱이면 정상 |
| `not_configured` | 시크릿 누락 | 2단계 확인 |
| `exchange_failed` | code 교환 실패(만료·재사용, 키·Key ID·Client ID 불일치) | `apple_revoke_http` 로그의 HTTP 상태와 시크릿 확인 |
| `subject_mismatch` | 기기의 Apple ID가 탈퇴 계정과 다름. 다른 사람의 연결을 해지하지 않도록 건너뜀 | - |
| `revoke_failed` | 해지 요청 실패, 또는 키를 읽지 못함 | 키 내용과 Apple 상태 확인 |

## 참고

- [Revoke tokens (Apple)](https://developer.apple.com/documentation/sign_in_with_apple/revoke_tokens)
- [Generate and validate tokens (Apple)](https://developer.apple.com/documentation/sign_in_with_apple/generate_and_validate_tokens)
- 구현: `supabase/functions/_shared/auth/appleSignIn.ts`, `supabase/functions/delete-account/index.ts`, 테스트 `tests/unit/appleSignInRevoke.test.ts`
