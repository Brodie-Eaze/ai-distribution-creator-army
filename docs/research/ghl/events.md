# GoHighLevel: Calendars, Events and Webinars (reverse engineering notes)

Lane: calendar types, Zoom integration, webinar funnels, registration, attendance tracking, reminder sequences.
Compiled 12 Dec 2026. Strictly read only. No GHL record was created, edited or executed. The only MCP calls made were `list_locations`, `search_operations` and `describe_operation` (schema reads). No contact or calendar record was fetched, so no PII was seen.

Source tags:
- [api] = GHL MCP operation registry (`describe_operation` output, which mirrors the public API v2 at highlevel.stoplight.io)
- [docs] = help.gohighlevel.com articles (listed at the end)
- [ui] = observed in the logged-in app. **None in this file.** The Chrome UI pass was not run, so every screen description below comes from docs, not from eyes on the app.
- INFERRED = my reasoning, not stated by a source

---

## 1. The four separate products

GHL does "events" in four places that do not share a data model. Picking the wrong one is the main trap.

| Product | Where | Unit of record | Zoom | Attendance signal |
|---|---|---|---|---|
| Calendars | Calendars > Calendar Settings [docs] | Calendar + Appointment (event) [api] | Dynamic per-booking Zoom on some types [docs] | Appointment status `showed` / `noshow` [api] |
| Webinar funnels | Sites > Webinars [docs] | Webinar funnel + form submission + contact [docs] | Static streaming URL only [docs] | Sites > Analytics > Webinars, video tracking [docs] |
| Events (ticketing) | Memberships > Events, or Client Apps > Events in custom nav [docs] | Event + ticket + registration [docs] | Online location = static meeting URL [docs] | QR check-in, `Event Checked In` trigger [docs] |
| Live Rooms / Meeting Room | Communities, HighLevel Meetings [docs, titles only] | Not researched | Not researched | Not researched |

No public API operation exists for webinars or for the Events (ticketing) product. A registry search for "webinar zoom meeting registration attendance" returned only calendar and appointment operations [api]. So webinars and ticketed events are UI plus workflow only, from an integration point of view.

---

## 2. Calendars: data model

### 2.1 Entities [api]

```
Location (sub-account)
 ├─ CalendarGroup      id, name, slug, description, isActive, locationId
 ├─ Calendar           (fields in 2.2) -> groupId, teamMembers[], formId
 │   ├─ Notification   (fields in 2.4), many per calendar
 │   └─ EventCalendarSchedule  (event calendars only, GET /calendars/schedules/event-calendar/{calendarId})
 ├─ UserSchedule       id, userId, name, timezone, rules, calendarIds[], locationId
 ├─ CalendarResource   rooms / equipment (list/get ops exist; fields not described here)
 ├─ BlockSlot          blocked time on a calendar or user
 └─ Appointment (event) (fields in 2.3) -> calendarId, contactId, assignedUserId, groupId
     └─ AppointmentNote
```

Availability moved from per-calendar `openHours` / `availabilities` (now flagged deprecated) to reusable user Schedules applied to calendars (`add-calendar-to-schedule`, `remove-calendar-from-schedule`) [api]. Docs call this "Schedules: centralized availability management" [docs, title].

### 2.2 Calendar object [api]

`calendarType` enum: `round_robin`, `event`, `class_booking`, `collective`, `service_booking`, `personal`.

