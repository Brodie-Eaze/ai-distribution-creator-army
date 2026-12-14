# Creator hub: Settings (profile, niche, connected accounts, payout details, password)

Purpose: display name, leaderboard visibility, niche, connected social accounts, payout details and password.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696). `/hub/accounts` renders the same page.
URL(s): `/hub/settings`, `/hub/settings#payout`, `/hub/settings#accounts`, `/hub/settings?connect=<p>&result=<r>#accounts`, `/hub/accounts`, `/hub/connect/instagram|tiktok` (and `/callback`).

Render: `hubViews.settings` (apps/creator-portal/backend/hub-views.js:28) with `accountsViews.creatorSection` (apps/admin-portal/backend/accounts-views.js:71). Profile photo is not on this page; it is only on Setup step "Your profile" (see hub-start.md). Content terms are accepted on each campaign page (see hub-campaigns.md).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Display name "Edit" (dialog), "Display name" (input), "Save" | creator | POST `/hub/settings` (keeps the leaderboard flag) | backend/server.js:544; backend/lib/hub.js `settings` | `creators.display_name` (encrypted) | Settings with the new name | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |
| "Show my name on the leaderboard" (switch, form button) | creator | POST `/hub/settings` (flips the flag, keeps the name) | same | `creators.leaderboard_visible` | value flips "Shown" / "Hidden" | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |
| "Creator code" (text) | all hub roles | none | hub-views.js:38 | nothing | `creators.code` | MISSING | misleading, creator-lifecycle#25: the shell and Links show the slug, a different value |
| "Your niche" (select, `data-autosubmit`) and "Save" (button), shown when there is more than one niche | creator | POST `/hub/niche` | backend/server.js:543; backend/lib/hub.js:104 `setAudience` | `creators.audience` | Settings | MISSING | works with "Save". Two issues: `data-autosubmit` is only handled by shared/frontend/console.js, which the hub does not load, so changing the select alone does nothing (new); and it writes `audience`, not the `niche` that Setup "Your profile" checks, creator-lifecycle#15 (still open) |
| Connected accounts, login platforms: "Connect" / "Reconnect" (link) | creator | GET `/hub/connect/<instagram|tiktok>` then the platform's sign-in, then `/callback` | backend/server.js:780-786; `social.start`, `social.complete` | linked account and sealed token on return | Settings with a notice line from `?result=` | tests/social.test.js: "social 1: Instagram login links the account, activates it, keeps the token sealed and refuses reuse and other creators" | works |
| "Disconnect" (confirm dialog) | creator | POST `/hub/accounts/<id>/disconnect` | backend/server.js:583-584; `social.unlink` | token revoked and deleted | Settings `#accounts` | tests/social.test.js: "social 2: TikTok refreshes and rotates its tokens, builds post links from the handle, and Disconnect revokes and deletes them" | works |
| Handle platforms: "Connect" (dialog), "Handle" (input), "Connect" (submit) | creator | POST `/hub/accounts` (rate limited) | backend/server.js:579-581; `content.declareAccount` | `content_accounts` row "Waiting for review" | Settings `#accounts` | tests/content.test.js: "content 21: found posts, removal, bans, YouTube handles, start times and anonymous uploads" | works |
| "Remove" (confirm dialog, only for accounts never used in a post) | creator | POST `/hub/accounts/<id>/remove` with `confirm=on` | backend/server.js:585-586; `content.removeAccount` | `removed_at` set | Settings `#accounts` | tests/accounts.test.js: "accounts 1: a creator sees only their own accounts; other ids are 404; the console is closed to creators" | works |
| "Paused by the team" (text) | creator with a suspended account | none | accounts-views.js:80 | nothing | text, no action | MISSING | works (by code) |
| Payout details "Add" / "Replace" (dialog): "Account name", "BSB", "Account number", "Other way to pay you", "Your password" (if set), submit | creator | POST `/hub/payout-details` (rate limited) | backend/server.js:545-548; backend/lib/payouts.js:234-241 `saveDetails` | `creators.payout_details_enc` (encrypted), method, last 3 | redirect `/hub/settings?saved=payout` | tests/p0.test.js: "payout details are validated, encrypted at rest and visible in full only to the owner" | works. No line reads `?saved=`, so nothing says it saved apart from the row value (new). The Setup form allows 12 digits (apps/creator-portal/backend/start-views.js:49) while this form and the server allow 6 to 10 (new, minor) |
| Password "Set a password" / "Change" (dialog): current (if set), new, repeat, submit | creator | POST `/hub/password` | backend/server.js:542; backend/lib/hub.js:26 `setPassword` | `creators.password_hash` | Settings, row reads "Set" | tests/hub.test.js: "password set, login, wrong password and rate limit" | works |
| Legacy `/me/settings` form | creator | POST `/me/settings` | backend/server.js:515; `portal.settings` | display name | `/hub/settings` | tests/portal.test.js: "settings encrypt a trimmed display name and sign out clears only the device cookie" | works, no control on any current page (the old `settings` card in backend/lib/portal-views.js:256 is never rendered) |

## Jobs
### Connect my Instagram or TikTok
1. "Connect" in Connected accounts . proof: tests/social.test.js: "social 1: Instagram login links the account, activates it, keeps the token sealed and refuses reuse and other creators"
2. Approve on the platform, return to Settings . proof: same
Job proof: same. Status: works.

### Change where I get paid
1. "Replace" on Payout details, fill bank details and password . proof: tests/p0.test.js: "payout details are validated, encrypted at rest and visible in full only to the owner"
Job proof: same. Status: works, with no saved confirmation.

### Pick my niche
1. Choose from "Your niche" . proof: MISSING
2. "Save" . proof: MISSING
Job proof: MISSING. Status: misleading, creator-lifecycle#15 (Setup step stays open).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "Bank ending 123" / "Other method" / "Not set" | `payout_method`, `payout_last3` (hub-views.js:35) | Earnings payout row and Setup payout part use `detailsLabel` over the same columns. Agrees |
| "Shown" / "Hidden" | `leaderboard_visible` | Leaderboard hides the name the same way (backend/lib/hub.js:180). Agrees |
| "Creator code" | `creators.code` | Shell chip, Links and Results use the slug; console copies `/c/<code>`. Two identifiers, creator-lifecycle#25 |
