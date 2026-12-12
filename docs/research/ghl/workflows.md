# GoHighLevel Workflow Builder: reverse-engineered reference

Lane: workflow builder. Triggers, actions, if/else, waits, goals, wait-for-event, webhooks in and out, custom values, internal notifications, settings, draft/publish, versioning, execution logs and history.

Research date: 12 Dec 2026. Read only throughout. Nothing in GHL was created, saved, published, toggled or edited.

## Evidence tags

- [ui] seen in the logged-in GHL app (Sales Agency Snapshot sub-account, not an AIFS or AI Distribution asset).
- [api] read from the GHL MCP operation registry (`describe_operation`) or from one read call (`get-workflow`).
- [bundle] read from the public, unauthenticated JavaScript of the builder app at `client-app-automation-workflows.leadconnectorhq.com/assets/` (main chunk `index-CRUC8n9t.js`, plus `WaitStepV2`, `Setting`, `History`, `Versions` chunks). Static files only. This is the source of the trigger and action catalogues below. Labels come from the English string table inside the same bundle.
- [docs] help.gohighlevel.com. Most articles now redirect to a support login, so only the action list and builder walkthrough pages were readable.
- INFERRED means a guess from naming or structure that was not confirmed.

## What could not be read, and why

1. Workflow API v2 is closed to this agency. `get-workflow-step-types` returned 403 `WORKFLOW_API_NOT_ENABLED_FOR_LOCATION` on two sub-accounts. The message says the API is open to "selected sub-accounts and agencies only" [api]. So `search-workflows`, `get-workflow-definition`, step types, logs and statistics could only be described, not run. Their schemas are in section 7.
2. The builder canvas was not driven. Opening a draft workflow showed a modal "Introducing auto save in workflow builder" with two buttons, "Continue with Manual Save" and "Enable auto save now" [ui]. Both persist a choice, and auto save would write any canvas change. The tab was closed without clicking either. The catalogue was taken from the bundle instead.
3. Execution logs were not opened. Log records carry contact name and email (`contactName`, `contactEmail` in the response projection) [api]. Structure only below.
4. Help article "A List of Workflow Triggers" (155000002292) redirects to the support portal login [docs]. The trigger list below is from the bundle.

---

## 1. Data model

### 1.1 Workflow (summary record)

From `GET /workflows/` (v1 public API, the only call that ran) [api]:

| Field | Type | Notes |
|---|---|---|
| `id` | UUID string | e.g. `e48c6567-...` |
| `name` | string | max 500 chars on write [api] |
| `status` | `draft` or `published` | |
| `version` | number | system counter, observed 2 to 12 on real workflows [api] |
| `createdAt`, `updatedAt` | ISO 8601 | |
| `locationId` | string | sub-account |
| `uiUrl` | string | `https://app.gohighlevel.com/v2/location/{locationId}/automation/workflow/{id}` [api] |

Search v2 can also filter on `type`, `customObjectType`, `folderId`, `updatedBy` [api], so the full record also holds those (INFERRED: they are stored fields, not computed).

### 1.2 Workflow definition (v2, round-trippable)

`GET /workflows/{workflowId}/definition` returns `{workflowId, status, definition, warnings[]}`; `definition` is accepted verbatim by the update call [api].

```
definition {
  version: number            // optimistic-lock counter; echo it back unchanged
  name: string               // <= 500
  source: { system: string, workflowId?: string }
  triggers: Trigger[]        // may be empty, key required
  triggerRelation: "and"|"or" // ignored on write, always stored "or"
  actions: Action[]          // may be empty, key required
  edges: Edge[]              // may be empty, key required
  settings?: Settings
  folderName? | folderPath?: string[] (<= 10 levels), createFolderIfMissing?: bool
}
Trigger { id?(<=200), type, name?, conditions?: object[], scheduleConfig?: {stopAt?: epoch ms, skipWeekends?: bool},
          position?: {x,y}, testResponse?: object, metadata?: object,
          workflowsTriggerType?, integrationAccountId?, masterType?, targetActionId? }
Action  { id (<=200, any unique string, converted to UUID on save), type, name?, attributes?: object,
          position?: {x,y}, metadata?, workflowsActionType?, isMarketplaceAction?: bool, container?: string }
Edge    { from: actionId, to: actionId, branch?: string, goto?: bool }
Settings{ allowReEntry, allowMultipleOpportunities, stopOnResponse, isConversationsMarkAsRead: bool,
          timezone: "account"|"contact",
          window: { condition, start "HH:mm", end "HH:mm", days: [0..6] (0 = Sunday) },
          senderAddress: { from_name, from_email, from_number } }   // snake_case on the wire
```
All of the above is [api]. Key behaviours [api]:

- `version` is opaque. Delete and restore each add 0.1, and a later save rounds up, so it can be fractional.
- A step keeps contacts that are mid-workflow only while its `id` is unchanged. Readable ids hash to the same UUID every time for a given workflow.
- `branch` on an if/else edge is the id of one of the step's declared `branches`, or `no` for the else lane.
- `goto: true` marks a loop-back edge.
- `container` nests a step inside a container step such as a loop (example value `loop-1`).
- Marketplace (IATF) steps carry `workflowsActionType`, `isMarketplaceAction`, `integrationAccountId`.

