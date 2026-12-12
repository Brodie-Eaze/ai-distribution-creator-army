# GHL inventory 5: calendars, automation, AI, settings, platform plumbing

Scope: Calendars, events, webinars, Zoom and Google Meet, reminders, workflows (trigger and action catalogue), AI Employee, Conversation AI, custom values, snapshots, marketplace apps, API and webhooks, agency and sub-account settings, user roles and permissions.

## How this was gathered and what the tags mean

- [api] Read from the GHL MCP connector's live operation registry on 12 Dec 2026 using search_operations and describe_operation only. These describe request schemas and field names. No record was read, created or changed.
- [docs] Recalled from public help.gohighlevel.com and highlevel.stoplight.io material. Not re-fetched this run, so treat exact names as needing a spot check before a build depends on them.
- [ui] Nothing in this file is tagged [ui]. The Chrome walk was not run for this slice.
- INFERRED marks a judgement, not a sourced fact.

Read-only notes from the run:
- The connector exposes only AIFS Partner and AES client sub-accounts. None was opened for data. No calendar, workflow, user, contact or custom value record was listed.
- One attempt to read the workflow step-type catalogue (GET /workflows/step-types, schema metadata only) on an AES location returned 403 WORKFLOW_API_NOT_ENABLED_FOR_LOCATION [api]. So the trigger and action list below comes from [docs], not the live catalogue.
- Snapshot endpoints did not surface in operation search (scope filtered) [api]. Snapshot scopes do exist in the user scope enum [api].

Use line key: "Workshop use" = would a creator-referral workshop business (creators refer people into a live workshop, a seat is sold, the creator earns a referral cut) use it.

---

## 1. Calendars

### 1.1 Calendar types
What it does: booking pages and widgets that write appointments to the CRM.
Key settings and data [api] (POST /calendars/ body):
- calendarType: round_robin, event, class_booking, collective, service_booking, personal.
- Round robin mode (eventType): RoundRobin_OptimizeForAvailability or RoundRobin_OptimizeForEqualDistribution.
- teamMembers[]: userId, priority (0, 0.5, 1), isPrimary (required for collective), per-member locationConfigurations.
- slotDuration and unit, durationOptions (up to 3, one default, booker picks length), slotInterval, slotBuffer (after), preBuffer (before).
- appointmentPerSlot (seats per slot for class booking), appointmentPerDay.
- allowBookingAfter (minimum notice, units mins to months), allowBookingFor (booking window), countAvailableDaysOnly.
- enableRecurring with recurring.freq (DAILY, WEEKLY, MONTHLY), count up to 24, bookingOption skip, continue or book_next.
- formId (custom booking form), guestType (count_only or collect_detail), consentLabel.
- autoConfirm, allowReschedule, allowCancellation.
- stickyContact, shouldAssignContactToTeamMember, shouldSkipAssigningContactForExisting.
- formSubmitType (ThankYouMessage or RedirectURL) with redirect URL or message.
- pixelId (Facebook pixel on booking), calendarCoverImage, eventTitle (merge field, default {{contact.name}}), eventColor, widgetType (default "neo" or classic), slug, widgetSlug.
- isLivePaymentMode (paid bookings), lookBusyConfig (hide a percentage of open slots).
- groupId (calendar groups).
Connects to: contacts (booking creates or updates a contact), forms, payments, workflows (appointment triggers), notifications, user availability schedules.
Workshop use: Yes. Class booking with seat caps is the closest native fit for a live workshop session. Round robin fits the post-workshop sales call. INFERRED.

### 1.2 Calendar groups
What it does: bundles calendars under one group slug so a visitor picks from several [api] (get-groups, create-calendar-group, validate-groups-slug, disable-group).
Workshop use: Maybe. One page listing upcoming workshop dates. INFERRED.

