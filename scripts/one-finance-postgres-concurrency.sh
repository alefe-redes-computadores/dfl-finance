#!/usr/bin/env bash
set -euo pipefail
# CI-only disposable postgres container, never an external DSN.
container="${ONE_TEST_POSTGRES_CONTAINER:?CI service container required}"
[[ "$container" =~ ^[a-f0-9]{12,64}$ ]]
pg(){ docker exec -i "$container" psql -X -v ON_ERROR_STOP=1 -U postgres -d one_lab -Atq "$@"; }
pg < docs/one/finance-projection-lab.sql
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
fact='{"tenant":"synthetic","source":"dfl_site","event_id":"race1","aggregate_id":"order1","sale_ref":"s1","schema_version":1,"context":"dfl","kind":"sale","currency":"BRL","amount_cents":5099,"revision":1,"occurred_at":"2026-12-20T12:00:00Z","business_date":"2026-12-20"}'
variant="${fact/5099/5100}"
(
  printf "set application_name='one_writer_a'; begin; select one_projection_lab.accept_fact('%s'::jsonb)->>'status'; select pg_sleep(8); commit;\n" "$fact" | pg > "$tmp/a"
) &
a=$!
wait_for_sleep=0
for i in $(seq 1 60); do
  if [[ "$(pg -c "select count(*) from pg_stat_activity where application_name='one_writer_a' and wait_event='PgSleep'")" == 1 ]]; then wait_for_sleep=1; break; fi
  sleep .1
done
[[ "$wait_for_sleep" == 1 ]]
(
  printf "set application_name='one_writer_b'; select one_projection_lab.accept_fact('%s'::jsonb)->>'status';\n" "$variant" | pg > "$tmp/b"
) &
b=$!
wait_for_lock=0
for i in $(seq 1 35); do
  if [[ "$(pg -c "select count(*) from pg_stat_activity where application_name='one_writer_b' and wait_event_type='Lock'")" == 1 ]]; then wait_for_lock=1; break; fi
  sleep .1
done
[[ "$wait_for_lock" == 1 ]]
wait "$a"
wait "$b"
grep -Fx accepted "$tmp/a"
grep -Fx conflict "$tmp/b"
[[ "$(pg -c 'select count(*) from one_projection_lab.receipts')" == 1 ]]
[[ "$(pg -c 'select count(*) from one_projection_lab.conflicts')" == 1 ]]
[[ "$(pg -c "select fact->>'amount_cents' from one_projection_lab.receipts")" == 5099 ]]
[[ "$(pg -c "select one_projection_lab.accept_fact('$fact'::jsonb)->>'status'")" == replay ]]
[[ "$(pg -c "select one_projection_lab.accept_fact('$variant'::jsonb)->>'status'")" == conflict ]]
[[ "$(pg -c 'select count(*) from one_projection_lab.conflicts')" == 1 ]]
echo 'Concurrent original/conflict, blocking witness, original preservation and durable replay PASS'
