# App: Shell (tab bar, deep links, push, sign-out)

Purpose: the frame every app screen sits in. Session gate, the four tabs, deep link and push routing, push registration, icon badge, forced update, sign-out.
Who can see it: creator with a mobile session token (Bearer). Gate: `apps/mobile/src/app/_layout.tsx:54` (`Stack.Protected guard={signedIn}`), server side `backend/lib/mobile-auth.js:75` (`authenticate`: active creator, binding equals `dashboard_token_hash`, seen in the last 60 days, issued in the last 180). Preview tokens are read only (`backend/lib/mobile-api.js:186`).
URL(s): app routes `/home`, `/post`, `/earnings`, `/me` (tabs), scheme `creatorarmy://...`, universal links `https://<host>/m/...`, API base `/api/m/v1` (`backend/server.js:257`).

Proof key used in every app-*.md file:
- EJ: `tests/engine-journey.js` (run by `tests/system.test.js:523`): "real mobile sign-in, scoped reads, idempotency, and creator-visible financial privacy". Calls every `### GET` in `apps/mobile/API.md` and expects 200, plus the writes named in the rows.
- PV: `tests/preview.test.js`: "preview GETs and every creator write leave creator data and mobile last-seen unchanged" (only proves a preview token is refused, not the write itself).
- MN: `apps/mobile/__tests__/notifications.test.ts`: "notification routing" and "device registration".
- MA: `apps/mobile/__tests__/api.test.ts`: "api client".

