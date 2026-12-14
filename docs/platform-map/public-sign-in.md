# Public: Sign-in doors

Purpose: the pages a signed-out person uses to get in: creator sign in, the owner console sign in, the staff invite with Google sign-in, the creator one-time portal links, and the mobile magic-link landing.
Who can see it: anyone, no session. Creator `/login` GET backend/server.js:768-773, POST backend/server.js:534-540. Console `/admin` with no session backend/server.js:613-618, POST `/admin/login` backend/server.js:330-335. Staff `/join/*` and `/auth/google/*` backend/lib/staff-routes.js (GET via backend/server.js:612, POST via backend/server.js:329). One-time links `/start/<token>`, `/me/<token>` backend/server.js:817-824. Mobile landing `/m/auth` backend/lib/engine-routes.js:310-311.
URL(s): `/login`, `/admin`, `/admin/login`, `/join/<token>`, `/join/<token>/google`, `/auth/google/start`, `/auth/google/callback`, `/join/profile`, `/join/done`, `/start/<token>`, `/me/<token>`, `/m/auth?t=<token>`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open `/login` (creator sign in page) | public | GET | backend/server.js:768-773; `hubViews.login` apps/creator-portal/backend/hub-views.js:46 | sets `ca_clogin` (12 hours) holding the CSRF binding; with an owner preview cookie it goes straight to `/hub` | "Creator sign in" with Email, Password, "Sign in" and the hint "No password yet? Open the portal link from your welcome email and set one in Settings. Forgotten it? Reply to your welcome email and the team will send a new link." | journeys-portal.test.js: "journey public: landing, workshop invite and sign-in carry no price or seat wording" | works |
| "Email" and "Password" (inputs, required) and "Sign in" (submit) | public | POST `/login` | backend/server.js:534-540; `hub.login` | sets `ca_creator` session; rate limits per IP and per email (`clogin:`) | success: 302 to `/hub`; wrong email, wrong password or paused creator: 401 "That email and password do not match."; no `ca_clogin` or bad CSRF: 403 error page; limit: 429 | hub.test.js: "password set, login, wrong password and rate limit"; journeys-portal.test.js: "journey sign-in: wrong password, unknown email and a paused creator all get the same plain answer" | works |
| Forgotten password | creator | none | none; the hint says to reply to the welcome email | nothing | no self-serve reset | MISSING | unwired (creator-portal#4, still true by code) |
| Open `/admin` signed out (console sign in page) | public | GET | backend/server.js:613-618; `hubViews.adminLogin` hub-views.js:63 | sets `ca_login` (CSRF binding) | "Welcome back", "Sign in to the Creator Army console.", "Continue with Google", Password, "Sign in" | journeys-admin.test.js: "sign in: wrong password says so, right password lands on Home, no session redirects, logout clears it" | works |
| "Continue with Google" (link, console page) | staff with an active row on the work domain | GET `/auth/google/start` | staff-routes.js:47-50 (`googleAuth.begin`, sets `ca_oauth` for 600 s) | nothing yet | Google consent, then `/auth/google/callback` | team.test.js: "team 5: Google sign-in for a returning person needs an active row on the domain" | works |
| "Continue with Google" (disabled button, Google not set up) | public | none | hub-views.js `adminLogin` with `google=false` | nothing | note "Turns on once Google sign-in is connected." | journeys-admin.test.js: "sign in: Google sign-in answers plainly when it is not set up" | works |
| "Password" and "Sign in" (console form) | owner | POST `/admin/login` | backend/server.js:330-335 (`secretEqual` against `ADMIN_PASSWORD`, limit `login:<ip>`) | sets `ca_admin` (12 hours) | 302 to `/admin` Home; wrong: 401 page with "Please check your password."; limit: 429 | journeys-admin.test.js: "sign in: wrong password says so, right password lands on Home, no session redirects, logout clears it"; system.test.js: "admin password, signed session, CSRF and approval create hashed links" | works |
| Open `/join/<token>` (staff invite page) | public holder of an invite link | GET | staff-routes.js:33-39 (limit `join:<ip>`) | nothing | "Continue with Google" for the invited email and role, or the note that Google sign-in is not set up; bad, used, replaced, expired or closed invite: 410 "This invite link is not valid." with the reason | team.test.js: "team 2: invite tokens are stored hashed, work once, and expire"; team.test.js: "team 14: invite and sign-in endpoints are rate limited" | works |
| "Continue with Google" (invite page link) | invited staff | GET `/join/<token>/google` | staff-routes.js:41-46 (limit `oauth:<ip>`, sets `ca_oauth` 600 s) | nothing yet | Google consent | team.test.js: "team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once" | works |
| Google callback | invited or returning staff | GET `/auth/google/callback` | staff-routes.js:51-70 (`googleAuth.complete`: state, domain, verified email; invite email must match; returning staff must be active) | uses the invite once; sets `ca_staff` | 303 to `/join/profile` (invite) or `/admin`; refused: 403 "That Google account cannot sign in here. Use the link in your invite." | team.test.js: "team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once"; team.test.js: "team 3: the ID token checks reject every wrong claim" | works |
| Profile step "Step 2 of 3": "Upload photo", First name, Last name, work email (read only), Phone, Job title, Time zone, Signature, notification switches, "Continue" | newly signed-in staff (`ca_staff`) | GET and POST `/join/profile` (CSRF) | staff-routes.js:72-85; `profileForm` apps/admin-portal/backend/console-team.js | staff profile and notify settings | 303 to `/join/done`; no CSRF: 403 | team.test.js: "team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once" | works |
| "Go to Home" (link on `/join/done`) | staff | `/admin` | staff-routes.js:86-89; `joinDone` console-team.js | nothing | console Home | team.test.js: "team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once" | works |
| Onboarding link `/start/<token>` (from the approval email) | creator holding the link | GET | backend/server.js; `store.byToken` | sets `ca_creator` unless the same session is already there | the onboarding checklist. Works until setup is finished and at most 14 days from when it was made. Bad, reissued or expired: 404 "This link has expired. Sign in, or ask for a new link on the sign in page." | system.test.js: "onboarding opens on the portal shell, saves the checklist, and refuses a bare agreement tick"; system.test.js: "reissuing tokens invalidates old links and sessions" | works |
| Old portal link `/me/<token>` | anyone | GET | backend/server.js (`linkExpired`) | nothing | 404 "This link has expired." page with a Sign in button to `/login` | tests/journey-audit.test.js: "welcome links expire: 14 days, cleared once set up, reissue renews; /me/<token> no longer signs in; sessions survive" | retired as a sign-in |
| Mobile magic link landing `/m/auth?t=<token>` (opened on a device without the app) | public | GET | engine-routes.js:310-311 | nothing; the token is not read here | "Sign in to Creator Army", "Open the app and enter the six-digit code from your email.", link "Open the web hub" to `/login` | MISSING (only apps/mobile/__tests__/notifications.test.ts checks the app side route parsing) | works (by code). With the app installed and `APPLE_TEAM_ID` set, iOS opens the app instead (public-hooks.md, apple-app-site-association) |

## Jobs
### A creator signs in on the web
1. Open `/login`. proof: journeys-portal.test.js: "journey public: landing, workshop invite and sign-in carry no price or seat wording"
2. Enter email and password, press "Sign in", land on `/hub`. proof: hub.test.js: "password set, login, wrong password and rate limit"
Job proof: journeys-portal.test.js: "journey sign-in: signed out visitors go to sign in, and sign out is a POST that ends the session". Status: works

### A creator who forgot the password gets back in
1. Read the hint, reply to the welcome email, wait for the team to reissue a link. proof: MISSING
Job proof: MISSING. Status: unwired (creator-portal#4)

### The owner signs in to the console
1. Open `/admin`, type the password, press "Sign in". proof: journeys-admin.test.js: "sign in: wrong password says so, right password lands on Home, no session redirects, logout clears it"
Job proof: journeys-admin.test.js: "sign in: wrong password says so, right password lands on Home, no session redirects, logout clears it". Status: works

### A new team member accepts an invite
1. Open `/join/<token>`, press "Continue with Google". proof: team.test.js: "team 2: invite tokens are stored hashed, work once, and expire"
2. Pass the Google callback. proof: team.test.js: "team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once"
3. Fill the profile, press "Continue", then "Go to Home". proof: same test
Job proof: team.test.js: "team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once". Status: works

### A creator taps the email sign-in link on a phone
1. Tap `/m/auth?t=…`; the app opens through universal links, or the web page asks for the six-digit code in the app. proof: MISSING (engine-journey.js: "real mobile sign-in, scoped reads, idempotency, and creator-visible financial privacy" covers the API exchange, not this page)
Job proof: MISSING. Status: works (by code)

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Invited email and role on the invite page | `team` invite row, staff-routes.js:38 | Same values the console Team page lists. |
