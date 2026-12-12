# GHL Custom Fields, Custom Values and link parameters

Reverse engineering of how GoHighLevel stores per-record data (custom fields), shared reusable data (custom values), and how URL parameters land in either. Written 12 Dec 2026 for the Creator Army partner workshop links.

Tags: [api] from the GHL MCP operation registry and one live read-only GET, [docs] from help.gohighlevel.com, [3p] from third-party GHL guides, [ui] not captured this pass, INFERRED where marked. Nothing in GHL was created, edited or deleted. No contact records were read.

## 0. The answer to the actual ask

Brodie wants: change a workshop date once in our admin, and every partner's link and page shows the new date.

In GHL that is two different features, and people mix them up:

| Need | GHL feature | Scope | Merge tag |
|---|---|---|---|
| Same value shown everywhere (workshop date, time, Zoom link, title) | **Custom Values** | one per location (sub-account) | `{{ custom_values.workshop_date }}` |
| Value that differs per person (which partner sent them, utm, which workshop they picked) | **Custom Fields** | one per contact or opportunity | `{{contact.partner_id}}` |

"Make one change and it pushes out" is Custom Values. GHL's own help says updating the source Custom Value "updates the information wherever that value is used" [docs]. GHL does not push anything. Pages, emails and workflows hold the tag and resolve it at render or send time. That is the mechanism to copy.

GHL's limit: Custom Values are flat and per location. There is no "custom value per workshop". With 5 to 10 workshops a week, GHL users fake it with numbered values (`workshop_1_date`, `workshop_2_date`). INFERRED: this is why it gets messy in GHL. Our build should improve on it with a Workshop record that owns its own values (section 7).

## 1. Custom Field definition object [api]

Endpoint `GET /locations/{locationId}/customFields?model=contact|opportunity|all`, scope `locations/customFields.readonly`. Live read-only call against one non-AIFS sub-account returned `{ customFields: [...] }`. Real item shape (values replaced with generic ones):

```json
{
  "id": "2J6dsbhMC8j7r8fF4PzN",
  "name": "Who referred you?",
  "model": "contact",
  "fieldKey": "contact.who_referred_you",
  "placeholder": "Type here...",
  "dataType": "TEXT",
  "position": 100,
  "documentType": "field",
  "parentId": "8RQmtjrAnCgsvk5eS58s",
  "locationId": "<location id>",
  "dateAdded": "2025-10-31T20:54:45.742Z",
  "standard": false,
  "scopes": []
}
```

Option fields add `picklistOptions` (array of plain strings). RADIO and CHECKBOX add `optionDisplayType` (`TEXT_ONLY` default) and `isAllowedCustomOption`. FILE_UPLOAD adds `isMultiFileAllowed` and `maxFileLimit` [api, live].

Observations from the live read:
- `parentId` is the folder id. Fields in the same folder share it. Folders are also `documentType` records (INFERRED `documentType: "folder"`; `GET /custom-fields/{id}` is documented as "Get Custom Field / Folder By Id") [api].
- `position` steps by 50 inside a folder (50, 100, 150...) [live]. INFERRED: gaps leave room to reorder without renumbering.
- `model` is fixed at creation. Docs: object type "can't be changed after creation", recreate under the right object [docs].
- `standard: false` for user fields. INFERRED: built-in contact fields return `standard: true` in other views.
- The same label can exist on both models with different keys (`contact.loan_program_type` and `opportunity.loan_program_type`) [live].

## 2. Field key format [api, live, docs]

- Generated from the name at creation: lowercase, spaces to `_`, punctuation dropped, then prefixed with the model. Live examples: name "Who referred you?" became `contact.who_referred_you`. A name with parentheses and spaces produced double underscores, e.g. `..._consumers_only_` [live].
- Key is NOT regenerated when the name is later edited. Live: field named "Elite Payout Amount" has key `contact.approved_loan_amount` [live]. So the key is the stable id for merge tags, the name is just a label.
- No length cap observed. Live keys run past 120 characters [live].
- Merge tag in content: `{{contact.<key without prefix>}}`, e.g. `{{contact.who_referred_you}}`. Opportunity: `{{opportunity.<key>}}` [docs].
- Custom Value key format is different and comes back already wrapped with spaces: `"fieldKey": "{{ custom_values.affiliate }}"` [live].
- Custom object fields: `custom_object.{objectKey}.{fieldKey}`, e.g. `custom_object.pet.name` (API docs use both `custom_object` and `custom_objects` spellings) [api].
- Tags are case sensitive. GHL says insert them from the picker to get exact spelling [docs].

## 3. Field types

`dataType` enum on `POST /locations/{locationId}/customFields` [api]:

| dataType | UI name [docs] | Value shape on contact write [api] | Extra config |
|---|---|---|---|
| TEXT | Single line / Short text | string | placeholder |
| LARGE_TEXT | Multi line / Long text | string | placeholder |
| NUMERICAL | Number | number | |
| FLOAT | Decimal | number | |
| MONETORY (sic) | Monetary | number, e.g. 100.5 | |
| PHONE | Phone | string | |
| EMAIL | Email (custom objects API) | string | |
| SINGLE_OPTIONS | Dropdown (single) | string, the option label | options |
| MULTIPLE_OPTIONS | Dropdown (multiple) | string[] | options, "50+ options, no practical limit" [docs] |
| RADIO | Radio select | string | options, `optionDisplayType`, `allowCustomOption`, option image or icon |
| CHECKBOX | Checkbox group | string[] | options, `optionDisplayType`, option image |
| DATE | Date picker | string date | optional `dateTimeValidation` |
| TEXTBOX_LIST | Textbox list | object keyed per sub-box (INFERRED) | `textBoxListOptions: [{label, prefillValue}]`, required |
| FILE_UPLOAD | File upload | map of uuid to `{meta:{originalname,mimetype,size,uuid}, url, documentId}` | `acceptedFormat[]`, `isMultipleFile`, `maxNumberOfFiles` |
| SIGNATURE | Signature | INFERRED image url | |
| URL | URL (Labs) | string | `urlValidation.mode` allow_all, allow_only, block plus domain lists |
| TIME, DATE_TIME | Date and time (Labs) | string | `dateTimeValidation.mode` any, future_only, past_only, range; `bufferDays`, `rollingDays`, `rangeMin/Max`, `daysAllowed` 0 to 6, `inputType` date_only, time_only, date_and_time |
| USER | Users (Labs) | user id(s) | `userFieldConfig.multiSelect`, fixed after create; selected users get follower access [docs] |
| RICH_TEXT | Rich text (Labs) | string (HTML, INFERRED) | |

API says URL, USER, TIME, DATE_TIME and RICH_TEXT are "Labs-only for now" [api].

Option editing: deleting an option on a field that records already use keeps the old value on those records, but the option disappears from new selections, filters and workflow conditions. UI shows an affected-record count first [docs].

Write payload for a contact (`PUT /contacts/{id}` or upsert) [api]:

```json
{ "customFields": [
  { "id": "<field id>", "fieldValue": "Partner 014" },
  { "key": "workshop_choice", "fieldValue": "Tue 7pm" },
  { "id": "<checkbox id>", "fieldValue": ["a", "b"] }
] }
```
Pass `id` or `key`. `field_value` is the deprecated spelling.

## 4. Folders [api, docs, live]

- UI: Settings > Custom Fields, pick object, Folders tab, Create folder. Folders render as sections on the record layout [docs].
- Stored as the field's `parentId` [live]. API ops exist: create, rename (`update-custom-field-folder`), delete folder, get by id [api]. The v2 `/custom-fields/` endpoints (custom objects and Company only) make `parentId` required on create [api].
- Custom Values also take a folder [docs].

## 5. Placeholder [api, live]

Plain string on the definition (`"placeholder": "Type here..."`). Used as the input placeholder wherever the field renders (forms, record). Empty string when unset [live]. It is not a default value. There is no default value property on a contact custom field in the API [api].

## 6. How values get in from a link

### 6.1 Forms map to custom fields
A GHL form is a list of fields. Each custom field dropped into the form writes straight to that contact field on submit. Only contact model fields appear in forms and surveys; opportunity fields do not [docs]. Contact is matched by email (or phone) and created or updated [docs, see tracking.md 3.1].

### 6.2 Query string prefill [3p, INFERRED where marked]
- Every form field has a Unique Key, also called Query Key, in its settings panel. On load the form reads `window.location.search` and fills any field whose key equals a param name [3p].
- Standard: `?email=...&phone=...` (no prefix), `first_name` or `contact.first_name` depending on builder version [3p]. Custom: the field key, with or without the `contact.` prefix [3p]. Case sensitive.
- Hidden fields: add the field, tick Hidden. It is still filled from the URL and saved on submit [3p]. This is how `?partner=014&utm_source=ig` lands in contact custom fields.
- Single value selects a matching dropdown, radio or checkbox option. Multi-checkbox via URL is not native [3p].
- Embedded iframe: params on the parent page do not pass through. Put them on the iframe `src`, or copy them with JS [3p]. GHL ideas board has open requests about iframe prefill for forms, so behaviour is uneven [3p].
- Surveys: only first-slide fields show the prefilled value [3p].
- The Unique Key may be locked after save, so a typo means recreate the field [3p, unverified].

