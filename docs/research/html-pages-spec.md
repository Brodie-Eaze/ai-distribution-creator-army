# HTML landing pages: upload, variations, versions, safe serving (Creator Army)

Build spec for `/Users/Brodie/ai-distribution-creator-army/creator-portal-build`. Written 12 Dec 2026 from:
- `research/ghl/html-pages.md` (HP), `research/ghl/funnels.md` (FN), `research/ghl/custom-values.md` (CV), `research/ghl/tracking.md` (TR)
- `research/custom-values-spec.md` (CVS), `research/platform-v2-build-spec.md` (V2)
- the app as it stands: `lib/funnels.js`, `lib/funnel-render.js`, `lib/custom-values.js`, `lib/link-templates.js`, `lib/tracking.js`, `lib/workshops.js`, `lib/platform.js`, `lib/uploads.js`, `lib/mcp.js`, `lib/input.js`, `server.js`, migrations `001` to `018`

Brodie's ask, verbatim: "We also need to be able to build landing pages and upload them to the system - we build them via html and then create variations so the system must be able to handle that, I'm not sure how we upload them whether it's via code snippet or what but I'll let you handle that".

How it works in one paragraph. An HTML page is a funnel step whose format is `html`. Everything the funnels engine already does for block pages (split weights, sticky bucketing, `funnel_views`, `registrations.funnel_variant_id`, winner, per variant stats with attended and sales, per creator links, workshop type context) is reused as is. New code adds four things: taking HTML in (paste, `.html` file, `.zip` with assets, API and MCP), keeping every save as a version, serving the page on a sandboxed path with merge tags filled in on the server, and a server-side form hookup that turns any marked form into a workshop registration. GHL cannot do any of the first three (HP 1, HP 2.2, HP 6): it has no HTML upload, no content API and runs pasted code unsandboxed on the funnel origin.

## 0. Ground rules

V2 section 0 and CVS section 0 apply in full: no invented figures, house patterns (`transaction()`, `fail()`, `admin_audit` in the same transaction, CSRF on every owner POST), PII first, no KPI cards, no green, no icons, no em or en dashes in UI copy, tests through `test/index.js` against real Postgres.

Specific to this spec:
1. No business defaults. Upload size and file count limits are owner settings with no default. A method whose limit is blank is switched off and says so. Nothing is seeded.
2. Engineering constants (section 11) are security or format facts, not business figures.
3. Money is untouched. Credit still comes only from the click cookie check in `store.register` and `syncCommission`. A page, its HTML, its merge tags and its form fields cannot change who is credited (test 40).
4. Owner only. Creators have no upload, edit, preview or stats route. Tokens are issued by the owner.
5. Strip nothing the owner wrote. The stored HTML is byte for byte what was uploaded. Serve time changes are limited to: merge tags, relative asset paths, the register form's `action`, `method` and `enctype`, two hidden inputs inside that form, one error line inside that form after a failed submit, and one injected `<script>`. Everything else is warned about, never removed.

## 1. Model: reuse funnels, add a format

| Concept | Stored as | New or reused |
|---|---|---|
| Page | `funnel_steps` row with `format = 'html'` | Column added |
| Page slug | funnel `slug` plus step `slug`; URL `/p/<funnel>/<step>`, or `/p/<funnel>` for the first step | Reused |
| Belongs to a workshop type | `funnels.workshop_type_id` (added in 017). "New page for a workshop type" creates a one-step funnel with that type | Reused |
| Belongs to a funnel step | An `html` step inside an existing funnel | Reused |
| Variation (A, B, C...) | `funnel_variants` row; `name` defaults to the next unused letter A to Z, editable | Reused |
| Split percent | `funnel_variants.weight` | Reused |
| Paused | `funnel_variants.paused_at` | Column added |
| Winner | `funnels.declareWinner` (winner to 100, others archived, stats kept) | Reused |
| Saved versions (every save) | `html_versions` | New |
| Published version | `funnel_versions` row whose `content` is `{"html_version_id": n}`, pointed at by `funnel_variants.published_version_id` | Reused. This keeps `choose()`, `declareWinner()` and `stats()` working unchanged |
| Assets | `html_assets` (content addressed bytes in Postgres) plus `html_version_files` (path to hash per version) | New |
| Views, registrations, attended, sales | `funnel_views`, `registrations.funnel_variant_id`, `touches` | Reused |
| Scroll and click events | `page_events` | New |

Asset store choice. The existing store (`lib/uploads.js`) writes screenshot images to the app server disk under `UPLOADS_DIR`, images only, 5 MB. Page assets go in Postgres instead: they must survive redeploys and every Railway replica must serve them, they are versioned with the page, and they include CSS, JS and fonts that the uploads store refuses by design. Assets are deduplicated by SHA-256, so re-uploading the same zip costs nothing.

Why not a separate pages model. A parallel `html_pages` table would duplicate bucketing, view logging, the winner rule, per creator attribution and the stats query, and a page could not sit in a funnel between a block step and the built-in thank-you step that shows the personal Zoom join link (V2 2.6).

## 2. Upload methods

All four methods end in the same call, `htmlPages.saveVersion(pool, { stepId, variantId | newVariantName, html, files, consentText, source, actor })`, so validation and warnings are identical whichever way a page arrives.

### 2.1 Paste HTML (code editor)
A monospace `<textarea>` in the upload drawer, plus the consent text field. Accepts a full document (`<!doctype html>`, `<html>`, `<head>`, `<body>`) or a body fragment. GHL only takes a fragment (HP 2.3); we take both.

### 2.2 One `.html` file
`<input type="file" accept=".html,.htm">` posted as multipart through `uploads.multipart`. The file name is ignored. Same checks as paste.

### 2.3 A `.zip` with `index.html` plus assets
Parsed by a small reader in `lib/html-pages.js` using `node:zlib` (`inflateRawSync` with `maxOutputLength`, `crc32`). No new dependency.

