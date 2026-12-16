# Creator Army

Creator Army is the creator programme for AI Distribution. Creators share a tracked link, the link opens a free live Zoom workshop, and the system credits the creator when someone they referred becomes a partner.

The owner approves each sale, sees what each creator has earned and who to pay. The software never moves money.

| Part | Who uses it | Address | Code |
|---|---|---|---|
| Admin portal | Owner and team | `/admin` | [apps/admin-portal](apps/admin-portal) |
| Creator portal | Creators, on the web | `/hub` | [apps/creator-portal](apps/creator-portal) |
| iPhone app | Creators, on their phone | not in the App Store yet | [apps/mobile](apps/mobile) |
| Public pages | Visitors | `/` | [apps/landing](apps/landing) |

One Node 22 server and one Postgres database run all of it. The server has a single dependency, `pg`.

## Run it

You need Node 22 and Postgres.

```bash
npm install
cp .env.example .env
```

Fill in `.env`. [onboarding.md](docs/engineering/onboarding.md) has a command that writes safe local values. Then start the server and open http://localhost:3000/admin.

```bash
node --env-file=.env backend/server.js
```

For the iPhone app with made-up data:

```bash
cd apps/mobile
npm install
npm run mock
npx expo start
```

`npm run mock` keeps running, so use a second terminal for the last line.

## Test it

The server tests start their own temporary Postgres, so `initdb` and `pg_ctl` must be on your PATH.

```bash
LC_ALL=C npm test
```

```bash
cd apps/mobile
npm run typecheck
npm test
```

GitHub runs both sets on every push. Two server tests are skipped unless their setup is present. One of them needs a Zoom test account.

## Release it

`scripts/deploy.sh` sends a commit to the demo site. Adding `--live` backs up the live database and then updates the live site. It refuses a commit that has unsaved changes, is not on GitHub, or has failing tests.

Pushing to GitHub does not update the live site. Read [deploy.md](docs/engineering/deploy.md) first, and [rollback.md](docs/engineering/runbooks/rollback.md) if something goes wrong.

## Find your way around

| Folder | What is in it |
|---|---|
| `apps/` | The portals, the iPhone app and the public pages |
| `backend/server.js` | Routes, security headers and static files |
| `backend/lib/` | One file per area: links, workshops, payouts, team and so on |
| `backend/engine/` | Tracking, credit, workflows and messages |
| `database/migrations/` | Database changes, applied in order when the server starts |
| `shared/frontend/` | Styles, scripts and pictures used by more than one part |
| `content/` | Creator agreement, disclosure wording and starter landing pages |
| `scripts/` | Release, backup and demo tools |
| `tests/` | Server tests |

| If you want to | Read |
|---|---|
| Set up and make a first change | [onboarding.md](docs/engineering/onboarding.md) |
| See how the system fits together | [architecture.md](docs/engineering/architecture.md) |
| Find a page or its address | [pages](docs/pages.md) |
| Understand who gets credit for a sale | [tracking](docs/tracking/README.md) |
| Look up a table | [database](docs/database/README.md) |
| Fix something that broke | [engineering pack and runbooks](docs/engineering/README.md) |
| Work on the app | [mobile README](apps/mobile/README.md) |

## Rules

- Keep passwords, keys and customer details out of the repo. `.env.example` lists setting names only.
- Credit and pay are decided in `backend/lib/store.js`, `payments.js` and `payouts.js`. The rules are in [tracking](docs/tracking/README.md). A new screen takes its numbers from `backend/engine/attribution/read.js`, and a test fails if it counts them itself.
- Names, emails and phone numbers are encrypted in the database. Keep it that way for any new field.
