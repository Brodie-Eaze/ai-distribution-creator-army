# Continuous integration

Workflow: [.github/workflows/ci.yml](../../.github/workflows/ci.yml). Runs on every push to any branch, every pull request, and by hand (`workflow_dispatch`).

| Job | What it runs | Time |
| --- | --- | --- |
| `backend` | Node 22, `npm ci`, PostgreSQL 18 service container (the version Railway runs), the runner's own PostgreSQL binaries on `PATH` for the tests that start their own cluster, then `node --test --test-concurrency=1 tests/*.test.js` with `TEST_DATABASE_URL` set | about 2 min |
| `mobile` | `apps/mobile`: `npm ci`, `npx tsc --noEmit`, `npx jest --ci` | about 40 s |

With `TEST_DATABASE_URL` set, `tests/journeys.test.js` runs too. It crawls every console page and submits every button. Locally it is skipped unless you set that variable, which is why it had never run: the first CI run ([49221521318](https://github.com/Brodie-Eaze/ai-distribution-creator-army/actions/runs/49221521318)) failed on five buttons that refuse the crawler's filler input with a reason. Those five are now named in the test (`REFUSED_OK`); any other refusal still fails.

## Results

| Run | Commit | Result |
| --- | --- | --- |
| [49221521318](https://github.com/Brodie-Eaze/ai-distribution-creator-army/actions/runs/49221521318) | `da7a19a4` | failed: journeys test, see above. Mobile passed. |
| [49222057516](https://github.com/Brodie-Eaze/ai-distribution-creator-army/actions/runs/49222057516) | `2fc6fdb5` | passed. Backend 608 tests: 606 pass, 2 skipped (a Zoom sandbox test, and a cleanup test that only runs without `TEST_DATABASE_URL`). Mobile 12 suites, 101 tests. |
| [49222788903](https://github.com/Brodie-Eaze/ai-distribution-creator-army/actions/runs/49222788903) | `dc6c3959` | passed |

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
