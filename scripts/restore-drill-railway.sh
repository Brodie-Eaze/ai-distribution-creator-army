#!/usr/bin/env bash
# Restore drill on Railway: dump the DEMO database and restore it into a new scratch database on the same Postgres server,
# prove the copy is complete and consistent, time every step, then drop the scratch database.
# The demo database itself is only read (pg_dump). The live Postgres service is refused.
#
# Usage: scripts/restore-drill-railway.sh [postgres-service] [app-service]   (default Postgres-U7yO creator-army-demo)
# Prints timings, table and row counts and the db-check result. Never prints connection strings or row contents.
set -euo pipefail
pg="${1:-Postgres-U7yO}" app="${2:-creator-army-demo}"
case "$pg" in Postgres-GMSw) echo "REFUSED: $pg is the live database. Drills run on demo only." >&2; exit 1 ;; esac
case "$app" in creator-army) echo "REFUSED: $app is the live app." >&2; exit 1 ;; esac
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"
drill="drill_$(date -u +%Y%m%d%H%M%S)"
ssh_pg() { railway ssh -s "$pg" -- "$1" 2> >(grep -v '^Using SSH key' >&2); }
# Whatever happens, the scratch database does not outlive the drill.
trap 'ssh_pg "dropdb --if-exists -U \"\$POSTGRES_USER\" $drill" >/dev/null 2>&1 || true' EXIT
t0=$(date +%s)
echo "== 1. dump $pg (read-only) and restore into scratch database $drill"
ssh_pg "set -e; export PGUSER=\"\$POSTGRES_USER\"; src=\"\$POSTGRES_DB\"; d=$drill; f=/tmp/\$d.dump
  s0=\$(date +%s%N); createdb \"\$d\"
  pg_dump -Fc --no-owner --no-privileges -d \"\$src\" > \"\$f\"; s1=\$(date +%s%N)
  pg_restore --no-owner --no-privileges --exit-on-error -d \"\$d\" \"\$f\"; s2=\$(date +%s%N)
  echo \"dump_ms \$(( (s1-s0)/1000000 )) restore_ms \$(( (s2-s1)/1000000 )) dump_bytes \$(stat -c %s \"\$f\")\"
  echo \"server \$(psql -XAtqd \"\$d\" -c 'show server_version')\"
  echo \"tables \$(psql -XAtqd \"\$d\" -c \"select count(*) from pg_tables where schemaname='public'\")\"
  mism=0; rowsum=0
  for t in \$(psql -XAtqd \"\$src\" -c \"select tablename from pg_tables where schemaname='public' order by 1\"); do
    a=\$(psql -XAtqd \"\$src\" -c \"select count(*) from \\\"\$t\\\"\"); b=\$(psql -XAtqd \"\$d\" -c \"select count(*) from \\\"\$t\\\"\")
    rowsum=\$((rowsum+b)); [ \"\$a\" = \"\$b\" ] || { mism=\$((mism+1)); echo \"row count differs: \$t source=\$a copy=\$b\"; }
  done
  echo \"rows \$rowsum tables_with_different_counts \$mism\"
  rm -f \"\$f\""
t1=$(date +%s)
echo "== 2. integrity check (scripts/db-check.js) against $drill, run inside $app"
payload="$(base64 < "$here/db-check.js" | tr -d '\n')"
set +e
railway ssh -s "$app" -- "echo $payload | base64 -d > /tmp/db-check.js && DATABASE_URL=\"\$(node -e 'const u=new URL(process.env.DATABASE_URL);u.pathname=\"/$drill\";process.stdout.write(u.toString())')\" NODE_PATH=/app/node_modules node /tmp/db-check.js --migrations /app/database/migrations; c=\$?; rm -f /tmp/db-check.js; exit \$c" 2>&1 | grep -v '^Using SSH key'
check=${PIPESTATUS[0]}
set -e
t2=$(date +%s)
echo "== 3. drop scratch database $drill"
ssh_pg "dropdb -U \"\$POSTGRES_USER\" $drill && echo dropped $drill"; trap - EXIT
echo "timing_s restore_and_count $((t1-t0)) integrity_check $((t2-t1)) total $((t2-t0))"
if [ "$check" = 0 ]; then echo "RESTORE DRILL PASSED ($pg -> $drill)"; else echo "RESTORE DRILL FAILED: db-check exit $check"; exit 1; fi