Rules, checked before any byte is stored:
1. Zip size at most owner setting `pages_zip_max_bytes`; the route refuses the request before reading past that many bytes.
2. File entries (directories not counted) at most `pages_zip_max_files`.
3. Total inflated size at most `pages_zip_max_unzipped_bytes`. Counted from the bytes actually inflated, never from the sizes the zip claims, and each entry is inflated with `maxOutputLength` set to the remaining budget plus one byte, so a zip bomb stops at the budget. Each entry's inflated size and CRC must match its header.
4. Methods `stored` and `deflate` only. Encrypted entries, zip64, multi-disk archives and data descriptors that disagree with the central directory are refused.
5. Names: UTF-8, no NUL or control characters, no backslash, no leading `/`, no drive letter, no `.` or `..` segment, at most 200 characters. Two names equal when lowercased are refused (case-insensitive file systems would merge them).
6. Symlinks refused (Unix mode in the external attributes is `0120000`). Any non-regular file type is refused.
7. Allowed extensions only: `html` (only `index.html`), `css`, `js`, `mjs`, `json`, `png`, `jpg`, `jpeg`, `gif`, `webp`, `avif`, `svg`, `ico`, `woff`, `woff2`, `ttf`, `otf`, `mp4`, `webm`, `txt`. Everything else, including nested archives, is refused naming the file.
8. Executables refused by content too: ELF (`7F 45 4C 46`), PE (`MZ`), Mach-O (`FE ED FA CE`, `FE ED FA CF`, `CE FA ED FE`, `CF FA ED FE`, `CA FE BA BE`) and a leading `#!`, whatever the extension.
9. `__MACOSX/` and `.DS_Store` entries are skipped. When every entry sits under one top folder (`site/index.html`), that folder is stripped.
10. `index.html` must exist at the root. Any other `.html` file is refused with "One page per zip. Upload `<name>` as its own page." The index then goes through the same checks as a paste.

### 2.4 API and MCP
For Claude Code or a script.

