# Creator Army mobile API, v1

Base: `https://<PUBLIC_URL>/api/m/v1`. JSON in and out (`Content-Type: application/json; charset=utf-8`), except the screenshot upload, which is `multipart/form-data`.

This API is new. It sits beside the cookie-based web hub in `creator-portal-build/server.js` and calls the same functions (`portal`, `hub`, `content`, `payouts`, `store`), so every rule, limit and message stays in one place. Where an endpoint maps to an existing function it is named.

## Conventions

### Auth

- Every endpoint except `POST /auth/*` needs `Authorization: Bearer <session_token>`.
- The session token is 43 characters of base64url random, issued by `POST /auth/exchange`, stored on the device in SecureStore only, and stored on the server only as `tokenHash(token)` in `mobile_sessions`.
- A session is bound to the creator's `dashboard_token_hash`. A console reissue, deactivation or deletion revokes it.
- Idle expiry 60 days, absolute 180 days. Each authenticated call refreshes `last_seen_at`.
- No cookies, no CSRF. Requests with an `Origin` header that is not `PUBLIC_URL` are refused with 403 (same guard as `/mcp`).

### Money

Always an object, never a float:

```json
{ "cents": 12345, "currency": "aud", "display": "AUD 123.45" }
```

`display` is formatted by the server (`money()` in `portal-views.js`), so the app never formats currency itself.

### Dates

ISO 8601 UTC strings (`2026-12-12T03:04:05Z`). The app renders them in the device time zone. Where a screen must show Brisbane time (workshop times), the server sends `display` text too.

### Pagination

Cursor based on list endpoints that can grow:

```
GET /notifications?limit=30&cursor=eyJ0cyI6...
```

```json
{ "items": [ ... ], "next_cursor": "eyJ0cyI6..." }
```

`limit` defaults to 30, max 100. `next_cursor` is `null` on the last page. Cursors are opaque and signed with `HMAC_KEY`. Short fixed lists (links, accounts, campaigns, kit) return `items` with no cursor.

### Errors

Every error has this body:

```json
{ "error": { "code": "conflict", "message": "This post has already been submitted.", "field": "url" } }
```

| HTTP | code | When |
|---|---|---|
| 400 | `invalid_request` | Validation failed. `message` is the server's plain English (`fail(400, msg)`), `field` names the input when known. |
| 401 | `unauthorized` | Missing, expired or revoked token. Body may be empty. App signs out. |
| 403 | `forbidden` | Creator inactive, deletion requested, or bad Origin. |
| 403 | `step_up_required` | The action needs a fresh email code. See `POST /auth/step-up`. |
| 404 | `not_found` | Not found or not this creator's. Never reveals which. |
| 409 | `conflict` | State conflict, with the server's message ("You already have a payout request open."). |
| 413 | `too_large` | Body or upload over the limit. |
| 422 | `locked` | Step not unlocked yet, for example links before the rules check. `message` says what unlocks it. |
| 429 | `rate_limited` | With `Retry-After` seconds. |
| 503 | `unavailable` | Database down or system not ready. |
| 500 | `server_error` | Message is generic. Detail is only in server logs, never PII. |

### Idempotency

`POST` endpoints that create money or records accept `Idempotency-Key: <uuid>`. The server keeps the key and response for 24 hours per creator. Required on: `/payouts/request`, `/campaigns/{id}/submit`, `/review-posts`, `/account/delete`.

### Rate limits

Reuse `rateLimiter()` keys from the web hub: `clogin:<ip>` and `clogin:<email hmac>` on magic link requests, `content-submit:<creator>`, `content-views:<creator>`, `content-account:<creator>`, `payout-details:<creator>`. New: `m:<session>` at 120 requests a minute.

### Versioning

Breaking changes go to `/api/m/v2`. The app sends `X-App-Version: 1.0.0 (42)`. A response header `X-Min-App-Version` lets the server ask for an update; the app shows "Please update Creator Army to keep going." with an App Store link.

---

## 1. Auth

### POST /auth/magic-link

Starts sign-in. Always 202 with the same body, whether or not the email is a creator.

