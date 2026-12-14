# App: Inbox (notifications)

Purpose: the creator's in-app inbox: sign-ups, attendance, sales, payouts, post decisions, team items, security notices; mark read and open the related screen.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`); rows are scoped to the creator (`backend/lib/mobile-data.js:51`).
URL(s): app `/notifications`. API: GET `/api/m/v1/notifications?limit=30&cursor=`, POST `/notifications/read`.

Proof keys: see `app-shell.md`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Inbox load and pull to refresh | creator | GET `/notifications?limit=30` | app `apps/mobile/src/app/notifications.tsx:26`; server `backend/lib/mobile-api.js:18`, `mobile-data.js:51`, back-fill `syncInbox` :29 | `mobile_notifications` rows added from events since the creator joined | list with unread marks; icon badge set (:37) | EJ (GET 200) | works |
| Scroll to the end (next page) | creator | GET `/notifications?cursor=` | `notifications.tsx:58` | nothing | older rows | MISSING (EJ pages `/posts`, not the inbox) | works (by code) |
| Tap a row | creator | POST `/notifications/read {ids}`, then app route | app `notifications.tsx:52` to :56, :141; server `mobile-api.js:75` to :79 | `read_at` set | sale and payout rows open Earnings; others open their deep link (`apps/mobile/src/lib/deeplinks.ts:22`) | EJ ("read inbox", all form) covers the route, the ids form MISSING | works |
| Swipe, "Mark read" | creator | POST `/notifications/read {ids}` | `notifications.tsx:118` to :125 | `read_at` set | row loses unread mark | MISSING | works (by code) |
| Header "Mark all read" | creator | POST `/notifications/read {all:true}` | `notifications.tsx:99`, :42 | all `read_at` set | badge cleared | EJ ("read inbox" 200) | works |
| "New campaign" and "Campaign application reviewed" rows | creator | `creatorarmy://campaigns/<id>` | rows made by `mobile-data.js:39`, :40; `deeplinks.ts:67` sends campaigns to Post | nothing | the Post tab, which has no campaigns. The app does not show campaigns, yet the inbox lists every live campaign (the preferences screen hides that topic, `mobile-data.js:27`) | MISSING | misleading (new) |
| "Payout marked paid" row | creator | `creatorarmy://earnings/payouts/<id>` | `mobile-data.js:37`; key `payout_sent` forces `/earnings` (`notifications.tsx:54`) | nothing | Earnings tab rather than that payout | MISSING | works (by code) |

## Jobs
### Clear the inbox
1. Open the inbox from the Home bell . proof: MISSING
2. Mark all read (POST `/notifications/read`) . proof: EJ
Job proof: EJ. Status: works.

### Act on a notice
1. Tap a row (mark read and route) . proof: MN (routing), EJ (read)
Job proof: MISSING end to end. Status: works, except campaign rows (misleading).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Unread count and badge | `mobile-data.js:44`, :51 | The hub bell shows the last five events with no read state (`apps/creator-portal/backend/portal-data.js:33`), so the counts differ by design. |
| Row text ("Workshop sign-up", "Commission earned", ...) | `mobile-data.js:34` to :41 | Built from the same tables the hub reads (`counted_registrations`, `commissions`, `payout_requests`). No amounts in the text. |
