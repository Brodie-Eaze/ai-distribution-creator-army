# Public: Workshop invite page (/w)

Purpose: the built-in free workshop invite where a visitor saves a spot, optionally on behalf of the creator who shared it.
Who can see it: anyone, no session. GET `/w`, `/w/`, `/w/<slug>` render `views.workshop` (backend/server.js:603-610, backend/lib/views.js `workshop`). `/w?type=<type>` is answered first by the engine (backend/lib/engine-routes.js:307-309). The calendar file is engine-routes.js:293-296. The form posts to `/api/register` (backend/server.js:285-310). While the database is down `/w` and `/api/register` answer 503 (backend/server.js:258).
URL(s): `/w`, `/w/`, `/w/<slug or code>`, `/w?type=<slug or id>[&session=<id>]`, `/w/event/<id>.ics`, POST `/api/register`.

Which session the form books: `/w` and `/w/<slug>` pass the soonest open session from `workshops.open` (not full, registration open, in the future; backend/lib/workshops.js:488) as a hidden `workshop_id`. With none open, the form takes the sign-up without a session. `/w?type=` books the next open session of that type, or the one named by `session`.

The workshop page: while the owner has a published funnel set as the workshop page (Funnels, "Make this the workshop page", `funnels.is_default`), `/w`, `/w/`, `/w/<slug>` and `/w?type=` redirect 302 to `/f/<that funnel>` with the query kept, ahead of the GHL redirect and the built-in page (`funnels.master`, backend/lib/engine-routes.js publicRoute). A GET of `/w/<slug>` that names a creator (link name, retired name or old code) first goes to `/c/<slug>`, so the visit is a recorded, filtered creator click that sets `ca_ref` and `ca_cid`; unknown names go straight to the workshop page. Proof: workshop-page.test.js.

