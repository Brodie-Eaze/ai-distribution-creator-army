# GoHighLevel: Funnels and Websites builder (reverse engineering notes)

Lane: funnels and websites builder. Research date 12 Dec 2026.
Method: GHL MCP read-only calls (describe_operation, getFunnels with type filters) plus the public API spec (GoHighLevel/highlevel-api-docs, apps/funnels.json) and help.gohighlevel.com articles. Nothing was created, edited, saved or published. No contact data was opened.

Tags: [api] = seen in the MCP registry or API spec. [docs] = stated in a help.gohighlevel.com article. [ui] = seen live in the app (none this pass, see Gaps). INFERRED = my reasoning, not stated by a source.

Probe note [api]: getFunnels returned `count: 0` with an empty `funnels` array for four non-AIFS client sub-accounts (type funnel and type website). Object shapes below therefore come from the spec examples, not live records. The MCP registry warns that an unfiltered getFunnels call (no `type`) currently fails upstream, so always pass `type`.

---

## 1. Data model

### 1.1 Entity tree

```
Location (sub-account)
 ├── Domain (Settings > Domains & URL Redirects)           [docs]
 │     ├── default page, default 404/error page            [docs]
 │     └── Redirect {domain, path, target, action}         [api]
 └── Funnel  (type = funnel | website | others INFERRED)   [api]
       ├── settings: domainId, faviconUrl, trackingCodeHead, trackingCodeBody,
       │             globalSectionsPath/Url/Version, orderFormVersion, isStoreActive   [api]
       └── Step[] (ordered by sequence)                     [api]
             ├── url (path), type, products[]               [api]
             └── pages[]  (control page + split-test variation)  [api ids] [docs control/variation]
                   └── page content: Section > Row > Column > Element  [docs]
```

### 1.2 Funnel object [api] (example fields in FunnelListResponseDTO; spec types them only by example)

| Field | Notes |
|---|---|
| `_id` | funnel id |
| `locationId` | owning sub-account |
| `name` | display name |
| `type` | list filter value; `funnel` and `website` both accepted by the API [api]. Other values (webinar, store, blog) INFERRED from the domain screen listing "Funnel/Website/Store/Blog/Webinar" [docs] |
| `domainId` | linked domain |
| `url` | base path |
| `steps[]` | see 1.3 |
| `faviconUrl` | site favicon |
| `trackingCodeHead`, `trackingCodeBody` | funnel-wide scripts |
| `globalSectionsPath`, `globalSectionsUrl`, `globalSectionVersion` | storage pointer and version for global sections (INFERRED: JSON blob in object storage) |
| `orderFormVersion` | which order form generation the funnel uses (old vs redesigned element, see 5.4) INFERRED |
| `isStoreActive` | store mode flag |
| `originId` | id of the template or funnel it was cloned from (INFERRED from name) |
| `deleted` | soft delete flag |
| `dateAdded`, `dateUpdated`, `updatedAt` | timestamps |

List query params [api]: `locationId` (required), `type`, `category`, `name`, `parentId` (INFERRED folder), `offset`, `limit` (all strings). Response: `{ funnels, count, traceId }`.

### 1.3 Step object [api] (example fields)

`id`, `name`, `originId`, `pages[]` (page ids), `products[]`, `sequence`, `type`, `url`.

- Products belong to the step, not to an individual order form; changing step products affects every order form on that step [docs].
- One upsell product per step; multi-offer sequences are built by chaining steps [docs].
- `pages[]` being an array is how split tests are stored: control plus variation pages share one step URL [api shape] [docs behaviour]. INFERRED: traffic weights live on the step or page record, not exposed in the public API.

### 1.4 Page object [api] (FunnelPageResponseDTO)

`_id`, `locationId`, `funnelId`, `stepId`, `name`, `deleted` (typed string, example `false`), `updatedAt`.
Page body (sections, rows, columns, elements, styles) is NOT returned by any public endpoint [api]. INFERRED: stored as a JSON document in object storage, same pattern as `globalSectionsUrl`.

### 1.5 Redirect object [api] (RedirectResponseDTO)

`id`, `locationId`, `domain`, `path`, `pathLowercase`, `type`, `target`, `action`.
`action` enum: `funnel`, `website`, `url`, `all`. `pathLowercase` implies paths are matched case-insensitively (INFERRED).

### 1.6 Page content model [docs]

