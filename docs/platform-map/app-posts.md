# App: Post detail (posts/[kind]/[id])

Purpose: one submitted post: status, timeline, and for campaign posts a form to report views with a screenshot.
Who can see it: signed-in creator (`apps/mobile/src/app/_layout.tsx:55`); server reads only the creator's own posts (`backend/lib/mobile-api.js:51` to :55, `backend/lib/mobile-data.js:165` to :183).
URL(s): app `/posts/review/{id}`, `/posts/campaign/{id}`. Reached from Earnings entry "View post", inbox rows "Post removed" (`mobile-data.js:38`), and deep links `creatorarmy://posts/campaign|review/<id>` (`apps/mobile/src/lib/deeplinks.ts:52`). API: GET `/api/m/v1/posts/review/{id}` (no such route), GET `/posts/campaign/{id}`, POST `/posts/campaign/{id}/views` (multipart).

Proof keys: see `app-shell.md`. C18: `tests/content.test.js`: "content 18: creator snapshots need proof, one at a time, inside the window; uploads are typed, sized and private" (calls `content.reportViews`, not the app route).

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Review post screen load | creator | GET `/posts/review/{id}` | app `apps/mobile/src/app/posts/[kind]/[id].tsx:14`; server has no `/posts/review` case, falls to `fail(404)` (`mobile-api.js:55`) | nothing | load error, never the post | MISSING | broken (console-controls#27) |
| Review post: "Open the post" menu | creator | opens post URL | `[id].tsx:31` | nothing | never reachable, screen does not load | MISSING | broken (console-controls#27) |
| Campaign post screen load and pull to refresh | creator | GET `/posts/campaign/{id}` | app `[id].tsx:41`; server `mobile-api.js:51`, `mobile-data.js:180` | nothing | status badge (or On hold), campaign, timeline of submitted, snapshots, earnings | EJ (GET `/posts/campaign/{id}` 200) | works |
| Campaign post: "Open the post" menu (open, copy) | creator | opens post URL | `[id].tsx:81` | nothing | the live post | MISSING | works (by code) |
| Campaign post: "Views" field | creator | none | `[id].tsx:92` | local state | digits only | MISSING | works (by code) |
| Campaign post: "Add a screenshot" / "Change screenshot" | creator | photo picker | `[id].tsx:94` | local state | thumbnail | MISSING | works (by code) |
| Campaign post: "Send views" | creator | POST `/posts/campaign/{id}/views` multipart `{views, file}` | app `[id].tsx:57`, :98; server `mobile-api.js:164` to :169, `content.reportViews`, `uploads.save` | `content_view_snapshots` row (reported, waits for review), upload stored | timeline gains "N views reported" | C18 (function: proof needed, one at a time, window); app route MISSING (PV only checks preview 403) | works (by code). Without a screenshot the server uses the post URL as proof (`mobile-api.js:167`) |

## Jobs
### Report views on a campaign post
1. Open the post from Earnings or the inbox . proof: MISSING
2. Type views, add a screenshot, Send views (POST `/posts/campaign/{id}/views`) . proof: C18 (function)
Job proof: MISSING over the app route. Status: works (by code).

### See why a review post was rejected
1. Open `/posts/review/{id}` from a deep link . proof: MISSING
Job proof: MISSING. Status: broken (console-controls#27).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Status, timeline views (reported or verified), commission lines | `mobile-data.js:180` (`cv.sourceLabel`, `content_earnings`) | Same snapshots and earnings as the hub campaign post page (`/hub/campaign-posts/{id}`). |
