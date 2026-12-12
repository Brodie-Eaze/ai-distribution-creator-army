# GoHighLevel reverse engineering: how links carry data

Lane: trigger links, URL parameters on pages, query string passthrough between funnel steps, hidden form fields, custom values inside links, and how agencies run many recurring webinars or classes off custom values. Ends with what our Creator Army links do today and the gap to the request ("one change in the portal pushes to every partner link, any number of workshops").

Research date: 12 Dec 2026. Read only. Nothing in GHL was created, saved, edited or executed.

## Evidence tags

- [api] GHL public OpenAPI spec (github.com/GoHighLevel/highlevel-api-docs, `apps/locations.json`, `apps/links.json`) and the GHL MCP operation registry (`describe_operation`).
- [docs] help.gohighlevel.com articles, listed at the end.
- [3p] third-party guide or GHL ideas board. Weaker than [docs].
- [code] our repo, `creator-portal-build`.
- INFERRED = my reading, not stated by a source.
- No [ui] and no [bundle] facts in this file. Every sub-account on the MCP connection is an AIFS Partner or AES client account, so no `execute_operation` call was made and no screen was opened. Schemas below are from `describe_operation` and the public spec only. Confirm screens in a non-client sub-account (the Sales Agency Snapshot account used for workflows.md) before building against them.

Related files already in this folder: tracking.md (attribution, trigger link basics), workflows.md (Update Custom Value action catalogue), funnels.md, events.md.

## 1. Custom values: the thing that makes "change once, update everywhere" work

### 1.1 Data model [api]

`GET /locations/{locationId}/customValues` returns `{ customValues: [CustomValueSchema] }`.

| Field | Type | Example from spec |
|---|---|---|
| `id` | string | `rWQ709Pb62syqGLceg1x` |
| `name` | string | `Custom Field` |
| `fieldKey` | string | `{{ custom_values.custom_field }}` |
| `value` | string | `Value` |
| `locationId` | string | |

