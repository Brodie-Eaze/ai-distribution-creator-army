# AMALA workflow builder: how it works and what to reuse

Read only review of `~/amala-platform` (main checkout as found on 12 Dec 2026). No customer data was opened. `~/amala-ops` has no workflow builder: it has Next.js cron routes behind a bearer secret (`apps/dashboard/src/lib/cron-auth.ts`, `apps/dashboard/src/app/api/cron/*`) and an allocation rules editor. Neither is a trigger and action engine, so everything below comes from amala-platform.

## Files

| File | Lines | What it is |
|---|---|---|
| `lib/workflows.mjs` | 674 | The whole engine: trigger and step registries, validation, storage, enrol, emit, runner, scan, inbound webhook, test run, staff actions, seeding |
| `lib/workflow-seeds.mjs` | 186 | 43 built-in workflows written as data with small helper functions |
| `lib/automation.mjs` | 261 | The outbox, the 8am to 7pm send window, message templates. Workflows queue messages here, they never send directly |
| `lib/claudework.mjs` | | The Claude steps (contradictions, lodgement prep, drafts). AMALA specific |
| `lib/db.mjs` lines 83 to 94, 153 to 155, 355 to 378 | | Tables, the event bus (`bus`, `wfEvent`), and the `hits` rate counter |
| `lib/portal/api.mjs` lines 1990 to 2025 | | Staff API for list, create, save, publish, pause, test, runs, approvals |
| `server.mjs` lines 739 to 742, 1105 to 1107 | | Inbound signed webhook route, start, tick every minute, scan every 15 minutes |
| `portal-ui/src/routes/workflows/model.ts` | 85 | Framework free graph edits for the canvas (insert, remove, move, duplicate, lanes) |
| `portal-ui/src/routes/workflows/Builder.tsx` | 277 | React canvas, step panel, settings, test, history, versions tabs |
| `portal-ui/src/routes/Workflows.tsx` | 106 | List with folders, search, status filter, approvals queue |
| `portal-ui/src/routes/workflows/parts.tsx` | 70 | Step icons and one line summaries |
| `docs/WORKFLOWS.md` | 284 | Spec and current state. `docs/AUTOMATION_MAP.md` maps every deal step |
| `test/workflows.test.mjs`, `test/workflow-builds.test.mjs`, `test/workflow-wiring.test.mjs` | 619 | Engine, seed and wiring tests |

## Architecture

One module, no queue service, no worker process. It runs inside the web server.

1. Something happens in the app. Code calls `db.wfEvent(type, appId, data)` (`lib/db.mjs:155`), which emits on an in-process `EventEmitter`. A status change is turned into `stage_changed`, `closed`, `docs_all_in`, `lmg_submitted` and `app_submitted` in `start()` (`lib/workflows.mjs:662`).
2. `emit()` (`lib/workflows.mjs:326`) does three things for that client: wakes runs parked on `wait_reply` or `wait_event`, stops runs whose settings say stop on reply or on close, and enrols the client into every published workflow whose trigger type and filters match.
3. `tick()` (`:524`) is called after an emit and every minute by `setInterval`. It claims due runs and calls `advance()`.
4. `scan()` (`:554`) runs every 15 minutes for triggers no event announces: no activity, schedule, task due, date reached, term ending. A `hits` key stops one file entering the same workflow more than once in 20 hours from a scan.
5. `inbound()` (`:573`) takes HMAC signed calls from outside systems and emits `inbound`.
6. `fire()` (`:548`) lets old hard coded automations route through workflows and get the send result back, so a paused workflow means nothing goes.

Messages never leave from the engine. Send steps call `db.queue()` with a send time from `nextSend()` (`:233`), and the outbox in `lib/automation.mjs` applies opt outs, the send window and at most once delivery.

## Data model

Four tables, SQLite via `node:sqlite` (`lib/db.mjs:83`):

```sql
workflows(id TEXT PK, name, folder, status, draft TEXT /*json def*/, version INT DEFAULT 0, created, updated, by, sys TEXT /*built-in key*/)
workflow_versions(workflow_id, version, def TEXT /*json*/, at, by, PRIMARY KEY(workflow_id, version))
workflow_runs(id TEXT PK, workflow_id, version, app_id, status, step, wake_at INT, waiting TEXT, ctx BLOB /*sealed json*/, started, updated, ended, why)
  INDEX (status, wake_at), INDEX (app_id, status)
workflow_log(run_id, ts, step, name, outcome, detail BLOB /*sealed*/, sent INT, app_id)  INDEX (run_id, ts)
```

