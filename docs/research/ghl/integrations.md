# GoHighLevel reverse engineering: Integrations and plugins

Lane: marketplace app model, OAuth scopes, webhook events, Stripe, Zoom, custom webhook actions, API v2 resources for funnels, forms, calendars, contacts, opportunities, payments.

Method: read only. Sources were the GHL MCP connector operation catalogue (describe_operation only, no record data pulled, no executes) [api], the public GoHighLevel/highlevel-api-docs GitHub repo and marketplace.gohighlevel.com docs [docs], and help.gohighlevel.com articles [docs]. The logged-in GHL UI was NOT opened in this pass, so there are no [ui] facts. Every screen description below comes from help articles and is tagged [docs]. Anything not stated in a source is marked INFERRED.

Tags: [api] = GHL MCP operation schema. [docs] = official GHL docs. INFERRED = my reading, not stated.

---

## 1. Data model

### 1.1 Tenancy
- Two token holders: Company (agency) and Location (sub-account). user_type values `Company` and `Location` [docs].
- An agency token can mint a location token via POST `https://services.leadconnectorhq.com/oauth/locationToken` with `companyId` and `locationId` in the body [docs].
- Almost every v2 resource is scoped to a location. The MCP injects `locationId` (or `altId` + `altType=location` for payments) from the session [api].

### 1.2 Marketplace app
- App settings live at marketplace.gohighlevel.com. An app has scopes, client keys, redirect URI, webhook URL, event subscriptions, optional workflow actions/triggers, custom pages, custom JS, conversation providers, payment provider [docs].
- APP Type: Private (internal, not listed) or Public (listed after approval). Docs recommend starting Private [docs].
- Target User: Sub-account (recommended, about 95% of apps) or Agency [docs].
- Who can install: "Both Agency & Sub-account" (recommended) or Agency only [docs].
- Listing Type: White-label option exists [docs].
- Externally billed apps must call a Billing webhook to authorize each install; multi-install sends comma-separated locationIds in the billing URL and must be called per location and company [docs].
- Webhook install events: `AppInstall` payload fields type, appId, companyId, locationId, userId, planId, trial{onTrial, trialDuration, ...} [docs]. `AppUninstall` also exists [docs].

### 1.3 Payments objects (API response fields)
- Transaction (GET /payments/transactions) item fields: _id, altId, altType, amount, amountRefunded, chargeId, chargeSnapshot, contactEmail, contactId, contactName, createdAt, createdBy, currency, entityId, entitySourceId, entitySourceMeta, entitySourceName, entitySourceSubType, entitySourceType, entityType, fulfilledAt, ipAddress, liveMode, mergedFromContactId, paymentMethod, paymentProviderConnectedAccount, paymentProviderType, status, subscriptionId, updatedAt [api].
- Order (GET /payments/orders) item fields: _id, altId, altType, amount, contactEmail, contactId, contactName, couponCode, createdAt, createdBy, currency, discount, fulfillmentStatus, liveMode, onetimeProducts, recurringProducts, sourceId, sourceMeta, sourceName, sourceSubType, sourceType, status, subtotal, totalProducts, updatedAt [api].
- Order paymentStatus enum: paid, unpaid, refunded, partially_paid [api].
- Example source values: entitySourceType `funnel`, entitySourceSubType `two_step_order_form` [api].
- OrderCreate webhook payload: type, altId, altType, _id, contactId, contactSnapshot{locationId, id, address1, city, companyName, country, source, dateAdded, dateOfBirth, dnd, email, name, firstName, lastName, phone, postalCode, ...}, status, fulfillmentStatus, currency, amount, liveMode, items[]{name, qty, product, price}, amountSummary{discount, shipping, subtotal, tax}, taxSummary[]{_id, amount, calculation, name, rate}, source{id, name, type, subType, meta}, createdAt, updatedAt [docs].
- Custom payment provider config (GET /payments/custom-provider/connect) fields: _id, createdAt, deleted, description, imageUrl, locationId, marketplaceAppId, name, paymentProvider, paymentsUrl, queryUrl, traceId, updatedAt [api].

