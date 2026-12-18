# 음성 학습 문구 모음

- 기준 문서: [`../PRD_VOICE_LEARNING.md`](../PRD_VOICE_LEARNING.md) v1.6, [`UI_SPEC.md`](UI_SPEC.md)
- 앱 문구는 `src/speech/copy.ts`에 상수로 두고 아래 키로 참조한다.
- 서버가 만드는 피드백 문구(6장)는 `supabase/functions/_shared/pronunciation/`에 둔다.
- `{n}`, `{word}` 같은 중괄호는 치환 값이다.
- `[R-xx]`는 임의로 정한 항목이다(PRD 22장).

## 1. 원칙 [R-21]

- 기존 앱처럼 해요체를 쓰고, 이모지는 쓰지 않는다.
- 사용자를 탓하지 않는다. "틀렸어요" 대신 "다시 연습해 보세요"처럼 쓴다.
- 횟수는 숫자 + "회"로 쓴다. 예: "오늘 2회 남음"
- 점수는 정수 + "점"으로 쓴다.

---

## 2. 원어민 음성 듣기

| 키 | 문구 |
|---|---|
| `listen.play` | 원어민 발음 듣기 |
| `listen.stop` | 정지 |
| `listen.loading` | 불러오는 중 |
| `listen.retry` | 다시 시도 |
| `listen.unavailable` | 음성 준비 중 |
| `listen.voice_suffix` | {label} · {voice} |
| `listen.voice.female` | 여성 |
| `listen.voice.male` | 남성 |
| `listen.error_toast` | 음성을 재생하지 못했어요. 다시 시도해 주세요. |
| `listen.fallback_toast` | 선택한 음성이 준비 중이라 {voice} 음성으로 들려드려요. |

---

## 3. 표현 상세 카드

| 키 | 문구 |
|---|---|
| `detail.kicker` | Listen & Speak |
| `detail.title` | 듣고 따라 말해보기 |
| `detail.speak_cta` | 직접 말해보기 |
| `detail.guest_hint` | 발음 평가는 로그인 후 이용할 수 있어요 |
| `detail.unavailable_hint` | 지금은 발음 평가를 이용할 수 없어요 |
| `quota.remaining_short` | 오늘 {n}회 평가할 수 있어요 |

---

## 4. 말하기 화면

### 4.1 화면·공통

| 키 | 문구 |
|---|---|
| `speaking.screen_title` | 말하기 연습 |
| `quota.exhausted_note` | 오늘 기회를 다 소진했어요. 광고 시청을 통해 계속 진행할 수 있어요. |

`quota.exhausted_note`는 화면 맨 아래 회색 글씨로, 무료 평가를 다 쓰고 광고 보상이 남아 있을 때만 보인다. 한도 카드와 광고·반영 대기 화면에서는 숨긴다(R-137). 예전 할당량 칩(`quota.chip`, `quota.chip_reward`)은 없앴다.

### 4.2 게스트

| 키 | 문구 |
|---|---|
| `guest.title` | 발음 평가는 로그인 후 이용할 수 있어요 |
| `guest.body` | 로그인하면 내 발음을 점수와 함께 확인하고, 학습 기록도 안전하게 보관돼요. 원어민 발음 듣기는 지금도 이용할 수 있어요. |
| `guest.cta` | 로그인하기 |

### 4.3 음성 데이터 처리 동의 (D-14) [R-82]

동의 안내 카드:

| 키 | 문구 |
|---|---|
| `consent.card_title` | 발음 평가를 시작하기 전에 확인해 주세요 |
| `consent.updated_title` | 음성 데이터 처리 안내가 바뀌었어요 |
| `consent.card_body` | 발음을 평가하려면 녹음한 목소리를 분석해야 해요. 음성은 평가에만 쓰고 바로 폐기돼요. |
| `consent.card_cta` | 내용 확인하고 동의하기 |

동의 시트 (필수 고지 항목. 법률 검토 대상, Q-07):

