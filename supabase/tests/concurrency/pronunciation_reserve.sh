#!/usr/bin/env bash
# Concurrency check for reserve_pronunciation_assessment (PRD 7.6, 14.4). Local DB only.
# pgTAP runs in one transaction, so parallel callers are simulated here with separate psql sessions.
#   1. Same user, 8 parallel reservations      → exactly 1 succeeds (one request in flight).
#   2. 8 users, budget left for 3 recordings   → exactly 3 succeed (monthly budget never overshoots).
# Everything it creates is removed at the end, and speech_settings is restored.
set -euo pipefail

CONTAINER="${SUPABASE_DB_CONTAINER:-supabase_db_daily-english-sentence}"
PARALLEL=8
psql_run() { docker exec -i "$CONTAINER" psql -U postgres -d postgres -v ON_ERROR_STOP=1 -Atq "$@"; }

USER_PREFIX="c0ffee00-0000-4000-8000-0000000000"
user_id() { printf '%s%02d' "$USER_PREFIX" "$1"; }

cleanup() {
  psql_run <<SQL >/dev/null
delete from public.speech_api_usage where user_id::text like '${USER_PREFIX}%';
delete from auth.users where id::text like '${USER_PREFIX}%';
update public.speech_settings set monthly_assessment_budget_ms = ${ORIGINAL_BUDGET:-16200000} where id;
SQL
}

ORIGINAL_BUDGET=$(psql_run -c "select monthly_assessment_budget_ms from public.speech_settings where id")
CONTENT_ID=$(psql_run -c "select id from public.contents where status = 'published' order by content_index limit 1")
for index in $(seq 1 "$PARALLEL"); do
  psql_run >/dev/null <<SQL
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '$(user_id "$index")', 'authenticated', 'authenticated',
        'concurrency-${index}@example.com', '', now(), '{}', '{}', now(), now());
SQL
done

run_parallel() {
  local output="$1"; shift
  : > "$output"
  for target in "$@"; do
    ( psql_run -c "select coalesce(r ->> 'code', 'OK') from public.reserve_pronunciation_assessment('${target}', gen_random_uuid(), ${CONTENT_ID}, 3000) r" >> "$output" ) &
  done
  wait
}

TMP_DIR=$(mktemp -d)
trap 'cleanup; rm -rf "$TMP_DIR"' EXIT

# 1. Same user.
same_user=()
for _ in $(seq 1 "$PARALLEL"); do same_user+=("$(user_id 1)"); done
run_parallel "$TMP_DIR/same.txt" "${same_user[@]}"
same_ok=$(grep -c '^OK$' "$TMP_DIR/same.txt" || true)
same_busy=$(grep -c '^REQUEST_IN_PROGRESS$' "$TMP_DIR/same.txt" || true)
echo "same user: ${same_ok} reserved, ${same_busy} REQUEST_IN_PROGRESS (expected 1 and $((PARALLEL - 1)))"

# 2. Monthly budget across users: leave room for exactly 3 recordings of 3 s.
psql_run -c "delete from public.speech_api_usage where user_id = '$(user_id 1)'" >/dev/null
psql_run >/dev/null <<SQL
update public.speech_settings
   set monthly_assessment_budget_ms =
     public.speech_monthly_assessment_ms((date_trunc('month', timezone('utc', now())))::date) + 9000
 where id;
SQL
users=()
for index in $(seq 1 "$PARALLEL"); do users+=("$(user_id "$index")"); done
run_parallel "$TMP_DIR/budget.txt" "${users[@]}"
budget_ok=$(grep -c '^OK$' "$TMP_DIR/budget.txt" || true)
budget_full=$(grep -c '^MONTHLY_BUDGET_EXHAUSTED$' "$TMP_DIR/budget.txt" || true)
echo "budget: ${budget_ok} reserved, ${budget_full} MONTHLY_BUDGET_EXHAUSTED (expected 3 and $((PARALLEL - 3)))"

# The budget alert is a side effect of this check; forget it so real alerts are not throttled.
psql_run -c "delete from public.speech_alerts where alert_key like 'assessment-budget-%'" >/dev/null

if [[ "$same_ok" == 1 && "$same_busy" == $((PARALLEL - 1)) && "$budget_ok" == 3 && "$budget_full" == $((PARALLEL - 3)) ]]; then
  echo "PASS"
else
  echo "FAIL"; exit 1
fi
