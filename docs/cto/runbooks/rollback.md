# Runbook: roll back a deploy

Tested on demo on 14 Dec 2026: roll back from `dc6c3959` to `2fc6fdb5`, smoke passed, 42 s; roll forward, smoke passed, 54 s. Output: [../evidence/deploy-rollback-2026-12-14.txt](../evidence/deploy-rollback-2026-12-14.txt). Not run on live.

## Code

1. Find the last good commit. Railway tags every deployment made by `scripts/deploy.sh` with it:
   ```
   railway deployment list -s creator-army --limit 1000 --json | jq -r '.[:8][] | "\(.createdAt) \(.status) \(.meta.cliMessage // "untagged")"'
   ```
2. Deploy it, demo first:
   ```
   scripts/deploy.sh --ref <sha>            # demo
   scripts/deploy.sh --ref <sha> --live     # then live
   ```
   `--ref` is allowed without a green CI run only when this script deployed that commit before (every deploy from `14269064` on). Older commits, such as `1d3cb645`, are refused: use the dashboard Rollback below. The tree must still be clean, and `--live` takes only commits on `origin/wire-engines`.
3. `scripts/check-live.sh live`.
4. Fix forward on a new commit, CI, deploy as normal.

Faster when the script itself is the problem: Railway dashboard, `creator-army`, Deployments, the last good one, the three-dot menu, Rollback. This redeploys that build as it was. Deployments made before 14 Dec 2026 carry no commit tag; match them by time against `git log`.

A deploy causes a few seconds of failed requests (the service has a volume, so the old container stops before the new one serves). Measured on demo: 2 failed probes in 150 s.

## Migrations: forward-fix only

Migrations are forward only and are never reversed. `database/migrations/*.sql` are additive and idempotent (`IF NOT EXISTS`), applied at boot in name order, each in its own transaction, recorded in `schema_migrations`. There are no down files and the runner has no rollback.

Why this is safe for code rollbacks: the rules in [../../database/README.md](../../database/README.md) mean older code keeps working on a newer schema. Never drop or rename a column in the same release that stops reading it; add first, switch reads, drop in a later release.

When a migration is wrong:

1. Do not edit the applied file and do not delete its `schema_migrations` row.
2. Write a new migration with the next free number that corrects the schema or data, idempotent, in a transaction (or `-- no-transaction` for `CREATE INDEX CONCURRENTLY`).
3. Test it in `tests/db-hardening.test.js` style against a database restored from a recent dump (`scripts/restore-drill-railway.sh` shows the restore).
4. Deploy normally.

When a migration destroyed data: restore, [database-restore.md](database-restore.md).
