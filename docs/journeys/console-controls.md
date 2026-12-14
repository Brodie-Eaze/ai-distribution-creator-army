# Console controls audit

Branch wire-engines, 14 Dec 2026. Read only: no code changed, nothing submitted on demo. Sources are the server views, `shared/frontend/console.js`, `shared/frontend/console-admin.js`, the route files and a SELECT-only snapshot of the demo database. Sections already covered in `docs/journeys/admin.md` are not repeated.

Rank: **broken** means the control does not do what it says. **misleading** means it works but the label or result text is wrong. **polish** means small.
Status: **CONFIRMED** means read in code (and on demo data where noted). **SUSPECTED** means the code points there but it was not run.

## How every console POST is guarded

`backend/server.js:322` runs on every POST under `/admin/`: it requires a principal (401 otherwise), checks CSRF against the session cookie, then calls `team.authorize`. Unknown paths fall into the `settings` area. That means a missing AREA_OF entry fails closed, but it can also lock members out of things they can see. No control found that skips CSRF or role checks. The findings below are about labels, results and reach.

## Findings

### Broken

1. **Mobile payout request sends no owner email.** In the app, open Earnings and tap Request payout. `POST /api/m/v1/payouts/request` records the request (`backend/lib/mobile-api.js:124`) but never calls `team.notify(system, 'payouts', ...)`. The web hub path does (`backend/server.js:533`). Settings promises a payouts alert (`backend/lib/console-settings.js` NOTIFY list). CONFIRMED.

2. **Workflow builder can leave edits unpublished while the switch says On.** Open a draft workflow, turn its switch On (this publishes), then edit a step. `dirtyPub` starts false at load (`shared/frontend/console-admin.js:247`) and the toggle handler never updates `W.status` (`console-admin.js:226-227`), so no "Publish changes" button appears. The edits autosave to `draft` only. After a reload, a paused workflow toggled back on resumes the old version without publishing (`apps/admin-portal/backend/console-workflows.js:164-165`). The owner sees On and believes the edits are live. CONFIRMED in code. Demo has 1 published workflow whose draft matches its version, so no live case today.

3. **Members get 403 on the Open link of workflow tasks and alerts.** Sign in as a member, go to Tasks, click Open on a workflow approval or an alert. The link goes to `/admin/workflows/:id` or `/admin/workflows` (`backend/lib/console-data.js` tasks()), which sits in the settings area. Members have no settings view, so `team.authorize` throws 403. The approve/reject buttons on the same row work. Demo has 3 open tasks, 1 approval and 2 unread alerts, plus an active member. CONFIRMED in code.

### Misleading

4. **Settings, Program name: "Creators see this in the app."** (`apps/admin-portal/backend/console-team.js:25`). The value is only read by staff invite pages (`team.programName`). The hub and mobile app do not show it. CONFIRMED.

5. **Settings, Time zone: "Workshops and payouts follow it."** (`console-team.js:26`). The console renders every date in a hard-coded `Australia/Brisbane` (`apps/admin-portal/backend/console-shell.js:8`), and so does the hub invite text. The setting is read only by workflows, funnels and quiet hours. CONFIRMED.

6. **Settings, Interview booking link: "Sent to every applicant."** (`console-team.js:28`). Nothing sends it. It only fills a mailto button on application detail (`apps/admin-portal/backend/console-applications.js`, Actions menu and the sh-link sheet). CONFIRMED.

7. **Connections: Create token, Test and Fetch now drop you into the old classic page.** In Connections, open Claude MCP and press Create token, or press Test on a connector. `POST /admin/mcp-tokens/issue`, `/admin/connectors/:id/test`, `/fetch` and `/tokens/issue` render `contentViews.connectors` without the console frame (`backend/server.js:370-388`). The token is shown, but on a different looking page with no sidebar. CONFIRMED.

8. **Flash text says "moved to History", the tab is called Paid.** Mark a payout paid. The line is "Payout marked paid. It moved to History." / "Marked paid. The commissions moved to History." (`backend/lib/results.js`). The payouts tab is named Paid (`apps/admin-portal/backend/console-views-more.js:90-117`). CONFIRMED.

9. **Admin role sees edit controls that all fail.** Sign in as a staff admin, open Settings, Team, Connections or Workflows. Forms and switches render, but admin has view only on settings, so every save returns 403 "Your role does not allow that." The pages do not hide or disable the controls for this role (`console-team.js`, `console-workflows.js`, `apps-views.js`). Demo has an active admin. CONFIRMED.

10. **Tasks Approve says "Approved." when the run had already moved on.** `taskAction` returns 409 for approve/reject on a run that is no longer waiting, but a done on an already done task returns quietly and the generic line still shows (`backend/lib/workflows.js` taskAction, `results.js`). SUSPECTED for the approve-after-timeout path; the 409 branch was read but not run.

11. **Payouts Export CSV ignores the tab.** On the Paid tab, Actions, Export CSV downloads pending payouts only (`/admin/payouts.csv`, `backend/server.js:711-712`). CONFIRMED.

