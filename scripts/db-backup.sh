#!/usr/bin/env bash
# Logical backup of the Creator Army database: pg_dump custom format, timestamped, checksummed, verified, with retention.
#
# Two ways to reach the database:
#   scripts/db-backup.sh --railway Postgres-GMSw     dump runs INSIDE the Railway Postgres container (right pg_dump version,
#                                                    private network) and streams to this machine over `railway ssh`. Read-only.
#   DATABASE_URL=postgres://... scripts/db-backup.sh dump over a normal connection (needs a reachable URL, e.g. a TCP proxy).
#
# Env: BACKUP_DIR (default ~/creator-army-backups)   BACKUP_KEEP (default 14, newest dumps kept per label)
#      BACKUP_LABEL (default: service name or "db")  BACKUP_S3_URI (optional, e.g. s3://bucket/prefix, needs the aws CLI + owner credentials)
#      PG_BIN (dir holding pg_restore for verification, default: newest Homebrew postgresql, else PATH)
# Never prints DATABASE_URL. The dump holds ciphertext and hashes only; DATA_KEY and HMAC_KEY are NOT in it (see docs/database/README.md).
set -euo pipefail
umask 077
mode=url; service=""
if [ "${1:-}" = "--railway" ]; then mode=railway; service="${2:?Postgres service name, e.g. Postgres-GMSw}"; fi
label="${BACKUP_LABEL:-${service:-db}}"
dir="${BACKUP_DIR:-$HOME/creator-army-backups}"; keep="${BACKUP_KEEP:-14}"
for b in "${PG_BIN:-}" /opt/homebrew/opt/postgresql@18/bin /opt/homebrew/opt/postgresql@17/bin /usr/lib/postgresql/17/bin; do
  if [ -n "$b" ] && [ -x "$b/pg_restore" ]; then PG_BIN="$b"; break; fi
done
pgbin="${PG_BIN:+$PG_BIN/}"
mkdir -p "$dir"; chmod 700 "$dir"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"; out="$dir/$label-$stamp.dump"; tmp="$out.partial"
trap 'rm -f "$tmp"' EXIT
if [ "$mode" = railway ]; then
  railway ssh -s "$service" -- 'pg_dump -Fc --no-owner --no-privileges -U "$POSTGRES_USER" -d "$POSTGRES_DB"' > "$tmp" 2> >(grep -v '^Using SSH key' >&2)
else
  : "${DATABASE_URL:?set DATABASE_URL or use --railway <postgres-service>}"
  "${pgbin}pg_dump" -Fc --no-owner --no-privileges -d "$DATABASE_URL" > "$tmp"
fi
[ "$(head -c 5 "$tmp")" = "PGDMP" ] || { echo "backup failed: output is not a pg_dump archive" >&2; exit 1; }
"${pgbin}pg_restore" -l "$tmp" > /dev/null || { echo "backup failed: archive does not list" >&2; exit 1; }
mv "$tmp" "$out"; trap - EXIT
( cd "$dir" && shasum -a 256 "$(basename "$out")" > "$(basename "$out").sha256" )
echo "backup ok: $out ($(wc -c < "$out" | tr -d ' ') bytes)"
if [ -n "${BACKUP_S3_URI:-}" ]; then aws s3 cp "$out" "${BACKUP_S3_URI%/}/$(basename "$out")" --only-show-errors && echo "uploaded to off-site storage"; fi
# Retention: keep the newest $keep dumps for this label, delete the rest with their checksums.
ls -1t "$dir/$label"-*.dump 2>/dev/null | tail -n +$((keep + 1)) | while read -r old; do rm -f "$old" "$old.sha256"; echo "retention: removed $(basename "$old")"; done
