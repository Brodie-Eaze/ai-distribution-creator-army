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
3. the GitHub Actions `CI` run for that exact commit is not `success`. The one exception is `--ref` to a commit that this script deployed before (Railway keeps its `git <sha>` tag; the script reads the whole history, not only the newest 20). A commit that predates CI and was never deployed by this script, such as `1d3cb645`, is refused: the way back to it is the Railway dashboard Rollback (see [runbooks/rollback.md](runbooks/rollback.md)). Every deploy since `14269064` (live, 14 Dec 2026) is tagged, so `--ref` works for each of them.
4. with `--live`, the commit is not on `origin/wire-engines`, the reviewed branch. Green CI on another branch is not a review.

Then it uploads `git archive <commit>`, not the working folder, so untracked files on the machine can never reach Railway. Each deployment is tagged `git <sha>` (Railway keeps it in `meta.cliMessage`), so `railway deployment list -s <service> --limit 1000 --json` shows exactly which commit is serving. If `railway up` fails it stops at once. Otherwise it notes the deployment ids that existed before the upload and waits on the one new deployment with this tag, so an older deployment of the same commit (a redeploy, a rollback, demo then live) can neither pass nor fail it. It waits for `SUCCESS` (or fails on `FAILED`, `CRASHED`, `REMOVED`, or 15 minutes), then runs `scripts/check-live.sh`.

These rules are checked by `tests/deploy-script.test.js`, which runs the script against fake `railway` and `gh` commands in a throw-away repository (it never reaches Railway or GitHub).

For `--live` it also runs `scripts/db-backup.sh --railway Postgres-GMSw` before the upload, because migrations run at boot. The dump is read back in full (`pg_restore -f /dev/null`) inside the Postgres container, by that server's own pg_restore, and the copy on this machine must match the SHA-256 taken there. If any of that fails, live is not deployed.

`scripts/check-live.sh demo|live|<url>` is read-only (GET only, nothing written, no alert raised): `/healthz` must say `"ok":true`, and the landing page, admin sign-in, creator sign-in, app web build and an unknown creator link must answer as expected.

## Before and during a release

- Record no payouts while a release is running. For a moment the old and new servers overlap, and an old one may not have a newer payout check.
- Run `scripts/tracking-reconcile.js --detail` before the first live payout on a version. It must list no paid payout without a line list ([wrong payout](runbooks/wrong-payout.md)).
- An index build (`CREATE INDEX CONCURRENTLY`) can make the server that is still running answer 503 for up to 30 seconds, if that server is older than commit `88ae6fee`.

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

Live was first deployed by this script at `14269064` (14 Dec 2026).

## Owner items

- Set the Railway healthcheck path of `creator-army` and `creator-army-demo` to `/healthz` (service Settings, Deploy). Railway then marks a deployment failed when `/healthz` does not answer 200 within the healthcheck timeout, instead of reporting `SUCCESS` for an app that cannot reach its database. It is a service setting, so it was not changed here.
