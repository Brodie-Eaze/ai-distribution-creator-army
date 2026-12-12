# GHL Custom Values, reverse engineered

Research date 12 Dec 2026. Read only. Nothing was created, edited or saved in GHL.

Tags: [ui] seen in the logged-in app. [api] GHL public API via the GHL MCP. [docs] help.gohighlevel.com or ideas.gohighlevel.com. INFERRED means a conclusion drawn from the evidence, not stated anywhere.

Sample location: AES-PT Legends (`<GHL_LOCATION_ID>`), a non-AIFS sub-account. Two more AES sub-accounts were checked and returned the same shape. No contact data was read.

## 1. What a custom value is

A custom value is a key and value pair that belongs to one sub-account. The sub-account is the location in the API. You define it once and reference the key anywhere. When you change the value, every place that uses the key shows the new value. [docs]

Custom values are different from custom fields. Custom fields hold data for each contact or opportunity, like `{{contact.x}}`. Custom values hold one shared value for the whole location, like `{{custom_values.x}}`. GHL says to use custom values for reusable information that stays the same. [docs]

## 2. Data model

Real API response from `GET /locations/{locationId}/customValues` [api]:

```json
{
  "customValues": [
    {
      "id": "uHQiycFnVGuNeXigck9X",
      "name": "Affiliate",
      "fieldKey": "{{ custom_values.affiliate }}",
      "locationId": "<GHL_LOCATION_ID>",
      "documentType": "field"
    },
    {
      "id": "5Uoci00DeaZiicQjXUi9",
      "name": "Salesforce Account Type",
      "fieldKey": "{{ custom_values.salesforce_account_type }}",
      "locationId": "<GHL_LOCATION_ID>",
      "documentType": "field"
    }
  ]
}
```

| Field | Notes |
|---|---|
| `id` | 20-character Firestore-style id. [api] |
| `name` | Display name, free text. It can be renamed. [api] [docs] |
| `fieldKey` | The API returns it with spaces inside the braces: `{{ custom_values.affiliate }}`. The UI shows it without spaces: `{{custom_values.affiliate}}`. Both forms resolve. [api] [ui] The claim that both resolve is INFERRED from the API and UI disagreeing on spacing. |
| `value` | String. The field is left out of the response when it is empty. These sub-accounts have no value set, so `value` is missing. [api] |
| `locationId` | The owning sub-account. Every custom value belongs to one location. Nothing is shared at agency level. [api] [docs] |
| `documentType` | `"field"` on every record. INFERRED: values and folders share one collection, and folders carry a different `documentType` such as `"folder"`. The public API does not show folders. |
| folder | Optional. A value belongs to at most one folder, and folders cannot be nested. [docs] The public response does not include a folder reference. INFERRED: the internal API carries something like `parentId`. |

The write body is just `{ "name": string, "value": string }`. Both are required on create and on update. The update op is `PUT`, and it replaces the whole record, so you must resend the name. [api]

Value types: the API takes a plain string only. In emails, a value that holds a color such as `#1a2b3c` works in the Background, Body and Button color pickers. [docs] There is no type field. "Color" just means the string happens to be a color. INFERRED.

## 3. How the key is made

- The key comes from the name on create. Lowercase it, change spaces to `_`, then prefix `custom_values.`. "My Custom Value" becomes `{{custom_values.my_custom_value}}`. [docs] Confirmed by "Salesforce Account Type" becoming `salesforce_account_type`. [api]
- The key is frozen at creation. Renaming the value does not change its key. [docs] So a key can drift from its name over time.
- INFERRED: special characters are stripped or turned into `_`, and two values with the same name get a deduplicated key. This is not documented and was not tested, because testing would need a write.
- Keys are case-sensitive in use. Insert them with the picker. [docs]

## 4. Settings screen [ui]

Path: Sub-account, then Settings, then Other Settings, then Custom Values. URL: `/v2/location/{locationId}/settings/custom_values`. The analytics page name is `custom-values-settings-v2`.