Request:
```json
{ "email": "name@example.com" }
```
Response 202:
```json
{ "message": "If that email belongs to a creator, a sign-in link is on its way. It works for 15 minutes." }
```
Server: lowercases and trims, looks up by `email_hmac`, active creators only. Creates a `magic_links` row with `tokenHash(token)`, `tokenHash(code)`, expiry 15 minutes, attempts 0. Relays `{ email, first_name, link: PUBLIC_URL/m/auth?t=<token>, code }` to `GHL_MAGIC_LINK_HOOK`. Older unused links for the creator are expired.

### POST /auth/exchange

Swaps a link token or the 6 digit code for a session.

Request (one of):
```json
{ "token": "<43 chars from the link>", "device_label": "iPhone" }
```
```json
{ "email": "name@example.com", "code": "481920", "device_label": "iPhone" }
```
Response 200:
```json
{
  "session_token": "<43 chars>",
  "expires_at": "2027-02-10T03:04:05Z",
  "creator": { "id": "123", "display_name": "Sam", "code": "sam-k" }
}
```
Errors: 400 `invalid_request` "That code did not work. Check it or send a new link." After 5 wrong codes the link is spent and the message becomes "Send a new link to try again." Single use. A new device fires the `new_device` notification.

### POST /auth/apple and POST /auth/google

Apple accepts `{ "identity_token": "...", "full_name": "Sam K" }`. The display name is optional and may be supplied only on the first authorization. Google accepts `{ "id_token": "..." }`. A successful response has exactly the session, expiry and creator fields of `POST /auth/exchange`. A verified identity without a creator account returns HTTP 404 with `error.code = "not_a_creator"`.

In production the server must verify the provider signature, issuer, audience and expiry, and resolve the verified identity to an existing creator before issuing a session. The mobile mock alone accepts any non-empty string as the demo creator, reserves `unknown` for the 404 case and rejects blank tokens with HTTP 400.

For Google, set `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` and `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` for their respective platforms. When supplying or changing the iOS ID, run `npx expo prebuild --platform ios` before rebuilding the checked-in iOS project to register the reversed client ID callback scheme. The development mock supports Google with no client ID. Enable Sign in with Apple for the app identifier and signing profile for device builds.

### GET /auth/agreement

Public read-only creator agreement for the sign-in footer. Returns `{ "text_markdown": "..." }` without a session, creator details or acceptance state. A configured `EXPO_PUBLIC_CREATOR_AGREEMENT_URL` takes precedence.

### POST /auth/step-up

Emails a 6 digit code for sensitive actions. Auth required.

Request:
```json
{ "purpose": "payout_details" }
```
`purpose` is one of `payout_details`, `delete_account`, `sign_out_everywhere`.

Response 202:
```json
{ "message": "We sent a code to your email to confirm this change.", "expires_at": "2026-12-12T03:19:05Z" }
```
The code is then sent as `step_up_code` in the action's body. Valid 10 minutes, single use, 5 attempts.

### POST /auth/sign-out

Revokes this session and unregisters its device token. Response 204.

### POST /auth/sign-out-everywhere

Request: `{ "step_up_code": "123456" }`. Revokes every session and device. Response 204.

---

## 2. Devices and notifications

### POST /devices

Registers or refreshes the push token for this session. Call on every launch after permission is granted, and whenever the token changes.

Request:
```json
{ "platform": "ios", "push_token": "ExponentPushToken[xxxx]", "provider": "expo", "app_version": "1.0.0 (42)", "locale": "en-AU", "time_zone": "Australia/Brisbane" }
```
`provider` is `expo` or `apns`. Response 201:
```json
{ "id": "77", "created_at": "2026-12-12T03:04:05Z" }
```
Server: encrypts the token at rest, links it to the session, replaces any older token for the same session. One token per session.

### DELETE /devices/{id}

Unregisters. Response 204. Also done on sign-out.

### GET /notifications

Paginated inbox, newest first.

Response 200:
```json
{
  "unread": 3,
  "items": [
    {
      "id": "901",
      "key": "post_approved",
      "title": "Post approved",
      "body": "Your TikTok post for Holiday push was approved.",
      "deep_link": "creatorarmy://posts/campaign/55",
      "created_at": "2026-12-12T02:00:00Z",
      "read_at": null
    }
  ],
  "next_cursor": null
}
```

### POST /notifications/read

Request: `{ "ids": ["901", "902"] }` or `{ "all": true }`. Response 200: `{ "unread": 0 }`.

