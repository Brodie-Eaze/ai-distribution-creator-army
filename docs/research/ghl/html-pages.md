# GoHighLevel: bringing your own HTML into funnels and websites

Lane: Custom Code element, full page custom code, head and footer tracking code, page import, forms inside custom HTML, custom values and URL parameters inside custom HTML, split testing, versions, asset hosting, script sandboxing, and what breaks. Ends with what this means for our system, where the team builds landing pages in HTML and runs variations.

Research date 12 Dec 2026. Read only. Nothing in GHL was created, saved, edited, imported or published. No contact data was read. No AIFS or AI Distribution asset was opened. GHL MCP was used for `search_operations` and `describe_operation` only (no `execute_operation`).

Tags: [docs] help.gohighlevel.com. [api] GHL public API via the MCP registry. [3p] third-party guide or ideas board comment. [bundle] read from GHL's public page renderer JavaScript (stcdn.leadconnectorhq.com `_preview` build, fetched without login). INFERRED = my reasoning, not stated by a source.

Read with: funnels.md (data model, split test basics, versions), custom-values.md, links-and-params.md, tracking.md.

---

## 1. The short answer

GHL has no way to upload an HTML file as a page. [docs] [3p] The ways in are:

| Route | What it is | Good for | Source |
|---|---|---|---|
| Custom Code element | An element you drop into a row and paste HTML, CSS and JS into | Widgets, embeds, whole page pasted into one element | [docs] [3p] |
| Head and body tracking code (funnel or website Settings) | Code injected on every step | Pixels, analytics, global CSS or JS | [docs] |
| Header Tracking and Footer Tracking (page level, code icon in builder) | Code injected on one step | Per page pixels and scripts | [docs] |
| Import into a new step | Copy an existing GHL step or page into a new step | Cloning within GHL only | [docs] |
| ClickFunnels share URL into a new step | Paste a ClickFunnels funnel link in the new step dialog | Migration from ClickFunnels only | [docs] |
| Funnel share link or Snapshot | Copies a whole funnel to another sub-account | Moving GHL funnels between accounts | [docs] |

Requests for "import raw HTML" have sat on the ideas board since January 2021 (43 votes, no admin reply as of the latest comment in November 2025). [3p] So an agency that builds in HTML pastes code into a Custom Code element, one page at a time, by hand. There is no public API to write page content either (funnels.md section 4). [api]

## 2. The Custom Code element

### 2.1 How it is used [docs] [3p]
1. Sites > Funnels (or Websites) > open the funnel > pick a step > Edit.
2. Add Elements > Custom Code (help articles also call it "Code element"). Drag it where it should render.
3. Click the block, then Open Code Editor, paste code, Save.
4. Save the page, then Publish. Nothing is live until published.

The editor is a plain text box. An ideas board post from July 2026 asks for search and replace, code folding, syntax highlighting and a merge field picker, which suggests none of these exist yet. [3p]

### 2.2 How it renders [bundle]
The public page renderer is a Nuxt app (server rendered HTML plus `window.__NUXT__` hydration). Its `HtmlPreview` component takes the element's `code` string and an element `id`, then:

1. Pulls out every `<noscript>...</noscript>` block and renders those with `innerHTML` in a plain div. These are in the server HTML.
2. Puts the rest of the code into an empty `<div id="<elementId>-hl-custom-code">`.
3. After the component mounts in the browser, it lazy loads the `postscribe` library and writes the code into that div with it.

What follows from that:
- No iframe and no sandbox. Custom code runs in the page's own document and origin, with full access to the DOM, cookies, `localStorage`, `location.search` and every other element on the page. [bundle] INFERRED from the code path.
- Everything except `<noscript>` content is missing from the server HTML. Search engines and link preview bots that do not run JavaScript see an empty div. INFERRED.
- Code runs after hydration starts. GHL fires a `hydrationDone` event on `document` once hydration finishes. Scripts that touch other page elements should wait for it. [docs]
- "Optimize JavaScript" (a page speed setting) delays hydration until the visitor interacts. That also delays `hydrationDone`, so it may need turning off when custom code must run on load. [docs]
- `postscribe` exists to make `document.write` and blocking `<script src>` tags work after load. INFERRED: that is why GHL uses it, so old style embed codes keep working.

Caveat: the bundle read was the blog renderer from the same `_preview` build. INFERRED that funnel and website pages use the same component, because the `hydrationDone` doc describes the same funnel and website preview. Not confirmed on a live funnel page.