What the screen shows:
- Title "Custom values", with the subtitle "Add, edit and delete your custom values."
- Buttons at top right: **Add folder** and **Add custom value**.
- Tabs: **All values** and **Folders**.
- A **Search values** box that filters the list as you type. [docs]
- Table columns: **Name**, **Folder**, **Key**, **Value**. The Key column shows `{{custom_values.key}}`, ready to copy.
- Pagination with rows per page, default 20.

The add and edit dialog has Name, Value and Folder, where Folder is optional. The edit dialog can change all three, but the key stays the same. [docs]

Row menu (three dots): Move to folder, Edit, Delete. Delete asks for confirmation. [docs]

Folder menu: Rename, Delete. Delete asks for confirmation. [docs]

Bulk actions: tick the checkboxes and a Bulk Actions button appears. It offers Unselect all, Bulk move to folder and Bulk delete. [docs] **There is no bulk edit of values.** You cannot import from CSV and you cannot edit cells inline. Each value change goes through its own dialog. [docs] The ideas board has open requests for bulk create and upload.

## 5. Where custom values can be used

| Surface | Supported | Source |
|---|---|---|
| Funnel and website pages (text, headings, buttons) | Yes | [docs] |
| Email campaigns and templates (body, subject, sender, color settings) | Yes | [docs] |
| Conversations (SMS, email, other channels) | Yes. The picker varies by channel. | [docs] |
| Workflow actions, messages, notifications | Yes. Type `/` in a field to insert one. An outdated or deleted key shows red. | [docs] |
| Calendars, Services, Rentals (title, notifications, booking details) | Yes. Shipped as a changelog item. The help article was updated 15 Jun 2026. | [docs] |
| Social Planner posts | Yes | [docs] |
| Ad Manager ad copy, managed agent instructions, dashboards and custom reports | Yes. Each has its own help article. | [docs] |
| Trigger links | Not documented. INFERRED: the target URL field takes merge fields, so a key would resolve when the message renders. Not verified. | INFERRED |
| Button and link URLs and query strings on funnels | Not documented. INFERRED: works when typed as text into the URL field. Help warns that a custom value inside a hyperlinked text element can break rendering. | [docs] + INFERRED |
| Forms | Not documented as a default value source. Forms pre-fill from URL params that match field keys, which is a separate mechanism. | [docs] |

## 6. When a key is resolved

- In messages (email, SMS, workflow actions), keys are replaced when the message is sent. A value changed today shows up in the next send. Messages already sent do not change. [docs]
- Funnel and website pages: GHL says that updating a custom value changes it everywhere it is referenced. [docs] INFERRED: location-level custom values are filled in by the server when the page is served, so a live page shows the new value without a republish. There is no documented republish step, and the troubleshooting FAQ does not list republishing as a fix for custom values. A write would be needed to test this directly, so it was not tested.
- Contact merge fields on funnel pages work differently. They fill in on the page from browser local storage and URL params, using form submissions on the same funnel. A contact field updated by a backend automation will not appear on the page. [docs] Do not confuse this with custom values.
- A key with no data usually renders as blank. The exact behavior varies by feature. [docs]
- Escaping: nothing is documented. The help FAQ says a value containing `\n` can break a page and suggests storing HTML `<br/>` instead. INFERRED: values are dropped in as raw text or HTML with no escaping, so the value itself can carry markup. That is also an injection risk if untrusted people can edit values.

## 7. What a change does

- Edit in settings: all future renders and sends use the new value. This covers the whole sub-account. [docs]
- Workflow action **Update Custom Value**: changes one existing value per action step. The new value can be static or a merge field such as `{{contact.x}}`. It only works in the same sub-account. There is no undo, and it cannot create a value. [docs]
- There is no "custom value changed" workflow trigger. It is an open feature request. [docs]
- Deleting a value that is still in use: help only says to check that it is unused first. In workflows, the reference shows red. INFERRED: everywhere else the key renders blank or shows the raw text.
- There is no version history. The location's Audit Logs probably record changes. INFERRED.

## 8. API operations [api]

