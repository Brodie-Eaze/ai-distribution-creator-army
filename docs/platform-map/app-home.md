# App: Home tab

Purpose: the creator's daily screen. Greeting, next setup step, today's kit pick to copy and mark posted, this week's clicks, the next workshop, recent activity, more kit pieces.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`), server session check `backend/lib/mobile-auth.js:75`.
URL(s): app `/home`. API: GET `/api/m/v1/home`, `/me`, `/notifications?limit=10`, `/content/kit`, `/results?range=7`; POST `/content/kit/{id}/posted`.

Proof keys: see `app-shell.md`. TA: `tests/tracking-accuracy.test.js`: "one scenario, one answer: console, portal, mobile and the leaderboard show identical figures for the same creator and period". PU: `tests/push.test.js`: "new creative pushes". HP: `tests/hub.test.js`: "post log counts only the session creator, checks platform, and drives streak and admin usage" (web route, same `hub.logPost`). RC: `tests/attribution-read-cutover.test.js`: "mobile API: results, leaderboard, links, kit stats and home counts carry no money (T-K3, T-K5, T-K8)". MH: `apps/mobile/__tests__/home.test.ts`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Bell icon "Inbox" (dot when unread) | creator | app `/notifications` | `apps/mobile/src/app/(tabs)/home/index.tsx:97` | nothing | Inbox sheet | MISSING | works (by code) |
| Avatar with streak ring | creator | app `/me` | `home/index.tsx:98`, `apps/mobile/src/components/home.tsx:7` | nothing | Me tab. The photo never shows: `/me` returns no `photo_url` (`backend/lib/mobile-data.js:63`) | MISSING | misleading (creator-lifecycle#23) |
| "Next step" card | creator | app route from `STEP_ROUTE` | `home/index.tsx:80`, :108, `apps/mobile/src/components/path.tsx:1` | nothing | agreement, rules, notifications or Links screen | MISSING | misleading (creator-lifecycle#7): built from the 4-step `/me` path, not the 8-step setup the hub and console show |
| "Today's pick" card | creator | app `/kit/{id}` | `home/index.tsx:120` | nothing | Kit piece | MISSING | works (by code) |
| "Copy caption" (pick) | creator | none (clipboard) | `home/index.tsx:128`, `copy_text` from `mobile-data.js:109` | clipboard | button reads "Copied" | PU ("copied captions open with #ad", "every link names its creative") | works |
| "Mark posted" (pick); "Where did you post it?" action sheet for an any-platform piece | creator | POST `/content/kit/{id}/posted` `{platform}` | app `home/index.tsx:56` to :78, :129; server `backend/lib/mobile-api.js:153`, `hub.logPost` | `creator_posts` row | "Posted", "+1 day" when it starts today's streak; reloads Home and kit; failure toast "Could not mark it as posted. Try again." | HP (logPost via web route), PU (posting streak after `hub.logPost`); app route MISSING | works |
| "This week" block | creator | app `/results` | `home/index.tsx:140` | nothing | Results | MISSING | works (by code) |
| "Next workshop" row | creator | app `/workshop` | `home/index.tsx:161` to :167 | nothing | Workshop screen | MISSING | works (by code) |
| Activity "See all" | creator | app `/results` | `home/index.tsx:173` | nothing | Results | MISSING | works (by code) |
| "More from the kit" "See all" | creator | app `/post` | `home/index.tsx:180` | nothing | Post tab | MISSING | works (by code) |
| Kit tile (horizontal row) | creator | app `/kit/{id}` | `home/index.tsx:182` | nothing | Kit piece | MISSING | works (by code) |
| Pull to refresh | creator | GET `/home`, `/me`, `/notifications?limit=10`, `/content/kit`, `/results?range=7` | `home/index.tsx:81`; server `mobile-api.js:16` to :42 | `syncInbox` back-fill (`mobile-data.js:128`) | fresh figures | EJ (each GET 200) | works |
| Sale celebration (auto, once per unread sale notice) | creator | app `/celebrate?sale=` | `home/index.tsx:35` to :49 | SecureStore key `celebrated_sale.<id>` | full-screen celebration. Inbox sale rows carry no `sale_id`, so it shows the newest sale (`apps/mobile/src/app/celebrate.tsx:40`) | MISSING | works (by code) |

## Jobs
### Post today's pick
1. Copy caption (clipboard) . proof: PU (text)
2. Post it outside the app . proof: n/a
3. Mark posted (POST `/content/kit/{id}/posted`) . proof: HP, PU (function)
Job proof: MISSING over the app route. Status: works (by code).

### Check how the week went
1. Read "This week" figure and chart . proof: TA (mobile results 7 days)
2. Tap through to Results . proof: MISSING
Job proof: TA. Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Greeting first name | `mobile-data.js:130` `greeting_name` | Same display name as the hub header (`portal-data.js:52`). |
| Streak line and ring, "+1 day" | `mobile-data.js:119` `posting` (Brisbane days, `hub.postStats`) | Same function as the hub post log. PU ("one post today is a one day streak"), MH. |
| Today's pick | `mobile-data.js:129` `hub.postOfDay(k.items)` | Hub Home picks with `hub.postOfDay` too, but skips banners and prefers pieces with art (`apps/creator-portal/backend/portal-data.js:60` to :62). The app passes every kit item, banners included, so the two can show different picks on the same day. new. |
| This week: clicks, sign-ups, new partners, chart | `/results?range=7` (`mobile-data.js:135`, `portal.report` key `mobile`) | Hub Home week line reads `screens.grouped('portal_home', 7 days)` (`portal-data.js:63`). Same counts: TA asserts portal Results 7 days = groupedMetrics = mobile Results. Different read-API flags (`read_api_mobile` vs `read_api_portal_home`) could split them if only one flag is on. |
| Next workshop line and countdown chip | `mobile-data.js:126` and :127 (first future `workshops.open`, else `NEXT_WORKSHOP` env) | Hub uses `console-data.js:60` to :66: same order and source. Both prefer a later Zoom session over an earlier manual date (workshops-links#M6). Label fallback differs slightly (app keeps text after the first `|` only). No test asserts `next_workshop`. |
| Next setup step | `/me` path (`mobile-data.js:62`, `apps/creator-portal/backend/path-views.js:10`) | Disagrees with the hub "Setup: N of 8" (`backend/lib/onboarding.js:59`). creator-lifecycle#7. |
| Activity (3 newest) | `/results?range=7` events (`mobile-data.js:146`) | Same events list as hub Results (`portal.report`). |
| Unread dot | `/notifications` unread (`mobile-data.js:44`) | See `app-shell.md`. |
| Not shown although `/home` returns them | `earnings`, `month`, `rank`, `announcements`, `open_tasks`, `next_move` (`mobile-data.js:130` to :132) | Team announcements reach the app only as inbox rows (`mobile-data.js:41`); there is no announcements block like the hub. RC checks `/home` carries no money keys apart from `earnings`. |
