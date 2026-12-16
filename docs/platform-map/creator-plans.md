# Creator plans: plan, draft, review, post

Purpose: the team writes a plan for one creator and sends it. The creator sends a draft of each piece. The team approves or declines it. The creator posts it and pastes the live link.
Rules: backend/lib/plans.js. Tables: `plan_items`, `plan_drafts` (database/migrations/078-creator-plans.sql). Pages: apps/admin-portal/backend/plan-views.js and apps/creator-portal/backend/plan-pages.js.
Proof for everything below: tests/creator-plans.test.js.

## States
| State | When | What happens next |
|---|---|---|
| Not sent | added, team only | "Send plan" |
| To make | sent, no draft | the creator sends a draft |
| In review | the latest draft is pending | the team decides |
| Declined | the latest draft was declined with a reason | the creator sends a new version |
| Approved | the latest draft was approved | the creator posts it and pastes the link |
| Posted | live link saved | finished |

## Controls
| Control | Role | Route / method | What it changes |
|---|---|---|---|
| "Add to plan", "Edit", "Remove" | staff with Creators edit | POST `/admin/creators/<id>/plan/add`, `/plan/<item>/save`, `/plan/<item>/remove` | the plan item. No edits once approved. No removal once posted |
| "Send plan" | staff with Creators edit | POST `/admin/creators/<id>/plan/send` | every unsent item is sent, one email and one push |
| "Approve", "Decline" | staff with Content edit | POST `/admin/drafts/<id>/approve`, `/decline` (reason required) | the draft, one email and one push. A second decision gets 409 |
| "Send for review", "Send new version" | creator, after the agreement and the rules check | POST `/hub/plan/<item>/draft` (multipart, 10 an hour) | a new draft version |
| "Mark as posted" | creator, approved item | POST `/hub/plan/<item>/posted` | the live link, and one post on the creator's count |

## Files
Drafts are private: `/drafts/<file>` opens for staff with Content view and for the creator who sent the file. MP4, MOV, PNG, JPEG or WebP, up to 100 MB. The session, item and size are checked before the body is read. Three uploads at a time, because each is held in memory.
Any other request body has 15 seconds to arrive. An upload has 15 minutes.
Each file is deleted 90 days after the piece is finished with: posted, removed, or the draft decided, whichever is last (`expire`, checked every hour). A draft still in review keeps its file. The caption, decision, reason and post link stay.
Erasing a creator deletes their drafts, and each file no other draft uses.

## Open
- The iPhone app has no plan screens. Its notifications open Home.