### 1.3 Availability schedules
What it does: reusable user availability schedules applied to calendars, plus event-calendar specific schedules [api] (createSchedule, getAllSchedules, add-calendar-to-schedule, getCalendarSchedule).
Workshop use: Yes for closers' call calendars. INFERRED.

### 1.4 Free slots and blocked slots
What it does: GET /calendars/{id}/free-slots returns bookable times; block slots reserve time [api] (get-slots, create-block-slot, get-blocked-slots).
Workshop use: Yes. Needed if our own platform renders the booking UI and GHL keeps the calendar. INFERRED.

### 1.5 Appointments (events)
What it does: create, read, update and delete appointments, plus appointment notes [api] (create-appointment, get-appointment, edit-appointment, get-calendar-events, get-appointment-notes).
Key data [docs]: status (new, confirmed, cancelled, showed, noshow, invalid), assigned user, contact, calendar, start and end, meeting location, notes.
Connects to: workflow triggers (Appointment Status, Customer Booked Appointment), opportunities, reporting.
Workshop use: Yes. Show and no-show status is the attendance signal that decides creator credit. INFERRED.

### 1.6 Calendar resources (rooms and equipment)
What it does: bookable rooms and equipment attached to service calendars [api] (fetch-calendar-resources, create-calendar-resource).
Workshop use: No for online workshops. Maybe for in-person venues. INFERRED.

### 1.7 Service bookings
What it does: service-menu style bookings [api] (get-service-bookings, create-service-booking).
Workshop use: No. INFERRED.

### 1.8 Calendar notifications and reminders
What it does: per-calendar notifications on each lifecycle event [api] (POST /calendars/{calendarId}/notifications).
Key settings [api]:
- receiverType: contact, guest, assignedUser, emails, phoneNumbers, business.
- channel: email, inApp, sms, whatsapp.
- notificationType: booked, confirmation, cancellation, reminder, followup, reschedule.
- beforeTime[] (reminder offsets) and afterTime[] (follow-up offsets) with timeOffset and unit.
- templateId, subject, body, fromAddress, fromName, fromNumber, additionalEmailIds, additionalPhoneNumbers, selectedUsers (supports "sub_account_admin").
Note [api]: the connector cannot execute this endpoint because the root body is an array.
Alternative [docs]: reminders are often built in workflows using Wait until appointment time minus X.
Workshop use: Yes. Reminder cadence drives show rate. INFERRED.

### 1.9 Meeting locations: Zoom, Google Meet, Teams
What it does: attaches a conference link to bookings.
Key settings [api]: locationConfigurations.kind is one of custom, zoom_conference, google_conference, inbound_call, outbound_call, physical, booker, ms_teams_conference. The schema says zoom_conference, google_conference and ms_teams_conference are not supported on the event calendar type. Multiple locations are allowed only with one team member.
How it connects [docs]: Zoom is connected per user under Settings, Integrations (Zoom OAuth). GHL creates a unique Zoom meeting per appointment. Google Meet needs the user's Google Calendar connected, and the Meet link is generated on the synced Google event. Two-way calendar sync with Google and Outlook blocks busy time.
Workshop use: Yes, with a caveat. Per-appointment Zoom meetings suit 1:1 calls. A one-to-many workshop usually needs one shared Zoom meeting or Zoom Webinar link pasted as a custom location, so per-registrant join links and attendance must come from Zoom itself. INFERRED.

### 1.10 Google and Outlook calendar sync
What it does [docs]: per-user connection, conflict calendars checked for busy time, one linked calendar receives new bookings.
Workshop use: Yes for staff. INFERRED.

---

## 2. Webinars and events

### 2.1 Webinars
What it does [docs]: GHL has no native webinar room. The usual pattern is funnel or form registration, a class or event calendar, then a Zoom or other link, with reminders in workflows. Funnels also have a "webinar" page template and countdown timer elements.
Zoom Webinar registrants and attendance are not natively pulled back [docs], so marketplace apps or Zapier are commonly used. INFERRED from docs, needs a spot check.
Workshop use: Yes, and this is the gap our platform must close: registration, unique join link, attendance capture and replay tracking per referral source. INFERRED.