### 1.3 Builder-internal node model

The builder's own state is a `templates[]` array, not edges. Each node has `id, order, name, type, cat, attributes, next, sibling[], parent, parentKey, nodeType ("branch-yes" etc.), parentContainerId, comments[]` [bundle]. The v2 API translates this into actions plus edges (INFERRED from the shape difference).

Node `cat` values seen: `actions`, `conditions`, and a `MULTI_PATH` constant for multi-branch steps (wait, find contact, split, A/B test, IVR gather) [bundle].

### 1.4 Execution log record

`GET /workflows/{id}/logs` item [api]: `id, workflowId, workflowStatusId (= execution id), locationId, stepId (= actions[].id), stepName, type, status, createdAt, contactId, contactName, contactEmail, recordId, recordType, recordPrimaryProperty, meta`.

- `recordType`: `contact`, `opportunity`, `task`, `business`, `inbound_webhook`, `custom_objects.<key>` [api].
- `status`: `added_to_workflow`, `success`, `error`, `failed`, `failed_retry_limit_reached`, `retry`, `skipped`, `waiting`, `wait_finished`, `finished`, `paused_due_to_draft_mode`, `contact_merged`, `drip_queued`, `drip_resume`, `processing`, `winner_declared` [api].
- `removedReason` (why a contact left): `end_of_workflow`, `contact_deleted`, `deleted_workflow`, `record_deleted`, `goal_action`, `contact_reply_stop_response`, `contact_merge`, `appointment-change`, `invoice-change`, `service-booking-change`, `attendee-change`, `rental-booking-change`, `wait_step_window_in_past`, `missing-data` [api].
- `meta` carries entry reason, skip or failure reason, what the step did, wait timeout, removal reason [api].

---

## 2. Trigger catalogue

56 trigger types are hard-coded in the builder's `TriggerMaster` object, in 11 groups [bundle]. The first group, "Recommended", is empty in the bundle and is filled at runtime (INFERRED: from usage or the `workflow-pinned-triggers` and `workflow-recent-triggers` stores, both named in the bundle).

Triggers not in this list arrive at runtime: marketplace app triggers (served from `backend.leadconnectorhq.com/workflows-marketplace` and `/workflows-iatf`, `marketplaceTrigger` chunk) [bundle]. The docs search also names Communities, Events, Project Management, Slack, LinkedIn lead form, Company and Custom Object trigger families [docs, search snippets only]. Their keys are not in this bundle and are not listed here.

