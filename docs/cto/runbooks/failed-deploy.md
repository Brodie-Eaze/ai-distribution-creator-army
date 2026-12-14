# Runbook: a deploy failed

Symptoms: `scripts/deploy.sh` stopped with `FAIL`, or `scripts/check-live.sh` fails after a deploy, or Railway shows the newest deployment as `FAILED` or `CRASHED`.

## 1. Where did it stop?

| Message | What it means | Live affected? |
| --- | --- | --- |
| `REFUSED: ...` | a gate refused before upload (dirty tree, not pushed, CI not green) | no. Fix the cause and rerun. |
| `demo deploy failed. Live was not touched.` | the demo build or boot failed | no |
| `demo smoke check failed. Live was not touched.` | demo booted but a page or `/healthz` is wrong | no |
| `live backup failed, live not deployed` | `db-backup.sh` could not dump live | no |
| `live deploy failed` | the live build or boot failed | maybe: see 2 |
| `LIVE SMOKE CHECK FAILED` | live booted but is not healthy | yes: roll back now, [rollback.md](rollback.md) |

## 2. Read the logs

```
railway deployment list -s creator-army --json | jq -r '.[:3][] | "\(.id) \(.status) \(.meta.cliMessage // "no tag")"'
railway logs -s creator-army --deployment <id> | tail -100
```

Search for `"level":"error"`. The common causes:

- Build failed (Railpack): usually `package-lock.json` out of step with `package.json`. Run `npm ci` locally; fix; commit.
- `system: missing or invalid DATA_KEY, ...`: a variable is missing on the service. The app still starts and answers 503 on database routes. Check the variable names in [../security.md](../security.md).
- `system: DATABASE_URL connect/migration failed ...`: the database is down or a migration failed. A failed migration rolls back its own transaction and the boot loop retries every 30 s. Read [../../database/README.md](../../database/README.md), "Runbook: database is down".
- Crash loop: Railway restarts up to 10 times (`ON_FAILURE`), then marks it `CRASHED`.

## 3. Recover

- Demo only: fix forward, commit, push, wait for CI, `scripts/deploy.sh`.
- Live unhealthy: [rollback.md](rollback.md) first, investigate after. Then `scripts/check-live.sh live`.
- A migration already ran on live and the old code cannot run against it: do not try to undo the migration. Forward-fix (see [rollback.md](rollback.md), Migrations).