### 2.2 Event calendar
What it does [docs]: event-type calendar for one-off events with a fixed location. See 1.1 and 1.9.
Workshop use: Yes. INFERRED.

### 2.3 Communities live events and Courses
What it does [docs]: Communities (part of Memberships) can host scheduled events and live streams within a group. Courses hold replays.
Workshop use: Maybe, for replay and post-sale community. INFERRED.

---

## 3. Automation workflows

### 3.1 Workflow builder
What it does: event-driven automations per sub-account.
Key settings [docs]: triggers (several per workflow, each with filters), actions in sequence, If/Else branches, Wait steps, Goal events, Go To, Split (A/B), allow re-entry, allow multiple opportunities, timezone, stop on response, sender defaults, time window, drip mode, folders, versioning (draft vs published).
API [api]: search-workflows, get-workflow, get-workflow-definition, validate-workflow-definition, create-workflow, update-workflow-definition, update-workflow-status, get-workflow-logs, get-workflow-log-statistics, get-workflow-step-types. The workflow API is gated per sub-account or agency (the 403 above).
Connects to: everything. Voice AI agents can fire workflows on call end (callEndWorkflowIds, max 10) [api].
Workshop use: Yes. Core of registration, reminders, no-show recovery and post-workshop follow-up. INFERRED.

### 3.2 Trigger catalogue [docs, not live-verified]
Contact: Birthday Reminder, Contact Changed, Contact Created, Contact DND, Contact Tag, Custom Date Reminder, Note Added, Note Changed, Task Added, Task Reminder, Task Completed, Contact Engagement Score.
Events: Inbound Webhook, Scheduler, Call Details, Email Events, Customer Replied, Conversation AI Trigger, Custom Trigger (marketplace), Form Submitted, Survey Submitted, Quiz Submitted, Trigger Link Clicked, Facebook Lead Form Submitted, TikTok Form Submitted, LinkedIn Lead Form Submitted, Google Lead Form Submitted, Number Validation, Messaging Error SMS, Funnel or Website Page View, Validation Error.
Appointments: Appointment Status, Customer Booked Appointment, Service Booking.
Opportunities: Opportunity Status Changed, Opportunity Created, Opportunity Changed, Pipeline Stage Changed, Stale Opportunities.
Affiliate: Affiliate Created, New Affiliate Sales, Affiliate Enrolled In Campaign, Lead Created.
Payments: Invoice, Payment Received, Order Form Submission, Order Submitted, Documents and Contracts, Estimates, Subscription, Refund, Coupon events.
Courses and Memberships: Category Completed, Lesson Completed, New Signup, Offer Access Granted, Offer Access Removed, Product Access Granted, Product Access Removed, Product Completed, User Login, Community Group Member Joined or Left, Private Channel events.
Ecommerce (Shopify): Abandoned Checkout, Order Placed, Order Fulfilled, Product Review Submitted.
IVR: Start IVR Trigger.
Social: Facebook or Instagram comment on post, Instagram story reply, TikTok comment.
Other: Twilio validation error, Transcript Generated, Voice AI call events, Certificates issued.
Workshop use: Yes. Form Submitted, Customer Booked Appointment, Appointment Status, Inbound Webhook, Trigger Link Clicked, Payment Received, Order Submitted and the Affiliate triggers map straight to the referral funnel. INFERRED.

