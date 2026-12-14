# 학습 데이터 동기화 statement timeout — 2026-12-13

## 요약

- **증상:** 로그인한 상태로 앱을 열 때마다 학습 데이터 동기화가 실패했다. 실기기 콘솔에는 `Supabase 학습 데이터 동기화에 실패했습니다. [Error: canceling statement due to statement timeout]`가 반복해서 찍혔다.
- **원인:** 서버 함수 `get_learning_dashboard()`가 "오늘의 콘텐츠 찾기" 함수 `get_current_content_id()`를 **조인 조건 안에서** 불렀다. 이 때문에 Postgres가 그 함수를 `contents`의 **모든 행마다 한 번씩** 다시 실행했다. 콘텐츠가 매주 쌓이면서 이 RPC가 Supabase의 8초 제한을 넘겼다.
- **수정:** 오늘의 콘텐츠를 한 번만 조회해 변수에 담고, 그 값으로 조인한다(마이그레이션 `20261213000100_fix_learning_dashboard_timeout.sql`, 커밋 `42d7969`).
- **결과:** 로컬에서 콘텐츠 320개 기준 4,542ms가 28ms가 됐고, 이제 콘텐츠 수와 상관없다. 2026-12-13 운영 DB에 적용했다. 서버 수정이라 앱 업데이트 없이 기존 1.x 버전에도 바로 적용됐다.

## 동기화가 하는 일

앱은 실행될 때와 백그라운드에서 돌아올 때마다 `LearningSyncProvider`가 동기화를 실행한다. `loadCloudLearningState()`(`src/sync/learningSync.ts`)는 Supabase에 쿼리 8개를 **동시에**(`Promise.all`) 보낸다.

| 쿼리 | 내용 |
|---|---|
| `contents` | 공개된 콘텐츠 id ↔ 순번 |
| `profiles` | 프리미엄 여부 |
| **`rpc('get_learning_dashboard')`** | **오늘의 콘텐츠, 연속 학습일, 누적 학습 수** |
| `learning_logs` | 학습 기록 |
| `favorite_categories`, `favorites`, `favorite_category_items` | 저장함 |
| `wrong_notes` | 오답노트 |

`Promise.all`은 가장 느린 쿼리를 기다리고, 하나라도 실패하면 전체가 실패한다. 실패하면 3초, 15초, 75초 뒤에 다시 시도한다(`SYNC_RETRY_DELAYS_MS`). 그래서 대시보드 RPC 하나가 느리면 동기화 전체가 느려지고, 8초를 넘기면 동기화가 매번 실패한다.

## 원인

### 문제의 쿼리

`get_learning_dashboard()`(2026-08-15 `20260813000200_enforce_server_learning_policy.sql`에서 추가)의 마지막 쿼리:

```sql
from public.user_progress p
left join public.contents c
  on c.id = public.get_current_content_id()   -- ← 조인 조건 안에서 함수 호출
where p.user_id = v_user_id;
```

### 왜 행마다 실행되나

`get_current_content_id()`는 plpgsql 함수이고 **VOLATILE**이다. 명시하지 않으면 기본값이 VOLATILE이고, 이 함수는 실제로 `profiles`와 `user_progress`에 INSERT도 한다. Postgres는 VOLATILE 함수가 부를 때마다 다른 값을 낼 수 있다고 보므로, 상수처럼 한 번만 계산하거나 인덱스 조회에 쓸 수 없다. 그래서 `contents`를 처음부터 끝까지 읽으면서 **행마다 함수를 다시 실행해** 비교한다.

로컬에서 본 실행 계획(콘텐츠 20개):

```
Nested Loop Left Join (actual rows=1 loops=1)
  ->  Seq Scan on user_progress p (actual rows=1 loops=1)
  ->  Seq Scan on contents c (actual rows=1 loops=1)
        Filter: (id = get_current_content_id())
        Rows Removed by Filter: 19        ← 20행 모두에서 함수 실행
Execution Time: 273.333 ms
```

### 함수 한 번이 왜 15ms나 걸리나

`get_current_content_id()`는 한 번 실행될 때마다 다음을 한다.

1. `profiles`에 INSERT … ON CONFLICT DO NOTHING
2. `user_progress`에 INSERT … ON CONFLICT DO NOTHING
3. 사용자 시간대 조회 후, `pg_catalog.pg_timezone_names`에서 그 시간대가 있는지 확인
4. 오늘 학습 기록 조회, 현재 진도 조회, 다음 공개 콘텐츠 조회

이 중 3번의 `pg_timezone_names`가 대부분을 차지한다. 이 뷰는 조회할 때마다 서버의 시간대 파일 약 1,200개를 읽어 목록을 만들기 때문에, 한 번에 약 15~20ms가 걸린다.

### 왜 "계속" 발생했나

대시보드 한 번의 비용은 대략 **`contents` 행 수 × 15ms**다.