### 2.3 Rules and limits
| Rule | Source |
|---|---|
| A `<script>` tag inside a `<div>` does not run. Put scripts outside wrapping divs, as their own top level node | [docs] (troubleshooting article, now 404; quoted in search summary) [3p] |
| Do not paste `<html>`, `<head>` or `<body>` tags. The element is a fragment inside the page body | INFERRED (same rule as ClickFunnels; GHL wraps the code in a div) |
| The element sits inside Section > Row > Column. Default section and row padding stay unless you set full width and zero padding | [3p] |
| Users report they can only add "a small single row" of custom HTML, which they find poor for full page steps | [3p] |
| No documented character limit for the code | [docs] by absence |
| Custom code elements carry the class `c-custom-code` in the page; GHL support uses this to find them when a page misrenders | [docs] |

### 2.4 Full page custom code
There is no "custom HTML page" type. [docs] by absence. The pattern agencies use [3p]:
1. Blank step, one full width section, one row, one column, zero padding.
2. One Custom Code element holding the page body, its `<style>` and its `<script>` tags.
3. Global fonts or libraries go in the page Header Tracking.
4. Links between steps are typed by hand. A ClickFunnels migration guide warns imported HTML does not wire up funnel steps; buttons need manual updates. [3p]

Costs of doing it this way: the GHL editor cannot edit the content visually, the page is invisible to non-JS crawlers, native GHL features (form element, order form, URL Parameter token, custom values picker) are not available inside the code. INFERRED from 2.2 and 4.

## 3. Head and footer tracking code

| Level | Where | Applies to | Source |
|---|---|---|---|
| Funnel or website | Settings > Head tracking code, Body tracking code | Every step | [docs] |
| Page | Builder code icon `</>` > Header Tracking, Footer Tracking | That step | [docs] [3p] |
| Funnel API fields | `trackingCodeHead`, `trackingCodeBody` on the funnel object | Read only via API | [api] |

- Tracking codes are injected client side in the browser. They do not appear in view source. GHL says this is compatible with Google Tag Manager. [docs]
- So a `<meta>` or `<link rel=canonical>` placed in Header Tracking will not be in the server HTML either. INFERRED.
- Restrictive or malformed `Content-Security-Policy` security headers (set elsewhere in settings) can block your own scripts and assets. Header values must be one line. [docs]

## 4. Forms inside custom HTML

Four options, best first for GHL attribution.

### 4.1 Native Form element next to the custom code [docs]
Build the page in Custom Code but leave a gap, and drop GHL's own Form element into a row there. You get contact create or update, First and Latest Attribution (tracking.md 1.2), hidden fields filled from URL params (links-and-params.md 3.2), Sticky Contact, workflows on Form Submitted, and funnel Stats opt-ins. Cost: the form's look is limited to the form builder's styling.

### 4.2 GHL form embed code pasted into Custom Code [docs] [3p]
- Sites > Forms > open form > Integrate tab > pick layout (Inline, Popup, Sticky Sidebar per a third-party guide) > Copy Embed Code. [docs] [3p]
- The code is an iframe pointing at a LeadConnector form widget URL plus a `form_embed.js` script. [3p] The exact `src` pattern and `data-layout` attributes were not confirmed this pass.
- The iframe does not see the parent page URL, so URL params do not prefill unless appended to the iframe `src` or copied across by script. [3p] INFERRED: `form_embed.js` may forward the parent query string; not verified.
- Embed codes are static. Change the form layout and you need fresh code. [docs]
- `form_embed.js` hides any iframe on the page whose `src` contains `/form`, `/booking`, `/survey`, `/quiz`, `/group`, `/rentals` or `/service-menu`, including third-party iframes, because it matches by path not by origin. [3p ideas board bug report]
- Your page CSS cannot style inside the iframe. [3p]

