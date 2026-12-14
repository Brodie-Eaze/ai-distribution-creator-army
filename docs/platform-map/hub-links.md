# Creator hub: Tracking links

Purpose: the creator's link name (slug), one tracking link per platform or post, QR codes, archive and restore, and a per-link performance table.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:696). Locked until the rules check is passed (`quiz_passed_at`).
URL(s): `/hub/links`, `/hub/links?range=7|30|90|all&sort=<col>&dir=asc|desc#links`. Writes post to `/me/slug`, `/me/links`, `/me/links/<id>/archive|restore` and land back on `/hub/links?range=<range>`.

Render: `pathViews.links` (apps/creator-portal/backend/path-views.js:56), `trackingLinks` (backend/lib/portal-views.js:157), `performance` (backend/lib/portal-views.js:174), data `portal.report` (backend/lib/portal.js:92). POST block backend/server.js:511-523 (session and CSRF at :512-513).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Locked state "Pass the rules check first" with "Take the rules check" (link) | creator before the quiz | GET `/hub/rules` | path-views.js:57 | nothing | Rules check | MISSING | works (by code) |
| "Your link name" (input) and "Change link name" (submit), shown while a change is left | creator | POST `/me/slug` | backend/server.js:516; backend/lib/links.js:95 `changeSlug` | `creator_slugs` row (old name keeps working), change log, `admin_audit` | `/hub/links?range=` with the new name; a second change is refused 403 "You have already changed your link name..." on the error page | tests/affiliate-links.test.js: "L5, L7: the app shows link name URLs and QR addresses, refuses destination edits with 403, and allows one slug" (same `changeSlug` through the app route; no web POST test) | works |
| "Your link name is set. Ask the team if you need another change." (text) | creator after the one change | none | portal-views.js:158 | nothing | text | MISSING | works (by code) |
| "Copy link" per link (button, `data-copy` with input id) | all hub roles | client only | portal-views.js:149; apps/creator-portal/frontend/portal.js:21 | clipboard | "Copied" | tests/portal.test.js: "copy buttons on the older pages point at their input, and the shared portal script copies that input's value" | works |
| "QR code" per link (link, new tab) | all hub roles | GET `/c/<slug>[/<campaign>]/qr.svg[?sub=]` | portal-views.js:157; backend/lib/link-click.js:40-45 | nothing (no click recorded) | SVG QR encoding the link with `utm_medium=qr` | MISSING | works (by code) |
| "Archive" per non-default link (form button) | creator | POST `/me/links/<id>/archive` (hidden `range`) | backend/server.js:519-521; backend/lib/links.js:204 | `creator_links.status='archived'`, `archived_at`; change log; `link.updated` event | back on Links, link under "Archived" | tests/portal.test.js: "archive and restore preserve redirects, campaigns and the 20 active link limit" | works |
| "Restore" per archived link (form button) | creator | POST `/me/links/<id>/restore` | same | status back to active; refused if 20 active, or archived by the team | back on Links | tests/portal.test.js: "archive and restore preserve redirects, campaigns and the 20 active link limit" | works |
| "Archive" on a link the team paused | creator | POST `/me/links/<id>/archive` | backend/lib/links.js:211 | nothing | 409 "The team has paused this link." on the error page; the row also shows "Paused by the team" | MISSING | works (by code) |
| "Archived" (details toggle) | all hub roles | client only | portal-views.js:158 | nothing | archived links expand | MISSING | works (by code) |
| "Label" (input), "Platform" (select), "Sub-ID (optional)" (input), "Create link" (submit) | creator | POST `/me/links` | backend/server.js:517; backend/lib/links.js:183 `createLink` | `creator_links` row (`created_by='creator'`, campaign slug from label, suffix on collision) | back on Links with the new row | tests/portal.test.js: "portal links validate, trim, suffix collisions and preserve UTM on redirects" | works |
| Performance table column headers (sort links) | all hub roles | GET `/hub/links?...&sort=<col>&dir=<dir>#links` | portal-views.js:179; backend/lib/portal.js:93 | nothing | table re-sorted | tests/portal.test.js: "click, registration, attendance and payment attribution agree across reports without PII" (calls `portal.report` with each sort both ways) | works |
| Write from another creator's link id | creator | POST `/me/links/<other id>/archive` | backend/lib/links.js:208 | nothing | 404 | tests/portal.test.js: "every creator POST requires its own session and CSRF, and link ids are scoped" | works |
| Any write without CSRF or session | public / creator | POST `/me/*` | backend/server.js:512-513 | nothing | 404 / 403 | tests/portal.test.js: "every creator POST requires its own session and CSRF, and link ids are scoped" | works |

## Jobs
### Make a link for each platform
1. Pass the rules check (see hub-rules.md) . proof: tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once"
2. Fill Label, Platform, Sub-ID, "Create link" . proof: tests/portal.test.js: "portal links validate, trim, suffix collisions and preserve UTM on redirects"
3. "Copy link" or "QR code" . proof: tests/portal.test.js: "copy buttons on the older pages point at their input, and the shared portal script copies that input's value"
Job proof: tests/portal.test.js: "portal links validate, trim, suffix collisions and preserve UTM on redirects". Status: works.

### Tidy old links
1. "Archive" . proof: tests/portal.test.js: "archive and restore preserve redirects, campaigns and the 20 active link limit"
2. "Restore" from "Archived" . proof: same test
Job proof: same test. Status: works.

### Change the link name once
1. Edit "Your link name", "Change link name" . proof: tests/affiliate-links.test.js: "L5, L7: the app shows link name URLs and QR addresses, refuses destination edits with 403, and allows one slug" (function level)
Job proof: MISSING for the web route. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Per-link clicks, sign-ups, attended, partners, commission earned, conversion | `portal.report(pool, id, params)` read flag `portal_results` (backend/lib/portal.js:92-98) | Results page uses the same call. App Links uses `links.creatorLinks` (backend/lib/mobile-data.js:76) and app Results uses `portal.report` with flag `mobile`; console profile Links tab uses flag `creators` (backend/lib/console-pages.js:51). Same numbers only while the three read flags match |
| Link URL `/c/<slug>/<campaign>?sub=` | `linkUrl` (portal-views.js:155) | Results page copies `/c/<slug>?utm_source=&utm_campaign=` instead (apps/creator-portal/backend/portal-pages.js:107). Both credit the same link (`links.findLink` accepts `utm_campaign`, backend/lib/link-click.js:42), but the Results copy drops the sub-ID. The console copies `/c/<code>`, creator-lifecycle#25 |
| "Your code: <slug>" | `data.share.slug` (portal-views.js:159) | Settings shows "Creator code" = `creators.code`, a different value, creator-lifecycle#25 |