| Field | Type / enum | Notes |
|---|---|---|
| name | string, required | |
| description | string | shown on booking page [docs] |
| slug, widgetSlug | string | public booking URL |
| groupId | string | calendar group |
| isActive | bool, default true | false = draft |
| calendarType | enum above | |
| eventType | `RoundRobin_OptimizeForAvailability` (default) or `RoundRobin_OptimizeForEqualDistribution` | round robin distribution |
| teamMembers[] | userId (req), priority 0 / 0.5 / 1, isPrimary, locationConfigurations[] | required for round robin, collective, class, service. Personal must have exactly one. isPrimary required for collective, only one allowed |
| locationConfigurations[] | kind enum + location string | see 2.5 |
| slotDuration + slotDurationUnit | number, mins/hours, default 30 | |
| durationOptions[] | duration, durationUnit, isDefault, order | max 3, exactly one default |
| slotInterval + unit | default 30 | gap between offered start times |
| preBuffer, slotBuffer + units | number | before / after |
| appointmentPerSlot | default 1 | per user, or seats per slot for class booking |
| appointmentPerDay | number | daily cap |
| allowBookingAfter + unit | hours/days/weeks/months/mins | minimum notice |
| allowBookingFor + unit | days/weeks/months | booking window |
| countAvailableDaysOnly | bool | window counts only available days |
| enableRecurring, recurring | freq DAILY/WEEKLY/MONTHLY, count max 24, bookingOption skip/continue/book_next, bookingOverlapDefaultStatus confirmed/new | only one team member allowed |
| formId | string | booking form |
| formSubmitType | RedirectURL or ThankYouMessage | plus formSubmitRedirectURL, formSubmitThanksMessage |
| stickyContact | bool | prefill known contact |
| autoConfirm | bool, default true | false = bookings land as `new` (unconfirmed) INFERRED from status enum |
| allowReschedule, allowCancellation | bool, default true | |
| shouldAssignContactToTeamMember, shouldSkipAssigningContactForExisting | bool | contact owner assignment |
| shouldSendAlertEmailsToAssignedMember, alertEmail | | |
| googleInvitationEmails | bool | Google sends its own invites |
| guestType | count_only or collect_detail | |
| consentLabel | string | marketing consent checkbox |
| isLivePaymentMode | bool | Stripe live vs test |
| pixelId | string | Meta pixel |
| lookBusyConfig | enabled, lookBusyPercentage | hides a % of slots |
| widgetType | `default` (Neo) or `classic` | |
| eventTitle | default `{{contact.name}}` | |
| eventColor | hex | |
| calendarCoverImage | url | |
| notes | string | |
| notifications[] | deprecated, replaced by Notification API | |
| meetingLocation, openHours, availabilities, availabilityType | deprecated | |

Payment amount and currency are set in the UI [docs] but are not in the create-calendar body [api]. INFERRED: payment config lives in a separate store not exposed by this endpoint.

### 2.3 Appointment object [api]

Response fields of `get-calendar-events`: id, calendarId, contactId, groupId, locationId, assignedUserId, users, assignedResources, title, description, address, appointmentStatus, startTime, endTime, isRecurring, rrule, masterEventId, notes, createdBy, dateAdded, dateUpdated, rescheduledAt, deleted.

`appointmentStatus` enum: `new`, `confirmed`, `cancelled`, `showed`, `noshow`, `invalid`, `completed`, `active` [api]. Workflow trigger filter exposes only New, Confirmed, Cancelled, Showed, No-show, Invalid [docs].

