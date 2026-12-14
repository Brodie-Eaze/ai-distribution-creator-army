# Public: Machine endpoints and webhooks

Purpose: the endpoints that other systems call (Stripe, GHL, Zoom, SMS and email providers, MCP clients, connector agents, partner apps, iOS) plus the two public link handlers that go out in messages.
Who can see it: no browser session. Each endpoint has its own gate, listed per row. Server POST routes backend/server.js:272-327; machine routes `machine()` backend/server.js:187-228 (dispatched at backend/server.js:262); engine routes backend/lib/engine-routes.js:249-313. While the database is down `/hooks/*`, `/mcp` and `/api/connectors/*` answer 503 (backend/server.js:258).
URL(s): `/hooks/stripe`, `/hooks/ghl/registered`, `/hooks/ghl/attended`, `/hooks/zoom`, `/hooks/sms/inbound`, `/hooks/sms/status`, `/hooks/email/events`, `/hooks/inbound/<key>`, `/mcp`, `/api/kit/items`, `/api/connectors/work`, `/api/connectors/views` and other `/api/connectors/*` posts, `/api/v1/*`, `/u/<token>`, `/mt/<token>`, `/.well-known/apple-app-site-association`.

Here each control is an endpoint.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| Stripe webhook | Stripe, signed with `STRIPE_WEBHOOK_SECRET` | POST `/hooks/stripe` (1 MB cap) | backend/server.js:272-275; `verifyStripe`; `handleStripe` backend/lib/payments.js:115 | `charge.succeeded` and `charge.refunded` create or reverse sales and commissions; `charge.dispute.*` goes to the dispute handler; other types ignored | caller gets `{}` 200; bad signature 400 | system.test.js: "Stripe rejects forged signatures and excludes known non-seat products"; system.test.js: "PostgreSQL and HTTP creator journey" | works |
| GHL sign-up relay | GHL workflow with header `X-GHL-Secret` = `GHL_INBOUND_SECRET`; no header needed when `platform_settings.ghl_registered_auth='open'` | POST `/hooks/ghl/registered` | backend/server.js:311-322 (limit `ghlreg:<ip>`) | `store.register` with source `ghl_hook`, creator from `creator` or the page URL, click from `cid`; consent forced to on when the body has none | `{creator: <code or null>}`; bad secret 401; bad body 400 | system.test.js: "with WORKSHOP_URL set, creator links go to the GHL page and GHL sign-ups are credited by click id" | works (fixed since money#B6: the secret is now required by default). While `ghl_registered_auth` is `open`, anyone can post registrations that credit a creator by code (new, risk) |
| GHL attendance | GHL with `X-GHL-Secret` | POST `/hooks/ghl/attended` | backend/server.js:324-327; `store.attend` backend/lib/store.js:178 | marks the email's registrations attended | `{}`; bad secret 401; bad email 400 | system.test.js: "registration honors the recorded cookie over page code and GHL attendance is authenticated"; system.test.js: "HTTP boundaries reject malformed attendance, oversized input and repeated submissions" | works |
| Zoom webhook | Zoom, signed | POST `/hooks/zoom` (1 MB cap) | engine-routes.js:291-292; `zoom.webhook` | attendance, meeting events, liveness; URL validation challenge | 200 or 401 with no store on a bad, missing or stale signature; replays are no-ops | zoom.test.js: "webhook security: bad, missing or stale signature is 401 and stores nothing; challenge rules; replay is a no-op; liveness recorded" (calls the handler) | works |
| SMS inbound (STOP, START, HELP) | SMS provider, signed | POST `/hooks/sms/inbound` | engine-routes.js:270-273; backend/engine/messaging/webhooks.js `smsInbound` | opt-out or opt-in for the number; HELP reply | provider reply body | workshop-funnel.test.js: "T-F53 STOP: signature checked, number opted out at once, idempotent, START restores, HELP replies" (calls the handler) | works |
| SMS delivery status | SMS provider, signed | POST `/hooks/sms/status` | same file, `smsStatus` | message delivery state | 200 | MISSING | works (by code) |
| Email events | email provider, password checked | POST `/hooks/email/events` | same file, `emailEvents` | hard bounce and complaint suppress the address; delivery and click recorded | 200; bad password refused | workshop-funnel.test.js: "T-F53 email events: hard bounce and complaint suppress, delivery and click recorded, bad password refused" (calls the handler) | works |
| Workflow inbound webhook | any sender with the workflow's key and `X-CA-Signature` | POST `/hooks/inbound/<key>` | engine-routes.js:264-265; `workflows.inbound.receive` | starts the workflow's trigger | status only | workflows.test.js: "GHL parity: inbound webhook, tag trigger, goal step, update value, forgotten contact, reschedule" | works |
| MCP server | owner's MCP client with a `cak_mcp_` token; Origin must be absent or equal `PUBLIC_URL` | POST `/mcp` (20 KB) | backend/server.js:209-219; `connectors.authenticate` backend/lib/connectors/index.js:182; `mcp.handle` | whatever the called tool does, inside the token's scopes; tool calls rate limited per token, handshake not | JSON-RPC result, 202 for notifications; 401 no token, 403 wrong origin, 400 `-32700` parse error, 429 | connectors.test.js: "connectors 28: MCP needs an mcp token, the right scope, an own origin and an intent"; accounts.test.js: "accounts 13: an MCP session is not cut off after a handful of calls" | works |
| Weekly kit upload | script with a `cak_mcp_` token holding `kit:write` | POST `/api/kit/items` (multipart, field `media`) | backend/server.js:191-206 | a published content item, creative push queued, audit "items/content/save (batch key)" | `{id}`; 401, 403 without the scope, 400 `multipart_required` or `media_required`, 429 | accounts.test.js: "accounts 14: weekly kit batches need a kit:write key and a file, and land as images or reels" | works |
| Connector work queue | connector agent with a `cak_ingest_` token and `x-ca-timestamp` within 300 s | GET `/api/connectors/work` | backend/server.js:220-225; `connectors.workFor` | nothing | JSON list of work; 401 on any auth failure; 429 | connectors.test.js: "connectors 22, 23: replays are duplicates, ..." | works |
| Connector ingest (`/api/connectors/views` and other paths) | same token and timestamp | POST | backend/server.js:226-228; `connectors.ingest` | stored views and metrics; replays are duplicates | JSON result; 400 `invalid_json` or `invalid_request`; 429 past the per-token limit | connectors.test.js: "connectors 22, 23: replays are duplicates, ..."; connectors.test.js: "connectors 25: requests past the limiter for one token get 429" | works |
| Partner API | partner app with a plugin token | GET `/api/v1/creators`, POST `/api/v1/creators/link-requests`, GET `/api/v1/creators/<link name>/stats`, GET `/api/v1/events`, GET and POST `/api/v1/webhooks`, DELETE `/api/v1/webhooks/<id>` | engine-routes.js:249-263; backend/lib/plugins | link requests, partner webhook endpoints | JSON; 401, 403 on missing scope, 404 for unapproved creators, 429 with Retry-After 60 | engine-journey.js: "owner publishes block and uploaded pages, changes workflow status, creates integration and credits sale" (HTTP); plugins.test.js: "missing scope is 403 with no data; rate limit is per token" and "link requests do not reveal codes; unapproved creators are 404 everywhere" (calls the API functions) | works |
| Unsubscribe link `/u/<token>` with "Confirm unsubscribe" (button) | anyone holding the email's link | GET shows the page; POST opts out | engine-routes.js:266-269; `platform.outbox.readUnsubscribe` and `optOut` | the recipient is opted out of that channel | "Unsubscribe" with "Confirm unsubscribe", then "You have unsubscribed"; bad token 404 | MISSING (platform.test.js: "outbox drain: suppression never reaches adapter, SMS needs consent, quiet hours move marketing only, retry backoff then failed" checks the token parser only) | works (by code) |
| Message link click `/mt/<token>` | anyone holding the message | GET | engine-routes.js:274-276; backend/engine/messaging/webhooks.js `click` | click recorded; no cookies read or set | 302 to the target; bad token 404 | workshop-funnel.test.js: "T-F53 email events: hard bounce and complaint suppress, delivery and click recorded, bad password refused" (calls the handler) | works |
| iOS universal links file | iOS | GET `/.well-known/apple-app-site-association` | engine-routes.js:312-313 (only when `APPLE_TEAM_ID` is a 10-character team id) | nothing | JSON naming app `<team>.com.aidistribution.creators` for path `/m/auth`; without the team id the path falls through and redirects to `/` | MISSING | works (by code) |

## Jobs
### A Stripe sale reaches the right creator
1. Stripe posts `charge.succeeded` to `/hooks/stripe`. proof: system.test.js: "Stripe rejects forged signatures and excludes known non-seat products"
2. The sale is matched to a registration and commission is held. proof: system.test.js: "PostgreSQL and HTTP creator journey"
Job proof: system.test.js: "PostgreSQL and HTTP creator journey". Status: works

### GHL reports a sign-up and attendance
1. The GHL workflow posts to `/hooks/ghl/registered` with the secret. proof: system.test.js: "with WORKSHOP_URL set, creator links go to the GHL page and GHL sign-ups are credited by click id"
2. Later it posts `/hooks/ghl/attended`. proof: system.test.js: "registration honors the recorded cookie over page code and GHL attendance is authenticated"
Job proof: system.test.js: "with WORKSHOP_URL set, creator links go to the GHL page and GHL sign-ups are credited by click id". Status: works

### A recipient unsubscribes from an email
1. Open `/u/<token>`, press "Confirm unsubscribe". proof: MISSING
Job proof: MISSING. Status: works (by code)

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Partner stats per creator | `plugins.api.stats` | plugins.test.js: "stats money equals groupedMetrics; partner sees no gross" checks it equals the console grouped metrics. |

## Partner API fields
A creator is named by their link name: the name in the link they copy from their Links page. Requests also accept a retired link name or the older creator code, so a partner that stored one keeps working, and old `/c/<code>` links keep crediting the creator.

`code` follows renames: when the owner or the creator changes the link name, every later response and event carries the new one. Partners should store and match creators on `creator_id`, which never changes.

| Field | Where | What it holds |
|---|---|---|
| `creator_id` | `GET /api/v1/creators`, `GET /api/v1/creators/<link name>/stats`, `GET /api/v1/events` and webhook bodies (`data.creator_id`) | The creator's id, as a string. It never changes. |
| `code` | `GET /api/v1/creators`, `GET /api/v1/creators/<link name>/stats` | The creator's live link name (`links.publicSlug`), the same one their own links show, even when the request used a retired name. The older creator code only when they have no link name. Changes on a rename. |
| `display_name` | `GET /api/v1/creators` | The creator's display name. |
| `links[].url` | `GET /api/v1/creators` | The address the creator copies (`links.urlFor`): `/c/<link name>` for the main link, `/c/<link name>/<campaign>` for any other, with `?sub=` when the link has a sub-ID. No `utm_` parameters. On the link host when one is set. Main link first. |
| `links[].label`, `links[].source`, `links[].campaign` | `GET /api/v1/creators` | The link's label, platform and campaign name. |
| `data.creator_code` | `GET /api/v1/events` and webhook bodies | The creator's live link name when the event is read or sent, as above. Changes on a rename. |
| `<link name>` in a path, `code` in `POST /api/v1/creators/link-requests` | requests | A link name, a retired link name or the older creator code. |