- 조인 조건에 상태 필터가 없어서, 공개된 콘텐츠뿐 아니라 **초안과 거절된 후보까지 모든 행**에서 함수가 실행된다.
- 주간 콘텐츠 생성이 매주 후보를 쌓으면서 행 수가 계속 늘었다.
- Supabase의 로그인 사용자(`authenticated`) 쿼리 제한 시간은 기본 8초다. 로컬 맥 기준으로는 약 570행에서 넘고, 운영 서버는 CPU가 더 작아 더 적은 행에서도 넘을 수 있다.
- 한번 넘기 시작하면 앱을 열 때마다, 재시도할 때마다 실패한다. 실패할 때마다 DB도 8초씩 CPU를 쓴다.

함수가 처음 생긴 8월에는 시드 콘텐츠가 20개 정도라 0.3초 안팎이었다. DB 테스트도 행이 적어서 느려지는 것을 잡지 못했다.

## 수정

`20261213000100_fix_learning_dashboard_timeout.sql`:

```sql
declare
  ...
  v_content_id bigint;
begin
  ...
  -- 프로필·진도 행을 처음에 만드는 동작도 여기서 그대로 한다.
  v_content_id := public.get_current_content_id();
  ...
  from public.user_progress p
  left join public.contents c
    on c.id = v_content_id                    -- ← 미리 구한 값과 비교: 기본키 한 번 조회
  where p.user_id = v_user_id;
```

- 함수 이름, 반환 형식, `security definer`, `search_path`, 실행 권한(로그인 사용자만)은 그대로다. 앱 코드는 바꾸지 않았다.
- 예전에는 맨 앞의 `perform`으로 한 번, 조인에서 행 수만큼 더 실행됐다. 이제는 정확히 한 번 실행된다. 추가로 실행되던 것은 같은 값을 다시 계산하고 이미 있는 행에 INSERT를 시도할 뿐이라, 결과는 같다.

## 측정 (로컬 Supabase, 사용자 1명, 트랜잭션 후 ROLLBACK)

| `contents` 행 수 | 수정 전 | 수정 후 |
|---|---|---|
| 20 | 323ms | 30ms |
| 320 | 4,542ms | 28ms |

수정 전은 행 수에 정비례하고, 수정 후에는 행 수와 상관없이 일정하다. 남은 28ms는 `pg_timezone_names` 확인 두 번(대시보드 자신과 `get_current_content_id()`)이다.

동기화가 눈에 띄게 빨라진 이유도 같다. 8개 쿼리 중 가장 느린 것이 수 초에서 수십 ms로 줄어서, 이제 동기화 시간은 사실상 네트워크 왕복 시간이다.

## 재발 방지

- **회귀 테스트** (`supabase/tests/database/learning_policy_test.sql` 20번): `track_functions = 'all'`로 함수 호출 수를 세고, 대시보드 한 번에 `get_current_content_id()`가 **정확히 1번** 실행되는지 확인한다. 수정 전 정의로 돌리면 실패하는 것(`not ok 20`)까지 확인했다.
- **작성 규칙:** VOLATILE 함수(INSERT·UPDATE를 하거나 `now()`, `random()`을 쓰는 함수 등)는 다른 테이블을 읽는 쿼리의 `WHERE`·`JOIN` 조건에 넣지 않는다. 먼저 변수에 담고 그 값을 쓴다. 테스트 데이터가 적으면 이런 문제가 드러나지 않으니, 조건 안의 함수 호출은 리뷰에서 따로 본다.

## 확인한 것

- 로컬에서 실행 계획 확인과 수정 전후 시간 측정(가짜 콘텐츠 300개, 트리거를 끈 트랜잭션 안에서 넣고 ROLLBACK).
- DB 테스트 5개 파일, 132개 통과.
- 운영 적용: `supabase db push --dry-run`으로 반영 대기 중인 마이그레이션이 이것 하나뿐임을 확인한 뒤 적용했다. 다시 dry-run해서 `Remote database is up to date`를 확인했다.
- 적용 후 실기기에서 동기화 오류가 사라지고 동기화가 빨라진 것을 사용자가 확인했다.

## 확인하지 못한 것

- 운영 DB의 `contents` 행 수와 적용 전후 실행 시간은 직접 조회하지 못했다(운영 DB 조회 권한 제한). 원인과 효과는 로컬 재현으로 확인했다.

## 남은 개선 (급하지 않음)

`pg_timezone_names` 확인(호출당 약 15ms)이 아래 다섯 함수에 남아 있다.

- `get_current_content_id`
- `complete_current_content`
- `get_learning_dashboard`
- `import_guest_learning_state`
- `speech_learning_date`

모두 한 번만 실행되므로 이제 시간 초과 위험은 없다. 더 줄이려면 다음 중 하나로 바꿀 수 있다.

- 시간대는 `profiles.timezone`을 저장할 때 한 번만 검증하기
- `now() at time zone`을 예외 처리로 감싸서 검증하기