| 키 | 문구 |
|---|---|
| `consent.sheet_title` | 음성 데이터 처리 안내 |
| `consent.sheet_intro` | 발음 평가를 위해 아래와 같이 음성을 처리해요. 내용을 확인하고 동의해 주세요. |
| `consent.purpose_label` / `consent.purpose` | 이용 목적 / 영어 문장 발음 평가와 교정 피드백 제공 |
| `consent.data_label` / `consent.data` | 처리 항목 / 발음 평가를 할 때 녹음한 음성 |
| `consent.retention_label` / `consent.retention` | 보유 기간 / 평가를 처리하는 동안에만 이용하고, 피드백을 만든 즉시 폐기해요. 운영자 서버와 발음 평가 사업자 어디에도 저장하지 않아요. |
| `consent.result_label` / `consent.result` | 저장되는 정보 / 평가 결과(점수, 인식된 문장, 단어·발음별 결과)는 내 계정에 저장되고, 회원탈퇴 시 삭제돼요. |
| `consent.processor_label` / `consent.processor` | 처리 위탁 / Microsoft Corporation(Azure AI Speech). 대한민국 리전에서 처리해요. |
| `consent.refuse_label` / `consent.refuse` | 동의 거부 / 동의하지 않아도 돼요. 이 경우 발음 평가만 이용할 수 없고, 원어민 발음 듣기 등 다른 기능은 그대로 이용할 수 있어요. |
| `consent.revoke_note` | 동의는 설정 > Account의 '음성 데이터 처리 동의'에서 언제든 철회할 수 있어요. |
| `consent.privacy_link` | 개인정보처리방침 전문 보기 |
| `consent.agree` | 동의하고 시작하기 |
| `consent.decline` | 동의하지 않음 |
| `consent.save_failed` | 동의를 저장하지 못했어요. 다시 시도해 주세요. |

### 4.4 마이크 권한

| 키 | 문구 |
|---|---|
| `permission.denied_title` | 마이크 권한이 필요해요 |
| `permission.denied_body` | 발음을 녹음하려면 설정에서 마이크 접근을 허용해 주세요. |
| `permission.open_settings` | 설정 열기 |
| `permission.ios_usage` (`NSMicrophoneUsageDescription`) | 영어 문장을 직접 발음하고 발음 평가를 받기 위해 마이크를 사용합니다. |

### 4.5 녹음

| 키 | 문구 |
|---|---|
| `record.idle_hint` | 버튼을 누르고 문장을 소리 내어 읽어 주세요 |
| `record.idle_sub` | 최대 10초까지 녹음돼요 |
| `record.remaining` | {n}초 남음 |
| `record.preparing` | 마이크 준비 중 |
| `record.stop` | 정지 |
| `record.cancel` | 녹음 취소 |
| `record.play_mine` | 내 녹음 듣기 |
| `record.discard_hint` | 평가가 끝나면 녹음은 바로 삭제돼요. |
| `record.redo` | 다시 녹음 |
| `record.submit` | 발음 평가 받기 |
| `record.auto_stopped` | 10초가 지나 녹음을 마쳤어요 |
| `record.too_short` | 녹음이 너무 짧아요. 문장 전체를 읽어 주세요. |
| `record.silent` | 목소리가 들리지 않았어요. 마이크 가까이에서 다시 녹음해 주세요. |
| `record.mic_busy` | 다른 앱이 마이크를 사용 중이에요. 잠시 후 다시 시도해 주세요. |
| `record.failed` | 녹음을 시작하지 못했어요. 다시 시도해 주세요. |

### 4.6 분석

| 키 | 문구 |
|---|---|
| `analyze.progress` | 발음을 분석하고 있어요 |
| `analyze.leave_title` | 분석이 진행 중이에요 |
| `analyze.leave_body` | 지금 나가면 이번 결과를 볼 수 없고 평가 횟수는 차감돼요. 나갈까요? |
| `analyze.leave_confirm` | 나가기 |
| `analyze.leave_cancel` | 계속 기다리기 |

---

## 5. 오류 코드별 문구

`assess-pronunciation` 응답의 `error.code`를 다음 문구로 바꿔 보여준다. 서버의 `message`는 표시하지 않는다.

