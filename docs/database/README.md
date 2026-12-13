# Creator Army database

PostgreSQL on Railway. The app talks to it with `pg` (no ORM). Schema lives in `database/migrations/*.sql`, applied at boot by `backend/lib/db.js`.

## Where data lives

| What | Where |
| --- | --- |
| Railway project | `Brodie` (environment `production`) |
| Live app / database | service `creator-army` / `Postgres-GMSw` (volume `postgres-volume-bdTj`) |
| Demo app / database | service `creator-army-demo` / `Postgres-U7yO` |
| Server version | PostgreSQL 18.7 (Debian), `max_connections` 100, UTC |
| Uploaded media | volume `creator-army-volume` mounted at `/data` (`UPLOADS_DIR`), not in Postgres |
| Region | not exposed by the CLI. Read it in the Railway dashboard, service Settings. |
| Connection | `DATABASE_URL` on the private network (`*.railway.internal`). There is no public TCP proxy, so nothing outside Railway can connect. |

Secrets outside the database that make it readable: `DATA_KEY` (AES-256-GCM key for ciphertext columns) and `HMAC_KEY` (email, IP and handle lookups). A database backup without these two values cannot be decrypted or searched. Keep a copy of both in the owner's password manager, separate from the backups.

## Schema map

96 tables. Groups, with the keys that tie them together:

| Group | Tables | Notes |
| --- | --- | --- |
| People | `applications`, `creators`, `staff`, `staff_invites`, `contacts`, `deletion_requests` | `creators.application_id` unique FK. `creators.email_hmac` is how sign-in finds a creator. |
| Funnel and tracking | `clicks`, `registrations`, `touches`, `creator_links`, `link_templates`, `link_overrides`, `funnels*`, `funnel_views`, `page_events`, `workshops*` | `registrations.creator_id` is the attributed creator, `suggested_creator_id` + `needs_review` is the owner review queue. |
| Money | `payments`, `commissions`, `payment_credits`, `payout_requests`, `stripe_events`, `content_*` | See Money rules below. |
| Automation | `events`, `workflows*`, `workflow_runs`, `workflow_log`, `messages`, `message_templates`, `webhook_*`, `inbound_hooks*`, `jobs`, `owner_tasks`, `owner_alerts` | `events.dedupe_key` is unique, so an event fires once. |
| Mobile app | `mobile_*`, `magic_links`, `social_links`, `social_oauth_states` | Sessions and devices cascade on creator delete. |
| Content and hub | `hub_items`, `lesson_progress`, `creator_posts`, `content_campaigns`, `content_accounts`, `content_submissions`, `content_earnings`, `html_*`, `custom_fields`, `custom_values` | |
| Config and audit | `platform_settings`, `integrations`, `connectors`, `connector_tokens`, `config_changes`, `admin_audit`, `schema_migrations` | `admin_audit` and `config_changes` are append-only (migration 041). |

### Money rules the database enforces

- Money is `bigint` cents. There are no float or numeric money columns (checked). Rates are integer basis points.
- `payments`: `gross`, `fee`, `net` `>= 0`; `refunded_amount <= gross`; `stripe_charge_id` unique, so a charge cannot be recorded twice.
- `stripe_events.id` is the primary key: a replayed Stripe event is rejected by the insert.
- `commissions`: unique index on `payment_id` where status is not `clawback_owed` (one commission per sale), and a second unique index allows at most one open clawback per sale. A check ties sign and reversal to status.
- `payout_requests`: one open (`requested`) request per creator; `paid` needs a reference and `paid_at`.
- Hold: a commission is payable 14 days after the sale. This is computed (`payment.ts + 14 days`), not stored, in `backend/lib/rules.js`.
- All timestamps are `timestamptz`. The only `date` columns are `ghl_sync_state.start_on` and `synced_on` (calendar days).

### PII and how it is protected

Free text about a person is AES-256-GCM encrypted by the app (`v2:` prefix, the column name is bound in as additional authenticated data, so ciphertext cannot be moved between columns). Lookups use HMAC-SHA256 hashes, never the raw value.

| Protection | Columns |
| --- | --- |
| Encrypted (`*_enc`, 32 columns) | application and registration payloads, interview notes, contact profiles and custom fields, payout details, payment manual notes, message payloads, webhook secrets and bodies, staff email and profile, device tokens, social tokens, workflow context |
| Encrypted, no suffix | `creators.display_name`, `applications.decline_reason` |
| HMAC only | `email_hmac`, `ip_hmac`, `phone_hmac`, `to_hmac`, `handle_hmac` |
| Hashed | session, dashboard and invite tokens (`*_token_hash`), `creators.password_hash` |
| Plaintext, low sensitivity | `clicks.ua`, `touches.ua` (user agent), `creators.photo_url`, `payout_requests.payout_last3` (last 3 digits) |
| Plaintext free text to watch | `submissions.reason`, `content_submissions.reason` and `flag_note`, `content_campaign_members.decline_reason`, `payout_requests.cancel_reason`, `suppressions.reason`. Written by staff. Do not put personal details in them. |