| # | Category | UI label | type key | Builder description |
|---|---|---|---|---|
| 1 | Contact | Birthday reminder | `birthday_reminder` | Runs on each contact's birthday at the time you select. |
| 2 | Contact | Contact changed | `contact_changed` | Fires when the chosen contact fields are updated. |
| 3 | Contact | Contact created | `contact_created` | Activates the moment a new contact record is added. |
| 4 | Contact | Contact DND | `dnd_contact` | Triggers when Do-Not-Disturb is enabled or removed. |
| 5 | Contact | Contact tag | `contact_tag` | Runs when the specified tag is applied or cleared. |
| 6 | Contact | Custom date reminder | `custom_date_reminder` | Enrolls contacts on a date stored in any custom field. |
| 7 | Contact | Note added | `note_add` | Fires whenever a new note is attached to the contact. |
| 8 | Contact | Note changed | `note_changed` | Activates when an existing note is edited. |
| 9 | Contact | Task added | `task_added` | Triggers when a task is created for the contact. |
| 10 | Contact | Task reminder | `task_due_date_reminder` | Runs at the reminder time of a task. |
| 11 | Contact | {objectName} Created | `custom_object_created` | (none in bundle) |
| 12 | Contact | {objectName} Changed | `custom_object_changed` | (none in bundle) |
| 13 | Contact | Inbound webhook | `inbound_webhook` | Starts the workflow when an external system posts to your webhook URL. |
| 14 | Contact | Scheduler | `scheduler_trigger` | (none in bundle) |
| 15 | Contact | Call details | `call_status` | Fires after a call ends with the selected status. |
| 16 | Contact | Email events | `mailgun_email_event` | Triggers on open, click, bounce, or reply events. |
| 17 | Contact | Customer replied | `customer_reply` | Runs when a customer replies to the selected type of communication. |
| 18 | Contact | Inbound email | `inbound_trigger` | Trigger fires when an inbound email is received on your mailboxes. |
| 19 | Contact | Conversation AI trigger | `conv_ai_trigger` | (none in bundle) |
| 20 | Contact | Custom trigger | `conv_ai_autonomous_trigger` | (none in bundle) |
| 21 | Contact | Form submitted | `form_submission` | Activates upon submission of the chosen form and filters. |
| 22 | Contact | Survey submitted | `survey_submission` | Fires when the contact completes the specified survey and filters. |
| 23 | Contact | Trigger link clicked | `trigger_link` | Runs when the tracked link in your message is clicked. |
| 24 | Contact | Facebook lead form submitted | `facebook_lead_gen` | Fires each time your FB lead ad form is submitted. |
| 25 | Contact | TikTok form submitted | `tik_tok_form_submitted` | Activates when a TikTok lead-gen form is submitted. |
| 26 | Contact | Video tracking | `video_event` | Triggers when a contact reaches the specified video milestone. |
| 27 | Contact | Number validation | `validation_error` | Fires after a phone number passes or fails validation check. |
| 28 | Appointments | Appointment status | `appointment` | Fires on status change (booked, cancelled, no-show). |
| 29 | Appointments | Customer booked appointment | `customer_appointment` | Activates when a customer books via any calendar. |
| 30 | Opportunities | Opportunity status changed | `opportunity_status_changed` | Triggers when an opportunity's status is updated. |
| 31 | Opportunities | Opportunity created | `opportunity_created` | Runs at the moment a new opportunity is logged. |
| 32 | Opportunities | Opportunity changed | `opportunity_changed` | Fires on field updates within an opportunity. |
| 33 | Opportunities | Pipeline stage changed | `pipeline_stage_updated` | Activates when an opportunity moves pipeline stage. |
| 34 | Opportunities | Stale opportunities | `opportunity_decay` | Triggers opportunities idle longer than X days. |
| 35 | Affiliate | Affiliate created | `affiliate_created` | Runs when a new affiliate signs up. |
| 36 | Courses | Category started | `category_started` | Runs when a learner begins a course category. |
| 37 | Courses | Category completed | `category_completed` | Activates on finishing all lessons in a category. |
| 38 | Courses | Lesson started | `lesson_started` | Fires when a lesson is opened. |
| 39 | Courses | Lesson completed | `lesson_completed` | Runs when the lesson's completion criteria are met. |
| 40 | Courses | New signup | `membership_contact_created` | Activates when a user signs up for your course portal. |
| 41 | Courses | Offer access granted | `offer_access_granted` | Fires when a user gains access to an offer. |
| 42 | Courses | Offer access removed | `offer_access_removed` | Activates when a user loses access to an offer. |
| 43 | Courses | Product access granted | `product_access_granted` | Runs when a product is granted to the user. |
| 44 | Courses | Product access removed | `product_access_removed` | Fires on product access revocation. |
| 45 | Courses | Product started | `product_started` | Activates when first module of a product is begun. |
| 46 | Courses | Product completed | `product_completed` | Fires when all modules of a product are completed. |
| 47 | Payments | Invoice | `invoice` | Fires on invoice creation, send, or overdue reminder. |
| 48 | Payments | Payment received | `payment_received` | Activates when a payment record posts successfully. |
| 49 | Payments | Order form submission | `two_step_form_submission` | Runs when an order form is submitted. |
| 50 | Payments | Order submitted | `order_submission` | Fires after checkout completion in Funnel/Store. |
| 51 | Ecommerce stores | Shopify abandoned cart (deprecating soon) | `shopify_abandoned_cart` | Activates when a cart is left without payment. |
| 52 | Ecommerce stores | Shopify order placed | `shopify_order_placed` | Fires on new order creation in connected store. |
| 53 | Ecommerce stores | Shopify order fulfilled (deprecating soon) | `shopify_order_fulfilled` | Activates when an order is marked fulfilled. |
| 54 | IVR | Start IVR trigger | `ivr_incoming_call` | Runs when your IVR receives an inbound call. |
| 55 | Facebook/Instagram events | Facebook - Comment(s) on a post | `facebook_comment_on_post` | Fires on new comment(s) on the selected FB post. |
| 56 | Facebook/Instagram events | Instagram - Comment(s) on a post | `ig_comment_on_post` | Activates upon IG post comment from a user. |

### 2.1 Trigger config shape

Every trigger has `type`, `name` and `conditions[]` (called "filters" in the UI) [api][bundle]. Filters are rows of `{field, operator, value}` joined AND/OR. Operators the builder renders [bundle]:

`==` is, `!=` is not, `>`, `>=`, `<`, `<=`, `contains`, `notContain`, `exact` exactly matches, `contains-any`, `contains-none`, `is-any-of`, `is-none-of`, `is-in-array`, `is-not-in-array`, `index-of-true` includes, `index-of-false` does not include, `time-diff-now-gte` is at least, `time-diff-now-lte` is at most, `onOrAfter`, `onOrBefore`, `inTheNext`, `inTheLast`, `has_value` is not empty, `has_no_value` is empty, `custom-field-eq`, `string-contains-any-of`, `string-contains-none-of`, `string-matches-any-of`, `string-matches-none-of`, `array-contains-substring`, `has-changed`, `has-changed-to`, `has-changed-from`, `matches_intent`, `add-index-of-true` adds, `remove-index-of-true` removes.

Per-trigger filter options are fetched live: `GET /triggers/options/{type}/{option}?locationId=&optionType=` [bundle]. Each trigger type has its own validator in the bundle (for example `birthdayReminderValidator`, `shopifyTriggerValidator`, `ivrIncomingCallValidator`) [bundle].

Notes on specific triggers:

