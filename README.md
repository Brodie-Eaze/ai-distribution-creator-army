# AI Distribution · Creator Army

The AI Distribution creator army. Creators post in their own voice and send their audience through tracked links to free live Zoom workshops. When someone they referred becomes a partner, the creator earns commission on the cash collected. The system tracks every step and tells the owner what to pay. It never moves money itself.

This repo holds all of it: the web platform (creator hub, owner console and public landing page), the iPhone app, and the research behind both.

![Owner console](docs/screenshots/web/console-home.png)

| Creator hub | Mobile app |
|---|---|
| ![Creator hub payouts](docs/screenshots/web/hub-payouts.png) | ![Mobile home](docs/screenshots/mobile-v2/01-home.png) |

## What is in here

```
platform/                 Web app. Node 22 + Postgres, no framework.
  backend/
    server.js             HTTP server, routing, security headers
    lib/                  Business logic, one module per area (see below)
  frontend/               Static files served to the browser
    index.html            Public landing page
    *.css, *.js           Styles and browser scripts
    brand/ img/ vid/      Logo, images, video
  database/
    migrations/           SQL migrations, applied in order on boot
  content/                Agreement, disclosure and content terms (markdown)
  test/                   Node test runner suites
  scripts/                Local helpers (demo accounts)
mobile/                   iPhone app. Expo + expo-router + TypeScript.
  src/                    Screens, components, API client
  mock/                   Mock of the mobile API for local runs
  API.md                  Mobile API contract (/api/m/v1)
  DESIGN-v2.md            Current mobile design
docs/
  research/               Reverse engineering of GHL, Whop and Content Rewards
    ghl/                  Funnels, tracking, workflows, custom values, Zoom
  specs/                  Build specs and implementation notes
  operations/             Onboarding a creator, setup, lawyer brief
  design/                 Concepts and brand explorations
  screenshots/            Web and mobile screenshots
marketing/
  creators-landing/       The original static creators page
tools/                    Claude skills used on this project
```

### Backend modules

| Area | Files in `platform/backend/lib/` |
|---|---|
| Creators, applications, links | `portal.js`, `hub.js`, `path-views.js` |
| Money: sales, commission, payouts | `payments.js`, `rules.js`, `payouts.js`, `stripe.js`, `unattributed.js` |
| Content kit and campaigns | `content.js`, `content-views.js` |
| Social accounts | `accounts.js`, `accounts-views.js` |
| Custom values and link templates | `custom-values.js`, `link-templates.js` |
| Workshops and Zoom | `workshops.js`, `zoom.js` |
| Tracking and attribution | `tracking.js` |
| Funnels and HTML landing pages | `funnels.js`, `funnel-render.js`, `html-pages.js`, `html-serve.js` |
| Automations | `workflows.js`, `workflow-fx.js` |
| Integrations | `plugins.js`, `ghl-sync.js`, `connectors/`, `mcp.js` |
| Pages | `hub-views.js` (creator hub), `admin-views.js` (owner console), `views.js` |
| Platform pieces | `db.js`, `store.js`, `security.js`, `input.js`, `runtime.js`, `platform.js`, `uploads.js` |

## How the money works

- The partner seat is $6,997 AUD. The sales team sells it and payment runs through Stripe.
- Creators earn commission on cash collected, net of Stripe fees, per payment, for sales inside a 90 day window from their referral.
- Each commission line waits 14 days before it can be paid. Refunds reverse it in proportion.
- The rules live in `platform/backend/lib/rules.js`.
- Creators only ever see the word commission and a dollar amount. The rate, gross, fees and net show in the owner console only.
- The owner pays by hand. The system computes and records, it never sends money.

## Run the web platform

Needs Node 22 and PostgreSQL.

```bash
cd platform
npm install
cp .env.example .env      # fill in DATABASE_URL and ADMIN_PASSWORD at least
npm start                 # http://localhost:3000
```

Pages: `/` landing, `/hub` creator hub, `/admin` owner console.

Tests start their own throwaway Postgres, so they need the PostgreSQL binaries (`initdb`, `pg_ctl`) on your PATH:

```bash
cd platform
LC_ALL=C npm test
```

## Run the mobile app

```bash
cd mobile
npm install
npm run mock              # mock API on :4010
npx expo start            # press i for the iOS simulator
```

Set `EXPO_PUBLIC_API_BASE_URL` to the running platform origin followed by `/api/m/v1` to use Postgres. Configure and enable Email under Connectors > Integrations for sign-in and confirmation codes. An optional `MOBILE_AUTH_EMAIL_HOOK` can relay these to a transactional mail service. Set `APPLE_CLIENT_ID` and `GOOGLE_CLIENT_ID` to the token audiences for the enabled sign-in providers. Set `APPLE_TEAM_ID` to serve the associated-domain file for the iOS build.

See `mobile/README.md` for the development build, push notifications and App Store steps.

## Status

| Part | State |
|---|---|
| Creator hub and owner console | Built. Restyle in progress. |
| Commission, hold and payouts | Built and tested |
| Custom values, link templates, workshops, Zoom, tracking, funnels, HTML pages, workflows, integrations | Connected to the console, creator hub and public routes. Zoom scheduling requires an enabled connection. |
| Mobile app | Native iOS rework in progress. Talks to the mock or the platform API at `/api/m/v1`. |
| Creator agreement | Draft. Needs legal review before launch. |

Still needed from the owner: Zoom and Stripe keys (entered in the console, never in code), the Apple Developer account and bundle id, the final link domain, and the reviewed agreement.

## Rules for working on this repo

- Never commit secrets. Keys go in `.env` locally or in the deploy platform's variables.
- No test or demo customer data in commits.
- The GoHighLevel research was done read only. Code never writes to the existing AI Distribution or AIFS GHL account.
- Run `LC_ALL=C npm test` in `platform/` before pushing.