### 4.3 Raw `<form>` captured by External Tracking [docs]
- Settings > External Tracking > Copy Script. Paste before `</body>`. The script is `https://link.<domain>/js/external-tracking.js` with a `data-tracking-id="tk_..."`. (tracking.md 2.2)
- The form must be a real `<form>`, inputs need `name` attributes, fields must be visible in the DOM, and an email field is needed to create or match a contact. [docs]
- Fields map by name, label and existing custom field. Unmapped fields are kept on the activity. [docs]
- Not supported: iframe forms, widgets without real form elements, inputs hidden from the DOM. Hidden inputs are not addressed and may be skipped, so test them. [docs]
- AJAX, `fetch` and single page app submits are not documented. [docs] by absence.
- Submissions appear under Sites > Forms > Submissions > External Forms. [docs]
- INFERRED: on a GHL funnel page you still need this script for a raw form. The funnel's own tracker hooks the native Form element, not arbitrary `<form>` tags. Not verified.

### 4.4 Raw form posting to your own backend, then API or webhook into GHL
Works, but contacts created through the API get Session Source `Third-Party` and no UTMs, because the public create and upsert bodies only take `source`, not `attributionSource`. (tracking.md section 4) [api]

## 5. Custom values and URL parameters inside custom HTML

| Token | In text elements | In Custom Code | Source |
|---|---|---|---|
| `{{custom_values.key}}` | Resolves, location wide | Not documented. The ideas post asking for a merge field picker in the code element implies there is no native support. Test before relying on it | [docs] text; [3p] code |
| `{{contact.first_name}}` and other contact fields | Resolves from local storage and URL params of same-funnel form fills. Backend updates do not show | Not documented | [docs] |
| URL Parameter token (Custom Value Picker > URL Parameter, with default and case transform) | Text, headings, buttons, lists, FAQs, popups only | Not available | [docs] |
| `location.search` in your own script | n/a | Works, script runs in page context | [bundle] INFERRED |

Notes:
- The URL Parameter token sanitises values. Your own script does not, so escape anything you write from the query string with `textContent`, not `innerHTML`. INFERRED.
- A value holding `\n` can break a page. Store `<br/>` instead. A custom value turned into a hyperlink in a text element breaks rendering. [docs]
- Safe pattern for a custom HTML page that must show a GHL custom value: put a small native Text element holding `{{custom_values.key}}` with an id or class, then read its text from your script after `hydrationDone`. INFERRED, not tested.

## 6. Split testing

From funnels.md 3.4 plus this pass:

| Point | Detail | Source |
|---|---|---|
| Where | Funnels only. Websites cannot split test; import the website page into a funnel step to test it | [docs] |
| Precondition | Funnel must have a domain | [docs] |
| Start | Step > Create Variation > pick one of three options (not named in docs) | [docs] |
| Split | Slider sets Control vs Variation percent > Start Split Test > Apply | [docs] |
| Number of variations | Intro says "one or more variations"; UI is a two-way slider; no max stated | [docs] |
| Assignment | Visitor hits the step URL, gets routed to the control or variation dedicated path; a cookie keeps them on the same one | [docs] |
| Paths | Each variant has its own path, edited from the gear icon | [docs] |
| Stats | Stats tab > click page > dropdown shows Control and Variation. Same columns as any page: Views (All, Unique), Opt-ins (Count, Rate on unique views), Sales (Count, Rate, Value), Earnings per Page View (all views) | [docs] |
| Significance | None. No confidence or p-value shown | [docs] by absence |
| Winner | Not in the official article. Third-party guides describe "Declare as Winner" on hover, with conflicting accounts of whether the loser is removed or the winner becomes the new control. Manual fallback: slider to 100 percent, then delete the loser | [3p] |
| Stats reset | Not documented | [docs] |
| Import | A control or variation can be imported into another step; products and stats do not come with it | [docs] |

What breaks [docs]:
- Ads must point at the step URL on the funnel's domain. Traffic landing on the root domain skips the test unless the root default page is the tested step.
- Links straight to a control or variation path bypass the split and skew the ratio.
- Google and Meta sometimes reject path redirects. GHL suggests testing on step 2.
- Do not edit the control mid test.
- Cookie bucketing means you must use incognito to see the other variant.

For custom HTML pages: each variant is a separate page with its own Custom Code element, so the HTML is pasted twice and kept in sync by hand. INFERRED.

## 7. Versions and history [docs]
- Auto-save every 10 minutes when something changed. Up to 50 versions per page, oldest dropped.
- Builder clock icon > Version History > pick version > Restore Version > Publish.
- Restoring does not roll back Global or Universal sections.
- A Custom Code element is versioned with its page. There is no diff view; a version is a whole page. INFERRED.
- Audit logs exist for funnels and websites. Snapshot history is audit only.

## 8. Asset hosting

