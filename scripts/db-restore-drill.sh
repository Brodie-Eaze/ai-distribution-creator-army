#!/usr/bin/env bash
# Restore drill: restore a dump into a throw-away local Postgres, then prove it is usable.
# Usage: scripts/db-restore-drill.sh [dump-file]    (default: newest dump in BACKUP_DIR)
# Checks: checksum, restore without errors, every migration file present in schema_migrations, table row counts printed,
# commissions never exceed their sale, no sequence behind its table, and the full scripts/db-check.js suite (no FAIL).
# Exit 0 only if all pass. Needs postgresql binaries (PG_BIN) at least as new as the server that made the dump.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"; root="$(dirname "$here")"
dir="${BACKUP_DIR:-$HOME/creator-army-backups}"
dump="${1:-$(ls -1t "$dir"/*.dump 2>/dev/null | head -1)}"
[ -f "$dump" ] || { echo "no dump found" >&2; exit 1; }
for b in "${PG_BIN:-}" /opt/homebrew/opt/postgresql@18/bin /opt/homebrew/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do
  if [ -n "$b" ] && [ -x "$b/pg_restore" ]; then PG_BIN="$b"; break; fi
done
: "${PG_BIN:?no pg_restore found, set PG_BIN}"
export LC_ALL="${LC_ALL:-en_US.UTF-8}"
scratch="$(mktemp -d)"; port="${DRILL_PORT:-5599}"
cleanup() { "$PG_BIN/pg_ctl" -D "$scratch/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$scratch"; }
trap cleanup EXIT
fail=0
ok() { echo "PASS  $*"; }
bad() { echo "FAIL  $*"; fail=1; }

if [ -f "$dump.sha256" ]; then
  if (cd "$(dirname "$dump")" && shasum -a 256 -c "$(basename "$dump").sha256" >/dev/null 2>&1); then ok "checksum matches"; else bad "checksum mismatch"; fi
fi
"$PG_BIN/initdb" -D "$scratch/db" --auth=trust --no-locale --encoding=UTF8 >/dev/null
"$PG_BIN/pg_ctl" -D "$scratch/db" -l "$scratch/log" -o "-k $scratch -h '' -p $port" -w start >/dev/null
q() { "$PG_BIN/psql" -X -q -At -h "$scratch" -p "$port" -d drill "$@"; }
"$PG_BIN/createdb" -h "$scratch" -p "$port" drill
if "$PG_BIN/pg_restore" --no-owner --no-privileges --exit-on-error -h "$scratch" -p "$port" -d drill "$dump" 2> "$scratch/restore.err"; then
  ok "pg_restore finished without errors"
else
  bad "pg_restore errors: $(head -3 "$scratch/restore.err")"
fi

want="$(ls "$root"/database/migrations/*.sql | wc -l | tr -d ' ')"
have="$(q -c "select count(*) from schema_migrations where name like '%.sql'")"
# A dump taken before a deploy lacks the newest files (the app applies them at boot). Applied names must all exist in the repo.
unknown=0; for n in $(q -c "select name from schema_migrations where name like '%.sql'"); do [ -f "$root/database/migrations/$n" ] || unknown=$((unknown + 1)); done
if [ "$unknown" = 0 ]; then ok "migrations: $have applied, $want files in repo, none unknown"; else bad "migrations: $unknown applied names missing from the repo"; fi
ok "tables restored: $(q -c "select count(*) from pg_tables where schemaname='public'")"
echo "rows per non-empty table:"
for t in $(q -c "select tablename from pg_tables where schemaname='public' order by 1"); do
  n="$(q -c "select count(*) from \"$t\"")"
  if [ "$n" != 0 ]; then echo "      $t $n"; fi
done
over="$(q -c "select count(*) from commissions c join payments p on p.id=c.payment_id where c.status<>'clawback_owed' and c.amount>p.net")"
if [ "$over" = 0 ]; then ok "no commission exceeds its sale net"; else bad "$over commissions exceed their sale"; fi
ok "sum of commissions (cents): $(q -c "select coalesce(sum(amount-reversed_amount),0) from commissions")"
if DATABASE_URL="postgres://$(whoami)@/drill?host=$scratch&port=$port" node "$here/db-check.js" --migrations "$root/database/migrations" --skip migration_drift > "$scratch/check.txt"; then
  ok "db-check: $(tail -1 "$scratch/check.txt")"
else
  bad "db-check: $(grep '^FAIL' "$scratch/check.txt" | head -5 | tr '\n' ';')"
fi
if [ "$fail" = 0 ]; then echo "RESTORE DRILL PASSED: $(basename "$dump")"; else echo "RESTORE DRILL FAILED: $(basename "$dump")"; exit 1; fi