### 1.4 How a sale maps to a contact
- Every transaction and order carries `contactId` plus a denormalised contactEmail and contactName [api].
- Orders link to their origin through sourceType/sourceSubType/sourceId (for example a funnel order form) [api].
- Transactions carry `mergedFromContactId`, which implies the transaction follows the surviving contact after a contact merge. INFERRED.
- Transactions can be filtered by contactId, subscriptionId, entityId, entitySourceType, entitySourceSubType, paymentMode (example `live`), startAt, endAt [api].
- Order forms always require Full Name and Email [docs]. Contact dedupe for form and calendar submissions is controlled by the "Allow Duplicate Contacts" preference [docs]. That a checkout matches an existing contact by email and otherwise creates one is INFERRED; no article states it.
- Stripe payments made before the connection are not imported; only new transactions through HighLevel are tracked [docs].

### 1.5 Forms, calendars, funnels
- Form submission (GET /forms/submissions) item fields: contactId, createdAt, email, formId, id, name, others [api]. `others` holds the remaining answers. INFERRED.
- Calendar event (GET /calendars/events) item fields: address, appointmentStatus, assignedResources, assignedUserId, calendarId, contactId, createdBy, dateAdded, dateUpdated, deleted, description, endTime, groupId, id, isRecurring, locationId, masterEventId, notes, rescheduledAt, rrule, startTime, title, users [api].
- Funnel list (GET /funnels/funnel/list) returns count, funnels, traceId; filters category, limit, name, offset, parentId, type [api].

---

## 2. Screens and fields (all [docs], none observed in UI)

### 2.1 Payments > Integrations
- Path: Sub-account > Payments > Integrations > Stripe > "Connect" or "Connect with Stripe" [docs].
- After connect: status shows connected or enabled; "Manage" button opens payment method settings [docs].
- Manage > "Manage Payment Methods": list of methods grouped by product area, each with an on/off toggle; a "Subscriptions" drop-down shows only if subscription products exist. Methods named include Apple Pay, Google Pay, ACH, iDEAL, SEPA, Affirm, Klarna, Afterpay, Clearpay [docs].
- Test and Live are configured separately. Calendar and form payments each have their own Test/Live switch [docs].
- Channel-level provider settings can route payments to another connected provider, falling back to default if disconnected [docs].

### 2.2 Payments > Products
- "Import From Stripe" button: search product, pick a recurring price, click "Import" [docs].
- Eligible: monthly, yearly, other recurring prices, Live mode only. Not eligible: one-time, metered or usage-based, test-mode, already imported [docs].
- Import also creates a matching product and price in Stripe Test mode, and possibly in PayPal if connected [docs].

### 2.3 Zoom connection
- Settings > My Profile > Calendar section > Video Conferencing tab > "+ Add New" > Connect (Zoom) [docs].
- Or Settings > Calendar Settings > Connections > Video Conferencing > Add New > Connect [docs].
- Newest path: Calendars > Settings > Connections > Video Conferencing > Add New > Zoom [docs].
- Status check: My Profile > Calendar Settings > Video Conferencing; "Disconnect" to swap accounts [docs].
- On the calendar: meeting location set to Zoom [docs].

### 2.4 Workflow action: Webhook (outbound)
- Fields: Action Name; Method (POST default); URL; CUSTOM DATA rows via "+ Add item" with Key and Value (values accept merge fields such as {{contact.source}}) [docs].
- Payload always includes contact standard and custom fields and a location object; opportunity, appointment, order, invoice, task, note, message, workflow objects appear only when the trigger relates to them [docs].
- Appointment times sent as YYYY-MM-DDTHH:mm:ss in location timezone; task due dates in UTC [docs].

### 2.5 Workflow action: Custom Webhook (LC Premium)
- Event: CUSTOM, POST, GET [docs].
- Method under CUSTOM: GET, POST, PUT, DELETE; the article also lists PATCH, HEAD, OPTIONS elsewhere [docs].
- URL (path merge fields allowed, for example {{contact.id}}) [docs].
- Authorization: Bearer Token; API Key; Basic Auth (Username, Password); OAuth2 (token from Global Workflow Settings > OAuth2 / Manage Tokens); No auth [docs].
- Headers (key/value); Query Parameters (key/value); Content-Type and Raw Body (CUSTOM only); Body key/value (POST only); "Save response from this Webhook" (GET, account-gated) [docs].
- Variable picker icon beside URL, Headers, Query Parameters, Body [docs].

