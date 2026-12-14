# Admin console: Home

Purpose: one screen with sales through creators for the period, the funnel, what needs the owner now, money owed, the next workshop, top creators and the latest activity.
Who can see it: home view, which every preset role has (owner, admin, member, read_only); gate `team.authorize(who, 'GET', '/admin')` at backend/server.js:612. Signed out, /admin shows the sign-in page instead (server.js:606-610). Buttons inside Home post to other areas, so each one needs edit on its own area (see Role column).
URL(s): `/admin`, `/admin?range=7`, `/admin?range=30`.

Route: backend/lib/console-routes.js:37-41 (any `range` other than `7` means 30 days; the Tasks list is trimmed by `reach()` at :35 so an "Open" link a role cannot open is dropped). Data: `home()` in backend/lib/console-data.js:150-159. View: `homePage()` in apps/admin-portal/backend/console-views.js:40-84.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "7 days" (range button, form GET) | home view | GET /admin?range=7 | console-views.js:77, console-routes.js:38 | nothing | headline figure, funnel and sales timeline for the last 7 days | tests/tracking-accuracy.test.js: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period" (calls `home(s, 7)` and checks the funnel) | works |
| "30 days" (range button, form GET) | home view | GET /admin?range=30 | console-views.js:77, console-routes.js:38 | nothing | the same blocks for 30 days (the default) | tests/tracking-accuracy.test.js: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period" | works |
| Headline figure "New sales through creators, last N days" (link) | home view | GET /admin/payouts | console-views.js:75 | nothing | Payouts page. The figure is gross sales, which is listed on Sales (`/admin/sales`), not Payouts | MISSING | misleading, new |
| Funnel "N clicks" (link) | home view | GET /admin/links | console-views.js:76 | nothing | Links page | MISSING | works (by code) |
| Funnel "N sign-ups" (link) | home view | GET /admin/workshops | console-views.js:76 | nothing | Workshops page | MISSING | works (by code) |
| Funnel "N attended" (link) | home view | GET /admin/workshops | console-views.js:76 | nothing | Workshops page | MISSING | works (by code) |
| Funnel "N new partners" (link) | home view | GET /admin/creators | console-views.js:76 | nothing | Creators page | MISSING | works (by code) |
| Sale marker on the timeline (link, hover tip) | home view | GET /admin/creators/:id, or /admin/payouts when the creator is unknown | console-views.js:49 | nothing | that creator's profile | MISSING | works (by code) |
| "See all N" / "Tasks" (Needs you header link) | home view | GET /admin/tasks | console-views.js:79 | nothing | Tasks page; N is the full task count, Home shows the first 4 (:55) | tests/console.test.js: "the Tasks badge is the same number on every page and matches "See all N"" | works |
| Needs you row title (link) | home view | GET the task's href, or /admin/tasks when `reach()` dropped it | console-views.js:56, console-routes.js:35 | nothing | the page the task points at | MISSING | works (by code) |
| "Approve <first name>" (Needs you button, interviewed application) | applications edit (owner, admin, member) | POST /admin/applications/:id/approve with `back=/admin` | backend/server.js:454-458 | creates the creator, links, funnel pages, `creator.approved` event, queues the welcome email, posts the GHL approved hook (server.js:142-147, backend/lib/store.js:209-233) | the "Creator approved" page with private links, not Home (`back` is ignored here). Its email line follows the GHL hook only (creator-lifecycle#11) | tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused" (the route) | misleading, creator-lifecycle#11 |
| "Open application" / "Review application" (Needs you link) | applications view | GET /admin/applications/:id | console-data.js:83-85 | nothing | the application | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" (the page) | works |
| "Assign creator" (Needs you link, sale with no creator) | payouts view | GET /admin/unattributed | console-data.js:88-89 | nothing | the classic unattributed sales page | MISSING | works (by code) |
| "Record as paid" (Needs you link, payout request) | payouts view | GET /admin/payouts#pay-request-:id | console-data.js:91-92 | nothing | Payouts with that request row; the row is selected, the sheet does not open (console-controls#17) | tests/money-v2.test.js: "M1, M2, M3, M5: money figures agree across Home, Payouts, the profile and the creator" (asserts the `pay-request-<id>` anchor exists) | works |
| "Review payments" / "Review held sales" (Needs you link) | payouts view | GET /admin/commissions | console-data.js:96-99, backend/lib/console-links-routes.js:25 | nothing | the commissions review page | tests/money-v2.test.js: "B4: a payment that needs review shows as a task and can be counted as a seat from the console route" | works |
| "Resend invite" (Needs you button, agreement or password missing) | creators edit (owner, admin, member) | POST /admin/creators/bulk with `one=remind:<id>`, `back=/admin` | backend/server.js:486-493 | `store.reissue` rotates `dashboard_token_hash` and `onboarding_token_hash`, queues the welcome email, posts the GHL approved hook; signs the creator out of the hub and app (creator-lifecycle#6) | back on Home with "Invite links refreshed and sent to the welcome workflow." or, when GHL is not set, "New invite links made, but the welcome email is not connected..." even though the outbox email was queued (creator-lifecycle#11) | tests/journeys-admin.test.js: "creators: add by the team, bulk pause and resume, reminders, photo needs a file, and a wrong tenant id is not found" (remind with `back`, not the `one=` form) | misleading, creator-lifecycle#6, creator-lifecycle#11, creator-lifecycle#10 |
| "Open creator" (Needs you link, stuck in setup or no payout details) | creators view | GET /admin/creators/:id | console-data.js:110-113 | nothing | the profile | MISSING | works (by code) |
| "Approve" / "Done" (Needs you button, workflow task) | tasks edit (owner, admin, member) | POST /admin/tasks/:id/approve or /done with `back=/admin` | backend/lib/engine-routes.js:78, :210 | `workflows.taskAction` resumes or closes the run | back on Home with "Approved." or "Marked done." (results.js:71). The Reject button the Tasks page has is not on Home | tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened" (shown with read-alert) | works |
| "Mark read" (Needs you button, workflow alert) | tasks edit | POST /admin/tasks/:id/read-alert with `back=/admin` | backend/lib/engine-routes.js:79, :210 | marks the owner alert read | Home with "Alert marked read." | tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened" | works |
| "Connect Google sign-in" (Needs you link) | settings view | GET /admin/connectors/integrations | console-data.js:122-124 | nothing | Connections. Shown only when someone is invited and Google sign-in is not set up | MISSING | works (by code) |
| "N held for review" (Money link) | payouts view | GET /admin/commissions | console-views.js:64 | nothing | commissions review page | MISSING | works (by code) |
| "N owed back by creators" (Money link) | payouts view | GET /admin/payouts?tab=hold#owed | console-views.js:64 | nothing | Payouts on the hold tab | MISSING | works (by code) |
| "Pay $X" (Money button link) | payouts view | GET /admin/payouts | console-views.js:66 | nothing | Payouts; recording payments needs the Record payouts permission there (team.js:54) | MISSING | works (by code) |
| "See payouts" (Money link) | payouts view | GET /admin/payouts | console-views.js:66 | nothing | Payouts | MISSING | works (by code) |
| "All sessions" (Next workshop header link) | home view | GET /admin/workshops | console-views.js:81 | nothing | Workshops | MISSING | works (by code) |
| Next workshop banner with live countdown (link) | home view | GET /admin/workshops | console-views.js:68, countdown shared/frontend/console.js:41-42 | nothing | Workshops. With no session: "No workshop is scheduled. Add a date in Workshops." (no link) | MISSING | works (by code) |
| "All creators" (Top creators header link) | home view | GET /admin/creators | console-views.js:82 | nothing | Creators | MISSING | works (by code) |
| Top creator tile (link) | home view | GET /admin/creators/:id | console-views.js:70-71 | nothing | the profile | MISSING | works (by code) |
| "Payouts" (Recent activity header link) | home view | GET /admin/payouts | console-views.js:83 | nothing | Payouts; the feed also lists sign-ups, so the label does not match (console-controls#15) | MISSING | misleading, console-controls#15 |
| Result line at the top | any | `ca_said` cookie | console-views.js:74, backend/server.js:239 | nothing | the line from the last action, once | tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened" | works |

## Jobs
### See how the last week went
1. Open Home, press "7 days". proof: tests/tracking-accuracy.test.js: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period"
2. Read the figure, funnel and timeline; click a sale marker to open the creator. proof: MISSING
Job proof: tests/tracking-accuracy.test.js: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period" (data only). Status: works.

### Clear what needs me from Home
1. Read "Needs you" (first 4 tasks). proof: tests/console.test.js: "the Tasks badge is the same number on every page and matches "See all N""
2. Press the row's button (Approve, Resend invite, Done, Mark read) or follow its link. proof: tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened"
3. Return to Home with a line saying what happened (Approve instead shows the private links page). proof: same test
Job proof: tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened". Status: works, with the Resend invite and Approve wording problems above.

### Pay creators what is ready
1. Money block, "Pay $X". proof: MISSING
2. Payouts page records each transfer (mapped in the Payouts section file). proof: see that file
Job proof: tests/money-v2.test.js: "M1, M2, M3, M5: money figures agree across Home, Payouts, the profile and the creator" (figures agree; the click path is not driven). Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| New sales through creators, last N days | sum of `payments.gross` per currency for seat sales with a standing commission in the window, console-data.js:32-38, :156 | Sales page lists the same rows (`console-pages.salesPage`); the link goes to Payouts instead (new) |
| Funnel clicks, sign-ups, attended, new partners | `screens.grouped(pool, 'home', ...)` for the window, console-data.js:153, :155 | Same grouped function as Creators and the profile, proven equal to portal, mobile and leaderboard by tests/tracking-accuracy.test.js: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period" |
| Sales timeline markers | same `sales()` rows, console-views.js:41-52 | Matches the headline figure |
| Owed to creators, ready now, on hold, held for review, owed back, next payable | `owed()` in console-data.js:137-146 | Ready equals Payouts "To pay": tests/money-v2.test.js: "M1, M2, M3, M5: money figures agree across Home, Payouts, the profile and the creator" |
| Needs you rows | `tasks(s, { quiet: true })`, console-data.js:72-127, :158 | Same list as Tasks and the sidebar badge |
| Next workshop and "N signed up" | `nextWorkshop` and `guestCount` (Zoom sessions only; an env date shows no count), console-data.js:60-66, :160-163 | Same source as the sidebar strip |
| Top creators (5): earned, sign-ups, stage word | lifetime `store.creators()` metrics, sorted by AUD earned, console-data.js:157; stage word console-views.js:71 | Lifetime, like the Creators list; the creator profile header shows last 30 days (see console-creators.md) |
| Recent activity (7) | `activity(s, 7, null, read)`, console-data.js:44-57, :153 | The bell uses `activity(s, 5)` without the read flag, so with `read_api_home` on the two can differ (new) |

## Classic page still reachable
`/admin?view=classic` is the old Home. Only the owner menu "Change log" links to it (with `log=all`). Its controls are listed in console-shell.md under "Classic page still reachable"; its range pills, activity tabs and pager drop `view=classic` and land back on this page.
