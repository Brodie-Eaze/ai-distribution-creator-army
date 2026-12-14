# Deploying

`scripts/deploy.sh` is the only supported way to put code on Railway. It deploys the demo first, smoke checks it, and touches live only when you pass `--live`.

```
scripts/deploy.sh                 # HEAD to creator-army-demo, then smoke check
scripts/deploy.sh --live          # the same, then a live database backup, HEAD to creator-army, smoke check live
scripts/deploy.sh --ref <commit>  # an older commit (rollback), see runbooks/rollback.md
```

It refuses, before anything is uploaded, when:

1. a tracked file has staged or unstaged changes,
2. the commit is not on `origin`,
3. the GitHub Actions `CI` run for that exact commit is not `success`. The one exception is `--ref` to a commit that Railway has run before (its sha is in a deployment message), so a rollback is never blocked by an older commit predating CI.

Then it uploads `git archive <commit>`, not the working folder, so untracked files on the machine can never reach Railway. Each deployment is tagged `git <sha>` (Railway keeps it in `meta.cliMessage`), so `railway deployment list -s <service> --json` shows exactly which commit is serving. It waits for Railway to report `SUCCESS` (or fails on `FAILED`, `CRASHED`, `REMOVED`, or 15 minutes), then runs `scripts/check-live.sh`.

For `--live` it also runs `scripts/db-backup.sh --railway Postgres-GMSw` before the upload, because migrations run at boot. If the backup fails, live is not deployed.

`scripts/check-live.sh demo|live|<url>` is read-only (GET only, nothing written, no alert raised): `/healthz` must say `"ok":true`, and the landing page, admin sign-in, creator sign-in, app web build and an unknown creator link must answer as expected.

## Tested on demo, 14 Dec 2026

Full output: [evidence/deploy-rollback-2026-12-14.txt](evidence/deploy-rollback-2026-12-14.txt).

| Test | Result |
| --- | --- |
| Deploy HEAD `dc6c3959` | CI green, deployed, smoke passed, 53 s end to end |
| Refuse a commit with no CI run that never ran on Railway (`1d3cb645`) | refused before upload |
| Refuse with a tracked file modified | refused before upload, file restored |
| Roll back to the previous deployed commit `2fc6fdb5` | deployed, smoke passed, 42 s; Railway shows `git 2fc6fdb5...` serving |
| Roll forward to `dc6c3959` | deployed, smoke passed, 54 s |
| Availability during a deploy | `/healthz` polled every second for 150 s: 84 answered 200, 2 got no answer within 3 s. The app has a volume attached, so Railway stops the old container before the new one serves. Expect a few seconds of failed requests per deploy. |

`--live` was not run. Live is still on the deployment made before this pack (no commit tag).

## Owner items

- Set the Railway healthcheck path of `creator-army` and `creator-army-demo` to `/healthz` (service Settings, Deploy). Railway then marks a deployment failed when `/healthz` does not answer 200 within the healthcheck timeout, instead of reporting `SUCCESS` for an app that cannot reach its database. It is a service setting, so it was not changed here.
- The first `scripts/deploy.sh --live` is the owner's call. It will apply any migrations newer than live's current code at boot; the backup taken just before it is the way back.