- Hierarchy: Section > Row > Column > Element.
- Dropping an element on a blank canvas auto-creates the Section, Row and Column around it.
- Columns can be added to a row from the row hover control; columns reorder only within the same row; reorder changes mobile stacking.
- Only layout containers nest; Sections and Rows stay single level ("Nested layouts" article).
- Sections, rows and columns support entrance animations.
- Saved Sections, Global Sections and Universal Elements are reusable blocks. Global and Universal Sections always sync their latest saved version, and have no version history of their own.

### 1.7 Versioning model [docs]

- Auto-save creates a version every 10 minutes, only when something changed.
- Up to 50 versions per item (auto plus manual); oldest dropped first.
- Restoring a page does not roll back global or universal sections.
- Audit logs exist for funnels, websites, webinars and stores (article 155000005439). Fields not captured this pass.
- Snapshot version history is audit only, no restore.

---

## 2. Screens and fields

Paths are from docs. Exact field order and any field not listed is unverified (no live UI pass).

### 2.1 Sites > Funnels (list) [docs]
- Funnel List, search, New Funnel button.
- Row menu (three dots) includes Share, which produces a share link carrying the funnel id [docs].
- INFERRED: folders (matches `parentId` query param), Websites is a sibling list under Sites.

### 2.2 New Funnel dialog [docs]
Options: From Blank, Funnel AI, From Template.
- From Template opens the Template Library: search, filter, sort, preview, Continue.

### 2.3 Funnel detail [docs]
Tabs named in docs: Steps (step list, Create Variation per step), Stats, Products (per step), Settings.
- Step add form fields: Page Name, URL Path / Slug [docs]. Path must be unique per domain or GHL appends random digits [docs].

### 2.4 Funnel or website Settings [docs]
- Domain (select linked domain)
- Favicon (square, at least 32x32 recommended)
- Head tracking code, Body tracking code (runs on every step)
- INFERRED also present: SEO meta defaults, chat widget, cookie consent. Not verified.

### 2.5 Page builder (Funnel Editor) [docs]
- Pages drawer: Pages list, Search, Add New Page, drag handle to reorder.
- Page selector popover in the secondary action bar with inline Add New Page form.
- Add Elements panel. Element names confirmed in docs: Navigation Menu, Order Form, Form (native), Sell Products (inside form), Button, Order Confirmation / Order Summary, Custom Code, Product Collection.
- Element settings confirmed in docs: Button action list includes Go to Next Step and Upsell Product ("One click up/down sell product"); Form Button Actions includes Go to Next Step.
- Page level Tracking Code: Header Tracking and Footer Tracking (code icon in builder).
- Version history: clock icon top right, pick version, Restore Version, Publish.
- INFERRED: device toggles (desktop, tablet, mobile), Preview, Save and Publish buttons in top bar. Docs reference mobile and tablet checks but not the control labels.

### 2.6 Settings > Domains & URL Redirects [docs]
- + Connect a domain, choose Funnel/Website/Store/Blog/Webinar, Connect, Domain URL field.
- Continue (Domain Connect automatic) or Add record manually.
- After verify: pick Funnel or Website, pick landing page, Link Domain.
- Manage: Default Page, Default 404/Error Page, Connected Products, Edit, Delete. "Action Required" reminder.
- Redirects list (API backed, see section 4).

### 2.7 Stats tab [docs]
Columns per page: Views (All / Uniques), Opt-ins (Count / Rate), Sales (Count / Rate / Value), Earnings per Page View. Date range dropdown top right. Split tests: click the page, expand dropdown for Control vs Variation.
Definitions: opt-in rate uses unique views; earnings per view uses all views; sales rate = products sold x 100 / unique views. Opt-ins include form or survey submit, product purchase, calendar booking.
No reset stats option documented.
Sites > Analytics is a separate cross-site dashboard, default range Last 14 days.

---

## 3. Workflows (numbered)

### 3.1 Build a funnel from a template [docs]
1. Sites > Funnels > New Funnel.
2. From Template > Continue.
3. Template Library: search, filter, sort, preview.
4. Continue. Funnel is created (INFERRED: `originId` points at the template).
5. Edit steps in the Funnel Editor, Save.

### 3.2 Build from blank [docs + INFERRED]
1. Sites > Funnels > New Funnel > From Blank, name it.
2. Add step: Page Name plus URL Path / Slug.
3. Edit the step page: add Section, Row, Column, Element (or drop an element and let auto-layout wrap it).
4. Configure element settings (form, buttons, order form).
5. Save, then Publish (publish label INFERRED from version history article).