| code | 키 | 문구 | 버튼 |
|---|---|---|---|
| `AUTH_REQUIRED` | `error.auth` | 로그인이 만료되었어요. 다시 로그인해 주세요. | 로그인하기 |
| `CONSENT_REQUIRED` | — | 동의 안내 카드로 전환(4.3절) | — |
| `FEATURE_DISABLED` | `error.disabled` | 지금은 발음 평가를 잠시 이용할 수 없어요. 잠시 후 다시 시도해 주세요. | 닫기 |
| `INVALID_AUDIO` | `error.invalid_audio` | 녹음 파일에 문제가 있어요. 다시 녹음해 주세요. | 다시 녹음 |
| `AUDIO_TOO_SHORT` | `error.too_short` | 녹음이 너무 짧아요. 문장 전체를 읽어 주세요. | 다시 녹음 |
| `AUDIO_TOO_LONG` | `error.too_long` | 녹음이 10초를 넘었어요. 다시 녹음해 주세요. | 다시 녹음 |
| `SILENT_AUDIO` | `error.silent` | 목소리가 들리지 않았어요. 마이크 가까이에서 다시 녹음해 주세요. | 다시 녹음 |
| `CONTENT_NOT_FOUND` | `error.content` | 이 문장은 지금 평가할 수 없어요. | 닫기 |
| `REQUEST_IN_PROGRESS` | `error.in_progress` | 이전 평가를 처리하고 있어요. 잠시만 기다려 주세요. | (자동 재시도 1회) |
| `DAILY_LIMIT_REACHED` | — | 한도 카드로 전환(7장) | — |
| `CALL_LIMIT_REACHED` | — | 한도 카드로 전환(7장) | — |
| `MONTHLY_BUDGET_EXHAUSTED` | — | 한도 카드로 전환(7장) | — |
| `NO_SPEECH_DETECTED` | `error.no_speech` | 말한 내용을 알아듣지 못했어요. 이번 시도는 횟수에서 빠지지 않아요. 또박또박 다시 읽어 주세요. | 다시 녹음 |
| `RATE_LIMITED` | `error.rate_limited` | 요청이 많아 잠시 기다려야 해요. 조금 뒤에 다시 시도해 주세요. | 다시 시도 |
| `UPSTREAM_TIMEOUT` | `error.timeout` | 분석이 늦어지고 있어요. 다시 시도해 주세요. | 다시 시도 |
| `UPSTREAM_ERROR` | `error.upstream` | 발음을 분석하지 못했어요. 잠시 후 다시 시도해 주세요. | 다시 시도 |
| 네트워크 오류 | `error.network` | 인터넷 연결을 확인하고 다시 시도해 주세요. | 다시 시도 |
| `INVALID_REQUEST`, `INTERNAL_ERROR`, 알 수 없음 | `error.unknown` | 문제가 생겼어요. 잠시 후 다시 시도해 주세요. | 다시 시도 |

"다시 시도"는 같은 `request_id`로 보낸다. "다시 녹음"은 새 녹음과 새 `request_id`를 쓴다.

---

## 6. 피드백 규칙과 문구 (서버)

### 6.1 요약 문구 구성 [R-27]

`feedback.summary`는 다음 순서로 최대 두 문장이다.

1. 완성도가 50 미만이면 `feedback.off_script`만 쓰고 끝낸다 [R-23]. 이때 연습 단어·빠뜨린 단어도 비운다 [R-104].
2. 그 외에는 종합 점수 구간 문구(6.2절)를 쓴다.
3. 정확도, 유창성, 완성도 중 80 미만인 항목이 있으면 그중 가장 낮은 항목의 문구(6.3절)를 덧붙인다 [R-22].
   - 동점이면 완성도 > 정확도 > 유창성 순으로 고른다.
   - 종합 점수가 90 이상이면 덧붙이지 않는다.

### 6.2 종합 점수 구간 (PRD 6.2절)

| 키 | 점수 | 문구 |
|---|---|---|
| `feedback.band.excellent` | 90~100 | 매우 자연스럽고 정확한 발음이에요! |
| `feedback.band.good` | 80~89 | 전반적으로 잘 발음했어요. 일부 단어를 다시 확인해 보세요. |
| `feedback.band.fair` | 60~79 | 개선이 필요한 단어를 집중적으로 연습해 보세요. |
| `feedback.band.poor` | 0~59 | 원어민 음성을 0.75배속으로 천천히 듣고 다시 따라 해보세요. |
| `feedback.band.none` | 점수 없음 | 이번에는 점수를 매기기 어려웠어요. 다시 녹음해 주세요. |

