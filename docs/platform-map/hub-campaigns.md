# Creator hub: Campaigns and my posts

Purpose: paid content campaigns: browse, accept terms, join or apply, submit posts, update view counts, and track each post.
Who can see it: creator session, preview cookie, owner read-only view (backend/server.js:797, :696). Draft campaigns are 404 to creators.
URL(s): `/hub/campaigns`, `/hub/campaigns?sort=new|reward`, `/hub/campaigns/<id>`, `/hub/campaign-posts`, `/hub/campaign-posts?tab=pending|approved|rejected`, `/hub/campaign-posts/<id>`.

Render: `board` (backend/lib/content-views.js:47), `campaign` (:67), `posts` (:97), `post` (:127). POST routes backend/server.js:553-578. Reached from the photo menu "Campaigns" (apps/creator-portal/backend/portal-shell.js:26) and campaign links on Earnings.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Sub-tabs "Campaigns", "My posts" (links) | all hub roles | GET `/hub/campaigns`, `/hub/campaign-posts` | backend/lib/portal-views.js:121 | nothing | that list | tests/journeys-portal.test.js: "journey portal: every page sits on the one portal shell, the older ones included" | works |
| Sort "Newest" / "Highest reward" (links, when more than 2) | all hub roles | GET `/hub/campaigns?sort=` | content-views.js:47-60 | nothing | reordered cards | MISSING | works (by code) |
| Campaign card (link) | all hub roles | GET `/hub/campaigns/<id>` | content-views.js:39 | nothing | campaign page | tests/content.test.js: "content 16: creators cannot reach each other's posts, accounts or drafts; admin and CSRF guards hold" | works |
| "Read and accept the terms" (sheet), "I have read and accept these terms" (checkbox), "Accept" (submit) | creator | POST `/hub/content-terms` (version, back) | backend/server.js:553-557; `content.acceptTerms` | terms acceptance row | back on the campaign | MISSING (HTTP); tests/content.test.js: "content terms stay locked until the owner approves them, and the console builder needs every number to launch" (function) | works (route by code) |
| "Join campaign" (form button) | creator, open campaign | POST `/hub/campaigns/<id>/join` | backend/server.js:558-566; `content.join` | membership `joined` | campaign page | MISSING (HTTP); tests/content.test.js: "content 15: a live campaign past its end refuses joins and posts, and is written as ended on the next write" (function) | works (route by code) |
| "Apply" (dialog), "Why you are a good fit" (textarea), "Send application" (submit) | creator, invite-only campaign | POST `/hub/campaigns/<id>/apply` | same, `content.join(..., true, pitch)` | membership `applied` | "Application pending" | MISSING | works (by code) |
| "Add your <platform> account" (link) | creator with no matching account | GET `/hub/settings#accounts` | content-views.js:82 | nothing | Settings, accounts | MISSING | works (by code) |
| "Submit a post" (dialog): "Account" (select), "Link to the post" (url), "When you posted it (Brisbane time)" (datetime), requirements tick, "Submit post" | creator, member with a usable account | POST `/hub/campaigns/<id>/submit` (rate limited) | backend/server.js:560-563; `content.submit` | `content_submissions` row with copied terms | the new post's page | tests/content.test.js: "content 16: creators cannot reach each other's posts, accounts or drafts; admin and CSRF guards hold" (refusal for another creator's account only) | works (success path by code; function tested in tests/content.test.js: "content 3: terms are copied at submit, so a later rate change does not touch that post") |
| Disabled CTAs "Opens <date>", "Closed", "Application pending", "Not open to you", "Post limit reached" | creator | none | content-views.js `CTA` | nothing | greyed button | MISSING | works (by code) |
| "Leave campaign" (form button, only with no posts) | creator | POST `/hub/campaigns/<id>/leave` | backend/server.js:564; `content.leave` | membership removed | campaign page | tests/content.test.js: "content 16: creators cannot reach each other's posts, accounts or drafts; admin and CSRF guards hold" (CSRF refusal only) | works (success by code) |
| "Your posts" rows (links) | all hub roles | GET `/hub/campaign-posts/<id>` | content-views.js:89 | nothing | post page | tests/content.test.js: "content 16: creators cannot reach each other's posts, accounts or drafts; admin and CSRF guards hold" | works |
| My posts tabs "Pending", "Approved", "Rejected" (links), "See campaigns", "Open post" | all hub roles | GET `/hub/campaign-posts?tab=` | content-views.js:97-114 | nothing | filtered list | MISSING | works (by code) |
| "Update views" (dialog): "Views the post shows now" (number), screenshot (file), proof link (url), submit | creator, window open and not rejected | POST `/hub/campaign-posts/<id>/views` multipart (rate limited) | backend/server.js:567-577; `content.reportable`, `uploads.save`, `content.reportViews` | snapshot row and private proof file | post page with the new point | tests/content.test.js: "content 18: creator snapshots need proof, one at a time, inside the window; uploads are typed, sized and private" | works |
| "Open the post" (link, new tab) | all hub roles | external | content-views.js:131 | nothing | the social post | MISSING | works (by code) |
| Any of these forms in the owner read-only view | owner | POST to `<base>/hub/...` under `/admin/creators/<id>/view` | content-views.js (actions use `base`) | nothing | error page | MISSING | misleading, new (see hub-shell.md, read-only forms stay clickable) |

## Jobs
### Earn from a campaign
1. Open "Campaigns", pick one . proof: tests/content.test.js: "content 16: creators cannot reach each other's posts, accounts or drafts; admin and CSRF guards hold"
2. Accept the terms . proof: MISSING (HTTP)
3. "Join campaign" or "Apply" . proof: MISSING (HTTP)
4. Connect the platform account in Settings . proof: tests/social.test.js: "social 1: Instagram login links the account, activates it, keeps the token sealed and refuses reuse and other creators"
5. "Submit a post" . proof: MISSING (HTTP success)
6. "Update views" with a screenshot . proof: tests/content.test.js: "content 18: creator snapshots need proof, one at a time, inside the window; uploads are typed, sized and private"
7. Earnings for the post show on Earnings . proof: tests/content.test.js: "content 11, 12: seat commission and content lines share one AUD request; cancel, pay, payAll and clawback netting agree"
Job proof: MISSING end to end over HTTP (functions are tested). Status: works (by code).

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| "Earned on this post · AUD", counted views | post data (content-views.js:131) | Earnings page lists the same `content_earnings` lines (apps/creator-portal/backend/portal-pages.js:160). Agrees |
| Budget meter | `content.remaining(k)` (content-views.js:91) | Console campaign table uses the same spend. Agrees |