- Scheduler (`scheduler_trigger`): `scheduleConfig {stopAt, skipWeekends}` [api]. The builder also has `recurring_schedule` values `daily`, `weekly`, `monthly`, `yearly`, `nth_weekday`, `last` (INFERRED mapping from option values in the wait chunk).
- Inbound webhook (`inbound_webhook`): the builder shows a POST URL ("Webhook POST URL has been copied") [bundle]. Saving requires a "Mapping Reference", meaning a captured sample request is chosen as the field map ("A Mapping Reference is required for an Inbound Webhook Trigger") [bundle]. Endpoints: `GET /inbound-webhook-request/trigger/{id}`, `GET /inbound-webhook-request/reference/{id}`, `PUT /inbound-webhook-request/set-as-reference/{id}` [bundle]. Log `recordType` can be `inbound_webhook` [api], so it can run without a contact.
- Customer replied (`customer_reply`), Inbound email (`inbound_trigger`): reply filters on `message.type`, `isReply`, `includeReplies` [bundle].
- Reply-bound triggers use `targetActionId` to bind to one step [api].
- Test trigger tooling: `POST /internal-triggers/test-trigger`, `register-test-webhook`, `register-test-polling`, `deregister-test-webhook` [bundle].

---

## 3. Action catalogue

69 action types are hard-coded in the builder, in 16 groups [bundle]. Display names shown here are the English strings; where the bundle only had a translation key the key is shown.

| # | Category | UI label | type key | Node kind |
|---|---|---|---|---|
| 1 | Slack | Send Message | `slack_message` | actions |
| 2 | External AI models | AI Agent | `ai_agent` | actions |
| 3 | Contact | createUpdateContact | `create_update_contact` | actions |
| 4 | Contact | findContact | `find_contact` | MULTI_PATH |
| 5 | Contact | Update contact field | `update_contact_field` | actions |
| 6 | Contact | Add contact tag | `add_contact_tag` | actions |
| 7 | Contact | Remove contact tag | `remove_contact_tag` | actions |
| 8 | Contact | Assign to user | `assign_user` | actions |
| 9 | Contact | Remove assigned user | `remove_assigned_user` | actions |
| 10 | Contact | Enable/disable DND | `dnd_contact` | actions |
| 11 | Contact | Add to notes | `add_notes` | actions |
| 12 | Contact | copyContactToSubaccount | `copy_contact_to_subaccount` | actions |
| 13 | Communication | Send email | `email` | actions |
| 14 | Communication | Send SMS | `sms` | actions |
| 15 | Communication | Call | `call` | actions |
| 16 | Communication | Voicemail | `voicemail` | actions |
| 17 | Communication | Messenger | `messenger` | actions |
| 18 | Communication | Instagram DM | `instagram-dm` | actions |
| 19 | Communication | Manual action to SMS | `manual-sms` | actions |
| 20 | Communication | Manual action to call | `manual-call` | actions |
| 21 | Communication | GMB messaging | `gmb` | actions |
| 22 | Communication | Send internal notification | `internal_notification` | actions |
| 23 | Communication | Send review request | `review_request` | actions |
| 24 | Communication | Reply in comments | `respond_on_comment` | actions |
| 25 | Send data | Webhook | `webhook` | actions |
| 26 | Send data | Custom webhook | `custom_webhook` | actions |
| 27 | Internal | If / else | `if_else` | conditions |
| 28 | Internal | router | `router` | conditions |
| 29 | Internal | Loop | `loop` | actions |
| 30 | Internal | wait | `wait` | MULTI_PATH |
| 31 | Internal | workflowGoal | `workflow_goal` | conditions |
| 32 | Internal | abTest | `workflow_ab_test` | MULTI_PATH |
| 33 | Internal | workflowSplit | `workflow_split` | MULTI_PATH |
| 34 | Internal | Update custom value | `update_custom_value` | actions |
| 35 | Internal | goto | `goto` | actions |
| 36 | Internal | datetime_formatter | `datetime_formatter` | actions |
| 37 | Internal | Number formatter | `number_formatter` | actions |
| 38 | Internal | Math operation | `math_operation` | actions |
| 39 | Internal | Set event start date | `event_start_date` | actions |
| 40 | Internal | Add to workflow | `add_to_workflow` | actions |
| 41 | Internal | Remove from workflow | `remove_from_workflow` | actions |
| 42 | Internal | Array formatter | `array_functions` | actions |
| 43 | Internal | Drip | `drip` | actions |
| 44 | Internal | Text formatter | `text_formatter` | actions |
| 45 | Internal | Custom code | `custom_code` | actions |
| 46 | external_ai_models | GPT powered by OpenAI | `chatgpt` | actions |
| 47 | external_ai_models | generateImageAI | `workflow_ai_generate_image` | actions |
| 48 | Eliza | Eliza AI appointment booking | `add_appointment_booking_ai_bot` | actions |
| 49 | Eliza | Send to Eliza agent platform | `send_to_eliza` | actions |
| 50 | Appointments | Update appointment status | `update_appointment_status` | actions |
| 51 | Opportunity | Create/update opportunity | `create_opportunity` | actions |
| 52 | Opportunity | Remove opportunity | `remove_opportunity` | actions |
| 53 | Payments | Stripe one time charge | `stripe_one_time_charge` | actions |
| 54 | Marketing | Add to Google Analytics | `google_analytics` | actions |
| 55 | Marketing | Add to Google Ads | `google_adword` | actions |
| 56 | Marketing | Facebook - Add to custom audience | `facebook_add_to_custom_audience` | actions |
| 57 | Marketing | Facebook - Remove from custom audience | `facebook_remove_from_custom_audience` | actions |
| 58 | Marketing | Meta conversion API | `facebook_conversion_api` | actions |
| 59 | Affiliate | Add to affiliate manager | `add_to_affiliate_manager` | actions |
| 60 | Affiliate | Update affiliate | `update_affiliate` | actions |
| 61 | Affiliate | Add to affiliate campaign | `add_to_affiliate_campaign` | actions |
| 62 | Affiliate | Remove from affiliate campaign | `remove_from_affiliate_campaign` | actions |
| 63 | Membership | Course grant offer | `membership_grant_offer` | actions |
| 64 | Membership | Course revoke offer | `membership_revoke_offer` | actions |
| 65 | IVR | Gather input on call | `ivr_gather` | MULTI_PATH (gated: workflows.ivr) |
| 66 | IVR | SAY OR PLAY MESSAGE | `ivr_say` | actions (gated: workflows.ivr) |
| 67 | IVR | Connect to call | `ivr_connect_call` | actions (gated: workflows.ivr) |
| 68 | IVR | End call | `ivr_hangup` | actions (gated: workflows.ivr) |
| 69 | IVR | Record voicemail | `ivr_collect_voicemail` | actions (gated: workflows.ivr) |