### 6.3 세부 항목 [R-22]

| 키 | 대상 | 문구 |
|---|---|---|
| `feedback.dim.accuracy` | 정확도 | 단어의 소리를 정확하게 내는 연습이 필요해요. 빨간색·주황색 단어를 원어민 음성과 비교해 보세요. |
| `feedback.dim.fluency` | 유창성 | 중간에 멈추거나 끊기는 부분이 있었어요. 문장을 한 호흡에 자연스럽게 이어서 말해 보세요. |
| `feedback.dim.completeness` | 완성도 | 빠뜨린 단어가 있었어요. 회색으로 표시된 단어까지 모두 읽어 보세요. |
| `feedback.off_script` | 완성도 < 50 | 화면의 문장과 다르게 말한 것 같아요. 문장을 그대로 읽어 주세요. |

### 6.4 단어 오류 유형 (PRD 6.3절)

| 키 | Error Type | 문구 |
|---|---|---|
| `feedback.word.none_low` | None, 정확도 80 미만 | 조금 더 또렷하게 발음해 보세요. |
| `feedback.word.mispronunciation` | Mispronunciation | 해당 단어의 발음을 다시 연습해 보세요. |
| `feedback.word.omission` | Omission | 기준 문장에서 해당 단어를 빠뜨렸어요. |
| `feedback.word.insertion` | Insertion | 기준 문장에 없는 단어를 발음했어요. |
| `feedback.word.unknown` | 그 외 | 해당 발음을 정확하게 평가하기 어려워요. |

### 6.5 연습 단어 선정 [R-24]

- 대상은 `Mispronunciation`이거나 정확도가 80 미만인 단어다(`Omission`, `Insertion` 제외).
- 정확도 낮은 순으로 최대 3개를 고른다. 동점이면 문장 앞쪽 단어를 먼저 고른다.
- `Omission` 단어는 연습 카드 대신 "빠뜨린 단어: good, idea" 한 줄로 보여준다.
- `Insertion` 단어는 "추가로 말한 단어" 칩으로 보여준다.
- 대상이 없고 종합 점수가 80 이상이면 연습 카드 영역에 `feedback.no_focus`를 표시한다.

| 키 | 문구 |
|---|---|
| `feedback.focus_title` | 이 단어를 연습해 보세요 |
| `feedback.no_focus` | 따로 연습할 단어가 없어요. 다른 속도로 듣고 더 자연스럽게 말해 보세요. |
| `feedback.omitted_line` | 빠뜨린 단어: {words} |
| `feedback.inserted_line` | 추가로 말한 단어 |

### 6.6 음소 팁 선정 [R-25]

- 연습 단어마다 정확도 60 미만인 음소 중 가장 낮은 1개를 고른다.
- 그 음소의 가이드가 [`PHONEME_GUIDE.md`](PHONEME_GUIDE.md)에 있으면 `tip`으로 붙인다.
- 같은 음소가 여러 단어에 나오면 첫 번째 단어에만 팁을 붙인다.
- 60 미만 음소가 없거나 가이드가 없으면 팁을 생략한다.

---

## 7. 한도·광고 보상

| 키 | 문구 |
|---|---|
| `limit.daily_title` | 오늘 평가를 모두 사용했어요 |
| `limit.reward_body` | 광고를 보면 1회 더 평가할 수 있어요. (오늘 {n}회 더 받을 수 있어요) |
| `limit.reward_cta` | 광고 보고 1회 더 평가하기 |
| `limit.come_back` | 내일 다시 연습해요. 원어민 발음 듣기는 계속 이용할 수 있어요. |
| `limit.calls_title` | 오늘은 더 평가할 수 없어요 |
| `limit.monthly_title` | 이번 달 발음 평가가 마감되었어요 |
| `limit.monthly_body` | 다음 달 1일에 다시 이용할 수 있어요. 원어민 발음 듣기는 계속 이용할 수 있어요. |
| `limit.disabled_title` | 발음 평가를 잠시 쉬어가요 |
| `limit.disabled_body` | 점검 중이에요. 잠시 후 다시 이용해 주세요. |
| `reward.loading` | 광고를 불러오고 있어요 |
| `reward.pending` | 평가 횟수를 추가하고 있어요 |
| `reward.credited_toast` | 평가 1회가 추가되었어요 (광고를 끝까지 보면 바로 보여주고 녹음 화면으로 돌아간다, R-137) |
| `reward.no_fill_toast` | 지금은 광고를 불러올 수 없어요. 잠시 후 다시 시도해 주세요. |
| `reward.not_completed_toast` | 광고를 끝까지 시청해야 평가 횟수가 추가돼요. |
| `reward.delayed_toast` | 평가 횟수가 잠시 후 반영돼요. 조금 뒤에 다시 확인해 주세요. (즉시 지급이 실패하고 광고 뒤 30초 안에 AdMob 확인도 오지 않을 때, R-138) |

