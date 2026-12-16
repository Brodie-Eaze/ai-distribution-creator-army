# Platform map: AI Distribution · Creator Army

Date: 14 Dec 2026. Branch: wire-engines.

The owner's bar: "If I click on Workshops, everything I can do in Workshops can actually be done, and it works. Same for every other section. Everything must follow through."

This map lists every surface and section, every control in it, the jobs a person does with those controls, and whether each one works. The engineer's to-do list is [GAPS.md](GAPS.md).

## Sitemap

- Admin console (/admin)
  - [console-shell.md](console-shell.md) . Admin console: Shell, sign-in and My profile . every /admin page, /admin/login, /auth/google/*, /join/*, /admin/search.json, /admin/profile, /admin/preview
  - [console-home.md](console-home.md) . Admin console: Home . /admin
  - [console-applications.md](console-applications.md) . Admin console: Applications . /admin/applications, /admin/applications/:id
  - [console-creators.md](console-creators.md) . Admin console: Creators . /admin/creators, /admin/creators/:id
  - [console-workshops.md](console-workshops.md) . Console: Workshops . /admin/workshops
  - [console-links.md](console-links.md) . Console: Links . /admin/links
  - [console-content.md](console-content.md) . Console: Content . /admin/content
  - [console-payouts.md](console-payouts.md) . Console: Payouts . /admin/payouts
  - [console-tasks.md](console-tasks.md) . Console: Tasks . /admin/tasks (backend/lib/console-routes.js:69), classic copy at /admin/tasks?view=classic (engine-views owner('tasks')).
  - [console-settings.md](console-settings.md) . Console: Settings . /admin/settings (backend/lib/console-routes.js:145), anchors #apply and #ghl
  - [console-team.md](console-team.md) . Console: Team . /admin/team (backend/lib/console-routes.js:146), /admin/team/preview (console-routes.js:148), /admin/profile (console-routes.js:147)
  - [console-connections.md](console-connections.md) . Console: Connections . /admin/connectors/integrations (backend/lib/console-routes.js:152, only without ?app or ?webhook), /admin/connectors redirects there (backend/server.js:727), /admin/queues (backend/server.js:737)
  - [console-workflows.md](console-workflows.md) . Console: Workflows . /admin/workflows (console-routes.js:153 CW.listPage), /admin/workflows/:id, /rule-sale, /rule-hold (console-routes.js:158 CW.builderPage), full builder /admin/workflows?view=classic and /admin/workflows?id=N (apps/admin-portal/backend/workflow-builder.js), JSON API /admin/workflows/api
  - [console-parity.md](console-parity.md) . Console: Attribution parity . /admin/attribution/parity (console-routes.js:55, crumbs Links)
  - [console-classic.md](console-classic.md) . Console: Classic pages . any console page with ?view=classic (console-routes.js returns null, engine-views or admin-views answers), plus the pages below
- Creator web hub (/hub, /me, /start, /login)
  - [hub-shell.md](hub-shell.md) . Creator hub: Shell (menu, top bar, bell, palette, banners, preview) . every `/hub` page; `/hub/_preview?t=<signed>`; `/hub/search.json`; `POST /me/signout`.
  - [hub-login.md](hub-login.md) . Creator hub: Sign in, magic links, locked and paused states . `/login`, `/me/<dashboard token>`, `/start/<onboarding token>`, `/me`, `/start`.
  - [hub-start.md](hub-start.md) . Creator hub: Setup (/start, /hub/start) . `/hub/start`, `/hub/start?step=<agreement|rules|links|payout|password|profile|social|app>`, `/start`, `/start/<onboarding token>`.
  - [hub-agreement.md](hub-agreement.md) . Creator hub: Creator agreement . `/hub/agreement`, `/hub/agreement?err=<message>`, `/hub/agreement/print`, `/hub/agreement/print?version=<version>`.
  - [hub-home.md](hub-home.md) . Creator hub: Home . `/hub`, `/hub/` ; owner view `/admin/creators/<id>/view/hub`.
  - [hub-content.md](hub-content.md) . Creator hub: Content kit (kit, kit item, weekly drop, hooks, know the offer) . `/hub/content`, `/hub/content/<id>`, `/hub/drop`, `/hub/hooks`, `/hub/offer`.
  - [hub-training.md](hub-training.md) . Creator hub: Training . `/hub/training`.
  - [hub-rules.md](hub-rules.md) . Creator hub: Rules check . `/hub/rules` (GET shows the quiz; POST grades it and renders the result in place).
  - [hub-results.md](hub-results.md) . Creator hub: Results and links . `/hub/results`, `/hub/results?range=7|30|90|all`.
  - [hub-links.md](hub-links.md) . Creator hub: Tracking links . `/hub/links`, `/hub/links?range=7|30|90|all&sort=<col>&dir=asc|desc#links`. Writes post to `/me/slug`, `/me/links`, `/me/links/<id>/archive|restore` and land back on `/hub/links?range=<range>`.
  - [hub-leaderboard.md](hub-leaderboard.md) . Creator hub: Leaderboard . `/hub/leaderboard`, `/hub/leaderboard?range=30|all`.
  - [hub-payouts.md](hub-payouts.md) . Creator hub: Earnings (payouts) . `/hub/payouts`, `/hub/payouts?show=pending|ready|paid`, `/me/ledger.csv`.
  - [hub-workshops.md](hub-workshops.md) . Creator hub: Workshops . `/hub/workshops`.
  - [creator-plans.md](creator-plans.md) . Creator plans, both sides: plan, draft, review, post . `/hub/plan`, `/hub/plan/<id>`, `/admin/creators/<id>?tab=plan`, `/admin/drafts`, `/admin/drafts/<id>`, `/drafts/<file>`
  - [sideshift-comparison.md](sideshift-comparison.md) . How SideShift onboards creators and reviews content, with the evidence for each point, next to ours
  - [hub-campaigns.md](hub-campaigns.md) . Creator hub: Campaigns and my posts . `/hub/campaigns`, `/hub/campaigns?sort=new|reward`, `/hub/campaigns/<id>`, `/hub/campaign-posts`, `/hub/campaign-posts?tab=pending|approved|rejected`, `/hub/campaign-posts/<id>`.
  - [hub-settings.md](hub-settings.md) . Creator hub: Settings (profile, niche, connected accounts, payout details, password) . `/hub/settings`, `/hub/settings#payout`, `/hub/settings#accounts`, `/hub/settings?connect=<p>&result=<r>#accounts`, `/hub/accounts`, `/hub/connect/instagram|tiktok` (and `/callback`).
- Mobile app (Expo, API /api/m/v1)
  - [app-earnings.md](app-earnings.md) . App: Earnings (tab, entry, payout request, payout, celebrate) . app /earnings?segment=, /earnings-entry?kind=&id=, /payout-request, /payouts/{id}, /celebrate?sale=
  - [app-home.md](app-home.md) . App: Home tab . app /home
  - [app-learn.md](app-learn.md) . App: Learn (training, lesson, offer, disclosure) . app /training, /lessons/{id}, /offer, /disclosure
  - [app-links.md](app-links.md) . App: Links . app /links
  - [app-me.md](app-me.md) . App: Me (tab, payout details, notifications, delete account, social accounts, settings) . app /me, /me/payout, /me/notifications, /me/delete, /me/accounts, /settings (redirects to /me, apps/mobile/src/app/settings.tsx:4)
  - [app-notifications.md](app-notifications.md) . App: Inbox (notifications) . app /notifications
  - [app-onboarding.md](app-onboarding.md) . App: Onboarding (agreement, rules, notifications) . app /onboarding/agreement, /onboarding/rules, /onboarding/notifications
  - [app-post.md](app-post.md) . App: Post tab and kit piece . app /post, /kit/{id}
  - [app-posts.md](app-posts.md) . App: Post detail (posts/[kind]/[id]) . app /posts/review/{id}, /posts/campaign/{id}
  - [app-results.md](app-results.md) . App: Results and Leaderboard . app /results?range=, /leaderboard
  - [app-shell.md](app-shell.md) . App: Shell (tab bar, deep links, push, sign-out) . app routes /home, /post, /earnings, /me (tabs), scheme creatorarmy://..., universal links https://<host>/m/..., API base /api/m/v1 (backend/server.js:257).
  - [app-sign-in.md](app-sign-in.md) . App: Sign in (sign-in, m/auth) . app /sign-in, / when signed out (apps/mobile/src/app/index.tsx:7), /m/auth?t=<token>
  - [app-workshop.md](app-workshop.md) . App: Workshop . app /workshop
- Public pages (/, /apply, /c, /w, /j, /f, /p, sign-in, hooks)
  - [public-landing.md](public-landing.md) . Public: Landing page and static files . `/`, `/index.html`, `/base.css`, `/base.js`, `/apps.css`, `/apps.js`, `/img/*`, `/vid/*`, `/brand/*` and the other names in `PUBLIC`; `/app`, `/app/*`, `/app/?preview=<signed>`.
  - [public-apply.md](public-apply.md) . Public: Apply to create . `/#apply`, POST `/api/apply`, POST `/api/apply/media`, GET `/api/questions`.
  - [public-creator-link.md](public-creator-link.md) . Public: Creator link click (/c) and QR . `/c/<slug or code>`, `/c/<slug>/<campaign>`, either with `?sub=<id>` and any `utm_*`; `/c/<slug>[/<campaign>]/qr.svg`; `/w/<template slug>/<creator code>`.
  - [public-workshop.md](public-workshop.md) . Public: Workshop invite page (/w) . `/w`, `/w/`, `/w/<slug or code>`, `/w?type=<slug or id>[&session=<id>]`, `/w/event/<id>.ics`, POST `/api/register`.
  - [public-join-funnel.md](public-join-funnel.md) . Public: Creator workshop page (/j) . `/j/<creator slug or code>`, `/j/<creator>/<type slug>`, POST `/j/<creator>/<type slug>/register`.
  - [public-funnels.md](public-funnels.md) . Public: Block funnels (/f) . `/f/<funnel>`, `/f/<funnel>/<step>`, POST `/f/<funnel>/<step>/register`, `/f/_join?t=<token>`.
  - [public-pages.md](public-pages.md) . Public: Uploaded HTML pages (/p) . `/p/<funnel>`, `/p/<funnel>/<step>`, `/p/_a/<key>/<path>` (assets), `/p/_preview?t=<token>`, POST `/p/_register`, POST `/p/_e`.
  - [public-sign-in.md](public-sign-in.md) . Public: Sign-in doors . `/login`, `/admin`, `/admin/login`, `/join/<token>`, `/join/<token>/google`, `/auth/google/start`, `/auth/google/callback`, `/join/profile`, `/join/done`, `/start/<token>`, `/me/<token>`, `/m/auth?t=<token>`.
  - [public-hooks.md](public-hooks.md) . Public: Machine endpoints and webhooks . `/hooks/stripe`, `/hooks/ghl/registered`, `/hooks/ghl/attended`, `/hooks/zoom`, `/hooks/sms/inbound`, `/hooks/sms/status`, `/hooks/email/events`, `/hooks/inbound/<key>`, `/mcp`, `/api/kit/items`, `/api/connectors/work`, `/api/connectors/views` and other `/api/connectors/*` posts, `/api/v1/*`, `/u/<token>`, `/mt/<token>`, `/.well-known/apple-app-site-association`.

## Roles

Staff roles and permissions live in [backend/lib/team.js](../../backend/lib/team.js). Areas are home, creators, applications, workshops, links, content, payouts, tasks and settings (team.js:8). Every /admin request is checked by `authorize` (team.js:59-63): GET and HEAD need View on the path's area, every other method needs Edit, and routes that mark money as paid also need the Record payouts switch (REC, team.js:54). A path that matches no area falls to settings, so a new route is closed by default (team.js:42, 57). Sign-out and own profile need no area (SELF, team.js:56). The route-to-area table is AREA_OF (team.js:43-52). The permission grid is built by `preset` (team.js:19-26).

| Role | What it can view | What it can change | Where defined |
|---|---|---|---|
| Owner (break-glass, ADMIN_PASSWORD cookie `ca_admin`) | Every area including settings | Everything, including settings, who can sign in, and recording payouts | team.js:10-11, 67-69 |
| Owner (staff row) | Same as above | Same as above. Only an Owner can invite, change or remove an Owner, and at least one active Owner must remain | team.js:11, 131, 159, 176-178 |
| Staff admin (`admin`) | Every area including settings | Every area except settings. Can record payouts | team.js:12, 19-26 |
| Staff member (`member`) | Every area except settings | Creators, applications, workshops, links, content and tasks. Cannot edit home, payouts or settings, and cannot record payouts | team.js:13, 19-26 |
| Read only (`read_only`) | Every area except settings | Nothing | team.js:14, 19-26 |
| Custom | Set per area on the Team page | Set per area. A person can only grant access they hold themselves (`within`, team.js:36) | team.js:27-35, 36-38 |
| Creator | Their own hub (/hub, /me, /start) after a magic link or password, using cookie `ca_creator`. The mobile app uses a bearer token on /api/m/v1 | Their own profile, links, payout details, posts and payout requests. Cannot reach /admin | creators are a separate table and login (team.js:2) |
| Public (no session) | Landing, /apply, /c, /w, /j, /f, /p, sign-in doors | Submit an application, register for a workshop, click a tracked link | see the public-* section files |
| Machine callers | Nothing interactive | Post to /hooks/* (Stripe, GHL, Zoom, SMS, email events, inbound), /mcp and the connector work endpoints, each with its own secret or signature | [public-hooks.md](public-hooks.md) |

## How to read the map

Each section file has three parts.

- Controls table. Columns: Control (exact label and kind), Role (who may use it), Route / method, Handler (file:line of the server handler, plus client JS where a script drives it), What it changes (tables and side effects such as email, push, Zoom, GHL, audit log), What the user sees after, Proof test, Status.
- Jobs. A job is a list of steps a person takes to finish something, each step naming its control and its proof, then a job-level proof and status.
- Data shown. Each figure on screen, where it is computed, and whether other screens compute it the same way.

Status values:

- works: the control does what its label says and the effect follows through.
- broken: it fails, errors, or does the wrong thing.
- misleading: it runs, but the wording, result or side effect does not match what the person is told or expects.
- unwired: rendered but nothing is behind it, or it calls a route that does not exist.
- by code: the status was judged by reading code only. Nothing was run.

Proof is a test file plus the test name, written as `tests/console.test.js: "kit order persists and creators, the feed and mobile see it"`, or MISSING when no test exercises that control's route or effect. A test counts only if it makes a request to the route, or calls the function the control calls and asserts on the effect.

Finding ids follow `<file-stem>#<id>` and point into the audit write-ups: docs/journeys/*.md (admin, console-controls, creator-lifecycle, creator-portal, money, workshops-links) and docs/attribution/*.md (for example REVIEW#R-60). Examples: money#B1, console-controls#7. "new" means the map found it and no earlier audit lists it. "fixed since <id>" means the earlier audit flagged the control, the current code no longer has the fault, and the row is marked works.

Caveats. Line numbers were read while another engineer was editing the working tree, so they may drift. Nothing was run in a browser, the app or the test suite. Every status comes from reading code and tests.

## Totals

| Lane | Sections | Controls | Jobs | Works | Broken | Misleading | Unwired | Proof MISSING |
|---|---|---|---|---|---|---|---|---|
| Admin console A (shell, home, applications, creators) | 4 | 156 | 19 | 146 | 1 | 28 | 0 | 91 |
| Admin console B (workshops, links, content, payouts) | 4 | 146 | 24 | 134 | 4 | 22 | 10 | 86 |
| Admin console C (tasks, settings, team, connections, workflows, parity, classic) | 7 | 177 | 28 | 175 | 3 | 19 | 8 | 91 |
| Creator web hub | 15 | 170 | 28 | 182 | 1 | 13 | 2 | 77 |
| Mobile app | 13 | 160 | 27 | 132 | 6 | 15 | 7 | 95 |
| Public pages and machine endpoints | 9 | 150 | 26 | 157 | 8 | 7 | 4 | 62 |
| **All lanes** | 52 | 959 | 152 | 926 | 23 | 104 | 31 | 502 |

Status counts cover controls and jobs together. Controls are table rows. Jobs are counted separately. The full list of problems is in [GAPS.md](GAPS.md).
