# App: Sign in (sign-in, m/auth)

Purpose: get a mobile session token for an active creator by email code, email link, Apple or Google.
Who can see it: anyone not signed in. Gate: `apps/mobile/src/app/_layout.tsx:80` (`Stack.Protected guard={!signedIn}`); `m/auth` is outside both guards (`_layout.tsx:83`). Server login routes skip authentication (`backend/lib/mobile-api.js:188`) and are rate limited per IP (:195) and per email (`backend/lib/mobile-auth.js:28`).
URL(s): app `/sign-in`, `/` when signed out (`apps/mobile/src/app/index.tsx:7`), `/m/auth?t=<token>`. API: POST `/api/m/v1/auth/magic-link`, `/auth/exchange`, `/auth/apple`, `/auth/google`, GET `/auth/agreement`.

Proof keys: see `app-shell.md` (EJ, PV, MN, MA). MAU: `apps/mobile/__tests__/auth.test.ts`: "auth storage".

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Continue with Apple" (Apple button, iOS only) | public | POST `/auth/apple` `{identity_token, full_name}` | app `apps/mobile/src/app/sign-in.tsx:82`, :87, `finish` :74, `api.ts:129`; server `mobile-api.js:196`, `mobile-auth.js:62` | `mobile_identities` row on first use, `mobile_sessions` row, `new_device` inbox row when another device is signed in (`mobile-auth.js:58`) | Home, or onboarding agreement/rules if open (`apps/mobile/src/lib/land.ts:21`). Unknown account: "No creator account uses this email yet." (`sign-in.tsx:99`) | EJ (apple: 200, returning subject, wrong audience 400, expired 400, unmatched 404 `not_a_creator`) | works. `full_name` is sent but ignored by the server |
| "Continue with Google" | public | POST `/auth/google` `{id_token}` | app `apps/mobile/src/components/google-sign-in.tsx:54`, `sign-in.tsx:124`; server `mobile-api.js:196`, `mobile-auth.js:62` | same as Apple | same as Apple. Without `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` the button only says "Google sign-in is not set up yet" (`google-sign-in.tsx:86`) | EJ (google: same cases as Apple) | works (server); client needs the env var |
| "Continue with email" | public | none | `sign-in.tsx:125` | nothing | email sheet | MISSING | works (by code) |
| Email field, Return key, "Send link" | public | POST `/auth/magic-link` `{email}` | app `sign-in.tsx:92`, :137, :146; server `mobile-api.js:197`, `mobile-auth.js:25` | `magic_links` row (token hash, code hash, 15 minutes), email with link `/m/auth?t=` and six-digit code (`mobile-auth.js:34`, `mail` :12) | "Check your email", "Sent to <email>", Resend timer 30s | EJ ("unknown email" 202 equals "known email" 202, mail received) | misleading (creator-lifecycle#9): `magic` ignores the `mail()` result, so it answers 202 "a sign-in link is on its way" when email is not set up |
| "Six digit code" field (auto submits at 6 digits) and "Sign in" | public | POST `/auth/exchange` `{email, code, device_label}` | app `sign-in.tsx:140`, :148; server `mobile-api.js:197`, `mobile-auth.js:38` | `magic_links` row deleted, `mobile_sessions` row; 5 wrong codes spend the link (:44) | Home or onboarding. Wrong: "That code did not work. Check it or send a new link." (:51) | EJ ("exchange email code" 200) | works |
| "Resend" / "Resend in Ns" | public | POST `/auth/magic-link` | `sign-in.tsx:151` | new code and link, attempts reset (`mobile-auth.js:33`) | timer restarts | EJ ("sign back in" 202) | works |
| "Apply to join" (legal line link) | public | external `config.applyUrl` | `sign-in.tsx:129`, `apps/mobile/src/lib/config.ts:23` | nothing | in-app browser at `/apply#apply` on the landing site | MISSING | works (by code), page not checked |
| "Apply to join" (ghost button in the email sheet) | public | external | `sign-in.tsx:144` | nothing | only renders when the error code is `not_a_creator`, which the email flow never returns | MISSING | unwired (new) |
| "Creator agreement" (legal line link) | public | GET `/auth/agreement` (or `EXPO_PUBLIC_CREATOR_AGREEMENT_URL` when set) | app `sign-in.tsx:68`, :128; server `mobile-api.js:187` | nothing | sheet with one sentence: "The creator agreement is shown after you sign in..." under a line that says "By continuing you agree to the Creator agreement" | EJ (GET `/auth/agreement` keys are only `text_markdown`) | misleading (new): nothing is agreed at sign-in, and the agreement text is not shown |
| Close sheet (swipe or X) | public | none | `sign-in.tsx:97`, :133 | clears code and error | sign-in screen | MISSING | works (by code) |
| Sign-out notice pill | public | none | `sign-in.tsx:110` | nothing | shows "Please sign in again." or the sign-out reason | MA "signs out on 401" | works |
| m/auth: open link from email (auto) | public | POST `/auth/exchange` `{token, device_label}` | app `apps/mobile/src/app/m/auth.tsx:16`; server `mobile-auth.js:38` | `magic_links` row deleted, `mobile_sessions` row | "Signing you in", then Home or onboarding; on failure the server message | EJ ("exchange" 200 then "single use" 400) | works |
| m/auth: "Back to sign in" | public | none | `m/auth.tsx:32` | nothing | sign-in screen | MISSING | works (by code) |

## Jobs
### Sign in with an email code
1. Continue with email, type the email, Send link (POST `/auth/magic-link`) . proof: EJ
2. Type the six-digit code (POST `/auth/exchange`) . proof: EJ
3. Land on Home, or on the agreement or rules step if open (`land.ts:14`) . proof: MISSING
Job proof: EJ (server half). Status: works where email delivery is configured; misleading where it is not (creator-lifecycle#9).

### Sign in with the email link
1. Send link (as above) . proof: EJ
2. Tap the link on the phone; universal link opens `m/auth` (needs `APPLE_TEAM_ID`, `engine-routes.js:312`) . proof: MISSING
3. Token exchange (POST `/auth/exchange`) . proof: EJ
Job proof: MISSING (universal link). Status: works with the env var set; otherwise the link opens the web page "Open the app and enter the six-digit code" (`engine-routes.js:311`), creator-lifecycle#21.

### Sign in with Apple or Google
1. Tap the provider button, finish the OS sheet . proof: MISSING (client)
2. POST `/auth/apple` or `/auth/google` . proof: EJ
Job proof: EJ (server). Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| None (no figures on these screens) | | |
