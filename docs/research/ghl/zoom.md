# Zoom integration research (plain Node app)

Source: official Zoom docs, fetched 12 Dec 2026. Everything below is taken from these pages. Where Zoom's own pages disagree, both figures are shown.

- S2S OAuth: https://developers.zoom.us/docs/internal-apps/s2s-oauth/
- Create an S2S app: https://developers.zoom.us/docs/internal-apps/create/
- Webhooks: https://developers.zoom.us/docs/api/webhooks/
- Rate limits: https://developers.zoom.us/docs/api/rate-limits/
- Meetings API reference (meetings, webinars, reports): https://developers.zoom.us/docs/api/meetings/
- Meetings webhook events reference: https://developers.zoom.us/docs/api/meetings/events/
- Meetings vs webinars: https://support.zoom.com/hc/en/article?id=zm_kb&sysparm_article=KB0062404

Base URL for REST calls is `https://api.zoom.us/v2` (the token response also returns an `api_url` for the cluster).

---

## 1. Server-to-Server OAuth app (owner does this)

### Prerequisites
- A Zoom account. The person creating the app needs the role permission to view and edit Server-to-Server OAuth apps, plus permission for every scope they add. Admin-level scopes need admin-level role permissions.

### Steps (from the "Create an S2S app" page)
1. Sign in to the Zoom App Marketplace with the account owner or an admin.
2. Click **Developers** (lower left) to open **Created Apps**. If it is missing, the role lacks permission.
3. Click the plus sign next to **Developer** (upper left), then **Build an app**.
4. Choose **Server-to-Server OAuth app**, click **Create**.
5. **App credentials**: copy Account ID, Client ID, Client Secret.
6. **Information**: short description, company name, developer contact. Name and email are required to activate.
7. **Feature**: turn on Event Subscriptions, set the Event Notification Endpoint URL, pick the events (section 4), click **Validate**. The same page shows the **Secret Token** used to verify webhooks.
8. **Scopes**: **Add Scopes**, add only what the app needs (section 2).
9. **Activation**: clear any blocking errors and activate. No token can be generated until the app is active.

### What goes into our self-serve encrypted fields
| Field | Where the owner finds it |
|---|---|
| `ZOOM_ACCOUNT_ID` | App credentials |
| `ZOOM_CLIENT_ID` | App credentials |
| `ZOOM_CLIENT_SECRET` | App credentials |
| `ZOOM_WEBHOOK_SECRET_TOKEN` | Feature page, Event Subscriptions |
| `ZOOM_HOST_USER` | Email or user ID of the licensed host that owns the workshops (used as `{userId}`) |

Never take these in chat. The owner pastes them into the app's own encrypted settings fields.

### Getting a token
```
POST https://zoom.us/oauth/token
Content-Type: application/x-www-form-urlencoded
Authorization: Basic base64(client_id:client_secret)

grant_type=account_credentials&account_id=<ACCOUNT_ID>
```
Response:
```json
{ "access_token": "...", "token_type": "bearer", "expires_in": 3599, "scope": "...", "api_url": "https://api.zoom.us" }
```
- Token lasts one hour. There is no refresh token: call the same endpoint again.
- Requesting a new token does not invalidate earlier ones, so caching one token in memory until shortly before expiry is enough.
- Tokens stop working when the app is deactivated.
- Send as `Authorization: Bearer <access_token>`.
- Zoom recommends one app per service and only the scopes that service needs.

---

## 2. Scopes

S2S apps use the `:admin` granular scopes (account-wide). Classic scope shown for reference.

| Need | Granular scope (S2S) | Classic |
|---|---|---|
| Create meeting | `meeting:write:meeting:admin` | `meeting:write:admin` |
| Get a meeting | `meeting:read:meeting:admin` | `meeting:read:admin` |
| List a host's meetings (Pull in from Zoom) | `meeting:read:list_meetings:admin` | `meeting:read:admin` |
| Add meeting registrant | `meeting:write:registrant:admin` | `meeting:write:admin` |
| List meeting registrants | `meeting:read:list_registrants:admin` | `meeting:read:admin` |
| Past meeting details | `meeting:read:past_meeting:admin` | `meeting:read:admin` |
| Past meeting participants | `meeting:read:list_past_participants:admin` | `meeting:read:admin` |
| Meeting participant report | `report:read:list_meeting_participants:admin` | `report:read:admin` |
| Create webinar | `webinar:write:webinar:admin` | `webinar:write:admin` |
| Add webinar registrant | `webinar:write:registrant:admin` | `webinar:write:admin` |
| Past webinar participants | `webinar:read:list_past_participants:admin` | `webinar:read:admin` |
| Webinar participant report | `report:read:list_webinar_participants:admin` | `report:read:admin` |

