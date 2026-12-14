# App: Workshop

Purpose: countdown to the next workshop with the creator's link to copy or share so people sign up.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`). Link is shown only after the rules step is done (`apps/mobile/src/app/workshop.tsx:21`).
URL(s): app `/workshop`. API: GET `/api/m/v1/me`, `/home`.

Proof keys: see `app-shell.md`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Screen load | creator | GET `/me`, GET `/home` | app `workshop.tsx:15`, :16; server `backend/lib/mobile-api.js:16`, :17, `backend/lib/mobile-data.js:126`, :127 | nothing | workshop label, date line, live countdown (days, hours, min, sec); "No workshop booked yet" when none | EJ (GET 200) | works |
| "Copy" (your link) | creator | clipboard | `workshop.tsx:47` | clipboard | button reads "Copied" | MISSING | works (by code) |
| "Share your link" | creator | OS share sheet | `workshop.tsx:56` | nothing | share sheet with the main link | MISSING | works (by code) |

No join link, no register control and no session list: the creator sees the date only. The hub workshops page has more (`/hub/workshops`).

## Jobs
### Invite people to the next workshop
1. Home, Next workshop row (see `app-home.md`) . proof: MISSING
2. Copy or Share your link . proof: MISSING
Job proof: MISSING. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Workshop label, date line, countdown | `mobile-data.js:126` (first of `workshops.open`, future only and sorted, `backend/lib/workshops.js:488`), fallback `NEXT_WORKSHOP` env :127 | Same source and order as the hub (`backend/lib/console-data.js:60` to :66). Both prefer the first Zoom session over a manual date (workshops-links#M6). No test asserts the figure. |
| Main link | `/me` `main_link` | Same link as the hub header and Links page. |