Not hard-coded, loaded at runtime [bundle]: Google Sheets sub-actions (`googleSheetsSubActions`, `type: google_sheets`, flagged `isPremiumAction`), marketplace actions (`Marketplace` class, `/actions/published/{id}`, dynamic fields), and premium actions ("Each Sub Account (Location) will get 100 free executions to start off", per-execution price from `premiumActionConfig`) [bundle].

The docs list also names WhatsApp, Instagram DM, Conversation AI, Facebook and Instagram interactive messenger, Send live chat message, Edit conversation, Add task, Delete contact, Modify engagement score, Add/remove followers, Generate one time booking link, Send invoice, Send documents and contracts, Grant/revoke community group access [docs]. Some of these appear in the bundle under other keys (`whatsapp`, `fb_interactive_messenger`, `ig_interactive_messenger`, `internal-delete-contact`, `payments_create_invoice`, `conv_ai`) [bundle], but their catalogue entries are added at runtime and are not tabled above.

### 3.1 Config shapes of the core actions [bundle]

| type | Default `attributes` |
|---|---|
| `sms` | `{body: ""}` plus attachments (max 10, 16 MB) |
| `email` | `{isCloned: false}` plus template, subject, attachments, association recipients (contact or opportunity associations) |
| `webhook` | `{method: "POST", url: "", customData: [], headers: []}`; methods POST, GET; "Save response from this Webhook" makes the response a custom variable |
| `custom_webhook` | URL, method, headers, params, body, auth incl. OAuth2 tokens ("Send clients credentials in body" or "Send as Basic Auth header") and a secret key manager; save requires one successful test request |
| `internal_notification` | `{type}` with sub-objects Email, SMS, WhatsApp, Notification (in-app) |
| `update_custom_value` | custom value id + new value; date values stored `YYYY-MM-DD` |
| `update_contact_field` | `{type, actionType: "update_field_data", fields: []}`; also `add_field_data`, `clear_field_data` |
| `create_opportunity` | `{fields: []}` |
| `math_operation` | `{selectField, selectFieldtype, sourceCustomValueId, updateField, updateFieldType, targetCustomValueId, operators: [{operator: "add", value: 0}]}` |
| `drip` | `{batchSize: 100, interval: {timeUnit: minutes|hours|days, value: 1}}`; minutes 1 to 10080, hours 1 to 168, days 1 to 7 |
| `loop` | `{type: "loop", items: "", limit: null, mode: "sequential"}`, `loopOver` can be `range` |
| `goto` | `{type: "goto"}` + target step; cannot sit directly after the trigger |
| `add_to_workflow` | target workflow + `input_trigger_params` bool |
| `remove_from_workflow` | target workflows, `allWorkflows`, `includeCurrent` |
| `event_start_date` | source: specific date time, custom field, or other |
| `custom_code` | `{language: javascript|python, inputData: {}}`; custom values are not passed in test runs |
| `add_notes` | `{html, color: "#FEF0C7"}`, title max 120 |
| `ai_agent` | `{prompt, model, tools: [] (max 10), outputFormat: "text", outputDescription, memoryEnabled}` |
| `ivr_say` | `{widgetType: say|play, language: "en-US", voice: man|woman, message, loop: 1}` |
| `slack_message` | target: public channel, private channel or Slack user |
| Conversation AI | `{personality, intent, additionalInstructions, channel, timeout: {value: 1, type: "hours"}, botResponsesLimit: 5, aiReplyWaitTime: 10}`; words max 300, reply wait 1 to 300 s |

Live option lookups: `GET /actions/options/{type}?locationId=&optionType=&workflowId=`; per-step stats `GET /actions/stats/{id}`; test one action `POST /internal-actions/test-action` [bundle].

---

## 4. Control flow steps

### 4.1 If / else (`if_else`) and Router (`router`)

- If/else has named branches plus a `no` else lane [api]. Conditions are segments of conditions with AND/OR, using the operator list in 2.1 [bundle].
- Branch names 1 to 50 chars [bundle].
- Router (`router`) is hidden in the picker (`isHidden`) and allows up to 10 branches and 10 levels of nesting (`MAX_ROUTER_BRANCHES=10`, `MAX_ROUTER_NESTING=10`) [bundle]. INFERRED: router is the newer multi-branch form of if/else.
- Logs filter `if_else` also matches `condition` [api].

