# 음성 학습 운영 가이드

원어민 음성(TTS)과 발음 평가(Azure)의 설정, 배포, 조회 SQL을 정리한다. 정책은 [`PRD_VOICE_LEARNING.md`](PRD_VOICE_LEARNING.md) 11장을 따른다.

- SQL은 Supabase SQL Editor(운영) 또는 `npx supabase db query --linked`로 실행한다.
- 조회 결과에는 사용자 ID만 나온다. 이메일은 꼭 필요할 때만 `auth.users`와 조인한다.
- 녹음 오디오는 어디에도 저장되지 않는다(D-13). 조회할 수 있는 것은 평가 결과와 사용량뿐이다.

## 1. 구성 요소

| 구분 | 이름 | 설명 |
|---|---|---|
| Edge Function | `generate-content-audio` | 게시 트리거가 호출. Google TTS로 MP3 생성 |
| Edge Function | `backfill-content-audios` | 매일 04:30 KST 누락·실패 음성 재생성, 늦은 게시 알림 |
| Edge Function | `assess-pronunciation` | 발음 평가(`verify_jwt = true`) |
| Edge Function | `admob-reward-callback` | AdMob SSV 콜백(`verify_jwt = false`, 서명 검증) |
| 설정 | `speech_settings` (1행) | 기능 스위치, 한도, 예산 |
| 사용량 | `speech_api_usage` | TTS·평가 호출 원장. 탈퇴해도 남는다(`user_id`만 비움) |
| 결과 | `pronunciation_attempts` | 평가 결과. 본인만 읽고, 탈퇴 시 삭제 |
| 동의 | `speech_consents` | 음성 데이터 처리 동의 이력 |
| 보상 | `ad_reward_grants` | 광고 보상 토큰과 지급 기록 |
| 예외 한도 | `speech_quota_overrides` | 데모 계정 등 사용자별 일일 한도 |
| 알림 기록 | `speech_alerts` | 운영 알림 중복 방지 |

## 2. 시크릿

Supabase 대시보드 > Edge Functions > Secrets 또는 `npx supabase secrets set --project-ref <ref> NAME=value`로 넣는다. 값은 채팅·문서·커밋에 남기지 않는다.

| 이름 | 사용처 | 비고 |
|---|---|---|
| `TTS_GENERATOR_API_KEY` | TTS 생성 | Google Cloud TTS API 키 |
| `CONTENT_AUDIO_CRON_SECRET` | TTS 함수 호출 인증 | Vault `content_audio_cron_secret`과 같은 값 |
| `AZURE_SPEECH_API_KEY` | 발음 평가 | Azure Speech 리소스 키 |
| `AZURE_SPEECH_REGION` | 발음 평가 | `koreacentral` |
| `ADMOB_ASSESSMENT_REWARDED_AD_UNIT_IDS` | 보상 콜백 | 발음 평가 보상형 광고 단위 ID, 쉼표 구분(전체 ID 또는 `/` 뒤 숫자) |

Azure 키가 없으면 평가 요청은 `FEATURE_DISABLED`로 응답한다. 광고 단위 ID가 없으면 보상 콜백은 503으로 응답하고 AdMob이 나중에 다시 보낸다.

## 3. 배포 순서 (발음 평가)

1. 마이그레이션: `npx supabase db push --linked`
2. 시크릿 설정(2장)
3. 함수 배포: `npx supabase functions deploy assess-pronunciation admob-reward-callback --project-ref <ref>`
4. AdMob 콘솔 > 발음 평가 보상형 광고 단위(iOS·Android) > 서버 측 확인 콜백 URL에 `https://<ref>.supabase.co/functions/v1/admob-reward-callback` 입력, "URL 확인" 실행. 보상 항목은 `평가`, 수량 `1`
   - 광고 단위 형식은 반드시 **보상형**이어야 한다. **보상형 전면 광고**로 만들면 앱의 로드가 매번 `Ad unit doesn't match format`으로 실패하고, 사용자에게는 "지금은 광고를 불러올 수 없어요"만 보인다. 형식은 만든 뒤 바꿀 수 없으므로 새 단위를 만들어야 한다(R-135)
   - 단위를 바꾸면 앱 `src/ads/adUnits.ts` 기본값과 시크릿 `ADMOB_ASSESSMENT_REWARDED_AD_UNIT_IDS`를 함께 바꾼다. 이전 앱이 쓰는 단위 ID는 시크릿에서 빼지 않는다
   - 개발 빌드는 Google 테스트 단위만 쓰므로(R-123), 출시 전에 운영 단위가 실제로 로드되는지 따로 확인한다. 시뮬레이터는 자동으로 테스트 기기라서, 형식과 앱 연결이 맞으면 운영 단위에서도 테스트 광고가 나온다
