# Continuous integration

Workflow: [.github/workflows/ci.yml](../../.github/workflows/ci.yml). Runs on every push to any branch, every pull request, and by hand (`workflow_dispatch`).

| Job | What it runs | Time |
| --- | --- | --- |
| `backend` | Node 22, `npm ci`, PostgreSQL 18 service container (the version Railway runs), the runner's own PostgreSQL binaries on `PATH` for the tests that start their own cluster, then `node --test --test-concurrency=1 tests/*.test.js` with `TEST_DATABASE_URL` set | about 5 min |
| `mobile` | `apps/mobile`: `npm ci`, `npx tsc --noEmit`, `npx jest --ci` | about 40 s |

With `TEST_DATABASE_URL` set, `tests/journeys.test.js` runs too. It crawls every console page and submits every button.

Two tests are skipped: one needs a Zoom sandbox account, the other only runs without `TEST_DATABASE_URL`.

Check the latest: `gh run list --workflow CI -L 5`, then `gh run view <id>`.

## How merges are blocked

GitHub cannot block a merge on this repository today. Branch protection and rulesets on a private repository need a paid GitHub plan; the API answers `403 Upgrade to GitHub Pro or make this repository public`. What blocks bad code now is the deploy gate: `scripts/deploy.sh` refuses any commit whose CI run is not green, so a red commit can be merged but cannot reach Railway through the script.

Owner item: move the repository to GitHub Team (or Pro on the personal account), then add a ruleset on `main` and `wire-engines`: require a pull request, require status checks `backend` and `mobile`, block force pushes.

## Run the same thing locally

```
npm ci
LC_ALL=en_US.UTF-8 npm test                                   # uses local initdb, journeys skipped
TEST_DATABASE_URL=postgres://you@localhost:5433/ci npm test   # CI parity, needs a TCP Postgres
cd apps/mobile && npm ci && npx tsc --noEmit && npx jest
```

The `TEST_DATABASE_URL` must be a TCP URL (`localhost`), not a socket path: one test builds a URL from it.
