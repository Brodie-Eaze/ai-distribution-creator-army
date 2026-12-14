# Console: Classic pages

Purpose: every older admin page still reachable by URL, ?view=classic, the classic tab bars, or an old link, that the other console sections do not cover.
Who can see it: by area, the same gate as the console (backend/lib/team.js:43 AREA_OF, team.js:59). workshops area holds funnels, html-pages and custom-values. links holds link-templates and attribution. payouts holds unattributed. Unmatched paths (emails, agreement, campaign-settings, preview, queues, connectors) fall to settings, so they are owner only for edits.
URL(s): any console page with ?view=classic (console-routes.js returns null, engine-views or admin-views answers), plus the pages below. Classic shell and tab bars: apps/admin-portal/backend/admin-views.js:7 NAV, :12 SECTIONS, :41 shell. Engine pages: apps/admin-portal/backend/engine-views.js owner(), POSTs backend/lib/engine-routes.js ownerPost. Emails and agreement: backend/lib/affiliate-b-routes.js adminGet and adminPost, views apps/admin-portal/backend/affiliate-b-views.js.

## Controls

### Classic shell (every classic page)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Rail: Home, Creators, Workshops, Links (to /admin/link-templates), Content, Payouts, Tasks, Preview, Settings (to /admin/connectors/integrations) | by area | GET | admin-views.js:7 | nothing | that page, framed in the console again when it has a console version | MISSING | works (by code) |
| Place tabs (Sessions, Funnels, HTML pages; Templates, Custom values, Attribution, Attribution parity; Content kit, Training, Announcements, Campaigns; Payouts, Unattributed sales; Apps, Workflows, Social accounts, Advanced) | by area | GET | admin-views.js:12 SECTIONS | nothing | the tab page | MISSING | works (by code) |
| Bell and Needs you card Open | all | GET /admin#attention | admin-views.js:41 | nothing | console Home (the anchor does not exist there) | MISSING | works (by code) |
| User menu Application questions | owner | GET /admin/applications?tab=questions | redirect to /admin/settings#apply | nothing | Settings #apply | tests/journeys-admin.test.js: "applications: new console list, detail, interview steps, notes and the legacy questions tab" | works |
| User menu Add content | owner, admin, member | GET /admin/content#add | content page | nothing | content kit | MISSING | works (by code) |
| User menu Sign out | all | POST /admin/logout | server.js | session ended | login page | tests/journeys-admin.test.js: "sign in: ..." | works |

### Classic Home (/admin?view=classic)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Open tasks row | all | GET /admin/tasks | console-routes.js:69 | nothing | Tasks | MISSING | works (by code) |
| Mark read (alert) | owner, admin, member | POST /admin/tasks/:id/read-alert | engine-routes.js:78 | alert read | back, flash | tests/journeys-admin.test.js: "Home: a task button returns to where it was pressed, ..." | works |
| Review and resend (records not sent to GHL) | owner | GET /admin/queues | server.js:737 | nothing | Sync issues page, see console-connections.md | MISSING | works (by code) |
| Send reminder (nudge stuck creators) | owner, admin, member | POST /admin/creators/nudge/:stage | classic creators handler | reminder emails | back with flash | tests/system.test.js: "admin password, signed session, CSRF and approval create hashed links" | works |
| Change log View all (and the console Owner menu Change log, /admin?view=classic&log=all) | all | GET /admin?log=all#log | admin-views.js changeLog | nothing | full log | MISSING | works (by code) |

### Preview (/admin/preview)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Creator select and Preview | owner | GET /admin/preview?creator=N | admin-views.js:384 preview | mints one audited 30 minute preview token | app and portal iframes, QR, copy link | tests/preview.test.js: "owner-only console preview mints one audited 30-minute link and uses console components" | works |
| Phone preview link copy | owner | none | copyLink | nothing | copied | MISSING | works (by code) |