API client: every call goes through `createApi` in `apps/mobile/src/lib/api.ts:64` (`request` at :67, `get` :128, `post` :129, `put` :131, `patch` :132, `del` :133). 401 calls `onUnauthorized` (:108), which drops the session (`apps/mobile/src/lib/session.tsx:43`).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Tab "Home" (native tab) | creator | app `/home` | `apps/mobile/src/app/(tabs)/_layout.tsx:5`, haptic on press :12 | nothing | Home tab | MISSING | works (by code) |
| Tab "Post" | creator | app `/post` | `(tabs)/_layout.tsx:6` | nothing | Post tab | MISSING | works (by code) |
| Tab "Earnings" | creator | app `/earnings` | `(tabs)/_layout.tsx:7` | nothing | Earnings tab | MISSING | works (by code) |
| Tab "Me" | creator | app `/me` | `(tabs)/_layout.tsx:8` | nothing | Me tab | MISSING | works (by code) |
| Launch redirect (index) | any | app `/` | `apps/mobile/src/app/index.tsx:7` | nothing | signed in: Home, else the sign-in screen | MISSING | works (by code) |
| Deep link or universal link opened (scheme, `https://<host>/m/...`, push `url`) | any | none | `apps/mobile/src/app/+native-intent.tsx:4`, allow list `apps/mobile/src/lib/deeplinks.ts:22` | nothing | the mapped screen, unknown shapes fall back to the raw path then `+not-found` | MN "maps universal links under /m/ the same way", "refuses unknown schemes, hosts outside /m/ and unknown screens", "only honours sign-in links when asked, never from a push" | works |
| Setup reminder push "Finish your setup" tapped | creator | data `deep_link: creatorarmy://onboarding` | sent by `backend/lib/push.js:63`; app `deeplinks.ts:82` has no `onboarding` case, returns null; `apps/mobile/src/lib/notifications.ts:75` | nothing | nothing opens, the app stays where it was | MISSING | broken (new) |
| Sign-up push "New sign-up" tapped | creator | `creatorarmy://home` | `backend/lib/push.js:57`, `notifications.ts:75` | nothing | Home | MN "routes a tapped push from its data payload" | works |
| Sale push "You made a sale" tapped | creator | `creatorarmy://earnings` | `backend/lib/push.js:58`, `deeplinks.ts:50` | nothing | Earnings | MN | works |
| New creative push tapped | creator | `creatorarmy://kit/<id>` | `backend/lib/push.js:51`, `deeplinks.ts:56` | nothing | Kit piece | MN | works |
| Sale push arrives while the app is open (auto celebrate) | creator | none | `notifications.ts:62`; needs `key`/`event`/`type` = `sale` in data (`deeplinks.ts:91`), the server push sends only `deep_link` (`push.js:78`) | nothing | never fires | MISSING | unwired (new) |
| Push registration on launch (silent) | creator | POST `/api/m/v1/devices` | app `apps/mobile/src/app/_layout.tsx:28`, `notifications.ts:32` and :47; server `backend/lib/mobile-api.js:63` | `mobile_devices` upsert per session, same token on another session deleted (:68) | nothing visible | MN "silently refreshes the token when permission was already given"; server route MISSING (PV only checks preview 403) | works (by code). Needs `extra.eas.projectId`, not set in `apps/mobile/app.json` (todo list), so `registerDevice` returns `unavailable` (`notifications.ts:44`) |
| Icon badge sync on launch and on foreground | creator | GET `/api/m/v1/notifications?limit=1` | `_layout.tsx:34`, server `mobile-api.js:18` then `backend/lib/mobile-data.js:51` | `mobile_notifications` back-filled by `syncInbox` (`mobile-data.js:29`) | badge number | EJ (GET `/notifications`) | works |
| Forced update screen | any | header `X-Min-App-Version` | `api.ts:90`, `session.tsx:46`, `_layout.tsx:41`; server sets header `mobile-api.js:178` | nothing | "Please update AI Distribution to keep going." | MA "asks for an update when X-Min-App-Version is newer" | works |
| "Open the App Store" button (update screen) | any | `itms-apps://` | `_layout.tsx:45` | nothing | App Store | MISSING | unwired: hidden while `appStoreId` is empty in `app.json` extra (`apps/mobile/src/lib/config.ts:31`) |
| Session expired or revoked (any 401) | creator | any | `api.ts:108`, `session.tsx:43` | keychain token deleted, memory cache cleared (`session.tsx:28`) | sign-in screen with "Please sign in again." | MA "signs out on 401, even with an empty body" | works |
| "Sign out" (Me tab row) | creator | POST `/api/m/v1/auth/sign-out` | app `apps/mobile/src/app/(tabs)/me/index.tsx:122`, `session.tsx:64`; server `mobile-api.js:61` | deletes this `mobile_sessions` row | sign-in screen | EJ ("sign out" 204, "revoked" 401) | works |
| "Sign out everywhere" (Me tab row, needs emailed code) | creator | POST `/auth/step-up` then POST `/auth/sign-out-everywhere` | app `me/index.tsx:124` and :159, `apps/mobile/src/components/stepup.tsx:42`; server `mobile-api.js:60`, :62, step-up check :198 and :202, `backend/lib/mobile-auth.js:83`, :90 | `mobile_step_up` row, email with code; then every `mobile_sessions` row for the creator deleted | sign-in screen with "You are signed out on every device." | MISSING (PV only checks the preview 403) | works (by code) |
| `+not-found` | any | any unknown path | `apps/mobile/src/app/+not-found.tsx:4` | nothing | Home | MISSING | works (by code) |
| `/settings` | creator | app `/settings` | `apps/mobile/src/app/settings.tsx:4` | nothing | redirects to Me | MISSING | works (by code) |
| Universal link `https://<host>/m/auth?t=...` | any | GET `/.well-known/apple-app-site-association` | `backend/lib/engine-routes.js:312` (only when `APPLE_TEAM_ID` is set), `paths:['/m/auth']`; app `apps/mobile/app.json` `associatedDomains` | nothing | app opens `m/auth`; without the env var the email link opens the web page at `engine-routes.js:310` | MISSING | works (by code), config gap creator-lifecycle#21 |

## Jobs
### Get a push and land on the right screen
1. Turn on notifications in onboarding step 3 or Me, Notifications (POST `/devices`) . proof: MN (client), server MISSING
2. A sign-up, sale or new creative queues a push (`push.js:51`, :60) . proof: `tests/push.test.js`: "new creative pushes"
3. Tap it, the allow list routes it (`notifications.ts:75`) . proof: MN
Job proof: MISSING end to end (no test registers a device through the route and then routes the push). Status: works for sign-up, sale and creative pushes; broken for the setup reminder (deep link `creatorarmy://onboarding` is not mapped).

### Sign out
1. Me, Sign out (POST `/auth/sign-out`) . proof: EJ
Job proof: EJ. Status: works.

### Sign out on every device
1. Me, Sign out everywhere, Email me a code (POST `/auth/step-up`) . proof: EJ covers step-up for other purposes
2. Enter code, Sign out everywhere (POST `/auth/sign-out-everywhere`) . proof: MISSING
Job proof: MISSING. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Icon badge (unread count) | `mobile-data.js:44` via `/notifications` | Inbox header and Home bell dot use the same count. The hub bell (`apps/creator-portal/backend/portal-data.js:33`) is a different list (last five events, no read state), so the numbers are not comparable. |
