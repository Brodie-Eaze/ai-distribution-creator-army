# Creator hub: Home

Purpose: today's kit pick with the creator's link on it, a one-line week summary, the next workshop and team notes.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696).
URL(s): `/hub`, `/hub/` ; owner view `/admin/creators/<id>/view/hub`.

Render: `portalRender.render('home')` (apps/creator-portal/backend/portal-render.js:23), `pages.home` (apps/creator-portal/backend/portal-pages.js:50), data from `portal-data.today` (apps/creator-portal/backend/portal-data.js:59) and `celebration` (:72). Setup strip above it: see hub-shell.md.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Today's pick picture (link) | all hub roles | GET `/hub/content/<id>` | portal-pages.js:54 | nothing | kit item page | tests/portal-redesign.test.js: "today's pick is never a banner" | works |
| Gate line "Read and sign the creator agreement before you post." with "Open the agreement" (link) | creator without `agreement_accepted_at` | GET `/start/` | portal-pages.js:52, :55; backend/server.js:808-815 | nothing | Setup page | MISSING | works (by code). Reads the legacy `agreement_accepted_at` column, creator-lifecycle#10 |
| Gate line "Pass the rules check to unlock your links." with "Take the rules check" (link) | creator without `quiz_passed_at` | GET `/hub/rules` | portal-pages.js:52 | nothing | Rules check | MISSING | misleading, creator-lifecycle#16: links credit from day one unless the owner turns gating on (backend/lib/links.js settings) |
| "Copy caption" (button) | all hub roles | client only, `data-copy` | portal-pages.js:56; portal.js:18 | clipboard: `#ad` caption plus tracked link | "Copied" | tests/portal-redesign.test.js: "the Home pick shows the short link path; the copy buttons keep the full URLs" | works |
| "Copy my link" (button) | all hub roles | client only | portal-pages.js:56 | clipboard: main link | "Copied" | tests/portal-redesign.test.js: "the Home pick shows the short link path; the copy buttons keep the full URLs" | works |
| "Mark as posted" (form button) | creator | POST `/hub/posts` with `item`, `back=home`, `platform` select when the piece is for any platform | backend/server.js:587; backend/lib/hub.js:268 | `creator_posts` row (50 per day cap) | back on Home, button reads "Posted today" (disabled) | tests/portal-redesign.test.js: "Mark as posted logs once for the creator and flips to Posted today"; tests/hub.test.js: "post log counts only the session creator, checks platform, and drives streak and admin usage" | works |
| "Where you posted it" (select, only for "any" pieces) | creator | field of the form above | portal-pages.js:32 | sets `creator_posts.platform` | as above | tests/hub.test.js: "post log counts only the session creator, checks platform, and drives streak and admin usage" | works |
| "Mark as posted" in owner view | owner | none | portal-pages.js:33 (`disabled` when readonly) | nothing | disabled | MISSING | works (by code) |
| "See results" (link in the week line) | all hub roles | GET `/hub/results` | portal-pages.js:61 | nothing | Results | MISSING | works (by code) |
| Workshop strip countdown and "Share the invite" (button) | all hub roles | client only | portal-pages.js:58; portal.js:76 | clipboard | "Copied" | MISSING | works (by code) |
| "More from the kit" tiles (links) and "See all" (link) | all hub roles | GET `/hub/content/<id>`, `/hub/content` | portal-pages.js:59 | nothing | item page or kit | MISSING | works (by code) |
| "From the team" notes (text, markdown links open in a new tab) | all hub roles | external https links only | portal-pages.js:60; apps/creator-portal/backend/hub-views.js:4 | nothing | linked page | tests/hub.test.js: "markdown escapes HTML and only links https; video links are allow-listed" | works |
| Celebrate dialog: "View earnings" (link), "Share the news" (button), "Done" (button), backdrop click | creator, once per browser per commission (not in owner view) | GET `/hub/payouts`; client copy; client close | portal-pages.js:37-47; portal.js:81 | localStorage `pxCele` | Earnings, clipboard, or dialog closes | MISSING | works (by code). Not shown at all when read flag `portal_home` is on (portal-data.js:73) |

## Jobs
### Post today's pick
1. Read the pick (picture link) . proof: tests/portal-redesign.test.js: "today's pick is never a banner"
2. "Copy caption" . proof: tests/portal-redesign.test.js: "the Home pick shows the short link path; the copy buttons keep the full URLs"
3. Post it on the platform (outside the app).
4. "Mark as posted" . proof: tests/portal-redesign.test.js: "Mark as posted logs once for the creator and flips to Posted today"
Job proof: tests/portal-redesign.test.js: "Mark as posted logs once for the creator and flips to Posted today". Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "This week your link got n clicks, n workshop sign-ups and n new partners" | `screens.grouped(pool, 'portal_home', id, window(7))` (portal-data.js:63) | App Home shows a 30 day `month` sentence from `screens.grouped(..., 'mobile', window(30))` (backend/lib/mobile-data.js:124-125): different window and read flag, so the numbers differ by design. Console creator profile shows 30 day clicks and sign-ups from flag `creators` (backend/lib/console-pages.js:46-56). Web Results "7 days" uses `portal.report` flag `portal_results`. On the demo `portal_results` is off while the others are on (money.md "Demo state"), so Home "this week" and Results "7 days" can disagree. Proof of Home numbers: tests/portal-redesign.test.js: "Home says this week in real numbers and nobody else's" |
| "You last posted <day>" / "Posted today" | `creator_posts` max Brisbane day (portal-data.js:64) | App `posting.last_posted_on` same query shape (mobile-data.js:119). Agrees |
| Today's pick | `hub.postOfDay` over kit with art, non-banner (portal-data.js:61-62) | App `post_of_day` uses `hub.postOfDay(k.items)` over the app kit list and only after the rules check (mobile-data.js:128-129). Lists differ (web skips banners and prefers pieces with art), so web and app can show different picks on the same day |
| Celebrate amount and dates | `commissions` newest in 3 days (portal-data.js:72-80) | Off when `portal_home` read flag is on (R-92, R-95). No app equivalent on this screen |