### GET /notification-preferences

Response 200:
```json
{
  "show_amounts": false,
  "topics": [
    { "key": "registration", "label": "Sign-ups on my link", "enabled": true, "locked": false },
    { "key": "attended", "label": "Workshop attendance", "enabled": true, "locked": false },
    { "key": "sale", "label": "Sales and commission", "enabled": true, "locked": false },
    { "key": "payout_sent", "label": "Payouts", "enabled": true, "locked": false },
    { "key": "post_decision", "label": "Post decisions", "enabled": true, "locked": false },
    { "key": "application_decided", "label": "Campaign applications", "enabled": true, "locked": false },
    { "key": "new_campaign", "label": "New campaigns", "enabled": true, "locked": false },
    { "key": "workshop_reminder", "label": "Workshop reminders", "enabled": true, "locked": false },
    { "key": "drop", "label": "Weekly drop", "enabled": true, "locked": false },
    { "key": "announcement", "label": "From the team", "enabled": true, "locked": false },
    { "key": "security", "label": "Security alerts", "enabled": true, "locked": true }
  ]
}
```

### PUT /notification-preferences

Request: `{ "show_amounts": true, "topics": { "drop": false } }`. Locked topics ignore changes. Response 200: same shape as GET.

---

## 3. Me and home

### GET /me

Response 200:
```json
{
  "id": "123",
  "display_name": "Sam",
  "photo_url": null,
  "code": "sam-k",
  "status": "active",
  "main_link": "https://<PUBLIC_URL>/c/sam-k",
  "leaderboard_visible": true,
  "payout_details": { "on_file": true, "label": "Bank account ending 123" },
  "path": {
    "done": 3, "of": 8,
    "steps": [
      { "key": "agreement", "title": "Accept the creator agreement", "why": "Read it, type your name and tick each box. Your links switch on once it is accepted.", "done": true, "optional": false },
      { "key": "rules", "title": "Pass the rules check", "why": "Quick scenarios about what you can post. 10 of 11 right to pass.", "done": true, "optional": false },
      { "key": "links", "title": "Copy your link", "why": "Copy your default link, or make one for each platform.", "done": true, "optional": false },
      { "key": "payout", "title": "Payout and tax details", "why": "We need these before your first payout. They never block your links.", "done": false, "optional": false }
    ]
  }
}
```
`path` is the same eight setup steps as `GET /onboarding` and the portal (backend/lib/onboarding.js), four shown here. `optional` marks the recommended steps.
No email, no payout account digits beyond the last 3, no notes.

### PATCH /me

Request: `{ "display_name": "Sam K", "leaderboard_visible": false }`. Maps to `hub.settings`. Response 200: same as `GET /me`.

### GET /home

One call for the Home tab.

Response 200:
```json
{
  "greeting_name": "Sam",
  "next_move": { "title": "Make your first post", "why": "Today's pick is ready to copy below. Mark it as posted when it is live.", "action": "creatorarmy://content/kit" },
  "earnings": {
    "available": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
    "pending": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
    "paid": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
    "owed": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
    "can_request": false,
    "why_not": "Nothing is available to pay out yet."
  },
  "post_of_day": { "$ref": "KitItem" },
  "open_tasks": [ { "kind": "drop", "id": "12", "title": "..." } ],
  "month": { "clicks": 0, "registrations": 0, "attended": 0, "partners": 0, "sentence": "No clicks in the last 30 days yet." },
  "rank": { "rank": null, "of": null },
  "announcements": [ { "id": "3", "title": "...", "body_markdown": "...", "pinned": true, "created_at": "..." } ],
  "next_workshop": { "starts_at": "...", "label": "Free live workshop", "display": "Thursday ..., ... Brisbane time" },
  "unread_notifications": 0
}
```
`posting` is the creator's streak in Brisbane days: `{ "streak": 1, "week": 3, "last_posted_on": "2026-12-13", "posted_today": true }`. The app only words it.

`next_workshop` is `null` when `NEXT_WORKSHOP` is unset or past. Every figure is computed by existing server functions (`groupedMetrics`, `payouts.earnings`, `hub.leaderboard`); the `sentence` fields are built server side so the wording matches the web.

---

## 4. Onboarding

### GET /onboarding/agreement

