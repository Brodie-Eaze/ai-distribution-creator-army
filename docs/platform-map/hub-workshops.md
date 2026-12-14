# Creator hub: Workshops

Purpose: upcoming workshop sessions, the creator's own workshop links, where each campaign link lands, and partner apps that asked to read the creator's data.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696). Links and destinations only after the rules check (`quiz_passed_at`, backend/lib/engine-routes.js:223-224).
URL(s): `/hub/workshops`.

Render: `workshopHub` (apps/admin-portal/backend/engine-views.js:175), data `hubPage` (backend/lib/engine-routes.js:222). POST routes backend/server.js:536-539.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Upcoming sessions" table (text) | all hub roles | none | engine-views.js:178 | nothing | session titles and Brisbane times | tests/engine-journey.js: "real mobile sign-in, scoped reads, idempotency, and creator-visible financial privacy" | works |
| "Your workshop links": "Copy link" per workshop (button) | all hub roles, after the rules check | client `data-copy` | engine-views.js:176 (`copyLink`) | clipboard | "Copied" | tests/portal.test.js: "copy buttons on the older pages point at their input, and the shared portal script copies that input's value" | works |
| "Campaign link destinations": "Funnel" (select) and "Save" (button) per link | creator after the rules check (hidden in owner view) | POST `/hub/links/<id>/funnel` | backend/server.js:536-537; backend/lib/funnels.js:332 `setLinkFunnel` | `creator_links.funnel_id` | back on Workshops | tests/funnels.test.js: "creator_name and tracked links: verified click only; creators limited to own links and linkable funnels" (function only; the HTTP route is not posted) | works (route by code) |
| Same POST before the rules check | creator | POST `/hub/links/<id>/funnel` | backend/server.js:537 | nothing | 403 | MISSING | works (by code) |
| "Connected apps": "Approve" (confirm dialog, only for apps in `requested`) | creator (hidden in owner view) | POST `/hub/apps/<id>/approve` | backend/server.js:538-539; backend/lib/plugins.js:129 `decideLink` | `partner_app_creators.status='approved'`, audit row | back on Workshops, pill "approved" | tests/engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" | works |
| "Connected apps": "Revoke" (confirm dialog) | creator | POST `/hub/apps/<id>/revoke` | same | status `revoked`, audit row | back on Workshops | tests/engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" | misleading, new: shown for every app, including ones already revoked; pressing it again writes a fresh audit row and changes nothing a creator can see |

## Jobs
### Send my link to a workshop page I choose
1. Pass the rules check . proof: tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once"
2. Pick a funnel, "Save" . proof: MISSING (HTTP)
Job proof: tests/funnels.test.js: "creator_name and tracked links: verified click only; creators limited to own links and linkable funnels" (function level). Status: works (by code).

### Control which partner apps read my data
1. "Approve" a requested app . proof: tests/engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale"
2. "Revoke" later . proof: same
Job proof: same. Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Upcoming sessions | `workshops.open(s)` (engine-routes.js:224) | Shell workshop strip uses `console-data.nextWorkshop` (apps/creator-portal/backend/portal-data.js:49), app Home uses `workshops.open()` or `NEXT_WORKSHOP` env (backend/lib/mobile-data.js:126). Three readers, can name different next sessions |