### 2.6 Marketplace custom workflow action (developer side)
- Action: Name, Icon, Short description, Summary, Key (immutable, used as {{key.data.field}}) [docs].
- Manage Fields: Name, Type, Reference key, Default Value, Required, "Alters Dynamic Field". Types: String, Numerical, Select, Multiple Select, Radio, Toggle, Checkbox, Attachment, Hidden, Dynamic [docs].
- Option sources: Constants, Internal Reference, External API (GET returning options[{label,value}]) [docs].
- Validation: pre-defined, regex, arrow function; each needs an error message [docs].
- Execution: API or Custom code; optional Pause Execution and Multi-branch [docs].
- Response data: paste sample response to create variables for later steps [docs].
- Lifecycle: draft, review, then published to all sub-accounts [docs].

---

## 3. Workflows (numbered steps)

### 3.1 Install a marketplace app (OAuth authorization code)
1. Build the install URL: `https://marketplace.gohighlevel.com/v2/oauth/chooselocation?` with response_type, client_id, redirect_uri, scope (space separated). White-label variant uses marketplace.leadconnectorhq.com [docs].
2. Admin picks location or agency and grants access [docs].
3. Browser returns to redirect_uri with `code` (and your `state`) [docs].
4. POST `https://services.leadconnectorhq.com/oauth/token` with grant_type=authorization_code, user_type Company or Location [docs].
5. Store access token (expires_in 86399 Company, 86400 Location) and refresh token [docs].
6. Code expires in 5 minutes, single use [docs].
7. Refresh with grant_type=refresh_token. Each use invalidates the old refresh token and returns a new one; unused refresh tokens last up to one year [docs].
8. For agency installs, mint per-location tokens via /oauth/locationToken [docs].
9. Receive `AppInstall` webhook; on removal, `AppUninstall` [docs].

### 3.2 Receive and verify webhooks
1. In the app, subscribe to events and add the matching scope for each event [docs].
2. Event subscriptions and endpoint can change any time; scopes only while the app is in draft [docs].
3. On receipt, verify `X-GHL-Signature`: base64 Ed25519 signature of the raw body against the GHL public key [docs].
4. Key rotation: current key valid until 21 Dec 2026 07:30 UTC; new key after. Accept either until cutoff [docs].
5. Return 2xx. Anything else, a timeout or a connection failure triggers retries: exponential backoff plus jitter, up to 12 retries [docs].
6. Manual retry from the Webhook Logs dashboard (latest attempt, only if not yet delivered) [docs].

### 3.3 Connect Stripe and sell
1. Payments > Integrations > Stripe > Connect [docs].
2. Log in to Stripe, authorize HighLevel [docs].
3. Confirm connected; Manage > Manage Payment Methods; toggle methods per Test and Live [docs].
4. Create one-time products in HighLevel; import recurring ones via Payments > Products > Import From Stripe [docs].
5. Add the product to a funnel order form, form payment element, calendar payment, or invoice yourself; import does not do this [docs].
6. Buyer pays. An order and transaction are written with contactId and source fields [api]. OrderCreate fires [docs]; InvoicePaid fires for invoice payments [docs].
7. Read back: GET /payments/orders, /payments/transactions, /payments/subscriptions filtered by contactId or source [api].

### 3.4 Zoom links on bookings
1. Each user connects their own Zoom under Video Conferencing [docs].
2. On a Personal, Round Robin, Service or Collective calendar, set meeting location to Zoom [docs].
3. Each booking gets a unique Zoom link [docs].
4. Put {{appointment.location}} in confirmation templates so the link shows in email and SMS [docs].
5. Event calendars have no assigned user, so paste a static link instead [docs].
6. After a reconnect, links are generated for upcoming appointments created during the outage [docs].

### 3.5 Custom Webhook out to our own backend
1. Agency enables Workflow LC Premium Triggers & Actions in company settings [docs].
2. In a workflow add Custom Webhook; Event CUSTOM; Method POST; URL; Authorization Bearer Token or API Key; Content-Type application/json; Raw Body with merge fields [docs].
3. Test Workflow with a sample record; check Execution Logs for status codes [docs].
4. Publish the workflow [docs].
5. Billing: 100 free executions per sub-account after enable, then $0.01 per execution from the Agency Wallet unless rebilled [docs].

---

## 4. API v2 operations (operation IDs from the GHL MCP)

Base host for tokens: services.leadconnectorhq.com [docs]. Paths below are confirmed only where shown; others are listed by operationId.