Response 200:
```json
{
  "version": "a1b2c3",
  "text_markdown": "...",
  "accepted_at": null,
  "checklist": { "link_copied": false, "agreement": false, "disclosure": false, "post_voice": false, "post_disclosure": false, "first_post": false },
  "disclosure_markdown": "..."
}
```

### POST /onboarding/agreement

Maps to `store.onboarding`. Request:
```json
{ "agreement_version": "a1b2c3", "checklist": { "link_copied": true, "agreement": true, "disclosure": true, "post_voice": true, "post_disclosure": true, "first_post": true } }
```
Response 200: same as GET. 409 if the version changed ("The record or agreement changed. Reload and try again.").

### GET /onboarding/rules

Response 200:
```json
{
  "passed_at": null,
  "rules": [ { "title": "Disclose every post", "why": "..." } ],
  "quiz": [ { "i": 0, "q": "You say ... " } ],
  "pass_mark": 9,
  "total": 10
}
```
Questions come shuffled, as on the web.

### POST /onboarding/rules

Maps to `hub.gradeQuiz`. Request: `{ "answers": { "q0": "yes", "q1": "no" } }`. Response 200:
```json
{ "passed": true, "score": 10, "total": 10, "results": [ { "q": "...", "answer": "no", "right": true, "why": "..." } ] }
```

---

## 5. Links

### GET /links?range=30

Maps to `portal.report`. 422 `locked` until the rules check is passed.

Response 200:
```json
{
  "main": { "url": "https://<PUBLIC_URL>/c/sam-k", "label": "Main link", "clicks": 0, "registrations": 0 },
  "items": [
    { "id": "8", "label": "Instagram", "source": "instagram", "campaign": "instagram", "url": "https://<PUBLIC_URL>/c/sam-k?utm_source=instagram&utm_campaign=instagram", "archived_at": null, "clicks": 0, "registrations": 0, "attended": 0, "partners": 0, "earned": [], "conversion": 0 }
  ],
  "active": 1,
  "limit": 50
}
```

### POST /links

Maps to `portal.createLink`. Request: `{ "label": "Bio link", "source": "instagram" }`. `source` is one of `instagram, tiktok, youtube, facebook, linkedin, x, email, other`. Response 201: the link object. 409 at the 50 link cap with the server message.

### POST /links/{id}/archive and POST /links/{id}/restore

Maps to `portal.archiveLink`. Response 200: the link object.

---

## 6. Content

### GET /content/mine

The kit the team made for this creator, or null, and their plan.

### GET /plan

`ready` says whether this creator may send drafts yet. `most` is the number of files in one draft. `platforms` are the places a draft can go. `items` is the plan and `next` is the piece to do first.

### GET /plan/{id}

One piece. `state` is make, review, changes, declined, closed, approved or posted. `caption` is the creator's own words until the team approves it. After that it carries #ad, and `link` and `copy_text` are filled in. `changes` lists what to change. Another creator's piece is a 404.

### POST /plan/media

Multipart, one file in `media`: MP4, MOV, PNG, JPEG or WebP up to 100 MB. Returns `{name, kind}`. The file is private to the creator until it is sent, and is deleted after a day if it never is. One file at a time for each creator: 409 while the last one is still coming in, 503 when the server has three coming in. The portal and the app share one limit of 60 files an hour, and a 429 says how long to wait.

### POST /plan/media/remove

Body `{name}`. Takes back a file that was not sent. 204.

### POST /plan/send

Body `{item, media, caption, note, fixed_0, fixed_1}`, or `platform` in place of `item` for the creator's own idea. `media` is the file names in order. Every change asked for needs its `fixed_` number set to `on`. Returns `{id}`. Safe to repeat: the same files and words still in review give the same id and make no second draft. A 410 lists in `error.files` the files that are no longer there.

### POST /plan/{id}/posted

Body `{url}`, the live link. Only an approved piece, once. Returns the piece.

### GET /drafts/{name}

A private file, with the same bearer token. Supports Range. 404 for anyone else and for previews.

### GET /content/kit?platform=&type=