| Op | Method and path | Scope |
|---|---|---|
| List | `GET /locations/{locationId}/customValues` | `locations/customValues.readonly` |
| Get one | `GET /locations/{locationId}/customValues/{id}` | `locations/customValues.readonly` |
| Create | `POST /locations/{locationId}/customValues` body `{name, value}` | `locations/customValues.write` |
| Update | `PUT /locations/{locationId}/customValues/{id}` body `{name, value}` | `locations/customValues.write` |
| Delete | `DELETE /locations/{locationId}/customValues/{id}` | `locations/customValues.write` |

The public API has no folder endpoints for custom values. The folder endpoints it does have are for custom fields. It also has no bulk endpoint and no cross-location endpoint. Pushing one change to N sub-accounts means N separate `PUT` calls.

## 9. Limits

No limit on the number of values, value length or folder count is documented. [docs] INFERRED: large text values work, because people store HTML blocks, but nothing is guaranteed.

## 10. Snapshots

- Snapshots carry custom value **names and keys**. Per community and support reports, they do not carry the **values**. [docs, ideas board, no official reply]
- Live evidence: three AES sub-accounts each have the same two custom values, "Affiliate" and "Salesforce Account Type", and every value is empty. [api] INFERRED: these came from one snapshot, which copied the keys but not the values.
- On re-import, the conflict screen lets you override or skip each asset. Reports say only keys are overwritten, never values. [docs]
- Folders in snapshots: reports conflict. Folders were missing in early 2024 and reported as working from October 2024. [docs]
- Result: GHL has no way to "change once, push to every sub-account". Each sub-account holds its own copy.

## 11. What this means for the partner workshop links (INFERRED design)

GHL's model is one store of named values per location, referenced as `{{custom_values.key}}` and resolved when content is rendered or sent. To match it in our portal and go further:

1. A `custom_values` table: `id, scope, key, name, value, folder_id, updated_at, updated_by`. The key is made from the name on create and then frozen. Scope is global, workshop or partner.
2. A workshop is a folder, and its date and time are values in it, for example `{{workshop.tue_0900.date}}`. Any number of workshops works, because each one is just another folder.
3. Partner links keep UTMs and the partner id in the URL. The landing page fills in `{{...}}` on the server for every request, which is GHL's render-time behavior. Editing one value then changes every partner's page at once, with no republish.
4. Resolve with a lookup order of partner, then workshop, then global. This beats GHL, where every sub-account needs its own copy.
5. Escape text values by default and allow raw HTML only on values flagged as HTML. GHL does not escape, as section 6 notes.
6. Write every change to an audit log with old and new values. GHL has no history.

## Sources

- [Custom Values Settings](https://help.gohighlevel.com/support/solutions/articles/155000004705-custom-values-settings)
- [How to use Custom Values](https://help.gohighlevel.com/support/solutions/articles/155000008770-how-to-use-custom-values)
- [Workflow Action: Update Custom Values](https://help.gohighlevel.com/en/support/solutions/articles/155000003353)
- [Using Custom Values in Calendars](https://help.gohighlevel.com/support/solutions/articles/155000007763-using-custom-values-in-calendars)
- [FAQs, troubleshooting funnels and websites](https://help.gohighlevel.com/support/solutions/articles/155000004983-faqs-basic-troubleshooting-funnels-websites-webinars)
- [Ideas: custom value values through snapshot](https://ideas.gohighlevel.com/snapshots/p/custom-values-values-updated-through-snapshot)
- [Ideas: custom value folders in snapshots](https://ideas.gohighlevel.com/snapshots/p/custom-values-folders-not-included-in-snapshots)
- [Ideas: overwrite values in custom values](https://ideas.gohighlevel.com/snapshots/p/overwrite-values-in-custom-values)
- [Ideas: custom value changed trigger](https://ideas.gohighlevel.com/automations/p/new-trigger-custom-value-changed)
- [Ideas: bulk create or upload custom fields and values](https://ideas.gohighlevel.com/bulk-actions/p/bulk-create-or-upload-custom-fieldsvalues)
- [Funnel URL parameters and custom values, third party](https://consultevo.com/gohighlevel-funnel-url-custom-values/)
- [Upgraded Custom Values Interface](https://help.gohighlevel.com/support/solutions/articles/155000006685-upgraded-custom-values-interface), which returned 404 when fetched. Its content comes from the search summary only.
