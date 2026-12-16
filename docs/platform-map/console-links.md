# Console: Links

Purpose: see clicks, sign-ups and sales by creator link over a time range, check who gets credit for a person, and (Links control) pause, point, expire, rotate, undo and archive individual links.
Who can see it: view for owner, admin, member, read_only. Edit (every Links control POST) for owner, admin, member. Gate: backend/lib/team.js:47 (links area), team.js:18-24 (role presets), team.js:58-62 authorize, called at backend/server.js:645 (GET) and backend/server.js:338 (POST, with CSRF).
URL(s): /admin/links?range=<1|7|30|all>&creator=<id>&who=<text>, /admin/links/control?search=&status=&health=&template=&page=, /admin/links/control/:id, /admin/links/control/settings, /admin/links/control/preview.

Performance page: apps/admin-portal/backend/console-views-more.js:49-88 linksPage, data backend/lib/console-pages.js:116-161 (RANGES, linksPage, creditChain), routed at backend/lib/console-routes.js:67-70. Links control: backend/lib/console-links-routes.js:22-34 (GET) and :45-59 (POST), backend/lib/console-links.js, view apps/admin-portal/backend/links-control-views.js:16-66. Client: shared/frontend/console.js:46 (data-copy), :47 (data-open), :50 (data-toggle), :58-63 (Links control selection), :64 (filter select autosubmit), :110 (range keys), :111-118 (chart hover).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Range "24h", "7d", "30d" (segment links) | all | GET /admin/links?range=1, 7, 30 | console-routes.js:67-70 to console-pages.js:118 | nothing | figures, chart and rows for that window | MISSING | works (by code) |
| Range "All" (segment link) | all | GET /admin/links?range=all | console-pages.js:116 (all is 90 days) | nothing | label "Last 90 days" | MISSING | misleading, workshops-links#M3 ("All" is 90 days) |
| Keys d, w, t, a (range) and f (filter) | all | GET /admin/links?range= | console.js:110 | nothing | same as the segment links | MISSING | works (by code) |
| "Filter" (popover, creator links) | all | GET /admin/links?range=&creator=<id> | console-views-more.js:80; console-routes.js:67-70 | nothing | rows and chart for one creator, chip shown | MISSING | works (by code) |
| Filter chip "×" (Remove filter) | all | GET /admin/links?range= | console-views-more.js:80 | nothing | unfiltered page | MISSING | works (by code) |
| Chart (#lChart hover) | all | none (client) | console-views-more.js:55; console.js:111-118 | nothing | tooltip per bucket, last label "Now" or "Today" | MISSING | misleading, workshops-links#M4 (24h groups by hour of day, so buckets from yesterday and today merge) |
| Link row (opens the link sheet, data-open) | all | none (client) | console-views-more.js:69; console.js:47 | nothing | sheet with Copy link, QR code, sources and devices | MISSING | works (by code) |
| "Copy link" (sheet button) | all | none (client copy of PUBLIC_URL plus path) | console-views-more.js:69; console.js:46 | nothing | "Copied." | MISSING | misleading, workshops-links#M10 (path is built from the creator code, not the link slug) |
| "QR code" (sheet toggle, data-toggle) | all | none (client) | console-views-more.js:69; console.js:50 | nothing | QR of the link | MISSING | misleading, workshops-links#M10 (QR has no utm_medium=qr, so scans are not told apart) |
| "Link templates" (header link) | all | GET /admin/link-templates | engine-routes.js:200 admin() | nothing | Link templates page | MISSING | works (by code) |
| "Who gets credit" (search form, name who) | all | GET /admin/links?who=<text>&range= | console-views-more.js:84; console-pages.js:148-161 creditChain | nothing | the credit chain for that person | MISSING | misleading, workshops-links#P1 (the form drops the creator filter) |
| "Assign a creator" (link in the chain) | all, edit there for owner, admin, member | GET /admin/unattributed | unattributed page | nothing | Unassigned sales | MISSING | works (by code) |
| "Control" tab, not on /admin/links | all | GET /admin/links/control | links-control-views.js:16 (tabs rendered only on control pages) | nothing | no way to reach Links control from the Links page or the rail | MISSING | unwired, new (reachable by typed URL only) |
| Links control tabs "Performance", "Control", "Settings" | all | GET /admin/links, /admin/links/control, /admin/links/control/settings | links-control-views.js:16; console-links-routes.js:22-23 | nothing | that tab | tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" | works |
| "Search name or campaign" (search, #lcQ) | all | GET /admin/links/control?search= | links-control-views.js:24; console-links.js:17-35 list | nothing | matching links | tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" | works |
| Status, Health, Template selects (autosubmit) | all | GET /admin/links/control?status=&health=&template= | links-control-views.js:25; console.js:64; console-links.js:17-35 | nothing | filtered list | MISSING | misleading, workshops-links#P9 (an "expired" status filter can never match) |
| "Clear" (link) | all | GET /admin/links/control | links-control-views.js:25 | nothing | unfiltered list | MISSING | works (by code) |
| "Previous" / "Next" (links) | all | GET /admin/links/control?page= | links-control-views.js:30 | nothing | next page of links | MISSING | works (by code) |
| Row checkbox and "Select all" (#lcAll) | owner, admin, member | none (client) | links-control-views.js:29; console.js:58-63 | nothing | selection bar with "N selected" | MISSING | works (by code) |
| Selection bar "Pause" (opens lcPause sheet, reason, "Preview") | owner, admin, member | POST /admin/links/control/bulk/preview action=pause | links-control-views.js:34-36; console-links-routes.js:46-50 | nothing yet | preview page with the count | tests/affiliate-links.test.js: "L1, L2: bulk pause previews the count, applies once with one bulk row plus one per link, and can be undone" | works |
| Selection bar "Resume" (submit) | owner, admin, member | POST /admin/links/control/bulk/preview action=resume | links-control-views.js:34; console-links-routes.js:46-50 | nothing yet | preview page | MISSING | works (by code) |
| Selection bar "Set destination" (opens lcDest sheet, "Preview") | owner, admin, member | POST /admin/links/control/bulk/preview action=destination | links-control-views.js:34-36; console-links-routes.js:46-50 | nothing yet | preview page | MISSING | works (by code) |
| Selection bar "×" and sheet "Cancel" | owner, admin, member | none | console.js:62; data-close | nothing | selection cleared or sheet closed | MISSING | works (by code) |
| Preview page apply button ("<What> N links") | owner, admin, member | POST /admin/links/control/bulk/apply | links-control-views.js:39-45 (button at :42); console-links-routes.js:51; console-links.js:106 bulk | one bulk row plus one change row per link, links paused, resumed or pointed | /admin/links/control?msg=bulk, "Bulk change applied." | tests/affiliate-links.test.js: "L1, L2: bulk pause previews the count, applies once with one bulk row plus one per link, and can be undone" | works |
| Preview page "Back" (link) | all | GET /admin/links/control | links-control-views.js:42, :44 | nothing | list | MISSING | works (by code) |
| Undo a bulk change | owner, admin, member | none | console-links.js bulkUndo has no route | nothing | no control on screen | MISSING | unwired, workshops-links#P10 |
| Link name (row link) | all | GET /admin/links/control/:id | console-links-routes.js:33-34; links-control-views.js:47 | nothing | link detail with history | tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" | works |
| "Save status" (select Active, Paused, Archived, plus reason) | owner, admin, member | POST /admin/links/control/:id/status | console-links-routes.js:52-59; console-links.js:52-72 update | link status and reason, change row; paused and archived stop crediting | detail page, "Saved." | tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" | misleading, new (Archived is offered for the main link, then the save fails with 400) |
| "Save destination" (destination, Expires, after-expiry URL) | owner, admin, member | POST /admin/links/control/:id/destination | console-links-routes.js:52-59; console-links.js:52-72 | destination and expiry, change row | detail page, "Saved." | tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" | misleading, workshops-links#M7 (Expires is read and shown in UTC) |
| "Rotate campaign name" (form, non-main links) | owner, admin, member | POST /admin/links/control/:id/rotate | console-links-routes.js:52-59; console-links.js:74-85 rotate | new campaign name live, old name kept until it expires, change row | detail page, rotated message | tests/affiliate-links.test.js: "L3: a rotated link counts under the new name and the old name until it expires, then is archived" (function, not HTTP) | works |
| "Undo" (history row) | owner, admin, member | POST /admin/links/control/:id/undo | console-links-routes.js:52-59; console-links.js:89-102 undo | restores status, reason, destination and expiry | "Change undone." | tests/affiliate-links.test.js: "undo refuses to overwrite a newer change" | broken, workshops-links#B3 (undo of a rotation leaves the new campaign name) |
| "Back to links" (link) | all | GET /admin/links/control | links-control-views.js:51 | nothing | list | MISSING | works (by code) |
| Links settings "Save settings" (form) | owner, admin, member | POST /admin/links/control/settings | console-links-routes.js:45 to links.saveSettings | link settings (paused behaviour and others), change row | settings page, "Saved." | tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP" | works |

## Jobs
### See how links performed this week
1. "7d" (segment link) or key w . proof: MISSING
2. "Filter" to one creator (link) . proof: MISSING
3. Hover the chart . proof: MISSING
Job proof: MISSING (tests only check the page renders). Status: works (by code).

### Find out who gets credit for a person
1. Type a name in "Who gets credit" and submit (search) . proof: MISSING
2. "Assign a creator" when nobody does (link) . proof: MISSING
Job proof: MISSING. Status: misleading (workshops-links#P1).

### Share a creator's link or QR
1. Open the row (sheet) . proof: MISSING
2. "Copy link" or "QR code" . proof: MISSING
Job proof: MISSING. Status: misleading (workshops-links#M10).

### Pause a set of links, then put them back
1. Reach /admin/links/control (typed URL) . proof: MISSING
2. Tick rows, "Pause", reason, "Preview" . proof: tests/affiliate-links.test.js: "L1, L2: bulk pause previews the count, applies once with one bulk row plus one per link, and can be undone"
3. Apply . proof: tests/affiliate-links.test.js: "L1, L2: bulk pause previews the count, applies once with one bulk row plus one per link, and can be undone"
4. Undo the bulk change . proof: MISSING (no route)
Job proof: tests/affiliate-links.test.js: "L1, L2: bulk pause previews the count, applies once with one bulk row plus one per link, and can be undone" (undo there is the function, not a screen control). Status: unwired (no entry link, no bulk undo control).

### Point one link somewhere else until a date
1. Open the link (row link) . proof: tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP"
2. "Save destination" with Expires . proof: tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP"
3. "Undo" if wrong . proof: tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP"
Job proof: tests/affiliate-links.test.js: "console: Links control pages, CSRF on every change, role check, history and undo over HTTP". Status: misleading (workshops-links#M7, expiry in UTC).

### Rotate a campaign name and undo it
1. "Rotate campaign name" . proof: tests/affiliate-links.test.js: "L3: a rotated link counts under the new name and the old name until it expires, then is archived"
2. "Undo" on the rotation row . proof: MISSING
Job proof: MISSING. Status: broken (workshops-links#B3).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Clicks, sign-ups, partners per range | console-pages.js:118-146 linksPage (screens.grouped, grouped by utm_campaign) | Home uses the same grouped metrics (console-data.js:153). Rows group by campaign name, so two links with one campaign merge (workshops-links#B6). |
| Chart buckets | console-pages.js:118-146 (hourly buckets keyed HH24 for 24h) | Disagrees with the range: hour of day, not hour (workshops-links#M4). |
| "All" range | console-pages.js:116 RANGES all = 90 | Labelled "Last 90 days" here; the segment reads "All" (workshops-links#M3). |
| Link path in rows and sheet | console-pages.js:118-146 (creator code) | Creator profile and the app show the slug path (workshops-links#M10). |
| Credit chain (last creator link within 90 days) | console-pages.js:148-161 creditChain | Matches the 90 day cookie rule in link-click. Agrees. |
| Links control status, health, clicks | console-links.js:17-35 list | Status "expired" is never returned by the filter (workshops-links#P9). |

## Classic page still reachable
None for Links. /admin/links?view=classic and /admin/links/control?view=classic return null from console-routes.js:31 and no legacy handler matches, so the request ends at backend/server.js:740 fail(404) (by code). The engine pages under the Links area stay reachable from their own URLs: /admin/link-templates (header link above), /admin/custom-values, /admin/attribution and /admin/attribution/parity (engine-routes.js:200 and console-routes.js:55), mapped in their own section files.

## One press link (16 Dec 2026)
"New link" beside a creator on Links posts `/admin/links/new` (backend/lib/console-links-routes.js, `links.teamLink`). It makes one live link named after the day, shows the full address at once and records who made it. Two presses together make one link. It opens the workshop page the owner has chosen. A link made here uses one of the creator's 20. Proof: tests/link-journey.test.js.