Response 200:
```json
{
  "items": [
    {
      "id": "21",
      "platform": "instagram",
      "type": "caption",
      "title": "...",
      "body": "...",
      "image_url": "https://...",
      "copy_text": "<body>\n\n<tracking link for this platform>",
      "char_count": 212,
      "char_limit": 2200,
      "over_limit": false,
      "posted_count": 0
    }
  ],
  "platforms": ["instagram", "tiktok", "youtube", "facebook", "linkedin", "x"],
  "types": ["..."]
}
```
`banner` is true for a piece the admin pinned. The app shows it as the wide banner where it sits in the server's order, on the All filter only. Unpublished pieces are never returned, so the app hides nothing itself.

`copy_text` is built by the server with the same link choice as `postCard` (the creator's newest active link for that platform, else the main link).

### POST /content/kit/{id}/posted

Maps to `hub.logPost`. Request: `{ "platform": "instagram" }` (required when the item's platform is `any`). Response 200: `{ "posted_count": 1 }`.

### GET /content/drop

Response 200: `{ "items": [ { "id": "12", "section": "Anyone", "title": "...", "script": "...", "steps": ["Copy the script", "Say it in your own words. Keep every claim as written.", "Post it with #ad and your tracking link"] } ] }`

### GET /content/hooks

Response 200: `{ "groups": [ { "section": "Anyone", "items": [ { "id": "4", "text": "..." } ] } ] }`

### GET /content/offer

Response 200: the offer page as structured blocks: `{ "one_line": "...", "model": [...], "agents": [...], "workshop": [...], "faq": [ { "q": "...", "a": "..." } ] }`.

### GET /content/disclosure

Response 200: `{ "markdown": "..." }`.

### GET /lessons

Maps to `hub.lessons`. Response 200: `{ "done": 4, "of": 9, "items": [ { "id": "5", "section": "Start here", "title": "...", "body_markdown": "...", "video": { "provider": "youtube", "embed_url": "https://www.youtube-nocookie.com/embed/..." }, "done": true } ] }`

### POST /lessons/{id}/complete and POST /lessons/{id}/undo

Maps to `hub.complete`. Response 200: `{ "done": true }`.

---

## 7. Campaigns

### GET /campaigns?sort=new|rate

Maps to `content.board`. Response 200:
```json
{
  "items": [
    {
      "id": "3",
      "title": "...",
      "payout_type": "cpm",
      "payout_label": "Per 1,000 views",
      "rate_line": "$2.00 per 1,000 views",
      "requirements": ["...", "...", "..."],
      "more_requirements": 2,
      "platforms": ["tiktok", "instagram"],
      "state": { "label": "Join", "enabled": true }
    }
  ]
}
```

### GET /campaigns/{id}

Maps to `content.campaignForCreator`. Response 200:
```json
{
  "id": "3",
  "title": "...",
  "brief_markdown": "...",
  "terms": [ { "label": "You earn", "value": "$2.00 per 1,000 views" }, { "label": "Tracking window", "value": "30 days after you submit" } ],
  "cta": { "kind": "submit", "label": "Submit a post", "enabled": true, "reason": null },
  "can_leave": false,
  "declined_reason": null,
  "accounts": [ { "id": "9", "platform": "tiktok", "handle": "samk", "verified": false } ],
  "terms_doc": { "version": "f00d", "markdown": "..." },
  "posts": [ { "id": "55", "platform": "tiktok", "submitted_at": "...", "status": "pending", "on_hold": false, "views": 0, "earned": { "cents": 0, "currency": "aud", "display": "AUD 0.00" } } ]
}
```
`cta.kind` is one of `accept_terms, join, apply, add_account, submit, opens, closed, terms_pending, pending_review, not_eligible, post_cap`, matching `content.cta` and `CTA` in `content-views.js`. Disabled kinds carry the server's label.

### POST /campaigns/terms

Maps to `content.acceptTerms`. Request: `{ "version": "f00d", "confirm": true }`. Response 204.

### POST /campaigns/{id}/join

Response 200: the campaign detail. Maps to `content.join(..., apply=false)`.

### POST /campaigns/{id}/apply

Request: `{ "pitch": "..." }` (1 to 1,000 characters). Response 200: campaign detail.

### POST /campaigns/{id}/leave

Response 200: campaign detail.

### POST /campaigns/{id}/submit

Maps to `content.submit`. Needs `Idempotency-Key`. Request:
```json
{ "account_id": "9", "url": "https://www.tiktok.com/@samk/video/123", "posted_at": "2026-12-12T01:30:00Z", "confirm": true }
```
Response 201: `{ "post_id": "55", "deep_link": "creatorarmy://posts/campaign/55" }`. Errors in the server's words, for example 409 "This post has already been submitted.", 400 when the URL does not match the account's platform.

### POST /campaigns/detect

Helper for the share extension. Request: `{ "url": "https://..." }`. Response 200:
```json
{
  "platform": "tiktok",
  "submittable": [ { "campaign_id": "3", "title": "...", "accounts": [ { "id": "9", "handle": "samk", "verified": false } ] } ]
}
```
Uses `content.parsePost`.

---

## 8. Posts and submissions

### GET /posts?status=pending|approved|rejected

Merged list of campaign posts and first three review posts.

Response 200:
```json
{
  "counts": { "pending": 1, "approved": 0, "rejected": 0 },
  "items": [
    { "kind": "campaign", "id": "55", "campaign_title": "...", "platform": "tiktok", "url": "https://...", "status": "pending", "on_hold": false, "views": 0, "earned": { "cents": 0, "currency": "aud", "display": "AUD 0.00" }, "available_on": null, "submitted_at": "..." },
    { "kind": "review", "id": "17", "campaign_title": null, "platform": "instagram", "url": "https://...", "status": "rejected", "reason": "The link is missing, private or we could not see the post.", "note": null, "submitted_at": "..." }
  ],
  "next_cursor": null
}
```
Review statuses map `pending` to pending, `approved` to approved, `changes` and `rejected` to rejected with the reason text.

### GET /posts/campaign/{id}

Maps to `content.postDetail(store, id, creatorId)`. Response 200:
```json
{
  "id": "55",
  "campaign": { "id": "3", "title": "..." },
  "platform": "tiktok",
  "url": "https://...",
  "status": "approved",
  "on_hold": false,
  "views": 0,
  "earned": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
  "window_open": true,
  "window_closes_at": "...",
  "timeline": [ { "at": "...", "kind": "submitted", "text": "Submitted" }, { "at": "...", "kind": "snapshot", "text": "Views reported", "source": "You reported", "status": "pending" } ],
  "series": [ { "views": 0 } ]
}
```

### POST /posts/campaign/{id}/views

Maps to `content.reportViews`. `multipart/form-data` with `views` (whole number) and optional `screenshot` (one image, types and size from `uploads.js`). Response 200: post detail. 409 "The tracking window for this post has closed."

### GET /accounts

Maps to `content.accounts`. Response 200: `{ "items": [ { "id": "9", "platform": "tiktok", "handle": "samk", "verified": false, "used": false, "created_at": "..." } ], "platforms": ["tiktok", "instagram", "youtube", "x", "facebook"] }`

### POST /accounts

Maps to `content.declareAccount`. Request: `{ "platform": "tiktok", "handle": "@samk" }`. Response 201: the account.

### DELETE /accounts/{id}

Maps to `content.removeAccount`. Response 204. 409 when a post uses it.

---

## 10. Results

### GET /results?range=7|30|90|all&type=

Maps to `portal.report` and `hub.milestones`. Response 200:
```json
{
  "range": "30",
  "current": { "clicks": 0, "registrations": 0, "attended": 0, "partners": 0 },
  "previous": { "clicks": 0, "registrations": 0, "attended": 0, "partners": 0 },
  "sentence": "No clicks in the last 30 days yet.",
  "daily": [ { "day": "2026-12-12", "clicks": 0, "registrations": 0 } ],
  "by_link": [ { "label": "Main link", "clicks": 0, "registrations": 0, "attended": 0, "partners": 0, "earned": [], "conversion": 0 } ],
  "by_platform": [ ],
  "events": [ { "ts": "...", "kind": "registration", "text": "Workshop registration from Bio link", "amount": null } ],
  "milestones": [ { "label": "First click", "target": 1, "have": 0, "done": false, "next": true } ]
}
```
`events.text` comes from `eventText()`. No names, emails or locations of anyone who clicked or registered. `previous` is `null` for `all`.

### GET /leaderboard?range=30|all

Maps to `hub.leaderboard`. Response 200: `{ "me": { "rank": null, "of": null }, "items": [ { "rank": 1, "name": "Hidden creator", "me": false, "partners": 0, "registrations": 0, "clicks": 0 } ] }`. Capped at the top 50 plus the viewer's row.

---

## 11. Earnings and payouts

### GET /earnings?range=7|30|90|365

Maps to `payouts.earnings`. Response 200:
```json
{
  "available": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
  "pending": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
  "paid": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
  "owed": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
  "summary": "Pending AUD 0.00. Paid AUD 0.00.",
  "can_request": false,
  "why_not": "Add your payout details in Settings to request a payout.",
  "open_request": null,
  "destination_label": null,
  "series": [ { "day": "2026-12-12", "earned": 0 } ],
  "seat_sales": [ { "id": "sale-1", "partner_ref": "Partner #1042", "available_on": "2026-12-26T09:00:00Z", "date": "2026-12-12T09:00:00Z", "amount": { "cents": 0, "currency": "aud", "display": "AUD 0.00" }, "state": "Pending until 26 Dec 2026" } ],
  "campaign_earnings": [ { "date": "...", "campaign": "...", "post_id": "55", "amount": { "cents": 0, "currency": "aud", "display": "AUD 0.00" }, "state": "Available", "reversal": false } ],
  "history": [ { "id": "4", "requested_at": "...", "amount": { "cents": 0, "currency": "aud", "display": "AUD 0.00" }, "status": "paid", "reference": "..." } ]
}
```
`why_not` is `payoutWhy()` with "in Settings" kept. Seat sales never carry buyer details.

### POST /payouts/request

Maps to `payouts.requestPayout`. Needs `Idempotency-Key`. Request: `{}`. Response 201: `{ "id": "5", "amount": { ... }, "status": "requested", "requested_at": "..." }`. 409 with the server message when nothing is available, details are missing or a request is open.

### GET /payouts/{id}

Response 200: one history row.

### GET /ledger.csv?range=&status=

Maps to `portal.csv(portal.ledger(...))`. `text/csv`. The app saves it to its temp directory for the share sheet and deletes it after.

### PUT /payout-details

Maps to `payouts.saveDetails`. Needs a step-up code. Request (bank):
```json
{ "step_up_code": "123456", "account_name": "S K", "bsb": "062-000", "account_number": "12345678" }
```
or (other):
```json
{ "step_up_code": "123456", "other": "..." }
```
Response 200: `{ "on_file": true, "label": "Bank account ending 678" }`. The details are never returned. 409 while a payout request is open. Server verifies the step-up code in place of the password check, then sends the `payout_details_changed` notification.

---

## 12. Account deletion

### GET /account/delete

What will happen, for the confirmation screen. Response 200:
```json
{
  "available": { "cents": 0, "currency": "aud", "display": "AUD 0.00" },
  "open_request": null,
  "blocked_reason": null,
  "explain": [
    "Your links stop working and your hub closes.",
    "Request anything available to pay out first.",
    "Financial records are kept for the period the law and your agreement require, with your name and contact details removed."
  ]
}
```
`blocked_reason` is set while a payout request is open.

### POST /account/delete

Needs `Idempotency-Key` and a step-up code. Request: `{ "confirm": "DELETE", "step_up_code": "123456" }`. Response 202:
```json
{ "status": "deletion_requested", "message": "Your account is being deleted. We will email you when it is done." }
```
Server: writes `deletion_requests`, sets the creator inactive, revokes every session and device, archives links, stops attribution, queues erasure of personal fields, audits it, and shows it in the console queue.

---

## 13. Server wiring checklist

- Route `/api/m/v1/*` before the cookie routes in `server.js`, through a `mobile(req, res, u)` handler shaped like `machine()`: bearer auth, JSON errors, `readBody` 20,000 byte limit (upload uses `uploads.MAX + 20000`).
- Add `/api/m` to the `system.ready` guard regex so a down database returns 503 JSON.
- Map `error.status` and `error.publicMessage` from `fail()` to the error body. 500s never echo internals.
- Tests: one per endpoint group in `creator-portal-build/test` covering auth (expired, revoked, reissued creator), one IDOR check per `{id}` route (another creator's id returns 404), idempotent payout request, and the magic link always returning 202.
- No secrets in the repo. `GHL_MAGIC_LINK_HOOK`, APNs or Expo credentials and the review demo switch are env vars.