### 4.2 Wait (`wait`)

Default `attributes: {type: "time"}`; multi-path when a timeout branch is enabled ("Enable branching": "Switching to branching will create a separate branch to handle the timeout condition") [bundle].

Wait kinds, from the builder's descriptions [bundle]:

| Wait kind | Builder text |
|---|---|
| Time | wait for a particular amount of time or period |
| Event or appointment | wait until before or after event start time, or appointment time (`appointment`, `service_booking`, `rental_booking`, `attendee_event_date`) |
| Condition | wait for a particular condition to get satisfied (segments, at least one condition per group) |
| Overdue | wait until before or after the Invoice due date |
| Reply | wait for a reply on certain steps (timeout required) |
| Email event | wait for email events on picked email steps (timeout recommended) |
| Trigger link | wait for trigger links to be clicked (timeout recommended) |

Docs add: specific date, recurring schedule, and "until a team member replies" with timeout [docs, search snippet].

Common options [bundle]:
- Timing relative to event: `before`, `after`, `now` (at).
- "If the timing of this wait step is already in the past, how should the contact proceed?": `skip` / `next` (continue), `exit`, or `specific_step`.
- Window: start time, end time, days (at least one), applied to the wait.
- Max numeric value 3650 (INFERRED: days).
- Not allowed in a loop: condition waits and goals ("Conditional wait steps cannot be placed inside a Loop").

### 4.3 Goal (`workflow_goal`)

`attributes {op: "or", segments: [{conditions: [...]}], type: "workflow_goal", action: "exit"}` [bundle].

- Goal condition types: `email_event`, `link_click`, `add_contact_tag`, `remove_contact_tag`, `appointment_status`, `payment_received`, `form_submission`, `invoice_paid`, `document_status`, `review_request_clicked`, `task_status`, `user_replied` [bundle].
- "If contact reaches this Goal action without meeting its conditions": `continue`, `wait`, `exit` [bundle].
- A contact that meets the goal anywhere earlier jumps to the goal step (INFERRED from "pull contacts to this goal" text on task status [bundle]).
- Log `removedReason: goal_action`; stats query `types=workflow_goal&statuses=success` = goal reached [api].

### 4.4 Split and A/B test

- Split (`workflow_split`): `condition` = `random-split`, `even-split`, `weighted-split` (weights 1 to 99), `conditional-split`; up to 10 paths [bundle].
- A/B test (`workflow_ab_test`): 2 to 10 paths; metric kind `event` with goal-style match criteria; end condition `contacts` (count), `conversions`, or `date`; after end `route_to_winner` or `keep_splitting` [bundle]. Log status `winner_declared` [api].

### 4.5 Wait-for-event summary

"Wait for event" is not a separate step. It is the Wait step in Reply, Email event, Trigger link or Condition mode, each with an optional timeout branch, plus the Goal step for "jump when X happens" [bundle].

---

## 5. Screens and fields

### 5.1 Automation section [ui]
Left nav "Automation" opens a sub-nav: Workflows, Overview, Global Workflow Settings (`/automation/workflows/settings`). The workflows list is served from a separate app in an iframe (`client-app-automation-workflows.leadconnectorhq.com`) [ui].

### 5.2 Workflows list [ui]
- Tabs: All Workflows, a second tab, Deleted, a fourth item (labels partly illegible in screenshot; INFERRED second is "Needs review" or similar).
- Buttons top right: Create folder, Build using AI, Create workflow.
- Filter button ("Advanced filters"), refresh, view toggle, search box.
- Columns: Name, Status, Total enrolled, Active enrolled, Last updated, Created on, row menu. Folders are rows with a folder icon.
- "Stats" expand arrow per row [docs].
- Pagination: Previous, page number, Next, page size.

### 5.3 Builder header [ui]
Back link "Workflows list", sidebar toggle, workflow name field (centre), version/history icon, undo, redo, Save button (shows "Saved"). Tabs: Builder, Settings, Enrollment history, Execution logs. Right: Test workflow, Draft/Publish toggle. Left rail: 8 icon buttons (INFERRED: notes, AI assistant, stats, switcher, search, history, zoom). [docs] adds: red dot on Save for unsaved changes, Stats View toggle (read only while on), Workflow Switcher (Shift+W), Fit to screen, Zoom in/out, Minimap, six-dot drag handle with "Move here" drop targets.

### 5.4 Trigger and action pickers [docs][bundle]
"Add New Trigger" opens a drawer with search, category filters, pinned and recent lists, app badges. "+" on a connector opens the action drawer with search, categories, marketplace apps, pricing or install info. Integration steps show a locked preview until "Connect your account"; an account selector can reset dependent fields.