### 3.3 Action catalogue [docs, not live-verified]
Contact: Create Contact, Find Contact, Update Contact Field, Add Contact Tag, Remove Contact Tag, Assign To User, Remove Assigned User, Edit Conversation, Enable or Disable DND, Add Note, Add Task, Copy Contact, Delete Contact, Modify Engagement Score, Add or Remove Followers.
Communication: Send Email, Send SMS, Send Slack Message, Call (connect to user), Voicemail drop, Messenger, Instagram DM, Manual Action, GMB Message, WhatsApp, Live Chat, Send Internal Notification, Send Review Request, Conversation AI reply, Facebook Interactive Messenger, Instagram Interactive Messenger, Reply in comments.
Send Data: Webhook (outbound), Custom Webhook (custom method, headers, auth), Google Sheets (create, update, lookup rows), Slack.
Internal tools: If/Else, Wait (time, event, condition, appointment time), Goal Event, Go To, Split (A/B), Update Custom Value, Math Operation, Date/Time Formatter, Number Formatter, Text Formatter, Array functions, Custom Code (JavaScript), Drip Mode, Remove from Workflow, Add to Workflow, Find Contact, Internal Notification.
AI: GPT powered by OpenAI (prompt actions), Conversation AI bot action, AI Agent (Agent Studio) actions.
Appointments: Update Appointment Status, Generate One-Time Booking Link.
Opportunities: Create or Update Opportunity, Remove Opportunity.
Payments: Send Invoice, Send Documents and Contracts, Stripe one-time charge.
Marketing: Add to Google Analytics, Add to Google Adwords, Facebook Add to Custom Audience, Remove from Custom Audience, Facebook Conversion API.
Affiliate: Add to Affiliate Manager, Update Affiliate, Add to or Remove from Affiliate Campaign.
Courses: Grant Offer, Revoke Offer, Membership access, Community group access.
IVR actions: Gather Input, Say or Play, Connect to Call, Record Voicemail, End Call.
Workshop use: Yes. Webhook out, Update Custom Value, Wait until appointment time, Send SMS and Email, Affiliate actions, Generate One-Time Booking Link and Update Appointment Status cover most of what the journey needs. INFERRED.

### 3.4 Trigger links
What it does [docs]: tracked short links that fire the Trigger Link Clicked trigger per contact.
Workshop use: Yes, for per-creator links inside messages. INFERRED.

### 3.5 Legacy Campaigns
What it does [docs]: older sequence tool, superseded by workflows. The user permission set still carries campaignsEnabled and campaignsReadOnly [api].
Workshop use: No. INFERRED.

---

## 4. AI

### 4.1 AI Employee (bundle)
What it does [docs]: the paid add-on name covering Conversation AI, Voice AI, Reviews AI, Content AI, Funnel AI, Workflow AI assistant and Agent Studio, billed per use or unlimited per sub-account.
Workshop use: Partly. See items below. INFERRED.

### 4.2 Conversation AI (text bot)
What it does [docs]: replies in SMS, email, web chat, Facebook, Instagram, WhatsApp and Google Business chat. Modes: Off, Suggestive (drafts for a human), Auto-pilot. Bot goals include booking appointments into a chosen calendar, collecting contact info, and handing off by tag. Trained from a knowledge base (website crawl, FAQs, files). Bot actions can update fields, add tags, trigger workflows, stop on human reply.
API [api]: scopes text-ai-agents.write, text-ai-agent-goals.readonly/write, text-ai-agent-training.write, text-ai-agents-dashboard.readonly. Knowledge base endpoints: create (max 15 per location), FAQs, file uploads, website discover and train, crawl status.
Workshop use: Yes. Answering "what time is the workshop" and rebooking no-shows by text is high leverage. INFERRED.

### 4.3 Voice AI agents
What it does: AI phone agent for inbound calls, with actions [api].
Key settings [api]: agentName (1 to 40 chars), businessName, welcomeMessage (max 190), agentPrompt, voiceId, language (en-US, pt-BR, es, fr, de, it, nl-NL, multi), patienceLevel, maxCallDuration (180 to 900 s), idle reminders, inboundNumber, numberPoolId, callEndWorkflowIds (max 10), sendPostCallNotificationTo, agentWorkingHours, timezone, isAgentAsBackupDisabled, translation. Agent actions are separate objects (voice-ai.create-action). Call logs readable (get-call-logs, getCallLog).
Workshop use: Maybe. Inbound questions and confirmation calls. Outbound reminder calls need compliance review. INFERRED.

