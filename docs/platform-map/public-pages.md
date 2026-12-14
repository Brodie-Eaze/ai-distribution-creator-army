# Public: Uploaded HTML pages (/p)

Purpose: owner-uploaded HTML landing pages served inside a funnel step, with their forms wired to a signed register endpoint and light view and scroll beacons.
Who can see it: anyone, no session. Routed in `engines.publicRoute`: GET backend/lib/engine-routes.js:348-353, POST `/p/_register` engine-routes.js:343-345, POST `/p/_e` engine-routes.js:346-347. Page logic backend/lib/html-serve.js (`page` line 174, `register` line 244, `event` line 295). A separate pages host can serve the same paths (`hostRoute`, html-serve.js:49). Pages are served with a sandbox CSP (`HEADERS`, html-serve.js:39) plus a nonce for the one inline script.
URL(s): `/p/<funnel>`, `/p/<funnel>/<step>`, `/p/_a/<key>/<path>` (assets), `/p/_preview?t=<token>`, POST `/p/_register`, POST `/p/_e`.

The page's own links, buttons and fields are whatever the owner uploaded; the platform only rewrites forms and assets. The controls below are the ones the platform adds or answers.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open `/p/<funnel>[/<step>]` (page) | public | GET | engine-routes.js:348-353; `page` html-serve.js:174 (variant from the last view, else `chooseLive` html-serve.js:123, which skips paused variants) | `funnel_views` row and one touch; sets `ca_cid` only when absent; a `cid` from `/c` is used when it matches a click by the named creator | the page with merge tags filled (escaped); not an html step: 404 | html-serve.test.js: "20: live page headers; ca_cid set only when absent"; html-serve.test.js: "27: a view writes one funnel_views row and one touch..."; html-serve.test.js: "21 and 22: merge escapes..." | works |
| Pages host routing | public | GET on the pages host | `hostRoute` html-serve.js:49 | nothing | same page on the separate host | html-serve.test.js: "26: pages host routing" | works |
| Page assets `/p/_a/<key>/<path>` | public | GET | `asset` html-serve.js:225 | nothing | file with nosniff and sandbox headers; unknown key or path: 404 | html-serve.test.js: "23 and 24: assets rewrite and serve with nosniff and sandbox; unknown key or path is 404" | works |
| Uploaded form (any `<form>` the hookup mode picks) rewritten to POST `/p/_register`, plus hidden `ca_v` (signed `page_view` token) and honeypot `ca_hp` | public | form fields | `hookForms` html-serve.js:84 | nothing until submit | the page's own form | html-serve.test.js: "29: form hookup by mode..." | works |
| Error alert inside the form (`?ca_error=` codes: details, name, consent, full, closed, wait) | public | GET with `ca_error` | `hookForms` html-serve.js:86, `ERRORS` html-serve.js:30-34 | no view recorded | "Please check your details and try again.", "Please enter your first and last name.", "Please tick the consent box to continue.", "That session is full. Pick another one.", "That session is not open. Pick another one.", "Too many tries. Please wait a few minutes and try again." | html-serve.test.js: "36: an error return shows the alert inside the form and records no view" | works. The typed values are not kept on the way back (new, minor) |
| Form submit | public | POST `/p/_register` | engine-routes.js:343-345; `register` html-serve.js:244 | `registrations` (credited from the token's `cid` and `ref`, never from browser input) with `funnel_variant_id`, consent text from the page version, touch attached, audit "page registration"; Zoom registrant for the named or next open session of the page's workshop type; rate limit `/p/_register:<ip>` | 303 back with `ca_error` on any problem; next step: 303 to `/f/_join?t=` then the step; last step: "You are registered. Check your email for the Zoom link."; expired token: generic error page "This form has expired. Reload the page and try again." | html-serve.test.js: "31 to 37: register from the signed token alone, consent text from the version, sessions, errors, next step"; engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" | works. Thanks line misleading (new) when the funnel has no workshop type: no session is booked but `views.thanks()` still promises a Zoom link (engine-routes.js:345) |
| Honeypot `ca_hp` filled | public (bots) | POST `/p/_register` | html-serve.js:248 | nothing | the same thanks page | MISSING | works (by code) |
| Preview `/p/_preview?t=<token>` | public URL, token minted by an owner or staff session | GET | `preview` html-serve.js:211 | nothing recorded | any version rendered; its form answers "Preview only. Nothing was submitted." | html-serve.test.js: "preview renders any version, records nothing, and its form answers preview only" | works |
| Scroll and click beacons | public | POST `/p/_e` (sendBeacon) | `snippet` html-serve.js:97, `event` html-serve.js:295 | scroll depth once per mark, clicks capped; bad tokens ignored; no field values stored | nothing (always 204) | html-serve.test.js: "28: beacons store each scroll depth once, cap clicks, ignore bad tokens, store no values" | works |

## Jobs
### A visitor registers on an uploaded page
1. Arrive from a creator link at `/p/<funnel>` (or via `/f` redirect). proof: html-serve.test.js: "25: /f on an html step redirects to /p keeping the query; HEAD records no view"
2. Fill the uploaded form and submit. proof: html-serve.test.js: "31 to 37: register from the signed token alone, consent text from the version, sessions, errors, next step"
3. Move to the next step or the thank-you page. proof: same test
Job proof: engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale". Status: works

### A visitor fixes a form error
1. Submit with a missing consent tick. proof: html-serve.test.js: "36: an error return shows the alert inside the form and records no view"
2. See the alert inside the form, retype everything, submit again. proof: same test
Job proof: html-serve.test.js: "36: an error return shows the alert inside the form and records no view". Status: works

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Merge tags (creator name and others) | `merge` html-serve.js:60, creator from `funnels.visitorCreator` | Same verified-click rule as `/f`. |
| Variant split | `chooseLive` html-serve.js:123 (weights normalised to their total, paused skipped) | `/f` uses `funnels.choose` (funnels.js:229), which does not skip paused variants and compares a 0 to 99 bucket with raw weights. Weights are not forced to add up to 100 (`setWeight` funnels.js:134), so on `/f` a split whose weights add to less than 100 sends the remainder to the last variant (new). |