### Emails (/admin/emails, /admin/emails/:key)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Reaching Emails from the console | owner | GET /admin/emails | affiliate-b-routes.js adminGet | nothing | crumbs say Settings, but the Settings page has no link here | MISSING | unwired (new) |
| Email row (whole row link) | owner | GET /admin/emails/:key | affiliate-b-routes.js adminGet | nothing | subject, sandboxed preview, plain text | tests/onboarding-b.test.js: "admin emails: list, preview, test send goes only to the owner, nothing in demo mode, double click is one send" | works |
| Send test to me (disabled in demo) | owner | POST /admin/emails/:key/test | affiliate-b-routes.js adminPost | one test email to the owner or the signed in staff email | flash with the send result | tests/onboarding-b.test.js: "admin emails: ..." | works |

### Creator agreement (/admin/agreement)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Reaching the agreement from the console | owner | GET /admin/agreement | affiliate-b-routes.js adminGet | nothing | crumbs say Settings, no Settings link here | MISSING | unwired (new) |
| Business details form (legal name, ABN, address, contact email, payout minimum, schedule, clawback days, notice days, GST, review days) and Save business details | owner | POST /admin/agreement/business | affiliate-b-routes.js saveBusiness | platform_settings keys, audit row | "Business details saved." or field error | tests/onboarding-b.test.js: "admin: publishing needs the business details and an approval tick, and never invents them" | works |
| Draft text and Save draft | owner | POST /admin/agreement/save | agreement.saveDraft | draft body | "Draft saved. Creators do not see it until you publish." | tests/onboarding-b.test.js: "agreement versions: a material version is announced once to every creator and must be re-accepted, a plain one is not" | works |
| Publish (what changed, material, takes effect on, approval tick, Publish new version, disabled while details are missing) | owner | POST /admin/agreement/publish | agreement.publish | new version, creators notified when material | "Published version N." | tests/onboarding-b.test.js: "admin: publishing needs ..." | works |

### Campaign settings (/admin/campaign-settings, classic tab Advanced)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Read terms (sheet) | owner | none | content-views.js:262 | nothing | terms text | MISSING | works (by code) |
| Approve terms / Withdraw (confirm box) | owner | POST /admin/campaign-settings/terms/approve or /withdraw | content handler | terms approval | state line flips | tests/content.test.js: "content 16: creators cannot reach each other's posts, accounts or drafts; admin and CSRF guards hold" (guards only) | works (by code) |
| Ban scope, Fetch views every, Flag view jumps over, Save settings, Cancel | owner | POST /admin/campaign-settings/save | content handler | content settings | "Settings saved" toast | MISSING | works (by code) |

