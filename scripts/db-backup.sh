#!/usr/bin/env bash
# Logical backup of the Creator Army database: pg_dump custom format, timestamped, checksummed, verified, with retention.
#
# Two ways to reach the database:
#   scripts/db-backup.sh --railway Postgres-GMSw     dump runs INSIDE the Railway Postgres container (right pg_dump version,
#                                                    private network), is fully read back there with that server's own
#                                                    pg_restore, then copied here over `railway ssh` and checked against the
#                                                    SHA-256 taken there. Reads the database only.
#   DATABASE_URL=postgres://... scripts/db-backup.sh dump over a normal connection (needs a reachable URL, e.g. a TCP proxy),
#                                                    read back here with the local pg_restore, which must be the server's major
#                                                    version or newer (PG_BIN). An older one cannot read the dump and fails.
# Verification reads every data block (pg_restore -f /dev/null), so a dump cut off halfway fails. Any failure: no backup, exit 1.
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
die() { echo "backup failed: $*" >&2; exit 1; }
if [ "$mode" = railway ]; then
  ssh_pg() { railway ssh -s "$service" -- "$1" 2> >(grep -v '^Using SSH key' >&2); }
  remote="/tmp/ca-backup-$stamp-$$.dump"
  trap 'rm -f "$tmp"; ssh_pg "rm -f $remote" >/dev/null 2>&1 || true' EXIT
  # The checksum is printed only when pg_dump and a full read-back both succeeded. Exit codes over `railway ssh` are not relied on.
  said="$(ssh_pg "set -e; pg_dump -Fc --no-owner --no-privileges -U \"\$POSTGRES_USER\" -d \"\$POSTGRES_DB\" > $remote
    pg_restore -f /dev/null $remote; echo \"verified \$(sha256sum $remote | cut -d' ' -f1)\"")" || true
  want="$(sed -n 's/^verified \([0-9a-f]\{64\}\)$/\1/p' <<<"$said")"
  [ -n "$want" ] || die "the dump did not pass a full pg_restore read-back inside $service"
  ssh_pg "cat $remote" > "$tmp" || true
  [ "$(shasum -a 256 "$tmp" | cut -d' ' -f1)" = "$want" ] || die "the copy here does not match the verified dump in $service (cut off in transit?)"
else
  trap 'rm -f "$tmp"' EXIT
  : "${DATABASE_URL:?set DATABASE_URL or use --railway <postgres-service>}"
  "${pgbin}pg_dump" -Fc --no-owner --no-privileges -d "$DATABASE_URL" > "$tmp"
  "${pgbin}pg_restore" -f /dev/null "$tmp" || die "the dump did not pass a full pg_restore read-back (a local pg_restore older than the server cannot read it: set PG_BIN)"
fi
[ "$(head -c 5 "$tmp")" = "PGDMP" ] || die "output is not a pg_dump archive"
mv "$tmp" "$out"
if [ "$mode" = railway ]; then ssh_pg "rm -f $remote" >/dev/null 2>&1 || true; fi
trap - EXIT
( cd "$dir" && shasum -a 256 "$(basename "$out")" > "$(basename "$out").sha256" )
echo "backup ok: $out ($(wc -c < "$out" | tr -d ' ') bytes)"
if [ -n "${BACKUP_S3_URI:-}" ]; then aws s3 cp "$out" "${BACKUP_S3_URI%/}/$(basename "$out")" --only-show-errors && echo "uploaded to off-site storage"; fi
# Retention: keep the newest $keep dumps for this label, delete the rest with their checksums.
ls -1t "$dir/$label"-*.dump 2>/dev/null | tail -n +$((keep + 1)) | while read -r old; do rm -f "$old" "$old.sha256"; echo "retention: removed $(basename "$old")"; done
