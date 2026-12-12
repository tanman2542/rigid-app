#!/usr/bin/env bash
# Runs the migrations and RLS checks against a throwaway local Postgres 16.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN=/usr/lib/postgresql/16/bin
DIR=$(mktemp -d /tmp/rigidpg.XXXX)
PORT=${PGTEST_PORT:-55432}
cleanup() { "$BIN/pg_ctl" -D "$DIR/data" stop -m immediate >/dev/null 2>&1 || true; rm -rf "$DIR"; }
trap cleanup EXIT
RUNAS=""; [ "$(id -u)" = 0 ] && { chown -R postgres "$DIR"; RUNAS="runuser -u postgres --"; }
$RUNAS "$BIN/initdb" -D "$DIR/data" -U postgres -A trust >/dev/null
$RUNAS "$BIN/pg_ctl" -D "$DIR/data" -o "-p $PORT -k $DIR -c listen_addresses=''" -l "$DIR/log" start -w >/dev/null
PSQL="psql -h $DIR -p $PORT -U postgres -d postgres -v ON_ERROR_STOP=1 -q"
$PSQL -f "$ROOT/tests/sql/00_stub_supabase.sql"
for f in "$ROOT"/supabase/migrations/*.sql; do $PSQL -f "$f"; done
$PSQL -f "$ROOT/tests/sql/90_grants.sql"
OUT=$($PSQL -At -F ' | ' -f "$ROOT/tests/sql/rls_test.sql")
echo "$OUT"
echo "$OUT" | tail -1 | grep -q '^ALL PASS'
