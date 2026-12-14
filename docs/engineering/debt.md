# Code that waits on a decision before it can go

Live runs `attribution_mode=legacy`. The old credit path decides every number and every commission. Nothing below can be deleted until the step named in its row has happened on live and held for the observation period (DESIGN.md section 21, Q11).

## After each screen moves to the read API (phase E)

Each screen reads a `read_api_<screen>` flag (`backend/engine/attribution/screens.js`, `SCREENS`). Once a flag is `on` on live and the owner has accepted the numbers, delete that screen's legacy branch and its flag check.

| Screen key | Legacy branch to delete | File |
|---|---|---|
| home | legacy figures on console Home and classic Home | `backend/lib/console-data.js`, `backend/server.js` (`readHome`) |
| creators | legacy counts on the Creators list and profile | `backend/lib/console-pages.js` |
| workshops | legacy session tiles and counts | `backend/lib/console-pages.js` |
| links | legacy clicks and sign-ups per link | `backend/lib/console-pages.js`, `backend/lib/links.js` |
| sales | legacy credited, held and payable figures | `backend/lib/console-pages.js` |
| kit | legacy kit clicks and sign-ups | `backend/lib/console-pages.js`, `backend/lib/hub.js` |
| tasks | legacy "sales with no creator" count | `backend/lib/console-data.js` |
| partner | legacy figures in the partner API | `backend/lib/plugins.js` |
| portal_home | legacy figures on the creator Home and the all-time totals behind milestones and level (`renderHub`) | `apps/creator-portal/backend/portal-data.js`, `backend/server.js` |
| portal_results | legacy figures on creator Results | `backend/lib/portal.js` (`report`) |
| portal_leaderboard | legacy leaderboard counts | `backend/lib/hub.js` (`leaderboard`) |
| mobile | legacy figures in the iPhone app API | `backend/lib/mobile-data.js` |

When every flag is on: delete `screens.js` flag reads, the `read_api_*` settings rows (by a new migration, never by editing an old one), `console-pages.js` `screensParity`, and the parity page (`apps/admin-portal/backend/attribution-views.js`, the `/admin/attribution/parity` and `/admin/attribution/read-api` routes in `backend/lib/console-routes.js`, `docs/platform-map/console-parity.md`).

## After money moves to the engine (phase F, `attribution_mode=engine`)

| What | Where | Why it waits |
|---|---|---|
| `syncCommission` and its four call sites | `backend/lib/payments.js` | It writes every commission today |
| Legacy click and sign-up credit (last click inside 90 days, `ca_cid` and `ca_ref` cookies, `counted_clicks`, `counted_registrations`) | `backend/lib/tracking.js`, `backend/lib/store.js` registration and click paths, `backend/lib/link-click.js` | Legacy credit decides sign-ups |
| Shadow runner and its call sites | `backend/engine/attribution/shadow.js`, the shadow calls in `store.js` and `payments.js` | Shadow only exists to compare with legacy |
| Legacy comparisons in reconcile | `backend/engine/attribution/reconcile.js` (diff checks against legacy rows) | Same |
| The tracking map and its test | `docs/tracking/README.md`, `tests/tracking-accuracy.test.js` | They pin the legacy rules that live runs |
| Rollback path F to D | DESIGN.md section 21 | Keep until the owner closes the rollback window |

`compat.js` stays after F: it mirrors engine actions into `commissions`, which `payouts.js` reads.

## Engine helpers with no caller yet

These have no caller anywhere in the repo today. They are part of the engine design and get wired at cutover. If cutover lands without them, delete them then.

- `backend/engine/attribution/ids.js`: `issueVid`, `verifyVid`, `signClickRef`, `signLeadRef`, `verifyLeadRef` (signed visitor id and refs, ADR 0002 and 0016)
- `backend/engine/attribution/fraud.js`: `saleHolds`
- `backend/engine/attribution/read.js`: `adminOwed` (the console owed figure in DESIGN.md section 22)

## Classic console pages still kept

Each has a control the new console does not have yet. Move the control, then delete the page and its tests' `?view=classic` checks.

| Classic page | Unique control | File |
|---|---|---|
| Home `/admin?view=classic` | Full change log (`&log=all`, linked from the Owner menu), "Send reminder" to stuck creators (`/admin/creators/nudge/:stage`), activity tabs | `apps/admin-portal/backend/admin-views.js` `overview` |
| Creators list and profile `?view=classic` | Reveal payout details (audited), Pay, edit display name (`/admin/creators/:id/name`) | `admin-views.js` `creators`, `creator`, `payoutDetails` |
| Payouts `?view=classic` | Settle owed back (`/admin/creators/:id/clawbacks`), pending CSV | `admin-views.js` `payouts`, `payoutsCsv` |
| Content, Training, Announcements | Training and Announcements have no console page; Content shares the same renderer | `admin-views.js` `itemsPage` |
| Workshops `?view=classic` | Zoom sessions and registrants, linked from console Workshops | `apps/admin-portal/backend/engine-views.js` |
| Workflows `?view=classic` | Full builder for branches and advanced steps, linked from console Workflows | `apps/admin-portal/backend/workflow-builder.js` |
| Funnels, HTML pages, Custom values, Link templates, Attribution lookup, Unattributed, Developer tools, Tasks | Only home for these controls, see `docs/platform-map/console-classic.md` | `engine-views.js`, `backend/lib/engine-routes.js` |
| Emails, Agreement, Campaign settings, Sync issues | Only home for these controls | `backend/lib/affiliate-b-routes.js`, `backend/lib/content-views.js`, `admin-views.js` `queues` |
