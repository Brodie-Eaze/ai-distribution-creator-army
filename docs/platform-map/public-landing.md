# Public: Landing page and static files

Purpose: the marketing home page at `/` that explains the Creator Army and leads to the apply form, plus the static files and the `/app` web build of the iPhone app.
Who can see it: anyone, no session. `/` and assets are served by `staticFile` (backend/server.js:86) when the path matches the `PUBLIC` allow list (backend/server.js:49); every other unknown path is a 302 to `/`. `/app` is served by `appFile` (backend/server.js:69), routed at backend/server.js:247.
URL(s): `/`, `/index.html`, `/base.css`, `/base.js`, `/apps.css`, `/apps.js`, `/img/*`, `/vid/*`, `/brand/*` and the other names in `PUBLIC`; `/app`, `/app/*`, `/app/?preview=<signed>`.

Source of the page: apps/landing/index.html (one file with an inline script; `frontendRoots` in backend/paths.js lists apps/landing last). The apply form on this page is mapped in public-apply.md. `marketing/creators-landing/index.html` and `original-index.html` are not in `frontendRoots`, so no route serves them; they are an older copy that differs from apps/landing/index.html.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "AI DISTRIBUTION" wordmark (link) | public | `#top` anchor | apps/landing/index.html:278 | nothing | page scrolls to top | MISSING | works (by code) |
| "How it works" (nav link) | public | `#how` anchor | apps/landing/index.html:279 | nothing | scrolls to "Apply. Post. Get paid." | MISSING | works (by code) |
| "Community" (nav link) | public | `#community` anchor | apps/landing/index.html:279 | nothing | scrolls to the Discord section | MISSING | works (by code) |
| "Apply" (nav button link) | public | `#apply` anchor | apps/landing/index.html:279 | nothing | scrolls to the apply form | MISSING | works (by code) |
| "Apply to create" (hero button link) | public | `#apply` anchor | apps/landing/index.html:288 | nothing | scrolls to the apply form | journeys-portal.test.js: "journey public: landing, workshop invite and sign-in carry no price or seat wording" (page loads 200 only) | works |
| "See how it works" (hero ghost link) | public | `#how` anchor | apps/landing/index.html:288 | nothing | scrolls to the steps | MISSING | works (by code) |
| "Previous creator" (arrow button) | public | client only | inline script, `prev.onclick` in apps/landing/index.html (hero rail block) | nothing | rail scrolls one phone left; disabled at the first | MISSING | works (by code) |
| "Next creator" (arrow button) | public | client only | inline script, `next.onclick` | nothing | rail scrolls one phone right; disabled at the end | MISSING | works (by code) |
| "Show creator N" (dot buttons, one per creator in `window.CREATORS`, apps/landing/apps.js:49) | public | client only | inline script, `D.forEach(... goTo(i))` | nothing | rail jumps to that phone, dot marked `on` | MISSING | works (by code) |
| Rail ArrowLeft / ArrowRight (keyboard shortcut) and mouse drag | public | client only | inline script, `rail.addEventListener('keydown')`, pointer handlers | nothing | rail moves one phone | MISSING | works (by code) |
| Creator phone videos (autoplay when on screen) | public | `/vid/<name>.mp4` byte ranges | `staticFile` range support backend/server.js:86; `watchVideos` shared/frontend/base.js:6 | nothing | muted loop plays in view, pauses off screen | MISSING | works (by code) |
| "Apply to create" (army section button link) | public | `#apply` anchor | apps/landing/index.html:330 | nothing | scrolls to the apply form | MISSING | works (by code) |
| "Do I need a big following?" (FAQ disclosure) | public | native `<details>` | apps/landing/index.html FAQ section (#faq, line 378) | nothing | answer opens | MISSING | works (by code) |
| "Do I have to use your content?" (FAQ disclosure) | public | native `<details>` | as above | nothing | answer opens | MISSING | works (by code) |
| "What is a partner?" (FAQ disclosure) | public | native `<details>` | as above | nothing | answer opens | MISSING | works (by code) |
| "When do I get paid?" (FAQ disclosure) | public | native `<details>` | as above | nothing | answer opens | MISSING | works (by code) |
| "What are the rules?" (FAQ disclosure) | public | native `<details>` | as above | nothing | answer opens | MISSING | works (by code) |
| "Does it cost anything to join?" (FAQ disclosure) | public | native `<details>` | as above | nothing | answer opens | MISSING | works (by code) |
| Footer (text only, no links) | public | none | apps/landing/index.html:391 | nothing | "Creators must disclose every paid post." No sign-in, privacy or terms link | MISSING | unwired (new): no way from `/` to `/login`, and no privacy or terms link next to a form that collects personal data |
| Any other path (typo, old link) | public | GET any path not matched earlier | `staticFile` backend/server.js:86 (`!PUBLIC.test` or no file: 302 `/`) | nothing | lands on the home page, never a 404 | review.test.js: "missing or invalid configuration preserves the landing page and original relay-only apply statuses" | works |
| `/app` (web build entry) | public | GET `/app` | `appFile` backend/server.js:69 | nothing | 302 to `/app/` keeping the query | preview.test.js: "committed web app has SPA fallback, same-origin framing, asset types and isolated CSP" | works |
| `/app/<path>` (web build, SPA fallback) | public | GET, HEAD | `appFile` backend/server.js:69; any non-GET is 405 | nothing | the Expo web build (apps/landing/app-web/index.html); unknown extensionless paths get index.html, unknown files 404 | preview.test.js: "committed web app has SPA fallback, same-origin framing, asset types and isolated CSP" | works |
| `/app/?preview=<signed>` (owner preview of a creator in the app) | public URL, signed by an owner session elsewhere | GET | backend/server.js:248-252, `preview.creator` and `preview.read` | sets cookie `ca_preview` until the token expires | the app renders as that creator, read only | preview.test.js: "committed web app has SPA fallback, same-origin framing, asset types and isolated CSP" | works |

## Jobs
### Learn about the program and reach the form
1. Open `/` ("Apply to create", "How it works", FAQ). proof: journeys-portal.test.js: "journey public: landing, workshop invite and sign-in carry no price or seat wording"
2. Press "Apply to create" to jump to `#apply` (see public-apply.md). proof: MISSING (anchor only)
Job proof: journeys-portal.test.js: "journey public: landing, workshop invite and sign-in carry no price or seat wording" (page loads, wording checked). Status: works

### A returning creator signs in from the home page
1. Open `/` and look for sign in. proof: MISSING
2. Nothing on the page links to `/login`; the creator has to know the URL or use the portal link from the welcome email. proof: MISSING
Job proof: MISSING. Status: unwired (new)

### Open the iPhone app on the web
1. Open `/app`, get redirected to `/app/`, the Expo build loads and talks to `/api/m/v1`. proof: preview.test.js: "committed web app has SPA fallback, same-origin framing, asset types and isolated CSP"
Job proof: preview.test.js: "committed web app has SPA fallback, same-origin framing, asset types and isolated CSP". Status: works

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Creator phone mock-ups: likes, comments, saves, shares, handles, hooks | hard coded in `window.CREATORS`, apps/landing/apps.js:49 | Not real data. Illustrative only; no other screen shows them. |
| "New partner sign up", "Commission confirmed", "Workshop registration" lock-screen notifications | hard coded in the inline script `SCR.paid`, apps/landing/index.html | Illustrative only. The real notifications come from hub.notifications and mobile push, which never show buyer names this way. |
| Extra apply questions | GET `/api/questions`, backend/server.js:767 (see public-apply.md) | Same list the console Applications questions tab edits. |

Notes
- The inline script carries a stale comment "form is not connected yet"; the form is connected to `/api/apply` further down the same script.
- `/` is served with no CSP header (staticFile sets none), which is why the inline script runs.
