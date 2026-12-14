# Console: Attribution parity

Purpose: compare today's credit numbers (legacy) with the new attribution read API, screen by screen, and switch each screen over.
Who can see it: owner, admin, member, read_only can view (links area, backend/lib/team.js:43 AREA_OF puts attribution under links). The switch POST is owner only, others get 403 (backend/lib/console-routes.js:83).
URL(s): /admin/attribution/parity (console-routes.js:55, crumbs Links). Page: apps/admin-portal/backend/attribution-views.js parityPage and screenBlock. Screen figures: backend/lib/console-pages.js:251 screensParity. Differences and checks: engine/attribution/reconcile.js parity. Not linked anywhere in the console. Reachable from the classic Links tabs (apps/admin-portal/backend/admin-views.js:14) or by typing the URL (console-controls#26).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Screen switch Legacy / API (data-autosubmit, one per screen: home, creators, workshops, links, sales, kit, tasks, portal_home, portal_results) | owner | POST /admin/attribution/read-api {screen, value} | console-routes.js:83 screens.set | read API flag for that screen, audit row | redirect to #read-<screen>, flash from results.js:72 | tests/attribution-read-cutover.test.js: "owner toggle: POST flips the flag, writes an audit row, needs CSRF and the owner" | works |
| No script fallback button (Use read API / Back to legacy) | owner | same POST | same | same | same | tests/attribution-read-cutover.test.js: "owner toggle: ..." | works |
| Switch as admin, member or read_only | admin, member, read_only | same POST | console-routes.js:83 | nothing | 403 after the switch looked usable | tests/attribution-read-cutover.test.js: "owner toggle: ..." | misleading (console-controls#9) |
| Reaching the page from the console | all | GET /admin/attribution/parity | console-routes.js:55 | nothing | no console link leads here | MISSING | unwired (console-controls#26) |

## Jobs
### Move one screen to the read API
1. Open /admin/attribution/parity by URL . proof: tests/attribution-read-cutover.test.js: "parity page: Screens section lists every screen with legacy, read API and difference, no dashes or inline style"
2. Compare Legacy, API, Difference for that screen . proof: same
3. (Screen switch Legacy / API) . proof: tests/attribution-read-cutover.test.js: "owner toggle: ..."
Job proof: ok. Status: unwired for discovery (console-controls#26), works once there.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Home clicks, sign-ups, attended, new partners, last 30 days | console-pages.js:260 | This is the check. Difference column shows any gap |
| Creators clicks, sign-ups, partners, commission earned (AUD, rounded dollars) | console-pages.js:261 | Same |
| Workshops next session, tiles, all sign-ups, guests, attended, credited | console-pages.js:263 | Same |
| Links clicks and sign-ups, last 30 days | console-pages.js:266 | Same |
| Sales credited, no creator, on hold, payable, commission AUD | console-pages.js:268 | Same |
| Kit clicks and sign-ups | console-pages.js:271 | Same |
| Tasks badge and sales with no creator | console-pages.js:273 | Same, and matches the Tasks badge (console-data.js:72) |
| Portal home 7 days, portal results 30 days | console-pages.js:275 | Same |
| Differences by known problem (open, resolved) | engine/attribution/reconcile.js parity byProblem | Not compared |
| Unexplained differences and latest refs | reconcile.js parity unexplained | Not compared |
| Checks 1 to 9 pass, fail, skipped, failures | reconcile.js last run checks | Not compared |
