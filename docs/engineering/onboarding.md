# Engineer onboarding: run, test, deploy

Followed from a clean clone on 14 Dec 2026 (macOS, Node 22, PostgreSQL 17 from Homebrew): clone and install 50 s, server up with sample data, full test suite 53 s with 606 of 608 passing and 2 skipped. Log: [evidence/onboarding-clean-clone-2026-12-14.txt](evidence/onboarding-clean-clone-2026-12-14.txt).

## 0. Prerequisites

- Node 22 (`node --version`; `package.json` requires `>=22 <23`)
- PostgreSQL 17 or 18 binaries on `PATH` (`initdb --version`). macOS: `brew install postgresql@17`, then add `$(brew --prefix postgresql@17)/bin` to `PATH`.
- For deploys only: `gh` and `railway` CLIs, both logged in, and access to the Railway project `Brodie`.

Set a UTF-8 locale in the shell (Postgres refuses to start without one on macOS): `export LC_ALL=en_US.UTF-8`.

## 1. Clone and install (1 minute)

```
git clone https://github.com/Brodie-Eaze/ai-distribution-creator-army.git
cd ai-distribution-creator-army
git checkout wire-engines
npm ci
```

The server has one dependency (`pg`). The iPhone app has its own install in `apps/mobile` (see `apps/mobile/README.md`).

## 2. Run it locally with sample data (3 minutes)

Start a throw-away Postgres outside the repo:

```
initdb -D ~/.creator-army-pg --auth=trust --no-locale -E UTF8
pg_ctl -D ~/.creator-army-pg -l ~/.creator-army-pg/log -o "-h localhost -p 5433" -w start
createdb -h localhost -p 5433 creator_army
```

Write a local `.env` (ignored by git; never commit it):

```
cat > .env <<EOF
DATABASE_URL=postgres://$USER@localhost:5433/creator_army
DATA_KEY=$(openssl rand -hex 32)
HMAC_KEY=$(openssl rand -hex 32)
ADMIN_PASSWORD=local-only-password
DEMO_CREATOR_PASSWORD=local-only-creator-password
PUBLIC_URL=http://localhost:3000
DEMO_MODE=1
EOF
```

`DEMO_MODE=1` fills the empty database with sample creators and strips every key that could call GHL, Stripe, Zoom, email or SMS. Keep the same `DATA_KEY` and `HMAC_KEY` between runs, or the data already written cannot be read.

Start the server:

```
set -a; . ./.env; set +a
npm start
```

Check it: `curl localhost:3000/healthz` answers `{"ok":true,...}`. Open `http://localhost:3000/admin` and sign in with `local-only-password`. The landing page is `/`, the creator portal `/hub`, the app web build `/app/`.

## 3. Test (1 minute)

```
LC_ALL=en_US.UTF-8 npm test
```

Each test file starts its own Postgres cluster with `initdb` (or uses `TEST_DATABASE_URL` when set) and drops it after. Expect 608 tests, 606 pass, 2 skipped: the console journey crawl needs `TEST_DATABASE_URL`, and one Zoom test needs the real Zoom sandbox. To match CI exactly, point `TEST_DATABASE_URL` at a TCP Postgres, for example `TEST_DATABASE_URL=postgres://$USER@localhost:5433/creator_army npm test`. More in [ci.md](ci.md).

Mobile: `cd apps/mobile && npm ci && npx tsc --noEmit && npx jest`.

## 4. Ship (5 minutes)

1. Branch, commit, push. CI runs on the push (`gh run list -L 1`).
2. When CI is green: `scripts/deploy.sh`. It deploys the demo service and smoke checks it.
3. Live is the owner's decision: `scripts/deploy.sh --live`.

Details and what each refusal means: [deploy.md](deploy.md). If anything goes wrong: [runbooks/failed-deploy.md](runbooks/failed-deploy.md).

## Where things are

- Server entry: `backend/server.js`. Business rules: `backend/lib/rules.js`. Money: `backend/lib/payments.js`, `backend/lib/payouts.js`.
- Schema: `database/migrations/` (forward only; read [docs/database/README.md](../database/README.md) before adding one).
- Owner console views: `apps/admin-portal/backend/`. Creator portal: `apps/creator-portal/`. iPhone app: `apps/mobile/`.
- Architecture: [architecture.md](architecture.md).

Stop the local database when done: `pg_ctl -D ~/.creator-army-pg stop`.