### 4.4 Agent Studio (managed agents)
What it does: multi-step AI agents published in a sub-account [api] (get-managed-agent; connector says run capability unknown).
Workshop use: Maybe later. INFERRED.

### 4.5 Knowledge base
See 4.2. [api]
Workshop use: Yes as the source for any bot. INFERRED.

### 4.6 Content AI, Workflow AI, Ask AI, Copilot, Brand voice
What it does: AI drafting for emails, SMS, funnels, blogs and images; a workflow-building assistant; an in-app assistant. Brand voice objects are stored per location [api] (create-brand-voice, set-default-brand-voice). Scopes contentAI.write, askai.write, copilot.readonly exist [api].
Workshop use: Low. Our team writes copy elsewhere. INFERRED.

### 4.7 Reviews AI
What it does [docs]: AI replies to Google and Facebook reviews. Scope reputation/reviewsAIAgents.write exists [api].
Workshop use: No. INFERRED.

---

## 5. Custom values and custom fields

### 5.1 Custom values
What it does: location-wide merge variables like {{custom_values.workshop_date}} used in emails, SMS, funnels, workflows and calendars [api] (get-custom-values, create, update, delete). A workflow action can update a custom value [docs].
Workshop use: Yes. Next workshop date, Zoom link and replay link as single sources that every message reads. INFERRED.

### 5.2 Custom fields and folders
What it does: per-contact, per-opportunity and per-custom-object fields with folders [api] (custom-fields.create-custom-field, get-custom-fields-by-object-key, folders). Custom objects schema editable [api] (update-custom-object).
Workshop use: Yes. Referring creator ID, workshop session attended, attendance minutes. INFERRED.

---

## 6. Snapshots

What it does [docs]: a template copy of a sub-account (funnels, websites, workflows, calendars, forms, custom fields, custom values, pipelines, tags, email templates, trigger links, surveys, memberships). Not copied: contacts, conversations, users, phone numbers, integrations and connected accounts. Push updates to sub-accounts selectively. Share by link. Load into new sub-account at creation.
API: scopes snapshots/api.readonly, create, edit, push, refresh, share, delete exist [api]. No snapshot operations surfaced in this connector [api].
Workshop use: Yes if each creator or partner gets their own sub-account. Not needed if creators live as records inside our platform. INFERRED.

---

## 7. Marketplace apps

What it does [docs]: OAuth apps installed per agency or sub-account, with scopes. Apps can add custom workflow triggers and actions, custom pages in the left menu, payment providers, conversation providers (custom SMS or email), and webhooks. Distribution: public listing or private.
API [api]: marketplace wallet charge (usage billing through the agency wallet), custom-provider payment app capabilities, private-integration scopes at location and company level, native-integrations scopes, custom-menu-link.write.
Workshop use: Yes if we keep GHL. A private marketplace app is the clean way to push events into our platform and add our own workflow actions. INFERRED.

---

## 8. API and webhooks

### 8.1 API v2
What it does [docs]: REST at services.leadconnectorhq.com, header Version, OAuth 2.0 (marketplace apps) or Private Integration Tokens (sub-account or agency). Rate limits are per app per location (burst and daily). Domains seen in this connector [api]: calendars, contacts, conversations, workflows, users, locations, custom-fields, objects, payments, invoices, products, knowledge-base, voice-ai, agent-studio, chat-widget, social-planner, ad-publishing, emails, brand-boards, projects, clientportal-ai, wallet, marketplace.
Workshop use: Yes, it is the integration surface. INFERRED.

