# Console: Team

Purpose: invite staff by work email domain, set each person's role or custom access, deactivate and reactivate, and edit your own profile.
Who can see it: owner edits. Admin can view (settings area view only, edits 403). Member and read_only get 403 (backend/lib/team.js:43 AREA_OF, team.js:59 authorize). /admin/profile and /admin/team/profile are open to every signed in staff member (team.js:56 SELF).
URL(s): /admin/team (backend/lib/console-routes.js:146), /admin/team/preview (console-routes.js:148), /admin/profile (console-routes.js:147). Views: apps/admin-portal/backend/console-team.js:59 teamRow, :71 teamPage, :115 profileForm, :128 profilePage. Script: shared/frontend/console-admin.js Team block (about L77 to L214). POSTs: console-routes.js:165 teamPost.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Invite people (data-tminv) | owner | none (opens #tmInv) | console-admin.js Team | nothing | invite dialog | MISSING | works (by code) |
| Email chips input (#tmChipIn) | owner | none | console-admin.js chip add | nothing | chip added, or refused when not on the work domain | tests/team.test.js: "team 1: inviting needs a work domain, and only that domain can be invited" | works |
| Role radios in invite (Owner shown only to owner) | owner | none | console-team.js:71 | nothing | selection | tests/team.test.js: "team 8: the last Owner cannot be removed, and only an Owner can make one" | works |
| Preview what they see (opens new tab) | owner | GET /admin/team/preview | console-routes.js:148 | nothing | preview of the invite page | tests/team.test.js: "team 13: every page in the Settings area renders for the owner..." | works |
| Send invites (#tmSend) | owner | POST /admin/team/invite (json) | console-routes.js:169 | staff rows invited, hashed token, invite email | page reloads with "Invited" flash from sessionStorage | tests/team.test.js: "team 1: ..." and "team 2: invite tokens are stored hashed, work once, and expire" | works |
| Cancel (invite dialog) | owner | none | dialog close | nothing | dialog closes | n/a | works |
| Change / Set it (work domain, data-domed) | owner | none | console-admin.js | nothing | domain input shows | MISSING | works (by code) |
| Domain Save (data-domok) with Undo | owner | POST /admin/team/domain (json) | console-routes.js:168 to team.setDomain | work domain | new domain shown, Undo link | tests/team.test.js: "team 1: ..." | works |
| Domain Cancel (data-domx) | owner | none | console-admin.js | nothing | input hides | n/a | works |
| Search (#tmQ) | owner, admin | none (client filter) | console-admin.js | nothing | rows filtered | MISSING | works (by code) |
| Filters Active / Invited / Deactivated (data-tf) | owner, admin | none (client filter) | console-admin.js | nothing | rows filtered | MISSING | works (by code) |
| Role select per row (data-trole) with Undo | owner | POST /admin/team/:id/role (json) | console-routes.js:185 | staff role | "Role changed", Undo link | tests/team.test.js: "team 8: ..." | works |
| Row menu (data-ta=menu) | owner | none | console-admin.js | nothing | menu with the items below | n/a | works |
| My profile (menu, own row) | all staff | GET /admin/profile | console-routes.js:147 | nothing | profile page | tests/team.test.js: "team 13: ..." | works |
| Resend invite (menu) | owner | POST /admin/team/:id/resend (json) | console-routes.js:185 | new invite token and email | "Sent X a new invite." | MISSING | works (by code) |
| Copy invite link (menu) | owner | POST /admin/team/:id/copy-link (json) | console-routes.js:185 | new link minted | link on clipboard, toast | tests/team.test.js (copy-link call inside the invite tests) | works |
| Edit access (menu, #tmEd role pills, view and edit grid per area, Record payouts switch, Save changes) | owner | POST /admin/team/:id/role with grid (json) | console-routes.js:185 | role or Custom grid | row shows Custom, Undo link | tests/team.test.js: "team 9: edit access with a custom grid saves as Custom and Undo restores" | works |
| Deactivate (menu) with Undo | owner | POST /admin/team/:id/deactivate (json) | console-routes.js:185 | staff disabled, sessions end | row moves to Deactivated, Undo | tests/team.test.js: "team 8: ..." | works |
| Reactivate (menu) | owner | POST /admin/team/:id/reactivate (json) | console-routes.js:185 | staff active again | row moves to Active | tests/team.test.js: "team 8: ..." | works |
| Team edit controls shown to admin role | admin | the POSTs above | team.authorize | nothing | buttons render, then 403 toast | tests/team.test.js: "team 6: roles are enforced on the server for every admin route" | misleading (console-controls#9) |
| Profile photo (PNG, JPEG, WebP, 5 MB, preview) | all staff | POST /admin/team/profile (multipart) | console-routes.js:173 | staff photo | preview before save, saved on submit | MISSING | works (by code) |
| Profile first name, last name, phone, job title | all staff | POST /admin/team/profile | console-routes.js:173 | staff fields | redirect /admin/profile with flash | MISSING | works (by code) |
| Profile work email (read only) | all staff | none | console-team.js:115 | nothing | text | n/a | works |
| Profile time zone, signature, notify applications, notify payouts | all staff | POST /admin/team/profile | console-routes.js:173 | saved on the staff row | saved, but nothing reads them for that person | MISSING | misleading (console-controls#20) |
| Save profile | all staff | POST /admin/team/profile | console-routes.js:173 | all profile fields | /admin/profile with flash. Owner password login gets 400 and a message, it has no staff row | MISSING | works (by code) |

## Jobs
### Invite a teammate
1. (Invite people) . proof: MISSING
2. (Email chips input) . proof: tests/team.test.js: "team 1: ..."
3. (Send invites) . proof: tests/team.test.js: "team 1: ..."
Job proof: ok. Status: works.

### Give someone custom access
1. (Row menu) . proof: n/a
2. (Edit access) . proof: tests/team.test.js: "team 9: ..."
Job proof: ok. Status: works.

### Remove a person and bring them back
1. (Deactivate) . proof: tests/team.test.js: "team 8: ..."
2. (Reactivate) . proof: same
Job proof: ok. Status: works.

### Resend a lost invite
1. (Resend invite) . proof: MISSING
Job proof: MISSING. Status: works (by code).

### Set my own alert preferences
1. (Profile notify switches) . proof: MISSING
2. (Save profile) . proof: MISSING
Job proof: MISSING. Status: misleading (console-controls#20).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| People per filter (Active, Invited, Deactivated) | team.list via console-routes.js:146 | Not compared elsewhere |
| Role label or Custom | team.js preset grid compare | Yes, tests/team.test.js: "team 7: permissions grid unit checks" |
