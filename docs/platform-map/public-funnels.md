# Public: Block funnels (/f)

Purpose: the owner's multi-step block funnels (opt-in, thank you and other steps) with A/B variants, where a visitor registers for a workshop.
Who can see it: anyone, no session. Routed in `engines.publicRoute`: GET backend/lib/engine-routes.js:316-332, POST register engine-routes.js:334-341, the join hop engine-routes.js:314-315. Page logic `funnels.page` backend/lib/funnels.js:261, register `funnels.register` funnels.js:298, blocks backend/lib/funnel-render.js. Only published funnels and live variants are served; drafts, archived or deleted steps 404.
URL(s): `/f/<funnel>`, `/f/<funnel>/<step>`, POST `/f/<funnel>/<step>/register`, `/f/_join?t=<token>`.

The workshop page is the funnel the owner marks with "Make this the workshop page". Every creator link that is not pinned shows it on the next click: `/c` (through the creator's `/j` page when it is a block template of a workshop type), `/w` in every form, and link templates that send people to the workshop page. Pinned means a link with an owner destination or a creator chosen funnel other than the workshop page; the Funnels screen counts them and "Move N pinned links to it" clears both. "Roll back" puts exactly the variants the latest publish changed back on their previous version, skipping versions already rolled back; a draft still equal to what was rolled back is reset too, and a draft changed since is kept. The button carries what is live, so a second press or a stale screen gets 409, and it shows only when there is an earlier version. Publish, Roll back, Make this the workshop page and Move pinned links write their own admin_audit row once they work; "Workshop page history" lists only those, so a refused action is not shown. Moving pinned links needs Links edit. Proof: workshop-page.test.js.

If the step is an uploaded HTML step, `/f/<funnel>/<step>` redirects 302 to the `/p` page keeping the query (and adding `creator` and `cid` when a pages host is set); see public-pages.md.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open `/f/<funnel>[/<step>]` (page) | public | GET | engine-routes.js:316-332; `funnels.page` funnels.js:261; variant picked by `funnels.choose` funnels.js:229 (sticky per `ca_cid`) | `funnel_views` row; sets `ca_cid` when absent | the chosen variant's blocks, with "Shared by" creator name only for a verified click | funnels.test.js: "serving: 404 for draft, archived, deleted steps and unpublished variants; cookie and view recorded"; funnels.test.js: "creator_name and tracked links: verified click only; creators limited to own links and linkable funnels" | works |
| Paused variant | public | GET | `funnels.choose` funnels.js:229 skips archived, paused and unweighted variants and scales the bucket to the live total; `/p` uses the same function | nothing | the next live variant | html-serve.test.js: "split: at total 100 each bucket maps to its variant; paused skipped and the rest scaled" | works |
| HTML step redirect | public | GET | `serve.redirectFromF` html-serve.js:140 | nothing (HEAD records no view) | 302 to `/p/<funnel>/<step>?…` | html-serve.test.js: "25: /f on an html step redirects to /p keeping the query; HEAD records no view" | works |
| Hero button (block) | public | `#form` anchor or the next step URL | funnel-render.js `hero` | nothing | scrolls or moves to the next step | MISSING | works (by code) |
| Countdown, FAQ (`<details>`) and footer "Privacy" and "Terms" links (blocks; links only when set to https) | public | anchors and links | funnel-render.js `RENDER`, footer line 154 | nothing | content opens or the policy page loads | MISSING | works (by code) |
| "First name", "Last name", "Email", "Phone" (inputs, all required) | public | form fields | funnel-render.js:139-144; server `cleanRegistration` and `validRegistration` backend/lib/input.js:9-15 | registration payload | browser required checks; a server refusal shows the generic error page "We could not complete that request." with no way back to the filled form | funnels.test.js: "registration: validated, variant written, join cookie bound and short lived" | broken (new): the form's error banner reads `ctx.formError`, which no caller sets (only comments name it), so server validation errors never come back to the form |
| "Choose a session" (radios `workshop_id`, block option `show_sessions`) | public | form field | funnel-render.js:145-146; sessions from `workshops.open` (engine-routes.js:325) | books that session | none open: "No sessions are open right now. Check back soon." in place of the form; missing choice: generic error page (`fail(400,'Choose a session.')`, funnels.js:307); session filled or closed since load (409 from `workshops.register`): generic error page | funnels.test.js: "registration: validated, variant written, join cookie bound and short lived" | broken (new): same error path as above |
| Consent checkbox (required, `CONSENT_TEXT`) | public | `consent` | funnel-render.js:147; `validRegistration` | consent in the payload | browser required check | funnels.test.js: "registration: validated, variant written, join cookie bound and short lived" | works |
| Honeypot "Company" (hidden) | public (bots) | `company` | `submissionGuard` engine-routes.js:336 | nothing | 200 "You are registered." | MISSING | works (by code) |
| Submit button (label from the block) | public | POST `/f/<funnel>/<step>/register` | engine-routes.js:334-341; `funnels.register` funnels.js:298 via `engines.register` | `registrations` with `funnel_variant_id`, audit "funnel registration", contacts, touches; Zoom registrant when a session was picked; GHL relay unless relays are off; sets `ca_join` (Path `/f`, short lived); per-IP limit shared with `/api/register` (key `/api/register:<ip>`) | 302 to the next step, else "You are registered. Check your email for the Zoom link." | funnels.test.js: "registration: validated, variant written, join cookie bound and short lived"; engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" | works. The last-step thanks is misleading (new) when the form has no sessions: `views.thanks()` defaults to the Zoom line (engine-routes.js:340, backend/lib/views.js:33) |
| "Open your join link" (join link block on a thank you step) | public, holder of `ca_join` | link to the visitor's own Zoom URL | funnel-render.js:151-153; `funnels.readJoin` funnels.js:322 | nothing | opens Zoom; without a valid cookie: "Your join link is on its way by email." | funnels.test.js: "registration: validated, variant written, join cookie bound and short lived" | works |
| `/f/_join?t=<token>` (hop from an uploaded page into the next block step) | public | GET | engine-routes.js:314-315; `serve.joinHop` html-serve.js:288 | sets `ca_join` | 302 to the next step; bad or old token: 404 | html-serve.test.js: "31 to 37: register from the signed token alone, consent text from the version, sessions, errors, next step" | works |

## Jobs
### A visitor registers through a block funnel
1. Open `/f/<funnel>` (variant chosen and kept per browser). proof: funnels.test.js: "serving: 404 for draft, archived, deleted steps and unpublished variants; cookie and view recorded"
2. Fill the form, pick a session, tick consent, submit. proof: funnels.test.js: "registration: validated, variant written, join cookie bound and short lived"
3. Land on the thank you step and press "Open your join link". proof: same test
Job proof: engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale". Status: works

### A visitor makes a mistake in the form
1. Submit with a bad phone or no session. proof: MISSING
2. Get the generic error page, lose the typed values, use Back. proof: MISSING
Job proof: MISSING. Status: broken (new)

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Session labels | engine-routes.js:325 (`title, local start, time zone` in the session's zone) | Third format for the same sessions: `/w` shows PT, ET and Sydney; `/j` shows the session zone plus the visitor's local time. |
| Countdown target | `nextWorkshop` = first open session, engine-routes.js:329 | Same session `/w` books. |
| Creator credited (never shown on the page since 16 Dec 2026) | `funnels.visitorCreator` funnels.js:240 (latest click on this cookie in the window) | Same rule `store.register` uses for credit. |