| Point | Detail | Source |
|---|---|---|
| Media Library and Sites and Funnels limits | Images 100 MB (PNG, JPEG, GIF, TIFF, WEBP, SVG, ICO). Video 4 GB. Audio 100 MB. Documents incl. ZIP, TXT, CSV, PDF 100 MB. Fonts 100 MB (TTF, OTF, WOFF, WOFF2) | [docs] |
| HTML, JS, CSS files | Not in the allowed type list | [docs] by absence |
| API upload | `POST /medias/upload-file`, 25 MB per file, 500 MB for video. Or `hosted=true` with a public `fileUrl`, which registers the URL without copying the file. Returns `fileId`, `url`. Scope `medias.write` | [api] |
| API list | `GET /medias/files` with `type`, `sortBy`, `sortOrder` required; `query`, `parentId`, `limit`, `offset`, `fetchAll`. Scope `medias.readonly` | [api] |
| Public URL shape | `https://storage.googleapis.com/msgsndr/<locationId>/media/<fileId>.<ext>` | [bundle] seen on a public GHL page |
| Total storage or file count cap | Not stated | [docs] |
| Renderer assets | `stcdn.leadconnectorhq.com` | [bundle] |

So images and fonts for a custom HTML page can live in the Media Library and be referenced by absolute URL. Stylesheets and scripts cannot be uploaded there as files; inline them in the code element or host them elsewhere. INFERRED.

## 9. What breaks, collected

1. Script inside a `<div>` in the code element does not run. [docs]
2. Scripts that run before hydration lose their DOM changes; use `hydrationDone`. [docs]
3. Optimize JavaScript delays custom code until the visitor interacts. [docs]
4. Custom code and tracking code are client side only, so not in view source and not seen by non-JS crawlers. [docs] [bundle]
5. Custom code, tracking code and custom CSS are the first things GHL support strips when a page misrenders; hydration errors in the console need a support ticket. [docs]
6. `form_embed.js` hides unrelated iframes whose path contains `/form`, `/booking` and similar. [3p]
7. Iframe forms do not see page URL params and are not captured by External Tracking. [docs] [3p]
8. Leaving the landing URL before submit loses UTMs. [docs]
9. Sticky CSS only works in preview. [docs]
10. Expired countdown timers cause display issues. [docs]
11. Bad CSP headers block assets. [docs]
12. Pasted HTML does not wire funnel step links; Next Step logic is lost. [3p]
13. No sandbox: any pasted script can read cookies and local storage on the funnel domain and alter any element. INFERRED from [bundle]. Anyone who can edit a page can run code on it.

## 10. What this means for our system (INFERRED, for the planner)

The request: the team builds landing pages in HTML, makes variations, and the system must take them in.

GHL cannot take an HTML file, has no API to write page content, and its split tester is a two-way slider without significance. Pushing our pages into GHL would mean hand pasting each variant into a Custom Code element. That is the weak spot to beat, not copy.

Suggested model:
1. Page: `id, slug, name, owner, status`. Variant: `id, page_id, label, html, weight, status (draft, live, paused, winner, retired), created_by, created_at`. Version: every save of a variant's HTML is an immutable row with author and hash. Restore copies an old row forward. No 50 cap.
2. Upload by either a pasted code snippet or an `.html` file (plus optional zip of assets). Store assets ourselves and rewrite relative paths to our asset URLs. Accept a full document (`<html>` and `<head>` allowed), unlike GHL's fragment.
3. Serve server side, not via client injection, so crawlers and link previews see the page. Inject our tracking snippet and resolve `{{workshop.*}}` and `{{creator.*}}` tokens on the server with HTML escaping by default (links-and-params.md section 6).
4. Bucket at the edge on the page URL with a sticky cookie and weights summing to 100, any number of variants. Record `variant_id` on every view and every sign-up. Show views, unique views, sign-ups, rate and a confidence figure per variant. A "make winner" action sets weight 100 and retires the rest, keeping their stats.
5. Forms: give authors one rule, a real `<form>` with `name` attributes and an email field. Our injected script posts it to our backend with `creator`, `cid`, `variant_id` and UTMs, then we forward to GHL. Because API created contacts lose GHL attribution, keep attribution in our database as the source of truth, or forward into a GHL native form (hidden fields) if GHL workflows must fire on Form Submitted.
6. Sanitise on upload: author scripts run on our domain, so serve landing pages from a separate origin from the portal (no portal cookies), and restrict who can publish.