Write bodies (`create-custom-value` POST, `update-custom-value` PUT `/locations/{locationId}/customValues/{id}`) take only `name` and `value`, both required strings. Scopes `locations/customValues.readonly` and `.write`. Delete returns `{ succeded: true }` (GHL's spelling). The MCP marks update as `requiresApproval: true`, `idempotencyRequired: true`.

What the model does NOT have [api]:
- No type. Every value is a string. Dates, times, URLs, colours are all text.
- No folder field in the public API, although the UI has folders [docs]. INFERRED: folder is stored but not exposed.
- No per-contact or per-event scope. One value per key per sub-account (location). That is the key limit for us (section 5).
- No history or version.

`fieldKey` is derived from `name`. INFERRED from the example (`Custom Field` to `custom_values.custom_field`): lowercase, spaces to underscores. Renaming may or may not change the key; do not rely on it.

### 1.2 Merge syntax [api, docs]

- Custom value: `{{ custom_values.<key> }}` (spec shows spaces inside the braces) [api]. Docs say insert through the picker rather than typing [docs].
- Contact field: `{{contact.first_name}}`. Contact custom field: `{{contact.<field_key>}}` [docs].
- Trigger link: `{{trigger_link.<id>}}` [api].
- Merge fields are case sensitive. `{{Contact.Name}}` does not resolve [docs].
- No fallback or default in merge fields. Empty resolves to blank [docs]. Exception: the page builder URL Parameter token does have a default (section 3.1).
- Note: help article 155000006106 merges a contact custom field as `{{custom_values.choose_your_webinar_time}}`. That looks like a docs error, since custom values are location level. INFERRED: the correct form for a contact field is `{{contact.choose_your_webinar_time}}`.

### 1.3 Where custom values resolve [docs]

Settings > Custom Values. Create with "+ Add Custom Value": Name, Value, optional Folder. Edit and delete from the row's three dot menu.

They resolve in: email body, subject and sender; supported conversation messages; workflow action text fields (type `/` to insert, outdated values show red); websites and funnels content; Social Planner posts; email colour settings ("Background Color", "Body Color", "Button Color"); trigger link destination URLs (the `{}` button in the link modal); form On Submit redirect URLs [3p]; Ad Manager ad copy; Facebook Conversion API Access Token and Pixel ID (see tracking.md).

"Updating the source Custom Value changes it everywhere it is used" [docs]. This is render time resolution on pages and at send time for messages. INFERRED: a message already sent keeps the old text.

### 1.4 Changing a value from a workflow [docs, api]

Workflow action "Update Custom Value" (`update_custom_value`, see workflows.md row 34).
- Fields: Action Name, Custom Value (pick one existing), Current Value (read only), New Value (static text or a merge field such as `{{contact.custom_field}}`, or a Math Operation result).
- One value per action. Several values means several actions.
- Same sub-account only.
- Takes effect immediately, can trigger other workflows, no undo.
- If a Current Value condition is set and does not match, the update is skipped.
- workflows.md: date values are stored `YYYY-MM-DD` [bundle in that file].

Known limits [3p]: custom value dates render in US format and 12 hour time only (ideas board request). Snapshots: one source says snapshots carry custom values, another says they do not. Unverified.

## 2. Trigger links

### 2.1 Model [api]

`LinkSchema`: `id`, `name`, `redirectTo`, `fieldKey` (`{{trigger_link.<id>}}`), `locationId`. Create `LinksDto` {`locationId`, `name`, `redirectTo`}. Update `LinkUpdateDto` {`name`, `redirectTo`}. Paths: `/links/`, `/links/{linkId}`, `/links/id/{linkId}`, `/links/search` (20 per page by default, see tracking.md). No click counts in the API.

### 2.2 Behaviour [docs]

- Destination URL can contain merge fields. The link modal has a `{}` button for contact, company and location values ("first name, appointment ID, location slug") and inserts the merge code for you. No cap on how many; keep URLs under 2 KB for email clients.
- Copy icon next to "Link Key" copies the merge code. You paste `{{trigger_link.<id>}}` into email, SMS, WhatsApp templates (buttons and inline), GMB, FB/IG DMs, or workflow actions.
- Each click is logged on the contact's activity, and can fire the "Trigger Link Clicked" workflow trigger (one filter: which link).
- Analytics from the three dot menu: unique clicks, contacts, top sources, by date range. Not in the API.
- Trigger links only work inside GHL messages. They are not public URLs for a partner to post on social. A trigger link click needs a known contact to attribute to.
- From tracking.md [docs]: changing the custom value later does not change links already sent. INFERRED reason: the redirect is resolved when the message is rendered for that contact, not on click. HiRise article only confirms that existing link ids and tracking survive the HiRise upgrade.

INFERRED resolution flow: send time renders `{{trigger_link.x}}` to a short tracked URL on the agency API domain (or the sub-account branded domain) carrying link id and contact id. On click GHL logs the click, fires workflows, and 302s to `redirectTo` with its merge fields filled for that contact.

## 3. URL parameters on pages and forms

### 3.1 Showing a URL parameter on a page [docs]

Page builder (Funnels, Websites, Stores, Webinars). In a text element or button: "Custom Value Picker" > "URL Parameter" > parameter name, optional default (fallback text or an existing Custom Value), optional transform (UPPERCASE, lowercase, Title Case, Sentence case).
- Supported elements: button text and sub text, headings, paragraphs, rich text, bullet lists, FAQs, popups.
- Default shows when the param is missing or empty (`?city=`).
- Hyphens and underscores in values render as spaces (`emergency-plumber` shows "emergency plumber").
- Parameter names are case insensitive.
- Values are sanitized, no markup injection.
- Links can pass a fixed value (`?city=Austin`) or a merge field (`?first_name={{contact.first_name}}`).

This is the closest GHL thing to "a page that reads its own link". The default can be a Custom Value, so a page can show `?workshop_time=` when present and fall back to the location wide `{{ custom_values.next_workshop }}` otherwise.

### 3.2 Pre-filling forms and hidden fields [3p]

Not in an official article that loaded. From ghlexperts and ideas board:
- On load the form reads the page URL and fills fields whose key matches a query key. `?field_key=value`.
- Standard keys: `contact.first_name` style; `email` and `phone` without prefix. Custom fields use their Field Key from Settings > Custom Fields, sometimes without the `contact.` prefix.
- Hidden field: add the field, set visibility "Hidden", pass it in the URL. On submit it saves onto the contact like any field. This is how a GHL page stores `creator`, `cid`, `workshop_id` on the contact.
- Keys reported as case sensitive for forms (contrast with 3.1).
- Embedded (iframe) forms do not see the parent page URL. Append params to the iframe `src` or copy them across with script.
- Popups, multi checkbox fields and survey slides after the first do not fill reliably.
- Ideas board threads asking for "URL parameters to fill custom fields in forms" suggest hidden custom fields were unreliable at some point. Test before trusting.

### 3.3 Passing the query string between funnel steps [3p, INFERRED]

- No official article found that says query params carry from step 1 to step 2.
- Vendor guide: a button set to "Next Step" (not a typed URL) carries the URL parameters forward. A typed URL drops them.
- Third-party guide: funnel setting "Track UTM Parameters" keeps UTMs for the session across steps. Cross-domain hops (own site to GHL funnel domain) lose them.
- Form "Sticky Contact" toggle uses a cookie to prefill later forms with the same contact.
- Form On Submit "redirect to URL" can include merge fields and custom values [3p], so step 2 can be `https://.../thanks?cid={{contact.cid}}`.
- Attribution itself does not depend on passthrough: the tracking script records the landing URL with its query string into `attributionSource.url` on the first form submit (tracking.md 1.2).
- INFERRED safe pattern: capture every param you need into hidden fields on the first form. After that the contact record carries it and later steps read merge fields, not the URL.

## 4. How agencies run many recurring webinars or classes

No single official guide. The pieces that exist [docs, 3p]:

1. One custom value set per event series.: e.g. `webinar_a_date`, `webinar_a_time`, `webinar_a_zoom`, `webinar_a_replay`. Pages, emails and SMS merge these. Changing the date for next week is one edit in Settings > Custom Values, and every page and every future message shows the new value. Webinar snapshots sold to agencies ship this way [3p].
2. A weekly rollover workflow.: Scheduled or event driven workflow runs "Update Custom Value" to move `next_date` forward. Paired with "Set Event Start Date" (Custom Field, Specific Date/Time in `MM-DD-YYYY HH:MM` or `DD-MMM-YYYY HH:MM`, or Specific Day), then "Wait for Event/Appointment Time" steps for reminders 1 week, 1 day, 1 hour before. Uses account time zone by default. Go To can loop for the next occurrence, with conditions to stop runaway loops [docs].
3. Many slots on one form.: A Dropdown or Radio Select contact custom field ("Choose Your Webinar Time", "Allow Custom Values" unchecked). Workflow on Form Submitted, If/Else per option to send the right Zoom link [docs]. Options are edited by hand each week.
4. Calendars instead of custom values.: A group/class calendar with recurring slots, `{{appointment.start_time}}` and meeting location merge fields. See events.md for calendars and Events.
5. External date sources: push next date into custom values via Zapier or webinar tools (StealthSeminar, AEvent, Narware "Webinar in a Box") [3p].

What breaks at scale, all INFERRED from the model in 1.1:
- Custom values are location wide. Ten concurrent workshops means ten prefixed sets of keys, hand named, with no grouping beyond the UI folder.
- A contact registered for workshop A must have the workshop stored on the contact (custom field or tag) so messages pick the right set. GHL does this with If/Else branches per workshop. Every new workshop means editing workflows.
- Values already sent in emails or SMS do not change.
- Every partner sub-account (AIFS model) has its own custom values. "Change once for all partners" across sub-accounts needs the agency API or a snapshot push. There is no agency level custom value. INFERRED.

## 5. Our links today [code]

Paths are under `/Users/Brodie/ai-distribution-creator-army/creator-portal-build`.

- Main link:: `${PUBLIC_URL}/c/<creator.code>`. One per creator.
- Tracking links:: table `creator_links` (`db/migrations/003-portal.sql`): `id`, `creator_id`, `label`, `source` (platform), `campaign` (slug from label, unique per creator, suffixed `-2`, `-3`), `archived_at`, `created_at`. Max 50 active per creator (`lib/portal.js`). A tracking link is not a stored URL. It is the main link plus `?utm_source=<source>&utm_campaign=<campaign>`.
- `linkFor`: (`lib/hub-views.js:39`): for a post on platform `p`, uses the creator's newest active link for that platform (`hub.campaignLinks`, `lib/hub.js:218`), else the bare main link.
- `/c/:code` route: (`server.js` ~404): looks up the creator; reuses or mints a 43 char click id `ca_cid`; keeps only `utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term` (200 chars each, `lib/input.js:8`) and drops every other param; inserts a `clicks` row (`utm` jsonb, `cookie_id`, hashed IP, UA); sets 90 day cookies `ca_ref` and `ca_cid`; 302s to `WORKSHOP_URL` (the GHL workshop page) with the UTMs plus `creator=<code>` and `cid=<click id>` appended, or to our own `/w/<code>` page if `WORKSHOP_URL` is unset.
- Back from GHL:: the GHL workflow posts each sign-up to `/hooks/ghl/registered` with `page_url`; we read `creator` and `cid` from that URL's query string and credit the creator. Attendance comes back on `/hooks/ghl/attended` (shared secret).
- Workshop details:: one env var `NEXT_WORKSHOP` = `ISO date | label`, shown on the creator home card (`lib/hub-views.js:52`). One workshop only, changed by redeploying env.

What this means for the request:
- There is exactly one destination (`WORKSHOP_URL`) and one "next workshop" for everyone. No concept of a workshop, of many workshops, or of a link belonging to a workshop.
- No custom fields on a link. Any extra query key a partner adds is stripped at `/c/`.
- The good part: because every link is a redirect through `/c/`, the destination and any appended values are decided at click time. Changing a value on our side already changes every partner link without re-issuing them. That is the property GHL trigger links lack for already sent messages (section 2.2) and that GHL custom values give pages (section 1.3).

## 6. Mapping GHL to what we would build (INFERRED, for the planner)

| GHL concept | Equivalent in our app |
|---|---|
| Custom value (location wide key/value) | `workshop_fields` rows: key, value, per workshop |
| Custom value folder | the workshop itself |
| `{{ custom_values.key }}` merge | `{{workshop.key}}` resolved at click time into the redirect query string and on our pages |
| Update Custom Value action | admin edit of a workshop field (plus optional scheduled rollover of date fields) |
| Trigger link `redirectTo` with merge fields | per workshop destination URL template, merged at `/c/` redirect |
| Hidden form fields from URL | GHL page hidden fields read `creator`, `cid`, `workshop`, plus the merged fields |
| URL Parameter token with Custom Value default | GHL page shows `?workshop_time=` from our redirect, default to a GHL custom value |

Constraints to carry into the spec:
- GHL forms only keep what a hidden field captures. Every key we append must have a matching hidden field on the GHL page, or it is lost after the first page.
- Query values are visible and editable by the visitor. Date or Zoom link in the URL is fine for display; credit must stay on `cid` which we verify server side.
- Keep the appended query under 2 KB.
- Values a registrant already received by email from GHL will not change. If the date moves, GHL needs its own custom value or a re-send.

## Sources

- [URL Parameters in Websites and Funnels](https://help.gohighlevel.com/support/solutions/articles/155000005722) [docs]
- [How to use Custom Values](https://help.gohighlevel.com/support/solutions/articles/155000008770-how-to-use-custom-values) [docs]
- [Overview of Merge Fields & Custom Variables](https://help.gohighlevel.com/support/solutions/articles/155000004390) [docs]
- [Understanding Trigger Links in HiRise Design](https://help.gohighlevel.com/support/solutions/articles/155000006708-understanding-trigger-links-in-hirise-design) [docs]
- [Workflow Action - Update Custom Values](https://help.gohighlevel.com/support/solutions/articles/155000003353) [docs]
- [Workflow Action - Set Event Start Date](https://help.gohighlevel.com/support/solutions/articles/48001202723-set-event-start-date-event-in-workflows) [docs]
- [How to Let Users Choose a Webinar Slot with a Form](https://help.gohighlevel.com/support/solutions/articles/155000006106-how-to-let-users-choose-a-webinar-slot-with-a-form-and-send-a-confirmation-email) [docs]
- [GHL Experts: pre-populate form fields](https://www.ghlexperts.com/guides/how-to-pre-populate-gohighlevel-form-fields-url-parameters-buttons-and-javascript) [3p]
- [GHL Experts: webinar snapshot](https://www.ghlexperts.com/guides/gohighlevel-webinar-snapshot-complete-funnel-emails-and-calendar-setup) [3p]
- [Ideas: URL parameters to fill custom fields in forms](https://ideas.gohighlevel.com/forms/p/url-parameters-to-fill-custom-fields-in-forms) [3p]
- [Ideas: On submit redirect with custom values and merge fields](https://ideas.gohighlevel.com/forms/p/in-form-builder-on-submit-redirect-to-url-allow-using-custom-values-and-merge-fi) [3p]
- [Ideas: 24 hour and non US date format in custom values](https://ideas.gohighlevel.com/scheduling-calendar/p/24-hour-and-non-us-date-format-support-in-custom-values-needed) [3p]
- [How to Track UTM Parameters in GoHighLevel](https://automatethejourney.com/blog/how-to-track-utm-in-gohighlevel) [3p]
- [Linking between pages with HighLevel (Next Step keeps params)](https://tiapos.freshdesk.com/support/solutions/articles/36000486027-linking-between-cdh-pages-with-highlevel-or-it-s-whitelabels-) [3p]
- GHL OpenAPI: `apps/locations.json` (CustomValueSchema, customValuesDTO), `apps/links.json` (LinkSchema, LinksDto, LinkUpdateDto) [api]