Webhook events also need a scope on the app:
| Event | Granular scope |
|---|---|
| `meeting.started`, `meeting.ended` | `meeting:read:meeting:admin` |
| `meeting.participant_joined`, `meeting.participant_left` | `meeting:read:participant:admin` |
| `meeting.registration_created` | `meeting:read:registrant:admin` |
| `webinar.started`, `webinar.ended` | `webinar:read:webinar:admin` |
| `webinar.participant_joined`, `webinar.participant_left` | `webinar:read:participant:admin` |
| `webinar.registration_created` | `webinar:read:registrant:admin` |

---

## 3. Endpoints

### 3.1 Create a meeting
`POST /users/{userId}/meetings`. Rate label LIGHT, plus 100 create/update requests per day per host (section 5). Returns `201`.

Request (fields we need):
```json
{
  "topic": "Creator workshop",
  "type": 2,
  "start_time": "2027-01-20T09:00:00",
  "timezone": "Australia/Brisbane",
  "duration": 60,
  "agenda": "max 2,000 chars",
  "settings": {
    "approval_type": 0,
    "registrants_confirmation_email": true,
    "registrants_email_notification": true
  }
}
```
- `type`: 1 instant, 2 scheduled, 3 recurring no fixed time, 8 recurring fixed time, 10 screen share only.
- `start_time`: `yyyy-MM-ddTHH:mm:ssZ` for GMT, or `yyyy-MM-ddTHH:mm:ss` with `timezone`.
- `duration`: minutes, 1 to 1440.
- `settings.approval_type`: 0 auto approve, 1 manual approve, 2 no registration (default 2). Registration needs a Licensed host: "Registration cannot be enabled for a basic user."
- `settings.registration_type` (only for type 8): 1 register once for all occurrences, 2 per occurrence, 3 choose occurrences.
- `recurrence` object only for type 8.

Response (fields we keep): `id` (int64, store as a long, can exceed 10 digits), `uuid`, `join_url`, `start_url`, `registration_url` (only when registration is on), `password`, `start_time`, `occurrences[]`.
- `start_url` is host-only ("anyone with this URL will be able to log in to the Zoom Client as the host") and expires after two hours for regular users. Fetch a fresh one with `GET /meetings/{meetingId}`.
- Errors: `400` code 3161 (user not allowed to host or schedule), `404` code 1001 (user does not exist), `429`.

### 3.2 Add a meeting registrant (per-registrant join link)
`POST /meetings/{meetingId}/registrants`. LIGHT. Host must be Licensed. Max 4,999 registrants per meeting. Optional query `occurrence_ids` (comma separated). Returns `201`.