### 5.5 Settings tab [bundle]
"Workflow settings: Configure how this workflow runs, including its default options and behavior."
- Allow re-entry (toggle; warning "Allow re-entry is enabled by default")
- Allow multiple opportunities (toggle)
- Stop on response (toggle): "Ends workflow for a contact if the contact responds to a message that is sent from this workflow."
- Mark as read (toggle) for conversations the workflow touches
- Timezone: Account timezone or Contact timezone. "Wait steps and Time window executions will proceed based on this timezone."
- Time window: Specific time toggle, start time, end time, include days Monday to Sunday. "Restrict actions from being sent outside the window you define."
- Sender details: From name, From email (local part only, before the @), Sender domain, From number (default SMS number).
- Pause workflow: start date, end date. "This workflow will be paused on these dates." Locked and scheduled-paused workflows cannot change status via API (409) [api].
- Workflow sequence date picker; deprecated event start date setting ("please use event start date action").

### 5.6 Global workflow settings [bundle]
Company and location level: `GET/PUT /{x}/workflow-location-setting/settings`, `GET/PUT /{x}/workflow-company-setting/settings`, `PUT .../bulk-location-settings`. Includes auto save on or off ("Auto Save is only available for draft workflows. It's disabled once the workflow is published") [ui] and a "Flow guard" rate-limit area ("Rate limits", "Location rate limit bypass", "Rate limit exceeded") [bundle].

### 5.7 Enrollment history [bundle]
Lifetime "Total enrollments", per-week and per-month enrollment charts ("Workflow enrollments - last 7 weeks"), Enrollment date, Enrollment reason. Available for the last 30 or 60 days depending on plan. Trigger stats: Attempted, Matched, Unmatched enrollments (last 30 days) [docs][bundle].

### 5.8 Execution logs [bundle]
"View a history and details of all executions performed by this workflow." Filters, date range, auto refresh. Per row: Action, Status (Executed, Skipped, Failed, All failed, Processing, Finished, Paused due to draft mode, Rejected), Executed on, Execution ID, View details (event details panel), "View contact history" / "See contact path", Next execution at, "Workflow version when execution started", "This execution is from an older version of the workflow". Loop iterations shown as "Loop iteration" [bundle].

### 5.9 Version history [docs][bundle]
History icon opens Version History listing earlier versions, "(Current Version)", "Outdated version", "Go to version {n} in Version History", "Restore this version", "Back to Builder" [docs][bundle]. Each publish or save bumps `version` [api].

### 5.10 Test workflow [docs][bundle]
Pick a contact (or pipeline record), Run test. Runs are tracked: `POST /{x}/test-workflow/{id}`, `GET .../runs/{runId}`, `.../step-events`, `POST .../runs/{runId}/stop`, custom variable preview, per-step latest result [bundle].

---

## 6. Workflows as numbered steps

### 6.1 Build and publish in the UI
1. Automation, Workflows, Create workflow (blank, template via `CreateWorkflowByTemplateId`, or Build using AI) [ui][bundle].
2. New workflow is a draft [api].
3. Add New Trigger, choose type, set filters, save trigger. Multiple triggers combine with OR [api].
4. Click "+" on the connector, pick an action, fill its form, save the step.
5. Add control steps (if/else, wait, goal, split) as needed; branches get their own "+" lanes.
6. Settings tab: re-entry, stop on response, timezone, window, sender.
7. Save (manual) or rely on auto save while draft [ui].
8. Test workflow with a test contact [docs].
9. Toggle Draft to Publish. Publish validates the whole definition and activates triggers [api].

### 6.2 Edit a live workflow (API order) [api]
1. `update-workflow-status` to `draft` (this bumps `version`). Contacts in the workflow log `paused_due_to_draft_mode`.
2. `get-workflow-definition` (read after drafting, to hold the fresh `version`).
3. Modify; keep every existing step `id`.
4. Optional `validate-workflow-definition` (runs full save pipeline, persists nothing, `valid: false` on reject).
5. `update-workflow-definition` (full overwrite; missing steps are deleted; stale version 422; published 409).
6. `update-workflow-status` to `published` (422 if invalid).

### 6.3 Inbound webhook in
1. Add trigger Inbound webhook; copy the POST URL [bundle].
2. Send a sample request from the external system.
3. Pick the captured request as Mapping Reference (`set-as-reference`) [bundle].
4. Map payload fields into contact fields with Create/Update contact or use them as custom variables in later steps (INFERRED from the create_update_contact and custom variable pickers).

### 6.4 Webhook out
1. Add Webhook (simple: method, URL, custom data, headers) or Custom webhook (full HTTP, auth, secrets) [bundle].
2. Custom webhook: send a test request with a contact before save is allowed [bundle].
3. Optional "Save response from this Webhook" so later steps can read it as a custom variable [bundle].

### 6.5 Goal-driven nurture
1. Trigger (e.g. Form submitted).
2. Email, Wait (time), SMS, Wait (reply, timeout branch).
3. Goal step with condition (e.g. appointment status booked); fallback action `exit`.
4. Contacts who hit the goal earlier skip ahead to the goal step (INFERRED, see 4.3).

### 6.6 Read the run history (API) [api]
1. `search-workflows` to get the id.
2. `get-workflow-log-statistics` with `groupBy=stepId,type` for counts.
3. `get-workflow-logs` with `statuses=error,failed,failed_retry_limit_reached` for failures (returns PII).
4. `executionId` = `workflowStatusId` to see one run.

---

## 7. API operations (GHL MCP registry) [api]

