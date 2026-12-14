# App: Me (tab, payout details, notifications, delete account, social accounts, settings)

Purpose: the creator's profile and account controls: name, leaderboard visibility, payout details, social accounts, links, learning, notification settings, support, sign out and delete.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`, :67 to :70); server `backend/lib/mobile-auth.js:75`. Sensitive writes need an emailed step-up code (`backend/lib/mobile-api.js:198`, `backend/lib/mobile-auth.js:90`).
URL(s): app `/me`, `/me/payout`, `/me/notifications`, `/me/delete`, `/me/accounts`, `/settings` (redirects to `/me`, `apps/mobile/src/app/settings.tsx:4`). API: GET `/me`, `/results?range=all`, `/notification-preferences`, `/account/delete`, `/accounts`; PATCH `/me`; PUT `/payout-details`, `/notification-preferences`; POST `/auth/step-up`, `/auth/sign-out`, `/auth/sign-out-everywhere`, `/account/delete`, `/accounts`; DELETE `/accounts/{id}`.

Proof keys: see `app-shell.md`. HL: `tests/hub.test.js`: "lessons and settings stay with the session creator; leaderboard hides opted-out names" (web route, same `hub.settings`). AC: `tests/accounts.test.js`: "accounts 10: an account removed and added again keeps its posts" (functions `content.declareAccount` and `content.removeAccount`, not the app route).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Me load and pull to refresh | creator | GET `/me`, `/results?range=all` | app `apps/mobile/src/app/(tabs)/me/index.tsx:32`, :33, :53; server `mobile-api.js:16`, :42 | nothing | name, level, all-time clicks, sign-ups, partners | EJ | works |
| Avatar / level ring / "Leaderboard" pill | creator | app `/leaderboard` | `me/index.tsx:60`, :74, :88 | nothing | Leaderboard. No photo ever shows (`/me` has no `photo_url`) | MISSING | misleading (creator-lifecycle#23) |
| "Edit profile", name sheet, "Save" | creator | PATCH `/me` `{display_name}` | app `me/index.tsx:44`, :87, :148; server `mobile-api.js:86`, `hub.settings` | `creators.display_name` | toast "Name saved" | HL (web route); app route MISSING (PV only checks the preview 403) | works (by code) |
| "Show on leaderboard" switch | creator | PATCH `/me` `{leaderboard_visible}` | app `me/index.tsx:95` to :97; server `mobile-api.js:87`, :88 | `creators.leaderboard_visible` | toast "Visibility saved" | HL ("leaderboard hides opted-out names", web route) | works (by code) |
| Row "Payout details" | creator | app `/me/payout` | `me/index.tsx:91` | nothing | payout details screen | MISSING | works (by code) |
| Row "Social accounts" | creator | app `/me/accounts` | `me/index.tsx:92` | nothing | accounts screen | MISSING | works (by code) |
| Row "Your links" | creator | app `/links` | `me/index.tsx:93` | nothing | Links | MISSING | works (by code) |
| Rows "Training", "Rules", "Disclosure", "Know the offer" | creator | app `/training`, `/onboarding/rules`, `/disclosure`, `/offer` | `me/index.tsx:101` to :104 | nothing | those screens | MISSING | works (by code) |
| Row "Notifications" | creator | app `/me/notifications` | `me/index.tsx:107` | nothing | notification settings | MISSING | works (by code) |
| "Contact the team" | creator | `mailto:` | `me/index.tsx:111` | nothing | hidden: `supportEmail` is empty in `apps/mobile/app.json` | MISSING | unwired (config) |
| "Creator agreement" | creator | app `/onboarding/agreement` | `me/index.tsx:113` | nothing | agreement screen, whose accept button fails (see `app-onboarding.md`) | MISSING | broken (creator-lifecycle#1) |
| "Privacy policy", "Terms" | creator | in-app browser on `privacyUrl`, `termsUrl` | `me/index.tsx:115`, :118 | nothing | the app config points at `/privacy` and `/terms` on the server; no route for either was found in `backend/` | MISSING | broken (new, by code; `app.json` todo says they 302) |
| "Sign out" | creator | POST `/auth/sign-out` | see `app-shell.md` | session row deleted | sign-in screen | EJ | works |
| "Sign out everywhere" | creator | POST `/auth/step-up`, POST `/auth/sign-out-everywhere` | `me/index.tsx:124`, :154, :159; see `app-shell.md` | all sessions deleted | sign-in screen | MISSING | works (by code) |
| "Delete account" row | creator | app `/me/delete` | `me/index.tsx:129` | nothing | delete screen | MISSING | works (by code) |
| Payout details: "Add" / "Replace", "Email me a code" | creator | POST `/auth/step-up {purpose:'payout_details'}` | app `apps/mobile/src/app/me/payout.tsx:39`, :44, `apps/mobile/src/components/stepup.tsx:42`; server `mobile-api.js:60`, `mobile-auth.js:83` | `mobile_step_up` row, email with code | code field | EJ (step-up then PUT) | works |
| Payout details: Bank / Other fields, code, save | creator | PUT `/payout-details` `{step_up_code, account_name, bsb, account_number}` or `{other}` | app `payout.tsx:52` to :57, :66 to :71; server `mobile-api.js:125`, `backend/lib/payouts.js:230` | `creators.payout_details_enc`, audit | masked label on Me and Earnings | EJ ("change payout details" 200) | works. The app accepts a 5-digit account number (`payout.tsx:26`); the server refuses under 6 (`payouts.js:240`), shown as an error after the code is used |
| Notifications: screen load (re-registers the device when permission is on) | creator | GET `/notification-preferences`, POST `/devices` | app `apps/mobile/src/app/me/notifications.tsx:12`, :16 to :24; server `mobile-api.js:19`, :63, `backend/lib/mobile-data.js:18` | `mobile_devices` row | topic switches; toast when the token cannot be registered | EJ (GET) | works |
| Notifications: "Open Settings" (denied) | creator | OS settings | `notifications.tsx:46` | nothing | iOS Settings | MISSING | works (by code) |
| Notifications: "Turn on notifications" (not asked yet) | creator | POST `/devices` | `notifications.tsx:49` | `mobile_devices` row | switches enabled | MN (client) | works (by code) |
| Notifications: topic switches (Sign-ups, Workshop attendance, Sales and commission, Payouts, Workshop reminders, Weekly drop, New creatives, From the team; Security alerts locked) | creator | PUT `/notification-preferences` `{topics}` | app `notifications.tsx:28`, :58; server `mobile-api.js:80`, `mobile-data.js:20` to :27 | `mobile_preferences.topics` | switch stays | MISSING | misleading (new): only `registration`, `sale`, `setup` and `creative` pushes exist (`backend/lib/push.js:19`, :57, :58, :63). The other switches have no push to turn off |
| Notifications: "Show amounts in notifications" | creator | PUT `/notification-preferences` `{show_amounts}` | `notifications.tsx:68`; server `mobile-data.js:21` | `mobile_preferences.show_amounts` | switch stays | MISSING | unwired (new): nothing reads `show_amounts`; pushes never carry amounts (`push.js:55`) |
| Delete: screen load | creator | GET `/account/delete` | app `apps/mobile/src/app/me/delete.tsx:14`; server `mobile-api.js:46` | nothing | what is kept and what is removed, open balance note | EJ (GET 200) | works |
| Delete: "Request payout first" | creator | app `/earnings` | `delete.tsx:36` | nothing | Earnings | MISSING | works (by code) |
| Delete: "Type DELETE to confirm", "Delete my account", code | creator | POST `/auth/step-up {purpose:'delete_account'}`, POST `/account/delete {confirm, step_up_code}` with `Idempotency-Key` | app `delete.tsx:45`, :46, :51, :55 to :61; server `mobile-api.js:129` to :137 | `deletion_requests` row, creator set `inactive`, links archived, audit | signed out with "Your account deletion request has been sent to the team." | EJ ("open payout protects deletion" 409, "queue account deletion" 202) | misleading (creator-lifecycle#5): the request is queued; no code completes the deletion |
| Social accounts: load | creator | GET `/accounts` | app `apps/mobile/src/app/me/accounts.tsx:11`; server `mobile-api.js:41` | nothing | handles with Verified / Not verified | EJ (GET 200) | works |
| Social accounts: "Remove" (only unused accounts) | creator | DELETE `/accounts/{id}` | app `accounts.tsx:28`, :45; server `mobile-api.js:140`, :141 | account removed | row gone | AC (function) | works (by code) |
| Social accounts: "Add an account", platform chips, handle, "Add account" | creator | POST `/accounts {platform, handle}` | app `accounts.tsx:19`, :49 to :54; server `mobile-api.js:118` to :122 | `creator_accounts` row, pending | row "Not verified" | AC (function) | works (by code) |

## Jobs
### Add bank details
1. Me, Payout details, Add . proof: MISSING
2. Email me a code (POST `/auth/step-up`) . proof: EJ
3. Fill fields, enter code, save (PUT `/payout-details`) . proof: EJ
Job proof: EJ. Status: works.

### Hide from the leaderboard
1. Me, Show on leaderboard off (PATCH `/me`) . proof: HL (web route only)
Job proof: MISSING over the app route. Status: works (by code).

### Delete the account
1. Me, Delete account, type DELETE . proof: MISSING
2. Email code, Delete my account (POST `/account/delete`) . proof: EJ
Job proof: EJ. Status: misleading (creator-lifecycle#5).

### Choose which pushes arrive
1. Me, Notifications, flip a topic (PUT `/notification-preferences`) . proof: MISSING
2. The push sender checks the topic (`push.js:19`, :70) . proof: `tests/push.test.js`: "new creative pushes" (creative topic only)
Job proof: MISSING. Status: misleading for topics with no push.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| All-time clicks, sign-ups, partners | `/results?range=all` (`mobile-data.js:134`, `portal.report` key `mobile`) | Hub Results "All time" uses the same `portal.report`. TA covers the 7 and 30 day windows only. |
| Level and next goal | `/results?range=all` milestones (`mobile-data.js:136`, `hub.milestones`) | Hub uses `hub.milestones` on all-time grouped metrics too (`backend/server.js:158`). |
| Payout details label | `/me` `payout_details` | Same `payouts.detailsLabel` the hub settings page shows. |
