# Console: Workflows

Purpose: list, build, test and switch on automations (welcome a creator, sale alerts, no-show follow up and so on), in a simple console builder and a full React builder.
Who can see it: owner edits. /admin/workflows is not in AREA_OF, so it is in the settings area: admin views only, member and read_only get 403 (backend/lib/team.js:43, tests/team.test.js: "team 12: ..." checks member 403). The full builder JSON API is owner only (workflow-builder.js, tests/engine-journey.js: "workflow builder: page, JSON API, saving through validate, publishing and owner-only access").
URL(s): /admin/workflows (console-routes.js:153 CW.listPage), /admin/workflows/:id, /rule-sale, /rule-hold (console-routes.js:158 CW.builderPage), full builder /admin/workflows?view=classic and /admin/workflows?id=N (apps/admin-portal/backend/workflow-builder.js), JSON API /admin/workflows/api. Console POSTs: apps/admin-portal/backend/console-workflows.js:128 post (new at :134, save/toggle/test/rename at :154). Console script: shared/frontend/console-admin.js Workflows block (about L217 to L376). React source: apps/admin-portal/frontend/workflows/src (List.jsx, Builder.jsx, forms.jsx). Step types and triggers: backend/lib/workflows.js STEPS and TRIGGERS.

## Controls

### Console list
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Actions, Full builder | owner, admin | GET /admin/workflows?view=classic | workflow-builder.js | nothing | React list | tests/engine-journey.js: "workflow builder: page, JSON API, ..." | works |
| New workflow (#wfNew) | owner | none (opens #wfTpl) | console-admin.js | nothing | 6 templates | MISSING | works (by code) |
| Template pick (data-tpl) | owner | POST /admin/workflows/new (json) | console-workflows.js:134 | workflow created off | goes to the new builder | tests/team.test.js: "team 12: money rules are fixed, and a new workflow starts off, publishes on request and pauses" | works |
| Row click (data-href) | owner, admin | GET /admin/workflows/:id | console-routes.js:158 | nothing | builder | MISSING | works (by code) |
| On/off switch (data-wfsw), with confirm when it sends, and Undo | owner | POST /admin/workflows/:id/toggle (json) | console-workflows.js:164 | off pauses. On from paused resumes the old published version and leaves the draft unpublished | switch on, but saved draft edits are not live and the builder no longer shows Publish changes | tests/team.test.js: "team 12: ..." | misleading (console-controls#2) |
| Fixed money rules (rule-sale, rule-hold, switches disabled) | owner, admin | GET /admin/workflows/rule-sale, /rule-hold | console-workflows.js:88 fixedPage | nothing | read only rule page | tests/team.test.js: "team 13: every page in the Settings area renders for the owner..." | works |

### Console builder
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Add step (data-wfadd, data-wfpick) | owner | POST /admin/workflows/:id/save (json, 600 ms autosave) | console-workflows.js:154 | draft def | new node, errors list | tests/team.test.js: "team 12: ..." | works |
| Node select (data-wfn), Escape clears | owner, admin | none | console-admin.js | nothing | side form for the step | n/a | works |
| Trigger select (data-wft, clears filters) | owner | POST /save (autosave) | console-workflows.js:154 | draft trigger | trigger node text | tests/team.test.js: "team 12: ..." | works |
| Step fields (data-wff: name, amount, unit, template_id, text, email, topic, tag) | owner | POST /save (autosave) | console-workflows.js:154 | draft step config | node updates, errors shown | tests/team.test.js: "team 12: ..." | works |
| Message subject and body (data-wfm) | owner | POST /admin/workflows/message (json, autosave) | console-workflows.js post message | edits the shared mail template row, live at once for every workflow that uses it, even when this workflow is a draft | saved quietly | tests/team.test.js: "team 12: ..." | misleading (console-controls#12) |
| Merge tag buttons (data-wftag) | owner | none (inserts text) | console-admin.js | field text | tag in the field, then autosave | MISSING | works (by code) |
| Delete step (data-wfdel) with Undo | owner | POST /save | console-workflows.js:154 | draft step removed | node gone, Undo | MISSING | works (by code) |
| Publish changes (data-wfpub) | owner | POST /admin/workflows/:id/toggle on, publish, confirm | console-workflows.js:164 wf.publish | draft becomes the live version | "Changes are live." Button only shows when status is published, and the script never updates status after the switch, so after a resume it can stay hidden | tests/team.test.js: "team 12: ..." | misleading (console-controls#2) |
| Test run (data-wftest) | owner | POST /admin/workflows/:id/test (json) | console-workflows.js:154 wf.simulate | nothing sent, a dry run on the newest contact | trail animates, "Nothing was sent." or "There is no one to test with yet" | MISSING | works (by code) |
| Tabs Flow / History (data-wftab) | owner, admin | none | console-admin.js | nothing | run history list | MISSING | works (by code, history list uses an inline style, console-controls#19) |
| Open the full builder (for step types the console cannot edit) | owner | GET /admin/workflows?id=N&view=classic | workflow-builder.js | nothing | React builder | MISSING | works (by code) |
| Rename | owner | POST /admin/workflows/:id/rename | console-workflows.js:163 | name | no control calls this route | MISSING | unwired (console-controls#25) |

### Full builder list (React)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Search, folder select, status segments (All, Published, Draft, Paused, Archived) | owner | GET /admin/workflows/api | workflow-builder.js | nothing | filtered list | MISSING | works (by code) |
| New workflow dialog (name, folder, Create) | owner | POST /admin/workflows/api {name, folder} | workflow-builder.js | workflow created | opens builder | tests/engine-journey.js: "workflow builder: page, JSON API, ..." | works |
| Copy | owner | POST /admin/workflows/api {name, from} | workflow-builder.js | copy created | copy in list | tests/engine-journey.js: "workflow builder: ..." | works |
| Move (folder dialog) | owner | POST /admin/workflows/api/:id action folder | workflow-builder.js | folder | row moves | tests/engine-journey.js: "workflow builder: ..." | works |
| Pause | owner | POST /api/:id action pause | workflow-builder.js | paused | status Paused | tests/engine-journey.js: "workflow builder: ..." | works |
| Resume | owner | POST /api/:id action resume | workflow-builder.js | published again | status Published | MISSING | works (by code) |
| Archive (confirm, not for system workflows) | owner | POST /api/:id action archive | workflow-builder.js | archived | status Archived | tests/engine-journey.js: "workflow builder: ..." | works |

### Full builder (React)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Name input (900 ms autosave) | owner | POST /api/:id action save {name} | workflow-builder.js | name | title updates | tests/engine-journey.js: "workflow builder: ..." | works |
| Undo, Redo, Cmd or Ctrl Z | owner | POST save | Builder.jsx | draft def | previous snapshot | tests/workflow-builder.test.js: "builder model: insert, branch, move, duplicate, remove and undo snapshots stay valid" | works |
| Pause / Resume buttons | owner | POST /api/:id pause or resume | workflow-builder.js | status | status chip | tests/engine-journey.js: "workflow builder: ..." (pause only) | works |
| Publish (confirm dialog when it sends) | owner | POST /api/:id action publish confirm | workflow-builder.js | live version pinned, refused while errors remain | version number, changed false | tests/engine-journey.js: "workflow builder: ..." | works |
| Tabs Build, Settings, Test, History, Versions | owner | GET /api/:id | workflow-builder.js | nothing | tab | MISSING | works (by code) |
| Canvas zoom minus, plus, Fit, drag to pan | owner | none | Builder.jsx | nothing | view moves | n/a | works |
| Add step (+ then Picker sheet with search) | owner | POST save | Builder.jsx | step inserted | new node | tests/workflow-builder.test.js: "builder model: ..." | works |
| Step form (name, per type config, note) | owner | POST save | forms.jsx StepForm | step config, validated per step | errors per step | tests/engine-journey.js: "workflow builder: ..." | works |
| If/else branches add, remove, rules; split paths add, remove, percent | owner | POST save | forms.jsx StepForm | branches | canvas lanes | tests/workflow-builder.test.js: "builder model: ..." | works |
| Delete step, Delete this and everything after | owner | POST save | forms.jsx | steps removed | nodes gone | tests/workflow-builder.test.js: "builder jump and approval pointers stay in sync when copying and deleting steps" | works |
| Node tools Move, Duplicate, Delete, paste | owner | POST save | Builder.jsx | steps moved or copied | canvas updates | tests/workflow-builder.test.js: "builder model: ..." | works |
| Trigger form (trigger, filters creator, workshop, first only, action, text, Save trigger) | owner | POST save | forms.jsx TriggerForm | trigger | trigger node | MISSING | works (by code) |
| Settings tab (re-enter, stop on response, daily cap, send window hours and weekdays, goal event, notes) | owner | POST save | forms.jsx SettingsTab | settings | saved | MISSING | works (by code) |
| Test tab (contact number, Run test) | owner | POST /api/:id action test | workflow-builder.js | nothing sent | simulated path | tests/workflow-steps.test.js: "every step type: ... history and the Test tab" | works |
| History filter and run detail: Skip the wait, Remove from workflow | owner | POST /admin/workflows/api/runs/:id stop or skip | workflow-builder.js | run moved on or stopped | run detail refreshes | MISSING | works (by code) |
| Versions: Copy to draft | owner | POST save with that version's def | Builder.jsx | draft replaced | Build tab | MISSING | works (by code) |
| Touch screens | owner | none | Builder.jsx | nothing | read only canvas | n/a | works |

### Classic engine form (engine-views owner('workflows'))
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Classic form page (create, append step, save, publish, pause, resume) | owner | GET /admin/workflows?view=classic | engine-views owner('workflows') | nothing | never shown, workflow-builder.js answers every GET first with the React page | tests/engine-journey.js: "owner publishes block and uploaded pages, ..." (POSTs only, not the page) | unwired (new) |
| Classic save POST | owner | POST /admin/workflows/:id/save (form) | console-workflows.js:154 catches it before engine-routes | form trigger field ignored, JSON returned to a form post | raw JSON instead of a redirect | MISSING | broken (new) |

## Jobs
### Start a welcome workflow from a template
1. (New workflow) . proof: MISSING
2. (Template pick) . proof: tests/team.test.js: "team 12: ..."
3. (Message subject and body) . proof: tests/team.test.js: "team 12: ..."
4. (On/off switch) . proof: tests/team.test.js: "team 12: ..."
Job proof: ok. Status: misleading (console-controls#12, the message edit is live before the workflow is on).

### Edit a live workflow, pause it, then turn it back on
1. (Step fields) . proof: tests/team.test.js: "team 12: ..."
2. (On/off switch) off . proof: same
3. (On/off switch) on . proof: same
4. (Publish changes) . proof: same
Job proof: ok for each route, nothing proves step 4 is visible after step 3. Status: misleading (console-controls#2).

### Build a branching workflow in the full builder and publish it
1. (New workflow dialog) . proof: tests/engine-journey.js: "workflow builder: ..."
2. (Add step) . proof: tests/workflow-builder.test.js: "builder model: ..."
3. (If/else branches) . proof: same
4. (Publish) . proof: tests/engine-journey.js: "workflow builder: ..."
Job proof: ok. Status: works.

### Dry run a workflow
1. (Test run) . proof: MISSING
Job proof: MISSING. Status: works (by code).

### Unstick one person in a run
1. (History filter and run detail) . proof: MISSING
Job proof: MISSING. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Status per workflow (Published, Draft, Paused, Archived) | backend/lib/workflows.js via CW.listPage and /admin/workflows/api | Console list and React list read the same rows (by code). The console builder's own W.status goes stale after a toggle (console-controls#2) |
| Run counts per step (passed, waiting) | /admin/workflows/api/:id counts | tests/engine-journey.js: "owner publishes block and uploaded pages, ..." asserts passed at least 1 |
| Run history | console-workflows.js runList and api runs | Not compared |

Note: the served bundle builder.js was last committed before the newest commit to frontend/workflows/src (forms.jsx, parts.jsx), so the React builder in use may lag its source. Not verified by building.