- `status` on a workflow: `draft`, `published`, `paused`, `archived`. A run: `waiting`, `running`, `approval`, `done`, `stopped`, `failed`.
- The editable draft lives on the `workflows` row. Publishing validates it and copies it into `workflow_versions`. A run is pinned to the version it started on, so editing never changes the path of someone already inside.
- `ctx` holds run state: `startedAt`, `via`, trigger data, which waits have fired, Claude label, draft text, approved text, failure note. It is encrypted at rest (`sealJson`) because it can hold client words. `detail` in the log is sealed for the same reason.
- `sys` marks a built-in. A built-in nobody on staff has saved is rewritten from the seed file on every start; the first staff save makes it theirs (`seedSystem`, `:647`).

The definition (`portal-ui/src/routes/workflows/model.ts:2`):

```ts
Def     = { triggers: Trigger[]; settings: {...}; start: string | null; steps: Record<string, Step> }
Trigger = { type: string; filters: Record<string, any> }
Step    = { id; type; name?; note?; config; next?; elseNext?; timeoutNext?; rejectNext?; branches?: Branch[]; paths?: Path[]; when?: When }
Branch  = { id; label; when: When; next? }      Path = { id; label; pct; next? }
When    = { match: 'all' | 'any'; rules: { field; op; value? }[] }
```

A graph stored as a map of steps with pointer fields, not a nested tree. Branching steps use different slots: If/Else uses `branches[].next` and `elseNext`, Split uses `paths[].next`, Wait for reply and Wait for event use `next` and `timeoutNext`, Approval uses `next` and `rejectNext`.

Settings defaults (`:150`): send hours 8 to 19, all days, `stopOnReply`, `reenter`, `reenterDays`, `dailyCap` 2 (max 5), `stopOnClose`, plus `parallel`, `pauseOnReply` (days) and `goal` (a `When`).

## Trigger registry

`TRIGGERS` (`lib/workflows.mjs:28`). Each entry is `{ group, label, fields: [{ key, label, kind, required?, options? }], allowClosed? }`. `options` is either inline pairs or a name (`stages`, `staff`, `products`, `docTypes`, `weekdays`) that the API fills in (`lib/portal/api.mjs:1993`). The screen builds its forms from this, so adding a trigger is one line plus one `wfEvent` call where it happens.

Groups and examples: Enquiry (new enquiry, mobile verified), Application (submitted, field changed, quote sent), Documents (uploaded, rejected, all in), Pipeline (stage changed with from and to, owner changed, tag added or removed), Conversation (client replied with channel and words, opted out, call missed, call logged), Lender, Lifecycle (closed, term ending), Time (no activity for N days, date reached, schedule by hour and weekday), Team (task due), Outside (signed inbound webhook), and about 17 Built in triggers that only exist to carry the old hard coded automations.

Filters are matched by a `FILTER` table (`:316`). A filter key nothing understands never matches, so a typo can't enrol everyone (`:323`).

## Step registry

`STEPS` (`:81`), same shape plus `sends`, `ai`, `terminal`, `allowClosed`.

| Group | Steps |
|---|---|
| Logic | `if_else`, `wait` (amount and unit, or a date, then snap to an hour or weekday), `wait_reply`, `wait_event`, `goal`, `split` (stable hash of run id), `goto`, `add_workflow`, `remove_workflow`, `pause_chase`, `drip` (batch per hours), `end` |
| Client | `send_text`, `send_email`, `doc_request`, `app_link`, `sign_link`, `review_request` |
| Team | `task`, `note`, `notify` (email, no client details), `call_reminder`, `approval` |
| File | `move_stage` (only to safe stages), `assign` (incl. round robin), `tag`, `snooze`, `update_field` (only follow up date), `lender_check`, `mark_no_reply`, `flag_proceed` |
| Built in | `send_template`, `signed_email`, `team_email`, `confirm_email`, `partner_update`, `morning_brief` |
| Claude | `claude_sort`, `claude_draft`, `claude_summary`, `claude_pull`, plus seven file checks |
| Connect | `webhook` (named allow list from env, HMAC signed, chosen fields only), `slack` |

