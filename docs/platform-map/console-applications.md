# Admin console: Applications

Purpose: review people who applied to be creators, run the interview steps, then approve (which creates the creator and their private links) or decline.
Who can see it: applications view, which every preset role has (owner, admin, member, read_only); gate `team.authorize` at backend/server.js:645 (GET) and :338 (POST), area `applications` (backend/lib/team.js:46). Approve, Decline and the interview steps need applications edit (owner, admin, member). Saving the booking link posts to `/admin/settings/interview-url`, which falls in the `settings` area (team.js:57, no AREA_OF match), so only the owner can save it.
URL(s): `/admin/applications`, `/admin/applications?show=open|approved|declined|all`, `/admin/applications?tab=decided` (old name for all), `/admin/applications?tab=questions` (302 to `/admin/settings#apply`), `/admin/applications/:id`, `/admin/applications/:id#interview`.

Routes: backend/lib/console-routes.js:42-51. Views: apps/admin-portal/backend/console-applications.js (list :15-30, next step :33-48, detail :50-77, approved page :80-87). POST handlers: backend/server.js:445-458.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Creators" (page tab link) | creators view | GET /admin/creators | console-applications.js:24 | nothing | Creators page | tests/console.test.js: "redesigned pages render for the owner, need a session, and keep the classic view" | works |
| "Applications N" (page tab, current) | applications view | GET /admin/applications | console-applications.js:24 | nothing | this list; N is the pending count | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |
| "Actions ▾" then "Apply form questions" (menu link) | shown to everyone; the target needs settings view | GET /admin/settings#apply | console-applications.js:26 | nothing | owner and admin: Settings at the questions block. Member and read_only: 403 "Your role does not allow that." | MISSING | misleading, new |
| "Copy apply link" (button) | applications view | client only | console-applications.js:26, shared/frontend/console.js:46 | nothing | copies `<site>/#apply`; "Copied." | MISSING | works (by code) |
| "Waiting" / "Approved" / "Declined" / "Everyone" (filter links with counts) | applications view | GET /admin/applications?show=... | console-applications.js:16-18 | nothing | list filtered by status; Waiting is the default | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" (`?show=all`) | works |
| "Search applications" (text box, "/" focuses it) | applications view | client only | console-applications.js:27, shared/frontend/console.js:95-96 | nothing | hides rows whose name, niche, socials or stage do not match; "Nobody here yet." style line when none | MISSING | works (by code) |
| Applicant row (link) | applications view | GET /admin/applications/:id | console-applications.js:20 | nothing | the application. Unknown id: 404 | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |
| "Applications ›" (breadcrumb) | applications view | GET /admin/applications | console-applications.js:63 | nothing | the list | MISSING | works (by code) |
| "Actions ▾" then "Email <first name>" (mailto link) | applications view | mail client | console-applications.js:65 | nothing in the app | opens the person's mail app addressed to the applicant | MISSING | works (by code) |
| "Actions ▾" then "Add booking link" / "Change booking link" (opens sheet) | shown to everyone | client only | console-applications.js:65 | nothing | opens the "Interview booking link" sheet | MISSING | works (by code) |
| "Actions ▾" then "Back to applications" (link) | applications view | GET /admin/applications | console-applications.js:65 | nothing | the list | MISSING | works (by code) |
| "Save link" (booking link sheet, form) | owner only (settings edit); rendered for every role | POST /admin/settings/interview-url | backend/server.js:450-456 | `platform_settings.interview_url` (blank deletes it); https only | back on this application with "Booking link saved. Every application now has an Email interview link button." Admin, member: 403 | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | misleading, new (403 for every role but owner) |
| "Email interview link" (mailto link, shown when a booking link is set and no step yet) | applications edit for the hidden post | mail client, then POST /admin/applications/:id/interview `status=link_sent` 400 ms after the click | console-applications.js:37, shared/frontend/console.js:97, backend/server.js:452-453 | `applications.interview_status=link_sent` the moment the link is clicked, whether or not an email is sent | "Marked as link sent. Next: mark it booked once they pick a time." | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" (mailto present and the status post) | misleading, creator-lifecycle#14 |
| "Add your booking link" (button, shown when no booking link is set) | shown to everyone | client only | console-applications.js:38 | nothing | opens the booking link sheet | MISSING | works (by code) |
| "Approve <first name>" (form; shown with no step yet, and after "Mark interviewed") | applications edit | POST /admin/applications/:id/approve | backend/server.js:454-458, backend/lib/store.js:209-234, server.js:142-147 | creates the creator row, private dashboard and onboarding links, tracked link, funnel pages, `creator.approved` event; queues the welcome email in the outbox; posts the GHL approved hook | the "Creator approved" page with three private links shown once. Text says the email was sent only if the GHL hook worked, and "nothing was sent" otherwise, even though the outbox email was queued (creator-lifecycle#11). A second approve: 409 | tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused"; tests/onboarding-b.test.js: "journey: apply sends a receipt once, approve sends the welcome email once with the one-time link" | misleading, creator-lifecycle#11 |
| "Decline" (opens sheet) | applications edit for the post | client only | console-applications.js:40 | nothing | opens the decline sheet | MISSING | works (by code) |
| Decline sheet "Reason" + "Decline" (form) | applications edit | POST /admin/applications/:id/decline | backend/server.js:456, backend/lib/store.js:235-240, backend/lib/mail.js:67-71 | `applications.status=declined`, `decline_reason` (1 to 500 chars, pending only); always queues the `creator.declined` email (with the reason only when `share_reason=on`, which this form never sends) | the list with "Declined. They will not get an invite." The sheet says "They are not emailed. Your reason stays with you." and the detail page later says "They were not emailed.", both wrong | tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused" (does not check the outbox) | misleading, creator-lifecycle#2 |
| Decline sheet "Cancel" / "×" | any | client only | console-applications.js:52 | nothing | sheet closes | MISSING | works (by code) |
| "Mark booked" (form, after link sent) | applications edit | POST /admin/applications/:id/interview `status=booked` | backend/server.js:452-453, backend/lib/store.js:194-202 | `interview_status=booked`, `interview_updated_at` | detail at #interview with "Marked as booked..." | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |
| "Mark interviewed" (form, after booked) | applications edit | POST /admin/applications/:id/interview `status=done` | same | `interview_status=done` | detail with the Approve button back | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |
| "No show" (form, after booked) | applications edit | POST /admin/applications/:id/interview `status=no_show` | same | `interview_status=no_show` | detail with "Email the link again" | MISSING | works (by code) |
| "Email the link again" (mailto link, after no show) | applications edit for the hidden post | mail client, then POST interview `status=link_sent` | console-applications.js:46, shared/frontend/console.js:97 | `interview_status=link_sent` on click (creator-lifecycle#14) | "Marked as link sent..." | MISSING | misleading, creator-lifecycle#14 |
| Stage bar "Stage N of 8" (display) | applications view | none | console-applications.js:66 | nothing | Applied, Interview or Approved; a declined applicant shows the bar stopped | MISSING | works (by code) |
| Portfolio tile (link, new tab) | creators view (`/admin/portfolio` is creators area, team.js:45) | GET /admin/portfolio/:file | console-applications.js:53-55, backend/server.js (portfolio route) | nothing | the uploaded image or video | MISSING | works (by code) |
| Best posts and media kit links (links, new tab) | applications view | external | console-applications.js:58 | nothing | the applicant's own pages (https only) | MISSING | works (by code) |
| "Open profile" per platform (link, new tab) | applications view | external | console-applications.js:61 | nothing | the applicant's social profile | MISSING | works (by code) |
| "Add notes" / "Edit notes" (opens sheet) | applications edit for the post | client only | console-applications.js:72 | nothing | opens the notes sheet | MISSING | works (by code) |
| Notes sheet "Save notes" (form) | applications edit | POST /admin/applications/:id/interview with `notes` | backend/server.js:452-453, backend/lib/store.js:194-202 | `interview_notes_enc` (encrypted, 5000 chars max) | detail at #interview with "Interview notes saved." | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |
| "Open creators" (link, approved applicant) | creators view | GET /admin/creators | console-applications.js:41 | nothing | the Creators list, not this creator's profile (creator-lifecycle#26) | MISSING | misleading, creator-lifecycle#26 |
| Approved page "Copy" x3 (buttons) | applications edit (page only follows Approve) | client only | console-applications.js:81 | nothing | copies the portal invite, dashboard or workshop link | tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused" (links render) | works |
| Approved page "Back to applications" / "Open their profile" (links) | applications view / creators view | GET /admin/applications, GET /admin/creators/:id | console-applications.js:85 | nothing | list or the new creator's profile | MISSING | works (by code) |

## Jobs
### Interview and approve an applicant
1. Open the application from the list. proof: tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab"
2. Owner saves the booking link once ("Save link"). proof: same test
3. "Email interview link" (marks link sent on click). proof: same test
4. "Mark booked", then "Mark interviewed", then "Save notes". proof: same test
5. "Approve <first name>" and copy the private links. proof: tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused"
Job proof: tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" plus the approve test. Status: works, with two wrong messages (booking link 403 for non-owners, email status after approve).

### Decline an applicant
1. "Decline", type a reason. proof: tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused"
2. Submit: status declined, back on the list. proof: same test
Job proof: tests/journeys-admin.test.js: "applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused". Status: misleading (creator-lifecycle#2: a decline email is queued while the page says nobody is emailed; the test does not check the outbox).

### Approve without an interview
1. "Approve <first name>" on an application with no step yet. proof: tests/system.test.js: "admin password, signed session, CSRF and approval create hashed links"
Job proof: tests/system.test.js: "admin password, signed session, CSRF and approval create hashed links". Status: works. After "Email interview link" or "Mark booked" the Approve button is gone until "Mark interviewed" (creator-lifecycle#26).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "Applications N" and the Waiting count | `store.applications()` filtered to pending, console-applications.js:17 | Same as the Creators sidebar badge (console-data.js:168) and the Creators page tab |
| Filter counts | same list per status, console-applications.js:18 | Yes |
| Stage word per row | `stateOf`, console-applications.js:10 | The Creators pipeline puts every pending applicant under one stage (console-pages.js `creatorsPage`) |
| Stage bar | `next().at`, console-applications.js:33-48 | Uses the 8 stage names of the creator profile |
| Interview line "Booked, updated <date>" | `interview_status`, `interview_updated_at`, console-applications.js:62 | Yes |

## Classic page
Removed on 14 Dec 2026. `/admin/applications?view=classic` and `/admin/applications/:id?view=classic` no longer render the old pages, and the old questions routes (`/admin/questions/save`, `/admin/questions/:id/delete`) are gone. Apply form questions are edited only in Settings (`#apply`, POST /admin/settings/save). `/admin/applications?tab=questions` still redirects there.