### 3.3 Connect a custom domain and launch [docs]
1. Settings > Domains & URL Redirects > + Connect a domain.
2. Choose Funnel/Website, enter Domain URL.
3. DNS: root `A @ 162.159.140.166`; subdomain `CNAME <sub> sites.ludicrous.cloud` (or `A <sub> 162.159.140.166`). Never both A and CNAME on one host. Cloudflare must be DNS only, not proxied.
4. Verify Records (propagation up to 24h).
5. Link Domain: select funnel and landing page.
6. Manage: set Default Page and Default 404/Error Page.
7. SSL is issued automatically within minutes.
8. In the funnel Settings, choose the domain. Steps now resolve at `domain/<step path>`.

### 3.4 Split test a step [docs]
Precondition: funnel has a domain.
1. Open funnel, choose the step, Create Variation.
2. Choose one of three variation options (names not in docs; INFERRED: blank, duplicate control, from template).
3. Set traffic slider Control vs Variation percentage.
4. Start Split Test, confirm Apply.
5. Visitors hit the step URL and are redirected by cookie to the control or variation dedicated path (each path editable via gear icon).
6. Read results in Stats, per page dropdown.
7. Ending a test or declaring a winner: not documented. INFERRED: move slider to 100 percent or delete the variation.
Caveats: assignment is cookie based (test in incognito); path redirect can trip Google or Meta ad policy, so docs suggest testing a later step.

### 3.5 Tracking and pixels [docs]
1. Site wide: funnel Settings > Head tracking code (base pixel, analytics).
2. Single step: builder code icon > Header Tracking, Save.
3. Meta Conversions API: Automation > Workflows > trigger (Form Submitted, Customer Booked Appointment, Survey Submitted, Order Form Submission) with filter, action Facebook Conversion API, Event Type = Funnel Event, Access Token, Pixel ID (dataset id). Optional custom mapping for FBCLID and Facebook Lead ID.

### 3.6 Embed forms and surveys [docs]
1. Native: add Form element in the builder and pick a form (Form Picker), or build a new one in the Form Builder (Add Form, edit, Save).
2. External or iframe: Form Builder > Integrate tab (top right) > copy embed code; quizzes give an iframe code.
3. Paste into a Custom Code element on the page (docs show this for chat widget; for forms it is INFERRED).
4. Embed codes are static; editing the form layout needs a fresh code. Iframe-embedded forms are not picked up by external form tracking.

### 3.7 Sell with order forms and upsells [docs]
1. Add products to the step (Products tab).
2. Add the Order Form element, Customize order form: edit, duplicate, reorder, remove product rows. Layouts: One-step, Two-step, Split. Redesigned element may need Agency Settings > Labs.
3. Or: native Form element + Sell Products element + Add Product; Form Button Action = Go to Next Step.
4. Upsell step: Button with action Upsell Product, choose product. One upsell per step; chain steps for more.
5. Final step: Order Confirmation / Order Summary element.
Rules: upsells only work in V2 funnels, not V1 funnels or websites; keep upsell steps on the same domain; tracked inventory must have stock.

### 3.8 Versioning and rollback [docs]
1. Builder clock icon > Version History.
2. Select version > Restore Version > Publish.
3. Global and universal sections are not rolled back.

### 3.9 Share or copy a funnel [docs]
1. Funnel list row menu > Share: link with funnel id (can be white labelled on a custom domain).
2. Whole account copy: Snapshots (include funnels and websites).
3. ClickFunnels import exists (article 48000980322), steps not captured.

### 3.10 Redirects [api + docs]
1. List: GET `/funnels/lookup/redirect/list`.
2. Create: domain, path, target, action (funnel, website, url, all).
3. Update: target, action. Delete by id.

---

## 4. API operations (LeadConnector v2, base `https://services.leadconnectorhq.com`, header `Version: 2021-07-28`) [api]

| Operation id | Method and path | Kind | Scope | Params |
|---|---|---|---|---|
| getFunnels | GET `/funnels/funnel/list` | read | funnels/funnel.readonly | locationId, type, category, name, parentId, offset, limit |
| getPagesByFunnelId | GET `/funnels/page` | read | funnels/page.readonly | locationId, funnelId, limit (req), offset (req), name |
| getPagesCountByFunnelId | GET `/funnels/page/count` | read | funnels/page.readonly INFERRED | locationId, funnelId, name |
| fetch-redirects-list | GET `/funnels/lookup/redirect/list` | read | funnels/redirect.readonly | locationId, limit, offset, search |
| create-redirect | POST `/funnels/lookup/redirect` | write | funnels/redirect.write | body: locationId, domain, path, target, action |
| update-redirect-by-id | PATCH `/funnels/lookup/redirect/{id}` | write | funnels/redirect.write | body: target, action, locationId |
| delete-redirect-by-id | DELETE `/funnels/lookup/redirect/{id}` | delete | funnels/redirect.write | query: locationId |

