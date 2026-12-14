# Backups, restore drill, RPO and RTO

## What backups exist today

Checked 14 Dec 2026 through the Railway API (read-only queries `volumeInstanceBackupList` and `volumeInstanceBackupScheduleList`) and on the operator machine.

| Data | Railway volume backups | Backup schedule | Logical dumps |
| --- | --- | --- | --- |
| Live database `Postgres-GMSw` (volume `postgres-volume-bdTj`) | none | none | one: `~/creator-army-backups/Postgres-GMSw-20261213T135621Z.dump` (342 KB, SHA-256 beside it), taken by hand |
| Demo database `Postgres-U7yO` (volume `postgres-volume-yNjR`) | none | none | none kept (the drill dumps and deletes) |
| Live media `creator-army-volume` (`/data`, 791 MB used) | none | none | not in any dump |

So today the live database has no automatic backup of any kind. A disk loss on `Postgres-GMSw` would lose everything since 13 Dec 2026 13:56 UTC, and uploaded media would be lost entirely. This is the most urgent owner item in this pack.

Tools already in the repo: `scripts/db-backup.sh` (logical dump over `railway ssh`, read back in full with `pg_restore -f /dev/null` inside the Postgres container so the client matches the server, copied here and matched against the SHA-256 taken there, 14 kept; any failure exits 1 and keeps nothing), `scripts/db-restore-drill.sh` (restores a dump into a throw-away local Postgres; needs PostgreSQL 18 client binaries, the machine has 16 and 17), and the new `scripts/restore-drill-railway.sh` below.

## Restore drill (demo, measured)

`scripts/restore-drill-railway.sh` dumps the demo database, restores it into a new scratch database `drill_<timestamp>` on the demo Postgres server, compares the row count of every table between the source and the copy, runs the full `scripts/db-check.js` integrity suite against the copy from inside `creator-army-demo`, then drops the scratch database (a trap drops it on any failure too). It refuses `Postgres-GMSw` and `creator-army`. The demo database is only read.

Run on 14 Dec 2026 05:43 UTC. Full output: [evidence/restore-drill-2026-12-14.txt](evidence/restore-drill-2026-12-14.txt).

| Measure | Result |
| --- | --- |
| Server | PostgreSQL 18.7 |
| Dump size | 1,232,304 bytes |
| pg_dump | 0.45 s |
| pg_restore into the scratch database | 2.3 s |
| Tables restored | 119 |
| Rows restored | 4,754, every table's count equal to the source |
| db-check on the copy | 0 FAIL, 1 WARN (`paid_inside_hold_window 1`, sample data predating the hold rule), 36 PASS |
| Wall clock, start to scratch database dropped | 21 s (16 s dump, restore and count over `railway ssh`, 5 s integrity check) |

## RPO and RTO

RPO is how much data a restore can lose. RTO is how long until the app serves again.

| | Today | After the owner items below |
| --- | --- | --- |
| RPO, live database | Unbounded: everything since the last hand-made dump (13 Dec 2026 13:56 UTC at the time of writing) | 24 hours with daily Railway backups or a daily `db-backup.sh` run |
| RPO, uploaded media | Total loss | 24 hours with daily volume backups on `creator-army-volume` |
| RTO, data restore | Measured on demo: 21 s to dump, restore and verify 4,754 rows. Live holds about a tenth of demo's rows (202 rows in the 13 Dec dump), so the data step is seconds | same |
| RTO, whole service | Not measured end to end. Repointing `DATABASE_URL` and redeploying is a Railway variable change, which this pack did not make. Measured parts: a demo deploy takes 42 to 54 s from upload to smoke check passing. Estimate for the full live procedure below, including a person reading this page: 15 to 30 minutes | same |

## Live restore procedure

Use only the newest good backup. Keep `DATA_KEY` and `HMAC_KEY` unchanged: data restored with different keys cannot be decrypted or searched.

