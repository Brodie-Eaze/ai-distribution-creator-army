#!/usr/bin/env bash
# Smoke check a running Creator Army instance. Read-only: GET requests only, nothing is written and no alert is raised.
# Usage: scripts/check-live.sh demo | live | https://host
# Exit 0 only if every check passes.
set -uo pipefail
case "${1:-demo}" in
  demo) base=https://creator-army-demo-production.up.railway.app ;;
  live) base=https://creator-army-production.up.railway.app ;;
  http*) base="${1%/}" ;;
  *) echo "usage: $0 demo|live|<url>" >&2; exit 2 ;;
esac
fail=0
check() { # name, path, expected status, optional body regex
  local out code body
  out="$(curl -s -o /dev/stdout -w '\n%{http_code} %{time_total}' --max-time 20 "$base$2")"
  code="$(tail -1 <<<"$out" | cut -d' ' -f1)"; t="$(tail -1 <<<"$out" | cut -d' ' -f2)"; body="$(sed '$d' <<<"$out")"
  if [ "$code" = "$3" ] && { [ -z "${4:-}" ] || grep -Eq "$4" <<<"$body"; }; then echo "PASS  $1 ($code, ${t}s)"; else echo "FAIL  $1 (got $code, want $3${4:+ and /$4/})"; fail=1; fi
}
echo "checking $base"
check "health: database and scheduler" /healthz 200 '"ok":true'
check "landing page" / 200 '<html'
check "admin sign-in page" /admin 200 '<form'
check "creator sign-in page" /login 200 '<form'
check "app web build" /app/ 200 '<html'
check "unknown creator link is a clean 404 or redirect" /c/zz-not-a-code-zz 302
if [ "$fail" = 0 ]; then echo "SMOKE PASSED: $base"; else echo "SMOKE FAILED: $base"; exit 1; fi
