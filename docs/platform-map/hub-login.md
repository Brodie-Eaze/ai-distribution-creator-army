# Creator hub: Sign in, magic links, locked and paused states

Purpose: how a creator gets into the hub: email and password at `/login`, the private dashboard link `/me/<token>`, the onboarding link `/start/<token>`.
Who can see it: public (login page); token holders; paused or removed creators are refused everywhere because every lookup filters `status='active'` (backend/lib/store.js:23, :27; backend/lib/hub.js:32).
URL(s): `/login`, `/me/<dashboard token>`, `/start/<onboarding token>`, `/me`, `/start`.

Render: `hubViews.login` (apps/creator-portal/backend/hub-views.js:46). GET backend/server.js:759-764; POST backend/server.js:525-532; tokens backend/server.js:808-818.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open the sign-in page | public | GET `/login` | backend/server.js:759-764 | sets `ca_clogin` cookie (12 hours) for CSRF | form | tests/journeys-portal.test.js: "journey sign-in: signed out visitors go to sign in, and sign out is a POST that ends the session" | works |
| "Email", "Password" (inputs), "Sign in" (submit) | public | POST `/login` | backend/server.js:525-532; backend/lib/hub.js:30 | sets `ca_creator` session | `/hub`; wrong details: 401 page "That email and password do not match." | tests/hub.test.js: "password set, login, wrong password and rate limit" | works |
| Wrong password, unknown email, paused creator | public | POST `/login` | same | nothing | the same 401 message for all three | tests/journeys-portal.test.js: "journey sign-in: wrong password, unknown email and a paused creator all get the same plain answer" | works |
| Many tries | public | POST `/login` | backend/server.js:528 (per IP and per email) | nothing | 429 error page | tests/hub.test.js: "password set, login, wrong password and rate limit" | works |
| POST without the login cookie or CSRF | public | POST `/login` | backend/server.js:526 | nothing | 403 | MISSING | works (by code) |
| Hint "No password yet? ... Forgotten it? Reply to your welcome email and the team will send a new link." (text) | public | none | hub-views.js:50 | nothing | text | MISSING | works as text. There is no self-serve reset, creator-lifecycle#20 (still open) |
| Dashboard link from email | token holder | GET `/me/<token>` | backend/server.js:808-816; backend/lib/store.js:21 | sets `ca_creator` (or keeps a matching one) | redirect `/hub` | tests/attribution-read-cutover.test.js: "creator portal: Home, Results and Leaderboard show counts only (T-K5)" | works. The token has no expiry and is only replaced when the team resends it, docs/journeys/creator-portal.md gaps |
| Onboarding link from email | token holder | GET `/start/<token>` | backend/server.js:808-815 | sets session | Setup page (see hub-start.md) | tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page" | works |
| Bad token, or paused creator's token | public | GET `/me/<bad>` | backend/server.js:813 | nothing | 404 "Link not found" | tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page" | works |
| `/me` or `/start` with no token and no session | public | GET `/me`, `/start` | backend/server.js:812-813 | nothing | 404, not the sign-in page | MISSING | misleading, new: a signed-out creator who opens `/start` gets "Link not found" instead of being sent to `/login` |
| Signed-out visit to any hub page | public | GET `/hub/...` | backend/server.js:797-799 | nothing | 302 `/login` | tests/hub.test.js: "starter content seeds once and every hub page renders for a session" | works |
| Session after the creator is paused | creator | any `/hub` | backend/lib/store.js:27 (`status='active'`) | nothing | next request goes to `/login`; posts return 404 | tests/journeys-portal.test.js: "journey sign-in: wrong password, unknown email and a paused creator all get the same plain answer" | works. No page tells a paused creator why, new |
| Session after the team resends the dashboard link | creator | any `/hub` | backend/lib/store.js:27 (`dashboard_token_hash` binding) | nothing | signed out on every device | MISSING | works (by code) |
| Visit `/login`, `/me` or `/start` while previewing | preview | GET | backend/server.js:760, :810 | nothing | back to `/hub` as the previewed creator | tests/preview.test.js: "separate cookie renders the selected creator, ignores real session and never grants owner access" | works |

## Jobs
### Sign in with a password
1. Set a password first (Setup step or Settings) . proof: tests/hub.test.js: "password set, login, wrong password and rate limit"
2. `/login`, email and password, "Sign in" . proof: same test
Job proof: tests/hub.test.js: "password set, login, wrong password and rate limit". Status: works.

### Get back in after forgetting the password
1. Reply to the welcome email (outside the product) . proof: MISSING
2. Team resends the dashboard link from the console . proof: MISSING
Job proof: MISSING. Status: unwired, creator-lifecycle#20 (no self-serve reset).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| None | | |
