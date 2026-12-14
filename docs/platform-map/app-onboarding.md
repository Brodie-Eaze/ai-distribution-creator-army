# App: Onboarding (agreement, rules, notifications)

Purpose: the three setup screens a new creator sees after sign-in: accept the creator agreement, pass the rules check, turn on notifications.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:72` to :74). Sign-in lands here when the agreement or rules step on `/me` is open (`apps/mobile/src/lib/land.ts:21`). Also reachable from Home "Next step" (`apps/mobile/src/components/path.tsx:1`) and Me rows "Rules" and "Creator agreement".
URL(s): app `/onboarding/agreement`, `/onboarding/rules`, `/onboarding/notifications`. API: GET/POST `/api/m/v1/onboarding/agreement`, GET/POST `/onboarding/rules`, POST `/devices`, GET `/me`.

Proof keys: see `app-shell.md`. OB: `tests/onboarding-b.test.js`: "mobile: GET /onboarding matches the portal, accept and profile and tax work, an old creator needs the new version". MAG: `apps/mobile/__tests__/agreement-consent.test.ts` and `agreement.test.ts` (client helpers only).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Agreement: screen load | creator | GET `/onboarding/agreement`, GET `/me` | app `apps/mobile/src/app/onboarding/agreement.tsx:19`, :20; server `backend/lib/mobile-api.js:21`, `backend/lib/mobile-data.js:185` | nothing | numbered summary, posting rules, consent rows | EJ (GET 200); OB (shape: `consents` length 4, `summary_markdown`) | works |
| "Read the full agreement" | creator | none | `agreement.tsx:78`, sheet :110 | nothing | sheet with `text_markdown` | MISSING | works (by code) |
| Posting rules cards (swipe) and dots | creator | none | `apps/mobile/src/components/onboarding.tsx:123`, dots :110 | nothing | card scrolls | MAG "rule cards lead with the intro line" | works |
| "I agree to the creator agreement" tick | creator | none | `agreement.tsx:90` | local state | ticked | MAG "each tick only covers its own keys" | works (client only) |
| "I will show #ad on every paid post" tick | creator | none | `agreement.tsx:91` | local state | ticked | MAG | works (client only) |
| "Test my link" | creator | opens `main_link` | `agreement.tsx:39`, :93 | local state `link` true | in-app browser on `/c/<slug>`, then "Checked. It opens." | MAG "link_copied stays false until the link was tested" | works |
| "Agree and continue" | creator | POST `/onboarding/agreement` | app `agreement.tsx:49` to :57; server `mobile-api.js:90`, `backend/lib/agreement.js:63` | intended: `agreement_acceptances` row, creator agreement columns, `admin_audit` | "Something went wrong. Try again." `agreement.tsx:50` calls `Object.keys(d.checklist)` but the server returns `consents`, so it throws before any request. Even fixed, the body has no `typed_name` and no `consents`, so `agreement.js:66` and :68 refuse with 400 | OB proves the server refuses missing ticks over `/agreement/accept`; the app path MISSING | broken (creator-lifecycle#1) |
| "Continue" (shown when `accepted_at` is set) | creator | none | `agreement.tsx:63`, :64 | nothing | Rules screen. `accepted_at` is the latest acceptance of any version (`mobile-data.js:190`), so a creator who must re-accept a new material version is shown "Accepted <date>" and Continue | MISSING | misleading (creator-lifecycle#1) |
| Rules: screen load | creator | GET `/onboarding/rules` | app `apps/mobile/src/app/onboarding/rules.tsx:16`; server `mobile-api.js:22` | nothing | rule cards, "<total> quick scenarios. <pass_mark> right to pass." | EJ (GET 200) | works |
| "Start the check" | creator | none | `rules.tsx:54` | local stage | scenario 1 | MISSING | works (by code) |
| "Allowed" / "Not allowed" (one per scenario; the last one submits) | creator | POST `/onboarding/rules` `{answers}` | app `rules.tsx:32` to :43, :47, :48; server `mobile-api.js:100`, `hub.gradeQuiz` | `creators.quiz_passed_at` on a pass (onboarding refresh waits for the next page view, creator-lifecycle#27) | "You passed. N of M right." or "Not this time." with each answer, Right or Wrong, and why | EJ ("rules" 200 with all right answers) | works |
| "Continue" after a pass, or on the already-passed screen | creator | none | `rules.tsx:27`, :74 | nothing | Notifications step | MISSING | works (by code) |
| "Try again" after a fail | creator | GET `/onboarding/rules` | `rules.tsx:75` to :78 | nothing | rules again with a reshuffled quiz (`mobile-api.js:22`) | MISSING | works (by code) |
| Progress bar "Step N of 5" | creator | none | `onboarding.tsx:11`, :14 | nothing | 5 segments for 3 screens; step 3 is the last | MISSING | misleading (creator-lifecycle#16) |
| "Your links are unlocked." line | creator | none | `rules.tsx:27`, :71 | nothing | says links were locked; links credit from day one unless the owner turns gating on | MISSING | misleading (creator-lifecycle#16) |
| "Turn on notifications" | creator | iOS prompt, then POST `/devices` | app `apps/mobile/src/app/onboarding/notifications.tsx:23`, `apps/mobile/src/lib/notifications.ts:32`; server `mobile-api.js:63` | `mobile_devices` row | toast "Notifications are on" (or off/unavailable text), then Home with Links on top (:21) | MN "asks, then registers the Expo token with the server"; server MISSING | works (by code). Without `eas.projectId` it always toasts "could not be set up" (`notifications.ts:44`) |
| "Not now" | creator | none | `notifications.tsx:34`, :21 | nothing | Home with Links on top | MISSING | works (by code) |

## Jobs
### Accept the creator agreement in the app
1. Open the agreement (GET) . proof: EJ, OB
2. Tick both boxes, Test my link . proof: MAG
3. Agree and continue (POST `/onboarding/agreement`) . proof: MISSING
Job proof: MISSING. Status: broken (creator-lifecycle#1). An app-only creator cannot accept; the web `/start` flow is the only path.

### Pass the rules check
1. Start the check, answer each scenario . proof: MISSING (client)
2. Last answer grades (POST `/onboarding/rules`) . proof: EJ
Job proof: EJ (server). Status: works.

### Turn on notifications
1. Turn on notifications (POST `/devices`) . proof: MN client, server MISSING
Job proof: MISSING. Status: works (by code), blocked until EAS project id is set.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Agreement summary bullets and full text | `mobile-data.js:188` (`agreement.parts`), app `apps/mobile/src/lib/agreement.ts:5` | Same published version as the hub `/start/` agreement step (both read `agreement.standing`). |
| "Accepted <date>" | `mobile-data.js:190` `accepted_at` | Disagrees after a material re-version: the hub reads `std.onCurrent` and asks again, the app reads any past acceptance (creator-lifecycle#1). |
| Pass mark and total ("N quick scenarios. M right to pass.") | `mobile-api.js:22` (`hub.QUIZ.length-1`, `hub.QUIZ.length`) | Same quiz as `/hub/rules`. |
| Step bar "Step N of 5" | `onboarding.tsx:11` | Disagrees with the hub "Setup: N of 8" (`apps/creator-portal/backend/start-views.js:62`, `backend/lib/onboarding.js:59`) and with the app's own 4-step path on `/me`. creator-lifecycle#7, #16. |