| operationId | Method and path | Scope | Notes |
|---|---|---|---|
| `get-workflow` | GET `/workflows/` | workflows.readonly | v1 list; worked on this agency |
| `search-workflows` | POST `/workflows/search` | workflows.readonly | filters on workflowId, name, status, type, customObjectType, folderId, updatedBy, createdAt, updatedAt; max 20 filters; `offset` or `searchAfter` |
| `get-workflow-definition` | GET `/workflows/{id}/definition` | workflows.readonly | round-trips |
| `get-workflow-step-types` | GET `/workflows/step-types` | workflows.readonly | `kind` action or trigger, `types`, `query`, `limit` (20), `skip`; returns `assetReferences` |
| `create-workflow` | POST `/workflows/` | workflows.write | always created as draft |
| `update-workflow-definition` | PUT `/workflows/{id}/definition` | workflows.write | full overwrite, draft only |
| `validate-workflow-definition` | POST `/workflows/definition/validate` | workflows.write | dry run, `workflowId` to validate as update |
| `update-workflow-status` | PUT `/workflows/{id}/status` | workflows.publish | `published` or `draft` |
| `delete-workflow` | DELETE | | |
| `get-workflow-logs` | GET `/workflows/{id}/logs` | workflows.logs | 15 default, 100 max per page; cursor paging |
| `get-workflow-log-statistics` | GET `/workflows/{id}/logs/aggregate` | workflows.logs | groupBy status, type, stepId, removedReason, week/day/hour; limit 1000 default, 5000 max |
| `add-contact-to-workflow` | POST `/contacts/{contactId}/workflow/{workflowId}` | contacts.write | optional `eventStartTime` |
| `delete-contact-from-workflow` | DELETE same path | contacts.write | |
| `get-custom-values`, `get-custom-value`, `create-custom-value`, `update-custom-value`, `delete-custom-value` | locations domain | | custom values used by `update_custom_value` and merge fields |
| `list-workflow-campaigns`, `get-workflow-campaign` | emails domain | | email campaign stats tied to workflows |

v2 workflow operations need the agency or sub-account to be allow-listed; this agency is not (403 `WORKFLOW_API_NOT_ENABLED_FOR_LOCATION`).

Builder-private endpoints (not public API) are listed in sections 2, 3 and 5 with [bundle] tags, all under `backend.leadconnectorhq.com/workflow` and siblings.

---

## 8. Limits

| Limit | Value | Source |
|---|---|---|
| Workflow name | 500 chars | [api] |
| Step / trigger id | 200 chars | [api] |
| Folder depth | 10 levels | [api] |
| Search filters | 20 | [api] |
| Step types filter terms | 50 | [api] |
| Logs window per call | 30 days; retained 60 days | [api] |
| Logs page | 15 default, 100 max | [api] |
| Stats rows | 1000 default, 5000 max, over-limit refused with 422 | [api] |
| Enrollment history | 30 or 60 days | [bundle] |
| Trigger stats | last 30 days | [docs] |
| Split / A/B paths | 10 (A/B min 2) | [bundle] |
| Weighted split weight | 1 to 99 | [bundle] |
| Router branches / nesting | 10 / 10 | [bundle] |
| Branch name | 1 to 50 chars | [bundle] |
| Note title | 120 chars | [bundle] |
| Message attachments | 10 files, 16 MB | [bundle] |
| Drip interval | minutes 1 to 10080, hours 1 to 168, days 1 to 7; batch default 100 | [bundle] |
| Wait numeric max | 3650 | [bundle] |
| Webhook timeout | 1 to 600 s | [bundle] |
| IVR record time limit | 10 s to 4 h | [bundle] |
| IVR connect numbers | 10 | [bundle] |
| Conversation AI | 300 words, reply wait 1 to 300 s, timeout max 90 | [bundle] |
| AI agent tools | 10 | [bundle] |
| Premium actions | 100 free executions per sub-account, then per-execution price | [bundle] |
| Auto save | drafts only | [ui] |
| Goals and conditional waits | not allowed inside a Loop | [bundle] |

---

## 9. Sources

- GHL MCP connector, `describe_operation` on the workflow, contacts and locations operations; one `get-workflow` read on the Sales Agency Snapshot sub-account.
- Builder bundle: `https://client-app-automation-workflows.leadconnectorhq.com/assets/index-CRUC8n9t.js` and chunks `WaitStepV2-Vw4StMYM.js`, `Setting-DMApo7X1.js`, `History-Cp9vfyPs.js`, `Versions-Bayx_Nwc.js`, `WorkflowExecution-DeajC1Z_.js`, `get-trigger-description-DpBFD0K8.js`. Hashes change on each GHL deploy.
- [A List of Workflow Actions](https://help.gohighlevel.com/support/solutions/articles/155000002294-a-list-of-workflow-actions)
- [Workflow Builder Walkthrough](https://help.gohighlevel.com/support/solutions/articles/155000001254-workflow-builder-walkthrough)
- [Workflow Wait Action](https://help.gohighlevel.com/support/solutions/articles/155000002470-workflow-action-wait) (search snippet only)
- [Workflow Settings Overview](https://help.gohighlevel.com/support/solutions/articles/48001239875-workflow-settings-overview) (search snippet only)
- [A List of Workflow Triggers](https://help.gohighlevel.com/support/solutions/articles/155000002292-a-list-of-workflow-triggers) (login-gated, not read)
