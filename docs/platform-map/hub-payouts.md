# Creator hub: Earnings (payouts)

Purpose: commission on hold, ready and paid; request one payout; download the ledger; see payout history and how commission works.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696). Seat buyers are never named.
URL(s): `/hub/payouts`, `/hub/payouts?show=pending|ready|paid`, `/me/ledger.csv`.

Render: `pages.earnings` (apps/creator-portal/backend/portal-pages.js:141), data `payouts.earnings` (backend/lib/payouts.js:81). Setup strip with the payout nudge shows above it (backend/server.js:157-160).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Request payout" (button, opens sheet) | creator with `canRequest` (available > owed, details on file, no open request) | client `data-open="reqsheet"` | portal-pages.js:167; apps/creator-portal/frontend/portal.js:28 | nothing | sheet "Request payout" with the amount net of what is owed back | MISSING | works (by code) |
| Sheet "Request $<available minus owed>" (form button) | creator | POST `/hub/payouts/request` | backend/server.js:549; backend/lib/payouts.js:118 `requestPayout` | one `payout_requests` row (status `requested`), lines tied to it; team alert queued | back on Earnings, headline "Payout requested" | tests/p0.test.js: "a creator can hold one open payout request, for available AUD only" | works |
| Second request while one is open, or with no details | creator | POST `/hub/payouts/request` | backend/lib/payouts.js:123-124 | nothing | 409 error page "You already have a payout request open." / "Add your payout details in Settings first." | tests/p0.test.js: "a creator can hold one open payout request, for available AUD only" | works |
| "Request payout" disabled (button) | creator without `canRequest`, owner view | none | portal-pages.js:167 | nothing | greyed button with a reason line | tests/journeys-portal.test.js: "journey portal: a brand-new creator sees plain empty states, not blanks or errors" | works |
| "Add payout details" (link in the reason line) | creator without details | GET `/hub/settings#payout` | portal-pages.js:167 | nothing | Settings, payout row | MISSING | works (by code) |
| Tabs "Pending", "Ready", "Paid" with counts (links) | all hub roles | GET `/hub/payouts?show=<tab>` | portal-pages.js:168 | nothing | that list | MISSING | works (by code) |
| Campaign line title (link) | all hub roles | GET `/hub/campaign-posts/<id>` | portal-pages.js:160 | nothing | the post page | MISSING | works (by code) |
| "Download CSV" (link) | creator (hidden in owner view) | GET `/me/ledger.csv` | backend/server.js:802-806; backend/lib/portal.js:59, :82 | nothing | CSV file `commission-ledger.csv` | tests/content.test.js: "content 11, 12: seat commission and content lines share one AUD request; cancel, pay, payAll and clawback netting agree" (with `?range=365`); tests/journeys-portal.test.js: "journey portal: one creator never sees or changes another creator's data" | misleading, money#P1 (still open): the link passes no range, so the file holds only the last 30 days while the page lists all time, and status is the raw database word |
| Payout details "Replace" / "Add" (link) | creator | GET `/hub/settings#payout` | portal-pages.js:172 | nothing | Settings | MISSING | works (by code) |

## Jobs
### Get paid
1. Add tax and payout details (Setup step or Settings) . proof: tests/p0.test.js: "payout details are validated, encrypted at rest and visible in full only to the owner"
2. Wait for the hold to end; line moves to "Ready" . proof: tests/p0.test.js: "a creator can hold one open payout request, for available AUD only"
3. "Request payout", then "Request $x" . proof: same test
4. Team marks it paid; history shows "Paid" with reference . proof: tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together"
Job proof: tests/p0.test.js: "mark paid needs CSRF and a reference, then closes the request and its commissions together". Status: works.

### Keep a record
1. "Download CSV" . proof: tests/content.test.js: "content 11, 12: seat commission and content lines share one AUD request; cancel, pay, payAll and clawback netting agree"
Job proof: same test (only with a range the link never sends). Status: misleading, money#P1.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Headline label and figure | `en.open` amount, else `t.available` "Ready to request", else `t.pending` "On hold" (portal-pages.js:145) | Fixed since money#M3: an open request now shows first. But "Ready to request" shows gross `available`, while the sheet and the console profile ("due", apps/admin-portal/backend/console-views.js:147) use `available - owed`. When a creator owes back from a refund the headline is higher than what they can request. misleading, new |
| "$x on hold · $x ready · $x paid · $x owed back" | `payouts.totals` (backend/lib/payouts.js:62) | App Earnings returns the same four totals (backend/lib/mobile-data.js:66-67). Console profile "Commission on hold" = `totals.pending` (console-views.js:147, :163). Agrees |
| Line states "Ready now", "Requested", "Being checked", "On hold", "Ready <date>", "Waiting on fees" | `state` (portal-pages.js:158) | App labels differ: a held sale line reads "On hold" in the app and "Being checked" on web; a pending line reads "Pending until <date>" in the app and "Ready <date>" on web (mobile-data.js:68). Same state, different words. Fixed since money#M4 for the web wording |
| Reason line | portal-pages.js:149-151 | App `why_not` comes from `path.payoutWhy` (apps/creator-portal/backend/path-views.js:20), a different function with different wording |
| "earn <rate>%", "<n> days" hold and window | `commission_rate_bp`, `HOLD`, `WINDOW` constants (portal-pages.js:162, :175-176) | Same constants the commission code uses. Agrees |
| Payout history (last 20) | `payout_requests` not requested (payouts.js:84) | App `history` same query. Agrees |