AdMob 보상형 광고 단위의 보상 항목은 이름 `평가`, 수량 `1`로 설정한다.

---

## 8. 결과 화면

| 키 | 문구 |
|---|---|
| `result.overall` | 종합 점수 |
| `result.accuracy` | 정확도 |
| `result.fluency` | 유창성 |
| `result.completeness` | 완성도 |
| `result.score_missing` | 평가 불가 |
| `result.compare` | 지난 시도 {prev}점 → 이번 {now}점 ({diff}) |
| `result.retry` | 다시 말하기 |
| `result.listen_again` | 원어민 발음 듣기 |
| `result.word_status.excellent` | 매우 정확함 |
| `result.word_status.good` | 정확함 |
| `result.word_status.fair` | 추가 연습 권장 |
| `result.word_status.poor` | 집중 연습 권장 |
| `result.word_status.none` | 평가 불가 |
| `result.word_status.omitted` | 빠뜨림 |
| `result.phoneme_tip_title` | /{phoneme}/ 발음 팁 |
| `result.phoneme_examples` | 예시: {words} |
| `result.sheet_listen` | 문장 다시 듣기 |
| `result.sheet_close` | 닫기 |

---

## 9. 설정

| 키 | 문구 |
|---|---|
| `settings.voice.title` | 원어민 음성 |
| `settings.voice.description` | 문장 듣기와 말하기 연습에 사용할 음성을 골라요. |
| `settings.voice.preview` | 미리 듣기 |
| `settings.consent.title` | 음성 데이터 처리 동의 |
| `settings.consent.agreed` | {date}에 동의함 |
| `settings.consent.not_agreed` | 동의하지 않음 · 발음 평가 화면에서 동의할 수 있어요 |
| `settings.consent.description` | 발음 평가에 녹음한 음성을 쓰는 것에 대한 동의예요. 마이크 권한은 기기 설정에서 따로 관리해요. |
| `settings.consent.revoke` | 동의 철회 |
| `settings.consent.revoke_title` | 동의를 철회할까요? |
| `settings.consent.revoke_body` | 철회하면 발음 평가를 이용할 수 없어요. 지금까지의 평가 결과는 계정에 남고 회원탈퇴 시 삭제돼요. 다시 동의하면 언제든 이용할 수 있어요. |
| `settings.consent.revoke_confirm` | 철회하기 |
| `settings.consent.revoke_cancel` | 취소 |
| `settings.consent.revoked` | 동의를 철회했어요. |
| `settings.delete_account_body` (변경) | 계정과 학습 기록, 저장 문장, 오답 기록, 발음 평가 기록이 모두 영구 삭제됩니다. 이 작업은 되돌릴 수 없습니다. (기존 Alert 문체 유지) |

---

## 10. 접근성 라벨

| 키 | 문구 |
|---|---|
| `a11y.play` | 문장 원어민 발음 듣기, {voice} 음성 |
| `a11y.play_keyword` | 핵심 표현 원어민 발음 듣기, {voice} 음성 |
| `a11y.play_example` | 예문 원어민 발음 듣기, {voice} 음성 |
| `a11y.stop` | 재생 정지 |
| `a11y.rate` | 재생 속도 {rate}배, 눌러서 변경 |
| `a11y.record_start` | 녹음 시작 |
| `a11y.record_stop` | 녹음 정지 |
| `a11y.remaining` | {n}초 남음 |
| `a11y.word` | {word}, {score}점, {status} |
| `a11y.result` | 종합 점수 {score}점. {summary} |
