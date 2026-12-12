# GoHighLevel reverse engineering: attribution and tracking

Lane: trigger links, UTM capture, first and latest attribution, session source, referrer, landing page, `attributionSource` on contacts and opportunities, tracking script, conversions, Facebook CAPI, ad reporting, and how a sign up is tied to a source.

Evidence tags: [api] = GHL public OpenAPI spec (github.com/GoHighLevel/highlevel-api-docs, apps/*.json) and the GHL MCP operation registry (describe_operation). [docs] = help.gohighlevel.com articles listed at the end. [ui] = seen in the logged-in app. INFERRED = my reading, not stated by a source.

Method and limits of this research: read only. No GHL record was executed, opened or changed. Every sub-account on the MCP connection is an AIFS Partner or AES account, so no execute_operation call was made and the logged-in UI was not opened. That means there are no [ui] facts in this file. Screens below come from help articles. Confirm the screens in a non-AIFS sub-account before building against them.

## 1. Data model

### 1.1 Contact: two attribution objects plus a plain source string [api]

`GET /contacts/{contactId}` returns `contact` (schema `GetContectByIdSchema`, typo is GHL's). Fields relevant to this lane:

| Field | Type | Meaning |
|---|---|---|
| `source` | string | Plain "Contact Source" text. Example `public api`. Not the same as attribution [docs]. |
| `attributionSource` | `AttributionSource` | First Attribution. Set at first recorded interaction, never changes [docs]. |
| `lastAttributionSource` | `AttributionSource` | Latest Attribution. Overwritten at each new recorded interaction [docs]. |
| `visitorId` | string | Anonymous visitor id. INFERRED: the cookie id that links pre-signup page views to the contact. |
| `lastActivity` | | Last activity timestamp. |
| `dateAdded` | | Creation time. |

`CreateContactSchema` also carries `lastSessionActivityAt` (example `2021-07-16T11:39:30.564Z`) [api].

`POST /contacts/search` results (`ContactsSearchSchema`) carry `source` (example `xyz form`) and `attributions`, an array of `AttributionSource` [api]. INFERRED: the search index keeps every recorded touch, not only first and last.

### 1.2 `AttributionSource` object, exact field names [api]

| Field | Notes |
|---|---|
| `url` | Required. Landing page URL (full page URL incl. query string per [docs]). Spec example literally `Trigger Link`, so trigger links can be the recorded url. |
| `campaign` | utm_campaign value. Nullable. |
| `utmSource` | |
| `utmMedium` | |
| `utmContent` | |
| `referrer` | Example `https://www.google.com`. |
| `campaignId` | From the `campaign_id` URL param. |
| `fbclid` | Facebook click id. |
| `gclid` | Google click id. |
| `msclikid` | Bing click id. Spelled `msclikid` in the spec; the URL param is `msclkid` [docs]. |
| `dclid` | Google Display click id. |
| `fbc` | Meta `_fbc` cookie value. |
| `fbp` | Meta `_fbp` cookie value. |
| `fbEventId` | Event id used for Meta browser/server dedup. |
| `userAgent` | |
| `ip` | |
| `medium` | Asset type that captured the lead, e.g. `survey`, `form`. |
| `mediumId` | Id of that form, survey, calendar etc. |

Extra keys that exist in merge fields but not in the public spec [docs]: `sessionSource`, `clickId`, `utmKeyword`, `utmMatchType`, `adGroupId`, `adId`, `utmCampaign` (listed only under `lastAttributionSource`). Merge syntax: `{{contact.attributionSource.<key>}}` and `{{contact.lastAttributionSource.<key>}}`. INFERRED: the stored document has more keys than the public spec exposes; do not rely on the spec as the full list.

There is no field named `landingPage`. The landing page is `url` [api, docs].

### 1.3 Session Source values (exact) [docs]

`Paid Search`, `Paid Social`, `Direct Traffic`, `Organic Search`, `Social Media`, `Referrals`, `Others`, `CRM UI`, `Third-Party`.

Classification order, first match wins [docs]:
1. `utm_source` contains `adwords` → Paid Search.
2. `gclid`, `wbraid`, `gbraid` or `msclkid` present → Paid Search.
3. Any of `utm_source` / `utm_medium` / `utm_campaign` present and referrer is google.com → Paid Search.
4. `utm_source` contains `fb_ad`, `linkedin_ad`, `twitter_ad` or `reddit_ad`, or `ctwa_clid` present → Paid Social. (`utm_source=facebook` is deprecated.)
5. Referrer is a social site → Social Media.
6. Referrer is Google, Yahoo, Bing or DuckDuckGo → Organic Search.
7. Other referrer → Referrals.
8. No referrer, no tracking params → Direct Traffic.
9. Inbound call, SMS, email, WhatsApp, FB message, anything else → Others.
10. Created by hand in the CRM → CRM UI.
11. Created by a third-party tool such as Zapier → Third-Party.

UTM matching is case sensitive [docs].

### 1.4 URL parameters GHL reads [docs]

Google: `utm_source` (=`adwords`), `utm_medium`, `utm_campaign`, `utm_content`, `utm_keyword`, `utm_matchtype`, `campaign_id`, `ad_group_id`, `ad_id`, `gclid`, `wbraid`, `gbraid`.
Meta: `utm_source=fb_ad`, `utm_medium={{adset.name}}`, `utm_campaign={{campaign.name}}`, `utm_content={{ad.name}}`, `campaign_id={{campaign.id}}`, plus `fbclid`.
Other: `msclkid`, `ctwa_clid`, and `source` (sets Contact Source, not attribution).

Report label mapping for Meta [docs]: `utmCampaign` = Campaign Name, `utmMedium` = Adset Name, `utmContent` = Ad Name, `campaignId` = Campaign Id.

### 1.5 Form and survey submission event data [api]

`GET /forms/submissions` and `GET /surveys/submissions` return `submissions[].others.eventData` (`EventDataSchema`):

`fbc`, `fbp`, `page` {`url`, `title`}, `type` (example `page-visit`), `domain`, `medium` (`form` / `survey`), `source` (example `Direct traffic`), `version` (example `v3`), `adSource`, `mediumId`, `parentId`, `parentName`, `referrer`, `fbEventId`, `timestamp` (number), `fingerprint`, `pageVisitType`, `contactSessionIds` {`ids`}.

Submission top level: `id`, `contactId`, `createdAt`, `formId`, `name`, `email`, `others` [api]. This is the per-sign-up record that ties one submission to one page, one session and one contact.

### 1.6 Opportunity [api, docs]

`GET /opportunities/{id}` returns `SearchOpportunitiesResponseSchema`: `id`, `name`, `monetaryValue`, `pipelineId`, `pipelineStageId`, `assignedTo`, `status`, `source`, `lastStatusChangeAt`, `lastStageChangeAt`, `lastActionDate`, `createdAt`, `updatedAt`, `contactId`, `locationId`, `contact`, `customFields`, `lostReasonId`, `followers`, `externalObjectId`, plus optional `notes`, `tasks`, `calendarEvents` [api].

The public opportunity spec has no `attributionSource` field [api]. Dashboards still filter opportunity widgets by First or Latest Attribution [docs]. INFERRED: opportunity attribution is read through the linked contact (`contactId`), or stored internally and not exposed in the public API. Treat `opportunity.source` as a plain string like `contact.source`. `GET /opportunities/search` takes `campaignId` as a filter [api].

### 1.7 Trigger link [api]

`LinkSchema`: `id`, `name`, `redirectTo` (destination URL), `fieldKey` (merge tag, format `{{trigger_link.<id>}}`), `locationId`. Create body `LinksDto`: `locationId`, `name`, `redirectTo`. Update body: `name`, `redirectTo`. No click counts in the API [api].

### 1.8 Ad reporting objects [api]

`GET /ad-publishing/facebook/reporting` query: `startDate`, `endDate` (YYYY-MM-DD, required), `type` (`AD_MANAGER` or `INTEGRATION`, required), `fields` (required, any of `impressions`, `clicks`, `spend`, `cpc`, `cost_per_conversion`, `conversions`, `results`, `cost_per_result`, `cpm`, `reach`, `frequency`, `ctr`), `groupBy` (`day`, `week`, `month`). Returns `grouped[]` and `totals`. Row fields: `accountId`, `clicks`, `conversions`, `costPerConversion`, `costPerResultBreakdown`, `cpc`, `cpm`, `ctr`, `dateStart`, `dateStop`, `frequency`, `impressions`, `locationId`, `reach`, `results`, `spend`.
Known quirks stated in the spec: `cpm`, `ctr`, `frequency` are summed, not weighted, in `totals`; `cost_per_conversion` and `cost_per_result` always read `0`, real values live in `costPerConversion` and `costPerResult` [api].

Google conversions `GET /ad-publishing/google/conversions`: `type` `AD_MANAGER` returns full actions (`id`, `name`, `category`, `type`, `status`, `countingType`, `defaultValue`, `defaultCurrencyCode`, `primaryForGoal`, `includeInConversionsMetric`, `allConversions`, `allConversionsValue`, `resourceName`), paged by `limit` (max 100) and `pageToken`; `AD_WORDS` returns `conversion_action_id`, `conversion_name`, `conversion_source` [api]. Category enum includes `SIGNUP`, `LEAD`, `PURCHASE`, `BOOK_APPOINTMENT`, `QUALIFIED_LEAD`, `CONVERTED_LEAD` and others [api].

## 2. Screens and their fields

### 2.1 Contact record, Activity tab [docs]
Path: Contacts, open a contact, Activity tab, bottom right column. Shows First Attribution and Latest Attribution blocks with session source, medium, UTM values, referrer, url. Trigger link clicks also appear on the activity timeline [docs].

### 2.2 Settings, External Tracking [docs]
One button, Copy Script. Script:
`<script src="https://link.<yourdomain>/js/external-tracking.js" data-tracking-id="tk_<32 chars>"></script>`
`data-tracking-id` is per account and must not be edited.

### 2.3 Sites, Forms, Submissions, External Forms tab [docs]
Lists submissions caught by the external script. Opening one shows mapped fields and unmapped data on the contact activity.

### 2.4 Form and survey builder, Source element [docs]
Hidden element holding a fixed string that becomes Contact Source. Overridable per link with `?source=<value>`.

### 2.5 Marketing, Trigger Links [docs]
Create form fields per API: Name, Redirect To [api]. Links are inserted into SMS, email, GMB, FB, IG and WhatsApp messages. Branded via the agency API domain or a sub-account Branded Domain. One API domain is shared by every sub-account [docs]. Exact menu path not stated in the fetched articles. INFERRED: Marketing > Trigger Links.

### 2.6 Dashboard widget, Conditions tab [docs]
Filter `Attribution` → `First Attribution` or `Latest Attribution`. Child fields and operators:
- Medium: Is, Is not, Is one of, Is none of
- Session Source: Is one of, Is none of
- UTM Source, UTM Medium, UTM Campaign, UTM Keyword, UTM Content, UTM Matchtype: Contains
- UTM Campaign ID, UTM Ad ID, UTM Ad Group ID: Is, Is not
Group By / View By: Session Source or Medium. Table mode Select Columns exposes the same fields. Works on Contact and Opportunity widgets only. Built-in widgets #9 Contacts by Medium, #10 Contacts by Source, #15 Top Sources are fixed to Latest Attribution.

### 2.7 Ad Report (Facebook) [docs]
Objectives dropdown at top left. Column list not documented in the fetched article. The API metric set in 1.8 is the best available list.

### 2.8 Workflow action, Facebook Conversion API [docs]
Fields: Event Type (`Funnel Event` or `Lead Event`), connection (Ad Manager or manual), Access Token, Pixel ID (both accept custom values), for Lead Event stage `Purchase`: Value and Currency (required).

### 2.9 Workflow trigger, Trigger Link Clicked [docs]
One mandatory filter: Trigger link (dropdown).

## 3. Workflows as numbered steps

### 3.1 How a sign up gets tied to a source [docs, INFERRED where marked]
1. Visitor lands on a GHL funnel or website page, or on an external page carrying the External Tracking script, with UTM and click-id params in the URL.
2. The page script records a page visit (`type` `page-visit`) with `page.url`, `referrer`, `domain`, `fbp`, `fbc`, `fingerprint`, under a visitor id. INFERRED that `visitorId` on the contact is this id.
3. In the same session the visitor submits a form, survey, calendar booking, one or two step order form, or a chat widget after giving contact info. Nothing else records attribution [docs].
4. GHL creates or updates the contact (email needed to match) [docs].
5. If the contact has no First Attribution, the session is written to `attributionSource`. The session is always written to `lastAttributionSource` [docs].
6. `sessionSource` is computed with the order in 1.3. `medium` and `mediumId` are set to the asset that captured the lead [api, docs].
7. The submission is stored with `eventData` and `contactId` (see 1.5) [api].
8. The Source element or `?source=` sets `contact.source` separately [docs].

Rules: the submit must happen on the landing URL that carried the UTMs. Navigating to another page first can lose them. Use an on-page or pop-up form [docs]. INFERRED for our build: put the sign up form on the exact page the ad points to, or carry params forward ourselves.

### 3.2 Install external tracking [docs]
1. Settings, External Tracking, Copy Script.
2. Paste before `</body>` on every page.
3. Form must be a real `<form>`, inputs need `name` attributes, visible in DOM, include an email field.
4. Submit a test. Check Sites, Forms, Submissions, External Forms.
Not supported: iframe forms, popup widgets without real form elements, widgets that hide inputs. Each form on a page is tracked separately. Workflow filters available: domain, page path, external form name, UTM params. A Page View trigger fires for anonymous visitors too.

### 3.3 Trigger link [docs, api]
1. Create link: name and redirect URL (may be a custom value).
2. Insert the link merge tag `{{trigger_link.<id>}}` in the message, never the raw custom value, or the click does not fire.
3. Contact clicks, GHL redirects through the branded API domain, logs the click on the contact activity.
4. A workflow with Trigger Link Clicked filtered to that link runs its actions.
Changing the custom value later does not change links already sent [docs].

### 3.4 Meta ad tracking setup [docs]
1. Ads Manager, ad, Tracking, Build a URL parameter.
2. Campaign Source `fb_ad`, Medium `{{adset.name}}`, Name `{{campaign.name}}`, Content `{{ad.name}}`.
3. Add param `campaign_id` = `{{campaign.id}}`. Apply.
4. Keep campaign, ad set and ad names unique and never rename them. No special characters or emoji.
5. Test with live links. Previews carry no UTMs.

### 3.5 Facebook CAPI from a workflow [docs]
1. Automation, Workflows, new workflow, add trigger.
2. Funnel Event triggers: Form Submitted, Survey Submitted, Customer Booked Appointment, Order Form Submission. Lead Event triggers: Facebook Lead Form Submission, Pipeline Stage Change, also Contact Tag Added, Opportunity Status Changed, Contact Changed.
3. Add action Facebook Conversion API, pick Event Type and connection, fill Access Token and Pixel ID if manual.
4. Publish, then test with a real action, not Test Workflow.
5. For Funnel Events GHL sends an event id so Meta can dedupe with the browser pixel. INFERRED that this is `fbEventId`.
6. Debug in Meta Events Manager Diagnostics, check the domain allow list.
The trigger does not create attribution. The contact needs fbclid or fbc already. For pipeline triggers the FBCLID must already be in the CRM and passed through Custom Mapping. `{{Order.Amount}}` works with Order Submitted, not Order Form Submission.
Browser pixel standard events supported by GHL funnels: PageView, ViewContent, InitiateCheckout, AddPaymentInfo, Purchase [docs].

### 3.6 Attribution reporting [docs]
1. Dashboard, Edit, add or edit a Contact or Opportunity widget.
2. Conditions, Add Filter, Attribution, First or Latest.
3. +AND in the same group, child field, operator, value.
4. Group by Session Source or Medium, or Table plus Select Columns.
5. Save, click the widget, Export for row level data.
Keep attribution in one filter group. OR groups remove Session Source and Medium from grouping.

## 4. API operations involved (all read unless marked)

| operationId | Method and path | Scope |
|---|---|---|
| get-contact | GET /contacts/{contactId} | contacts.readonly |
| search-contacts-advanced | POST /contacts/search (read, body) | contacts.readonly |
| get-contacts | GET /contacts/ | contacts.readonly |
| get-opportunity | GET /opportunities/{id} | opportunities.readonly |
| search-opportunity | GET /opportunities/search (`campaignId` filter) | opportunities.readonly |
| get-forms-submissions | GET /forms/submissions | forms.readonly (INFERRED name) |
| get-surveys-submissions | GET /surveys/submissions | surveys.readonly (INFERRED name) |
| get-links | GET /links/ | links.readonly |
| search-trigger-links | GET /links/search (`query`, `limit` default 20, `skip`) | links.readonly |
| get-link-by-id | GET /links/id/{linkId} | links.readonly |
| create-link / update-link / delete-link | POST /links/, PUT and DELETE /links/{linkId} | write, not used |
| fb-get-reporting | GET /ad-publishing/facebook/reporting | adPublishing.readonly |
| fb-get-reporting-list | GET /ad-publishing/facebook/reporting/list | adPublishing.readonly |
| fb-get-campaign-reporting | GET /ad-publishing/facebook/reporting/campaign/{campaignId} | adPublishing.readonly |
| fb-get-pixels | GET /ad-publishing/facebook/pixels | adPublishing.readonly |
| fb-get-integration | GET /ad-publishing/facebook/integration | adPublishing.readonly |
| fb-get-page-lead-forms / fb-get-lead-form | GET /ad-publishing/facebook/page/{pageId}/forms, /lead-form/{leadFormId} | adPublishing.readonly |
| google-get-reporting, google-get-conversions, google-get-conversion-goals | GET /ad-publishing/google/... | adPublishing.readonly |
| li-get-ad-analytics, li-get-reporting-list | GET /ad-publishing/linkedin/... | adPublishing.readonly |

Not in the public API [api]: writing `attributionSource` on create or upsert (`CreateContactDto`, `UpsertContactDto` only take `source`), sending a CAPI event, reading trigger link click counts, reading the external tracking id, reading page-visit events directly. INFERRED: an app that pushes leads into GHL by API will show Session Source `Third-Party` and no UTMs unless the lead comes through a GHL form, survey, calendar, order form, chat widget or the external tracking script.

## 5. Limits and gotchas

1. First Attribution never changes. Latest changes on every recorded interaction [docs].
2. Only forms, surveys, calendars, order forms, chat widget (after contact info), FB lead forms and click-to-call inbound calls set attribution. Number pool direct calls are not tracked. Other entry points leave First Attribution empty [docs].
3. UTMs are lost if the visitor changes page before submitting [docs].
4. UTM matching is case sensitive. Do not add custom UTMs to GHL's Meta and Google templates [docs].
5. Google keywords can show `Unknown (SSL)` [docs].
6. Meta names must be unique and never renamed [docs].
7. External script ignores iframe forms and needs an email field to match [docs].
8. Trigger links work only in SMS, email, GMB and FB/IG/WhatsApp DMs. One API domain across all sub-accounts [docs].
9. Trigger link search defaults to 20 results per page [api]. Google conversions page max 100 [api].
10. Facebook reporting totals sum ratio metrics, and two cost fields always read 0 [api].
11. Public `AttributionSource` spec lacks `sessionSource`, `utmCampaign` (first touch), `utmKeyword`, `utmMatchType`, `adId`, `adGroupId`, `clickId` that merge fields expose [api vs docs]. Expect more keys in real responses. Verify with one read-only `get-contact` call in a non-AIFS sub-account.
12. CAPI events need existing fbclid or fbc on the contact. A successful run does not guarantee Meta attributes it [docs].

## 6. Open items

1. No [ui] verification. All screens are from docs.
2. Whether opportunities store their own attribution copy. Public spec says no.
3. Exact JSON returned for `attributionSource` on a live contact, and whether `visitorId` equals the external tracking visitor id.
4. Exact CAPI user data fields sent (email, phone, ip, user agent hashing).

## Sources
- GHL OpenAPI: github.com/GoHighLevel/highlevel-api-docs apps/contacts.json, opportunities.json, links.json, forms.json, surveys.json, ad-manager.json
- GHL MCP describe_operation: get-contact, get-opportunity, search-trigger-links, fb-get-reporting, google-get-conversions
- https://help.gohighlevel.com/support/solutions/articles/48001219997-understanding-attribution-source
- https://help.gohighlevel.com/support/solutions/articles/48001078171-list-of-merge-fields
- https://help.gohighlevel.com/support/solutions/articles/155000002549-how-to-add-attribution-and-utm-parameters-as-filters-on-custom-widgets
- https://help.gohighlevel.com/support/solutions/articles/155000006092-tracking-external-forms-with-gohighlevel
- https://help.gohighlevel.com/support/solutions/articles/48000981404-trigger-links-overview
- https://help.gohighlevel.com/support/solutions/articles/155000003263-workflow-trigger-trigger-link-clicked
- https://help.gohighlevel.com/support/solutions/articles/48001185099-facebook-conversions-api-trigger-in-workflows
- https://help.gohighlevel.com/support/solutions/articles/48001204042-how-to-set-up-facebook-ad-reporting
- https://help.gohighlevel.com/support/solutions/articles/155000001506-source-field-in-forms-and-surveys
- https://help.gohighlevel.com/support/solutions/articles/155000009837-meta-pixel-tracking-for-highlevel-funnels-and-websites
