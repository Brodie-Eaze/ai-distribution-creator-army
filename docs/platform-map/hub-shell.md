# Creator hub: Shell (menu, top bar, bell, palette, banners, preview)

Purpose: the frame around every creator page: side menu, link chip, workshop strip, top bar (search, bell, photo menu), setup strip, read-only banners and the owner preview cookie.
Who can see it: creator with a `ca_creator` session (`store.bySession`, backend/lib/store.js:25, active creators only); owner preview cookie `ca_preview` (`creatorSession`, backend/server.js:128, apps/creator-portal/backend/creator-preview.js:13); owner and staff read-only through `/admin/creators/<id>/view/hub...` (backend/server.js:696). Public visitors are redirected to `/login` (backend/server.js:797).
URL(s): every `/hub` page; `/hub/_preview?t=<signed>`; `/hub/search.json`; `POST /me/signout`.

Rendering: `renderHub` (backend/server.js:153). The eight redesigned pages (`portalRender.NAMES`: home, content, training, leaderboard, results, payouts, start, agreement; apps/creator-portal/backend/portal-render.js:10) call `shell()` directly. The older pages (settings, rules, links, drop, hooks, offer, workshops, campaigns, campaign-posts, accounts) go through `portalRender.bridge` (portal-render.js:38), which makes `page()` in backend/lib/portal-views.js:124 hand its body to the same `shell()` with `legacy: true` (adds portal-legacy.css and ui.js).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Skip to content" (link) | creator, preview, owner view | `#content` anchor | apps/creator-portal/backend/portal-shell.js:63 | nothing | focus jumps to main | MISSING | works (by code) |
| "Creator Army / AI Distribution" brand (link) | all hub roles | GET `/hub` (base prefixed in owner view) | portal-shell.js:64 | nothing | Home | tests/hub.test.js: "starter content seeds once and every hub page renders for a session" | works |
| Profile block, name and "Partner · #n of m" (link) | all hub roles | GET `/hub/leaderboard` | portal-shell.js:53 | nothing | Leaderboard | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |
| "Your link /c/<slug>" chip with "Copy" (button) | all hub roles | client only, `data-copy` | portal-shell.js:54; apps/creator-portal/frontend/portal.js:18 | clipboard | label flips to "Copied" | MISSING | works (by code) |
| Menu "Home", "Content kit", "Training" (Grow group, links) | all hub roles | GET `/hub`, `/hub/content`, `/hub/training` | portal-shell.js:24, :50 | nothing | that page, item marked `aria-current` | tests/journeys-portal.test.js: "journey portal: every page sits on the one portal shell, the older ones included" | works |
| Menu "Results and links", "Leaderboard", "Earnings" (Track group, links) | all hub roles | GET `/hub/results`, `/hub/leaderboard`, `/hub/payouts` | portal-shell.js:25 | nothing | that page | tests/journeys-portal.test.js: "journey portal: every page sits on the one portal shell, the older ones included" | works |
| Content kit new-piece dot (badge) | creator | client only, localStorage `pxKit` | portal-shell.js:49; portal.js:37 | browser storage | dot hides after visiting `/hub/content` | MISSING | works (by code) |
| Training "n of m" badge | all hub roles | none | portal-shell.js:49 (from `hub.lessons`) | nothing | count | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |
| Earnings "$x on hold" badge | all hub roles | none | portal-shell.js:49 (`x.hold` = `payouts.earnings().totals.pending`, apps/creator-portal/backend/portal-data.js:54) | nothing | amount | MISSING | works (by code) |
| Workshop strip "Next workshop", countdown, "Share invite" (button) | all hub roles, on every page except Home | client only, `data-copy` | portal-shell.js:55; portal.js:77 | clipboard (invite text starting `#ad`) | button flips to "Copied" | MISSING | works (by code) |
| Menu button (phone, button) and scrim | all hub roles | client only, `data-menu` | portal-shell.js:64-65; portal.js:25 | body class `menu-open` | side menu slides in or out | MISSING | works (by code) |
| Breadcrumb "Home" (link) | all hub roles | GET `/hub` | portal-shell.js:58 | nothing | Home | MISSING | works (by code) |
| "Search the kit or jump to… ⌘K" (button) and Cmd/Ctrl+K (shortcut) | all hub roles | client only, palette `#pal` | portal-shell.js:66, :72; portal.js:40-53 | nothing | dialog listing Pages (menu plus More list), Kit pieces, "Copy my link", "Share the invite" | MISSING | works (by code) |
| Palette rows (button, arrow keys, Enter) | all hub roles | GET the row's href, or copy | portal.js:47, :52 | clipboard for the two actions | page opens, or row says "Copied" | MISSING | works (by code) |
| Campaign and account search, `/hub/search.json` | creator, preview | GET `/hub/search.json` | backend/server.js:773 | nothing | JSON of campaigns and accounts | tests/engine-journey.js: "real mobile sign-in, scoped reads, idempotency, and creator-visible financial privacy" (200 only) | unwired, new: no hub page fetches it. The shell palette reads only `#px-data` (portal.js:41); the `data-search` hook that ui.js reads (shared/frontend/ui.js:250) is only emitted by `frame()`, which `page()` never reaches because `bridge` always sets `opts.px` (portal-views.js:125). Campaigns and accounts are not searchable |
| Bell (button) | all hub roles | client only, `data-pop="tnote"` | portal-shell.js:67, :69; portal.js:32-36 | localStorage `pxSeen` | panel "Updates" with up to five plain lines from `portal-data.bell` (portal-data.js:33); pink dot hides | tests/portal-redesign.test.js: "the bell lists the latest five updates in plain words with no one else's names" | works |
| Bell rows (text) | all hub roles | none | portal-shell.js:31-45 | nothing | text only, rows do not link anywhere | MISSING | works (by code) |
| Photo menu (button) | all hub roles | client only, `data-pop="tmenu"` | portal-shell.js:68, :70 | nothing | name, link path, More list | MISSING | works (by code) |
| Photo menu "Setup", "Workshops", "Campaigns", "Tracking links", "Rules check", "Weekly drop", "Hooks", "Know the offer", "Settings" (links) | creator, preview | GET `/hub/start`, `/hub/workshops`, `/hub/campaigns`, `/hub/links`, `/hub/rules`, `/hub/drop`, `/hub/hooks`, `/hub/offer`, `/hub/settings` | portal-shell.js:26, :70 | nothing | that page | tests/journeys-portal.test.js: "journey portal: every page sits on the one portal shell, the older ones included" | works |
| Photo menu "Setup" in the owner read-only view | owner, staff with creators view | GET `/admin/creators/<id>/view/hub/start` | backend/server.js:696 | nothing | 404 "Link not found" because the view regex lists no `start` or `agreement` | MISSING | broken, creator-lifecycle#17 (still open) |
| "Sign out" (form button in photo menu) | creator | POST `/me/signout` | backend/server.js:514 | clears `ca_creator` cookie on this device only | landing page `/` | tests/journeys-portal.test.js: "journey sign-in: signed out visitors go to sign in, and sign out is a POST that ends the session"; tests/portal.test.js: "settings encrypt a trimmed display name and sign out clears only the device cookie" | works |
| "Sign out" while previewing | preview | POST `/me/signout` | backend/server.js:244-245 | nothing | plain text 403 "Preview only. Nothing was changed." The preview cannot be left from the hub; the cookie lasts 30 minutes | tests/preview.test.js: "preview GETs and every creator write leave creator data and mobile last-seen unchanged" | misleading, new: the button is rendered because preview passes a csrf token and no `readonly` (backend/server.js:799) |
| Setup strip "Setup: n of 8", "Next: ...", "Continue" or "Add details" (link) | creator, preview, on Home and Earnings | GET `/hub/start?step=<key>` | backend/server.js:157-160; apps/creator-portal/backend/start-views.js:97; backend/lib/onboarding.js:72 | nothing | Setup page on that step | tests/onboarding-b.test.js: "journey: the setup page opens on the portal shell, and says the agreement is not available until the owner publishes it" | works. Wording: "Add your payout and tax details" when only one part is open, creator-lifecycle#24 (still open) |
| Preview link `/hub/_preview?t=` | owner (link minted in console) | GET `/hub/_preview` | backend/server.js:765 | sets `ca_preview` cookie (30 minutes) | redirect to `/hub` with banner "Preview of <name>. Read only." | tests/preview.test.js: "separate cookie renders the selected creator, ignores real session and never grants owner access" | works |
| Any POST while previewing | preview | POST `/hub/*`, `/me/*`, `/start`, `/login` | backend/server.js:244-245 | nothing | plain text 403 | tests/preview.test.js: "preview GETs and every creator write leave creator data and mobile last-seen unchanged" | works |
| Read-only banner "You are viewing <name>'s hub. Read only." | owner, staff | GET `/admin/creators/<id>/view/hub/...` | backend/server.js:696-699 | nothing | page wrapped in `.readonly`; redesigned pages disable their own buttons | tests/p0.test.js: "creator seat sales show amounts and states but never the buyer" | works |
| Forms on the older pages inside the read-only view | owner, staff | whatever the form posts (not base prefixed) | apps/creator-portal/frontend/portal-legacy.css:585; portal-shell.js:71 | nothing (no creator session, so 404 or 403) | an error page | MISSING | misleading, new: the dimming rule `.px .lg .readonly form` never matches because the shell puts `.lg` inside `.readonly`, so Settings, Links, Rules, Campaigns forms look and click as live |
| Error page "Go back" and "Open the hub" | creator | client `data-back`; GET `/hub` | backend/lib/portal-views.js:224; backend/server.js:831 | nothing | previous page or Home | MISSING | works (by code) |