## 11. Gaps

- No live UI pass. Variation option names, the winner control and the Custom Code editor dialog labels are from docs and third-party sources only.
- `HtmlPreview` was read from the blog renderer in the shared `_preview` build, not from a live funnel page.
- Whether `{{custom_values.*}}` resolves inside a Custom Code element is untested. A write would be needed.
- Exact form embed `src` and `data-layout` format not confirmed.
- Whether External Tracking captures hidden inputs or `fetch` submits is undocumented.

## Sources

- [Split Testing in Funnels](https://help.gohighlevel.com/support/solutions/articles/48001230918-split-testing-in-funnels) [docs]
- [Converting funnels and websites with the new import feature](https://help.gohighlevel.com/support/solutions/articles/48001209319-converting-funnels-and-websites-with-the-new-import-feature) [docs]
- [How to import a Funnel From ClickFunnels](https://help.gohighlevel.com/support/solutions/articles/48000980322) [docs]
- [Hydration event in custom code in Funnels](https://help.gohighlevel.com/support/solutions/articles/155000002421-hydration-event-in-custom-code-in-funnels) [docs]
- [FAQs, Basic Troubleshooting: Funnels, Websites, Webinars](https://help.gohighlevel.com/support/solutions/articles/155000004983-faqs-basic-troubleshooting-funnels-websites-webinars) [docs]
- [Media storage file upload limits](https://help.gohighlevel.com/support/solutions/articles/48001216629-media-storage-file-upload-limits) [docs]
- [Embedding HighLevel forms on non-HighLevel websites](https://help.gohighlevel.com/support/solutions/articles/155000004524-embedding-highlevel-forms-on-non-highlevel-websites) [docs]
- [Tracking external forms](https://help.gohighlevel.com/support/solutions/articles/155000006092-tracking-external-forms-with-gohighlevel) [docs]
- [Add a countdown timer to a funnel](https://help.gohighlevel.com/support/solutions/articles/155000003122-how-to-use-countdown-timers-in-funnels-) [docs]
- [Embedded live chat widget](https://help.gohighlevel.com/support/solutions/articles/155000007601) [docs]
- [Script not working troubleshooting](https://help.gohighlevel.com/support/solutions/articles/48001159729-script-not-working-custom-javascript-html-code-validation-error-troubleshooting) [docs, returns 404 now]
- [Ideas: HTML Funnel Import](https://ideas.gohighlevel.com/funnels/p/html-funnel-import) [3p]
- [Ideas: Enhance Custom Code element](https://ideas.gohighlevel.com/ad-reporting-and-attribution/p/enhance-custom-code-element-in-builder-search-replace-merge-fields-code-folding) [3p]
- [Ideas: form_embed.js hides third-party iframes](https://ideas.gohighlevel.com/forms/p/form-embedjs-hides-third-party-iframes-due-to-overly-broad-url-pattern-matching) [3p]
- [Ideas: Import funnel pages from a URL](https://ideas.gohighlevel.com/funnels/p/import-funnel-pages-from-a-url) [3p]
- [Landra: add your page to GoHighLevel](https://intercom.help/landra/en/articles/16978551-how-to-add-your-page-to-gohighlevel) [3p]
- [Rootabl: tracking code in GoHighLevel](https://intercom.help/rootabl/en/articles/9761280-add-rootabl-tracking-code-to-gohighlevel) [3p]
- [Warplan: split testing in funnels](https://intercom.help/warplan-ai/en/articles/9966606-split-testing-in-funnels) [3p]
- [Humblytics: split tests in GHL](https://humblytics.com/blog/how-to-run-split-tests-in-go-high-level-complete-guide-for-2025) [3p]
- [Consultevo: split testing funnels](https://consultevo.com/gohighlevel-split-testing-funnels/) [3p]
- [Consultevo: ClickFunnels migration guide](https://consultevo.com/gohighlevel-clickfunnels-migration-guide/) [3p]
- [Webflow LeadConnector integration](https://webflow.com/integrations/leadconnector) [3p]
- GHL MCP `describe_operation`: `upload-media-content`, `fetch-media-content` [api]
- `https://stcdn.leadconnectorhq.com/_preview/DtyA7h80.js` (`HtmlPreview` component) and `BOSi20Jk.js` (postscribe), loaded by a public GHL preview page [bundle]
