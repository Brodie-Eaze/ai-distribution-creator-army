# Creator hub: Results and links

Purpose: clicks, workshop sign-ups and new partners from the creator's link over a chosen range, a daily chart, per-link counts and recent activity.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696).
URL(s): `/hub/results`, `/hub/results?range=7|30|90|all`.

Render: `pages.results` (apps/creator-portal/backend/portal-pages.js:105), data `portal.report(pool, id, params, { key: 'portal_results' })` (backend/lib/portal.js:92).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Range tabs "7 days", "30 days", "90 days", "All" (links) | all hub roles | GET `/hub/results?range=<r>` | portal-pages.js:108; backend/lib/portal.js:12 `period` | nothing | figures for that range | tests/p0.test.js: "creator seat sales show amounts and states but never the buyer" (range=30) | works |
| Chart points (hover tooltip) | all hub roles | client only | portal-pages.js:110; apps/creator-portal/frontend/portal.js (chart tooltip) | nothing | day value | MISSING | works (by code) |
| "Make a tracking link" (link) | all hub roles | GET `/hub/links` | portal-pages.js:111 | nothing | Tracking links | MISSING | works (by code) |
| "Copy" per tracking link (button) | all hub roles | client only | portal-pages.js:112 | clipboard: `/c/<slug>?utm_source=&utm_campaign=` | "Copied" | MISSING | works (by code). Copies a different URL shape from Links (no sub-ID), see hub-links.md |
| Activity rows (text, last 12) | all hub roles | none | portal-pages.js:113 | nothing | text | tests/attribution-read-cutover.test.js: "creator portal: Home, Results and Leaderboard show counts only (T-K5)" | works |

## Jobs
### See how my link is doing
1. Menu "Results and links" . proof: tests/journeys-portal.test.js: "journey portal: one creator never sees or changes another creator's data"
2. Pick a range . proof: tests/p0.test.js: "creator seat sales show amounts and states but never the buyer"
Job proof: tests/attribution-read-cutover.test.js: "creator portal: Home, Results and Leaderboard show counts only (T-K5)". Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "n clicks · n sign-ups · n new partners" for the range | `portal.report` with read key `portal_results` (backend/lib/portal.js:92-98) | App Results calls the same `portal.report` with key `mobile` (backend/lib/mobile-data.js:134-149). Console profile uses key `creators` (backend/lib/console-pages.js:51). The demo has every read flag on except `portal_results` (docs/journeys/money.md), so web Results can show different counts from the app and the console for the same creator and range, new |
| "Last 7 days" here vs Home "This week" | Results: `portal_results`; Home: `screens.grouped(..., 'portal_home', window(7))` (apps/creator-portal/backend/portal-data.js:63) | Can disagree when the two flags differ, new |
| Per-link rows | `r.links` minus archived | Links page shows the same rows plus archived and earnings. Agrees on counts |
| Daily chart | `r.daily` | No app chart on Results. Console profile chart is 30 days from `counted_clicks` or engine daily (console-pages.js:52-53) |