5. 데모 계정 한도 확인(6장)
6. 출시 전까지 평가를 막아 두려면 `assessment_enabled = false`(5장). 앱 2.0.0 배포와 함께 켠다
7. 앱 2.0.1은 광고 직후 `claim_assessment_reward()`를 부른다(R-138). 마이그레이션 `20261218000100_claim_ad_reward_on_completion.sql`을 앱 심사 제출 전에 적용한다. 함수가 없으면 앱은 SSV를 기다리는 방식으로 동작해 깨지지는 않지만 즉시 지급이 되지 않는다. 함수 재배포는 필요 없다

## 4. 설정 값 (`speech_settings`)

| 컬럼 | 기본값 | 설명 |
|---|---|---|
| `tts_enabled` | true | false면 게시 때 음성을 만들지 않는다 |
| `assessment_enabled` | true | false면 평가 요청이 `FEATURE_DISABLED` |
| `daily_free_assessments` | 2 | 하루 기본 평가 횟수 |
| `reward_assessments_per_ad` | 1 | 광고 1회당 추가 횟수 |
| `max_rewarded_assessments_per_day` | 3 | 하루 광고 보상 상한 |
| `max_assessment_calls_per_day` | 10 | 실패 포함 하루 Azure 호출 상한 |
| `monthly_assessment_budget_ms` | 16,200,000 (4.5시간) | 월 평가 예산(UTC 월) |
| `budget_alert_ratio` | 0.8 | 예산 알림 기준 |
| `max_recording_ms` / `max_audio_bytes` | 10,000 / 409,600 | 녹음 길이·크기 상한 |
| `speech_consent_version` | 1 | 올리면 모든 사용자가 다시 동의해야 한다 |
| `reward_token_ttl_minutes` | 30 | 보상 토큰 유효 시간 |
| `stale_reservation_seconds` | 120 | 이보다 오래된 예약은 `unknown` 처리 |

## 5. 자주 쓰는 조작

```sql
-- 발음 평가 긴급 중지 / 재개
update public.speech_settings set assessment_enabled = false where id;
update public.speech_settings set assessment_enabled = true where id;

-- 월 예산 변경 (예: 6시간)
update public.speech_settings set monthly_assessment_budget_ms = 6 * 60 * 60 * 1000 where id;

-- 특정 사용자 일일 한도 지정 / 해제
insert into public.speech_quota_overrides (user_id, daily_limit, reason)
values ('<user_id>', 20, '사유')
on conflict (user_id) do update set daily_limit = excluded.daily_limit, reason = excluded.reason;
delete from public.speech_quota_overrides where user_id = '<user_id>';

-- 알림 중복 방지 기록 초기화 (같은 알림을 바로 다시 받고 싶을 때)
delete from public.speech_alerts where alert_key = '<alert_key>';
```

## 6. 데모 계정

App Store 심사용 계정(`app-review@dailyenglish.app`)은 광고가 표시되지 않으므로 일일 한도 20회를 서버에서 준다. 마이그레이션이 계정이 있으면 등록한다. 계정을 나중에 만들었다면 아래를 실행한다.

```sql
insert into public.speech_quota_overrides (user_id, daily_limit, reason)
select u.id, 20, 'App Store review demo account'
  from auth.users u
 where lower(u.email) = 'app-review@dailyenglish.app'
on conflict (user_id) do nothing;

select o.daily_limit, o.reason from public.speech_quota_overrides o
  join auth.users u on u.id = o.user_id
 where lower(u.email) = 'app-review@dailyenglish.app';
```

## 7. 조회 SQL

### 7.1 이번 달 평가 사용량과 예산

```sql
select u.status,
       count(*) as calls,
       round(sum(u.usage_amount) / 60000.0, 1) as minutes
  from public.speech_api_usage u
 where u.operation = 'assessment'
   and u.billing_month = date_trunc('month', timezone('utc', now()))::date
 group by u.status
 order by calls desc;

select round(public.speech_monthly_assessment_ms(date_trunc('month', timezone('utc', now()))::date) / 60000.0, 1) as used_minutes,
       round(s.monthly_assessment_budget_ms / 60000.0, 1) as budget_minutes
  from public.speech_settings s where s.id;
```

### 7.2 일별 평가 수와 실패율