Conditions for If/Else and goals (`CONDITIONS`, `:143`) are a flat fact sheet built by `factsOf(app, ctx, now)` (`:212`): stage, product, amount, tags, owner, signed, submitted, docs owed, replied since start, days since contact, called, weekday, hour, Claude label and more. Operators (`OPS`, `:148`): is, is not, more than, less than, contains, has a value, is empty. `rule()` and `matches()` (`:217` to `:228`) are 12 lines.

Templating is `{{first}}`, `{{amount}}`, `{{draft}}`, `{{stage}}` via one regex (`fill`, `:230`).

## Validation before publish

`validate(def)` (`:170`) returns `[{ step, msg }]` and blocks publish. Checks worth keeping:

- a trigger and a first step exist; required fields are filled
- every pointer leads to a real step; every step is reachable from the start
- a loop without a Wait, Wait for reply, Wait for event or Approval in it is refused
- Split adds up to 100; If/Else branches each have a rule
- a webhook name is on the env allow list; Slack is connected
- links in messages only go to the own domain (`foreignLink`)
- a Claude draft must go to an Approval step before any send; a Claude label cannot pick what a client is sent without an Approval in between
- assignees and notify targets must be on the team

`cleanDef()` (`:158`) also rejects malformed saves (step ids must match `^[\w-]{1,40}$` and not be `__proto__`; registries use `__proto__: null`).

## Runner

`advance(run, now, fx)` (`:477`) loops up to 60 steps:

- Re-reads the client each step. Stops the run if the client is gone, or the file closed and the workflow says stop on close.
- Caps: per client sends per day (`dailyCap`, counted from `workflow_log.sent`) and a global hourly send cap (`WF_SENDS_HOURLY`, default 60) across every editable workflow. A held step parks until the next morning or 15 minutes.
- Control steps (`wait`, `wait_reply`, `wait_event`, `approval`, `drip`, `if_else`, `split`, `goto`, `goal`, `end`) are handled inline. A wait sets `status='waiting'` and `wake_at`, marks itself in `ctx.waited`, and on wake moves on.
- Action steps: the run pointer moves to `next` first, then the action runs (`:503`). A crash can drop a step but never sends twice.
- After the action it re-reads the run. If a person or another event changed it meanwhile, theirs wins and the loop stops (`:507`).
- A failed action is logged and audited, the run carries on, and it ends as Failed rather than Finished (`:509`, `finish` at `:302`).

`perform`/`performStep` (`:398`) is one `switch` over step type. It never touches the world directly: it calls an `fx` object (`live`, `:381`) with `queue`, `patch`, `status`, `owner`, `ask`, `post`, `mail`. The test run passes a fake `fx` (`:585`), so Test walks the real definition against a real client and touches nothing.

`tick()`/`pass()` (`:524`): a single in-process lock, a reaper that resets runs stuck in `running` for 5 minutes, then `SELECT ... WHERE status='waiting' AND wake_at<=? ORDER BY wake_at LIMIT 200`, and each run is claimed with `UPDATE ... SET status='running' WHERE id=? AND status='waiting'` (checks `changes`). Paused workflows push their runs 15 minutes out; archived ones stop them.

Enrolment (`enrol`, `:306`): no second active run per client unless `parallel`; re-entry only if `reenter` and outside `reenterDays`. Goals are checked after every emit (`checkGoal`, `:354`): a workflow level goal ends the run, a Goal step jumps the run to that step.

Staff actions (`:605` to `:626`): runs per workflow, run detail with the log, runs per client, what is being chased on a client, approvals queue, stop, skip a wait, approve or reject (approve can edit the draft text, which becomes `{{draft}}`).

## UI

React, Tailwind, TanStack Query, lucide icons. The canvas is not a node editor library: it is recursive components (`Chain`, `After`, `Lanes`, `Node`) that draw the graph top to bottom with a plus button on every connector (`Builder.tsx` around line 80). Laned steps draw their exits side by side. Zoom by CSS scale with a fit button, pan by scrolling. Move and copy work by putting a step on a clipboard and clicking a plus. Undo and redo are two arrays of whole definitions, because every edit in `model.ts` returns a new `Def`. Saving is debounced 900 ms to `POST /workflows/:id {action:'save'}`, which returns validation errors shown on the nodes. Each node shows "here" and "passed" counts from `stepCounts()`. Tabs: Build, Settings, Test, History, Versions. Under a coarse pointer or narrow screen the canvas is read only.