`scripts/db-check.js` proves the encrypted columns hold only `v2:` values.

## Migrations

- Files are `NNN-name.sql`, applied in name order by `migrate()` at boot, each in its own transaction under advisory lock `724196318`, recorded in `schema_migrations`. Two instances booting together cannot both apply a file.
- Forward only, additive, idempotent (`IF NOT EXISTS`). Never edit an applied file. Never drop a column in the same release it stops being read.
- Inside a transaction `migrate()` sets `lock_timeout=10s`, so a DDL statement waits at most 10 seconds for a lock instead of queueing behind traffic. If it times out, the boot loop retries every 30 seconds.
- A file whose first line is `-- no-transaction` runs one statement at a time with no transaction, so it can use `CREATE INDEX CONCURRENTLY` (no write lock). Such files must be idempotent. An interrupted concurrent build leaves an invalid index; the runner drops and rebuilds it. Migration 040 is the example. Use this for any index on `clicks`, `registrations`, `touches`, `payments`, `events`, `messages`.
- Numbers: 001 to 032 existed; 040 and 041 are database hardening. Other branches pick their own numbers; the runner orders by name, so a gap or a late lower number is fine.
- Check a deploy: `scripts/db-check-railway.sh creator-army` reports `migration_drift`.

Added by hardening:

| File | What |
| --- | --- |
| `040-db-hot-indexes.sql` | `clicks (creator_id, ts DESC)`, `registrations (creator_id, ts DESC)`, review queue and relay queue partial indexes, `touches`, `payments`, payout FK indexes. EXPLAIN on 600k clicks: Parallel Seq Scan became Index Only Scan. |
| `043-affiliate-links.sql` | Affiliate links: `creator_slugs`, `creator_link_aliases`, `link_rules`, link columns on `creator_links` and `clicks` (`counted`, `filter_reason`), views `counted_clicks` and `counted_registrations`, commission review columns and `payable_at`, `creators.paused_at`, workshop ICS fields, `ca_extend_check()` helper for widening CHECK lists. Additive and idempotent. |
| `041-db-audit-append-only.sql` | Triggers refuse UPDATE, DELETE and TRUNCATE on `admin_audit` and `config_changes`. |

Connection settings (`poolConfig` in `backend/lib/db.js`): pool max 10 (`DB_POOL_MAX`, 1 to 40), connect timeout 5 s, idle timeout 30 s, client `query_timeout` 5 s (`DB_QUERY_TIMEOUT_MS`), server `statement_timeout` 5 s above that so abandoned queries are cancelled, `idle_in_transaction_session_timeout` 30 s, TCP keepalive on, `application_name=creator-army`. Railway allows 100 connections and a deploy briefly runs two instances, so 20 of 100 in use at the peak.

## Integrity checks

`node scripts/db-check.js` (needs `DATABASE_URL`) or `scripts/db-check-railway.sh creator-army` (runs inside the service, no URL needed). It runs in a `READ ONLY` transaction and prints counts only, never rows. FAIL means a promised invariant is broken (exit 1). WARN means look at it (legacy data, policy change). It covers: commission has a sale and a creator, no double commission per sale, no duplicate Stripe charge or event ids, commission never above sale net, paid commissions have `paid_at` and a paid payout, open payouts equal the sum of their lines, no commission paid inside the 14 day hold (WARN, because the rule dates from 12 Dec 2026), review-queue consistency, every foreign key has a parent, ciphertext columns are ciphertext, sequences are not behind their tables, invalid indexes, migration drift.

## Backups

Layers, in order of recovery speed:

1. Railway volume backups of `Postgres-GMSw` (owner switches on, see below). Whole-disk snapshots, fast restore.
2. Scripted logical backup, `scripts/db-backup.sh`. `pg_dump` custom format, run inside the Postgres container over `railway ssh` so the version matches, streamed to the operator machine, verified with `pg_restore -l`, SHA-256 written beside it, newest 14 kept (`BACKUP_KEEP`). Default folder `~/creator-army-backups` (mode 700).

   ```
   scripts/db-backup.sh --railway Postgres-GMSw     # live
   scripts/db-backup.sh --railway Postgres-U7yO     # demo
   ```