### Engine sections (?view=classic)
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Every engine page renders and needs owner and CSRF | owner | GET /admin/<section>?view=classic | engine-views.js owner() | nothing | the page | tests/engine-journey.js: "engine console pages require owner authentication and CSRF" | works |
| Custom values: add field, save value | owner, admin, member | POST /admin/custom-values/field, /save | engine-routes.js ownerPost | field and value | page with flash | tests/engine-journey.js: "owner edits a shared value, template, workshop and sees attributed registration" | works |
| Custom values: delete field, delete value (Before you delete preview) | owner, admin, member | POST /admin/custom-values/delete-field, /delete | engine-routes.js | removed | flash | MISSING (only the preview page is asserted) | works (by code) |
| Link templates: save, reassign, partner override | owner, admin, member | POST /admin/link-templates/save, /:id/reassign, /:id/override | engine-routes.js | template and params | flash | tests/engine-journey.js: "owner edits a shared value, ..." | works |
| Link templates: delete, archive | owner, admin, member | POST /admin/link-templates/:id/delete, /archive | engine-routes.js | removed or archived | flash | MISSING | works (by code) |
| Workshops classic: type, session, save, cancel | owner, admin, member | POST /admin/workshops/type, /session, /:id/save, /:id/cancel | engine-routes.js | workshop rows | flash | tests/engine-journey.js: "owner edits a shared value, ..." | works |
| Attribution lookup (email or link) | all | GET /admin/attribution?email= | engine-views.js | nothing | First touch and journey | tests/engine-journey.js: "owner edits a shared value, ..." | works |
| Funnels: create, step, content, publish | owner, admin, member | POST /admin/funnels/create, /:id/step, /content, /publish | engine-routes.js | funnel and live page | flash, public page live | tests/engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" | works |
| Funnels: settings, move, remove step, variant, weight, draft, default | owner, admin, member | POST /admin/funnels/:id/(settings, move, remove-step, variant, weight, draft, default) | engine-routes.js | funnel config | flash | MISSING | works (by code) |
| HTML pages: limits, create, settings, upload file, publish, variant, pause | owner, admin, member | POST /admin/html-pages/... | engine-routes.js | page and versions | flash, /p/<slug> live or 404 | tests/engine-journey.js: "owner publishes block and uploaded pages, ..." | works |
| HTML pages: paste, resume, split | owner, admin, member | POST /admin/html-pages/:id/paste, /resume, /split | engine-routes.js | page config | flash | MISSING | works (by code) |
| Developer tools: Platform settings (timezone, owner alert email, business name, registration host, creator sees registrant names, privacy and terms URLs, quiet hours, Slack webhook and clear) | owner | POST /admin/connectors/integrations/settings | engine-routes.js | same keys the console Settings form writes, so two editors change one value | flash | MISSING | misleading (new) |
| Developer tools: Create inbound hook; Rotate secret, Pause or Resume, Delete per hook | owner | POST .../inbound, /:id/inbound-rotate, /inbound-pause, /inbound-resume, /inbound-delete | engine-routes.js | inbound hooks | secret shown once on a result page | MISSING | works (by code) |
| Developer tools: Add partner app, Issue key | owner | POST .../app, /:id/key | engine-routes.js | partner app and key | key shown once | tests/engine-journey.js: "owner publishes block and uploaded pages, ..." | works |
| Developer tools: Suspend or Activate app, Revoke key, Rotate key | owner | POST .../:id/suspend, /activate, /:app/revoke-key, /rotate-key | engine-routes.js | app and key state | flash or key shown once | MISSING | works (by code) |
| Developer tools: Add webhook; Rotate secret, Delete, Retry failed deliveries, Pause or Unpause | owner | POST .../webhook, /:id/rotate, /remove, /retry, /pause, /unpause | engine-routes.js | outbound webhooks | flash | MISSING | works (by code) |
| Developer tools: First GHL import date, Run read-only GHL sync | owner | POST .../sync-date, /sync | engine-routes.js | sync start date, a read only import run | flash | MISSING | works (by code) |
| Unattributed: Record a sale, Assign creator | owner, admin with record payouts | POST /admin/unattributed/record, /:id/credit | engine-routes.js | manual payment, commission | flash, commission row | tests/engine-journey.js: "owner publishes block and uploaded pages, ..." | works |
| Tasks classic: Done, Approve, Reject, Mark read | owner, admin, member | POST /admin/tasks/:id/... | engine-routes.js:78 | as console-tasks.md | redirect to /admin/tasks or /admin | tests/workflow-steps.test.js: "owner console routes show tasks, alert counts, notes, secret status and CSRF protection" | works |

## Jobs
### Publish a new creator agreement
1. Reach /admin/agreement by URL . proof: MISSING
2. (Business details form) . proof: tests/onboarding-b.test.js: "admin: publishing needs ..."
3. (Draft text and Save draft) . proof: tests/onboarding-b.test.js: "agreement versions: ..."
4. (Publish) . proof: tests/onboarding-b.test.js: "admin: publishing needs ..."
Job proof: ok after the page is reached. Status: unwired (new, no console link).

### Check a system email before it goes out
1. Reach /admin/emails by URL . proof: MISSING
2. (Email row) . proof: tests/onboarding-b.test.js: "admin emails: ..."
3. (Send test to me) . proof: same
Job proof: ok after the page is reached. Status: unwired (new, no console link).

### Credit a sale that came in with no creator
1. (Unattributed: Record a sale) . proof: tests/engine-journey.js: "owner publishes block and uploaded pages, ..."
2. (Unattributed: Assign creator) . proof: same
Job proof: ok. Status: works.

### Set up an outbound webhook for a partner
1. (Developer tools: Add webhook) . proof: MISSING
2. (Developer tools: Rotate secret, Delete, Retry, Pause) . proof: MISSING
Job proof: MISSING. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Classic bell count and Needs you card | admin-views.js:41 attention store | Not compared with the console Tasks badge |
| Agreement accepted by, per version | affiliate-b-routes.js adminGet acceptanceCount | Not compared |
| Emails Recent sends (status, last error) | mail.history | Not compared |
| Engine Apps platform settings values | engine-routes.js ownerData | Same keys as console Settings (two editors) |