```sql
select u.learning_date,
       count(*) as calls,
       count(*) filter (where u.status = 'success') as success,
       count(*) filter (where u.status = 'no_result') as no_speech,
       count(*) filter (where u.status in ('failed', 'unknown')) as failed,
       round(100.0 * count(*) filter (where u.status in ('failed', 'unknown')) / count(*), 1) as failure_pct
  from public.speech_api_usage u
 where u.operation = 'assessment'
   and u.created_at > now() - interval '14 days'
 group by u.learning_date
 order by u.learning_date desc;

-- 실패 사유
select u.error_code, count(*)
  from public.speech_api_usage u
 where u.operation = 'assessment' and u.status in ('failed', 'unknown', 'no_result')
   and u.created_at > now() - interval '7 days'
 group by u.error_code order by 2 desc;
```

### 7.3 사용량 상위 사용자 (어뷰징 확인)

```sql
select u.user_id,
       count(*) as calls,
       count(*) filter (where u.status = 'success') as success,
       round(sum(u.usage_amount) / 60000.0, 1) as minutes
  from public.speech_api_usage u
 where u.operation = 'assessment'
   and u.billing_month = date_trunc('month', timezone('utc', now()))::date
   and u.user_id is not null
 group by u.user_id
 order by calls desc
 limit 20;
```

### 7.4 점수 분포와 광고 보상

```sql
select width_bucket(a.pronunciation_score, 0, 100, 10) * 10 as score_band, count(*)
  from public.pronunciation_attempts a
 where a.created_at > now() - interval '30 days'
 group by 1 order by 1;

select g.learning_date, g.status, count(*)
  from public.ad_reward_grants g
 where g.created_at > now() - interval '14 days'
 group by 1, 2 order by 1 desc, 2;

-- 앱이 시청 완료를 알렸는데 1시간이 지나도 SSV가 오지 않은 보상(R-138, DEC-32).
-- never_confirmed 비율이 계속 늘면 광고 없이 claim하는 악용을 의심하고 SSV 전용으로 되돌린다.
select g.learning_date,
       count(*) filter (where g.claimed_at is not null) as claimed,
       count(*) filter (where g.status = 'claimed' and g.claimed_at < now() - interval '1 hour') as never_confirmed
  from public.ad_reward_grants g
 where g.created_at > now() - interval '14 days'
 group by 1 order by 1 desc;
```

### 7.5 동의 현황

```sql
select c.consent_version,
       count(*) filter (where c.revoked_at is null) as active,
       count(*) filter (where c.revoked_at is not null) as revoked
  from public.speech_consents c
 group by c.consent_version;
```

### 7.6 원어민 음성 준비 현황

```sql
select a.audio_status, count(*)
  from public.content_audios a
  join public.contents c on c.id = a.content_id and c.status = 'published'
 group by a.audio_status;

-- 5회 실패로 멈춘 음성
select a.content_id, a.target, a.voice_key, a.attempts, a.last_error
  from public.content_audios a
 where a.audio_status = 'failed' and a.attempts >= 5
 order by a.updated_at desc;
```

### 7.7 최근 운영 알림

```sql
select alert_key, last_sent_at from public.speech_alerts order by last_sent_at desc;
```

## 8. 알림 (Discord, 콘텐츠 알림 채널)

| 알림 | 조건 | 빈도 |
|---|---|---|
| ⚠️ 발음 평가 월 예산 80% 도달 | 예약 시 사용량이 `budget_alert_ratio` 이상 | 월 1회 |
| 🛑 발음 평가 월 예산 소진 | 예산 부족으로 예약 거절 | 월 1회 |
| 🚨 Azure 발음 평가 인증 실패 | Azure 401·403 | 1시간에 1회 |
| ⚠️ 광고 보상 콜백 서명 검증 실패 | SSV 서명이 맞지 않는 요청 | 1시간에 1회 |
| 🚀 / ⚠️ 콘텐츠 게시 완료 | 릴리스의 음성 생성 완료(또는 6시간 경과) | 릴리스당 1회 |
| TTS 생성 실패 | 같은 음성 5회 실패 | 음성당 1회 |

## 9. 테스트

```bash
npx supabase test db                                          # pgTAP (발음 평가 45건 포함)
bash supabase/tests/concurrency/pronunciation_reserve.sh      # 예약 동시성 (로컬 DB)
npx jest tests/unit/pronunciation*.test.ts tests/unit/admobSsv.test.ts
```

로컬에서 실제 Azure로 평가 함수를 확인하려면 Azure 키를 담은 별도 env 파일로 함수를 띄운다: `npx supabase functions serve --env-file <파일>`. 이 파일은 저장소 밖에 둔다.
