# App: Learn (training, lesson, offer, disclosure)

Purpose: training lessons with done state, the offer explainer, and the disclosure rules.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`).
URL(s): app `/training`, `/lessons/{id}`, `/offer`, `/disclosure`. API: GET `/api/m/v1/lessons`, `/content/offer`, `/content/disclosure`; POST `/lessons/{id}/complete|undo`.

Proof keys: see `app-shell.md`. HL: `tests/hub.test.js`: "lessons and settings stay with the session creator; leaderboard hides opted-out names" (web route `/hub/lessons/{id}/complete`, same `hub.complete`).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Training load and pull to refresh | creator | GET `/lessons` | app `apps/mobile/src/app/training.tsx:7`; server `backend/lib/mobile-api.js:32` to :38 | nothing | lesson rows with Done badge | EJ (GET 200) | works |
| Lesson row | creator | app `/lessons/{id}` | `training.tsx:19` | nothing | lesson screen | MISSING | works (by code) |
| "Know the offer" row | creator | app `/offer` | `training.tsx:21` | nothing | offer screen | MISSING | works (by code) |
| Lesson: "Watch the video" | creator | in-app browser on `embed_url` | `apps/mobile/src/app/lessons/[id].tsx:32` | nothing | video page | MISSING | works (by code) |
| Lesson: "Mark as done" / "Undo" | creator | POST `/lessons/{id}/complete` or `/undo` | app `lessons/[id].tsx:20`, :39; server `mobile-api.js:152`, `hub.complete` | `lesson_progress` row added or removed | button flips | HL (web route, other creator's lesson 403, unknown 404); app route MISSING | works (by code) |
| Offer screen (read only) | creator | GET `/content/offer` | app `apps/mobile/src/app/offer.tsx:7`; server `mobile-api.js:30` | nothing | offer sections and comment replies | EJ (GET 200) | works |
| Disclosure screen (read only) | creator | GET `/content/disclosure` | app `apps/mobile/src/app/disclosure.tsx:5`; server `mobile-api.js:31` | nothing | disclosure text | EJ (GET 200) | works |

## Jobs
### Finish a lesson
1. Me or Training, open a lesson . proof: MISSING
2. Watch the video . proof: MISSING
3. Mark as done (POST `/lessons/{id}/complete`) . proof: HL (web route)
Job proof: MISSING over the app route. Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Done badges | `mobile-api.js:32` to :38 (`hub.lessons` with completions) | Same completions as hub Training (`/hub/training`). |
| Offer and disclosure text | `mobile-api.js:30`, :31 | Same content files as the hub offer and disclosure pages (`content/disclosure.md`). |
