# Creator hub: Sign in, magic links, locked and paused states

Purpose: how a creator gets into the hub: email and password at `/login`, a one-use sign-in link by email, the welcome (onboarding) link `/start/<token>`. `/me/<token>` no longer signs anyone in.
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
| Old dashboard link `/me/<token>` | anyone | GET `/me/<token>` | backend/server.js (`linkExpired`) | nothing | 404 "This link has expired. Sign in, or ask for a new link on the sign in page." with a Sign in button to `/login` | tests/journey-audit.test.js: "welcome links expire: 14 days, cleared once set up, reissue renews; /me/<token> no longer signs in; sessions survive" | retired as a sign-in. The dashboard token stays only as the session binding |
| Welcome (onboarding) link from email | token holder | GET `/start/<token>` | backend/server.js; `store.byToken` | sets session | Setup page (see hub-start.md). Works until setup is finished and at most 14 days from when it was made; a reissue makes a new one with 14 days | tests/journey-audit.test.js: "welcome links expire: 14 days, cleared once set up, reissue renews; /me/<token> no longer signs in; sessions survive";  tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page" | works |
| Unknown, expired or used link, or a paused creator's link | public | GET `/me/<x>`, `/start/<x>` | backend/server.js `linkExpired` | nothing | the same 404 "This link has expired." page for every case, so a link never shows whether an account exists | tests/journeys-portal.test.js: "journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page" | works |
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
2. Ask for a sign-in link on the sign in page ("Forgot password?"), or the team sends a new welcome link from the console . proof: tests/journey-audit.test.js: "review 4, 5: a login page sign-in link works once for 30 minutes and leaves the welcome link working"
Job proof: MISSING. Status: unwired, creator-lifecycle#20 (no self-serve reset).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| None | | |