Request:
```json
{ "email": "required", "first_name": "required", "last_name": "", "phone": "", "custom_questions": [{ "title": "", "value": "max 128 chars" }], "language": "en-US", "auto_approve": true }
```
Response (Zoom's example):
```json
{ "id": 85746065, "join_url": "https://example.com/j/11111", "registrant_id": "fdgsfh2ey82fuh",
  "start_time": "2021-07-13T21:44:51Z", "topic": "My Meeting",
  "occurrences": [{ "duration": 60, "occurrence_id": "1648194360000", "start_time": "2022-03-25T07:46:00Z", "status": "available" }],
  "participant_pin_code": 380303 }
```
- `join_url` is unique to the registrant. It is NOT returned when the meeting uses `approval_type: 1` (manual approval).
- Store `registrant_id` against our attendee record. It comes back in reports and webhooks and is the join key.
- Errors: `400` code 3043 (meeting at capacity), 3000 (cannot access meeting info), 3161; `404` code 1001; `429`.
- Same registrant in the same meeting: max 3 registration requests per day (section 5).

List registrants: `GET /meetings/{meetingId}/registrants?status=approved|pending|denied&page_size=30&next_page_token=`. MEDIUM. Returns `registrants[]` with `id`, `email`, `first_name`, `last_name`, `status`, `create_time`, `join_url`, plus `next_page_token` (expires in 15 minutes).

### 3.3 Create a webinar
`POST /users/{userId}/webinars`. LIGHT, 100 per day per host. Needs Pro or higher plus the Webinar add-on. Returns `201`.
- `type`: 5 webinar (default), 6 recurring no fixed time, 9 recurring fixed time.
- Other fields mirror meetings: `topic`, `start_time`, `timezone`, `duration`, `agenda`, `settings.approval_type`, `settings.registration_type`, `recurrence`.
- Response example includes `id`, `uuid`, `host_id`, `registration_url`, `join_url`, `password`, `occurrences[]`.

### 3.4 Add a webinar registrant
`POST /webinars/{webinarId}/registrants`. LIGHT. Pro or higher with Webinar add-on. Same body as meeting registrant. Response example:
```json
{ "id": 92674392836, "join_url": "https://example.com/j/22222", "registrant_id": "fdgsfh2ey82fuh",
  "start_time": "2021-07-13T21:44:51Z", "topic": "My Webinar", "status": "approved", "occurrences": [ ... ] }
```
Errors include `400` 3000 (registration not required on this webinar, or attendee limit reached), 3027 (host cannot register), 3038 (webinar is over).

### 3.5 Attendance and duration

Two routes per product. Reports carry `registrant_id` only when asked.

#### Meeting participant report
`GET /report/meetings/{meetingId}/participants?page_size=30&next_page_token=&include_fields=registrant_id`
- HEAVY. Pro or higher. Meetings with two or more participants including the host. Error 12702 for meetings older than a year.
- `{meetingId}` can be the meeting ID (latest instance) or a UUID. Double-encode a UUID that starts with `/` or contains `//`.
- Response:
```json
{ "next_page_token": "", "page_count": 1, "page_size": 30, "total_records": 1,
  "participants": [{ "id": "", "participant_user_id": "", "user_id": "27423744", "name": "", "user_email": "",
    "registrant_id": "", "join_time": "2022-03-23T06:58:09Z", "leave_time": "2022-03-23T07:02:28Z",
    "duration": 259, "status": "in_meeting", "failover": false, "customer_key": "", "bo_mtg_id": "" }] }
```
- `duration` is in seconds. Someone who leaves and rejoins gets a new `user_id` and a separate row, so sum rows per `registrant_id` (or email) for total time.
- `user_email` is empty for people outside the host's account, with some exceptions. Do not rely on email for matching. Use `registrant_id`.

#### Past meeting participants
`GET /past_meetings/{meetingId}/participants`
- MEDIUM. Pro or higher. Last 15 months. Returns `registrant_id`, `join_time`, `leave_time`, `duration`, `internal_user`.
- Hundreds of participants: data takes time to generate. A `duration` of 0 means it was called too early. Wait and retry.

#### Past meeting details
`GET /past_meetings/{meetingId}` returns `start_time`, `end_time`, `duration` (minutes), `participants_count`, `total_minutes`.

#### Webinar participant report
`GET /report/webinars/{webinarId}/participants`. HEAVY. Last 6 months. Same shape as the meeting report.

#### Past webinar participants
`GET /past_webinars/{webinarId}/participants`. MEDIUM. Same shape as past meeting participants.

Suggested flow: on `meeting.ended`, queue a job a few minutes later that pulls the report, retries if durations are 0, then writes attendance per `registrant_id`. Live webhooks give a fast first pass. The report is the record.

---

## 4. Webhooks

### Endpoint requirements
- Public `https` URL with a fully qualified domain name, TLS 1.2 or later, valid CA certificate chain.
- Accept POST with JSON. Reply `200` or `204` within 3 seconds. Acknowledge first, process after.

### URL validation (CRC challenge)
Zoom posts `{"event":"endpoint.url_validation","payload":{"plainToken":"..."}}` when the owner clicks **Validate**, and again every 72 hours. Reply within 3 seconds:
```js
const encryptedToken = crypto.createHmac('sha256', ZOOM_WEBHOOK_SECRET_TOKEN)
  .update(body.payload.plainToken).digest('hex');
res.writeHead(200, { 'content-type': 'application/json' });
res.end(JSON.stringify({ plainToken: body.payload.plainToken, encryptedToken }));
```
Revalidation failures: owner emailed after 2 and after 4 consecutive failures. After 6, Zoom stops sending and disables the subscription. Recovery is re-enable, Validate, Save in the app.

### Signature check (every event)
Headers: `x-zm-signature`, `x-zm-request-timestamp`.
```js
const msg = `v0:${req.headers['x-zm-request-timestamp']}:${rawBody}`;
const expected = 'v0=' + crypto.createHmac('sha256', ZOOM_WEBHOOK_SECRET_TOKEN).update(msg).digest('hex');
// compare with crypto.timingSafeEqual against req.headers['x-zm-signature']
```
Zoom's sample uses `JSON.stringify(request.body)`. In a plain Node server, hash the raw body bytes as received instead, since a re-serialised body can differ. The docs do not state a timestamp tolerance window. Checking timestamp freshness is our own choice.

### Retries
- Retried up to 3 times for responses `>= 500` and some internal error codes. Not retried for 3xx or 4xx.
- Timing: 5 minutes after the first attempt, then 20 minutes, then 60 minutes.
- After three failed retries the event is dropped. Make handlers idempotent and keep the report pull as backstop.

### Events we need (payload envelope: `{ event, event_ts, payload: { account_id, object } }`)

`meeting.started`: host starts a meeting.
```json
{ "object": { "id": "", "uuid": "", "host_id": "", "host_email": "", "topic": "", "type": 0, "start_time": "", "timezone": "", "duration": 1 } }
```
`meeting.ended`: host ends the meeting. Same object plus `end_time`.

`meeting.participant_joined`: any attendee, host included, joins.
```json
{ "object": { "id": "", "uuid": "", "host_id": "", "topic": "", "start_time": "", "duration": 1,
  "participant": { "user_id": "", "user_name": "", "id": "", "participant_uuid": "", "join_time": "", "email": "",
    "registrant_id": "", "participant_user_id": "", "customer_key": "", "phone_number": "" } } }
```
`meeting.participant_left`: same, with `leave_time` and `leave_reason` instead of `join_time`.

`webinar.registration_created`: someone registers for a webinar.
```json
{ "object": { "uuid": "", "id": 1, "host_id": "", "topic": "", "type": 5, "start_time": "", "duration": 1, "timezone": "",
  "occurrences": [{ "occurrence_id": "", "start_time": "" }],
  "registrant": { "id": "", "first_name": "", "last_name": "", "email": "", "phone": "", "custom_questions": [{ "title": "", "value": "" }],
    "status": "approved", "join_url": "", "tracking_source": { "id": "", "source_name": "", "tracking_url": "" } } } }
```
Matching events exist for the other product: `meeting.registration_created`, `webinar.started`, `webinar.ended`, `webinar.participant_joined`, `webinar.participant_left`. Subscribe to both sets if workshops can be either type. Note that the `waiting_room` and `breakout_room` variants (for example `meeting.participant_joined_waiting_room`) are separate events. Do not count them as attendance.

Each event is enabled per app on the Feature page, and the app needs the event's scope (section 2). The host must be a user in the account.

---

## 5. Rate limits

Per account plan:
| Type | Free | Pro | Business+ |
|---|---|---|---|
| Light | 4/s, 6,000/day | 30/s | 80/s |
| Medium | 2/s, 2,000/day | 20/s | 60/s |
| Heavy | 1/s, 1,000/day | 10/s | 40/s |
| Resource-intensive | 10/min, 30,000/day | 10/min | 20/min |

Heavy plus resource-intensive share a daily cap: Pro 30,000/day, Business+ 60,000/day.

Per-user and per-registrant limits (UTC day, reset 00:00 UTC):
- Meeting and webinar create/update: 100 per day per host user, across all their meetings and webinars.
- Registration: 3 per day for the same registrant in the same meeting or webinar.
- Registrant status updates: 10 per day for the same registrant in the same meeting or webinar.

Going over returns `429` with a per-second or daily message. The rate-limit page says to "refer to the response header" for when to retry but does not name the headers. Back off on 429 and read whatever retry header comes back. Do not hard-code header names from memory.

Workshop impact: one host can create at most 100 meetings or webinars per day. The report endpoints are HEAVY, so pull them once per event after it ends, not on a poll.

---

## 6. Meeting vs webinar licence

| | Meeting | Webinar |
|---|---|---|
| Licence | Basic or Pro. Registration needs a Licensed (Pro or higher) host | Pro or higher plus the Webinar add-on |
| Attendees | Everyone can talk, share screen and chat | Only hosts and panelists present. Attendees are view-only, listen-only mode |
| Video / share | All participants | Hosts and panelists only |
| Registration | Basic: off. Pro: optional basic registration | Built-in registration with custom fields and branding |
| Practice session | No | Yes |
| Reports | Attendance, duration, polls | Registration data, engagement, Q&A, polls, surveys |
| Capacity (support page) | Basic/Pro up to 100. Large Meeting add-on up to 5,000 | Up to 1 million view-only, depending on capacity bought |
| Registrant cap (API) | 4,999 per meeting | not stated on the endpoint |

Zoom's own figures for webinar capacity disagree: the Create a webinar API text says up to 10,000 attendees, the webhook text says up to 1,000, the support page says up to 1 million depending on capacity purchased. The real cap is whatever the owner's purchased licence allows. Confirm on the account.

Support page guidance: under 500 participants, a regular Pro meeting is usually enough. For interactive workshops, a meeting is the better fit, since webinar attendees cannot speak or share video unless promoted. A recurring meeting cannot be converted to a webinar.

---

## 7. Zoom for Claude MCP connector (owner side)

The "Zoom for Claude" connector is already connected in this Claude workspace. Its tools include `meeting_create`, `meeting_update`, `meeting_delete`, `search_meetings`, `get_meeting_assets`, `recordings_list` and `in_meeting_control`. It acts as the signed-in Zoom user. Use it for the owner's own ad hoc work in Claude (checking a meeting, pulling a recording, fixing a schedule). It is not a backend for the Node app. The app talks to the REST API with its own S2S credentials.

---

## 8. Not covered or not verified
- Exact 429 response header names (not on the rate-limit page).
- A timestamp freshness window for webhook signatures (not in the docs).
- Webinar registrant cap per webinar from the API reference.
- Nothing here was tested against a live account. No calls were made.