- REST: `POST /api/pages/<stepId>/versions` with `Authorization: Bearer <MCP token>` holding scope `pages:write`. Multipart fields: `file` (one `.html` or one `.zip`, told apart by content, not name), `consent_text`, and `variant_id` or `variant_name` (new variation). Same `Origin` guard and per token rate limit as `/mcp`. Returns JSON `{ variant_id, version_id, warnings, preview_url }`. Never publishes.
- MCP tools (in `lib/mcp.js`, audited like the others with the caller's `intent`):

| Tool | Scope | Does |
|---|---|---|
| `pages_list` | `pages:read` | Pages with funnel, workshop type, URL, variations, live and paused state |
| `page_get` | `pages:read` | One page: variations, weights, latest and published version, warnings |
| `page_stats` | `pages:read` | Section 7 stats for a range |
| `page_push` | `pages:write` | Save HTML text (no zip) as a new version of a variation. Body cap below |
| `page_publish` | `pages:publish` | Publish a named version of a variation |
| `page_split` | `pages:publish` | Set weights for every variation of a page in one call |

`/mcp` reads at most 20,000 bytes today. It is raised to 20,000 plus twice `pages_html_max_bytes` (JSON escaping can double a byte) when that setting is set, so `page_push` works up to the same limit as a paste. Zips go through REST only. The three scopes are added to the scope checkboxes on the MCP token form.

### 2.5 Checks on every save (paste, file, zip, API)

Refused with 400 and a message naming the problem:
- Not valid UTF-8 (`TextDecoder` with `fatal: true`), contains NUL, or larger than `pages_html_max_bytes`.
- Unknown merge key (`customValues.checkRefs` with `allow: ['custom_values', 'partner', 'url']` and the funnel's workshop type).
- A merge tag inside an `href`, `src`, `srcset`, `action`, `formaction`, `style` or `on*` attribute value, or inside `<script>` or `<style>` content. HTML escaping is not safe in URL or script positions (CVS 5.1).
- Consent text longer than 1,000 characters, or a secret pattern in it (`customValues.refuseSecret`).

Warned, saved anyway, stored on the version, shown after upload and on the variation row:
1. External scripts: every `<script src>` host that is not ours.
2. Iframes: every `<iframe src>` host.
3. Forms that post elsewhere and are not register forms.
4. The page's form setting needs a register form and none is found (`data-register`, or any form when the setting is "first form").
5. A register form with no input named `email`, no name inputs (`first_name` and `last_name`, or `name`/`full_name`), no phone input (`phone`, `tel` or `mobile`), or no checkbox named `consent`.
6. Consent text blank while the form setting is on (publish is then refused, 4.3), or the consent text not found word for word in the page's visible text (tags removed, whitespace collapsed).
7. A relative `src` or `href` with no matching file in the upload.
8. A `<base>` tag, `<meta http-equiv="refresh">`, or `<meta http-equiv="Content-Security-Policy">` (it can block the injected script).
9. Use of `document.cookie`, `localStorage` or `sessionStorage` (they throw on the sandboxed path, 6.1).
10. Stray `{{` left after valid tags (`customValues.strayTags`).
11. No `<!doctype html>` (browsers render in quirks mode).

Shortcut: the scans are regex passes over the HTML with `<script>`, `<style>` and comments masked first, not a full HTML parser. Upgrade to a parser if owner pages start tripping false warnings.

## 3. Variations

| Action | Function | Rule |
|---|---|---|
| Add | `htmlPages.addVariant(pool, stepId, { name })` | Weight 0, no version until the first save |
| Duplicate to edit | `htmlPages.duplicate(pool, stepId, variantId, { name })` | New variation, weight 0, first version copies the source's latest HTML, files and consent text (`source = 'duplicate'`) |
| Split | `htmlPages.setSplit(pool, stepId, { [variantId]: weight })` | Every non-archived variation of the step in one call, whole numbers 0 to 100, total exactly 100 |
| Pause | `htmlPages.pause(pool, stepId, variantId)` | Sets `paused_at`. Weight kept. Not served while paused |
| Resume | `htmlPages.resume(...)` | Clears `paused_at` |
| Winner | `funnels.declareWinner` | Reused. Winner to 100, others archived with their stats kept |
| Archive | `funnels.archiveVariant` | Reused |

Serving split. `funnels.choose` gains two conditions: paused variants are skipped, and the bucket is scaled to the live total (`Math.floor(bucket * total / 100)`), so pausing B in a 50/30/20 split serves A and C at 50:20. With every live weight totalling 100 (all block funnels, since publish enforces it) every existing assignment is unchanged.

Sticky per visitor. Bucketing is already a hash of the `ca_cid` cookie and the step, so a visitor keeps their variation while weights stay put. To stay sticky through weight changes, `htmlServe.page` first reuses the variation of the visitor's latest `funnel_views` row on this step when that variation is still live and not paused (one query on the existing `funnel_views_cookie` index), and only buckets a visitor who has none. GHL keeps visitors on one variant with a cookie too (HP 6).

No significance figure is shown anywhere, same as funnels and GHL (HP 6).

## 4. Versions, preview, publish

### 4.1 Every save is a version
`html_versions` gets one row per save, never updated, no cap (GHL keeps 50, HP 7). `funnel_variants.html_version_id` points at the latest. Each row holds the original HTML, its hash, the consent text, the source (`paste`, `file`, `zip`, `api`, `restore`, `duplicate`), the actor (`owner`, later the team user id, or `token:<id>`), the warnings, and a random 43 character `public_key` used in asset URLs so unpublished assets cannot be guessed.

### 4.2 Preview any version
`GET /admin/pages/<stepId>/versions/<versionId>/preview` renders the console preview page with two sandboxed iframes (desktop and phone). Each iframe loads `/p/_preview?t=<token>` where the token is `signSession({ role: 'page_preview', version })` shifted to expire after `PREVIEW_MS` (the same offset trick as `JOIN_MS` in `funnels.js`). The token lets the separate pages host (6.2) serve a preview without the admin cookie. Preview renders merge tags against current values, records no view and no event, and its form posts answer "Preview only. Nothing was submitted."

### 4.3 Publish vs draft
`htmlPages.publish(pool, stepId, variantId, versionId)`:
- Refused when the step's form setting is on and the version has no register form or no consent text.
- Inserts `funnel_versions(variant_id, content = {"html_version_id": versionId})`, sets `published_version_id`, sets the funnel to `published` if it was `draft`.
- Publishing an older version is allowed (that is the rollback). The latest saved version stays as the draft.

Edits to `funnels.publish`: steps with `format = 'html'` are skipped in block validation and versioning, and the "This step has no variant" check counts a published html variation as present. `funnels.saveDraft`, `versions` and `restore` refuse html variations with 409.

### 4.4 Restore
`htmlPages.restore(pool, stepId, variantId, versionId)` inserts a new version copying the old row's HTML, files and consent text (`source = 'restore'`, `restored_from` set). History is never rewritten. Restore does not publish.

### 4.5 Audit
Every action above writes one `admin_audit` row in the same transaction: `page created`, `page version saved` (detail: version id, source, warning count), `page variant added`, `page variant duplicated`, `page split` (detail: `id=weight` list), `page variant paused`, `page variant resumed`, `page published` (detail: `variant<-version`), `page version restored`, `page settings saved`, `page preview` (only when previewed as a creator). Winner and archive keep their existing funnel audit actions. API and MCP calls also write the MCP audit row with `intent`.

## 5. Merge at serve time

One call per request: `customValues.render(html, ctx, 'html')`. Single pass, values HTML escaped (`& < > " '`), output never rescanned (CVS 5.2). The text around the tags is the owner's HTML, untouched.

| Tag | Resolves to | Notes |
|---|---|---|
| `{{custom_values.key}}` and `{{ custom_values.key }}` | Workshop type value, then global value (CVS 4) | Exact GHL syntax, both spacings (CV 2) |
| `{{custom_values.<type-slug>.key}}` | That type's value | CVS 1.3 |
| `{{custom_values.next_session_date}}` and the other computed keys | The page's workshop type's next scheduled session | CVS 1.4. These are the workshop values |
| `{{url.<param>}}` | That query parameter of the page request, first value, cut to 500 characters | Ours. GHL's URL Parameter token exists only as a picker in text elements, with no typed syntax and not inside custom code (HP 5) |
| `{{partner.code}}` | The verified creator's code (5.1) | Already in the engine |
| `{{partner.name}}` | The verified creator's display name | Funnel blocks already show it (`creatorName`) |
| Any tag with `\| "fallback"` | Fallback when empty | CVS 1.3 |

Edits to `lib/custom-values.js`: add `url` to `NAMESPACES` and `TAG`, `lookup` reads `ctx.url` for it, `partner` also answers `name`, and `checkRefs` treats any `url.*` key as known. Parameter names are lowercase `[a-z0-9_-]`, as the tag regex already requires. `{{contact.*}}` and `{{registration.*}}` stay refused on pages (CVS test 13).

### 5.1 Creator attribution
`funnels.visitorCreator` is reused unchanged: the `ca_ref` and `ca_cid` cookies set by `/c/:code`, checked against the visitor's latest click inside the credit window. When the cookies are absent (pages host, 6.2, or a browser that dropped them) and the URL carries the `creator` and `cid` params that `/c` appends, the same query runs with those values. A `cid` that matches a click becomes the visitor id for this host. Nothing a page contains can name a creator.

## 6. Security (mandatory)

### 6.1 Sandboxed path, default mode
Pages are served under `/p/*` on the app host with these headers, whatever the owner's HTML holds:

```
Content-Security-Policy: sandbox allow-scripts allow-forms allow-popups
X-Content-Type-Options: nosniff
Referrer-Policy: strict-origin-when-cross-origin
Cache-Control: no-store
X-Robots-Tag: (none on live pages; noindex on preview)
```

`sandbox` without `allow-same-origin` gives the page an opaque origin. Its scripts cannot read any cookie (`document.cookie` throws), `localStorage` or `sessionStorage`, cannot read responses from the app (every request is cross-origin), and requests it makes are cross-site, so SameSite=Lax cookies such as `ca_admin` are not sent on its fetches or form POSTs. `allow-popups-to-escape-sandbox` and `allow-top-navigation` are not granted. No script, style, image or connect restriction is added, because the owner's page may load anything and nothing is stripped.

Cookies on `/p/*`: the browser still attaches app cookies to the top-level GET, as it does for any path on the host. The `/p/*` handlers read only `ca_cid` and `ca_ref` and ignore every other cookie. The only cookie they set is `ca_cid` (90 days, HttpOnly, SameSite Lax, the existing `cookie()` helper), and only when the visitor has none.

Assets: `/p/_a/<public_key>/<path>` returns the stored bytes with the type from the extension allowlist, `nosniff`, `Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; sandbox` (so an SVG opened directly runs no script), and `Cache-Control: public, max-age=31536000, immutable` (a version's files never change).

### 6.2 Separate host, optional
Owner setting `pages_host` (an `https://` origin different from `PUBLIC_URL`). When set:
- The app host answers `/p/*` with 301 to the same path on the pages host.
- The pages host answers only `/p/*` and `/p/_*` routes; anything else is 404. The app's cookies are host-only, so none exist there.
- The sandbox header stays. Owner setting `pages_same_origin = yes` (only accepted while `pages_host` is set) adds `allow-same-origin`. That lets third-party pixels and tag managers set their own first-party cookies on the pages host, which the default sandbox blocks. The `ca_cid` cookie stays HttpOnly, so page scripts still cannot read it. Use a different registrable domain from the app if possible: a subdomain of the same site counts as same-site, so the app's Lax cookies would ride along on that page's requests to the app, and CSRF tokens would then be the only guard on owner routes. They already are on every POST.

### 6.3 The register endpoint
`POST /p/_register` (on whichever host serves pages). Built so no ambient authority exists to forge:
- It reads no cookie. Who and what come from the signed view token `ca_v` the server put into the form at render time: `signSession({ role: 'page_view', view, variant, cid, ref }, HMAC_KEY)`. A missing, forged or expired token is 400.
- It accepts any `Origin`, including `null` (sandboxed pages send it). There is nothing to forge: the only effect is a registration for the person typed into the form, which anyone can already make on the public page, and the token stops a forged request from claiming a variation or creator the visitor never saw.
- Honeypot: the injected hidden input `ca_hp`. Filled means a 200 thank-you page and nothing stored, as `submissionGuard` does today. The existing honeypot name `company` is not used here because a real page may ask for a company.
- Rate limit: the existing `rateLimiter` keyed on `/p/_register:<ip>`, same limits as `/api/register`.
- Body cap 20,000 bytes, urlencoded only (the served form's `enctype` is set to `application/x-www-form-urlencoded`).
- Consent: the checkbox named `consent` must be on, and the text stored with the registration is the published version's consent text, never anything the browser sends. `cleanRegistration` gains an optional `consentText` argument for this.

### 6.4 Who can upload
Only the owner, through `/admin/pages/*` (admin cookie, CSRF), or a token the owner issued with `pages:write` or `pages:publish`. No creator route exists for any of it (test 33). Uploading HTML is the same power as editing the site, so it stays an owner power until team logins exist (NB item 21), and then becomes its own permission.

## 7. Serving, tracking and the form

### 7.1 `htmlServe.page(system, { slug, step, query, cookies, ip, ua, referrer, record, now })`
1. Published funnel, live step with `format = 'html'`, else 404. A `/f/<funnel>/<step>` request for an html step returns 302 to the `/p` URL with the query kept (one line in `funnels.page`).
2. Visitor id via `tracking.visitor(cookies.ca_cid)`, or the verified `cid` param (5.1).
3. Variation: sticky reuse, else `funnels.choose` (section 3). None live gives 404.
4. Creator via 5.1.
5. Unless `record` is false (HEAD, preview, or a return with `ca_error`): insert `funnel_views` (existing columns), then `tracking.record(db, system, { kind: 'funnel', cookieId, url, referrer, creatorId, funnelViewId, mediumId: variantId, ip, ua })`, which writes the touch with every UTM and click id (`gclid`, `fbclid`, `msclkid`, `wbraid`, `gbraid`, `ctwa_clid`, `dclid`) and the GHL session source, exactly as for funnel pages.
6. Load the published version's HTML and files; merge (section 5).
7. Rewrite relative `src`, `href`, `srcset`, `poster` and `url(...)` in style blocks and attributes to `/p/_a/<public_key>/<path>` when the resolved path is one of the version's files. CSS files are not rewritten: their own relative URLs resolve against their own `/p/_a/...` address. Anchors (`#...`), absolute URLs, `data:`, `mailto:` and `tel:` are left alone.
8. Form hookup (7.3), then inject the snippet (7.2) before the last `</body>`, or at the end when there is none.
9. Headers from 6.1.

### 7.2 Injected snippet
One inline `<script>` the server writes, about 40 lines, no external file. It exposes and does:

- `window.caPage = { page, variant, creator, asset(path) }`: page slug, variation name, verified creator code or null, and `asset()` which turns a zip path into its served URL for scripts that build image paths.
- Scroll: one beacon the first time the visitor passes 25, 50, 75 and 100 percent of the page height.
- Click: a beacon for clicks on `a[href]`, `button` and any element with `data-track="<label>"`. The target sent is the `data-track` label, else the link's origin plus path (query and fragment dropped, `tracking.cleanUrl` rules), else the button's `name` attribute. Never element text or input values, so no PII leaves the page.
- Forms added later by the page's own script: a capture-phase `submit` listener applies the same action, method and hidden inputs as 7.3 to any `form[data-register]` that lacks `ca_v`.
- Beacons use `navigator.sendBeacon('/p/_e', JSON)` with the view token. Page view, variation, creator code, UTMs and click ids are already recorded server side on the view and its touch, so the beacon carries only the event.

`POST /p/_e`: token checked, at most `EVENTS_PER_VIEW` click rows per view, one scroll row per depth per view (unique index), body cap 2,000 bytes, rate limited per IP, always answers 204.

### 7.3 Form hookup
Which forms. Page setting `form_mode` on the step:
- `marked` (default for new pages): every `<form>` with a `data-register` attribute.
- `first`: the first `<form>` in the page when none is marked.
- `off`: no form hookup (a thank-you or content page).

What the server changes in each register form's opening tag: `action` becomes the register URL, `method="post"`, `enctype="application/x-www-form-urlencoded"`. Right after the opening tag it adds `<input type="hidden" name="ca_v" value="<token>">` and a visually hidden `ca_hp` input (`tabindex="-1"`, `autocomplete="off"`, `aria-hidden` wrapper). Nothing else in the form is touched.

What `htmlServe.register(system, { body, ip, registerFn })` does:
1. Token, honeypot, rate limit (6.3).
2. Field mapping by input name: `email`; `first_name` and `last_name`, or `name` or `full_name` split at the last space (one word gives "Please enter your first and last name."); `phone`, `tel` or `mobile`; `consent`. Other inputs are ignored. Workshop session: `workshop_id` when present, which must be a scheduled, open session of the funnel's workshop type; else that type's next session (CVS 1.4); else a plain registration when the funnel has no type. Builders can write `<input type="hidden" name="workshop_id" value="{{custom_values.next_session_id}}">` or a `<select name="workshop_id">` of sessions.
3. `cleanRegistration(fields, consentText)` and `validRegistration`, then the same `registerFn` funnels use (`store.register`, or packet 1's workshop-aware function), with `{ ca_cid: token.cid, ca_ref: token.ref }` standing in for cookies. That is exactly what `visitorCreator` verified when the page was served, so credit follows the existing rule and nothing new.
4. In one transaction: `registrations.funnel_variant_id` set, `tracking.attachRegistration` with the token's cookie id and page URL, audit `page registration`.
5. Redirect 303 to the next step of the funnel: an HTML thank-you page, or the built-in thank-you step that shows the personal Zoom join link (packet 1, V2 2.6). The redirect goes through `GET /f/_join?t=<join token>` on the app host, which sets `ca_join` there and 303s on. This hop is needed because the register POST may arrive on the pages host and its cookies never reach the app host. With no next step, our plain thank-you page (`views.thanks()`).
6. On a check failure the visitor is sent back with 303 to the page URL plus `ca_error=<code>` (`details`, `name`, `consent`, `full`, `closed`, `wait`). The page is served without recording a view, and the server puts `<p role="alert" data-ca-error>` with the fixed message inside the top of each register form. Typed values are not refilled (shortcut: refill needs the values in the URL or a cookie; add with a short-lived signed cookie if drop-off shows).

## 8. How to build a page (for the page builders)

Give this section to whoever builds the HTML.

1. Build a normal HTML page. A full document or a body fragment both work. One page per upload.
2. Images, fonts, CSS and JS: put them next to `index.html` and zip the folder. Use relative paths (`img/hero.webp`, `css/site.css`). Links to other sites are fine.
3. The sign-up form: add `data-register` to the `<form>` tag. Name the inputs `first_name`, `last_name` (or one `name` input), `email`, `phone`, and a checkbox `consent`. Leave `action` and `method` off; the system sets them.
4. Put the consent sentence on the page next to the checkbox, and paste the same sentence into the Consent text box when you upload. They must match word for word.
5. Workshop details: type `{{custom_values.next_session_date}}`, `{{custom_values.next_session_time}}` or any custom value key in the page text. Copy keys from Settings, Custom values. Add a fallback like `{{custom_values.host | "Our team"}}`. Show a link parameter with `{{url.city | "your area"}}`. Show the referring creator with `{{partner.name | "a friend"}}`.
6. Merge tags only go in page text and ordinary attributes like `alt` or `title`. Not inside `href`, `src`, `style`, `<script>` or `<style>`. The upload will say if one is in the wrong place.
7. Your scripts run, but cookies, `localStorage` and `sessionStorage` are switched off on these pages for safety. A pixel that needs its own cookie will not keep one unless the owner turns on the separate pages domain with "allow same origin".
8. To track a button or link, add `data-track="your label"`. Scrolling and link clicks are tracked without you doing anything.
9. In your own scripts, `caPage.variant` is the variation the visitor sees (A, B...) and `caPage.creator` is the referring creator's code or `null`. Use `caPage.asset('img/x.webp')` to build a path to a file from your zip.
10. A variation is a full copy of the page. Use Duplicate on the page screen, edit, upload to the copy.
11. After upload, read the warnings. A warning does not stop the save. Preview on desktop and phone, then Publish.

## 9. Migration `db/migrations/019-html-pages.sql`

Highest existing is `018-custom-fields-keys.sql`, so this is `019`. It needs `funnels` (014) and `workshop_types` (016) and fails loudly without them.

```sql
-- HTML landing pages (research/html-pages-spec.md). An html page is a funnel step with format 'html'.
DO $$ BEGIN
  IF to_regclass('funnel_steps') IS NULL OR to_regclass('workshop_types') IS NULL THEN
    RAISE EXCEPTION '019-html-pages needs 014-funnels and 016-custom-values';
  END IF;
END $$;

ALTER TABLE funnel_steps ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'blocks' CHECK (format IN ('blocks','html'));
ALTER TABLE funnel_steps ADD COLUMN IF NOT EXISTS form_mode text CHECK (form_mode IN ('marked','first','off'));
ALTER TABLE funnel_steps ADD CONSTRAINT funnel_steps_form_mode CHECK ((format = 'html') = (form_mode IS NOT NULL));

ALTER TABLE funnel_variants ADD COLUMN IF NOT EXISTS paused_at timestamptz;

-- Content addressed asset bytes, shared across versions.
CREATE TABLE IF NOT EXISTS html_assets (
  sha256 text PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bytea NOT NULL,
  size int NOT NULL CHECK (size >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Every save is a row. Never updated, never capped.
CREATE TABLE IF NOT EXISTS html_versions (
  id bigserial PRIMARY KEY,
  variant_id bigint NOT NULL REFERENCES funnel_variants(id),
  public_key text NOT NULL UNIQUE CHECK (public_key ~ '^[\w-]{43}$'),
  html text NOT NULL,
  html_sha256 text NOT NULL CHECK (html_sha256 ~ '^[0-9a-f]{64}$'),
  consent_text text CHECK (length(consent_text) <= 1000),
  source text NOT NULL CHECK (source IN ('paste','file','zip','api','restore','duplicate')),
  restored_from bigint REFERENCES html_versions(id),
  warnings jsonb NOT NULL DEFAULT '[]',
  actor text NOT NULL CHECK (length(actor) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((source = 'restore') = (restored_from IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS html_versions_variant ON html_versions(variant_id, id DESC);

CREATE TABLE IF NOT EXISTS html_version_files (
  version_id bigint NOT NULL REFERENCES html_versions(id),
  path text NOT NULL CHECK (length(path) BETWEEN 1 AND 200 AND path !~ '(^/|\\|(^|/)\.\.?(/|$))'),
  sha256 text NOT NULL REFERENCES html_assets(sha256),
  content_type text NOT NULL,
  PRIMARY KEY (version_id, path)
);

ALTER TABLE funnel_variants ADD COLUMN IF NOT EXISTS html_version_id bigint REFERENCES html_versions(id);

-- Scroll depth and click beacons. No PII: targets are data-track labels, link origin plus path, or a button name.
CREATE TABLE IF NOT EXISTS page_events (
  id bigserial PRIMARY KEY,
  view_id bigint NOT NULL REFERENCES funnel_views(id),
  kind text NOT NULL CHECK (kind IN ('scroll','click')),
  depth smallint CHECK (depth IN (25,50,75,100)),
  target text CHECK (length(target) <= 300),
  ts timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'scroll') = (depth IS NOT NULL)),
  CHECK ((kind = 'click') = (target IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS page_events_scroll ON page_events(view_id, depth) WHERE kind = 'scroll';
CREATE INDEX IF NOT EXISTS page_events_view ON page_events(view_id);
```

Owner settings are rows in the existing `platform_settings`, so no table change. Added to `SETTINGS` in `lib/platform.js` with validators and labels:

| Key | Validator | Blank means |
|---|---|---|
| `pages_html_max_bytes` | whole number above 0 | Paste, file, `page_push` and the zip's `index.html` are off |
| `pages_zip_max_bytes` | whole number above 0 | Zip upload is off |
| `pages_zip_max_files` | whole number above 0 | Zip upload is off |
| `pages_zip_max_unzipped_bytes` | whole number above 0 | Zip upload is off |
| `pages_host` | `https://` origin, host different from `PUBLIC_URL` | Pages served on the app host under `/p` |
| `pages_same_origin` | `yes` or `no`, `yes` only while `pages_host` is set | Sandbox without `allow-same-origin` |

## 10. Modules

### 10.1 `lib/html-pages.js` (owner side, no routes)
`system` is `{ pool, privacy, env }` as elsewhere.

| Export | Purpose |
|---|---|
| `LIMIT_KEYS`, `ASSET_TYPES` | Setting keys; extension to content type allowlist |
| `readZip(buf, limits)` | Section 2.3 reader. Returns `{ html, files: [{ path, bytes, type }] }` or throws 400 naming the file |
| `checkHtml(db, html, { workshopTypeId, formMode, consentText, files })` | Section 2.5. Throws on errors, returns `warnings` |
| `createPage(pool, { name, slug, workshopTypeId } \| { funnelId, stepSlug }, actor)` | New one-step funnel for a type, or a new html step in a funnel |
| `saveSettings(pool, stepId, { form_mode })` | Page setting |
| `saveVersion(pool, input)` | The one entry point for every upload method |
| `addVariant`, `duplicate`, `setSplit`, `pause`, `resume` | Section 3 |
| `publish(pool, stepId, variantId, versionId, actor)` | Section 4.3 |
| `restore(pool, stepId, variantId, versionId, actor)` | Section 4.4 |
| `versions(pool, stepId, variantId)` | Version list with live marker, warnings count, size, source, actor |
| `previewToken(env, versionId)` | Signed preview token |
| `list(pool)`, `get(pool, stepId)` | Console data |
| `stats(pool, stepId, range)` | `funnels.stats` filtered to the step's variations, plus sale rate, plus `events(pool, stepId, range)` |
| `events(pool, stepId, range)` | Per variation: views reaching 25, 50, 75, 100 percent; top click targets |

### 10.2 `lib/html-serve.js` (public side, no routes)

| Export | Purpose |
|---|---|
| `HEADERS(settings)` | Section 6.1 headers, with `allow-same-origin` per 6.2 |
| `page(system, input)` | Section 7.1. Returns `{ status, html, setCookie, cookieId }` or `{ status: 302, location }` |
| `preview(system, token)` | Section 4.2 |
| `asset(pool, publicKey, path)` | Section 6.1 asset |
| `register(system, { body, ip, registerFn })` | Section 7.3. Returns `{ location, joinToken }` |
| `event(system, body, ip)` | Section 7.2 beacon |
| `rewritePaths(html, files, base)`, `hookForms(html, mode, token, error)`, `snippet(ctx)` | Pure helpers, exported for tests |

### 10.3 Edits to existing files
- `lib/funnels.js`: `choose` skips paused and scales the bucket (section 3); `page` redirects html steps to `/p`; `publish` skips html steps and counts their published variations; `saveDraft`, `versions`, `restore` refuse html variations with 409.
- `lib/custom-values.js`: `url` namespace, `partner.name`, `checkRefs` (section 5); `usages` also scans the HTML of each variation's latest and published `html_versions`, so deleting a value a page uses is refused with 409 (CVS 1.2).
- `lib/input.js`: `cleanRegistration(b, consentText)` optional second argument; default unchanged.
- `lib/platform.js`: the six settings in section 9.
- `lib/mcp.js`: six tools and three scopes (2.4).
- `server.js`: routes in 10.4; `/mcp` body cap (2.4); `send()` gets a `pageFrames` option adding the pages origin to `frame-src` for the preview screen only; Host routing for `pages_host`.

### 10.4 Routes

| Route | Auth | Handler |
|---|---|---|
| `GET /p/:funnel`, `GET /p/:funnel/:step` (and HEAD, no view) | public | `htmlServe.page` |
| `GET /p/_a/:key/*` | public, unguessable key | `htmlServe.asset` |
| `GET /p/_preview?t=` | signed token | `htmlServe.preview` |
| `POST /p/_register` | view token (6.3) | `htmlServe.register` |
| `POST /p/_e` | view token | `htmlServe.event` |
| `GET /f/_join?t=` | join token | sets `ca_join`, 303 to the next step |
| `GET /admin/pages`, `GET /admin/pages/:stepId` | admin | list, detail |
| `POST /admin/pages/new`, `.../settings`, `.../upload`, `.../variants/new`, `.../variants/:id/duplicate`, `/pause`, `/resume`, `/winner`, `/archive`, `/publish`, `.../split`, `.../versions/:vid/restore` | admin + CSRF | 10.1 |
| `GET /admin/pages/:stepId/versions/:vid/preview` | admin | preview screen |
| `POST /api/pages/:stepId/versions` | MCP token, `pages:write` | 2.4 |

## 11. Engineering constants

| Constant | Value | Why |
|---|---|---|
| Consent text max | 1,000 chars | Column check |
| Zip entry name max | 200 chars | Column check |
| Allowed asset extensions | Section 2.3 rule 7 | Security allowlist |
| `{{url.*}}` value max | 500 chars | Same as link template param values (CVS 9) |
| `PREVIEW_MS` | 10 minutes | Preview token life |
| `EVENTS_PER_VIEW` | 50 click rows | Caps beacon spam per view |
| Beacon body max | 2,000 bytes | |
| Register body max | 20,000 bytes | Same as other public forms |
| Preview frame widths | 1280 and 390 CSS px | Desktop and a common phone viewport |
| Asset cache | 1 year, immutable | Version files never change |

## 12. Console UX

House style: paper background, navy and blue, Inter, hairlines, tables not tiles. No KPI cards, no green, no icons, no dot bullets, no blue text. Status words in ink. No subtitle prose.

Pages list (`/admin/pages`)
- One table: Page, Belongs to (workshop type name, or funnel and step), URL (copy), Status (Draft, Live), Variations (`2 live, 1 paused`), Last saved, Views, Registrations for the chosen range. Range picker uses `portal.period`.
- Actions: New page (choose workshop type or funnel step, name, slug), open row.

Page detail (`/admin/pages/:stepId`)
- Header line: page name, live URL with copy, workshop type, form setting (`Marked forms`, `First form`, `Off`) inline editable.
- Variations table: Name, Status (Draft, Live, Paused, Winner, Archived), Split %, Latest saved (time, source, who), Published version, Warnings count. Row actions: Preview, Upload new version, Duplicate, Publish latest, Pause or Resume, Declare winner, Archive. Declare winner and Archive confirm first.
- Split control under the table: two live variations get one range slider with both percentages shown; three or more get a whole number box per row with a running total and "Must total 100" until it does. One Save button posts `setSplit`.
- Versions panel per variation (opens below the row): Version, Saved, By, Source, Size, Warnings, Live marker; actions Preview, Restore, Publish this version.
- Preview screen: desktop frame and phone frame side by side, both sandboxed iframes, version picker, "Preview as creator" picker (audited), Publish button.
- Upload drawer: three tabs, Paste, File, Zip. Each shows the owner limits in force or "Set the limit in Settings to turn this on". Fields: target variation (existing or new with a name), consent text, the content. After save: the warnings list, "Saved as version N", Preview, Publish.
- Stats table for the range: Variation, Views, Unique visitors, Registrations, Attended, Sales, Registration rate (registrations divided by unique visitors), Sale rate (sales divided by unique visitors). Counts come from `funnels.stats`, so they match the funnel screens. A dash where there are no visitors. A second table: Variation, Reached 25%, 50%, 75%, 100% (share of views), Top clicks (target and count). No significance figure.

## 13. Tests

`test/html-pages.test.js`

Upload
1. Paste of a full document and of a fragment both save as version 1 with `source = 'paste'`, HTML stored byte for byte.
2. With `pages_html_max_bytes` blank, paste, file and `page_push` are refused with the "turn this on" message; a body one byte over the set limit is 413.
3. Invalid UTF-8 and a NUL byte are refused.
4. Zip with `index.html`, CSS, font and image saves; files stored once by hash; a second identical upload adds no `html_assets` rows.
5. Zip limits: one file over the count limit, one byte over the zip size limit, and a bomb (small deflate inflating past the unzipped limit) are each refused, and the bomb stops inflating at the budget (memory check on `maxOutputLength`).
6. Zip refusals, one case each: `../x.css`, `/abs.css`, `a\\b.css`, `C:x`, a symlink entry, an encrypted entry, zip64, a nested `.zip`, an `.exe` name, an ELF payload named `logo.png`, a `#!` script named `app.js`, duplicate names differing only by case, a second `.html` file, no root `index.html`.
7. Single top folder is stripped; `__MACOSX/` and `.DS_Store` are ignored.
8. Unknown merge key refused naming it; a tag inside `href`, `src`, `style`, `onclick`, `<script>` and `<style>` each refused.
9. Each warning in 2.5 fires on a crafted page and not on a clean one.

Variations and versions
10. Every save makes a new version; `html_version_id` moves; nothing is ever updated in `html_versions`.
11. Duplicate copies HTML, files and consent text into a new variation at weight 0.
12. `setSplit` refuses totals other than 100, negative and fractional weights, and archived variations.
13. Pause removes a variation from serving; the rest split in proportion; resume restores it; with all live weights at 100 assignments match `funnels.choose` before the change (existing funnel tests pass unchanged).
14. Sticky: a visitor keeps their variation after the split changes; a visitor whose variation is paused is rebucketed.
15. Publish refused without a register form or consent text while the form setting is on; allowed with the setting off.
16. Publishing an older version serves it; the latest stays the draft. Restore makes a new version with `restored_from` and does not publish.
17. Declare winner and archive work on html variations through the existing functions; stats of archived variations remain.
18. `funnels.publish` on a funnel mixing block and html steps publishes the blocks and leaves html versions alone; `saveDraft` on an html variation is 409.
19. Every owner action writes one `admin_audit` row in the same transaction; a failed action writes none.

`test/html-serve.test.js`

Serving and merge
20. Live page returns the sandbox CSP exactly, `nosniff`, `no-store`, and sets only `ca_cid`, only when absent.
21. A value `<script>alert(1)</script>"'&` renders escaped; a value holding `{{custom_values.x}}` renders literally.
22. `{{custom_values.next_session_date}}` follows the type's next session; `{{url.city | "x"}}` shows the param or the fallback; `{{partner.name}}` shows only for a verified creator.
23. Relative asset paths rewrite to `/p/_a/<key>/...`; anchors, absolute, `data:`, `mailto:` are untouched; CSS relative URLs resolve and load.
24. Asset route serves the allowlisted type with `nosniff` and sandbox CSP; an unknown key or path is 404; a draft version's assets load only by its key.
25. `/f/<funnel>/<html step>` redirects to `/p/...` keeping the query; HEAD records no view.
26. With `pages_host` set, the app host 301s `/p/*`, the pages host 404s everything else, and `allow-same-origin` appears only with `pages_same_origin = yes`.

Tracking
27. A view writes one `funnel_views` row and one touch with UTMs, click ids and session source matching `tracking.sessionSource` for the same URL; an internal step-to-step view writes no touch.
28. Beacons: scroll depths stored once each; clicks capped at `EVENTS_PER_VIEW`; a bad token is ignored with 204; no input value or element text is ever stored.

Form and registration
29. Marked forms get the action, method, enctype and two hidden inputs; unmarked forms are untouched; `first` mode hooks the first form; `off` hooks none; a `<form` inside a script or comment is not hooked.
30. Field mapping: split names, `name` with one word refused, phone aliases, unknown inputs ignored.
31. Consent unticked is refused; the stored consent text is the version's text even when the POST sends a different `consent_text`.
32. Honeypot filled stores nothing and returns the thank-you page; the rate limit returns `ca_error=wait`.
33. A creator session reaches no `/admin/pages` route and no `/api/pages` route; owner POSTs without CSRF are 403; a token without `pages:write` gets `insufficient_scope`.
34. `POST /p/_register` with `Origin: null` and no cookies registers correctly from the token alone; a forged or expired token is 400; a token for another variation cannot be swapped in.
35. `workshop_id` from another type or a closed session is refused with `ca_error=closed`; absent uses the type's next session.
36. Error return re-renders the page with the alert inside the form and records no view.
37. Success 303s through `/f/_join` to the next step, which shows the personal join link; no next step gives the thank-you page.
38. Stats: registrations, attended and sales land on the right variation and match `funnels.stats`; rates are null with no visitors.
39. A page that sets `document.cookie` or reads `localStorage` in its own script cannot read `ca_admin` (run in a headless browser if the suite has one; otherwise assert the exact CSP header and mark the browser check as manual).
40. Money: the same visitor journey through `/c/:code`, an HTML page and a Stripe sale credits the same creator with the same commission as through the built-in workshop page (fixture compare with `test/p0.test.js`); page HTML, merge tags and form fields never change `commissions`.

MCP and API
41. `page_push` saves a version and returns warnings; `page_publish` needs `pages:publish`; both write the MCP audit row with `intent`.
42. `POST /api/pages/:stepId/versions` takes `.html` and `.zip` told apart by content, refuses a foreign `Origin`, never publishes.

Both files wired through `test/index.js`.

## 14. Decisions for Brodie

1. The four upload limits (section 9). Nothing works until they are set; there are no defaults.
2. Whether to run a separate pages domain, and whether to allow same origin there so Meta and Google pixels keep their own cookies (6.2). Without it, pixel scripts still load and fire but cannot store first-party cookies.
3. The default form setting for new pages: marked forms only, or first form.
4. Who builds pages and how they get the token: a person using the console, or Claude Code pushing through `pages:write` with Brodie publishing.

## 15. Not built

- A visual editor, syntax highlighting or line numbers in the paste box. Plain textarea.
- Downloading a version back as a zip. The stored original HTML can be copied from the version panel.
- Merge tags inside CSS or JS files, and inside `<script>` or `<style>`. Use the page text or `caPage`.
- Multi-page zips. One page per upload.
- Statistical significance on variation stats.
- Asset garbage collection. Versions are kept forever, so assets are too. Shortcut: add a sweep of `html_assets` rows no version references if storage grows.
- Refilling typed form values after a failed submit (7.3 step 6).
- Pushing pages into GHL. GHL has no API to write page content (HP 1).