API (`lib/portal/api.mjs:1994` on): `GET /workflows` returns the list, approvals and the whole catalogue (triggers, steps, conditions, ops, settings, option lists). `POST /workflows` creates or copies. `GET|POST /workflows/:id` with `action` of save, folder, publish, pause, resume, archive, delete, test. `GET|POST /workflows/runs/:id` with stop, skip, approve, reject. Publishing anything that messages clients needs the owner level `publish` permission.

## What to reuse in creator-portal-build

Target: Node 22, plain `server.js`, `pg` only, numbered SQL migrations in `db/migrations/`, vanilla JS front end (`apps.js`, `ui.js`, `system.js`), `DATA_KEY` AES-GCM already in place.

| Take | How | Effort |
|---|---|---|
| Definition shape (`Def`, `Step`, `When`, slot pointers) | Copy the types from `model.ts` as JSDoc. Store as `jsonb` | Small |
| `TRIGGERS`/`STEPS` registry pattern with field metadata | Copy the pattern, write creator triggers (applied, approved, workshop registered, attended, paid via Stripe, posted content, reward earned, no activity, schedule) and a short step list | Small |
| `validate()` and `cleanDef()` | Port almost as is. Drop the AMALA rules (Claude draft, safe stages, foreign link can stay with the own domain) | Small |
| `rule()`, `matches()`, `OPS`, `fill()`, `nextOfWait()`, `bucket()`/`pickPath()` | Pure functions, copy verbatim. Change `BNE` to the right zone (see risks) | Trivial |
| Four tables | Same columns as `jsonb`/`bigint`/`timestamptz` in a new migration (`010-workflows.sql`). Seal `ctx` and log `detail` with the existing `DATA_KEY` helper | Small |
| Runner (`advance`, pointer first, read back after action, failed but continue, caps) | Port. Make functions `async` for `pg`. Claim with `UPDATE workflow_runs SET status='running' WHERE id IN (SELECT id FROM workflow_runs WHERE status='waiting' AND wake_at<=now() ORDER BY wake_at LIMIT 200 FOR UPDATE SKIP LOCKED) RETURNING *` so two instances can't double run | Medium |
| `fx` injection and `simulate()` | Port. It is what makes Test safe and makes unit tests easy | Small |
| `emit()` + in-process bus + `setInterval` tick and scan | Port. Call `emit` where the server already handles applications, GHL attendance, Stripe webhooks | Small |
| Signed inbound webhook (`inbound`, `signHook`, timestamp window, one use per signature) | Port. Fits the existing `GHL_INBOUND_SECRET` and `/hooks/*` | Small |
| Versions, run pinning, built-in seeds that staff can take over | Port `publish`, `defAt`, `seedSystem` | Small |
| Canvas graph edits (`model.ts`) | Framework free TypeScript: strip types and use as is in vanilla JS | Small |
| Canvas rendering (`Builder.tsx`) | Not reusable directly (React plus Tailwind). Rewrite the recursive Chain/Lanes render as plain DOM functions in the creator army visual language. Undo/redo and debounced save carry over unchanged | Medium |
| Outbox and send window (`lib/automation.mjs`) | Do not copy. It is tied to AMALA templates and Twilio. Send steps in creator-portal should fire the existing GHL webhooks or an email sender, behind the same queue then send rule | Skip |
| Claude steps, lender check, partner update, morning brief, `autopilot` | AMALA only | Skip |

Smallest useful port: tables, registries with about 8 triggers and 10 steps (wait, wait for event, if/else, end, send email via GHL hook, webhook out, tag, task or note, notify admin, add to workflow), `validate`, `enrol`, `emit`, `tick`, `simulate`, and a list plus canvas page. That is roughly 400 lines of server code and one migration.

## Risks and things to change on the way

- Time zone is hard coded as Brisbane UTC+10 with no daylight saving (`BNE`). Creator Army is US facing, so use `Intl` with a zone setting instead of a fixed offset.
- `tick` relies on one process. On Railway with more than one replica, switch to `FOR UPDATE SKIP LOCKED` (above) or a Postgres advisory lock, which the migration runner already uses.
- `scan()` loads every file every 15 minutes (`SELECT id FROM apps`). Fine at AMALA scale, but in Postgres push the time conditions into SQL.
- `roundRobin` keeps its counter in memory and resets on restart.
- The engine is synchronous SQLite inside async code. Every `sql.prepare().get()` becomes an `await pool.query()`, which opens race windows the SQLite version did not have. Keep the claim by status update and the read back after each action.
- `fire()` and the `results` map exist only to bridge AMALA's older automations. Not needed in a new build.
