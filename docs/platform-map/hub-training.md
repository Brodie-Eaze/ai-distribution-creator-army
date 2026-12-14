# Creator hub: Training

Purpose: the lesson list with videos and markdown bodies; the creator ticks each lesson done.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696).
URL(s): `/hub/training`.

Render: `pages.training` (apps/creator-portal/backend/portal-pages.js:118), data `hub.lessons` (backend/lib/hub.js) via apps/creator-portal/backend/portal-data.js:49.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Lesson title (details toggle) | all hub roles | client only | portal-pages.js:120 | nothing | lesson body and video expand | MISSING | works (by code) |
| Lesson video (iframe, allow-listed hosts only) | all hub roles | external embed | portal-pages.js:120 (`videoEmbed`) | nothing | video plays | tests/hub.test.js: "markdown escapes HTML and only links https; video links are allow-listed" | works |
| "Mark as done" (form button) | creator | POST `/hub/lessons/<id>/complete` | backend/server.js:550-551; `hub.complete` (backend/lib/hub.js:164) | `lesson_progress` row for this creator | back on Training, tick shows, count goes up | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |
| "Mark as not done" (form button) | creator | POST `/hub/lessons/<id>/undo` | backend/server.js:550-551 | deletes the progress row | tick clears | MISSING | works (by code) |
| Either button in owner view | owner | none | portal-pages.js:121 (`disabled` when readonly) | nothing | disabled | MISSING | works (by code) |
| Unknown lesson id | creator | POST `/hub/lessons/999999/complete` | backend/server.js:551 | nothing | 404 | tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names" | works |

## Jobs
### Finish the training
1. Open each lesson . proof: MISSING
2. "Mark as done" . proof: tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names"
Job proof: tests/hub.test.js: "lessons and settings stay with the session creator; leaderboard hides opted-out names". Status: works.

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "n of m lessons done", per section "n of m" | `hub.lessons` (portal-pages.js:119) | Menu badge uses the same list (apps/creator-portal/backend/portal-shell.js:49). App Training reads the same `lesson_progress` table. Agrees |