### 6.3 UTM attribution is separate from custom fields [docs]
GHL captures `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, plus click ids, automatically into First and Latest Attribution on the contact when the form is submitted on the landing URL. No custom field needed. See tracking.md 1.3 and 3.1. `?source=` is different again: it overrides the hidden Source element and sets Contact Source [docs]. Builders still add hidden utm custom fields when they want the raw values in workflows and smart lists [3p].

## 7. Merge fields and fallbacks [docs]

- Syntax `{{contact.first_name}}`, `{{location.name}}`, `{{contact.phone_raw}}` (digits only), `{{ custom_values.key }}` [docs, live].
- Fallback is NOT typed syntax. There is no `{{contact.first_name | default}}` form. In email editors you click the tag, open Default Text, save, and the tag turns green. Default is stored per occurrence [docs].
- Fallback works in email templates, workflow emails, campaign emails, bulk emails, including subject and preview text [docs]. Not documented for SMS, pages, documents or AI prompts. Elsewhere an empty value renders blank [docs]. The ideas board has open requests for inline fallback syntax, which confirms it does not exist [docs].
- Fallback changes only the rendered output, never the contact record [docs].
- Workflows can change a Custom Value with the Update Custom Value action [docs].

## 8. API operations [api]

Contact and opportunity fields (v1 style, location scoped):
- `GET /locations/{locationId}/customFields?model=` list
- `GET /locations/{locationId}/customFields/{id}` get
- `POST /locations/{locationId}/customFields` create. Body: `name`*, `dataType`*, `placeholder`, `model` (contact default), `position`, `acceptedFormat`, `isMultipleFile`, `maxNumberOfFiles`, `textBoxListOptions`, `urlValidation`, `dateTimeValidation`, `userFieldConfig`, `optionDisplayType`. Note: no options array listed in this body in the registry; INFERRED options are sent as `options` like the v2 endpoint.
- `PUT /locations/{locationId}/customFields/{id}` update, `DELETE` same path.
- Scopes `locations/customFields.readonly` and `.write`.

Custom objects and Company (v2):
- `GET /custom-fields/object-key/{objectKey}` returns `{fields, folders}`
- `GET /custom-fields/{id}` field or folder
- `POST /custom-fields/` body: `name`, `description`, `placeholder`, `showInForms`*, `options[{key,label,url}]`, `acceptedFormats`, `dataType`*, `fieldKey`*, `objectKey`*, `maxFileLimit`, `allowCustomOption`, `parentId`*
- folder create, rename, delete

Custom Values:
- `GET /locations/{locationId}/customValues` returns `{customValues:[{id,name,fieldKey,locationId,documentType,value}]}` [live]
- create, update, delete also exist (`create-custom-value` seen) [api]

Values on records: `customFields[]` on contact create, update, upsert and on opportunity update [api].

## 9. Limits [docs, api]

- No published cap on contact or opportunity custom fields per location. Not found in docs or API spec.
- Custom objects: 10 per location on all plans, 10 unique fields per object [docs].
- Dropdown multiple: 50+ options, "no practical limit" [docs].
- `model` and USER `multiSelect` fixed after create [docs, api].
- Custom Values: no documented count or length limit [docs].
- API rate limits: not checked in this pass.

## 10. What to build (spec for our portal)

Copy the GHL concepts, fix the per-location flatness:

1. **Workshop** record with any number of instances. Each owns a key/value bag of "workshop values": `title`, `date`, `start_time`, `timezone`, `zoom_url`, `replay_url`, etc. Typed like GHL fields: TEXT, LARGE_TEXT, DATE, DATE_TIME, URL, NUMBER, SINGLE_OPTIONS. This is GHL Custom Values, scoped per workshop instead of per location.
2. **Field definitions** live once (name, key generated from name and then frozen, type, placeholder, options, folder, position stepping 50). Same rules as section 2.
3. **Partner link** = `partner_id` + `workshop_id` + tracking params. The URL carries ids only, never the date. The page resolves `{{workshop.date}}` at render time, so editing the workshop changes every partner link instantly with no re-send. This is the GHL "tag resolves at render" model.
4. **Registrant custom fields**: hidden inputs keyed exactly to the query param names (`partner`, `workshop`, `utm_source`, `utm_medium`, `utm_campaign`, `utm_term`, `utm_content`, `fbclid`, `gclid`) are written onto the registration, like GHL hidden fields. Record first and latest touch like GHL attribution.
5. **Merge tags with fallback**: support `{{workshop.date}}` everywhere (pages, emails, SMS) and add a typed fallback `{{workshop.date | "TBC"}}`. GHL lacks the typed form, so this is our improvement. Keep fallbacks render-only.
6. **Recurring dates**: workshops repeat weekly. Store the date on the instance, never baked into copy. INFERRED: a "next session" resolver per workshop series would stop weekly hand edits entirely.
7. If we sync to GHL: push registrants via `upsert-contact` with `customFields[{key, fieldValue}]`, and mirror workshop values into GHL Custom Values only if GHL emails need them.

## Sources
- help.gohighlevel.com 48001161579 (custom fields), 155000008806 (expanded field types), 155000008770 (custom values), 155000008467 (merge fields and email fallbacks), 155000001506 (source field)
- GHL MCP registry: get-custom-fields, locations.create-custom-field, custom-fields.create-custom-field, get-custom-fields-by-object-key, get-custom-values, update-contact; live GET of customFields and customValues on one AES sub-account
- [3p] ghlexperts.com prefill guide, consultevo.com URL parameters guide, sourceloop.ai lead source guide, ideas.gohighlevel.com feature requests
- Not done this pass: [ui] Chrome walk of Settings > Custom Fields and the form builder field panel, [bundle] rea pass on the form widget JS to confirm the exact query key matching code.
