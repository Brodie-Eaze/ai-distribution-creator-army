# GHL inventory 1: Contacts, lists, fields, tags, notes, tasks, conversations, phone

Scope: GoHighLevel contact layer, the conversations inbox and every channel feeding it, and the phone system with call tracking. Researched 12 Dec 2026.

Tags: [api] = seen in the GHL public API schema through the GHL MCP connector (describe_operation and search_operations only, no records read). [docs] = help.gohighlevel.com article. INFERRED = my reading, not verified.

Method note. No [ui] facts in this file. Every sub-account the GHL MCP connection can reach is an "AIFS Partner" or "AES" client location, so opening the UI or reading live records would have meant touching AIFS assets or client data. I read API schemas and public docs only. Nothing was created, edited or sent.

Relevance lines assume the business: creators refer people to a paid workshop, the business books and sells them, and creators are paid on attributed sales.

---

## 1. Contacts

### 1.1 Contact record
- What it does: one row per person, the anchor every other feature hangs off. [api]
- Key data [api]: firstName, lastName, name, email, phone, gender, address1, city, state, postalCode, country (ISO 3166-1 alpha-2), website, timezone, dateOfBirth, companyName, source, assignedTo (owner user id), tags, customFields, dnd plus per-channel dndSettings (call, email, sms, whatsApp, gmb, fb, each with status active, inactive or permanent, a message and a reason code), inboundDndSettings.
- Also in the product [docs]: profile picture, birthday field, contact types for segmentation, a customisable "Add Contact" form, followers.
- Connects to: conversations (one thread per contact per channel), opportunities, appointments, invoices and payments (right panel of the inbox shows all of these), workflows (triggers on create and field change), smart lists. [docs]
- Creator workshop use: yes, core. Every lead, attendee and creator is a contact. The referring creator must live on the lead record.

### 1.2 Duplicate handling and upsert
- What it does: a location-level "Allow Duplicate Contact" setting decides whether email, phone or both identify a person, and in which priority order. Upsert finds the match and updates it, or creates a new one. [api]
- Key behaviour [api]: if one contact matches by email and another by phone, upsert updates the one matching the first field in the configured order and ignores the second. createNewIfDuplicateAllowed forces a new record only when the location allows duplicates. There is also a "Get Duplicate Contact" read and a lookup by email or phone.
- Connects to: forms, imports and API intake all pass through this rule. INFERRED.
- Creator workshop use: yes. The same person arriving through two creators' links is the attribution dispute case. We need a deterministic first-touch or last-touch rule, not GHL's silent overwrite.

### 1.3 Contact search
- What it does: advanced search over contacts. [api]
- Key settings [api]: free-text query (max 75 chars), filters with operators eq, not_eq, contains, not_contains, wildcard, not_wildcard, exists, not_exists, range, contains_set, gt, gte, lt, lte, nested; sort on any camelCase field; pageLimit up to 100; searchAfter cursor paging; assignedTo filter; projection to choose returned fields.
- Creator workshop use: yes. Ops needs "all leads from creator X this week who have not booked".

### 1.4 Companies / businesses
- What it does: contacts can be grouped under a business record; bulk action "Update Contacts to Company". [api] [docs]
- Creator workshop use: low. INFERRED: only useful if creators operate as agencies with several staff.