3. Off-site copy. Set `BACKUP_S3_URI=s3://bucket/prefix` and the script uploads each dump with the `aws` CLI. Not configured: the owner must provide a bucket (S3, Backblaze B2 or Cloudflare R2 all work through the S3 API) and an access key limited to that bucket, stored as an environment variable on the machine that runs the script. No account was created.
4. Uploaded media on `/data` is not in the dump. Include `creator-army-volume` in volume backups.

A dump holds ciphertext and hashes, which is why `DATA_KEY` and `HMAC_KEY` must be saved separately.

Schedule: run `scripts/db-backup.sh --railway Postgres-GMSw` daily from the operator machine (cron or launchd) and run the drill weekly. `railway ssh` needs a logged-in CLI, so this stops when the machine is off. A cron service inside Railway would remove that; it needs the owner to approve a new service.

### Turn on Railway volume backups (dashboard only)

The Railway CLI 5.x has no backup command. The GraphQL API has schedule mutations but needs an account token and the schedule changes billing, so this was left for the owner.

1. railway.com, open project **Brodie**.
2. Click service **Postgres-GMSw**, then the **Backups** tab.
3. Choose a schedule: **Daily** and **Weekly**. Tick both and note the retention Railway shows next to each.
4. Repeat on the volume of **creator-army** (`creator-army-volume`) for uploaded media.
5. Confirm a first backup appears in the list. Use **Restore** only into a new volume (see below).

### Restore

Drill (proves a dump restores, changes nothing): `scripts/db-restore-drill.sh [dump]`. It restores into a throw-away local Postgres and checks checksum, restore errors, migrations, row counts, commission sums, and the full `db-check` suite. Latest result: demo dump (3,534 rows, 96 tables) and live dump (202 rows) both PASS.

Real restore of live:

1. Stop writes: scale `creator-army` to 0 or pause the deployment.
2. Create a new Postgres service in the same project. Do not overwrite `Postgres-GMSw`.
3. `pg_restore --no-owner --no-privileges -d <new database> <dump>` from a machine that can reach it (use `railway ssh` into the new service and pipe the file in, or a temporary TCP proxy that you delete afterwards).
4. Run `scripts/db-check-railway.sh` style check against it (set `DATABASE_URL` and run `node scripts/db-check.js`). All FAIL must be zero.
5. Point `DATABASE_URL` of `creator-army` at the new service, redeploy. The app applies any missing migrations at boot.
6. Keep the old service for a week, then remove it.

Restoring needs the same `DATA_KEY` and `HMAC_KEY` the data was written with.

## Retention

- `inbound_hook_seen` is purged by age; `mobile_requests` older than 24 h and `social_oauth_states` older than 1 h are deleted by the app.
- Everything else is kept until a creator deletion request is processed (`deletion_requests`, processed from the owner queue). There is no automatic purge of `clicks`, `events`, `jobs` or `messages`. At current volume (14 MB database) that is fine. Decide a retention window before these pass about 5 million rows; BRIN or monthly partitions are the next step for `clicks` and `events`.
- Backups: 14 dumps locally. Railway schedule retention per the dashboard settings above.

## Runbook: database is down

What the app does by itself:

- **At boot**, if `DATABASE_URL` is unreachable or migration fails, the server still starts and answers (`runtime.refresh` retries every 30 s). Database-backed routes return 503, and the log shows one line `system: DATABASE_URL connect/migration failed <ErrorName> <code>` (repeated only when it changes). When the database returns the next retry migrates, seeds, and flips to ready with no restart.
- **Mid-request**, a connection-class error (SQLSTATE 08xxx, 57Pxx, ECONN, timeout) returns 503 and marks the system not ready; the same loop reconnects. Other database errors return 500 and do not take the system down.
- **Stuck queries** are cancelled by the server after `query_timeout + 5 s`. Idle-in-transaction sessions are killed after 30 s.

What to do:

1. Railway dashboard, `Postgres-GMSw`: Deployments and Metrics. Is it Online, out of disk, out of memory?
2. App logs for `creator-army`: look for the `system:` line and its code (`ECONNREFUSED`, `57P01` admin shutdown, `53300` too many connections, `28P01` bad password, `ENOTFOUND` wrong host).
3. Postgres restarting after a crash: wait. Recovery of a small database takes seconds.
4. `53300` too many connections: redeploy `creator-army` (drops its pool), and check nothing else uses `Postgres-GMSw`.
5. Disk full: grow the volume in the dashboard; the database is 14 MB so this means something unexpected is writing.
6. Data lost or corrupt: restore from the newest Railway backup or logical dump (Restore section). Then run `scripts/db-check-railway.sh creator-army`.
7. After any recovery, run `scripts/db-check-railway.sh creator-army`. Zero FAIL means commissions, payouts and sequences are consistent.
