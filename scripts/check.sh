#!/usr/bin/env bash
# Full check: typecheck app + functions, unit tests, database rule tests, iOS bundle for both apps.
# Usage: bash scripts/check.sh [--no-bundle]
set -uo pipefail
cd "$(dirname "$0")/.."
fail=0
step() { printf '%-28s' "$1"; }
step "typecheck app";        if out=$(npx tsc --noEmit 2>&1); then echo ok; else echo FAIL; echo "$out" | head -20; fail=1; fi
step "typecheck functions";  if out=$(npx tsc -p supabase/functions/tsconfig.json 2>&1); then echo ok; else echo FAIL; echo "$out" | head -20; fail=1; fi
step "unit tests";           if out=$(npx vitest run 2>&1); then echo "ok ($(echo "$out" | grep -Eo 'Tests +[0-9]+ passed' | grep -Eo '[0-9]+') passed)"; else echo FAIL; echo "$out" | tail -30; fail=1; fi
step "database rules";       if out=$(bash tests/sql/run.sh 2>&1); then echo "ok ($(echo "$out" | tail -1))"; else echo FAIL; echo "$out" | tail -20; fail=1; fi
if [ "${1:-}" != "--no-bundle" ]; then
  export EXPO_PUBLIC_SUPABASE_URL=${EXPO_PUBLIC_SUPABASE_URL:-https://example.supabase.co} EXPO_PUBLIC_SUPABASE_ANON_KEY=${EXPO_PUBLIC_SUPABASE_ANON_KEY:-check-only-placeholder-key-000}
  for v in crew owner; do
    step "iOS bundle ($v)"
    if out=$(APP_VARIANT=$v EXPO_OFFLINE=1 CI=1 timeout 500 npx expo export --platform ios --output-dir /tmp/rigid-export-$v 2>&1); then echo "ok ($(echo "$out" | grep -Eo '\([0-9]+ modules\)'))"; else echo FAIL; echo "$out" | tail -20; fail=1; fi
  done
fi
[ $fail = 0 ] && echo "ALL CHECKS PASSED" || { echo "SOME CHECKS FAILED"; exit 1; }