Adjacent read operations in the same MCP registry [api]: get-forms, get-forms-submissions, get-surveys, get-surveys-submissions, list-orders, products list, fb-get-pixels (ad publishing).

Not in the public API [api, by absence across all 7 funnel ops]: create or clone funnel, add step, read or write page content, publish, split test config, stats, tracking code write, domain connect, version history. All of those are UI only. INFERRED: the app uses private backend endpoints for them; a rebuild cannot sync page content through the public API.

---

## 5. Limits and gotchas

| Limit | Source |
|---|---|
| 50 versions per item, auto-save every 10 min when changed | [docs] |
| Step path must be unique per domain or random digits are appended | [docs] |
| Split test needs a domain on the funnel; cookie based assignment | [docs] |
| One upsell product per step; upsell only in V2 funnels | [docs] |
| Step products shared by all order forms on the step | [docs] |
| Redesigned order form may be behind Agency Settings > Labs | [docs] |
| DNS up to 24h; no A plus CNAME on one host; Cloudflare DNS only | [docs] |
| Same domain allowed in multiple sub-accounts of one agency; one hostname cannot point to two platforms | [docs] |
| No documented domain count limit per sub-account | [docs] |
| No stats reset documented | [docs] |
| Unfiltered getFunnels fails upstream; pass `type` | [api] |
| Page `deleted` typed as string in spec | [api] |

---

## 6. Build implications for a clone (INFERRED)

- Minimum schema: Funnel (type, domainId, head/body code, favicon, global sections ref), Step (sequence, path, products[]), Page (stepId, variant weight, JSON content tree, version list capped at 50), Domain (default page, 404 page), Redirect (domain, path, target, action).
- Content tree: Section > Row > Column > Element JSON with per node style and per device overrides.
- Split routing at the edge: cookie bucket on step path, 302 to variant path.
- Stats: event table keyed by page id with view (all, unique), opt-in, sale (value) events; derived rates as in 2.7.

---

## 7. Gaps

- No live UI pass (Chrome not used): exact labels for builder top bar, element list, element settings panels, the three variation options, end-test control and funnel Settings fields remain unverified.
- All sampled sub-accounts had zero funnels, so live object shapes, step `type` values and `category` values are unconfirmed.

## Sources
- GHL MCP registry (getFunnels, getPagesByFunnelId, create-redirect descriptions)
- https://raw.githubusercontent.com/GoHighLevel/highlevel-api-docs/main/apps/funnels.json
- https://help.gohighlevel.com/support/solutions/articles/155000008367-create-pages-in-the-page-builder
- https://help.gohighlevel.com/support/solutions/articles/155000005057-how-top-launch-a-highlevel-funnel
- https://help.gohighlevel.com/support/solutions/articles/48001230918-split-testing-in-funnels
- https://help.gohighlevel.com/support/solutions/articles/48001153720-how-to-set-up-root-domain-subdomain-for-your-funnels-websites-
- https://help.gohighlevel.com/support/solutions/articles/48001190447-funnel-statistics
- https://help.gohighlevel.com/support/solutions/articles/155000005698-guide-funnel-website-stats-definitions
- https://help.gohighlevel.com/support/solutions/articles/155000004965-auto-save-and-version-history-for-funnels-websites-and-more-
- https://help.gohighlevel.com/support/solutions/articles/48000980311-add-tracking-code-script-to-funnels-and-websites
- https://help.gohighlevel.com/support/solutions/articles/48001236281-how-to-set-up-a-funnel-event-pixel-for-facebook-conversion-api-
- https://help.gohighlevel.com/support/solutions/articles/155000009109-how-to-set-up-and-customize-the-new-order-form-in-highlevel
- https://help.gohighlevel.com/support/solutions/articles/155000006914-how-to-use-order-upsell-in-forms
- https://help.gohighlevel.com/support/solutions/articles/155000005796-drag-and-drop-with-auto-hierarchical-layout-in-funnel-website-builder
- https://help.gohighlevel.com/support/solutions/articles/155000005794-nested-layouts-in-funnel-and-website-builder
- https://help.gohighlevel.com/support/solutions/articles/155000004524-embedding-highlevel-forms-on-non-highlevel-websites
- https://help.gohighlevel.com/support/solutions/articles/155000006179-whitelabel-funnel-sharing-step-by-step-guide
