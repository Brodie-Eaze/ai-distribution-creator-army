# Console: Settings

Purpose: one form for the business name, program name, time zone, interview link, apply form questions, owner alerts and the GoHighLevel switches.
Who can see it: owner only for edits. The settings area is view none for member and read_only and view only for admin (backend/lib/team.js:43 AREA_OF, team.authorize team.js:59). Admin sees the Save button but the save returns 403 (console-controls#9).
URL(s): /admin/settings (backend/lib/console-routes.js:145), anchors #apply and #ghl. Page: apps/admin-portal/backend/console-team.js:14 settingsPage. Script: shared/frontend/console-admin.js Settings block (about L32 to L74). Save: console-routes.js:167 to backend/lib/console-settings.js save (audited 'settings saved').

## Controls

### Tab bar (shared by Settings, Team, Connections, Workflows)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Settings, Team, Connections, Workflows tabs | owner, admin | GET /admin/settings, /admin/team, /admin/connectors/integrations, /admin/workflows | console-routes.js:142 settingsGet | nothing | that tab | tests/team.test.js: "team 13: every page in the Settings area renders for the owner..." | works |

### General
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Business name (business_name) | owner | POST /admin/settings/save (json) | console-settings.js save | platform_settings business_name | sticky bar closes, "Settings saved." | tests/team.test.js: "team 11: settings save, retry without duplicates, reject oversized input, and stay audited" | works |
| Program name (program_name) | owner | POST /admin/settings/save | console-settings.js save | program_name, read only by team.programName | "Settings saved." | tests/team.test.js: "team 11: ..." | works, fixed since console-controls#4 (the hint that creators see it is gone) |
| Time zone (timezone select, team.ZONES) | owner | POST /admin/settings/save | console-settings.js save | timezone | "Settings saved." | tests/team.test.js: "team 11: ..." | works, fixed since console-controls#5 (hint removed). Console dates stay in Brisbane time |
| Currency (static AUD text) | all | none | console-team.js:14 | nothing | text only | n/a | works |
| Interview link (interview_url, https only) | owner | POST /admin/settings/save | console-settings.js save | interview_url | "Settings saved." or the field error | tests/team.test.js: "team 11: ..." | works, fixed since console-controls#6 |

### Commission
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Commission rules and New partner price (read only text) | owner, admin | none | console-team.js:14 from console-settings.js load | nothing | fixed rules text | tests/team.test.js: "team 12: money rules are fixed, and a new workflow starts off, publishes on request and pauses" | works |

### Apply form questions (#apply)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Question label input | owner | POST /admin/settings/save (questions json) | console-settings.js saveQuestions | question label, max 30 questions, 200 chars | "Settings saved." | tests/journeys-admin.test.js: "settings: apply form questions save and the public form reads them; blank ones are refused" | works |
| Required toggle (data-qreq) | owner | same save | saveQuestions | required flag | switch flips, bar shows | tests/journeys-admin.test.js: "settings: apply form questions save ..." | works |
| Delete question (data-qdel) with Undo | owner | same save | saveQuestions soft delete | question hidden from the public form | row removed, Undo link | MISSING (delete path not asserted) | works (by code) |
| Add a question (data-qadd) | owner | same save | saveQuestions | new question | empty row focused | tests/journeys-admin.test.js: "settings: apply form questions save ..." | works |
| Reorder (Alt plus arrow keys, drag and drop) | owner | same save | saveQuestions | order | row moves, bar shows | MISSING | works (by code) |

### Notifications
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Send alerts to (owner_notify_email) | owner | POST /admin/settings/save | console-settings.js save | owner_notify_email | "Settings saved." Hint says alerts do not send until set | tests/team.test.js: "team 11: ..." | works |
| Email me when someone applies (notify_applications) | owner | POST /admin/settings/save | save | notify_applications | "Settings saved." | MISSING | works (by code) |
| Email me when a payout is requested (notify_payouts) | owner | POST /admin/settings/save | save | notify_payouts | "Settings saved." | tests/team.test.js: "team 11: ..." | works |
| Email me when a connection fails (notify_connections) | owner | POST /admin/settings/save | save | notify_connections | "Settings saved." | MISSING | works (by code) |

### GoHighLevel (#ghl)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Registered hook auth select (ghl_registered_auth: require X-GHL-Secret or accept without) | owner | POST /admin/settings/save | console-settings.js save | ghl_registered_auth | "Settings saved." | MISSING (tests/system.test.js sets the key by SQL, not through this form) | works (by code) |
| Send applications, approvals and sign-ups to GoHighLevel (ghl_relays switch) | owner | POST /admin/settings/save | save | funnel_ghl_relays | "Settings saved." | MISSING | works (by code) |

### Page level
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Connect Google sign-in (banner link, shown when Google is not set) | owner | GET /admin/connectors/integrations | console-routes.js:152 | nothing | Connections page | MISSING | works (by code) |
| Discard (data-stx) | owner | none (reloads snapshot) | console-admin.js Settings | unsaved edits dropped | form back to saved values, bar hides | MISSING | works (by code) |
| Save changes (data-stok) | owner | POST /admin/settings/save | console-routes.js:167 | every field above plus questions, one transaction, audit row | "Settings saved." | tests/team.test.js: "team 11: ..." | works |
| Save changes as admin role | admin | POST /admin/settings/save | team.authorize | nothing | 403 error toast after the button showed as usable | tests/team.test.js: "team 6: roles are enforced on the server for every admin route" | misleading (console-controls#9) |
| Owner menu Application questions | owner | GET /admin/settings#apply | console-shell.js:82 | nothing | Settings scrolled to #apply | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |

## Jobs
### Change the apply form
1. (Add a question) . proof: tests/journeys-admin.test.js: "settings: apply form questions save ..."
2. (Required toggle) . proof: same
3. (Save changes) . proof: same
Job proof: ok. Status: works.

### Set where owner alerts go
1. (Send alerts to) . proof: tests/team.test.js: "team 11: ..."
2. (Save changes) . proof: same
Job proof: ok. Status: works.

### Require the GoHighLevel secret on sign-up posts
1. (Registered hook auth select) . proof: MISSING
2. (Save changes) . proof: tests/team.test.js: "team 11: ..."
Job proof: MISSING. Status: works (by code).

### Admin tries to change settings
1. (Save changes as admin role) . proof: tests/team.test.js: "team 6: ..."
Job proof: ok for the 403, nothing proves the UI hides the button. Status: misleading (console-controls#9).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Commission rate and hold text, New partner price | backend/lib/console-settings.js load (commission constants, seatPriceCents) | Yes, same constants as the commission engine (by code) |
| GoHighLevel status line (secret set or not) | console-settings.js load ghl.secretSet | Not checked against Connections GoHighLevel tile |
| Time zone default Australia/Brisbane | console-settings.js load | Console dates are always Brisbane, whatever is saved |

Note: classic Platform settings at /admin/connectors/integrations?view=classic writes the same timezone, owner_notify_email and business_name keys. Two editors for one value. See console-classic.md.
