# Content Rewards build spec (Creator Army)

Build packet for the Creator Army portal at `/Users/Brodie/ai-distribution-creator-army/creator-portal-build`. Written 12 Dec 2026 from:
- `research/contentrewards-teardown.md` (cited as CR with its section number)
- `WHOP-TEARDOWN.md` sections 2.2, 2.3, 3.1, 3.2, 4 and 5 (cited as Whop)
- `research/whop-design-tokens.md` (cited as Tokens)
- the app as it stands: `db/migrations/001` to `008`, `lib/payouts.js`, `lib/payments.js`, `lib/hub.js`, `lib/rules.js`, `lib/security.js`, `lib/input.js`, `lib/runtime.js`, `server.js`

AI Distribution is the only brand. It runs campaigns that pay creators for posts about the free workshop. This sits next to the existing 5% seat commission and does not change it.

## 0. Ground rules for the builder

1. No invented numbers. Rates, budgets, minimum and maximum payout, minimum views, tracking window, review deadline, submit window, post caps and connector schedules are entered by the owner per campaign or per connector. The code has no defaults for any of them. Blank stays blank, and a campaign cannot launch until every required number is entered (zero is a valid entry where the field allows it). Test fixtures may use any values but must live in tests only.
2. Money is integer cents (`bigint`), AUD only. Use BigInt for any multiplication, as `lib/rules.js` already does.
3. The system never moves money. Content earnings go through the existing manual payout flow: the creator requests, the owner pays outside the app and marks it paid with a reference.
4. Follow the house patterns. Use plain Node `http` routing in `server.js`, `lib/*` modules and `transaction()` from `lib/db.js`. Use `fail(status, message)` from `lib/store.js` and `admin_audit` rows written inside the same transaction as the change. Every POST is CSRF-checked: creators through `checkCsrf(b, c.ca_creator)`, the owner through `checkCsrf(b, c.ca_admin)`. Machine endpoints use bearer tokens instead (section 2).
5. PII first. Social handles and application pitches are encrypted with `privacy.encrypt(value, context)`. Handles get an HMAC for uniqueness and matching, the same way email works today. Connector secrets are encrypted and never shown back. No buyer or creator identity goes to any connector: connectors receive public post URLs only.
6. Every new piece of non-trivial logic gets a test (section 8).

---

## 1. Scope

### 1.1 Priority