Create body extras: `meetingLocationType` (custom, zoom, gmeet, phone, address, ms_teams, google), `meetingLocationId` (e.g. `custom_0`, taken from the calendar's locationConfigurations), `overrideLocationConfig`, `toNotify` (false = automations do not run), `ignoreDateRange`, `ignoreFreeSlotValidation`, `rrule` (RFC 5545, applied only when ignoreFreeSlotValidation is true) [api].

The Zoom join URL is returned in `address` INFERRED (docs say the link is exposed through `{{appointment.meeting_location}}`; `address` is the only location field in the response).

### 2.4 Notification object [api]

Path `/calendars/{calendarId}/notifications`. Fields: receiverType (contact, guest, assignedUser, emails, phoneNumbers, business), channel (email, inApp, sms, whatsapp), notificationType (booked, confirmation, cancellation, reminder, followup, reschedule), isActive, templateId, subject, body, beforeTime[] {timeOffset, unit} for reminders, afterTime[] for follow-ups, additionalEmailIds[], additionalPhoneNumbers[], selectedUsers[] (user ids or `sub_account_admin`), fromAddress, fromName, fromNumber.

Connector limitation: the create body is a root array and the MCP reports "no supported grouped execution mapping" [api]. Writes through this connector would fail even if allowed.

### 2.5 Meeting location kinds [api, docs]

`locationConfigurations[].kind`: custom, zoom_conference, google_conference, ms_teams_conference, inbound_call, outbound_call, physical, booker.
- API note: zoom/google/teams conference kinds are not supported on `event` calendars [api]. Docs agree [docs].
- Multiple locations allowed only with one team member; class booking and collective allow one location per member [api].
- The booker can pick a location when several are configured ("Multiple meeting location selector") [docs, title].

---

## 3. Calendar types compared

| Type | Host model | Dynamic Zoom | Seats / capacity | Key facts |
|---|---|---|---|---|
| Personal | exactly one user [api] | yes [docs] | appointmentPerSlot | |
| Round robin | many users, priority 0/0.5/1 [api] | yes [docs] | each confirmed booking cuts slot capacity by 1 [docs] | two modes: availability or equal distribution [api, docs]. Checks first member, then next [docs]. Cannot prioritise members per client [docs] |
| Collective | many users, one primary [api] | yes [docs] | | all members must be free INFERRED from name |
| Class booking | one host per calendar [docs] | no native, paste a static URL [docs] | Seats per class = appointmentPerSlot [api]. Slot blocks when full [docs] | Add Guests not supported, no multi-seat purchase [docs]. Stripe payments [docs]. "Show seats per slot" needs Neo widget and seats > 1 [docs] |
| Event | no user at all [docs] | no, static link only [docs, api] | appointmentPerSlot INFERRED | Syncs only to the one external calendar chosen in External Sync, ignores conflict calendars, max one Google Calendar [docs]. In-app notifications default to account admins [docs] |
| Service booking | staff + services v2 | yes [docs] | | separate Services notifications and triggers [docs] |

For a Creator Army style group call: event calendar = no host and a static Zoom link. Class booking = one host, seat cap, static Zoom link. Round robin / personal = per-booking Zoom, but each booker gets a 1:1 meeting unless multiple bookings share a slot [docs].

---

## 4. Screens and fields (from docs, not observed)

### 4.1 Calendars > Calendar Settings > + New Calendar [docs]
1. Type picker (dropdown for more types: Event, Class Booking, Round Robin, etc.).
2. Quick form: Calendar Name, Description, Custom URL, team member(s) (not on Event), Meeting Duration, Seats per class (class only), Availability, Meeting Location, Accept payments toggle with Amount, Currency, Description.
3. Advanced Settings, grouped as:
   - Meeting Details: logo (PNG/JPEG/GIF), name, description, group, custom URL.
   - Availability and Booking Rules: availability, recurring toggle, interval, duration, minimum notice, date range, seats, pre/post buffer.
   - Forms and Payment: form, widget order (time first or form first), sticky contact prefill, consent checkbox, confirmation page (thank you or redirect).
   - Notifications and Additional Options: per-type alerts, reminders, follow-ups, status labels, calendar sync (Google, Outlook, iCloud).
   - Customizations: cover image, widget style Neo / Classic, colours.
4. Confirm, then copy booking link or embed code.

Edit path: three dots beside the calendar > Edit [docs]. Availability tab: Recurring Availability toggle, + Add Date Override [docs].

### 4.2 Calendar > Notifications tab [docs]
Per calendar. Six types: Booked unconfirmed, Booked confirmed, Cancellation (also fires on no-show and invalid), Reschedule, Reminder, Follow-up. Channels: Email, In-App, SMS, WhatsApp, each toggled separately.
Recipients: Email = Contact, Guest, User, Additional Emails. SMS = Contact, Assigned User, Additional Numbers. WhatsApp = same as SMS. In-App = chosen users.
Email template from Marketing > Emails > Templates or custom subject + body; subject required. WhatsApp only approved templates ("Fetch New Templates"). "Reset to default" restores localised defaults. Test send per channel.

### 4.3 Calendars > Settings > Connections > Video Conferencing [docs]
Add New > Zoom. Also reachable from User Profile > Integrations > Zoom > Connect, User Profile > Default Meeting Location, and Settings > Calendar Settings > User > Meeting Location.

### 4.4 Sites > Webinars > New Webinar Funnel [docs]
Type: Live, On-Demand, Recurring (recurring is a toggle on Live).
- Live step 1 Details: Webinar Name, Timezone (default America/New_York), Date, Time. Schedule tab holds "Enable recurring webinar".
- Step 2 Form: pick a form from Sites > Forms.
- Step 3 Webinar Link: streaming URL (Zoom, YouTube Live, WebinarJam, custom).
- Step 4 Template: e.g. Blank Live, E-Commerce Marketing Live, Financial Planning Live, DIY Home Remodel Live. Generates Registration, Confirmation and Broadcast pages.
- On-Demand: name + video (upload or media library, MP4 / MOV / AVI) + form + template.
- Funnel three-dot menu: edit the prebuilt reminder workflow, clone (date and time editable).

### 4.5 Sites > Analytics > Webinars [docs]
Tabs On-Demand, Live, Recurring plus date range. Live: Total Registrations vs Total Attendees, Peak Live Viewers. Recurring: registrations, attendees, repeat attendees (2+ sessions in the series in range), average attendance %, average conversion %. On-Demand: total views and Unique Viewers. Export CSV or PDF per widget.

### 4.6 Memberships > Events [docs]
Create: name (100 chars), cover image (5 MB, 1920 x 1080 recommended), summary (160 chars), description, start/end, timezone, 12 or 24 hour format. Location: In-person (address) or Online (session title, meeting URL, optional image, joining instructions, link hidden until start or custom schedule). Organizer name and email required.
Type: Ticketed or RSVP, cannot switch after creation.
Tickets: name, Fixed or Free, quantity, sale period; statuses On Sale, Paused, Hidden, Not Yet on Sale, Sale Ended. Coupons.
Schedule sessions, Speakers, Pages and Design, Checkout (first name, last name, email required plus custom fields).
Settings: registration deadline, total capacity (0 = unlimited), check-in eligibility, Live mode, notifications, URL slug, Meta Pixel, favicon, embed code.
Registrations tab: attendees, tickets, revenue, refunds, Add Attendee. Check-in: staff scan QR on mobile.

---

## 5. Workflows as numbered steps

### W1. Self-serve booking on a calendar with dynamic Zoom [docs, api]
1. Each host connects Zoom on their own user profile (one Zoom account per user per location).
2. Calendar (personal, round robin, collective or service) has team member location kind `zoom_conference`.
3. Contact opens the booking widget, picks a slot from free slots (`GET /calendars/{id}/free-slots`, max 31 day range).
4. Contact fills the calendar form. Contact is created or matched; stickyContact pre-fills.
5. Appointment is created with status `confirmed` if autoConfirm, else `new` (INFERRED mapping).
6. GHL calls Zoom and creates one meeting for this booking; the link is stored on the appointment. Bookings sharing one slot may share a link.
7. Calendar Notifications fire (Booked confirmed / unconfirmed), and the `Customer Booked Appointment` workflow trigger fires (self-booking only, not recurring).
8. Reminder notifications fire at each beforeTime offset.
9. Reschedule: new Zoom link generated, Reschedule notification, Appointment Status workflows treat it as new and re-enrol from step 1.
10. Cancel: link removed unless another appointment in the slot uses it. Cancellation notification.
11. Host or automation sets `showed` or `noshow`. Appointment Status trigger fires with that filter. Follow-up notifications fire at afterTime offsets.

Zoom edge rules [docs]: edit without time change keeps link. Disconnected Zoom: on reconnect GHL back-fills links for upcoming bookings. Meetings created directly in Zoom are not imported. Zoom limit 100 create or update requests per Zoom user per day, reset 00:00 UTC.

### W2. Reminder sequence via workflow (Zoom link in message) [docs]
1. Trigger: Appointment Status (filters Event Type, Status, In Calendar, optional) or Customer Booked Appointment.
2. Wait 1 minute so `{{appointment.meeting_location}}` is populated.
3. Send Email / SMS with the merge field (one doc says `{{appointment.location}}`; the two docs disagree).
4. Wait, Event/Appointment Time type, e.g. 24 hours before. After each wait choose continue, jump to step, or skip outbound until next wait.
5. Repeat for 1 hour and 10 minutes before.
6. Optional Internal Notification to the assigned user.

### W3. Group session on a class booking calendar [docs]
1. Create Class Booking calendar, one host, Seats per class N, Meeting Location = pasted Zoom URL.
2. Availability tab: Recurring Availability for each weekly session, Date Overrides for one-offs.
3. Each booking takes one seat; slot closes at N.
4. Everyone receives the same static Zoom URL in the confirmation.
5. Attendance = per-appointment status set manually or by workflow (no Zoom attendance import found).

### W4. Live webinar funnel [docs]
1. Build a registration form in Sites > Forms.
2. Sites > Webinars > New Webinar Funnel > Live. Enter name, timezone, date, time.
3. Select the form. Paste the Zoom (or other) streaming URL. Pick a template.
4. GHL generates Registration, Confirmation and Broadcast pages and a prebuilt automation recipe.
5. Registrant submits form: contact created or updated in CRM; form submission starts the reminder workflow.
6. Reminders by email or SMS, default examples 24 hours, 1 hour, 10 minutes before.
7. At start time the Broadcast page shows the stream (recurring: countdown, then live, then countdown for next session).
8. After: thank-you, replay link, nurture workflows.
9. Attendance read in Sites > Analytics > Webinars (final counts processed 10 to 15 minutes after the session).

How attendance is captured for an external Zoom stream is not documented. INFERRED: GHL counts viewers of its own Broadcast page, so someone who joins Zoom directly from the link in an email is probably not counted.

### W5. Recurring webinar [docs]
1. In Webinar Details, Schedule tab, turn on Enable recurring webinar.
2. Frequency: Daily (every X days), Weekly (weekdays), Monthly (date or ordinal weekday), No Fixed Time (evergreen, video plays at once).
3. End: after N sessions or on a date.
4. Registrant registers once and is assigned to every upcoming session; no per-session choice.
5. Reminder workflow reschedules itself to the next occurrence.
6. Editing the pattern moves all future sessions and remaps registrants.

Workaround for "pick a session" [docs, title only]: dropdown custom field on the form, then If/Else in the workflow to branch reminders per chosen slot.

### W6. On-demand webinar attendance by video tracking [docs]
1. Viewer submits the form first (must be a CRM contact; a manually added contact may not be enough).
2. Video plays on a funnel page.
3. On close or completion, Video Tracking trigger fires with filters Funnel, Video, Video Duration (%).
4. Workflow tags or branches (e.g. 75% watched = attended).
Blocked by Brave, ad blockers and tracker blockers.

### W7. Ticketed or RSVP event (Events product) [docs]
1. Memberships > Events > create (saves as Draft).
2. Set type, location (Online = meeting URL), tickets, capacity, deadline.
3. Publish. Registration page goes public.
4. Attendee checks out (Stripe for paid). Trigger `Event Registration` fires (filters: event, registration status, ticket type, booked by, check-in details).
5. Reminders: event-relative waits Before / At / After the event.
6. At venue: QR scan check-in, trigger `Event Checked In`.
7. Workflow actions can register a contact: Register for Ticketed Event, Register for RSVP Event.
8. Refunds manual from Registrations tab; no ticket transfer.

---

## 6. API operations (calendars domain) [api]

Read (safe):
| operationId | Method + path |
|---|---|
| get-calendars | GET /calendars/ (groupId, showDrafted) |
| get-calendar | GET /calendars/{id} |
| get-groups | GET /calendars/groups |
| get-calendar-events | GET /calendars/events (startTime, endTime millis required; one of calendarId, userId, groupId) |
| get-appointment | GET appointment by id |
| get-appointment-notes | notes on an appointment |
| get-appointments-for-contact | contacts domain |
| get-slots | GET /calendars/{id}/free-slots (startDate, endDate ms, max 31 days, timezone, userId(s), duration must match a durationOption) |
| get-blocked-slots | blocked slots |
| get-event-notification, find-event-notification | GET /calendars/{id}/notifications |
| getCalendarSchedule | GET /calendars/schedules/event-calendar/{calendarId} |
| getAllSchedules | GET /calendars/schedules/search (userId required, limit max 500) |
| getScheduleById | one user schedule |
| fetch-calendar-resources, get-calendar-resource | rooms / equipment |
| get-service-bookings, get-service-booking-by-id | services v2 |

Write (not used here): create-calendar, update-calendar, delete-calendar, create-calendar-group, edit-group, disable-group, delete-group, validate-groups-slug, create-appointment, edit-appointment, delete-event, create-block-slot, edit-block-slot, create/update/delete-event-notification, createSchedule, updateSchedule, deleteSchedule, createCalendarSchedule, updateCalendarSchedule, add-calendar-to-schedule, remove-calendar-from-schedule, create/update/delete-appointment-note, create/update/delete-calendar-resource, create/update/delete-service-booking.

Scopes seen: calendars.readonly, calendars.write, calendars/events.readonly, calendars/events.write, calendars/groups.readonly [api].

Not in the API registry: webinars, webinar analytics, Events (ticketing) product, Zoom connection management.

Webhooks for appointment create, update and delete exist in the marketplace webhook list INFERRED (not verified in this pass).

---

## 7. Limits

| Limit | Value | Source |
|---|---|---|
| Free slots query range | 31 days max | [api] |
| durationOptions | max 3, one default | [api] |
| recurring.count | max 24 | [api] |
| Recurring appointments | one team member only | [api] |
| Schedules list page | 500 max | [api] |
| Zoom meeting create/update | 100 per Zoom user per day, resets 00:00 UTC | [docs] |
| Zoom accounts | one per user per location | [docs] |
| Event calendar | no dynamic Zoom/Meet/Teams, one Google Calendar for sync | [docs, api] |
| Class booking | one host, no Add Guests, one seat per booking | [docs] |
| Customer Booked Appointment trigger | self-bookings only, no recurring | [docs] |
| Webinar video formats | MP4, MOV, AVI | [docs] |
| Webinar analytics latency | final 10 to 15 min after session | [docs] |
| Live and on-demand mix | not allowed in one webinar | [docs] |
| Events name / summary | 100 / 160 chars, images 5 MB | [docs] |
| Events type switch | Ticketed vs RSVP fixed after creation | [docs] |
| Calendar notification email | can bypass Email DND | [docs] |
| SMS | country code required, billed per segment | [docs] |
| WhatsApp | verified WABA, approved templates only | [docs] |
| Notification create via this MCP | fails (root array body) | [api] |

---

## 8. Open questions (need the UI pass)

1. Whether webinar attendance counts Zoom joins or only Broadcast page views.
2. Exact merge field for the join link: `{{appointment.meeting_location}}` vs `{{appointment.location}}`.
3. Whether a GHL native Zoom Webinar (not meeting) integration exists; nothing found in docs or API.
4. Which merge fields Events (ticketing) exposes; the docs list none.
5. Full Advanced Settings field list on the event calendar.

## Sources
- https://help.gohighlevel.com/support/solutions/articles/155000007517-how-to-create-event-calendars
- https://help.gohighlevel.com/support/solutions/articles/48001179593-zoom-integration-for-users-calendar-bookings
- https://help.gohighlevel.com/support/solutions/articles/155000002372-integrating-zoom-with-highlevel-calendars
- https://help.gohighlevel.com/support/solutions/articles/155000003554-how-to-create-a-class-booking-calendar-seats-capacity-availability-explained-
- https://help.gohighlevel.com/support/solutions/articles/155000001485-round-robin-calendars-setup-distribution-availability-explained
- https://help.gohighlevel.com/support/solutions/articles/155000003441-calendar-email-in-app-sms-whatsapp-appointment-notifications
- https://help.gohighlevel.com/support/solutions/articles/155000002619-workflow-trigger-appointment-status
- https://help.gohighlevel.com/support/solutions/articles/155000002675-workflow-trigger-customer-booked-appointment
- https://help.gohighlevel.com/support/solutions/articles/155000006062-complete-guide-to-creating-webinars-
- https://help.gohighlevel.com/support/solutions/articles/155000004125-webinar-funnels
- https://help.gohighlevel.com/support/solutions/articles/155000006462-recurring-webinar-settings
- https://help.gohighlevel.com/support/solutions/articles/155000006582-webinar-video-analytics
- https://help.gohighlevel.com/support/solutions/articles/155000003142-workflow-trigger-video-tracking
- https://help.gohighlevel.com/support/solutions/articles/155000006106-how-to-let-users-choose-a-webinar-slot-with-a-form-and-send-a-confirmation-email
- https://help.gohighlevel.com/support/solutions/articles/155000008071-how-to-create-and-manage-events-in-highlevel
- https://help.gohighlevel.com/support/solutions/articles/155000008431-events-and-workflows-integration