## Jobs
### Find a page or a kit piece
1. Press Cmd/Ctrl+K or click "Search the kit or jump to…" (palette) . proof: MISSING
2. Type, then Enter on a row (palette row) . proof: MISSING
Job proof: MISSING. Status: works (by code) for pages and kit; campaigns and accounts are not searchable (search.json unwired).

### Leave the hub on this device
1. Photo menu, "Sign out" . proof: tests/journeys-portal.test.js: "journey sign-in: signed out visitors go to sign in, and sign out is a POST that ends the session"
Job proof: same test. Status: works.

### Owner previews a creator's hub
1. Console mints `/hub/_preview?t=` . proof: tests/preview.test.js: "owner-only console preview mints one audited 30-minute link and uses console components"
2. Browse pages; any write is refused . proof: tests/preview.test.js: "preview GETs and every creator write leave creator data and mobile last-seen unchanged"
Job proof: tests/preview.test.js: "separate cookie renders the selected creator, ignores real session and never grants owner access". Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Rank "#n of m" | `hub.leaderboard(store, id, '30')` with read flag `portal_leaderboard` (portal-data.js:49, backend/lib/hub.js:172) | App Home `rank` uses the same function with flag `mobile` (backend/lib/mobile-data.js:114, :124). Same when both read flags match; can differ while one flag is on and the other off |
| "$x on hold" badge | `payouts.earnings().totals.pending` (portal-data.js:54) | Same as app `pending` (mobile-data.js:66) and console profile "Commission on hold" (apps/admin-portal/backend/console-views.js:147). Agrees |
| Training "n of m" | `hub.lessons` (portal-data.js:49) | Same as Training page header. Agrees |
| Bell lines | `portal-data.bell` (portal-data.js:33) | `renderHub` also loads `hub.notifications` and level and setup flags (backend/server.js:155-158) that no shell reads; wasted queries, no wrong figure |
| Next workshop date and countdown | `console-data.nextWorkshop` (portal-data.js:49) | App Home uses `workshops.open()` or `NEXT_WORKSHOP` env (mobile-data.js:126). Different sources; can name different sessions |
