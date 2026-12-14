# Creator hub: Setup (/start, /hub/start)

Purpose: the eight setup steps in one guided page; each step ticks itself from real records (backend/lib/onboarding.js:9-18, `evaluate` :43).
Who can see it: creator session; the onboarding link `/start/<token>` signs the creator in and opens it (backend/server.js:808-815); preview cookie (GET only). Owner read-only view cannot open it (no `start` in backend/server.js:696, creator-lifecycle#17).
URL(s): `/hub/start`, `/hub/start?step=<agreement|rules|links|payout|password|profile|social|app>`, `/start`, `/start/<onboarding token>`.

Render: `portalRender.render('start')` (apps/creator-portal/backend/portal-render.js:15-20), `startPage` (apps/creator-portal/backend/start-views.js:68), step panels `panel` (:15), tax and payout `payoutPanel` (:51). Writes go through `affB.creatorPost` (backend/lib/affiliate-b-routes.js:19), called from backend/server.js:540 after the session and CSRF check at :534-535.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Onboarding link from the welcome email | approved creator (public with token) | GET `/start/<token>` | backend/server.js:808-815; backend/lib/store.js:21 | sets `ca_creator` session cookie (12 hours) | Setup page | tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page"; tests/onboarding-b.test.js: "journey: the setup page opens on the portal shell, and says the agreement is not available until the owner publishes it" | works |
| Bad or paused onboarding token | public | GET `/start/<bad>` | backend/server.js:813 | nothing | 404 "Link not found." | tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page" | works |
| Step list rows 1 to 8 (links) | creator | GET `/hub/start?step=<key>` | start-views.js:72 | nothing | that step's panel | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works |
| Step "Accept the creator agreement": "Read and accept" or "Read the agreement" (link) | creator | GET `/hub/agreement` | start-views.js:23-28 | nothing | Agreement page (see hub-agreement.md). With nothing published: "The creator agreement is not available yet." | tests/onboarding-b.test.js: "journey: the setup page opens on the portal shell, and says the agreement is not available until the owner publishes it" | works |
| Step "Pass the rules check": "Take the rules check" / "Take it again" (link) | creator | GET `/hub/rules` | start-views.js:30 | nothing | Rules check | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works |
| Step "Copy your link": "Copy" (button, `data-copied-post`) | creator | client copy plus POST `/hub/start/copied` (JSON body with csrf) | start-views.js:31; apps/creator-portal/frontend/start.js:5; backend/lib/affiliate-b-routes.js:45 | `creators.checklist.link_copied` via `onboarding.copiedLink` | "Copied"; step ticks on next load | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works. The Copy itself: `data-copy="st-link"` names the `<code id="st-link">` element; portal.js reads its text (apps/creator-portal/frontend/portal.js:21) |
| Step "Copy your link": "Make links for each platform" (link) | creator | GET `/hub/links` | start-views.js:32 | nothing | Tracking links | MISSING | works (by code) |
| Step "Copy your link" locked note "Finish steps 1 and 2 to switch on your links." | creator, only when owner set `links_require_onboarding=on` | none | backend/lib/onboarding.js:52 | nothing | text | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works on this page. With that setting on, link-click checks a different agreement version and credits nobody, creator-lifecycle#3 (still open, backend/lib/link-click.js:29) |
| Step "Payout and tax details", part 1: "Where are you a tax resident?" (select), "ABN" (input), "Registered for GST?" (select), "I do not have an ABN" (checkbox), "Save tax details" (submit) | creator | POST `/hub/tax` | backend/lib/affiliate-b-routes.js:39; `onboarding.saveTax` | `creators.tax_residency`, `abn_enc` (encrypted), `abn_last3`, `gst_registered`, `tax_details_at` | back to `/hub/start`, or `?step=payout&err=<message>` | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works |
| Step "Payout and tax details", part 2: "Your password" (only if a password is set), "Account name", "BSB", "Account number", "Save payout details" (submit) | creator | POST `/hub/start/payout` | backend/lib/affiliate-b-routes.js:41-44; `payouts.saveDetails` | `creators.payout_details_enc` (encrypted), method, last 3, changed time; `onboarding.refresh` (may fire `creator.onboarded` and the "You're all set" email once) | `/hub/start` or `?step=payout&err=` ; rate limit message "Too many tries. Wait a few minutes." | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works |
| Step "Set a password": "Current password" (if set), "New password", "Repeat the password", "Set password" / "Change password" (submit) | creator | POST `/hub/start/password` | backend/lib/affiliate-b-routes.js:40; backend/lib/hub.js:26 | `creators.password_hash` (scrypt) | `/hub/start` or `?step=password&err=` | tests/onboarding-b.test.js: "profile, password and tenancy: forms save only for the signed in creator" | works |
| Step "Your profile": "Photo" (file), "Display name", "What you post about", "Short bio", "Save profile" (multipart submit) | creator | POST `/hub/profile` | backend/lib/affiliate-b-routes.js:29-38; `onboarding.saveProfile`; upload limit backend/server.js:260-261 | `creators.photo_url` (`/media/<sha>.png|jpg|webp`), `display_name` (encrypted), `niche`, `bio` | `/hub/start` or `?step=profile&err=Use a PNG, JPEG or WebP photo.` | tests/onboarding-b.test.js: "profile, password and tenancy: forms save only for the signed in creator" (text fields only; no test uploads a photo) | works (photo by code) |
| Step "Connect a social account": "Connect an account" (link) | creator | GET `/hub/settings#accounts` | start-views.js:35 | nothing | Settings, Connected accounts | MISSING | works (by code) |
| Step "Get the app": "Open the app" (link) | creator | GET `/app/` | start-views.js:36; backend/server.js:248-255 | nothing | the web app shell | MISSING | works (by code) |
| Error line (`?err=`) | creator | none | start-views.js:71, :76 | nothing | red line with the message | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works |

Routes with no control on this page: `POST /start` (backend/server.js:505-509) saves the old checklist ticks (`store.onboarding`). The current Setup page renders no form that posts to it; only tests do (tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page"). Status: works, unused by the UI.

## Jobs
### Finish the four required steps
1. Accept the agreement (see hub-agreement.md) . proof: tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept"
2. Pass the rules check (see hub-rules.md) . proof: tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once"
3. "Copy" the link . proof: same test
4. "Save tax details", then "Save payout details" . proof: same test
Job proof: tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" (asserts `onboarding_completed_at`, one "You're all set" email, one `creator.onboarded` event). Status: works on web. App-only creators cannot finish (no tax screen in the app), creator-lifecycle#8.

### Finish the optional steps
1. Set a password . proof: tests/onboarding-b.test.js: "profile, password and tenancy: forms save only for the signed in creator"
2. Save profile with photo . proof: MISSING (photo upload)
3. Connect an account (Settings) . proof: tests/social.test.js: "social 1: Instagram login links the account, activates it, keeps the token sealed and refuses reuse and other creators"
4. Open the app and allow notifications . proof: MISSING
Job proof: MISSING. Status: works (by code). "Your profile" needs `niche`, while the Settings niche picker writes `audience`, so a creator who picks a niche in Settings still sees the step open, creator-lifecycle#15 (still open).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "Setup: n of 8" and progress bar | `onboarding.refresh` / `evaluate` (backend/lib/onboarding.js:43) | Home strip and console Setup panel use the same function (apps/admin-portal/backend/console-views.js:141). The app's `/me` path shows "n of 4" from `path-views.steps` (backend/lib/mobile-data.js:62, apps/creator-portal/backend/path-views.js:10), creator-lifecycle#7 (still open) |
| Step badges "Done", "Required", "Locked", "Not available yet" | `evaluate` BADGE (onboarding.js:42) | Same on console |
| Payout part "Done" / "Bank ending 123" | `payouts.detailsLabel` (start-views.js:61) | Settings shows "Bank ending 123" from the same columns (apps/creator-portal/backend/hub-views.js:35). Agrees |