| Item | Priority |
|---|---|
| Campaigns with CPM and per-post payout, owner builder, lifecycle draft, live, paused, ended | P0 |
| Campaign board (task card grid), campaign page, join (open) or apply (application) | P0 |
| Self-declared accounts per platform with an owner verification flag | P0 |
| Submit a post URL: once per post ever, inside the submit window, from a declared account | P0 |
| View snapshots as a time series with source recorded. Paths: creator screenshot URL, connector ingest, API adapters | P0 |
| Connector registry, Connectors console page, encrypted keys, ingest endpoint with tokens | P0 |
| Apify REST adapter, YouTube Data API adapter | P0 |
| Claude skill that fetches views through MCP connectors and posts to the ingest endpoint | P0 |
| Owner MCP server at `/mcp`: read tools plus approve and reject | P0 |
| Review queue: approve, reject with existing reason codes, ban from campaign, flag; overdue shown first | P0 |
| Simple fraud heuristics: view drop, view jump (once Brodie sets the multiple), reused proof URL | P0 |
| Earnings into the existing payout ledger with the 14-day hold, payout requests, mark paid, clawback | P0 |
| Budget drawdown with auto-pause when spent, top-up (increase only) | P0 |
| Campaign performance table: spend, views, submissions, effective rate per 1,000 | P0 |
| Screenshot upload (image stored by the app) instead of a proof URL | P1 (needs a storage decision, D6) |
| Oldest-first review enforcement (CR `review_order_required`) | P1 |
| Appeals, one per decision (CR 5.7) | P1 |
| Bio-code account verification through a connector `verifyAccount` | P1 |
| Bell notifications for campaign events | P1 |
| Daily spend and views chart per campaign | P1 |
| Official TikTok and Instagram API adapters | P2 (they need each creator's own OAuth grant, see 2.4) |
| Retainer and pool payout models | P2 |
| Per-platform rates and per-country rates | P2 |
| Pre-approval drafts (CR 3.6) | P2 |

### 1.2 Payout models

Names follow the CR API enum `cpm | per_post | retainer | pool` (CR 3.3).

- cpm. Pays per 1,000 verified views on an approved post. `earned = floor(verified_views * rate_cents / 1000)`. Nothing is earned until verified views reach `min_views` and `earned` reaches `min_payout_cents`. The result is capped at `max_payout_cents` per post and by the campaign's remaining budget. Floor rounding means the program never overpays by a fraction of a cent.
- per_post. Pays `rate_cents` once when the post is approved, provided verified views have reached `min_views`. When the owner enters zero for `min_views`, approval alone pays. Capped by remaining budget. `min_payout_cents` and `max_payout_cents` must be null for per_post (CHECK in SQL).
- retainer and pool are P2. Migration 009 only allows `cpm` and `per_post`. A later migration widens the CHECK once those models are specified. Sketch for later: retainer is a fixed amount per cycle for a set number of deliverables, application access only (CR 5.2). Pool is a pot split by counted views when the owner ends it (CR 5.2).

### 1.3 Campaign fields

Owner-entered. None have defaults. The CR column gives the name used in the teardown.

| Column | Type | Required to launch | CR name (section) | Notes |
|---|---|---|---|---|
| `title` | text, 1 to 120 | yes | `name` (3.2) | |
| `brief` | text, up to 10,000 | yes | requirements, `briefCounts` (3.2) | The written rules are the only valid grounds for rejection (CR 5.2 step 4) |
| `platforms` | text[] subset of tiktok, instagram, youtube, x, facebook | at least one | `platforms` (3.3) | Locked after launch |
| `access` | open or application | yes | `access` (3.3) | Locked after launch |
| `payout_type` | cpm or per_post | yes | `type` / `payoutType` (3.3) | Locked after launch |
| `budget_cents` | bigint > 0 | yes | `budget` (3.2) | After launch it can only grow, through top-up (CR 3.3 rule 6) |
| `spent_cents` | bigint, maintained by the app | n/a | `spent` (3.2) | Never above `budget_cents` (CHECK) |
| `rate_cents` | bigint > 0 | yes | `rate` (3.2) | CPM: per 1,000 views. Per post: per approved post |
| `min_payout_cents` | bigint >= 0 | yes for cpm | `min_payout` (3.2) | Null for per_post |
| `max_payout_cents` | bigint > 0 | yes for cpm | `max_payout` (3.2) | Null for per_post |
| `min_views` | bigint >= 0 | yes | `min_views` (3.2) | Zero means no minimum, entered on purpose |
| `max_posts_per_creator` | int > 0 or blank | no | `postCap` (3.1) | Blank means no cap |
| `tracking_window_days` | int > 0 | yes | `paidViewDays` (3.1), tracking window (5.5) | Snapshots after `submitted_at + window` are refused |
| `review_deadline_days` | int > 0 | yes | review deadline (5.6) | Sets `review_due_at` on each submission |
| `submit_window_hours` | int > 0 | yes | 30-minute window (5.4) | The creator-declared `posted_at` must fall inside this many hours before submitting |
| `starts_at`, `ends_at` | timestamptz | yes | `planned_launch_at` (3.2) | `ends_at > starts_at` |
| `status` | draft, live, paused, ended | n/a | active, paused, archived (3.3) | Mapping: live = CR active, ended = CR archived |
| `pause_reason` | manual or budget_exhausted | set while paused | webhook cause `budget_exhausted / manual` (4.3) | |

Edits after launch: the rate, minimums, maximum, post cap, windows, deadline, brief and end date can change. Changes apply to posts submitted afterwards, because each submission copies its terms at submit time (CR `terms`, 3.5). `payout_type`, `platforms` and `access` are locked. `budget_cents` can only increase.

### 1.4 Lifecycle

1. draft. Owner-only. Every field is editable.
2. draft to live (Launch). Every required field must be set. For cpm, `max_payout_cents <= budget_cents` (CR validation in 5.2). For per_post, `rate_cents <= budget_cents`. Sets `launched_at`. If `starts_at` is in the future the campaign shows on the board as "Opens <date>", and joining and submitting are refused until then.
3. live to paused. Either the owner pauses it (`manual`) or the remaining budget reaches zero during an accrual (`budget_exhausted`). Paused stops new joins and submissions. Snapshots and accrual on posts already submitted carry on, still capped by budget, because CR keeps approved money settling while paused (Whop 2.3).
4. paused to live (Resume). Refused while remaining budget is zero. A top-up on a `budget_exhausted` campaign does not resume it automatically. The owner presses Resume.
5. live or paused to ended. The owner ends it, or `ends_at` passes. The status is written lazily: every read and write that loads a campaign calls `effectiveStatus(c, now)`, and any write transaction that finds `ends_at <= now` on a live or paused campaign sets `status='ended', ended_at=now()` with an audit row. Ended blocks joins and submissions. Snapshots and accrual continue for posts already submitted until each one's tracking window closes (CR 5.8 step 9).
6. There is no unended state and no delete. A draft can be deleted only if it has no members and no submissions.

### 1.5 Creator flow

1. Board. Campaigns at `/hub/campaigns` show as a task card grid (section 7). Live campaigns appear, plus paused or ended ones the creator has joined. Drafts never show and return 404 by id.
2. Campaign page. `/hub/campaigns/:id` shows the brief, the payout terms, platforms, budget left and dates, then one primary action chosen by a state machine adapted from CR 5.3 step 7:
   1. Not started (`starts_at > now`): `opens` (disabled, shows the date).
   2. Ended, or paused: `closed` (disabled).
   3. Content terms not accepted: `acceptTerms` (D1).
   4. Open access: not a member gives `join`. Joined gives the base state.
   5. Application access: no row gives `apply`. `applied` gives `pendingReview`. `declined` gives `notEligible`. `approved` gives the base state.
   6. `banned` gives `notEligible`.
   7. Base state: no active declared account on any campaign platform gives `addAccount`. Post cap reached gives `postCap`. Remaining budget is zero gives `closed`. Otherwise `submit`.
3. Join or apply. Join is immediate. Apply stores a pitch of up to 1,000 characters (encrypted) and waits for the owner. A creator may leave before their first submission in that campaign (CR 5.3 step 11).
4. Accounts. At `/hub/accounts` the creator declares a handle per platform. It shows as "Not verified" until the owner verifies it. Only the owner sets the verified flag. P1 adds a connector-backed bio-code check. A handle can belong to only one creator at a time. An account used by any submission cannot be removed. The creator sees "Used by a post" instead.
5. Submit at `/hub/campaigns/:id/submit` takes the account, the post URL, when it was posted, and the box "I've read the requirements" (CR 5.4 wording adapted). Server checks, in order, each a refusal with a plain message. Codes follow CR 3.5 submit reasons:
   1. membership allows submitting and the campaign is live and started (`campaign_closed`)
   2. the account belongs to this creator, is not removed, and its platform is on the campaign (`unlinked_account`)
   3. the URL parses to a known post pattern for that platform (`unsupported_platform`)
   4. for TikTok and X, where the handle is in the URL, the handle's HMAC matches the account's (`unlinked_account`)
   5. `posted_at` is not in the future and not earlier than `now - submit_window_hours` (`post_age`). This is self-declared and the owner checks it in review.
   6. the post cap is not reached (`post_cap`)
   7. the post key has never been submitted to any campaign, in any status (`duplicate_post`). The unique index is the final guard against races.
6. My posts. `/hub/campaign-posts` lists submissions with status, verified views, earned, and the next available date. `/hub/campaign-posts/:id` shows the timeline: submitted, each view snapshot (reported, verified with count, or refused with note, plus its source), approved or rejected with reason, each earning line (added, capped by max or budget, available on date, paid with date, reversed or clawed back).
7. Update views. On a pending or approved post inside its tracking window, the creator enters the current view count and an https link to a screenshot that shows the count (P1: upload). Only one creator snapshot can wait for review per post at a time.

### 1.6 View tracking: the honest limitation

We do not have creator-authorised platform API access, so we cannot read a creator's own analytics. View counts come from three places, each recorded on the snapshot:
- creator: a count the creator typed with a screenshot link. It can be faked, so the owner must verify it.
- connector: a public view count fetched by a connector (Apify REST, YouTube Data API, or the Claude MCP skill through the ingest endpoint). These are public counts read on a schedule, so they lag the platform (CR 5.5 step 1). Scrapers can break or be blocked. They show what the platform displays publicly, which may include inflated views that a scraper cannot detect.
- owner: a count the owner enters directly in review.

None of these is proof of real human views. CR uses a third-party bot score (CR 5.5). We do not invent one. Fraud defence here is limited to owner review, manual flags, the heuristics in 1.7, the tracking window, the hold period, and clawback.

Counting rule: a submission's counted views are the maximum `verified_views` among its verified snapshots with `observed_at <= submitted_at + tracking_window_days`. Earnings never go down because of a lower count. A lower count raises the `view_drop` heuristic instead.

### 1.7 Review (owner)

Queue at `/admin/campaign-review`. Overdue items (`review_due_at < now`) come first, then the rest oldest first. Pending snapshots are listed under their post. Actions:
- Approve post. Refused if the account is not verified ("Verify the account first") or the post is flagged. Sets `approved_at` and runs accrual.
- Reject post. Reason code from the existing `hub.REJECT_REASONS` (`requirements_not_met`, `missing_or_unclear_proof`, `wrong_or_unrelated_submission`, `fake_or_manipulated_proof`, `policy_or_safety_issue`, `other`). The note is required for `other` and capped at 500, the same as `hub.review`. If the post was approved, the reversal in 1.8 runs.
- Ban from campaign. Requires a reason code. Rejects this post and every other pending post by the creator in this campaign, and sets the membership to `banned`. Approved posts are left alone. The owner rejects them one by one if needed. CR goes further and returns approved but unpaid money (CR 5.8 step 9). See D7.
- Flag and unflag. A flag needs a note. A flagged post cannot be approved and its earning lines are held (not available) until unflagged. The flag sits beside status and never rewrites it (CR 3.5, `flagged` separate from `status`).
- Verify a snapshot. The owner enters the count the evidence shows, which may differ from the reported number, and confirms. Or refuses it with a note. Verifying on an approved post runs accrual.
- Verify an account. A toggle on the account. Unverifying is refused while the account has an approved post with unpaid earnings.

Heuristics. Each one sets `heuristic` on the snapshot. On verification or connector arrival it also flags the post with that cause, so a person decides:
1. `view_drop`: the new count is lower than the post's current counted views.
2. `view_jump`: the new count is more than `VIEW_JUMP_MULTIPLE` times the previous counted views. `VIEW_JUMP_MULTIPLE` lives in `lib/rules.js` as `null`, which turns this check off, until Brodie sets it (D4).
3. `proof_reused`: the same `proof_url` already appears on another snapshot.

### 1.8 Earnings, budget and the payout ledger

New table `content_earnings`, parallel to `commissions`. A separate table keeps the commission joins to `payments` intact.

Accrual is `contentRewards.accrue(db, submissionId)`, called after approve, snapshot verification, connector snapshots on approved posts, and top-up. In one transaction:
1. Lock the campaign row (`SELECT ... FOR UPDATE`), then the submission row. Always lock in this order to avoid deadlocks.
2. Return unless the submission is approved and not flagged.
3. `target` = the model formula from 1.2 using the submission's copied terms and counted views.
4. `accrued` = sum of `amount - reversed_amount` over the submission's non-clawback lines.
5. `delta = target - accrued`. Return if it is zero or less.
6. `grant = min(delta, budget_cents - spent_cents)`. If `grant > 0`, insert a line (`capped='budget'` when `grant < delta`, `capped='max_payout'` when the cpm formula was clipped by the max) and run `UPDATE content_campaigns SET spent_cents = spent_cents + grant`. The CHECK `spent_cents <= budget_cents` is the database-level backstop.
7. If `budget_cents - spent_cents` is now 0 and the status is live, set `paused / budget_exhausted` and write an audit row.

A top-up runs accrual for every approved post in the campaign in `approved_at` order, so any shortfall from a budget cap is paid oldest first.

States reuse the commission vocabulary so `lines()`, `totals()` and the UI stay uniform. `pending` means held or inside the hold window. `available` is derived. Then `paid`, `reversed` and `clawback_owed`.
- A line is available when `status='pending'`, `ts + HOLD <= now` (HOLD = `COMMISSION_HOLD_DAYS`, 14 days, from `lib/rules.js`), the submission is not flagged, and the submission is still approved.
- Payout rounds are simplified to the hold rule. CR pays in rounds of 7 days earning plus a 3-day hold (CR 5.8). We pay each earning line once it has been held 14 days, through the normal payout request. That is a simplification, chosen on purpose.

Rejection after approval (`contentRewards.reverse(db, submissionId)`), in the same transaction as the reject:
1. Every `pending` line becomes `reversed` with `reversed_amount = amount`, and `spent_cents` drops by the total. Money not yet paid goes straight back to the budget.
2. Lines that are `paid` or sit on an open payout request: for the paid total, insert one `clawback_owed` line with `amount = -paid_total` (one per submission ever, enforced by a unique index). Lines linked to an open `requested` payout make the reject fail with 409 "Cancel the open payout request first". That mirrors how `markPaid` refuses changed amounts.
3. A `clawback_owed` line is netted against the creator's next payout or marked recovered, exactly like seat clawbacks. When it is settled, `spent_cents` drops by its absolute value, because only then has the money come back.

Budget invariant (tested): `spent_cents = sum(amount - reversed_amount) over non-clawback lines + sum(amount) over settled clawback lines` for each campaign.

Changes to `lib/payouts.js`. All of these are in scope and each needs a test:
- add `contentRows(db, creatorId)` returning lines joined to submission (flagged, status) and campaign title
- `contentState(r, now)` mirrors `commissionState` using `ts + HOLD`, the flag and the approved status
- `lines()` and `totals()` take both lists. Content lines get `kind: 'content'`, `campaign`, `submission_id`. A content reversal appears as its own negative line, as now.
- `requestPayout`: also collect available content lines and open content clawbacks, sum them into the same AUD request, and link them through `content_earnings.payout_request_id` with the same "nobody took it since" guard as `link()`.
- `markPaid`: the covered sum includes content lines. Mark them paid. Settle content clawbacks and lower `spent_cents` for each.
- `cancel`: unlink content lines.
- `payAll`: include payable content lines and open content clawbacks.
- `settleClawbacks`: include content clawbacks and lower `spent_cents`.
- `hub.pendingPayouts`: union content lines, keeping the filter identical to `payAll` (the existing comment says so).
- The creator's `/hub/payouts` and the CSV show content lines labelled with the campaign title.

### 1.9 Console campaign builder and performance

- `/admin/campaigns`: one table of all campaigns with columns title, status, payout type, budget, spent, remaining, verified views, submissions (pending, approved, rejected), effective rate per 1,000, overdue reviews. A "New campaign" button.
- Effective rate per 1,000 = `spent_cents * 1000 / counted views of approved posts`. Show a dash when views are zero.
- `/admin/campaigns/new` and `/admin/campaigns/:id`: the builder as one form in four sections (Details, Payout, Rules and windows, Dates). Save as draft, Launch, Pause, Resume, End, Top up. Fields locked after launch render read-only with the reason.
- `/admin/campaigns/:id` also shows the performance table for that campaign, plus members (applied, joined, approved, declined, banned) with Approve, Decline and Ban actions.

---

## 2. Connectors

Account checks (P1) and view counts reach the app through connector plugins. Order of preference: an MCP connector, then an official API where one exists for public data, then the manual screenshot path as the fallback.

### 2.1 Plugin interface

Each connector is a file `lib/connectors/<id>.js`. `lib/connectors/index.js` holds a static registry: a fixed `require` list, never a path built from input.

```js
module.exports = {
  id: 'apify',                       // matches connectors.id
  label: 'Apify',
  platforms: ['tiktok', 'instagram', 'youtube', 'x', 'facebook'],
  kind: 'api',                       // 'mcp' | 'api' | 'manual'
  fields: [                          // drives the console form
    { key: 'token', label: 'API token', secret: true, required: true },
    { key: 'actor_tiktok', label: 'TikTok actor id' },
    { key: 'views_field', label: 'Dataset field holding the view count' }
  ],
  // kind 'api': fetch public counts for a batch of posts. Gets only { submission_id, platform, post_url }.
  async fetchViews(posts, config, { fetch, signal }) { /* returns [{ submission_id, views, observed_at, external_id }] */ },
  // kind 'mcp': validate and normalise a batch posted to /api/connectors/views
  ingest(body) { /* returns [{ submission_id, post_url, views, observed_at, external_id }] or throws 400 */ },
  // optional, P1: async verifyAccount({ platform, handle, code }, config, ctx) -> { found, bioHasCode }
};
```

Files in P0:
- `manual.js`: kind `manual`, all platforms. No fetch. Represents the creator screenshot path so it can be switched on and off like the others.
- `apify.js`: kind `api`. Calls Apify's REST API at `https://api.apify.com/v2/acts/{actorId}/run-sync-get-dataset-items` with the token in an `Authorization: Bearer` header, never in the query string. The owner enters the actor id per platform and the dataset field that holds the view count. We do not pick actors. Sends only post URLs. Each count must be a safe non-negative integer or the item is dropped and counted as an error.
- `youtube.js`: kind `api`, platform youtube. YouTube Data API `videos.list` with `part=statistics` and the owner's API key, reading `viewCount` for public videos.
- `claude-mcp.js`: kind `mcp`, all platforms. Implements `ingest` for the skill in 2.5.
- `tiktok.js`, `instagram.js` (P2 stubs): kind `api`. As we read the public docs, TikTok's Display API and the Instagram Graph API only return view or insight data with the account owner's own OAuth grant. TikTok's Research API is restricted to approved researchers. Until creators connect with OAuth, these report the status `needs_creator_oauth` and fetch nothing. Confirm against current platform docs before building P2.

Network rules for adapters: fixed hosts only, a timeout through `AbortSignal`, no redirects followed to other hosts, and errors stored as a short sanitised message with no secrets or response bodies.

### 2.2 Registry and the Connectors console page

Table `connectors` (section 3) has one row per module, created on boot if missing, with `enabled=false` and `status='unconfigured'`.

`/admin/connectors` shows a table with one row per connector: label, kind, platforms, an Enabled toggle, Auto-verify toggle, status (`unconfigured`, `ok`, `error`, `disabled`, `needs_creator_oauth`), last successful run, and last error. Each row expands to:
- Self-serve fields from `fields`. Secret fields show "Set" or "Not set" and never the value. A blank secret field on save keeps the stored value. "Clear" removes it. Values are stored as one encrypted JSON blob in `config_enc` with context `connectors.config:<id>`.
- Test runs `fetchViews` on one live post, or reports "no live posts", and stores the status.
- Fetch now runs the sweep for this connector.
- Tokens (for kind `mcp`): Issue, Rotate and Revoke. The token is shown once on issue or rotate and never again.

Auto-verify (default off): when on, snapshots from this connector arrive `verified` and run accrual. When off they arrive `pending` for owner review. Heuristics apply either way. It defaults off because that is the safe choice, not a figure.

Sweep: `connectors.sweep(pool, env, log)` runs each enabled `api` connector over approved and pending posts on its platforms whose tracking window is open. It is wired into `lib/runtime.js` the same way `reconcileFees` is, on a timer whose interval Brodie sets (D5). Until it is set, only Fetch now runs. Results go through `recordSnapshot` (2.6).

### 2.3 Tokens

`connector_tokens` stores `sha256(token)` only, using the existing `tokenHash`. Format `cak_<purpose>_<random>`, where random is `token()` from `lib/security.js` (32 random bytes, base64url).
- Purposes: `ingest` (bound to one connector, scope `views:write`) and `mcp` (owner MCP, scopes from `campaigns:read`, `submissions:read`, `submissions:review`).
- Lookup: hash the presented token, find the row by `token_hash` where `revoked_at IS NULL`, then confirm with `secretEqual` on the hashes. Missing, unknown and revoked tokens all return 401 with no detail.
- Rotate: one transaction revokes the old row and inserts the new one, with an audit row. The old token fails at once.
- `last_used_at` is updated on each successful call.

### 2.4 Ingest endpoint

`POST /api/connectors/views` (P0)

Request:
- `Authorization: Bearer cak_ingest_...`
- `X-CA-Timestamp: <unix seconds>`. Refused with 401 if more than 300 seconds from server time. That is the same tolerance `verifyStripe` uses.
- `Content-Type: application/json`, body within the existing 20,000-byte `readBody` limit:

```json
{ "snapshots": [
  { "external_id": "string, 1 to 200 chars, unique per connector",
    "submission_id": 123,
    "post_url": "https://...",
    "views": 4567,
    "observed_at": "2026-12-12T03:00:00.000Z" } ] }
```

Rules:
1. Rate limit on `limited('ingest:' + tokenId)` from the existing `rateLimiter` (5 requests per 10 minutes per key today). If the skill needs more, Brodie raises it (D5).
2. Auth before parsing the body. The connector must be enabled, and the token purpose must be `ingest` for that connector.
3. Each snapshot is handled on its own and gets a result:
   - `accepted`
   - `duplicate`: `(connector_id, external_id)` was already stored (`ON CONFLICT DO NOTHING`). This makes replays harmless.
   - `stale`: `observed_at` is not newer than this connector's latest snapshot for the post.
   - `refused` with a reason: `unknown_submission`, `url_mismatch` (the URL's post key differs from the submission's), `outside_window`, `future_time`, `bad_views`, or `submission_rejected`.
4. Response 200 `{ "results": [ { "external_id", "result", "reason" } ] }`.
5. One audit row per request: action `connector ingest`, target `<connector id>`, detail `accepted n of m`. Bodies and URLs are not logged.

`GET /api/connectors/work` (same token, same auth) returns what to fetch: `{ "posts": [ { "submission_id", "platform", "post_url", "tracking_ends_at" } ] }` for pending and approved posts on the connector's platforms with the window open. It carries no creator identity.

### 2.5 Claude skill: content-rewards-view-sync

Path: `/Users/Brodie/ai-distribution-creator-army/skills/content-rewards-view-sync/SKILL.md`, with a non-secret `config.json` beside it. Run it as a Claude scheduled task. Scheduled tasks only run while the Mac app is open.

Inputs:
- `config.json`: `base_url` (the app's Railway URL), the MCP actor or tool to use per platform as chosen by Brodie, the result field holding views, and the batch size (bounded by the 20,000-byte body limit).
- The ingest token read at run time from the macOS Keychain (`security find-generic-password -s creator-army-ingest -w`). It is never in the file, never in chat, and never printed.

Steps:
1. Read the token from the Keychain. Stop with a clear message if it is missing.
2. `GET {base_url}/api/connectors/work` with the bearer token and timestamp header.
3. Group posts by platform. For each, call the configured MCP connector (for example an Apify MCP actor for TikTok, Instagram or YouTube) with the post URLs only.
4. Map each result to `{ external_id: "<run id>:<submission_id>", submission_id, post_url, views, observed_at: <time of the fetch> }`. Drop any item without a whole-number view count.
5. POST in batches to `/api/connectors/views` with a fresh `X-CA-Timestamp` per request. Space requests to fit the rate limit.
6. Report counts per result type to the session. Never report URLs together with creator names, since the skill never sees names.

Contract: the request and response in 2.4. The `external_id` scheme makes a re-run of the same fetch a no-op.

### 2.6 recordSnapshot

`contentRewards.recordSnapshot(db, { submissionId, sourceKind, connectorId, externalId, views, observedAt, proofUrl })` is shared by the creator form, the owner, the sweep and ingest:
1. Lock the campaign, then the submission (the same order as accrual).
2. Refuse rejected submissions and observations outside `[submitted_at, submitted_at + window]` or in the future.
3. Compute the heuristic against counted views and existing proof URLs.
4. Insert with status `verified` (owner source, or connector with auto-verify) or `pending`.
5. If verified and a heuristic fired, flag the post with that cause.
6. If verified, run `accrue` in the same transaction.

### 2.7 Owner MCP server at `/mcp`

Purpose: Brodie's own agents read the program and clear the review queue. It mirrors CR's MCP server where it fits (CR 4.4).

- Transport: Streamable HTTP, stateless, one JSON-RPC message per POST (CR 4.4). Methods `initialize`, `tools/list`, `tools/call`. No sessions, no SSE in P0. Body within the 20,000-byte limit.
- Auth: `Authorization: Bearer cak_mcp_...`, checked as in 2.3. Requests carrying an `Origin` header other than the app's own origin are refused (DNS rebinding guard). No CORS headers.
- Rate limit: `limited('mcp:' + tokenId)`.
- Every tool takes a required `intent` string (1 to 500 characters, as CR does). One audit row per call: action `mcp <tool>`, target `token:<id> <resource id>`, detail the intent.
- Scope check per tool. A missing scope returns a JSON-RPC error `insufficient_scope`.
- Money goes out as integer cents plus a `formatted` string, as CR's MCP does. Creators appear by `display_name` and `code` only. No handles, emails or payout details.

| Tool | Scope | CR equivalent | Notes |
|---|---|---|---|
| `list_campaigns` | campaigns:read | list_campaigns | filter status |
| `get_campaign` | campaigns:read | get_campaign | terms, budget, spent, remaining |
| `get_campaign_stats` | campaigns:read | get_campaign_budget, get_campaign_history | spend, counted views, submissions by status, effective rate per 1,000 |
| `list_submissions` | submissions:read | list_submissions | filters campaign, status, flagged, overdue |
| `get_submission` | submissions:read | get_submission | terms copy, counted views, earned |
| `get_submission_moderation` | submissions:read | get_submission_moderation | the timeline from 1.5 step 6 |
| `list_review_queue` | submissions:read | (none) | the same order as the console |
| `approve_submission` | submissions:review | approve_submission | the same function and guards as the console |
| `reject_submission` | submissions:review | reject_submission | `reason_code` from REJECT_REASONS required, `note` required for `other` |

Writes are idempotent by state: approving an approved post, or rejecting a rejected post with the same code, returns the current state with no change and no new ledger rows. Ban, flag, snapshot verification, connector settings and anything touching payouts stay console-only.

---

## 3. Data model: migration `db/migrations/009-content-rewards.sql`

```sql
-- Content Rewards: AI Distribution campaigns that pay creators for posts. Money in AUD cents.
-- No rate, budget, minimum or window has a default: the owner enters each one per campaign.

CREATE TABLE IF NOT EXISTS content_campaigns (
  id bigserial PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  brief text NOT NULL DEFAULT '' CHECK (length(brief) <= 10000),
  platforms text[] NOT NULL DEFAULT '{}' CHECK (platforms <@ ARRAY['tiktok','instagram','youtube','x','facebook']::text[]),
  access text NOT NULL CHECK (access IN ('open','application')),
  payout_type text NOT NULL CHECK (payout_type IN ('cpm','per_post')),
  currency text NOT NULL DEFAULT 'aud' CHECK (currency = 'aud'),
  budget_cents bigint CHECK (budget_cents > 0),
  spent_cents bigint NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
  rate_cents bigint CHECK (rate_cents > 0),
  min_payout_cents bigint CHECK (min_payout_cents >= 0),
  max_payout_cents bigint CHECK (max_payout_cents > 0),
  min_views bigint CHECK (min_views >= 0),
  max_posts_per_creator int CHECK (max_posts_per_creator > 0),
  tracking_window_days int CHECK (tracking_window_days > 0),
  review_deadline_days int CHECK (review_deadline_days > 0),
  submit_window_hours int CHECK (submit_window_hours > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','paused','ended')),
  pause_reason text CHECK (pause_reason IN ('manual','budget_exhausted')),
  launched_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (budget_cents IS NULL OR spent_cents <= budget_cents),
  CHECK ((status = 'paused') = (pause_reason IS NOT NULL)),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  CHECK (payout_type = 'cpm' OR (min_payout_cents IS NULL AND max_payout_cents IS NULL)),
  CHECK (min_payout_cents IS NULL OR max_payout_cents IS NULL OR min_payout_cents <= max_payout_cents),
  -- Out of draft, every owner-entered number must be present.
  CHECK (status = 'draft' OR (
    budget_cents IS NOT NULL AND rate_cents IS NOT NULL AND min_views IS NOT NULL
    AND tracking_window_days IS NOT NULL AND review_deadline_days IS NOT NULL AND submit_window_hours IS NOT NULL
    AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND launched_at IS NOT NULL AND cardinality(platforms) > 0
    AND (payout_type <> 'cpm' OR (min_payout_cents IS NOT NULL AND max_payout_cents IS NOT NULL))))
);
CREATE INDEX IF NOT EXISTS content_campaigns_status ON content_campaigns(status, starts_at);

-- Self-declared social accounts. Handle encrypted; HMAC for uniqueness and URL matching.
CREATE TABLE IF NOT EXISTS content_accounts (
  id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  platform text NOT NULL CHECK (platform IN ('tiktok','instagram','youtube','x','facebook')),
  handle_enc text NOT NULL,
  handle_hmac text NOT NULL,
  verified_at timestamptz,
  verified_by text CHECK (verified_by IN ('owner','connector')),
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((verified_at IS NULL) = (verified_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS content_accounts_handle ON content_accounts(platform, handle_hmac) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS content_accounts_creator ON content_accounts(creator_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS content_accounts_unverified ON content_accounts(created_at) WHERE verified_at IS NULL AND removed_at IS NULL;

-- Content terms acceptance (text supplied by Brodie, D1).
ALTER TABLE creators ADD COLUMN IF NOT EXISTS content_terms_version text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS content_terms_accepted_at timestamptz;

CREATE TABLE IF NOT EXISTS content_campaign_members (
  id bigserial PRIMARY KEY,
  campaign_id bigint NOT NULL REFERENCES content_campaigns(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  status text NOT NULL CHECK (status IN ('joined','applied','approved','declined','banned','left')),
  pitch_enc text,
  decline_reason text CHECK (length(decline_reason) <= 300),
  ban_reason_code text CHECK (ban_reason_code IN ('requirements_not_met','missing_or_unclear_proof','wrong_or_unrelated_submission','fake_or_manipulated_proof','policy_or_safety_issue','other')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, creator_id),
  CHECK ((status = 'banned') = (ban_reason_code IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS content_members_creator ON content_campaign_members(creator_id);
CREATE INDEX IF NOT EXISTS content_members_applied ON content_campaign_members(campaign_id, created_at) WHERE status = 'applied';

CREATE TABLE IF NOT EXISTS content_submissions (
  id bigserial PRIMARY KEY,
  campaign_id bigint NOT NULL REFERENCES content_campaigns(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  account_id bigint NOT NULL REFERENCES content_accounts(id),
  platform text NOT NULL CHECK (platform IN ('tiktok','instagram','youtube','x','facebook')),
  url text NOT NULL CHECK (length(url) <= 500),
  post_key text NOT NULL CHECK (length(post_key) <= 200),   -- '<platform>:<post id>'
  posted_at timestamptz NOT NULL,                           -- creator-declared
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reason_code text CHECK (reason_code IN ('requirements_not_met','missing_or_unclear_proof','wrong_or_unrelated_submission','fake_or_manipulated_proof','policy_or_safety_issue','other')),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  flagged_at timestamptz,
  flag_cause text CHECK (flag_cause IN ('manual','view_drop','view_jump','proof_reused')),
  flag_note text CHECK (length(flag_note) <= 500),
  -- Terms copied from the campaign at submit time; later campaign edits never change them.
  payout_type text NOT NULL CHECK (payout_type IN ('cpm','per_post')),
  rate_cents bigint NOT NULL CHECK (rate_cents > 0),
  min_payout_cents bigint CHECK (min_payout_cents >= 0),
  max_payout_cents bigint CHECK (max_payout_cents > 0),
  min_views bigint NOT NULL CHECK (min_views >= 0),
  tracking_window_days int NOT NULL CHECK (tracking_window_days > 0),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  review_due_at timestamptz NOT NULL,
  reviewed_at timestamptz,
  approved_at timestamptz,
  CHECK ((status = 'rejected') = (reason_code IS NOT NULL)),
  CHECK ((flagged_at IS NULL) = (flag_cause IS NULL)),
  CHECK (status <> 'approved' OR approved_at IS NOT NULL)
);
-- One post, one submission, ever: any campaign, any status.
CREATE UNIQUE INDEX IF NOT EXISTS content_submissions_post ON content_submissions(post_key);
CREATE INDEX IF NOT EXISTS content_submissions_queue ON content_submissions(review_due_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS content_submissions_creator ON content_submissions(creator_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS content_submissions_campaign ON content_submissions(campaign_id, status);

-- Connector registry. One row per lib/connectors module. Secrets only inside config_enc.
CREATE TABLE IF NOT EXISTS connectors (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{1,39}$'),
  kind text NOT NULL CHECK (kind IN ('mcp','api','manual')),
  enabled boolean NOT NULL DEFAULT false,
  auto_verify boolean NOT NULL DEFAULT false,
  config_enc text,
  status text NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('unconfigured','ok','error','disabled','needs_creator_oauth')),
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connector_tokens (
  id bigserial PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('ingest','mcp')),
  connector_id text REFERENCES connectors(id),
  label text NOT NULL DEFAULT '' CHECK (length(label) <= 80),
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['views:write','campaigns:read','submissions:read','submissions:review']::text[]),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  CHECK (purpose <> 'ingest' OR (connector_id IS NOT NULL AND scopes = ARRAY['views:write']::text[])),
  CHECK (purpose <> 'mcp' OR (connector_id IS NULL AND NOT ('views:write' = ANY(scopes))))
);
CREATE INDEX IF NOT EXISTS connector_tokens_active ON connector_tokens(connector_id) WHERE revoked_at IS NULL;

-- View counts as a time series. Every row records where the count came from.
CREATE TABLE IF NOT EXISTS content_view_snapshots (
  id bigserial PRIMARY KEY,
  submission_id bigint NOT NULL REFERENCES content_submissions(id),
  source_kind text NOT NULL CHECK (source_kind IN ('creator','owner','connector')),
  connector_id text REFERENCES connectors(id),
  external_id text CHECK (length(external_id) BETWEEN 1 AND 200),
  reported_views bigint NOT NULL CHECK (reported_views >= 0),
  verified_views bigint CHECK (verified_views >= 0),
  proof_url text CHECK (length(proof_url) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  heuristic text CHECK (heuristic IN ('view_drop','view_jump','proof_reused')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reject_note text CHECK (length(reject_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((source_kind = 'connector') = (connector_id IS NOT NULL)),
  CHECK ((source_kind = 'connector') = (external_id IS NOT NULL)),
  CHECK (source_kind <> 'creator' OR proof_url IS NOT NULL),
  CHECK ((status = 'verified') = (verified_views IS NOT NULL))
);
-- Replays from a connector are no-ops.
CREATE UNIQUE INDEX IF NOT EXISTS content_snapshots_external ON content_view_snapshots(connector_id, external_id) WHERE connector_id IS NOT NULL;
-- One creator snapshot waiting for review per post.
CREATE UNIQUE INDEX IF NOT EXISTS content_snapshots_one_pending ON content_view_snapshots(submission_id) WHERE status = 'pending' AND source_kind = 'creator';
CREATE INDEX IF NOT EXISTS content_snapshots_series ON content_view_snapshots(submission_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS content_snapshots_pending ON content_view_snapshots(created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS content_snapshots_proof ON content_view_snapshots(proof_url) WHERE proof_url IS NOT NULL;

-- Content earnings ledger, parallel to commissions. Same states and payout linkage.
CREATE TABLE IF NOT EXISTS content_earnings (
  id bigserial PRIMARY KEY,
  submission_id bigint NOT NULL REFERENCES content_submissions(id),
  campaign_id bigint NOT NULL REFERENCES content_campaigns(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  snapshot_id bigint REFERENCES content_view_snapshots(id),
  amount bigint NOT NULL,
  reversed_amount bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reversed','paid','clawback_owed')),
  capped text CHECK (capped IN ('max_payout','budget')),
  currency text NOT NULL DEFAULT 'aud' CHECK (currency = 'aud'),
  ts timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  settled_at timestamptz,
  payout_request_id bigint REFERENCES payout_requests(id),
  CHECK ((status = 'clawback_owed' AND amount < 0 AND reversed_amount = 0)
      OR (status <> 'clawback_owed' AND amount > 0 AND reversed_amount BETWEEN 0 AND amount)),
  CHECK (status <> 'reversed' OR reversed_amount = amount),
  CHECK (status <> 'paid' OR paid_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS content_earnings_creator ON content_earnings(creator_id, ts DESC);
CREATE INDEX IF NOT EXISTS content_earnings_submission ON content_earnings(submission_id);
CREATE INDEX IF NOT EXISTS content_earnings_campaign ON content_earnings(campaign_id);
CREATE INDEX IF NOT EXISTS content_earnings_payable ON content_earnings(creator_id)
  WHERE payout_request_id IS NULL AND (status = 'pending' OR (status = 'clawback_owed' AND settled_at IS NULL));
-- At most one clawback per submission (no restore path in P0).
CREATE UNIQUE INDEX IF NOT EXISTS content_earnings_one_clawback ON content_earnings(submission_id) WHERE status = 'clawback_owed';

-- Audit detail for MCP intents and ingest counts.
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS detail text CHECK (length(detail) <= 500);
```

Notes:
- Runs once through the existing `migrate()` in `lib/db.js`, which records `009-content-rewards.sql` in `schema_migrations`.
- The `connectors` rows are inserted by code on boot (`INSERT ... ON CONFLICT DO NOTHING`) from the registry, not by the migration. Adding a connector file then needs no migration.
- New tables are prefixed `content_` because `submissions` already exists for the first-three-posts review.

---

## 4. Code layout

| File | Change |
|---|---|
| `db/migrations/009-content-rewards.sql` | new (section 3) |
| `lib/content.js` | new: campaigns, members, accounts, submit, `postKey(url, platform)`, `recordSnapshot`, `accrue`, `reverse`, review actions, performance queries, `effectiveStatus` |
| `lib/content-views.js` | new: board, campaign page, accounts, my posts, post timeline, console builder, campaigns table, review queue, connectors page |
| `lib/connectors/index.js`, `manual.js`, `apify.js`, `youtube.js`, `claude-mcp.js`, `tiktok.js`, `instagram.js` | new (section 2) |
| `lib/mcp.js` | new: JSON-RPC handler, tool table, scope checks, audit |
| `lib/payouts.js` | extend as in 1.8 |
| `lib/hub.js` | `pendingPayouts` union; `attention` adds counts of pending posts, overdue posts, pending snapshots, unverified accounts, connectors in error; export `REJECT_REASONS` unchanged and reuse it |
| `lib/rules.js` | add `VIEW_JUMP_MULTIPLE = null` (D4) and `cpmEarned(views, rateCents, minViews, minPayoutCents, maxPayoutCents)` using BigInt and floor |
| `lib/runtime.js` | connector sweep timer, same pattern as `reconcileFees`, interval from D5 |
| `server.js` | routes in section 5; add the new hub page names to both hub regexes, including the owner's read-only view regex |
| `skills/content-rewards-view-sync/SKILL.md`, `config.json` | new (2.5), at the project root, not inside `creator-portal-build` |

`postKey` patterns (full https URLs only; short links such as `vm.tiktok.com` and `youtu.be` are not resolved because that needs a fetch, so `youtu.be/<id>` is parsed directly and TikTok short links are refused):
- tiktok: `tiktok.com/@<handle>/video/<id>` gives `tiktok:<id>` plus the handle
- instagram: `instagram.com/(p|reel|reels)/<code>` gives `instagram:<code>`
- youtube: `youtube.com/shorts/<id>`, `youtube.com/watch?v=<id>`, `youtu.be/<id>` give `youtube:<id>`
- x: `(x|twitter).com/<handle>/status/<id>` gives `x:<id>` plus the handle
- facebook: `facebook.com/reel/<id>`, `facebook.com/watch?v=<id>`, `facebook.com/<page>/videos/<id>` give `facebook:<id>`

Hosts are matched exactly, with optional `www.` and `m.`. Anything else is `unsupported_platform`.

---

## 5. Routes

All creator routes resolve the creator from `store.bySession(readSession(c.ca_creator))`. Every query that takes an id from the URL or body also filters on `creator_id = <session creator>`, so another creator's id returns 404 and never 403. All `/admin` routes need `adminSession(c)`. Admin POSTs already get a path-level `hub.audit` row in `server.js`. Each money or state change also writes its own in-transaction audit row with the action named below.

### 5.1 Creator

| Method and path | Does | CSRF | Audit action (in-transaction) |
|---|---|---|---|
| GET `/hub/campaigns` | board | n/a | none |
| GET `/hub/campaigns/:id` | campaign page; draft or unknown gives 404 | n/a | none |
| POST `/hub/content-terms` | accept the current content terms version | ca_creator | `content terms accepted` |
| POST `/hub/campaigns/:id/join` | open access only | ca_creator | `campaign joined` |
| POST `/hub/campaigns/:id/apply` | `pitch` | ca_creator | `campaign applied` |
| POST `/hub/campaigns/:id/leave` | refused once the creator has a submission there | ca_creator | `campaign left` |
| POST `/hub/campaigns/:id/submit` | `account_id`, `url`, `posted_at`, `confirm` | ca_creator | `campaign post submitted` |
| GET `/hub/campaign-posts` | my posts | n/a | none |
| GET `/hub/campaign-posts/:id` | timeline, scoped to the creator | n/a | none |
| POST `/hub/campaign-posts/:id/views` | `views`, `proof_url` | ca_creator | `views reported` |
| GET `/hub/accounts` | my accounts | n/a | none |
| POST `/hub/accounts` | `platform`, `handle` | ca_creator | `account declared` |
| POST `/hub/accounts/:id/remove` | refused if used by a submission | ca_creator | `account removed` |

Rate limits: `limited('content-submit:' + creatorId)`, `limited('content-views:' + creatorId)` and `limited('content-account:' + creatorId)`.

### 5.2 Owner console

| Method and path | Does | Audit action (in-transaction) |
|---|---|---|
| GET `/admin/campaigns` | campaigns table | n/a |
| GET `/admin/campaigns/new` | builder | n/a |
| GET `/admin/campaigns/:id` | builder or read-only terms, performance table, members | n/a |
| POST `/admin/campaigns/save` | create draft | `campaign created` |
| POST `/admin/campaigns/:id/save` | edit within the lock rules | `campaign edited` |
| POST `/admin/campaigns/:id/launch` | | `campaign launched` |
| POST `/admin/campaigns/:id/pause`, `/resume`, `/end` | | `campaign paused` and so on |
| POST `/admin/campaigns/:id/top-up` | `amount` in dollars, converted to cents, > 0 | `campaign topped up` |
| POST `/admin/campaigns/:id/delete` | drafts with no members or submissions | `campaign deleted` |
| POST `/admin/campaigns/:id/members/:mid/(approve\|decline\|ban\|unban)` | `reason`, `code` | `member <action>` |
| GET `/admin/campaign-review` | review queue | n/a |
| GET `/admin/campaign-posts/:id` | post detail, snapshot series, ledger lines | n/a |
| POST `/admin/campaign-posts/:id/(approve\|reject\|ban\|flag\|unflag)` | `code`, `details`, `note` | `campaign post <action> [code]` |
| POST `/admin/view-snapshots/:id/(verify\|reject)` | `verified_views`, `note` | `snapshot <action>` |
| POST `/admin/campaign-posts/:id/views` | owner-entered count | `snapshot owner entered` |
| GET `/admin/content-accounts` | unverified first | n/a |
| POST `/admin/content-accounts/:id/(verify\|unverify)` | | `account <action>` |
| GET `/admin/connectors` | connectors page | n/a |
| POST `/admin/connectors/:id/(save\|enable\|disable\|test\|fetch)` | fields, toggles | `connector <action>` (never logs values) |
| POST `/admin/connectors/:id/tokens/issue` | label; shows the token once | `connector token issued` |
| POST `/admin/connector-tokens/:id/(rotate\|revoke)` | | `connector token <action>` |
| POST `/admin/mcp-tokens/issue` | label, scopes | `mcp token issued` |

The existing `/admin/payouts`, `/admin/payouts/:id/paid`, `/admin/creators/:id/pay` and `/admin/creators/:id/clawbacks` cover content lines through the `payouts.js` changes. No new payout routes.

### 5.3 Machine endpoints (no cookies, no CSRF, bearer token)

| Method and path | Auth | Audit |
|---|---|---|
| GET `/api/connectors/work` | ingest token | `connector work read` |
| POST `/api/connectors/views` | ingest token and timestamp | `connector ingest` with counts |
| POST `/mcp` | mcp token and scope | `mcp <tool>` with intent |

These paths join the `system.ready` 503 guard in `server.js`. Their POST bodies go through `readBody` with the 20,000-byte limit and `JSON.parse` in a try block that returns 400.

---

## 6. Workflows

### 6.1 Owner launches a campaign
1. Console, Campaigns, New campaign.
2. Enter the title, brief, platforms, access and payout type. Save as draft.
3. Enter the budget, rate, minimum views and (for cpm) minimum and maximum payout per post. Then the tracking window, review deadline, submit window, optional post cap, and start and end. Save.
4. Launch. The server checks every required field and the budget rules (1.4 step 2), sets `live` and `launched_at`, and writes the audit row. Missing fields come back as one message listing them.
5. The campaign appears on the board at `starts_at`.

### 6.2 Creator joins or applies
1. Opens Campaigns and a card.
2. Accepts the content terms if asked.
3. Open: Join, giving membership `joined`. Application: Apply with a pitch, giving `applied`.
4. Owner, campaign page, Members: Approve gives `approved`. Decline with a reason gives `declined`, and the reason is shown to the creator.

### 6.3 Creator declares an account
1. Accounts, choose the platform, enter the handle.
2. The server strips any leading `@`, lowercases it, refuses anything outside `[a-z0-9._]` up to the existing length limits, and computes the HMAC. A handle already active for another creator is refused with "That handle is already registered. Contact the team if it is yours."
3. Shows as Not verified. The owner verifies it from Accounts or from a post in review.

### 6.4 Creator submits a post
1. Posts publicly with the disclosure the brief requires.
2. Within the submit window, on the campaign page presses Submit, picks the account, pastes the link, sets when it was posted, and ticks the requirements box.
3. The server runs the checks in 1.5 step 5 in one transaction. It locks the campaign row, copies the terms, sets `review_due_at = now + review_deadline_days`, and inserts. A unique violation on `post_key` maps to 409 "This post has already been submitted."
4. The post shows as Pending under My posts.

### 6.5 Views arrive
1. Creator path: My posts, the post, Update views, count and screenshot link. Inserted as a pending creator snapshot.
2. Connector path: the sweep or the skill brings counts. Each is recorded with the connector id. It is verified at once if auto-verify is on, otherwise pending.
3. Owner path: in review, the owner enters a count from the evidence.
4. Heuristics run on each. A heuristic hit flags the post once the snapshot is verified.

### 6.6 Owner reviews
1. Campaign review, overdue first.
2. Opens a post: the link, the declared account with its verification state, posted time against submitted time, the snapshot series with sources and proofs, and the terms copied at submit.
3. Verifies the account if needed. Verifies or refuses pending snapshots.
4. Approve, or Reject with a code, or Ban with a code, or Flag with a note.
5. Approve runs accrual. Reject on an approved post runs the reversal.

### 6.7 Earnings to payout
1. Accrual adds earning lines as counted views rise, capped by the max per post and the remaining budget. A cap shows on the timeline as "Capped at the max per post" or "Capped: campaign budget spent".
2. Budget reaches zero: the campaign pauses with `budget_exhausted`. The owner can top up, which runs accrual oldest first, then press Resume.
3. Each line becomes available 14 days after it was added, if the post is still approved and not flagged.
4. The creator requests a payout. The request includes seat commissions and content lines, net of open clawbacks of both kinds.
5. The owner pays outside the app and marks the request paid with the reference. Every covered line is marked paid.
6. A later rejection reverses unpaid lines into the budget and creates a clawback for paid ones. The clawback is netted against the next payout or marked recovered, and the budget gets the money back at settlement.

### 6.8 Connector setup
1. Console, Connectors, open Apify. Enter the token, the actor id per platform and the views field. Save. Secrets now show as Set.
2. Test. The status becomes ok or error with a short message.
3. Enable, and choose Auto-verify on or off.
4. For the Claude skill: open Claude MCP, Issue token, copy it once into the Mac Keychain item `creator-army-ingest`, then enable the connector and schedule the skill.
5. Rotate: Rotate token, update the Keychain item. The old token stops at once.

### 6.9 Owner MCP
1. Console, Connectors, MCP tokens, Issue with a label and scopes. Read-only scopes unless the agent needs to review.
2. Add `https://<app>/mcp` with the bearer token to the agent's MCP config.
3. The agent calls tools with an `intent`. Each call writes an audit row.

---

## 7. UI

Follow `research/whop-design-tokens.md` for layout, spacing, radii and component anatomy. Colours: Whop's capture is dark, while Brodie's house style is light (paper, navy and blue). Take colour from whatever the look rebuild settles. See D10.

### 7.1 Hard rules
1. No KPI cards anywhere. No stat tiles, no rows of boxed numbers with labels, no metric card grids. Numbers appear inline in sentences, in tables, or as one hero figure in the Whop balance-hero style. Use at most one hero figure per page, and only with a chart under it.
2. One primary action per screen. Every other action is a ghost or text button.
3. No icons or emoji. Use characters, small numbers or plain dots (house rule).
4. Text never wraps early. No narrow max-widths on card titles that fit on one line.
5. Plain words in UI copy, no dashes as punctuation.

### 7.2 Campaign board (`/hub/campaigns`)
- Page header: title "Campaigns" plus a count badge (Tokens "Task card grid" toolbar). Sort control "Newest" or "Highest rate". No other filters while campaign counts are small.
- Grid: 2 columns at 960px container and up, 1 column below, gap 16px.
- Card anatomy (Tokens task card): radius 16px, padding 16px, the whole card is a link.
  - Header row: payout kind label ("Per 1,000 views" or "Per post") over "AI Distribution", with the state pill on the right ("Join", "Apply", "Pending", "Joined", "Opens 3 Jan", "Closed").
  - Title, 16px / 600, at most 2 lines.
  - Up to three numbered lines from the brief's first requirements, then "+N more".
  - Footer above a full-bleed hairline: left "You earn" with the rate (for cpm also "up to <max> per post"), right the platform names as text. Below it, one line of text: "<remaining> of <budget> left · ends <date>". Inline text, no bar tile.
- Empty state: centred title "No campaigns right now", body "New campaigns show up here when they open.", no button.

### 7.3 Campaign page (`/hub/campaigns/:id`)
- Two columns at 960px and up (Tokens content column `minmax(0,1fr) 420px`, gap 32px).
- Left: the title, then the brief rendered as headed sections ("What to post", "Requirements", "Disclosure"), then "Your posts here" as a table: post, submitted, status, counted views, earned.
- Right: a terms panel as a definition list in plain text: rate, min and max per post, minimum views, tracking window, submit window, review time, platforms, dates, budget left. Then the single primary button from the CTA state machine.
- Submit opens a panel with: account select (with "Not verified" shown beside unverified ones), link, posted time, requirements checkbox, and the primary button "Submit post".

### 7.4 My posts and the post page
- `/hub/campaign-posts`: one table (campaign, post, platform, status pill, counted views, earned, available on). Tabs Pending, Approved, Rejected, underline style. Empty state: "No posts yet", body "Join a campaign and submit your first post.", button "See campaigns" (the only primary action).
- `/hub/campaign-posts/:id`: one hero figure, "Earned on this post", with a small views-over-time line chart from verified snapshots (Tokens balance hero, no card container). Below it the timeline as a vertical list of dated entries. Each snapshot entry names its source ("You reported", "Verified by the team", "Apify", "YouTube"). Primary action "Update views" only while the window is open.

### 7.5 Console campaign builder
- One form page with four headed sections (Details, Payout, Rules and windows, Dates) separated by hairlines, not boxes. Every number field starts empty, with the unit shown ("AUD", "per 1,000 views", "days", "hours"). There are no placeholder values that look like suggestions.
- The primary action is "Save draft" on drafts and "Save changes" once live. Launch is a separate confirm step at the bottom with a checklist of missing fields in plain text.
- Locked fields after launch show their value as text with "Locked after launch".
- Performance on `/admin/campaigns/:id` is a table, never tiles. Columns: spend, remaining, counted views, submissions pending, approved, rejected, effective rate per 1,000, overdue. One row per campaign, plus a per-platform breakdown table below it.
- Empty states: "No campaigns yet" with "New campaign". Review queue: "Nothing to review" with no button.

### 7.6 Connectors page
- One table, one row per connector, with toggles inline. Settings expand under the row. Secret fields show "Set" or "Not set". Tokens appear once in a copy box with "This is the only time this token is shown."

---

## 8. Tests

Add `test/content.test.js` and `test/connectors.test.js`, wired the way `test/p0.test.js` is: the shared helpers from `test/index.js`, a real Postgres, and `request` through the server. Fixture numbers are test-only.

Model and maths
1. `cpmEarned`: floor rounding, zero below `min_views`, zero below `min_payout_cents`, capped at `max_payout_cents`, BigInt-safe at large view counts.
2. per_post pays the rate once on approval when `min_views` is zero. With `min_views` above zero it waits for a verified count that reaches it.
3. Terms copied at submit: editing the campaign rate after a submission does not change that submission's earnings.

Budget and concurrency
4. Budget never goes negative or above budget under concurrency. Approve and verify many posts in parallel (`Promise.all` over separate connections). Assert `spent_cents <= budget_cents`, the sum of lines equals `spent_cents`, and exactly the budget was granted when demand exceeded it.
5. The campaign auto-pauses with `budget_exhausted` when the remaining budget hits zero, and writes an audit row. Resume is refused at zero. A top-up then resume works, and the top-up accrues shortfalls oldest approval first.
6. Earnings capped: a post with counted views far past the max earns exactly `max_payout_cents`, and the line is marked `capped='max_payout'`.
7. Budget invariant from 1.8 holds after approve, reverse, pay and settle sequences.

Reversal and payout ledger
8. A rejection after approval creates a reversal: unpaid lines become `reversed` and the budget is credited. Paid lines create one `clawback_owed` line and the budget is unchanged until it is settled.
9. Rejecting a post whose lines sit on an open payout request fails with 409.
10. A content line is pending before 14 days and available after. A flagged post's lines are not available. Unflagging restores them.
11. `requestPayout` sums seat commissions and content lines in one AUD request. `markPaid` marks both paid. `cancel` unlinks both. `payAll` and `pendingPayouts` agree.
12. A content clawback nets against the next payout, and settlement lowers `spent_cents`.

Submission rules
13. Duplicate URL refused: the same post submitted again, to the same or another campaign, by the same or another creator, and after rejection, returns 409. Variants of the same post (`www.`, `m.`, query string, trailing slash, `youtu.be` against `watch?v=`) map to one `post_key`. A parallel double submit gives exactly one row.
14. `post_age` outside the submit window, `unsupported_platform` for unknown hosts and short links, a TikTok or X handle mismatch, a post cap reached, and a submission to a paused, ended, not-started or draft campaign are each refused.
15. Ending by time: a live campaign past `ends_at` refuses joins and submits, and is written as ended on the next write.

IDOR and auth
16. IDOR: creator B cannot view, update views on, or read the timeline of A's post (404). B cannot submit with A's `account_id` (404 or 400). B cannot remove A's account. B cannot see a draft campaign by id. Admin routes without the admin cookie redirect or 401. Creator POSTs without CSRF give 403.
17. Account approval guard: approving a post on an unverified account is refused. Unverifying an account with unpaid approved earnings is refused.

Snapshots and heuristics
18. A creator snapshot needs a proof URL. Only one pending creator snapshot per post. Snapshots outside the tracking window are refused.
19. Counted views use the maximum verified value inside the window. A lower verified count does not reduce earnings and flags `view_drop`. A reused proof URL flags `proof_reused`. `view_jump` does nothing while `VIEW_JUMP_MULTIPLE` is null and flags once it is set in the test.

Review
20. Reject needs a valid code, and a note for `other`. Ban rejects all of the creator's pending posts in that campaign, blocks new submissions there, and leaves other campaigns alone. A flagged post cannot be approved. Each action writes its audit row.

Connector ingest
21. Ingest auth: no token, a wrong token, a revoked token, an `mcp` token, or a token for another connector each give 401 with an empty body, and nothing is stored. A missing timestamp, or one more than 300 seconds off, gives 401. A disabled connector gives 401.
22. Replay and duplicates: posting the same batch twice stores each snapshot once and returns `duplicate` the second time. An older `observed_at` returns `stale`. A wrong `post_url` for the submission returns `url_mismatch`. Outside the window returns `outside_window`. Every stored row has `source_kind='connector'` and the connector id.
23. Auto-verify off stores pending. Auto-verify on stores verified and accrues.
24. Token rotation: after rotate, the old token gets 401 and the new one works. Only the hash is stored (assert that the plaintext does not appear in `connector_tokens`).
25. Rate limit: requests past the limiter for one token get 429.
26. Connector secrets: saving a key stores ciphertext only. The connectors page HTML never contains the key. A blank secret on save keeps the old value. Clear removes it.
27. Adapters with stubbed `fetch`: Apify sends the token in the header and only post URLs in the input, and drops non-integer counts. YouTube parses `viewCount`. Network errors set the status to `error` with a message that contains no secret.

Owner MCP
28. MCP auth and scope: no token gives 401, an ingest token gives 401, a read-only token calling `approve_submission` gets `insufficient_scope` with no state change, and a review token can approve and reject. A foreign `Origin` is refused. A missing `intent` is refused.
29. Every MCP call writes one audit row with the tool and intent. Repeat approve and repeat reject cause no change and add no ledger rows. MCP output contains no handles, emails or payout details.

---

## 9. Decisions for Brodie

None of these has a default in the code. The build waits on D1. Everything else can ship and be set later.

1. D1 Content terms text (blocker for joining). Creators currently agreed to the 5% commission agreement only. Paying for posts needs terms covering disclosure, the licence AI Distribution gets to approved posts (CR grants brands a perpetual licence, CR section 6), fake views, clawback, and the posting requirements. Supply the text and a version name. It is worth checking with your adviser whether paying creators per post or per view changes anything for them or for you.
2. D2 Per-campaign numbers. For every campaign you enter the budget, the rate, the minimum views, the min and max payout per post (cpm), the tracking window, the review deadline, the submit window, and optionally a post cap. There are no defaults and no suggested values. CR's own benchmarks are in CR section 6 if you want a reference.
3. D3 Hold period. Content lines reuse the 14-day `COMMISSION_HOLD_DAYS`. Confirm that, or set a separate content hold.
4. D4 View jump heuristic. Set `VIEW_JUMP_MULTIPLE` (how many times the previous counted views counts as a suspicious jump), or leave it off.
5. D5 Connector schedule and limits. How often the sweep and the Claude skill run, and whether the ingest rate limit (5 requests per 10 minutes per token, the app's existing limiter) is enough for your batch sizes.
6. D6 Screenshot uploads (P1). Where uploaded images live (for example a Railway volume or object storage) and how long they are kept. Until then, creators paste a screenshot link.
7. D7 Ban scope. P0 bans from one campaign and leaves approved posts alone. CR also returns approved but unpaid money on a ban. Choose whether to match CR, or to ban across all campaigns.
8. D8 Apify actors. Which Apify actor to use per platform, and the dataset field holding views. Apify bills per run on your account.
9. D9 Platforms. P0 supports TikTok, Instagram, YouTube, X and Facebook (the CR list). The current app also lists LinkedIn for posts. Add it or not.
10. D10 Colour. Whop is dark. Your house style is light. The UI section uses Whop's layout either way. Confirm which colour scheme the rebuild uses.
11. D11 Leaderboard and levels. Whether content earnings count on the leaderboard and toward levels. Default in this spec: they do not.
12. D12 Cross-checking old posts. Whether a post already sent to the first-three-posts review can also earn in a campaign. Default: yes, no cross-check.
13. D13 Creator fee. Creators pay no fee today. CR keeps 10%. This spec charges no fee. Confirm.

---

## 10. Not built here

Retainer and pool models, per-platform and per-country rates, pre-approval drafts, appeals, multi-reviewer voting, an automated bot score, platform OAuth for creators, outbound webhooks, and any automatic payment. Each is listed in 1.1 with its priority, or was skipped in the Whop build map.
