# Console: Tasks

Purpose: one list of everything waiting on the team, grouped Decide, Pay, Fix, each row with the one action that finishes it.
Who can see it: owner, admin, member, read_only (tasks area, backend/lib/team.js:43 AREA_OF, gate team.authorize called from backend/server.js admin GET). Edit buttons need edit on the target area (applications, creators, tasks).
URL(s): /admin/tasks (backend/lib/console-routes.js:69), classic copy at /admin/tasks?view=classic (engine-views owner('tasks')).

Rows come from backend/lib/console-data.js:72 tasks(). The page is apps/admin-portal/backend/console-views.js:200 tasksPage. Row click and j/k keys are in shared/frontend/console.js:88.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Row click, j and k keys (open the row's pane) | all | none (client) | shared/frontend/console.js:88 | nothing | the right pane shows the action and alternates | MISSING | works (by code) |
| Approve (application row) | owner, admin, member | POST /admin/applications/:id/approve | classic applications handler, backend/server.js admin POST | application approved, creator created, welcome email | back on Tasks with flash, row gone | MISSING (route is tested from Applications, not from this row) | works (by code) |
| Decline (application row) | owner, admin, member | GET /admin/applications/:id | applications detail | nothing until declined there | application detail page | MISSING | works (by code) |
| Open / Review application | all | GET /admin/applications/:id | applications detail | nothing | application detail | MISSING | works (by code) |
| Assign creator (unassigned sale) | owner, admin, member | GET /admin/unattributed | console unattributed page | nothing | Unassigned sales page | MISSING | works (by code) |
| Record as paid (payout request) | owner, admin with record payouts | GET /admin/payouts#pay-request-<id> | payouts page | nothing | payouts page scrolled to the request | MISSING | works, fixed since console-controls#8 (anchor) |
| Review payments / Review held | owner, admin | GET /admin/commissions | commissions page | nothing | commissions review | MISSING | works (by code, new rows in working tree) |
| Resend invite (stuck creator) | owner, admin, member | POST /admin/creators/bulk one=remind:<id> back=/admin/tasks | creators bulk handler | reminder email sent, audit row | back on Tasks with flash | tests/journeys-admin.test.js: "creators: add by the team, bulk ..." | works |
| Open creator (setup stuck, no payout details) | all | GET /admin/creators/:id | creator profile | nothing | creator profile | MISSING | works (by code) |
| Done (workflow task) | owner, admin, member | POST /admin/tasks/:id/done | backend/lib/engine-routes.js:78 to workflows.js:1326 taskAction | task closed | redirect /admin/tasks, flash from results.js:71 | tests/workflow-steps.test.js: "owner console routes show tasks, alert counts, notes, secret status and CSRF protection" | works |
| Approve (workflow approval) | owner, admin, member | POST /admin/tasks/:id/approve | workflows.js:1326 taskAction | run continues on the approved path, unless the wait already passed, then it takes the timed out path | flash says Approved even on the timed out path | tests/workflow-steps.test.js: "approval parks once, approves, rejects, times out, and cannot be skipped" | misleading (console-controls#10) |
| Reject (workflow approval) | owner, admin, member | POST /admin/tasks/:id/reject | workflows.js:1326 taskAction | run takes the rejected path | flash, row gone | tests/workflow-steps.test.js: "approval parks once, approves, rejects, times out, and cannot be skipped" | works |
| Mark read (workflow alert) | owner, admin, member | POST /admin/tasks/:id/read-alert | workflows.js:1357 readAlert | alert marked read | back where pressed, flash | tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened" | works |
| Open (workflow task or alert) | member, read_only | GET /admin/workflows/:id | console-routes.js:142 settingsGet | nothing | 403 for member and read_only, because /admin/workflows is in the settings area | MISSING | broken (console-controls#3) |
| Connect Google sign-in (setup row) | owner | GET /admin/connectors/integrations | console-routes.js:152 | nothing | Connections page | MISSING | works (by code) |

## Jobs
### Decide on a new application
1. (Row click) . proof: MISSING
2. (Approve) . proof: MISSING
Job proof: MISSING. Status: works (by code).

### Approve a workflow approval step
1. (Row click) . proof: MISSING
2. (Approve) . proof: tests/workflow-steps.test.js: "approval parks once, approves, rejects, times out, and cannot be skipped"
Job proof: function level only, no route test of the flash. Status: misleading (console-controls#10).

### Chase a creator stuck in setup
1. (Row click) . proof: MISSING
2. (Resend invite) . proof: tests/journeys-admin.test.js: "creators: add by the team, bulk ..."
Job proof: ok. Status: works.

### Clear a workflow alert
1. (Mark read) . proof: tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, only to our own pages, and says what happened"
Job proof: ok. Status: works.

### Member follows a workflow task to its workflow
1. (Open) . proof: MISSING
Job proof: MISSING. Status: broken (console-controls#3).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Tasks badge and group counts | backend/lib/console-data.js:72 tasks() | Yes. tests/console.test.js: "the Tasks badge is the same number on every page and matches \"See all N\"", and the parity page tasks screen (console-pages.js:273) |
| Workflow alert rows | workflows.js:1348 ownerAttention | Yes, alerts already covered by a task are left out (tests/console.test.js: "Tasks leaves out a workflow alert about someone who already has a task there") |

Note: Home now calls tasks() with quiet true, but GET /admin/tasks still calls it without quiet, so each page load can write audit rows (console-controls#23, partly fixed).
