# Console: Workshops

Purpose: see the next live workshop and who signed up for each session, add or remove session dates, and (classic view) run the Zoom sessions themselves.
Who can see it: view for owner, admin, member, read_only. Edit (every POST here) for owner, admin, member. Gate: backend/lib/team.js:46 (workshops area), team.js:18-24 (role presets), team.js:58-62 authorize, called at backend/server.js:645 (GET) and backend/server.js:338 (POST, with CSRF).
URL(s): /admin/workshops, /admin/workshops?session=<id|d<id>|next|all>&tab=<registered|attended|noshow|joined>&q=, /admin/workshops/:id/reschedule, /admin/workshops/:id/ghl-values, classic /admin/workshops?view=classic.

Page: apps/admin-portal/backend/console-views-more.js:10 workshopsPage, data backend/lib/console-pages.js:75 workshopsPage, routed at backend/lib/console-routes.js:61-64. Reschedule and GHL pages: backend/lib/console-workshop-dates.js:14-40 with apps/admin-portal/backend/workshop-dates-views.js:8-24. Client hooks: shared/frontend/console.js:46 (data-copy), :47 (data-open), data-close, :65 (data-autosubmit), :99-107 (guest filter and search).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Copy join link" (hero button, also Actions menu item) | all | none (client copy of env WORKSHOP_URL) | console-views-more.js:16, :38; console.js:46 | nothing | "Copied" toast | MISSING | misleading, workshops-links#M2 (copies the one WORKSHOP_URL, not the session's own Zoom join link) |
| "Schedule a session" (hero button, also Actions menu item) | owner, admin, member | none (opens dialog wSheet) | console-views-more.js:16, :38; console.js:47 | nothing | the Schedule sheet | MISSING | works (by code) |
| Schedule sheet "Save session" (form: date, time, title) | owner, admin, member | POST /admin/workshops/dates | backend/server.js:350 to backend/lib/workshop-settings.js:26-32 addDate | adds a workshop date (Brisbane time, past dates refused), audit row server.js:342 | redirect /admin/workshops?saved=date, flash "Date added to upcoming dates." (results.js:27), date under Upcoming dates | tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed" | misleading, workshops-links#M1 (page says the session is on Zoom; no Zoom meeting is made, only a date) |
| Sheet "Cancel" and "×" | all | none | console-views-more.js:34-36; console.js data-close | nothing | sheet closes | MISSING | works (by code) |
| "Classic view and Zoom sessions" (Actions menu link) | all | GET /admin/workshops?view=classic | console-routes.js:31 returns null, then backend/lib/engine-routes.js:200 admin() | nothing | classic Workshops screen | tests/console.test.js: "redesigned pages render for the owner, need a session, and keep the classic view" | works |
| Sign-ups count link (hero, to #guests) | all | none (anchor) | console-views-more.js:14 | nothing | scrolls to the guest list | MISSING | works (by code) |
| Session tiles and "All dates" tile | all | GET /admin/workshops?session=<id> | console-routes.js:61-64 to console-pages.js:75 | nothing | that session's guest list and count | tests/console.test.js: "workshop sessions: a sign-up lands in the first session after it, and each tile counts its own list" | works |
| Tabs "Registered", "Attended", "No-show", "Joined" (data-gf links) | all | GET /admin/workshops?session=..&tab=<k> | console-routes.js:61-64; console.js:99-107 filters in place | nothing | the guest list filtered to that tab | MISSING | works (by code) |
| "Search guests" (search, #gQ) | all | none (client filter, ?q= on load) | console-views-more.js:41; console.js:99-107 | nothing | rows whose name or creator match | MISSING | misleading, workshops-links#P3 (matches name and creator only, so a Direct guest cannot be found by "Direct") |
| "Back to next session" (link) | all | GET /admin/workshops | console-views-more.js:39 | nothing | next session view | MISSING | works (by code) |
| Upcoming dates "Remove" (form button) | owner, admin, member | POST /admin/workshops/dates/:id/delete | backend/server.js:351-352 to workshop-settings.js:33-36 removeDate | removes the date, audit row | redirect /admin/workshops, flash "Date removed from upcoming dates." | tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed" | works |
| Reschedule "Preview" (GET form: New date, New time, Time zone) | all | GET /admin/workshops/:id/reschedule?date=&time=&timezone= | console-routes.js:65 to console-workshop-dates.js:14-25; workshop-dates.js preview | nothing | "Before and after" and the tick boxes | MISSING | unwired, new (no link anywhere opens this page; URL only) |
| "Tell N registrants" and "Tell N creators" (checkboxes) | owner, admin, member | sent with the reschedule POST | workshop-dates-views.js:13; backend/lib/workshop-dates.js:131 | should skip the emails when unticked | emails still go out when unticked | MISSING | broken, new (an unticked box sends nothing, and the code only skips when the value is "off") |
| "Move the workshop" (form button) | owner, admin, member | POST /admin/workshops/:id/reschedule | console-workshop-dates.js:30-32 to workshop-dates.js:126-134 reschedule | Zoom meeting PATCHed, sequence bumped, reminders cancelled and re-timed, registrants and creators told, history row, audit row | redirect to ghl-values?moved=1, or reschedule?msg=same when nothing changed | tests/workshop-dates.test.js: "W2, W4: a reschedule PATCHes Zoom once, bumps the sequence, cancels reminders, tells each registrant and each eligible creator once, and writes history" (function, not HTTP) | unwired, new (reachable by URL only) |
| GHL values "Copy" (button per value) | all | none (client copy) | workshop-dates-views.js:21; console.js:46 | nothing | "Copied" toast | MISSING | works (by code), entry unwired (new) |
| GHL values "Pasted" (checkbox, autosubmit) | owner, admin, member | POST /admin/workshops/:id/ghl-values | console-workshop-dates.js:34-39; console.js:65 | config_changes row entity ghl_checklist, links.audit row | page reloads with the box ticked | MISSING | works (by code), entry unwired (new) |

## Jobs
### Schedule a session
1. "Schedule a session" opens the sheet (button) . proof: MISSING
2. Fill date and time, "Save session" (form) . proof: tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed"
3. See it under Upcoming dates and as a tile . proof: tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed"
Job proof: tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed". Status: misleading (workshops-links#M1, no Zoom meeting is created; a real Zoom session needs the classic view).

### Remove a date
1. "Remove" on the date (form) . proof: tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed"
Job proof: tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed". Status: works.

### Share the join link
1. "Copy join link" (button) . proof: MISSING
Job proof: MISSING. Status: misleading (workshops-links#M2).

### See who signed up, attended or joined
1. Pick a session tile (link) . proof: tests/console.test.js: "workshop sessions: a sign-up lands in the first session after it, and each tile counts its own list"
2. Pick a tab (link) . proof: MISSING
3. "Search guests" (search) . proof: MISSING
Job proof: tests/console.test.js: "workshop sessions: a sign-up lands in the first session after it, and each tile counts its own list" (tiles only). Status: misleading (workshops-links#P3).

### Reschedule a Zoom session and tell people
1. Open /admin/workshops/:id/reschedule (no control links here) . proof: MISSING
2. "Preview" (form) . proof: MISSING
3. Untick "Tell N registrants" or "Tell N creators" (checkbox) . proof: MISSING
4. "Move the workshop" (form) . proof: tests/workshop-dates.test.js: "W2, W4: a reschedule PATCHes Zoom once, bumps the sequence, cancels reminders, tells each registrant and each eligible creator once, and writes history"
5. Tick each GHL value "Pasted" (autosubmit) . proof: MISSING
Job proof: MISSING (no HTTP test of the pages). Status: broken (no entry point, and unticking the tell boxes does nothing).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Next session date, title and countdown | backend/lib/console-data.js:60-66 nextWorkshop (first open Zoom session, else env NEXT_WORKSHOP) | Same function feeds Home and the sidebar (console-data.js:153, :169). Agrees. A date added with "Save session" is not the "next session" unless it is a Zoom session or NEXT_WORKSHOP; it only shows as a tile. |
| Hero sign-ups (nextCount) | console-pages.js:89-92, :109 (Zoom: workshop_registrants registered or pending; date: registrations in the window since the previous session) | Home guests (console-data.js:160-163) counts Zoom registrants the same way but returns 0 for a date-only session, while this page counts registrations. Disagree for date-only sessions (new). |
| Tile count per session | console-pages.js:89-92 | Equals the hero count for the next session (same field). Agrees. |
| Guest list and tab counts | console-pages.js:93-106 (capped at 500 rows) | "All dates" total is guests.length (console-pages.js:107), so it stops at 500 (new, by code). |
| Sign-ups by creator link | console-pages.js:108 | Not shown elsewhere with the same window. |
| Upcoming dates | backend/lib/workshop-settings.js:7-11 load (starts_at > now minus 1 day) | Tiles use workshop_dates over the last 120 days (console-pages.js:79), so a date stays a tile after it leaves Upcoming dates. Consistent with workshops-links#M9. |

## Classic page still reachable
/admin/workshops?view=classic (link "Classic view and Zoom sessions"). Served by backend/lib/engine-routes.js:200-215 admin() and apps/admin-portal/backend/engine-views.js:80-104; every POST goes through backend/server.js:353 engines.admin to engine-routes.js:105-126 ownerPost, then redirects to /admin/workshops plus a query, without view=classic.

| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Session links and the redirect after every classic POST | all | GET /admin/workshops?session=<id> | engine-views.js:80-104; engine-routes.js:211-212 | nothing | the redesigned page, not the classic one | MISSING | misleading, workshops-links#B1 (view=classic is dropped) |
| "Add session" (form) | owner, admin, member | POST /admin/workshops/session | engine-routes.js:115-122 | draft workshop row | redesigned page, flash results.js:29 | tests/engine-journey.js: "owner edits a shared value, template, workshop and sees attributed registration" | works |
| "Reschedule" (form with "Confirm reschedule" checkbox) | owner, admin, member | POST /admin/workshops/:id/save | engine-routes.js:115-122 | workshop time, Zoom update, reminders re-timed | redesigned page | tests/zoom.test.js: "reminders: once per registrant across parallel passes, late registrant skips, reschedule re-times, nothing after start, cancel stops all" | works |
| "Schedule on Zoom" (button) | owner, admin, member | POST /admin/workshops/:id/schedule | engine-routes.js:123 | Zoom meeting created | redesigned page | tests/zoom.test.js: "workshop: draft needs nothing, schedule lists missing fields, creates Zoom with local time, start_url never stored" | works |
| "Open registration" / "Close registration" (button) | owner, admin, member | POST /admin/workshops/:id/open or /close | engine-routes.js:124 | workshop open flag | redesigned page | MISSING | works (by code) |
| "Cancel session" (button with confirm) | owner, admin, member | POST /admin/workshops/:id/cancel | engine-routes.js:125 | status cancelled, guests told once, reminders stop | redesigned page | tests/workshop-funnel.test.js: "T-G10 cancel: guests get one cancellation, queued reminders stop" | works |
| "Add workshop type" / "Edit" (form) | owner, admin, member | POST /admin/workshops/type | engine-routes.js:114 | workshop_types row | redesigned page, flash results.js:30 | tests/engine-journey.js: "owner edits a shared value, template, workshop and sees attributed registration" | works |
| "Add message template" (form) | owner, admin, member | POST /admin/workshops/template | engine-routes.js:108-113 | message template | redesigned page, flash results.js:31 | tests/engine-journey.js: "owner edits a shared value, template, workshop and sees attributed registration" | works |
| "Save link" (form) | owner, admin, member | POST /admin/workshops/link | backend/server.js:349 to workshop-settings.js:18-24 saveUrl (https only) | workshop URL setting | /admin/workshops?saved=link, flash results.js:26 | tests/system.test.js: "admin password, signed session, CSRF and approval create hashed links" | works |
| "Add date" (form) | owner, admin, member | POST /admin/workshops/dates | backend/server.js:350 | as "Save session" above | /admin/workshops?saved=date | tests/journeys-admin.test.js: "workshops: dates must be in the future, show under Upcoming dates and can be removed" | works |
| "Remove" (date, form) | owner, admin, member | POST /admin/workshops/dates/:id/delete | backend/server.js:351-352 | removes date | /admin/workshops | tests/system.test.js: "admin password, signed session, CSRF and approval create hashed links" | works |
| "Set replay" (form) | owner, admin, member | POST /admin/workshops/:id/replay | engine-routes.js:107 | replay URL on the workshop | redesigned page | MISSING | works (by code) |
| "Add reminder" (form) | owner, admin, member | POST /admin/workshops/:id/reminder | engine-routes.js:105 | reminder row | redesigned page | tests/zoom.test.js: "reminders: once per registrant across parallel passes, late registrant skips, reschedule re-times, nothing after start, cancel stops all" | works |
| "Remove reminder" (button) | owner, admin, member | POST /admin/workshops/:id/remove-reminder | engine-routes.js:106 | deletes reminder | redesigned page | MISSING | works (by code) |
| "Import attendance" (button) | owner, admin, member | POST /admin/workshops/:id/attendance | engine-routes.js:126 | attendance from the Zoom report | /admin/workshops?session=<id> (redesigned) | tests/zoom.test.js: "attendance: joins recorded, ended queues report jobs, report sums rejoins, zero duration retries, threshold, events once, reimport flips" | works |
| "Connect Zoom" (link) | owner (settings area) | GET /admin/connectors/integrations | settings | nothing | Apps page (403 for admin, member, read_only, settings area) | MISSING | works (by code) |