| Area | Read operations | Path, scope |
|---|---|---|
| Contacts | search-contacts-advanced, get-contact, get-duplicate-contact, get-contacts-by-businessId, get-appointments-for-contact | POST /contacts/search, contacts.readonly, pageLimit max 100, searchAfter cursor [api] |
| Opportunities | get-pipelines, search-opportunity, search-opportunities-advanced, get-opportunity | opportunities.readonly [docs] |
| Forms | get-forms, get-forms-submissions | GET /forms/submissions, forms.readonly, limit max 100 default 20, startAt defaults to one month back [api] |
| Surveys | get-surveys-submissions | surveys.readonly [docs] |
| Calendars | get-calendars, get-calendar-events, get-appointment, get-appointment-notes, get-blocked-slots, getCalendarSchedule, get-event-notification | GET /calendars/events, calendars/events.readonly, needs startTime and endTime in ms plus one of calendarId, userId, groupId [api] |
| Funnels | getFunnels, getPagesByFunnelId, getPagesCountByFunnelId | GET /funnels/funnel/list, funnels/funnel.readonly; unfiltered list currently fails, send type=funnel [api] |
| Payments | list-orders, get-order-by-id, list-order-fulfillment, list-order-notes, list-transactions, get-transaction-by-id, list-subscriptions, get-subscription-by-id, list-coupons, get-coupon, list-integration-providers, fetch-config | GET /payments/orders (payments/orders.readonly, altType=location required), GET /payments/transactions (payments/transactions.readonly), GET /payments/custom-provider/connect (payments/custom-provider.readonly) [api] |
| Products | products.list-invoices (List Products), get-product-by-id, list-prices-for-product, get-price-by-id-for-product, get-product-collection | products.readonly, products/prices.readonly [docs] |
| Invoices | invoices.list-invoices, get-invoice, list-invoice-schedules, list-invoice-templates, get-invoice-settings | invoices.readonly [docs] |
| Custom fields | get-custom-fields, get-custom-field, get-custom-fields-by-object-key, get-custom-values | locations/customFields.readonly, locations/customValues.readonly [docs] |
| Workflows | search-workflows, get-workflow-logs, get-workflow-log-statistics | workflows.readonly [docs] |
| Objects | get-object-by-location-id, get-object-schema-by-key, get-association-by-object-keys | objects/schema.readonly [docs] |

Write operations exist in the catalogue (create-config, disconnect-config, custom-provider-marketplace-app-update-capabilities, create-coupon, create-invoice, text2pay-invoice and more) [api]. None were described or run.

