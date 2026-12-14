# Creator hub: Rules check

Purpose: the eight posting rules, the full disclosure text, and the ten-question quiz that sets `quiz_passed_at` (nine right to pass).
Who can see it: creator session, preview cookie, owner read-only view (`/admin/creators/<id>/view/hub/rules`, backend/server.js:696).
URL(s): `/hub/rules` (GET shows the quiz; POST grades it and renders the result in place).

Render: `pathViews.rules` (apps/creator-portal/backend/path-views.js:46) through `page()` and the portal shell bridge (backend/server.js:164-168 region, `name === 'rules'`). Quiz order is shuffled on every GET (`hub.quiz().sort(() => Math.random() - .5)`).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Ten "Allowed" / "Not allowed" radio pairs (required) | creator | fields `q<index>` | path-views.js:48 | part of the grade | browser blocks submit until each is answered | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works |
| "Check my answers" (submit) | creator | POST `/hub/rules` | backend/server.js:552; backend/lib/hub.js:342 `gradeQuiz` | on pass, `creators.quiz_passed_at` (first pass only, `COALESCE`) | same page, 200, with "Passed. n of 10" or "Not yet. n of 10", each answer with why | tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" | works. Does not call `onboarding.refresh`, so the "You're all set" email waits for the next page view, creator-lifecycle#27 (still open) |
| "Go to your links" (link, after a pass) | creator | GET `/hub/links` | path-views.js:49 | nothing | Tracking links | MISSING | works (by code) |
| "Check my answers" in preview | preview | POST `/hub/rules` | backend/server.js:244-245 | nothing | plain text 403 "Preview only. Nothing was changed." | tests/preview.test.js: "preview GETs and every creator write leave creator data and mobile last-seen unchanged" | works |
| "Check my answers" in owner read-only view | owner | button posts to `/hub/rules` with an empty csrf | path-views.js:48 (not disabled when `opts.readonly`) | nothing | 404 (no creator session) | MISSING | misleading, new: the form looks and acts live. portal-legacy.css:585 dims `.px .lg .readonly form`, but the shell nests `.lg` inside `.readonly` (apps/creator-portal/backend/portal-shell.js:71), so the rule never matches |
| Disclosure rules text links (markdown, https only, new tab) | all hub roles | external | apps/creator-portal/backend/hub-views.js:4 | nothing | linked page | tests/hub.test.js: "markdown escapes HTML and only links https; video links are allow-listed" | works |

## Jobs
### Pass the rules check
1. Open from Setup step 2, Home gate, or the photo menu "Rules check" . proof: tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once"
2. Answer ten scenarios, "Check my answers" . proof: same test
3. "Go to your links" . proof: MISSING
Job proof: tests/onboarding-b.test.js: "journey: steps tick from real records, links stay locked until steps 1 and 2, and finishing fires onboarded once" (asserts 200 and Setup moves to 3 of 8). Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "Passed <date>" or "Nine of 10 to pass" | `creators.quiz_passed_at` (path-views.js:53) | App rules screen writes the same column (`POST /onboarding/rules`, backend/lib/mobile-api.js). The app says "Your links are unlocked" though links were never locked unless gating is on, creator-lifecycle#16 |
| Score "n of 10" | `hub.gradeQuiz` (backend/lib/hub.js:342) | Pass mark is `QUIZ.length - 1`; the failure line says "You need 9 right". Agrees |
