# Creator hub: Creator agreement

Purpose: read the published creator agreement, accept it with typed name and four consents, print or save a copy.
Who can see it: creator session; preview cookie (GET only). Not reachable in the owner read-only view (backend/server.js:696 has no `agreement`, creator-lifecycle#17).
URL(s): `/hub/agreement`, `/hub/agreement?err=<message>`, `/hub/agreement/print`, `/hub/agreement/print?version=<version>`.

Render: `portalRender.render('agreement')` (apps/creator-portal/backend/portal-render.js:15-20), `agreementPage` (apps/creator-portal/backend/start-views.js:82), `printPage` (:105). Standing from `agreement.standing` (backend/lib/agreement.js).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "Print or save as PDF" (link, new tab) | creator | GET `/hub/agreement/print` | start-views.js:89; backend/server.js:788-795 | nothing | light print page with version, checksum and "Accepted by <name> on <date>" when accepted | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" | works |
| Print page "Print or save as PDF" (button, `data-print`) | creator | client `window.print()` | start-views.js:108; apps/creator-portal/frontend/start.js:7 | nothing | browser print dialog | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" (asserts the hook and script are present) | works |
| Print an older accepted version | creator | GET `/hub/agreement/print?version=<v>` | backend/server.js:790-793 | nothing | that version, only if this creator accepted it; else the current one | MISSING | works (by code). No link renders it: the "Your acceptances" list has no print links |
| Print page signed out | public | GET `/hub/agreement/print` | backend/server.js:790 | nothing | redirect `/login` | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" | works |
| Four consent ticks (checkboxes: read, age, disclosure, claims; all required, unticked) | creator, when the current version is not accepted | fields of the form below | start-views.js:87, :97; `agreement.CONSENTS` | part of the acceptance | browser blocks submit until ticked | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" | works |
| "Type your full name" (input) | creator | field | start-views.js:97 | encrypted `typed_name_enc` | server refuses a one-word or marked-up name with `?err=` | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" | works |
| "Accept the agreement" (submit) | creator | POST `/hub/agreement` (hidden `version`) | backend/lib/affiliate-b-routes.js:22-28; `agreement.accept` (backend/lib/agreement.js) | append-only `agreement_acceptances` row (version, body sha256, ip hmac, surface `portal`, consents, typed name encrypted); `onboarding.refresh` | redirect `/hub/start`; a stale version or bad input goes to `/hub/agreement?err=<message>` | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" | works |
| Accept with nothing published | creator | POST `/hub/agreement` | same | nothing | `?err=` | tests/onboarding-b.test.js: "journey: the setup page opens on the portal shell, and says the agreement is not available until the owner publishes it" | works |
| Accept without session or CSRF | public / creator | POST `/hub/agreement` | backend/server.js:533-535 | nothing | 404 / 403 | tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept" | works |

## Jobs
### Accept the current agreement
1. Open from Setup step 1 or the Home gate . proof: tests/onboarding-b.test.js: "journey: the setup page opens on the portal shell, and says the agreement is not available until the owner publishes it"
2. Tick four boxes, type full name, "Accept the agreement" . proof: tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept"
3. Print a copy . proof: same test
Job proof: tests/onboarding-b.test.js: "agreement page: branded, summary on top, no draft note, separate unticked boxes, honest accept". Status: works on web. The app cannot accept (creator-lifecycle#1, still open, outside this lane).

### Re-accept after a material update
1. Banner "A new version takes effect on <date>" on Setup step 1 . proof: tests/onboarding-b.test.js: "agreement versions: a material version is announced once to every creator and must be re-accepted, a plain one is not"
2. Accept again on this page . proof: same test
Job proof: same test. Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "Version v, in force from <date>" | `agreement.standing().current` (start-views.js:88) | Same record the console publishes. Agrees |
| "You accepted this version on <date>" and "Your acceptances" list | `agreement_acceptances` (portal-render.js:19) | Accepting also copies the time into `creators.agreement_accepted_at` (backend/lib/agreement.js:79). The Home gate and console flags read only that column, so after a material update they still say "signed" while Setup says the new version is needed, and old rows signed from a legacy hash show "signed" with nothing published, creator-lifecycle#10 (still open) |