### 8.2 Webhooks
Outbound [docs]: workflow Webhook and Custom Webhook actions, plus marketplace app webhook events (ContactCreate, ContactTagUpdate, AppointmentCreate, AppointmentUpdate, OpportunityStatusUpdate, InboundMessage, OutboundMessage, InvoicePaid, OrderCreate and others) signed per app.
Inbound [docs]: Inbound Webhook trigger gives a unique URL per workflow and maps any JSON into contact fields.
Workshop use: Yes. Zoom attendance can be posted to an Inbound Webhook, and appointment and payment events can be pushed out to our ledger. INFERRED.

### 8.3 Private Integrations
What it does [docs]: scoped tokens per sub-account or agency without building an app. Scopes private-integration-location and private-integration-company exist [api].
Workshop use: Yes, simplest auth for our own platform. INFERRED.

---

## 9. Agency and sub-account settings

### 9.1 Agency settings [docs]
Company profile, white-label domain and app, SaaS mode (rebilling, plans, Stripe connection), wallet and usage rebilling (wallet usage endpoints exist [api]: getCompanyUsageSummary, listCompanyLocationUsageRecords), team, snapshots, custom JS and CSS, custom menu links, phone system (LC Phone or Twilio), email system (LC Email or Mailgun), affiliate portal, audit logs (audit-logs.readonly and export scopes [api]), location transfer, sub-account pause and resume (locations.pause-resume [api]), feature limits per location (locations.features-limits.manage [api]), Launchpad.
Workshop use: Low unless we resell sub-accounts to creators. INFERRED.

### 9.2 Sub-account settings [docs, partly api]
Business profile (name, address, timezone, logo), My Staff, Opportunities and pipelines, Calendars preferences, Phone numbers and number pools, Email services and dedicated domains, Integrations (Google, Facebook, Stripe, Zoom, etc.), Conversation providers, Custom fields, Custom values, Tags, Trigger links, Domains, Media, URL redirects, WhatsApp, Reputation, Brand boards, Labs (beta toggles), Audit logs, Compliance (A2P 10DLC). Conversation channel lookup exists [api] (get-conversation-channel).
Workshop use: Yes for phone, email domain, A2P and Zoom integration. INFERRED.

---

## 10. Users, roles and permissions

What it does: agency and sub-account users with roles and feature permissions [api].
Key data [api] (POST /users/):
- type: agency or account. role: admin or user. locationIds[].
- permissions object of booleans: campaigns (plus read-only), contacts, workflows (plus read-only), triggers, funnels, websites, opportunities, dashboardStats, bulkRequests, appointments, reviews, onlineListings, phoneCall, conversations, assignedDataOnly, adwords, facebookAds and attributions reporting, membership, settings, tags, leadValue, marketing, agentReporting, botService, socialPlanner, blogging, invoice, affiliateManager, contentAi, refunds, recordPayment, cancelSubscription, payments, communities, exportPayments.
- scopes[] and scopesAssignedToOnly[]: fine-grained scope list (around 180 values) including calendars, workflows, payments, voice and text AI agents, snapshots, audit logs, login-as, SSO.
- twilioPhone per location, platformLanguage, profilePhoto. Passwords need 12 chars with mixed classes.
Connects to: calendars (team members), round robin, conversation assignment, reporting.
Workshop use: Yes for internal staff (closers see only assigned contacts via assignedDataOnly). Creators should not be GHL users; they belong in our own portal with narrower views. INFERRED.

---

## Gaps for the creator-referral journey (INFERRED)

1. Referral attribution across sessions and payments: GHL Affiliate Manager tracks link clicks and payment-based commissions but has no notion of workshop attendance as a qualifying event.
2. Workshop attendance: no native Zoom Webinar attendance import. Needs an inbound webhook or app.
3. Creator-facing dashboard: GHL users and permissions are built for staff, not external referrers.
4. Per-creator custom values: custom values are location-wide, so per-creator links and dates need custom fields or our own store.
5. Workflow API is not enabled on the sub-accounts this connector can see, so automation changes must be done in the UI or via a marketplace app.
