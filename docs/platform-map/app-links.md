# App: Links

Purpose: the creator's main link and per-platform tracking links with 30-day counts; copy, make, archive and restore.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`); every links route needs a passed rules check (`backend/lib/mobile-data.js:75`, `backend/lib/mobile-api.js:102`, :149), same gate as the hub Links page (`apps/creator-portal/backend/path-views.js:57`).
URL(s): app `/links`. API: GET `/api/m/v1/links?range=30`, POST `/links`, POST `/links/{id}/archive|restore`, PATCH `/links/{id}` (refused).

Proof keys: see `app-shell.md`. AL5: `tests/affiliate-links.test.js`: "L5, L7: the app shows link name URLs and QR addresses, refuses destination edits with 403, and allows one slug change". AE2E: `tests/affiliate-links.test.js`: "end to end: approve, link, bot ignored, click, sign-up, attended, sale at 5% of net, hold, refund; identical numbers in the console, portal and app". RC: `tests/attribution-read-cutover.test.js`: "mobile API: results, leaderboard, links, kit stats and home counts carry no money (T-K3, T-K5, T-K8)". MPL: `apps/mobile/__tests__/post-link.test.ts`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Screen load and pull to refresh | creator | GET `/links?range=30` | app `apps/mobile/src/app/links.tsx:15`; server `mobile-api.js:23`, `mobile-data.js:74`, `backend/lib/links.js:245` | nothing | main link with clicks, sign-ups, attended; tracking links; archived | EJ, AL5, AE2E (app main counts equal console and portal), RC | works |
| "Take the rules check" (locked, 422) | creator | app `/onboarding/rules` | `links.tsx:27`, :29 | nothing | rules screen | MISSING | works (by code) |
| "Copy link" (main) | creator | clipboard | `links.tsx:80` | clipboard | toast | MISSING | works (by code) |
| "New link" (disabled at the cap), platform chips, "Label", "Make link" | creator | POST `/links {label, source}` | app `links.tsx:43`, :83, :91 to :102; server `mobile-api.js:101` to :105, `portal.createLink` | `creator_links` row | new row in Tracking links | EJ ("create link" 201), AL5 | works |
| Row "Copy" | creator | clipboard | `links.tsx:60` | clipboard | toast | MISSING | works (by code) |
| Row "More" menu, "Archive" / "Restore" | creator | POST `/links/{id}/archive` or `/restore` | app `links.tsx:36`, :63, :64; server `mobile-api.js:148` to :151, `portal.archiveLink` | `creator_links.archived_at` | row moves between sections | EJ ("archive link", "restore link") | works |
| Link status (paused, expired) | creator | none | server returns `status` and `status_reason` (`mobile-data.js:78`), the row never shows them (`links.tsx:55` to :66) | nothing | a paused or expired link looks live | MISSING | misleading (workshops-links#M8) |
| QR code or Share | creator | none | server returns `qr_url` (`mobile-data.js:78`, :80); the screen has no QR or share control | nothing | no way to show a QR at a table or share from here | AL5 (server returns QR) | unwired (workshops-links#P4) |
| Change slug | creator | PATCH `/me/slug` | server `mobile-api.js:81` to :85; no app control | nothing | not reachable in the app | AL5 (server) | unwired (new) |

## Jobs
### Make a link for a platform and use it
1. Rules passed (gate) . proof: EJ
2. New link, choose platform, label, Make link (POST `/links`) . proof: EJ, AL5
3. Copy the new row . proof: MISSING
Job proof: EJ. Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Main link clicks, sign-ups, attended (30 days) | `mobile-data.js:80` from `links.creatorLinks` key `mobile` | Equal to console and portal per AE2E. Reads the `read_api_mobile` flag; the hub links page reads its own flag (`links.js:244`). |
| Per-link counts | `mobile-data.js:77` | Same `creatorLinks` rows as the hub links table. |
| "N of M active" cap | `mobile-data.js:81` `active`, `limit` | Same `max_active` as hub. |