### 4.1 Scopes (from docs/oauth/Scopes.md) [docs]
businesses.readonly/write; calendars.readonly/write; calendars/events.readonly/write; calendars/groups.readonly/write; calendars/resources.readonly/write; campaigns.readonly; contacts.readonly/write; conversations.readonly/write; conversations/message.readonly/write; conversations/livechat.write; courses.write; emails/builder.readonly/write; emails/schedule.readonly; forms.readonly; funnels/funnel.readonly; funnels/page.readonly; funnels/pagecount.readonly; funnels/redirect.readonly/write; invoices.readonly/write; invoices/schedule.readonly/write; invoices/template.readonly/write; links.readonly/write; locations.readonly/write; locations/customFields.readonly/write; locations/customValues.readonly/write; locations/tags.readonly/write; locations/tasks.readonly; locations/templates.readonly; medias.readonly/write; oauth.readonly/write; objects/record.readonly/write; objects/schema.readonly/write; opportunities.readonly/write; payments/integration.readonly/write; payments/orders.readonly/write; payments/subscriptions.readonly; payments/transactions.readonly; products.readonly/write; products/prices.readonly/write; saas/company.write; saas/location.write; snapshots.readonly; socialplanner/* (account, category, csv, oauth, post, tag); surveys.readonly; users.readonly/write; workflows.readonly; blogs/* (author, category, check-slug, list, post, post-update, posts).
Also seen on the API side but not in that list: payments/custom-provider.readonly [api].

### 4.2 Webhook event names (docs/webhook events/) [docs]
AppInstall, AppUninstall, AppointmentCreate, AppointmentDelete, AppointmentUpdate, AssociationCreate, AssociationDelete, AssociationUpdate, CampaignStatusUpdate, ContactCreate, ContactDelete, ContactDndUpdate, ContactTagUpdate, ContactUpdate, ConversationUnreadWebhook, InboundMessage, InvoiceCreate, InvoiceDelete, InvoicePaid, InvoicePartiallyPaid, InvoiceSent, InvoiceUpdate, InvoiceVoid, LCEmailStats, LocationCreate, LocationUpdate, NoteCreate, NoteDelete, NoteUpdate, ObjectSchemaCreate, ObjectSchemaUpdate, OpportunityAssignedToUpdate, OpportunityCreate, OpportunityDelete, OpportunityMonetaryValueUpdate, OpportunityStageUpdate, OpportunityStatusUpdate, OpportunityUpdate, OrderCreate, OrderStatusUpdate, OutboundMessage, PlanChange, PriceCreate, PriceDelete, PriceUpdate, ProductCreate, ProductDelete, ProductUpdate, ProviderOutboundMessage, RecordCreate, RecordDelete, RecordUpdate, RelationCreate, RelationDelete, TaskComplete, TaskCreate, TaskDelete, UserCreate.
Not in this list: a form-submission event and a transaction or payment-received event. Form submissions and "Payment received" exist only as workflow triggers [docs], so an app must poll /forms/submissions and /payments/transactions or use a workflow webhook. INFERRED from the absence.

---

## 5. Limits

- API rate limit: 100 requests per 10 seconds burst, 200,000 per day, per marketplace app per Location or Company. Headers include X-RateLimit-Limit-Daily [docs].
- Webhook retries: 12 max, exponential backoff with jitter [docs].
- Webhook health: checked about every 3 days over the last 3 days, only above 10,000 webhooks; under 90% success first warns, second consecutive flag pauses delivery to that URL [docs].
- Webhook logs: health 72 hours, day logs 7 days [docs].
- Scopes locked once the app is live [docs].
- One Stripe account per sub-account [docs]. Stripe price changes do not sync back; re-import [docs]. Imported products are not added to checkouts automatically [docs].
- One Zoom account per user; one video platform active per user or calendar; Zoom does not pull in Zoom-created meetings [docs].
- Custom Webhook: 100 free executions per sub-account, then $0.01 each [docs]. Outbound Webhook cannot send images or files [docs].
- Marketplace actions: one Dynamic field per action; deleting an action is permanent and workflows skip it [docs].
- Form submissions API: max 100 per page [api]. Contacts search: pageLimit max 100, query max 75 chars [api].

## 6. Implications for the Creator Army build (INFERRED)
- To attribute a $6,997 seat sale to a creator link, read orders/transactions by contactId and sourceId, and carry the creator ref onto the contact (custom field or tag) at form or booking time, since the order payload has no free-form attribution field beyond source.meta. INFERRED.
- Subscribe to OrderCreate, InvoicePaid, AppointmentCreate, ContactCreate, OpportunityStageUpdate; poll transactions for refunds (amountRefunded) because no refund event is listed. INFERRED.

## Open unknowns
- Actual UI labels in this account were not verified in the browser.
- Whether refunds fire OrderStatusUpdate is undocumented here.
- Custom Webhook retry and timeout behaviour is not documented.

## Sources
- GHL MCP operation catalogue (describe_operation): list-transactions, list-orders, get-forms-submissions, get-calendar-events, search-contacts-advanced, fetch-config, getFunnels.
- https://github.com/GoHighLevel/highlevel-api-docs (docs/oauth/Scopes.md, docs/oauth/Authorization.md, docs/oauth/Billing.md, docs/webhook events/*)
- https://marketplace.gohighlevel.com/docs/webhook/WebhookIntegrationGuide
- https://marketplace.gohighlevel.com/docs/Authorization/OAuth2.0
- https://help.gohighlevel.com/support/solutions/articles/155000005073-getting-started-connect-stripe
- https://help.gohighlevel.com/support/solutions/articles/155000005164-how-to-manage-stripe-payment-methods-inside-highlevel
- https://help.gohighlevel.com/support/solutions/articles/48001202184-import-products-price-from-stripe
- https://help.gohighlevel.com/support/solutions/articles/155000002372-integrating-zoom-with-highlevel-calendars
- https://help.gohighlevel.com/support/solutions/articles/155000003299-workflow-action-webhook-outbound-
- https://help.gohighlevel.com/support/solutions/articles/155000003305-workflow-action-custom-webhook
- https://help.gohighlevel.com/support/solutions/articles/155000000571-marketplace-workflow-actions
- https://help.gohighlevel.com/support/solutions/articles/155000005678-how-to-enable-and-rebill-premium-features-for-workflows
