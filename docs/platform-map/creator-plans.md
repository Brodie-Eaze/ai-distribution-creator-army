# Creator plans: plan, draft, review, post

Purpose: the team writes a plan for one creator and sends it. The creator sends a draft of each piece. The team approves it, asks for changes or declines it. The creator posts it and pastes the live link.
Rules: backend/lib/plans.js. Tables: `plan_items`, `plan_drafts` (database/migrations/078-creator-plans.sql, then 079-draft-decisions.sql). Pages: apps/admin-portal/backend/plan-views.js and apps/creator-portal/backend/plan-pages.js.
Proof for everything below: tests/creator-plans.test.js.

## States
| State | When | What happens next |
|---|---|---|
| Not sent | added, team only | "Send plan" |
| To make | sent, no draft | the creator sends a draft |
| In review | the latest draft is pending | the team decides |
| Changes needed | the team asked for changes, one per line | the creator ticks each change and sends a new version, with an optional note |
| Declined (`closed`) | the team declined it with a reason | finished. No more versions and no edits. The creator is told not to post it |
| Declined (`declined`) | declined before migration 079 | the creator can still send a new version, because that is what they were told |
| Approved | the latest draft was approved | the creator posts it and pastes the link |
| Posted | live link saved | finished |

## Controls
| Control | Role | Route / method | What it changes |
|---|---|---|---|
| "Add to plan", "Edit", "Remove" | staff with Creators edit | POST `/admin/creators/<id>/plan/add`, `/plan/<item>/save`, `/plan/<item>/remove` | the plan item. No edits once approved. No removal once posted |
| "Send plan" | staff with Creators edit | POST `/admin/creators/<id>/plan/send` | every unsent item is sent, one email and one push |
| "Approve", "Ask for changes", "Decline" | staff with Content edit | POST `/admin/drafts/<id>/approve`, `/changes`, `/decline` (the last two need a reason) | the draft, one email and one push. A second decision gets 409 |
| "Send for review", "Send new version" | creator, after the agreement and the rules check | POST `/hub/plan/<item>/draft` (multipart, 10 an hour) | a new draft version |
| "Mark as posted" | creator, approved item | POST `/hub/plan/<item>/posted` | the live link, and one post on the creator's count |

Drafts (`/admin/drafts`) has four views: Waiting, Changes needed, Approved and Declined (`?v=`). A piece is listed once, under its latest draft.
A draft that has waited more than five days reads "Overdue" on Drafts and Tasks. It is never approved by waiting.
When setup is finished and a piece is on the plan, the finish screen opens that piece.

## Migration 079 and old declines
Before 079 there was one kind of decline. The creator's page, Home, email and push, the team's confirmation and the upload rule all said to send a new version. Some reasons may still have meant no. The data cannot tell, so no old row is changed: status, reason, reviewer and dates stay, and the creator can still reply.
The `creator.draft_declined` email has always said a draft needs a change, so it is now sent for "Ask for changes". A final decline sends `creator.draft_closed`. An owner's edits to the old email therefore keep their meaning.
Rolling the code back does not need the database rolled back: the older code runs on the 079 tables. While it runs, a piece with changes asked for reads "To make" without the list, and a final decline can take a new version again. Nothing is lost, and both read correctly once the newer code is back.

Erasing a creator removes their draft rows and writes each video down in `draft_cleanup`, in one transaction. The video is deleted straight after. If that fails, or the server stops, the hourly run finishes it, and the creator's page says so until then. A video another creator's draft also uses is kept.

A video is also written down before it gets its real name, and crossed off when its draft is saved. If the server stops in between, the next hourly run removes it, unless a retry has saved it. Saving and deleting the same video take turns through a database lock on its name, so neither can undo the other. A video no draft uses opens for nobody.

**Never run this release beside the earlier build of plans (721a8d95, never deployed).** That build names the file first and takes no lock, so a delete here can land between its file and its row and leave a draft with no video. Stop it fully first. The live release has no drafts, so it is not affected.

If a creator is erased while rolled back to a release without plans, their drafts stay until the newer release runs again. Its first hourly run removes them. Applicant files are different and are not deleted: see [public-apply.md](public-apply.md).

## Files
Drafts are private: `/drafts/<file>` opens for staff with Content view and for the creator who sent the file. MP4, MOV, PNG, JPEG or WebP, up to 100 MB. The session, item and size are checked before the body is read. The file is written to disk as it arrives, under a temporary name ending `.part`, and takes its real name only as the draft is saved.
- One upload at a time for each creator, three in all for each server process. A refusal for either reason does not use up one of the ten an hour.
- An upload that goes quiet for 30 seconds is let go. A dropped one is cleared at once and can be sent again.
- Uploads are refused when the disk has less than 900 MB free: one full file for each of the nine places, three here and six on the application form.
- A failed upload clears its own temporary file. A crash part way through leaves one behind, and nothing deletes it automatically, because its age cannot prove another process is not still writing it.

Any other request body has 15 seconds to arrive. An upload has 15 minutes.
Each file is deleted 90 days after the piece is finished with: posted, removed, or the draft decided, whichever is last (`expire`, checked every hour). A draft still in review keeps its file. The caption, decision, reason and post link stay.
Erasing a creator deletes their drafts, and each file no other draft uses.

## Open
- The iPhone app has the same plan, upload and approval steps as the portal, through the same server code and the same upload limit. A draft's notification opens its piece.
- The app cannot play a sent video in place, because it has no video player installed. It opens the video through the share sheet.

## Emails about plans and drafts

- The plan email and the decision email are queued in the same transaction as the change, one per key. The plan page always shows the change, whatever happens to the email.
- No provider connected: account emails to creators and applicants wait in the queue and go once when a provider is connected. Setup reminders expire after two days and one-use links expire with the link. Workshop, workflow and team messages keep the log adapter.
- "Sent" means the provider took it. Only the provider's own delivery report makes it "delivered".
- Temporary failures are tried up to six times. After that, and for permanent refusals, the team sees it and can send it again. Bounced and blocked addresses get no button, and the block list is read again at every try.
- Postmark does not support idempotency keys (its support page, read 16 Dec 2026), so when its answer is lost the retry can arrive as a second copy. The message is marked `unsure` and the page says it may arrive twice.
- The reviewer sees the exact caption the creator copies, with `#ad` at the start, and the words as submitted when they differ.

- When `#ad` is added at the start, a lone `#ad` that only closes the caption is left out of the copy. One that is part of a sentence stays. The saved words are never changed (`withAd`, apps/creator-portal/backend/portal-data.js; proof: tests/push.test.js).
