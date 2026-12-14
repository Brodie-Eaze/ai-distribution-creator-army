# AI Distribution · Creator Army

Creator Army is how AI Distribution gets its audience to show up. Creators post content in their own voice. Every post carries a tracked link. The link sends people to a free live Zoom workshop. When someone a creator referred joins as a partner (a new sale), the creator earns 5% of the cash collected, net of Stripe fees.

The system tracks every step, shows the owner what each creator is owed, and tells the owner what to pay. It never moves money. The owner pays creators by hand.

There are three products and one backend behind them.

| Product | Who uses it | URL or home |
|---|---|---|
| [Admin portal](#1-admin-portal) | The owner and the team | `/admin` |
| [Creator portal](#2-creator-portal) | Creators, on the web | `/hub` |
| [iPhone app](#3-iphone-app) | Creators, on their phone | `apps/mobile` |

The public landing page is served at `/` and the web build of the app at `/app/`.

Engineering (run, test, deploy, backups, runbooks, security): [docs/cto/README.md](docs/cto/README.md).

## How the money and attribution work

```mermaid
flowchart TD
  A[Creator posts with a tracked link] --> B[Someone clicks the link]
  B --> C[Click and touch recorded against the creator]
  C --> D[Visitor signs up for a free live workshop]
  D --> E[Visitor attends the workshop]
  E --> F[Visitor joins as a partner: a new sale]
  F --> G[Stripe payment arrives by webhook]
  G --> H[Fees read from Stripe, net cash worked out]
  H --> I[Commission created: 5% of net, tied to the creator whose touch is inside the 90 day window]
  I --> J[Held for 14 days]
  J --> K[Payable]
  K --> L[Owner pays the creator by hand, marks it paid in the admin portal]
```

The rules, all in `backend/lib/rules.js`:

- Rate: 500 basis points, which is 5%, applied to cash collected net of Stripe fees. A per-creator override is fixed on each commission when it is created.
- Attribution: the last click inside a 90 day window before the sale wins.
- Hold: each commission waits 14 days before it can be paid.
- Refunds reverse commission in proportion to the amount refunded.
- Creators see the word commission and a dollar amount. The rate, gross, fees and net show in the admin portal only.
- Money is integer cents in code (BigInt for the arithmetic).
- Nothing in the codebase sends money. The system computes, records and instructs. Stripe is read only.

Creators can also earn from content campaigns (flat per post or per 1,000 views). Those rules are also in `rules.js` and are separate from referral commission.

Screenshots below are from the demo instance (`DEMO_MODE=1`, `scripts/demo-seed.js`), which runs on sample data only and never calls GHL, Stripe, Zoom, email or SMS.

## The three products

### 1. Admin portal

![Admin console home](docs/screenshots/demo/admin-home-1440.png)

![Creators](docs/screenshots/demo/admin-creators-1440.png)

The owner console. The owner approves creators, runs workshops, builds links and funnels, reviews posts, watches attribution and pays commission.

Who uses it: the owner and the team, behind an admin password.

Main screens (left rail, with tabs under each):

- Home: commission figure, needs attention list, last 7 days, top creators, change log
- Creators: creators and applications
- Workshops: sessions, funnels, HTML pages
- Links: link templates, custom values, attribution
- Content: content kit, training, announcements, campaigns
- Payouts: payouts and unattributed sales
- Tasks and Preview (see the creator portal as a creator sees it)
- Settings: apps and integrations, workflows, social accounts, advanced

Code:

- `apps/admin-portal/backend/` page renderers (`admin-views.js`, `engine-views.js`, `accounts-views.js`, `apps-views.js`, `workflow-builder.js`)
- `apps/admin-portal/frontend/workflows/` the workflow builder (React, built with esbuild into `builder.js`)
- Routes are wired in `backend/server.js` under `/admin` and in `backend/lib/engine-routes.js`

### 2. Creator portal

![Creator hub home](docs/screenshots/demo/portal-home-1440.png)

![Leaderboard](docs/screenshots/demo/portal-leaderboard-1440.png)

The web hub for approved creators. It walks a new creator through the agreement, the rules check and their first posts, then becomes their dashboard.

Who uses it: creators, signed in with their own account.

Main screens: Home (earnings, "Your path", open tasks), Content, Campaigns, Training, Links, Workshops, Results, Leaderboard, Payouts, Settings.

Code:

- `apps/creator-portal/backend/` page renderers (`hub-views.js`, `path-views.js`, `creator-preview.js`)
- `apps/creator-portal/frontend/` styles (`hub.css`, `portal.css`)
- Business logic in `backend/lib/hub.js`, `portal.js`, `payouts.js`

### 3. iPhone app

![iPhone app home](docs/screenshots/mobile-v2/01-home.png)

The creator app, built with Expo, React Native and Expo Router. Two jobs: new creatives feed in, results and earnings come out. Creators copy a post with their link, share it, and get a push when a sign-up or sale lands.

Who uses it: creators on iPhone. It also has a public web build served at `/app/`.

Main screens: Home, Post, Earnings, Me (four native tabs), plus creative detail, campaign, inbox, submit, sale celebration, onboarding and sign-in. More captures are in `docs/screenshots/mobile-v2/` and `qa/app/`.

Code:

- `apps/mobile/` the app. See `apps/mobile/README.md`, `API.md` (the `/api/m/v1` contract) and `DESIGN-v2.md`
- `apps/mobile/mock/` a mock API for running the app with no backend
- Server side of the mobile API: `backend/lib/mobile-api.js`, `mobile-auth.js`, `mobile-data.js`, `mobile-identity.js`, `push.js`
- Public landing page at `/`: `apps/landing/index.html`. Web build of the app: `apps/landing/app-web/`, produced by `scripts/build-app-web.sh`

### Redesign in progress

New design mock-ups for the admin console and the creator portal are being built as static HTML. They are not wired to the backend yet.

- Console: [docs/comp/console-comp.html](docs/comp/console-comp.html) ([home](docs/comp/shots/01-console-home.jpg), [creators](docs/comp/shots/02-console-creators.jpg), [workshops](docs/comp/shots/03-console-workshops.jpg), [links](docs/comp/shots/04-console-links.jpg), [payouts](docs/comp/shots/05-console-payouts.jpg), [tasks](docs/comp/shots/06-console-tasks.jpg))
- Creator portal: [docs/comp/creator-comp.html](docs/comp/creator-comp.html) ([home](docs/comp/shots/07-portal-home.jpg), [content](docs/comp/shots/08-portal-content.jpg), [app celebration](docs/comp/shots/09-app-celebrate.jpg))

![Console mock-up](docs/comp/shots/01-console-home.jpg)

## Architecture

One Node 22 server with no framework, one Postgres database, server-rendered HTML pages with a little browser JavaScript, and a JSON API for the iPhone app.

```mermaid
flowchart LR
  Browser[Browser: landing, /hub, /admin] --> Server
  Phone[iPhone app] -->|/api/m/v1| Server
  Stripe -->|webhook| Server
  Zoom -->|webhook| Server
  Server[backend/server.js] --> Lib[backend/lib: business logic]
  Lib --> DB[(Postgres)]
  Server --> Views[apps/*/backend: page renderers]
  Server --> Static[Static files: shared/frontend, apps/*/frontend]
```

Frontend. Pages are rendered on the server by the view modules in `apps/admin-portal/backend` and `apps/creator-portal/backend`, on top of a shared page shell in `backend/lib/portal-views.js`. Browser assets are plain CSS and JS. Shared ones (`base.css`, `system.css`, `ui.js`, brand, images, video) are in `shared/frontend/`. Each product keeps its own in `apps/<product>/frontend/`. URLs stay flat (`/hub.css`, `/workflows/builder.js`): `backend/paths.js` lists the folders and the static handler looks in each in turn.

Backend. `backend/server.js` does routing, security headers, sessions and rate limits. The business logic is one module per area in `backend/lib/`. Everything state-changing goes through `store.js` and `db.js` transactions. Personal data is encrypted with `DATA_KEY`, and email and phone are stored as keyed hashes for lookup.

Database. Plain SQL files in `database/migrations/`, applied in filename order on boot and recorded in `schema_migrations`. A Postgres advisory lock makes concurrent boots safe.

Request flow for a browser page: request, `server.js` (security headers, rate limit, session cookie check for `/admin` or `/hub`), a `backend/lib` module for the data, a view module for the HTML, response. For `/api/m/v1`: bearer session, `mobile-api.js`, `mobile-data.js`, JSON. For webhooks: signature check first, then `payments.js` or `zoom.js`.

### Main tables

From `database/migrations/`:

| Area | Tables |
|---|---|
| People and applications | `applications`, `application_questions`, `creators`, `creator_rate_changes`, `admin_audit` |
| Tracking and attribution | `creator_links`, `link_templates`, `link_overrides`, `clicks`, `touches`, `registrations`, `page_events` |
| Money | `payments`, `payment_credits`, `commissions`, `payout_requests`, `stripe_events` |
| Hub content and training | `hub_items`, `lesson_progress`, `creator_posts`, `submissions` |
| Content campaigns | `content_campaigns`, `content_campaign_members`, `content_accounts`, `content_account_posts`, `content_account_post_views`, `content_account_syncs`, `content_submissions`, `content_view_snapshots`, `content_earnings`, `content_settings` |
| Connectors and social | `connectors`, `connector_tokens`, `social_links`, `social_oauth_states` |
| Workshops and Zoom | `workshops`, `workshop_dates`, `workshop_types`, `workshop_registrants`, `workshop_reminders`, `zoom_events` |
| Funnels and pages | `funnels`, `funnel_steps`, `funnel_variants`, `funnel_versions`, `funnel_views`, `html_assets`, `html_versions`, `html_version_files` |
| Contacts and messaging | `contacts`, `contact_tags`, `contact_notes`, `events`, `message_templates`, `messages`, `suppressions`, `jobs` |
| Workflows and owner tasks | `workflows`, `workflow_versions`, `workflow_runs`, `workflow_log`, `workflow_step_effects`, `workflow_drip_windows`, `workflow_slack_deliveries`, `owner_tasks`, `owner_alerts` |
| Custom values | `custom_values`, `custom_fields`, `folders`, `config_changes`, `platform_settings` |
| Apps, API and GoHighLevel sync | `integrations`, `partner_apps`, `partner_app_creators`, `webhook_endpoints`, `webhook_deliveries`, `ghl_submissions`, `ghl_opportunities`, `ghl_sync_state`, `inbound_hooks`, `inbound_hook_seen` |
| Mobile | `mobile_sessions`, `mobile_identities`, `mobile_devices`, `mobile_notifications`, `mobile_preferences`, `mobile_requests`, `mobile_step_up`, `magic_links`, `push_sends`, `deletion_requests` |

The migration files are the source of truth. Some table names above are created in more than one migration; later files alter earlier ones.

## Repo map

```
apps/
  admin-portal/
    backend/        Admin page renderers and the workflow builder route
    frontend/       Workflow builder source and build (workflows/)
  creator-portal/
    backend/        Creator hub page renderers, path view, creator preview
    frontend/       hub.css, portal.css
  landing/          Public landing page (index.html), its CSS and JS, funnel.css
    app-web/        Expo web build of the iPhone app, served at /app/
  mobile/           iPhone app (Expo, TypeScript), mock API, API contract
backend/
  server.js         HTTP server, routing, security headers, static files
  paths.js          Where the front end files live on disk
  lib/              Shared business logic and integrations, one module per area
  vendor/           Vendored QR code encoder
database/
  migrations/       SQL migrations, applied in order on boot
shared/
  frontend/         CSS, JS, brand, images and video used by more than one product
content/            Creator agreement, disclosure and content terms (markdown)
tests/              Node test runner suites
scripts/            Demo server, demo accounts, QA journeys, app web build
docs/               Specs, research, design, operations, screenshots
  comp/             Redesign mock-ups (static HTML)
qa/                 QA reports and screenshots
marketing/          The original static creators page
tools/              Claude skills used on this project
package.json        Server package and the single deploy root
```

Modules that serve more than one product stay in `backend/lib/` on purpose. Splitting them would mean new import paths for no gain:

- `portal-views.js` is the shared page shell and UI kit for both portals
- `content-views.js` renders content pages for the admin portal and is also used by the mobile API
- `engine-routes.js` mixes admin routes with public routes (`/api/v1`, `/hooks/zoom`, `/f/`, `/p/`), so it is not admin only
- The mobile server side (`mobile-*.js`, `push.js`) lives with the core because it shares the creator and payout logic

Some modules in `backend/lib/` require page renderers from `apps/`, and the other way round. That is deliberate and mechanical, not a layering rule.

## Run it locally

Needs Node 22 and PostgreSQL.

```bash
npm install
cp .env.example .env      # set DATABASE_URL, DATA_KEY, HMAC_KEY, ADMIN_PASSWORD, PUBLIC_URL
npm start                 # http://localhost:3000
```

Pages: `/` landing, `/hub` creator portal, `/admin` admin portal, `/app/` web build of the app. Without a database the server still boots, serves static pages and answers `/admin` and `/hub` with a 503 that says which settings are missing.

Run the mobile app against its mock API:

```bash
cd apps/mobile
npm install
npm run mock              # mock API on :4010
npx expo start            # press i for the iOS simulator
```

Set `EXPO_PUBLIC_API_BASE_URL` to the server origin plus `/api/m/v1` to use the real backend. More in `apps/mobile/README.md`.

## Tests

Server tests start their own throwaway Postgres, so `initdb` and `pg_ctl` must be on your PATH. Set a valid locale or Postgres will not start.

```bash
LC_ALL=C npm test
```

Mobile:

```bash
cd apps/mobile
npx tsc --noEmit
npm test
```

## Deploy

The server deploys from the repo root. The root `package.json` has the start script (`node backend/server.js`) and `.railwayignore` keeps the native app source, docs and QA files out of the upload.

```bash
railway up --service creator-army --ci
```

Run it from the repo root. This replaces the old `cd platform && railway up ...`. If the Railway service has a Root Directory set to `platform` in its settings, clear it first. The iPhone app is built and shipped separately with EAS (`apps/mobile/eas.json`). To refresh the web build of the app before a deploy, run `scripts/build-app-web.sh`.

Environment variable names the server reads (values live in Railway or your local `.env`, never in the repo): `DATABASE_URL`, `PORT`, `PUBLIC_URL`, `ADMIN_PASSWORD`, `DATA_KEY`, `HMAC_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `STRIPE_SEAT_PRODUCT_IDS`, `GHL_INBOUND_SECRET`, `WORKSHOP_URL`, `NEXT_WORKSHOP`, `DISCORD_INVITE`, `UPLOADS_DIR`, `MOBILE_AUTH_EMAIL_HOOK`, `APPLE_TEAM_ID`, `APPLE_CLIENT_ID`, `GOOGLE_CLIENT_ID`, `EXPO_ACCESS_TOKEN`, `MIN_APP_VERSION`.

## Integrations

| Integration | What it does here |
|---|---|
| Stripe | Read only. A signed webhook tells us a payment happened. We read the fee and net amount from Stripe with GET requests. We never create charges, refunds or transfers. |
| Zoom | Creates and tracks the free live workshops and records who registered and who attended, through Zoom webhooks. Needs an enabled connection in the admin portal. |
| Email and SMS | Sent through the senders configured under Settings > Apps. Marketing messages check consent first and honour unsubscribes and quiet hours. |
| Google and Apple | Sign-in on the iPhone app. The server only checks identity tokens against `GOOGLE_CLIENT_ID` and `APPLE_CLIENT_ID`. |
| Instagram, TikTok, YouTube | View counts for content campaigns, through connectors in `backend/lib/connectors/`. Instagram and TikTok accounts can be linked by the creator with OAuth. A manual connector and Apify are also available. |
| Claude via MCP | `backend/lib/mcp.js` and the `claude-mcp` connector let a Claude skill review submissions and send view counts in, using scoped tokens. |
| GoHighLevel | Optional sync in `backend/lib/ghl-sync.js`. Research on it was read only. |

Keys for these are entered in the admin portal or set as env vars. They are encrypted at rest and never sent back out.

## Security and privacy

- Secrets live in environment variables or in the encrypted connector settings. No secret is committed. `.env` files are git ignored and `.env.example` holds names only.
- Personal data (names, emails, phone numbers, join links) is encrypted with `DATA_KEY`. Email and phone are looked up by keyed hash.
- Admin and creator sessions are signed cookies bound to the account's credentials. State-changing forms carry a CSRF token.
- Pages send a strict Content Security Policy and `no-store` caching.
- Inputs are validated and size limited. Public endpoints are rate limited.
- Machine endpoints use per-token budgets and scoped tokens that can be revoked.
- Creators see only their own data. The rate, fees and gross are hidden from them.
- Messaging respects consent, unsubscribes and quiet hours.
- The system never moves money. There is no code path that pays a creator. The owner pays by hand and records it.
- No test or demo customer data goes in commits.

## Status

| Part | State |
|---|---|
| Creator portal and admin portal | Built. Redesign in progress, see above. |
| Commission, hold and payouts | Built and tested |
| Workshops, Zoom, tracking, funnels, HTML pages, workflows, integrations | Connected to the admin portal, creator portal and public routes |
| iPhone app | Native iOS build in progress. Talks to the mock or the server at `/api/m/v1`. |
| Creator agreement | Draft. Needs legal review before launch. |

## Rules for working on this repo

- Never commit secrets.
- The GoHighLevel research was read only. Code never writes to the existing AI Distribution or AIFS GHL account.
- Run `LC_ALL=C npm test` before pushing.
