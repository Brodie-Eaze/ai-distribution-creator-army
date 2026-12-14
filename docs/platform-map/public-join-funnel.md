# Public: Creator workshop page (/j)

Purpose: each creator's own workshop page, built per request from the workshop type's block template, where a visitor picks a session and books in without GHL.
Who can see it: anyone, no session. Routed in `engines.publicRoute` before the server's own routes: GET backend/lib/engine-routes.js:277-282, POST register backend/lib/engine-routes.js:283-290. Page and register logic: backend/engine/funnel/index.js (`render` line 115, `register` line 159). A creator link reaches it when the creator has a page for the type (`links.destination`, backend/lib/links.js).
URL(s): `/j/<creator slug or code>`, `/j/<creator>/<type slug>`, POST `/j/<creator>/<type slug>/register`.

The page is made of the type template's blocks (hero, countdown, form, FAQ, footer and others, rendered by backend/lib/funnel-render.js). Only the form is built by the engine itself (`form`, backend/engine/funnel/index.js:87-110).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open `/j/<creator>[/<type>]` (page) | public | GET | engine-routes.js:277-282; `render` backend/engine/funnel/index.js:115 | `funnel_views` row and a `touches` row when the request is human (`ctx.record`); sets `ca_cid` (90 days) when the visitor had none | page with the creator's name, the type's open sessions (at most 6, not full, before the cutoff); unknown creator or type: 404 page | workshop-funnel.test.js: "T-F10..F16 render: ..." (render group); workshop-funnel.test.js: "T-G15 nothing in the funnel calls GoHighLevel; the relay flag stops the old relays" (HTTP GET) | works |
| Hero button (template block, label from the type) | public | `#form` anchor or the next step | funnel-render.js block `hero` | nothing | scrolls to the form | MISSING | works (by code) |
| Countdown, FAQ and footer blocks (FAQ is native `<details>`; footer has "Privacy" and "Terms" links) | public | anchors and links | funnel-render.js `RENDER` | nothing | content opens, links go to the configured pages | MISSING | works (by code) |
| "First name" (input, required) | public | form field | `form` line 87; validated in `register` line 159 | contact and registration payload | "Enter your first name." under the field, form re-rendered with values kept | workshop-funnel.test.js: "T-F20..F26 registration validation: ..." | works |
| "Last name" (input, optional) | public | form field | as above | payload | none | as above | works |
| "Email" (input, required) | public | form field | as above (format and disposable or undeliverable checks) | contact `email_hmac`, payload | "Enter a valid email address." or "We cannot send email to this address. Try another one." | as above | works |
| "Mobile" (input, optional unless texts are ticked) | public | form field | `e164` line 148 with the visitor time zone | payload phone in E.164 | "Enter a valid mobile number." or "Add a mobile number to get texts." | as above | works |
| "Choose a session" (radio per open session, with the visitor's local time filled by /funnel.js) | public | `session_id` | `form` line 91-97; apps/landing/funnel.js fills `.fn-local[data-at]` and `#fn-tz` | books that session | "Choose a session." when none picked; 409 "That session is not open. Pick another one." re-renders the form when it filled or closed | workshop-funnel.test.js: "T-F20..F26 registration validation: ..." | works |
| "Get notified of the next session." (no open session; hidden `session_id=none`) | public | `session_id` | `form` line 97 | registration with no session | thanks page "You are on the list" | MISSING | works (by code) |
| Email consent checkbox (required, consent text v `email-v1`) | public | `email_consent` | `register` | a `consent_records` row for email | "Tick the box so we can email you the join link." | workshop-funnel.test.js: "T-F20 T-F30 registration: Zoom registrant once, link encrypted, consent per channel, ledger source funnel, never GHL" | works |
| "Text me reminders about this workshop. Reply STOP to opt out." (checkbox, optional) | public | `sms_consent` | `register` | a `consent_records` row for SMS | none | as above | works |
| Hidden `ca_v` (signed page token, role `jv`), `form_nonce`, `visitor_tz` | public | form fields | `register` | `visitor_tz` saved to the contact | expired token: "This page had expired. Please check your details and send again." | workshop-funnel.test.js: "T-F20..F26 registration validation: ..." | works |
| Honeypot "Company" (hidden) | public (bots) | `company` | `submissionGuard` (engine-routes.js:285, key `/j/register:<ip>`) | nothing | 200 with the generic "You are registered." page | workshop-funnel.test.js: "T-G15 nothing in the funnel calls GoHighLevel; the relay flag stops the old relays" | works |
| Submit button (label from the type, "Notify me" when no sessions) | public | POST `/j/<creator>/<type>/register` | engine-routes.js:283-290; `register` backend/engine/funnel/index.js:159 | `registrations` (source funnel, credited to the page's creator), contact, touches, consent records, `workshop_registrants` and a Zoom registrant (or job); `relay_error='Workshop funnel: not sent to GHL'` so it never relays; per-IP limit 5 per 10 minutes | "You are booked in" with the session time and "Your join link is on its way by email." (or "will follow by email shortly"); no session: "You are on the list" and "We will email you when the next session is booked."; 429 on the limit | workshop-funnel.test.js: "T-F20 T-F30 registration: Zoom registrant once, link encrypted, consent per channel, ledger source funnel, never GHL"; workshop-funnel.test.js: "T-F06 smoke: ..." | works |

## Jobs
### A visitor books a session on a creator's page
1. Open `/j/<creator>` from the creator link. proof: workshop-funnel.test.js: "T-F10..F16 render: ..."
2. Fill name, email, pick a session, tick email consent. proof: workshop-funnel.test.js: "T-F20..F26 registration validation: ..."
3. Press the submit button; get "You are booked in" and the Zoom link by email. proof: workshop-funnel.test.js: "T-F20 T-F30 registration: Zoom registrant once, link encrypted, consent per channel, ledger source funnel, never GHL"
Job proof: workshop-funnel.test.js: "T-G15 nothing in the funnel calls GoHighLevel; the relay flag stops the old relays" (GET and POST over HTTP). Status: works

### The chosen session fills while the visitor is on the page
1. Submit for a session that just filled or closed. proof: MISSING
2. Form comes back with "That session is not open. Pick another one." and the other sessions. proof: MISSING
Job proof: MISSING. Status: works (by code, backend/engine/funnel/index.js register 409 branch)

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Session times on the radios | `when(s.starts_at, s.timezone)` in the session's own zone, plus the visitor's local time from apps/landing/funnel.js | Shows the session zone and the visitor zone. `/w` instead shows PT, ET and Sydney (workshops-links#M11), so the same session reads differently on the two pages. |
| Sessions offered | `sessions` backend/engine/funnel/index.js:62 (type, cutoff, capacity, at most 6) | `/w` offers only the single soonest session of any type (`workshops.open()[0]`). |