### 1.5 Import, export and bulk actions
- Bulk actions on contacts [docs]: CSV import, delete, add tag, remove tag, bulk SMS, bulk email, bulk email verification, update contacts to company.
- Job controls [docs]: pause, edit scheduled time, cancel (already processed rows stay changed). Only delete jobs are restorable, for about 60 days. Drip mode exists for spreading sends.
- Smart list export to CSV. [docs]
- Creator workshop use: yes for import (bringing over a creator's existing list, with consent) and tag actions. Bulk SMS and email are the old-school broadcast path; useful for workshop reminders.

---

## 2. Smart lists
- What it does: saved filtered views of contacts. Membership is filter-driven only; you cannot add a contact by hand. [docs]
- Filters [docs]: tags, custom fields, engagement activity, opportunity stage; AND combination, nested filters, sort by a field. Advanced filters and filtering by associated records exist.
- Views [docs]: list view and Kanban view, grouping, dynamic columns, inline editing, frozen columns, conditional row colours. Columns reorder and hide; layout sticks only after save. 20, 50 or 100 rows per page.
- Sharing [docs]: private to creator or pushed to the whole sub-account, clone, set as default, bulk manage. Smart lists belong to the user, not the location. No audit log of who created or shared one. Cannot be moved between accounts or added to snapshots.
- Campaign recipients are resolved at send time, not at scheduling time. [docs]
- Connects to: bulk actions (select all in list, then act), exports, calculated fields as columns.
- Creator workshop use: yes. "My leads" view per creator, "registered but not attended", "attended, no sale". The no-audit and user-owned gaps are worth fixing in our build.

---

## 3. Custom fields and custom values

### 3.1 Custom fields
- What it does: extra typed fields on contacts, opportunities and custom objects. [api] [docs]
- Value types accepted on write [api]: text, large text, single select, radio, number, monetary, checkbox (multi), multi-select, file upload (map of uuid to file metadata and download URL).
- Structure [api]: fields have an id and a unique key (for example my_custom_field), can be referenced by either, live in folders (create, rename, delete folder), and can be read per object key.
- Calculated fields [docs]: read-only, auto-recomputed. Types: custom formula, time between, time since, time until. Outputs: number (formatted, unformatted, currency, percentage), boolean, text, date, date-time, time, duration. Work on contacts, opportunities and custom objects. Imports, edits and workflows cannot overwrite them. Usable as smart list columns and, for some types, filters.
- Creator workshop use: yes. Referring creator id, referral link code, first-touch timestamp, workshop date, attended flag, purchase value, commission due. "Days since registration" as a calculated field drives follow-up.

### 3.2 Custom values
- What it does: location-wide named constants (for example workshop Zoom link, next date) inserted into messages as merge values. [api: get-custom-values]
- Creator workshop use: yes. One place to change the next workshop date and link for every template.

---

## 4. Tags
- What it does: free-form labels on contacts. [api] [docs]
- Operations [api]: list location tags; add tags and remove tags on a contact (additive). Writing the tags array on upsert overwrites all tags, so the API warns to use add and remove instead.
- Management [docs]: create with colour, rename, "reassign to" (moves one tag onto another, the nearest thing to merge), delete, agency-level bulk tagging across sub-accounts.
- Connects to: smart list filters, conversation filters, workflow triggers "tag added" and "tag removed" (INFERRED from general GHL use; not checked in this pass), bulk actions.
- Creator workshop use: yes, but as a stopgap. GHL shops run funnels on tags because fields are clumsy; our build should use typed status fields and keep tags for loose labels.

---

## 5. Notes
- What it does: free-text notes on a contact; rich text supported. [api] [docs]
- Operations [api]: list all notes for a contact, get, create, update, delete. A separate "Search Generic Notes" exists across objects.
- Connects to: contact timeline, the inbox right panel.
- Creator workshop use: yes. Closer call notes after a workshop. INFERRED: no structured fields, so useful notes should become fields.

---

## 6. Tasks
- What it does: to-dos for team members, optionally tied to a contact. [docs]
- Fields [docs]: title (required), description (rich text), due date and time, recurring toggle with custom schedule, contact (optional), assignee (optional). Subtasks exist; deleting a parent deletes its subtasks.
- Views [docs]: Contacts > Tasks list with filters (assignee, status All, Due Today, Overdue, Upcoming, due date, custom fields, unassigned contact) and sort (due, title, created, updated). Bulk mark done or delete. Deleted tasks restorable for 2 months.
- Reminders [docs]: not automatic for contact-less tasks. Built with a workflow "Task Reminder" trigger plus an internal notification. Workflows can set due time dynamically. "Task Completed" is a workflow trigger.
- Tasks also span opportunities and other objects, and there is a separate Projects tasks module with recurring tasks and search. [api] [docs]
- API [api]: get all tasks for a contact, get, create, update, mark completed, delete.
- Creator workshop use: yes. "Call this attendee within 1 hour of workshop end" assigned to a closer; "chase creator payout docs".

---

## 7. Conversations inbox

### 7.1 Inbox layout and folders
- What it does: one unified inbox for every channel. [docs]
- Panels [docs]: Inbox panel (My Inbox = assigned or followed, Team Inbox = all for full-access users, Internal Chat), chat list, message history, right panel (contact, activities, associations, documents, payments; edit fields, tags, owner; create opportunities, appointments, invoices).
- Timeline filter [docs]: all, conversations, activities, email, internal comment, contacts, opportunities, payments, invoices, AI action logs. Call cards show transcripts.
- Actions [docs]: bulk mark read or unread, star, delete; archive (leaves Recents, stays in All; a new message reopens it to Unread); keyboard shortcuts.
- Creator workshop use: yes. Setters and closers work from here.

### 7.2 Filters, saved views, search
- Filters [docs]: assigned, follower, mention, last message direction, last outbound message type, last message channel, tag; AND or OR; channel include and exclude. Saved views, shareable by permission.
- API search [api]: assignedTo (or "unassigned"), contactId, followers, mentions, lastMessageAction (automated or manual), lastMessageDirection, lastMessageType (about 35 types including SMS, email, call, WhatsApp, Instagram, Facebook, Facebook and Instagram comments, live chat, GMB, review, IVR call, internal comment, activity types), status (all, read, unread, starred, recents), sortBy last message, last manual message or score profile.
- Score profiles [api]: conversations can be filtered and sorted by a score profile with min and max. INFERRED: this is GHL's lead scoring surfacing in the inbox.
- Creator workshop use: yes. "Unread inbound replies on leads from creator X" and "no manual reply yet" are the daily queues.

### 7.3 Assignment and followers
- What it does: each conversation has an assigned user and optional followers; mentions alert users. [api] [docs]
- Routing to an owner happens manually, by workflow or by ownership rules. [docs]
- Creator workshop use: yes. Round-robin leads to setters; creators might follow their own leads read-only. INFERRED.

### 7.4 SLAs
- What it does: response-time targets on incoming messages. [docs]
- Settings [docs]: one common SLA or per-channel SLAs; "due soon" (orange) and "overdue" (red) thresholds; choose whether workflow messages and AI agent replies stop the timer; who may dismiss an SLA (dismissals logged). Timer runs from the oldest unanswered customer message, calendar hours only (business hours not yet supported). Filter and sort by SLA status, SLA analytics report, dashboard widgets, a "Conversation SLA" workflow trigger. Requires a Labs toggle.
- Creator workshop use: yes. Speed to lead on a fresh registration is the conversion lever.

### 7.5 Internal comments and internal chat
- Internal comments [api] [docs]: a message type on the contact thread, never sent to the customer, with @mentions of users; drafts persist.
- Internal chat [docs]: private team chats with subject, attachments, add users (cannot remove), option to hide prior history from new members, notification preference. Labs toggle.
- Creator workshop use: yes for comments (hand-off notes between setter and closer). Internal chat is a Slack substitute; low value if the team already uses Slack.

### 7.6 Composer, scheduling, templates
- Send API [api]: types SMS, Email, WhatsApp, IG, FB, Custom, Live_Chat, InternalComment. Fields: attachments, emailFrom, emailTo, cc, bcc, subject, html, threadId, replyMessageId, emailReplyMode (reply or reply all), templateId, fromNumber, toNumber, scheduledTimestamp, appointmentId, conversationProviderId, WhatsApp media payload (image, video, audio, document).
- Scheduled messages can be cancelled (SMS and email separately). [api]
- Templates and snippets [api: list email and SMS templates] [docs: saved replies, templates, signatures carried into the new inbox].
- Other API [api]: add an inbound message, add an external outbound call log, update message status (delivered, failed, pending, read), upload attachments, export messages by location.
- Creator workshop use: yes. Scheduled reminder texts before the workshop; saved replies for "send me the replay".

### 7.7 Custom conversation providers
- What it does: a "Custom" message type and conversationProviderId let a marketplace app plug its own SMS, email or call provider into the inbox. [api]
- Creator workshop use: low. INFERRED: relevant only if we keep GHL and bolt on our own sender.

---

## 8. Channels feeding the inbox

### 8.1 SMS and MMS (LC Phone)
- What it does: two-way texting on GHL's native phone system (LC Phone, Twilio underneath) or a bring-your-own Twilio account. [docs]
- Key settings [docs]: A2P 10DLC registration for US sending, per-message pass-through pricing, Number Intelligence add-on, default outbound number, per-contact SMS DND.
- Creator workshop use: yes. Workshop reminders and post-workshop follow-up live here. A2P registration is a hard gate in the US.

### 8.2 Email
- What it does: one-to-one email in the thread with cc, bcc, threading, reply-all, scheduled send, HTML, attachments, templates. [api]
- INFERRED: sending uses GHL's LC Email (Mailgun) on a dedicated sending domain, or a connected Gmail or Outlook mailbox for two-way sync. Not checked in this pass.
- Creator workshop use: yes. Confirmation, replay and offer emails.

### 8.3 WhatsApp
- What it does: WhatsApp Cloud API inside the inbox. [docs]
- Key settings [docs]: enabled per sub-account after agency reselling setup; platform fee $10 per location per month to the agency; free replies inside the 24-hour window opened by an inbound message; templates required outside the window (categories marketing, utility, authentication, service; priced by country and category); carousel templates; multiple WABA numbers; migration from existing accounts. "Missed Call WhatsApp Back" exists. Media send through API. [api]
- Creator workshop use: yes if creators' audiences are outside the US. INFERRED: for an Australian or global audience WhatsApp may beat SMS.

### 8.4 Facebook Messenger and Instagram DMs
- What it does: Page and IG account DMs appear in the inbox; FB and IG comments also appear as message types. [api] [docs]
- Key settings [docs]: connect Page and IG with messaging permission; chat widgets that hand visitors to Messenger or IG DM (one channel per widget, or All-in-One chat for both); workflow triggers "Facebook Message" and "Instagram Message".
- INFERRED: Meta's 24-hour messaging window applies; the docs page read did not cover it.
- Creator workshop use: yes. Creators drive traffic from Instagram; comment-to-DM ("comment WORKSHOP") is the natural entry. Note: those DMs land on the business's IG, not the creator's, unless each creator connects theirs.

### 8.5 Live chat (web chat widget)
- What it does: website chat whose threads land in the inbox. [docs] [api]
- Key settings [docs]: intro message, agent avatar and branding, inactivity fallback, chat timeout message, end chat, a prompt for contact details if nobody answers. Install by script or WordPress plugin. Typing indicator for agents and AI bots. [api] Widgets can be listed, read, created, cloned, patched. [api]
- Creator workshop use: medium. Useful on the workshop registration page for objection handling; not core.

### 8.6 Google Business Profile messages and reviews
- What it does: GBP messages and review replies as message types. [api]
- Creator workshop use: no.

---

## 9. Phone system and call tracking

### 9.1 Phone numbers
- What it does: buy and manage local or toll-free numbers per sub-account. [api] [docs]
- API [api]: list available numbers by country, list active numbers, purchase number, list number pools. Deleted numbers can be restored. [docs]
- Creator workshop use: yes. One business line for setters and closers.

### 9.2 Calling (web, mobile, forwarding)
- What it does: make and take calls from the web app, mobile app, a forwarded personal phone or a SIP deskphone. [docs]
- Key settings [docs]: per-user device choice; ring up to six team members, first to answer wins; owner routing (ring the number's owner or the contact's owner); forwarding priority team phone, external number, business number; call timeout (around 20 s suggested); whisper message; Call Connect (receiver confirms, so carrier voicemail does not count as answered); caller ID choice; recording; two-hour hard limit; inbound rate limits; call-loop warnings when forwarding to internal numbers.
- Creator workshop use: yes. Closers call attendees.

### 9.3 IVR
- What it does: keypad menus built in the workflow builder and attached to a number. [docs]
- Creator workshop use: low. INFERRED: a small team does not need a phone menu.

### 9.4 Voicemail and missed call text back
- Voicemail [docs]: custom greetings at user, sub-account or default level (MP3 or WAV), drops after the timeout.
- Missed call text back [docs]: auto-text after every missed call, custom message with merge values, sends from the dialed number if it can text, else a previously used number, default number, or any eligible number; fails visibly in the thread if none. Respects DND. Fires on repeat calls too unless workflow logic suppresses it. WhatsApp variant exists.
- Creator workshop use: yes. A lead calling back after a missed call is hot.

### 9.5 Call recording and transcription
- What it does: recordings and transcripts attached to call messages. [api] [docs]
- API [api]: get recording by message id, get and download transcription by message id.
- Creator workshop use: yes. Coaching closers and settling commission disputes ("did the lead mention the creator?").

### 9.6 Number pools and dynamic number insertion (call tracking)
- What it does: a pool of numbers swaps into a website by script so each visitor sees a number tied to their traffic source; the call is then attributed. [docs]
- Settings [docs]: visitor filter (all visitors or paid search only), minimum 4 numbers, forwarding number, swapping number, pass tracking number as caller ID, local or toll-free or area code, whisper, recording, ring all (up to six users), Group ID so the best-matching pool swaps per ad. Number format must match exactly in the displayed text, the tel link and the swap target.
- Attribution [docs]: Facebook Paid, TikTok, LinkedIn, Microsoft, Google labels; utm_medium=cpc gives "<platform> Paid"; AI referrers (for example ChatGPT) show as their own source; Direct when no referrer and no ad code; first match wins Google, Facebook, TikTok, LinkedIn; keyword via ?keyword= on the ad URL; applies to new calls only. Number pools also work with Voice AI agents.
- Creator workshop use: partly. Source-level tracking is there, but nothing assigns a call to a specific creator. INFERRED: per-creator attribution needs our own link codes and, if calls matter, one tracking number per creator or a pool keyed on a creator parameter, which GHL does not offer.

### 9.7 Call reporting
- What it does: call dashboards. [docs]
- Metrics [docs]: incoming status split (answered, missed, busy), first-time calls with durations, source totals with won deals and average duration, outgoing status split, leading agents, unique leads contacted. Filters: date range, number, call type. Columns: date, contact, source type, status, duration, recording (multi-segment for IVR). CSV export.
- Voice AI call logs are separate (list and get). [api]
- Workflow trigger "Call Details" and action "Log External Call". [docs]
- Creator workshop use: yes for closer activity. Needs a creator column GHL does not have.

---

## What GHL lacks for this business (INFERRED)
- No referral or creator attribution on the contact beyond a free-text source field and tags. The duplicate upsert rule can silently overwrite who referred whom.
- Smart lists are user-owned with no audit log; no per-creator scoped view a creator could log into.
- Call tracking attributes to channels, not to individual referrers.
- SLAs use calendar hours only.
- Tags carry most funnel state in typical GHL builds, which is weak for payouts.
