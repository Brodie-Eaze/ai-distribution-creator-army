# App: Earnings (tab, entry, payout request, payout, celebrate)

Purpose: the creator's commission balance, each commission line, payout requests and history, and the sale celebration.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55` to :66); server scopes every read to the session creator (`backend/lib/mobile-api.js:44`, :51 to :55).
URL(s): app `/earnings?segment=`, `/earnings-entry?kind=&id=`, `/payout-request`, `/payouts/{id}`, `/celebrate?sale=`. API: GET `/api/m/v1/earnings?range=30`, `/me`, `/home`, `/results?range=30`, `/payouts/{id}`; POST `/payouts/request`.

Proof keys: see `app-shell.md`. ME: `apps/mobile/__tests__/earnings.test.ts` (client phase and step helpers only).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Earnings tab load and pull to refresh | creator | GET `/earnings?range=30`, `/me`, `/home`, `/results?range=30` | app `apps/mobile/src/app/(tabs)/earnings/index.tsx:18` to :21, :50; server `mobile-api.js:44`, `backend/lib/mobile-data.js:65`, `backend/lib/payouts.js:81` | nothing | headline figure for the phase (requested, ready or on hold), timeline, segments | EJ (GET `/earnings` 200, no `gross`/`net`/`fee` keys) | works |
| "Add payout details" (no details on file) | creator | app `/me/payout` | `earnings/index.tsx:72` | nothing | Payout details screen | MISSING | works (by code) |
| "Request payout" | creator | app `/payout-request` | `earnings/index.tsx:74` (disabled when `can_request` is false) | nothing | request sheet | MISSING | works (by code) |
| Segment "Pending" / "Ready" / "Paid" | creator | none (`router.setParams`) | `earnings/index.tsx:25`, :14 | URL param | the matching commission lines | ME | works |
| Commission line row | creator | app `/earnings-entry?kind=sale|campaign&id=` | `earnings/index.tsx:87` | nothing | entry sheet | MISSING | works (by code) |
| "Post today's pick" (empty state) | creator | app `/kit/{id}` or `/post` | `earnings/index.tsx:102` | nothing | Kit piece or Post tab | MISSING | works (by code) |
| Payout history row | creator | app `/payouts/{id}` | `earnings/index.tsx:112` | nothing | payout sheet | MISSING | works (by code) |
| "Payout in progress" row | creator | app `/payouts/{open id}` | `earnings/index.tsx:124` | nothing | payout sheet | MISSING | works (by code) |
| "Results" row | creator | app `/results` | `earnings/index.tsx:133` | nothing | Results | MISSING | works (by code) |
| Entry: "View post" (campaign line) | creator | app `/posts/campaign/{post_id}` | `apps/mobile/src/app/earnings-entry.tsx:19` | nothing | campaign post screen | MISSING | works (by code) |
| Payout request: "Request payout" | creator | POST `/payouts/request` with `Idempotency-Key` | app `apps/mobile/src/app/payout-request.tsx:24`, :54, `apps/mobile/src/lib/api.ts:130`; server `mobile-api.js:124`, idempotency :205 to :216, `payouts.requestPayout` | `payout_requests` row, commissions marked requested | back on Earnings with toast "Payout requested". The owner gets no email: the hub route calls `team.notify` (`backend/server.js:549`), the app route does not | EJ ("request payout" 201, "retry payout" same row, "payout isolation" 404) | misleading (console-controls#1) |
| Payout request: subtitle under the amount | creator | none | `payout-request.tsx:44` | nothing | "Ready to request today" when `can_request` is false (owed balance or open request), the opposite of the state | MISSING | misleading (new) |
| Payout request: "Add payout details" | creator | app `/me/payout` | `payout-request.tsx:28`, :52 | nothing | Payout details screen | MISSING | works (by code) |
| Payout request: auto close | creator | none | `payout-request.tsx:31`, :32 | nothing | closes to Home when agreement or rules are open, or to Earnings when nothing is ready and no request is open | MISSING | works (by code) |
| Payout sheet load and pull to refresh | creator | GET `/payouts/{id}` | app `apps/mobile/src/app/payouts/[id].tsx:9`; server `mobile-api.js:51` | nothing | amount, status badge, requested time, reference | EJ (GET `/payouts/{id}` 200, "payout isolation" 404) | works |
| Celebrate: "View earnings" | creator | app `/earnings` | `apps/mobile/src/app/celebrate.tsx:59` | nothing | Earnings tab | MISSING | works (by code) |
| Celebrate: "Share the news", "Show the amount" switch, "Share" | creator | OS share sheet | `celebrate.tsx:61`, :188, :194, :215, :217 | nothing | share sheet; amount only when the switch is on | MISSING | works (by code) |
| Celebrate: "Done" | creator | none | `celebrate.tsx:45`, :64, :76 | nothing | back, or Home | MISSING | works (by code) |

## Jobs
### Request a payout
1. Earnings, Request payout (opens sheet) . proof: MISSING
2. Request payout (POST `/payouts/request`) . proof: EJ
Job proof: EJ (server). Status: misleading. The request lands, but the owner is not alerted (console-controls#1), and the sheet subtitle reads "Ready to request today" when the creator cannot request.

### Check a commission
1. Earnings, pick a segment, tap a line . proof: ME (segment helper)
2. View post for a campaign line . proof: MISSING
Job proof: MISSING. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Headline: open request amount, available, or pending | `earnings/index.tsx:31`, `mobile-data.js:67` (`payouts.earnings` totals) | Same `payouts.earnings` the hub earnings page reads (`apps/creator-portal/backend/portal-data.js:47` context, `portal-pages.js:141`). money#M3 (commission state after a request) is fixed in code: `payouts.js:14` returns `requested` when `payout_request_id` is set. |
| Line states "Pending until <date>", "On hold", "Reversed" | `mobile-data.js:68` | Same rows as hub payouts list (`payouts.lines`). |
| `can_request` and the why-not note | `mobile-data.js:70` (`e.canRequest`, `path.payoutWhy`) | Same rule as the hub button (`payouts.js:86`). |
| Payout destination label | `mobile-data.js:70` `destination_label` | Same masked label as hub settings. |
| Celebrate amount | newest seat sale in `/earnings` (`celebrate.tsx:40`) | Inbox sale rows have no sale id, so it is always the newest sale, not the one tapped. |
| Results row figures (30 days) | `/results?range=30` | See `app-results.md`. |