12. **Editing a message in the builder edits the shared template.** In a workflow step, edit the message text. `POST .../message` writes to `message_templates`, which other workflows also use (`console-workflows.js` post 'message'). The builder does not say so. CONFIRMED.

13. **Payouts confirm: a failure partway gives no list of what was recorded.** Select several rows, confirm. The sheet posts each one in turn (`shared/frontend/console.js:136`). If row 3 fails, a generic error shows; rows 1 and 2 are already marked paid and the sheet does not say so. CONFIRMED in code.

### Polish

14. Bell: every row links to `/admin`, not to the thing it mentions (`console-shell.js`). CONFIRMED.
15. Home: the "Recent activity" header link is labelled Payouts (`apps/admin-portal/backend/console-views.js:40-84`). CONFIRMED.
16. Payouts anchors `pay-<id>` use the request id on request rows and the creator id on payable rows (`console-views-more.js` payRow), so a task link `#pay-2` can match a creator row with id 2. On demo, request 2 and creator 2 both exist; creator 2 has no payable lines today, so no clash yet. SUSPECTED latent.
17. `#pay-<id>` preselects the row but does not open the sheet (`console.js`). CONFIRMED.
18. The generic `[data-conf]` handler hides every `[data-confirm]` element, which includes payout checkboxes (`console.js`). SUSPECTED visual side effect.
19. Workflow run list uses an inline `style="display:block"`; CSP has no unsafe-inline, so it is ignored (`console-workflows.js` runList). CONFIRMED.
20. My profile stores job title, signature and profile time zone; nothing reads them (`console-team.js`). CONFIRMED.
21. Search palette returns campaign and account rows to staff who may get 403 on them (`backend/server.js:647`). CONFIRMED.
22. Search pill reads "Search or jump to..." with no ⌘K hint; ⌘K and Ctrl-K do work (`console.js:38`). CONFIRMED.
23. Every Home view writes "owner tasks view" and "owner alerts view" audit rows (`console-data.js` home calls tasks non-quiet). Demo logged 52 and 53 such rows in the last 24 hours. CONFIRMED.
24. Connectors flash lines use `(\w+)`, so hyphenated ids such as `claude-mcp` get no flash line on save or enable (`results.js`). CONFIRMED.
25. Workflow rename route exists with no UI caller (`console-workflows.js` post 'rename'). CONFIRMED.
26. The parity page has no link in the console sidebar or Settings; it is reachable from the classic nav (`apps/admin-portal/backend/admin-views.js:14`) or by URL. CONFIRMED.
27. Mobile: `posts/[kind]/[id].tsx` with kind `review` calls `GET /posts/review/:id`, which has no route in `backend/lib/mobile-api.js`, so it 404s. `deeplinks.ts:53` accepts the link but no notification emits it. SUSPECTED dead screen.

## Checked and working

- Sign out: POST `/admin/logout` with CSRF clears both `ca_admin` and `ca_staff` (`backend/server.js:325`).
- Sidebar: every NAV link resolves. Badges are pending applications on Creators, requested payouts on Payouts, task count on Tasks (`console-shell.js`).
- Preview: GET `/admin/preview` lists active creators, 404s an unknown id, mints a signed preview token, writes an audit row and frames `/app/?preview=` and `/hub/_preview` (`backend/server.js:629-637`). Preview is in the creators area, so members can open it.
- Parity page: 12 screen switches (`backend/engine/attribution/screens.js` SCREENS), each POSTs `/admin/attribution/read-api` with CSRF, owner only (403 otherwise), writes `platform_settings` plus an audit row, and returns to `#read-<key>`. Every key has a consumer in code. On demo 11 are on and `portal_results` is off.
- Applications Actions: Email (mailto), Add/Change booking link (POST `/admin/settings/interview-url`, https check, returns to the application), Back. The link is one global setting, which the sheet says.
- Connections disconnect clears `config_enc` and disables the row (`backend/lib/platform.js:166`, `backend/lib/connectors/index.js:71`), so "The saved keys were removed." is true.
- Creator hub nav: all 6 NAV and 9 More links match the hub route regex (`backend/server.js:763`) and render.
- Mobile tabs (home, post, earnings, me): every `useApi` path has a GET route except item 27.

## Unwired labels and features

- Program name, "Creators see this in the app" (item 4).
- Time zone, "Workshops and payouts follow it" (item 5).
- Interview booking link, "Sent to every applicant" (item 6).
- Payouts alert email for app requests (item 1).
- Profile job title, signature and time zone (item 20).
- Workflow rename (item 25).
- Mobile post review screen (item 27).
- Sample data toggle: there is none. "Sample data" is a static tag driven by the `DEMO_MODE` env var (`backend/lib/demo.js`). Nothing in the console switches it.

## Tests

`team.test.js`, `preview.test.js`, `workflow-builder.test.js` and the demo helper tests passed. `journeys-admin.test.js`, `attribution-read-cutover.test.js` and the demo seed test could not start their local Postgres (`pg_ctl start` failed in this environment), so they did not run.