Choose A when the Postgres server is healthy but data is wrong or lost (bad migration, bad manual change). Choose B when the server or its volume is gone.

### A. Restore into a new database on the same server

This is the path the drill exercises.

1. Stop writes: in Railway, open `creator-army`, Settings, and remove the public domain or scale replicas to 0. Note the time.
2. Get the dump. Either the newest file in `~/creator-army-backups/` (check `shasum -a 256 -c <file>.sha256`) or a Railway volume backup restored into a new volume.
3. Copy it into the Postgres container and restore into a new database:
   ```
   railway ssh -s Postgres-GMSw -- 'cat > /tmp/r.dump' < ~/creator-army-backups/<file>.dump
   railway ssh -s Postgres-GMSw -- 'createdb -U "$POSTGRES_USER" restored && pg_restore --no-owner --no-privileges --exit-on-error -U "$POSTGRES_USER" -d restored /tmp/r.dump && rm /tmp/r.dump'
   ```
   Copying a dump into the container this way was checked on demo: a 788,793 byte dump arrived with the same SHA-256.
4. Check it from inside the app service: run the step 2 command of `scripts/restore-drill-railway.sh` with the database name `restored`. Zero FAIL lines before you go on.
5. Change the database name at the end of `DATABASE_URL` on `creator-army` from the current name to `restored` (Railway, Variables). Railway redeploys. The app applies any newer migrations at boot.
6. `scripts/check-live.sh live`. Then bring the domain back or scale up.
7. Keep the old database for a week, then `dropdb` it.

### B. Restore into a new Postgres service

1. Stop writes as in A.1.
2. In Railway, add a PostgreSQL service in project `Brodie`. Do not delete or overwrite `Postgres-GMSw`.
3. Steps A.3 and A.4 against the new service (`-s <new service>`, database `$POSTGRES_DB`).
4. Set `DATABASE_URL` on `creator-army` to reference the new service's private URL. Railway redeploys.
5. A.6 and A.7.

Afterwards: run `scripts/db-check-railway.sh creator-army`, then reconcile Stripe for the gap between the backup time and the incident (see [runbooks/stripe-webhooks-stopped.md](runbooks/stripe-webhooks-stopped.md), replay step). Stripe events after the backup time are re-sent from the Stripe dashboard; the `stripe_events` and `payments` unique keys make replays safe.

## Owner items

1. Turn on Railway backups (dashboard only; the CLI has no backup command and the API schedule changes billing): project `Brodie`, service `Postgres-GMSw`, Backups tab, Daily and Weekly. Same for `creator-army-volume`. Confirm a first backup appears.
2. Run `scripts/db-backup.sh --railway Postgres-GMSw` daily from a machine that stays on, or approve a small Railway cron service to do it. Off-site copy needs a bucket and a key limited to it (`BACKUP_S3_URI`); none exists.
3. Install PostgreSQL 18 client binaries on the operator machine (`brew install postgresql@18`) so `scripts/db-restore-drill.sh` can read dumps from the version-18 server.
4. Keep `DATA_KEY` and `HMAC_KEY` in the password manager, apart from the dumps.
5. Run `scripts/restore-drill-railway.sh` monthly and file the output in `docs/engineering/evidence/`.

## Backup check, 14 Dec 2026

Run on demo (`Postgres-U7yO`), read-only: `BACKUP_DIR=<scratch> scripts/db-backup.sh --railway Postgres-U7yO` printed `backup ok` for a 1,232,583 byte dump in 14 s. The same dump cut to its first 600,000 bytes and read back in that container: `pg_restore -l` still exits 0 (it reads only the table of contents), `pg_restore -f /dev/null` fails with `could not read from input file: end of file`. That second check is the one the script now uses. The container's pg_restore is 18.7, the server's version. Locally, Homebrew pg_restore 17.9 reads these dumps; the 16.13 on PATH refuses them with `unsupported version (1.16)`, which is why the check runs in the container.