When `WORKSHOP_URL` is a valid https URL and the GHL relays are on (`funnel_ghl_relays` not `off`), `/w` and `/w/<slug>` redirect 302 to that GHL page with `creator=<slug>` instead (backend/server.js:604).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open `/w/<slug>` (page) | public | GET | backend/server.js:603-610 | nothing | invite with the session date and times, the form; unknown slug shows the plain invite | journeys-portal.test.js: "journey public: a creator link sets the 90 day cookies, then the invite shows the creator without an initial"; journeys-portal.test.js: "journey public: invalid or unknown links never error and never set attribution" | works |
| Open `/w` or `/w/` (page) | public | GET | backend/server.js:603-610 (creator from the `ca_ref` cookie when present) | nothing | invite with no creator name; the sign-up is still credited from the visitor's click | journeys-portal.test.js: "journey public: landing, workshop invite and sign-in carry no price or seat wording" | works |
| Redirect to the GHL page | public | GET `/w`, `/w/<slug>` | backend/server.js:604 (`ghlPageOf`, `ghlOn`, `ghlLink`) | nothing | 302 to `WORKSHOP_URL?creator=<slug>` | system.test.js: "with WORKSHOP_URL set, creator links go to the GHL page and GHL sign-ups are credited by click id"; workshop-funnel.test.js: "T-G15 nothing in the funnel calls GoHighLevel; the relay flag stops the old relays" (no redirect once relays are off) | works |
| Open `/w?type=<type>[&session=<id>]` (page) | public | GET | backend/lib/engine-routes.js:307-309 | nothing | invite for the next open session of that type; none: "No open sessions. Check back for the next workshop." | MISSING | works (by code). `/w/?type=` (trailing slash) skips this route and ignores the type |
| "AI DISTRIBUTION" wordmark (link) | public | `/` | backend/lib/views.js `page` | nothing | landing page | MISSING | works (by code) |
| "Save my spot" (nav button link) | public | `#register` anchor | views.js `workshop` (page nav argument) | nothing | scrolls to the form | MISSING | works (by code) |
| "Save my free spot" (hero call to action link) | public | `#register` anchor | views.js `workshop`, `cta()` | nothing | scrolls to the form | journeys-portal.test.js: "journey public: a creator link sets the 90 day cookies, then the invite shows the creator without an initial" (text present) | works |
| "Save my free spot" (second call to action, "What we cover live" section) | public | `#register` anchor | views.js `workshop`, `cta()` | nothing | scrolls to the form | MISSING | works (by code) |
| "Still on the fence?" bar with "Save my free spot" (sticky link) | public | `#register` anchor | views.js `workshop` (`.stick`) | nothing | scrolls to the form; removed after a successful sign-up (shared/frontend/system.js:26) | creator-portal#2 (fixed there) | works |
| "First name", "Last name", "Email", "Mobile" (inputs, required) | public | POST `/api/register` | `cleanRegistration` and `validRegistration` backend/lib/input.js:9-15 (mobile `^[+\d][\d ()+.-]{5,39}$`, 6+ digits) | `registrations.payload_enc`, contact | browser required checks; server 400 shows "We could not save your registration. Please try again." | system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence" | works |
| "Referral code (optional)" (input, prefilled with the creator's live slug) | public | `referral_code` | `store.credit` backend/lib/store.js:63-75 (typed code wins over the cookie when `code_wins` is on) | `registrations.referral_code`, `attribution_method='code'`, a `code` touch once per contact, creator and day | none | system.test.js: "registration honors the recorded cookie over page code and GHL attendance is authenticated" | works; see the "direct visit" job for the side effect |
| Hidden `creator_code`, `cid`, `workshop_id` | public | form fields | views.js `workshop`; server backend/server.js:306-307 | `cid` from the link redirect credits when cookies are blocked (`cid_source='form'`); `workshop_id` books the session | none | affiliate-links.test.js: "A9, C17: a form cid without a cookie credits by click param; the redirect carries creator, cid and UTM only" | works |
| Honeypot "Company" (hidden input) | public (bots) | `company` | `submissionGuard` backend/lib/input.js:42 | nothing | 200; with no JS the plain "You are registered." page | system.test.js: "HTTP boundaries reject malformed attendance, oversized input and repeated submissions" | works |
| "I agree to AI Distribution contacting me about the workshop by email and text." (checkbox, required) | public | `consent` | `validRegistration` needs `consent === true` | `consent`, fixed `consent_text`, `consent_at` in the payload | browser required check | system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence" (consent false is 400) | works |
| "Save my free spot" (submit button) | public | POST `/api/register` (JSON from shared/frontend/system.js:15-30; urlencoded without JS) | backend/server.js:285-310; `engines.register` backend/lib/engine-routes.js:226-236; `workshops.register` backend/lib/workshops.js:254; `store.register` backend/lib/store.js:92 | `registrations` (dedupe per session and email), `contacts`, touches, `registration.created` event, attribution shadow rows; with a session: `workshop_registrants` row and a Zoom registrant now or a `zoom_register` job; GHL relay to `GHL_WORKSHOP_HOOK` unless the session runs the workshop journey or relays are off; `relayed_at` or `relay_error`; per-IP limit 5 per 10 minutes | "Registering...", then the form and heading hide and "You are registered. Check your email for the Zoom link." (with a session) or "We email you when the next session is set."; 429: "Too many tries. Please wait a few minutes and try again."; any other failure, including a session that filled or closed after the page loaded (409): "We could not save your registration. Please try again." | system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence"; system.test.js: "competing creators use the last click and retain the original click timestamp"; workshop-funnel.test.js: "T-G15 nothing in the funnel calls GoHighLevel; the relay flag stops the old relays" | works (fixed since workshops-links#B7 and money#B3: `/w` now passes the open session id, backend/server.js:608-609). Proof of the session booking from `/w`: MISSING |
| "You are registered." (no-JS thank-you page) | public | response to an urlencoded POST `/api/register` | `views.thanks(session)` backend/lib/views.js | nothing | "Check your email for the Zoom link." only when a `workshop_id` was posted | MISSING | works (by code) |
| Calendar file `/w/event/<id>.ics` | public | GET | backend/lib/engine-routes.js:293-296, `workshopDates.ics` backend/lib/workshop-dates.js:44 | nothing | a download `workshop.ics` with a stable UID and SEQUENCE, no join link; unknown or draft id: 404 | workshop-dates.test.js: "W3, W8: the next request shows the new time with no restart, and the calendar file has the same UID and SEQUENCE 1"; workshop-dates.test.js: "W8: the calendar file keeps its UID, raises SEQUENCE and never carries a join link" | works |

## Jobs
### A visitor saves a spot in the next session
1. Open `/w/<slug>` from a creator link. proof: journeys-portal.test.js: "journey public: a creator link sets the 90 day cookies, then the invite shows the creator without an initial"
2. Fill the form and press "Save my free spot". proof: system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence"
3. The sign-up is booked into the open session and Zoom is asked for a personal link. proof: MISSING (zoom.test.js: "registration: one per person per session, first and last creator kept, join link encrypted, already never shows a link" calls `workshops.register` directly, not through `/w`)
Job proof: MISSING. Status: works (by code, fixed since workshops-links#B7)

### A visitor reaches `/w/<slug>` directly, with no click
1. Open `/w/<slug>` typed or pasted, no `ca_cid`. proof: MISSING
2. The page prefills "Referral code" with the slug, so the sign-up is credited by code at once. proof: MISSING
Job proof: MISSING. Status: misleading (new). system.test.js: "a recent registration cannot renew an expired click and direct page codes require review" posts only `creator_code` and expects review, but the real page always sends the prefilled `referral_code` as well, so that review path never happens from this page.

### A visitor registers when only a manual date is set
1. The owner added a date with "Schedule a session" (workshop_dates) and no Zoom session is open. proof: MISSING
2. The page hero shows that date (from `NEXT_WORKSHOP`) but the form says "We email you when the next session is set." and books no session. proof: MISSING
Job proof: MISSING. Status: misleading (related to workshops-links#M1 and #B5)

### Add the workshop to a calendar
1. Open `/w/event/<id>.ics` from the confirmation email. proof: workshop-dates.test.js: "W8: the calendar file keeps its UID, raises SEQUENCE and never carries a join link"
Job proof: workshop-dates.test.js: "W3, W8: the next request shows the new time with no restart, and the calendar file has the same UID and SEQUENCE 1". Status: works

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Session date line ("Friday 18 December") | `workshopDates.values(...).next_session_date_long`, read in the first display zone, backend/lib/workshop-dates.js:26-40 | No. Default display zones are Los Angeles, New York and Sydney (`DEFAULT_ZONES`, workshop-dates.js:8), so the date can be a day off from the Brisbane date shown in the console and hub. workshops-links#M11 still true by code. |
| Session times ("4:00 pm PT · 7:00 pm ET · Friday 11:00 am AEDT") | `times(w)` backend/lib/workshop-dates.js:21 | No Brisbane time. Admin, hub strip and invite copy say Brisbane (workshops-links#M11). |
| Date when no Zoom session is open | `env.NEXT_WORKSHOP` (from workshop_dates via workshop-settings.apply), shown in Brisbane time, views.js `workshop` | Matches the console and mobile manual date. But the form books nothing (see job above). |
| Calendar file times | `ics(w)` backend/lib/workshop-dates.js:44 (UTC), description repeats `times(w)` | Same instant as the page; same zone caveat as above. |

## Landing page screen (16 Dec 2026)

Workshops > Landing page (`/admin/workshops/page`, `backend/lib/workshop-page.js`, `apps/admin-portal/backend/workshop-page-view.js`) edits the built in page every creator link opens.

- Wording: each line is a global custom value `page_<key>`, so `{{custom_values.page_hero_title}}` works in an email. With nothing changed the page is the original, word for word. Text is escaped; `*stars*` highlight words.
- Form questions: registration custom fields, up to 10. Which ones are on the form, their order and whether they must be answered sit in `platform_settings.workshop_form` (migration 084). Answers are encrypted on the sign-up, shown beside the guest on Workshops to staff with Workshops access, and wiped when the guest is forgotten. They are never sent to GoHighLevel or shown to creators.
- Show-up emails: the steps of the Workshop journey workflow. Turn on publishes it, links every coming Zoom session and starts people already signed up at the next message due. With no email service connected the row says so, offers "Connect email" instead of the switch, and the server refuses with 409. A step sent by text says "Not sent. No text service is connected." until one is. New sessions are linked while it is on. Every reminder goes by email; a text is extra.
- Not covered: people put on a session without a `registration.created` event (older imports) are not started, and the agent names, voices and the footer are not editable.
