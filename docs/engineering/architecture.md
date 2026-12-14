# Architecture

One Node 22 process per service, no framework, no ORM (`pg` only). It serves every web surface, runs the scheduler, and owns the database schema. Railway project `Brodie`, environment `production`, region us-east4.

| Railway service | What it is | Data |
| --- | --- | --- |
| `creator-army` | Live app. `https://creator-army-production.up.railway.app` | Postgres `Postgres-GMSw` (volume `postgres-volume-bdTj`), media on `creator-army-volume` at `/data` |
| `creator-army-demo` | Same code with `DEMO_MODE=1`: sample data, every outbound key stripped at boot (`backend/lib/demo.js`) | Postgres `Postgres-U7yO`, media on `creator-army-demo-volume` |

Inside the process (`backend/server.js`, `backend/lib/runtime.js`):

- HTTP: landing page `/`, owner console `/admin`, creator portal `/hub`, app web build `/app/`, mobile API `/api/m/v1`, creator links `/c/<code>`, inbound webhooks `/hooks/*`, MCP endpoint `/mcp`, health `/healthz`.
- Scheduler: one tick a minute (`engine-routes.tick`): attribution reconcile (03:00 Brisbane), GHL sync scheduling, workshop reminders, workflows, plugins, onboarding mail, funnel alerts, ops alerts, then `platform.pass` which drains the jobs queue, the message outbox and the event bus. Every queue claims rows with `FOR UPDATE SKIP LOCKED`, so a second instance during a deploy cannot double-process.
- Every 15 minutes: Stripe fee reconciliation. Every 6 hours: link health. Every 30 seconds while not ready: database reconnect and migrate.
- Boot: `migrate()` applies `database/migrations/*.sql` in name order under an advisory lock.

## Services and providers

```mermaid
flowchart LR
  subgraph People
    V[Visitor]
    C[Creator: web and iPhone app]
    O[Owner and staff]
  end
  subgraph Railway["Railway project Brodie"]
    subgraph APP["creator-army: one Node 22 server"]
      ADM["Admin portal<br/>/admin<br/>apps/admin-portal"]
      HUB["Creator portal<br/>/hub<br/>apps/creator-portal"]
      API["iPhone app API<br/>/api/m/v1"]
      LND["Landing and workshop pages<br/>/, /c, /w, /j<br/>apps/landing"]
      JOB["Scheduler, jobs, workflows"]
    end
    DB[("Postgres-GMSw<br/>PostgreSQL 18")]
    VOL[("creator-army-volume<br/>/data media")]
    DEMO["creator-army-demo<br/>DEMO_MODE=1"]
    DDB[("Postgres-U7yO")]
  end
  STRIPE[Stripe]
  ZOOM[Zoom]
  GHL[GoHighLevel]
  PM[Postmark email]
  TW[Twilio SMS]
  EXPO[Expo push]
  V -->|/c/code, sign-up| LND
  C -->|web| HUB
  C -->|iPhone app| API
  O -->|/admin| ADM
  APP --- DB
  APP --- VOL
  DEMO --- DDB
  STRIPE -->|webhook /hooks/stripe, signed| APP
  APP -->|read charge and fee, GET only| STRIPE
  APP -->|meetings, registrants, reports| ZOOM
  ZOOM -->|/hooks/zoom| APP
  APP -->|relays switched off, sync reads only| GHL
  GHL -->|/hooks/ghl/registered, /hooks/ghl/attended| APP
  JOB -->|email outbox| PM
  JOB -->|SMS outbox| TW
  PM -->|/hooks/email/events| APP
  TW -->|/hooks/sms/status, /hooks/sms/inbound| APP
  JOB -->|push| EXPO
```

Provider keys for Zoom, Postmark, Twilio, GHL API and Google sign-in are stored encrypted in the `integrations` table (owner enters them in Settings). Stripe, the GHL relay URLs and inbound secrets, and the master keys are Railway variables. See [security.md](security.md) for the full list.

## Click to payout

```mermaid
sequenceDiagram
  autonumber
  participant V as Visitor
  participant A as creator-army
  participant DB as Postgres
  participant Z as Zoom
  participant M as Postmark / Twilio
  participant S as Stripe
  participant O as Owner
  V->>A: GET /c/<code>
  A->>DB: clicks + touches row (creator, link, cookie id)
  A-->>V: 302 to workshop page, ca_cid cookie
  V->>A: sign-up form (or GHL posts /hooks/ghl/registered)
  A->>DB: registrations row, attributed to the creator whose touch is inside the window of the terms in force
  A->>DB: jobs: zoom_register
  A->>Z: create registrant (job, retried with backoff)
  A->>DB: messages: confirmation and reminders (outbox)
  A->>M: send (outbox drain, quiet hours, opt-outs)
  Note over V,Z: Visitor attends. Attendance imported from the Zoom report or /hooks/ghl/attended.
  V->>S: joins as a partner (new sale)
  S->>A: POST /hooks/stripe charge.succeeded (signed)
  A->>DB: stripe_events (dedupe), payments (unique charge id)
  A->>S: GET charge and balance transaction (fee)
  A->>DB: commissions: rate of the terms in force at the sale, on net, last touch inside the window, one per sale
  Note over A,DB: Held for the hold of the terms in force. Refund or dispute reverses in proportion, or opens a clawback once paid.
  O->>A: Payouts: sees what is payable and where to send it
  O->>O: sends the bank transfer by hand
  O->>A: Mark paid with the transfer reference
  A->>DB: payout_requests paid, commissions paid, admin_audit row
```

The app never moves money. Stripe access is read only; payouts are recorded after the owner pays by hand. Rules live in `backend/lib/rules.js`; the database constraints that back them are listed in [docs/database/README.md](../database/README.md).
