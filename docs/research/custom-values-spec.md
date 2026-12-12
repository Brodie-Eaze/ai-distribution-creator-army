# Custom Values, Custom Fields and workshop link templates (Creator Army)

Build spec for `/Users/Brodie/ai-distribution-creator-army/creator-portal-build`. Written 12 Dec 2026 from:
- `research/ghl/custom-values.md` (CV), `research/ghl/custom-fields.md` (CF), `research/ghl/links-and-params.md` (LP)
- `research/platform-v2-build-spec.md` (V2), `research/journey/needs-to-build.md` (NB)
- the app as it stands: `server.js` `/c/:code` and `/w/:code` routes, `lib/store.js` `creator()`, `lib/input.js` `utm()`, `lib/views.js` `escape`, `admin_audit(action, target, detail)`, migrations `001` to `012`

Brodie's ask: links made in the admin view carry all tracking (UTMs, registrations, sales) plus custom fields. Workshop dates and times change weekly. Any number of workshop types. One change in the main portal pushes to every partner link for that workshop. Links assigned to a workshop can be reassigned.

How it works in one paragraph. GHL never pushes anything: pages, messages and links hold a tag such as `{{custom_values.workshop_date}}` and the tag is filled in when the page is served or the message is sent (CF 0, CV 6). We copy that exactly. A partner link stores only ids (template slug and partner code). Every click resolves the template's parameters against the current custom values at that moment and redirects. So editing a value, or moving a template to another workshop type, changes every partner's link on the next click, with nothing re-issued. Where GHL is flat and per location (one set of values per sub-account, numbered keys like `workshop_1_date`, CF 0, LP 4), we add a workshop type scope and computed "next session" values.

Terms. Partner means an approved person in `creators` (the people `store.approve` issues a code to). It is not a V2 packet 6 `partner_apps` row. Session means one V2 `workshops` row (one dated occurrence). Workshop type means a series that owns many sessions.

## 0. Ground rules

V2 section 0 applies in full: no invented figures, house patterns (`transaction()`, `fail()`, `admin_audit` in the same transaction, CSRF on every owner POST), PII first, no KPI cards, no green, no icons, no em or en dashes in UI copy, strict CSP, tests through `test/index.js` against real Postgres.

Specific to this spec:
1. No business defaults. No workshop type, value, template, UTM or parameter is seeded with content the owner did not type. The one seed is the `title` value, copied from the name the owner typed when creating the type.
2. Engineering constants live at the top of each module and are listed in section 9.
3. Money is untouched. Credit still comes only from the verified click id (`cid`) and `syncCommission`. No custom value, custom field or link parameter can change who is credited. A test proves it (section 10, test 30).

## 1. Custom Values (GHL behaviour, plus a workshop type scope)

### 1.1 What is copied from GHL exactly

| GHL behaviour | Source | Ours |
|---|---|---|
| Key and value pair, one shared value, referenced anywhere by key | CV 1 | Same |
| Merge syntax `{{custom_values.key}}`, API also returns `{{ custom_values.key }}` with spaces, both resolve | CV 2 | Both forms resolve. The admin table shows the no-space form, ready to copy |
| Key made from the name on create: lowercase, spaces to `_`, prefix `custom_values.` | CV 3 | Same, plus every run of characters outside `[a-z0-9]` becomes one `_`, leading and trailing `_` trimmed, max 60 chars |
| Key frozen at creation; rename changes the name only | CV 3, CF 2 | Same |
| Keys case sensitive | CV 3 | Same |
| Value is a string, no type | CV 2, LP 1.1 | Same. Max length is an engineering constant (section 9) |
| Optional folder, one folder per value, no nesting | CV 2 | Same |
| Settings screen: title, Add folder, Add custom value, tabs All values and Folders, search, columns Name, Folder, Key, Value, 20 rows per page | CV 4 | Same, plus a Scope selector (1.2) |
| Row menu Move to folder, Edit, Delete (confirm). Folder menu Rename, Delete (confirm) | CV 4 | Same |
| Bulk actions Unselect all, Bulk move to folder, Bulk delete | CV 4 | Same |
| Resolved at render time on pages, at send time in messages; messages already sent do not change | CV 6, LP 1.3 | Same |
| Workflow action Update Custom Value: one existing value per step, static text or a merge field, same scope only | CV 7, LP 1.4 | Same, as a V2 packet 4 step (1.8) |

### 1.2 Where we differ from GHL, and why

| GHL | Ours | Why |
|---|---|---|
| One scope: the sub-account (location) | Two scopes: `global` and `workshop_type` | Ten workshops a week would otherwise need ten hand-prefixed key sets (CF 0, LP 4) |
| No history | Every change writes old and new value to `config_changes` plus an `admin_audit` row | CV 7, CV 11.6 |
| No "custom value changed" trigger | Emits nothing in v1. Not needed: nothing is pushed, everything resolves live | CV 7 |
| Values dropped in raw, can carry markup | Always escaped for the context it lands in (section 5) | CV 6 flags the injection risk |
| Delete of an in-use value: help says check first, references go red in workflows | Delete is refused with 409 and the list of places that use the key | Prevents silent blanks on live pages |
| Duplicate names get a deduplicated key (INFERRED, CV 3) | A name whose generated key already exists in the same scope is refused with 400 naming the key | Predictable keys |
| No bulk edit of values | Same. One value, one dialog. Each value change previews its blast radius (section 6) | Keeps every change reviewed |
| No inline fallback syntax | `{{custom_values.key \| "text"}}` stores a fallback per occurrence | CF 7 notes GHL has defaults only in email editors |

### 1.3 Scopes and the merge syntax

- `{{custom_values.key}}`: context resolved. Inside a workshop type context (a type's link, page, session message) it looks up the type's value first, then the global value (section 4). Outside one it reads global only.
- `{{custom_values.<type-slug>.key}}`: names a workshop type directly. Lets one global page or email list several workshop types. Two segments after `custom_values.` always means type slug then key. Type slugs match `^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$`, keys match `^[a-z0-9_]{1,60}$`.
- Fallback: `{{custom_values.key | "text"}}`. The fallback is a double-quoted string, max 200 chars, without `"`, `{` or `}`. It only changes the rendered output, never the stored value (CF 7).
- Spaces inside the braces are allowed everywhere: `{{ custom_values.key | "TBC" }}`.
- One pass. A value that itself contains `{{...}}` is output as text and never expanded again. This blocks loops and value-to-value injection.

### 1.4 Computed values (per workshop type, read only)

Computed from the type's sessions each time the context is built. They sit above owner values with the same key (section 4), so an owner can keep a manual `next_session_date` as a fallback for weeks when no session row exists, and the computed value takes over as soon as one does.

The next session is `SELECT ... FROM workshops WHERE workshop_type_id=$1 AND status='scheduled' AND starts_at > now() ORDER BY starts_at LIMIT 1`.

| Key | Value |
|---|---|
| `next_session_id` | `workshops.id` |
| `next_session_starts_at` | ISO 8601 with offset, in the session's timezone |
| `next_session_date` | Date in the session's timezone, formatted with the type's `display_locale` |
| `next_session_time` | Time in the session's timezone, formatted with the type's `display_locale` |
| `next_session_timezone` | `workshops.timezone` (IANA name) |
| `next_session_title` | `workshops.title` |

Format rule: `workshop_types.display_locale` is a BCP 47 tag the owner sets, validated with `Intl.DateTimeFormat.supportedLocalesOf`. Blank means ISO output (`YYYY-MM-DD` and `HH:mm`, 24 hour). No locale is assumed. GHL itself only renders US dates and 12 hour time (LP 1.4).

When there is no upcoming session, every computed key is missing and the normal fallback order runs (section 4). The next session rolls over at the session's start instant because the cache entry expires then (5.3).

Note on `zoom_link`. A type can hold an owner-set `zoom_link` value, as asked. V2 deliberately gives each registrant a personal Zoom join link (V2 1.4, NB item 7) so attendance can be matched. A shared link shown on a public page lets people join without registering, and they land in the unmatched queue (NB A10). The value screen shows that sentence under any key containing `zoom`.

### 1.5 Owner-set values per workshop type

On creating a type the app creates one value, `title`, with the name the owner typed. Every other value (host, zoom_link, time copy, anything) is added by the owner with Add custom value in that type's scope. Nothing else is seeded.

### 1.6 Where custom values resolve

| Surface | Render mode (section 5) | When | Notes |
|---|---|---|---|
| Funnel pages (V2 packet 2): `hero.heading`, `hero.subheading`, `hero.eyebrow`, `text.heading`, `text.body`, `list.items`, `faq.items`, `quote.text` | `html` | Every request (`Cache-Control: no-store`, already V2 2.5) | Funnel has an optional `workshop_type_id`. Never allowed in `href`, `src` or `alt` |
| Built-in workshop page `/w`, `/w/:code` | `html` | Every request | Type context from `?type=<slug>` |
| SEO title and description (V2 2.3) | `html` | Every request | |
| Forms: hidden field default value | `text` | Page render | 2.4 |
| Message templates, email subject | `subject` | When the outbox queues the message (V2 0.3) | Queue happens at the reminder's due time (V2 1.7), so text is current to that minute. A row held by quiet hours keeps the text from queue time |
| Message templates, email and SMS body | `text` | Same | V2 emails are plain text |
| Workflow step text fields (V2 packet 4) | per field: `text`, `subject`, or `json` for webhook bodies | When the step runs | |
| Link template parameter values | `query` | Every click on `/w/:t/:code` | Section 3 |

Save time checks (same rule as V2 0.4): saving a template, funnel draft, workflow or link template that names a key that does not exist in any reachable scope fails with 400 naming the key. Inline fallbacks do not excuse an unknown key, only an empty one.

Send time rule for messages (V2 0.4): a key with no value and no fallback fails that message as `failed` with `last_error` naming the key. Pages render the fallback or an empty string, as GHL does (CV 6). Links omit the parameter (3.5).

### 1.7 Folders

One table `folders` serves custom values and custom fields (`kind`). A custom value folder belongs to one scope. Folders are one level deep (CV 2). Deleting a folder that still has values is refused; move them first. Position steps by 50 like GHL field positions (CF 1).

### 1.8 Workflow step `update_custom_value` (only once V2 packet 4 ships)

GHL fields (LP 1.4): Custom Value (pick one existing), Current Value (read only), New Value (static text or a merge field), optional "only if current value equals". One value per step. It runs the same `save` as the admin form, inside the run's transaction, so it writes `config_changes` with `actor = 'workflow:<run id>'` and invalidates the cache. It cannot create or delete a value. It cannot write a computed key.

## 2. Custom Fields (GHL behaviour)

### 2.1 Models

| GHL model | Ours | Holds |
|---|---|---|
| `contact` | `contact` | One value per person, latest write wins. Example: company name |
| `opportunity` | `registration` | One value per sign-up. Example: which template, partner tier or session copy the link carried |

`model` is fixed at creation (CF 1). The same name may exist on both models with different keys (CF 1).

### 2.2 Definition

Fields copied from the GHL object (CF 1): `name`, `model`, `field_key` (generated like 1.1 with the model prefix, `contact.<key>` or `registration.<key>`, frozen), `placeholder` (not a default, CF 5), `data_type`, `options` (string array), `folder_id`, `position` (step 50). Ours added: `query_key` (GHL's Unique Key or Query Key, CF 6.2; defaults to the key without prefix, editable until the field has a value anywhere, then locked), `capture` (boolean: render as a hidden field on the built-in `/w` form).

### 2.3 Types

GHL `dataType` names are kept letter for letter, including `MONETORY`, so a GHL sync can map them without translation (CF 3).

| data_type | Validation on write | Built |
|---|---|---|
| TEXT | string, max 200 | Yes |
| LARGE_TEXT | string, max 5,000 | Yes |
| NUMERICAL | integer | Yes |
| FLOAT | finite number | Yes |
| MONETORY | finite number, 2 decimal places | Yes |
| PHONE | same check as the registration phone in `lib/input.js` | Yes |
| EMAIL | same check as the registration email | Yes |
| SINGLE_OPTIONS, RADIO | one of `options` | Yes |
| MULTIPLE_OPTIONS, CHECKBOX | array, each one of `options` | Yes |
| DATE | `YYYY-MM-DD`, real date | Yes |
| DATE_TIME | ISO 8601 with offset | Yes |
| URL | https only, max 500 | Yes |
| TEXTBOX_LIST, FILE_UPLOAD, SIGNATURE, USER, RICH_TEXT, TIME | | No. Nothing in the ask needs them; FILE_UPLOAD needs storage, USER needs team logins (NB item 21), RICH_TEXT needs an HTML sanitiser |

Deleting an option keeps old values on records and removes it from new selections; the edit form shows how many records hold it first (CF 3).

### 2.4 Forms and hidden fields

- A funnel `form` block (V2 2.3) gains `fields`: up to 20 entries `{ field_key, hidden, label, default }`. Visible fields render as inputs by type. Hidden fields render as `<input type="hidden">`.
- Prefill from the URL, server side (CF 6.2, LP 3.2): when the page is served, any field whose `query_key` equals a query parameter name (case sensitive, as GHL forms are) gets that value, cut to the type's max. No client script is needed, which keeps CSP strict and avoids GHL's iframe and popup prefill gaps.
- Else `default`, which may contain custom value tags rendered in `text` mode at page render.
- Carrying forward across steps: V2 already carries tracking through the `ca_cid` cookie. Hidden field values seen on the first landing are also kept in a signed cookie `ca_cf` (`signSession`, role `cf`, 30 minutes, Path `/`, HttpOnly, SameSite Lax, max 2 KB) so a two-step funnel does not lose them (LP 3.3 notes GHL loses typed-URL params).
- On submit every listed field is validated by type. A bad hidden value is dropped, not refused, so a tampered URL never blocks a real sign-up. A bad visible value is a 400 naming the field.
- Writes: `registration` fields go to `registrations.custom_fields_enc`; `contact` fields merge into `contacts.custom_fields_enc`, inside the `store.register` transaction.
- The built-in `/w` form renders every `registration` field with `capture = true` as hidden, prefilled the same way.
- GHL registration hook: `/hooks/ghl/registered` already parses `page_url`. It also reads every `capture = true` field's `query_key` from that query string and stores them the same way. So a template parameter survives a GHL-hosted page too, provided GHL has a matching hidden field (LP 6 constraint).
- Visitor-supplied hidden values are display and reporting data only. Credit stays on the verified `cid` (LP 6).

### 2.5 Storage and privacy

Values are stored encrypted as one JSON object per row: `contacts.custom_fields_enc` (context `contacts.custom_fields`) and `registrations.custom_fields_enc` (context `registrations.custom_fields`). A free text field can hold PII, so all values are treated as PII. Shortcut: no per-field index, so no smart-list filtering on custom field values; add an HMAC column per filterable field when a filter is needed.

### 2.6 Merge fields

- `{{contact.<key>}}` and `{{registration.<key>}}`, both with the inline fallback form `{{contact.company | "your team"}}`.
- Built-in contact fields keep V2's names (`{{first_name}}` and the rest of V2 0.4); the new namespaces sit beside them.
- Allowed only where a contact exists: message templates and workflow steps. Never on public pages (a page cannot know who is reading it; GHL's page behaviour here reads browser storage, CV 6, and we do not copy that).
- `{{partner.code}}` is the one partner field, allowed in link template parameters and in messages to creators. No partner name or contact detail goes in a URL.

### 2.7 Settings screen

`/admin/custom-fields`: tabs Contact and Registration, then the GHL layout (CF 4): folders as sections, columns Name, Key, Type, Query key, Capture. Add field dialog: Name, Type, Placeholder, Options (for option types), Folder, Query key, Capture. Delete refused while any template, funnel form or workflow references the key (same 409 as 1.2).

## 3. Workshop types and link templates

### 3.1 Workshop types

- `workshop_types`: `slug` (frozen after create), `name`, `display_locale`, `status` (`active`, `archived`).
- Sessions are V2 `workshops` rows with a new `workshop_type_id`. Any number of types, any number of sessions per type.
- `/admin/workshop-types`: table Name, Slug, Next session (from 1.4, or "None scheduled"), Upcoming sessions, Templates, Partner links. Row opens the type: its sessions (V2 packet 1 screens filtered by type), its custom values (the 1.1 screen with scope preset), its templates.
- "Copy to next week" on a session creates a draft session with the same fields and `starts_at` plus 7 days in the session's timezone (wall clock kept across a daylight saving change). It goes through the normal V2 schedule step; nothing is created on Zoom until the owner schedules it.
- Archiving a type is refused while any active template points at it; reassign the templates first (3.4).

### 3.2 Link templates

A template is the owner's definition of one link. Every approved partner gets that link automatically.

Fields:
- `name`, `slug` (frozen after create, `^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$`, unique).
- `workshop_type_id` (the type whose values and sessions the link resolves against).
- `destination`: `app` (the in-app registration page for the type, `/w?type=<slug>`, or the type's funnel when one is set) or `url` (a fixed https URL, for example the GHL workshop page). The URL is validated like V2 image URLs and can contain no tags: only parameter values are dynamic.
- `params`: ordered list of `{ key, value }`, max 30. `key` matches `^[A-Za-z0-9_.-]{1,40}$`. `value` max 500, may contain `{{custom_values...}}` and `{{partner.code}}` tags with inline fallbacks. UTMs are ordinary params (`utm_source`, `utm_medium`, `utm_campaign`, `utm_content`, `utm_term`), entered by the owner.
- Reserved keys refused at save: `creator`, `cid` (the GHL hook contract in `server.js` `ghlLink` appends them on every redirect).
- `status`: `active`, `archived`. Archived links still log the click and send the visitor to the type's `app` page, so a link a partner already posted never 404s.

### 3.3 Partner links

- URL: `PUBLIC_URL/w/<template slug>/<partner code>`. Both parts are frozen, so the link is permanent.
- The task text suggested `/w/:type/:code`. The path uses the template slug instead, because a type slug in the URL would change every posted link when a template is reassigned to another type. Reassignment then would break links instead of moving them.
- No row per link. The set of partner links is every active template times every active creator. Creating a template or approving a partner gives the links at once with no generation step.
- Per-partner overrides: `link_overrides(template_id, creator_id, params, disabled)`. `params` replaces template params by key or adds new ones, same validation and tag rules. `disabled` sends that partner's clicks on this template to the type's `app` page with credit still logged, so a partner who posted it is not left with a dead link.
- Partner hub: `/hub/links` gains a "Workshop links" table: template name, workshop type name, next session (1.4, partner-facing date only), the link, a copy button. Partners never see params or overrides.
- Owner: `/admin/link-templates` table Name, Slug, Workshop type, Params, Partner links, Clicks 30 days, Registrations 30 days, Seats 30 days (counts from `clicks.link_template_id` joined to the existing registration and payment attribution; numbers in the table, no tiles). Export CSV: partner code, partner display name, template, link. That CSV is what gets sent to newly approved partners.

### 3.4 Click flow `GET /w/:t/:code`

Matched before the existing `/w(?:/([a-z0-9-]*))?/?$` route, which stays as it is for one-segment paths.

1. `store.creator(code)` (active only, as `/c/` does). Unknown code or unknown template slug: the same 302 to `/w/` that `/c/` gives.
2. Refactor the body of `/c/:code` into one `trackClick(req, res, creator, extra)` used by both routes, so cookies (`ca_ref`, `ca_cid`), `store.click`, the V2 touch and `link.clicked` event are identical. `extra.linkTemplateId` is written to the new `clicks.link_template_id`.
3. Build the context: `customValues.context(pool, { workshopTypeId })` plus `partner.code`.
4. Query string, in this order, later keys replacing earlier ones:
   1. incoming `utm_*` keys, through the existing `utm()` sanitiser (lets a partner add `?utm_source=tiktok` the way `/c/` allows today);
   2. template params, rendered in `query` mode;
   3. the partner's override params, rendered in `query` mode;
   4. `creator=<code>` and `cid=<click id>` (always last, cannot be replaced).
5. A param whose value renders empty with no fallback is left out, not sent as `key=`.
6. If the whole URL is over the 2,000 char constant (LP 6 keeps queries under 2 KB), redirect with step 4.1 and 4.4 keys only. The regenerate check (3.6) reports it.
7. `302`, `Cache-Control: no-store`, so no browser, proxy or link preview caches an old destination.
8. `HEAD` returns the same redirect without logging a click (as `/c/` does today).

### 3.5 Reassigning a template

`POST /admin/link-templates/:id/reassign` with `workshop_type_id`. Two steps, like every change in section 6: preview (affected partner links, sample before and after URLs), then confirm. On confirm only `link_templates.workshop_type_id` changes. Every partner link follows on the next click, because nothing else stored the old type.

### 3.6 Bulk regenerate

Partner URLs never change, so "regenerate" re-resolves every partner link of the selected templates (or all) against current values without logging clicks, and returns a table of problems: missing values with no fallback (by key and partner count), links over the length constant, disabled overrides, templates pointing at an archived type, types with no upcoming session. It writes `link_templates.checked_at` and one `admin_audit` row. It is also run automatically as part of every preview in section 6, so a change that would blank a parameter shows that before it is confirmed.

## 4. Resolution order

For a key inside a workshop type context, first match wins:

1. Computed value for the type (1.4), when present.
2. The type's owner value (`scope = 'workshop_type'`).
3. The global owner value (`scope = 'global'`).
4. The inline fallback in the tag.
5. Missing: page renders empty, message fails naming the key, link omits the param.

Outside a workshop type context steps 1 and 2 are skipped. A type-qualified tag (`{{custom_values.<slug>.key}}`) uses that type's context regardless of where it appears.

For link query strings, section 3.4 step 4 order applies to whole parameters; each parameter's value uses the order above.

An empty string value counts as missing (GHL leaves `value` out when empty, CV 2).

Contact and registration fields: the record's value, then the inline fallback, then missing.

## 5. Escaping and caching

### 5.1 Render modes

`render(text, ctx, mode)` is one pure function. Each substituted value is escaped for the mode; the text around the tags is left to the caller's own rules.

| Mode | Used for | Rule |
|---|---|---|
| `html` | Page text | Same `escape` as `lib/views.js` (`& < > " '`). Newlines are left for the block's own paragraph rule. No raw HTML mode exists: no surface renders owner HTML under the CSP |
| `text` | Email and SMS bodies, form defaults | Value as is |
| `subject` | Email subject, any header-like field | Control characters, CR and LF removed |
| `query` | Link param values | Value as is; the caller sets it with `URLSearchParams.set`, which encodes exactly once. Never pre-encode |
| `json` | Workflow webhook bodies | `JSON.stringify` of the string, inserted without quotes added by the template |

Tags are never allowed inside an `href`, `src`, `alt`, a destination URL or a URL path. That keeps every value out of attribute and URL-structure positions.

### 5.2 Single pass

Tags are matched once over the source text with one regex. Output is never rescanned, so a value containing `{{custom_values.x}}` or `{{contact.email}}` renders as that literal text (escaped in `html` mode).

### 5.3 Cache and invalidation

- `context()` builds a per-process `Map` entry per scope (global, or one workshop type) holding owner values and the computed next session.
- Entry life: the TTL constant (section 9) or the next session's `starts_at`, whichever is sooner, so "next session" rolls over at the start instant.
- On every committed write to `custom_values`, `workshop_types`, `workshops` (packet 1 save, schedule, cancel) or `link_templates`, the writing transaction runs `SELECT pg_notify('ca_config', '<scope>')`. Postgres delivers notifies only after commit.
- Each process holds one dedicated `LISTEN ca_config` client from the pool, opened in `lib/runtime.js` next to the existing timers. On a notify it drops that scope (or all, for `global`). On a lost connection it clears the whole cache and reconnects; the TTL bounds staleness meanwhile.
- The writing process also clears its own entry directly, so the owner who saves sees the change on their very next request.
- Result: a change is live on all Railway replicas within the notify round trip, and within the TTL at worst.
- Link templates and overrides are read fresh per click (one indexed query each). Shortcut: not cached; cache them under the same notify channel if click volume makes the query show up in timings.
- HTTP: `/w/:t/:code`, `/w`, `/f/*` send `no-store`. Nothing is baked into a stored page.

## 6. Change log, audit and preview

Every owner change to a custom value, folder, custom field, workshop type, template or override goes through preview then confirm.

1. `POST .../preview` returns a page with:
   - what changes (old and new value, or old and new type);
   - affected partner links: count of (active template, active partner) pairs whose resolved URL would differ, minus disabled overrides, plus up to 3 sample URLs before and after (partner codes only);
   - affected pages and messages: count and names of funnels, message templates, workflows and link templates whose text references the key (the usage scan below);
   - the regenerate problems (3.6) that the change would create;
   - a hidden `rev` = the row's current `updated_at`.
2. `POST .../save` needs `confirm=on` and the same `rev`. If the row changed since the preview, 409 "Changed since preview" and nothing is written.
3. The save transaction writes the change, one `config_changes` row (`entity`, `entity_id`, `before`, `after`, `affected_links`, `actor`), one `admin_audit` row (`action` such as `custom value update`, `target` the key or slug, `detail` the affected link count), then `pg_notify`.
4. `/admin/changes`: table Time, What, Key or slug, Before, After, Links affected, Actor. Filter by entity. `actor` is `owner` until team logins exist (NB item 21), then the user id.

Usage scan: `usages(db, ref)` searches `message_templates.subject` and `body`, `funnel_variants.draft` and published `funnel_versions.content`, workflow definitions, `link_templates.params` and `link_overrides.params` for the tag text. Shortcut: a text `LIKE` scan per call, fine for owner-sized row counts; add a `custom_value_refs` table maintained on save when any of those tables reaches tens of thousands of rows. The same scan backs the 409 on delete (1.2).

## 7. Migrations

Ordering. Migrations apply in filename order (`lib/db.js`). These two depend on V2 packet 1 (`workshops`) and packet 0 (`contacts`, present as `010-platform-foundations.sql`). The repo has already used `010` to `012`, so V2's planned `012-workshops` to `015-workflows` must land as `013` to `015` before these, and V2's own `016-notifications.sql` and `017-partners.sql` move to `018` and `019`. 016 refuses to run if `workshops` is missing (first statement below), so a wrong order fails loudly.

### 7.1 `db/migrations/016-custom-values.sql`

```sql
DO $$ BEGIN
  IF to_regclass('workshops') IS NULL OR to_regclass('contacts') IS NULL THEN
    RAISE EXCEPTION '016-custom-values needs workshops (V2 packet 1) and contacts (V2 packet 0)';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS workshop_types (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  display_locale text CHECK (length(display_locale) BETWEEN 2 AND 35),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS workshop_type_id bigint REFERENCES workshop_types(id);
CREATE INDEX IF NOT EXISTS workshops_type_next ON workshops(workshop_type_id, starts_at) WHERE status = 'scheduled';

-- One level of folders, for custom values (per scope) and custom fields (per model).
CREATE TABLE IF NOT EXISTS folders (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('custom_values','custom_fields')),
  workshop_type_id bigint REFERENCES workshop_types(id),          -- custom_values in a type scope only
  model text CHECK (model IN ('contact','registration')),          -- custom_fields only
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  position int NOT NULL CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'custom_fields') = (model IS NOT NULL)),
  CHECK (kind = 'custom_values' OR workshop_type_id IS NULL)
);

CREATE TABLE IF NOT EXISTS custom_values (
  id bigserial PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('global','workshop_type')),
  workshop_type_id bigint REFERENCES workshop_types(id),
  key text NOT NULL CHECK (key ~ '^[a-z0-9_]{1,60}$'),             -- frozen: no UPDATE of key in code
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  value text NOT NULL DEFAULT '' CHECK (length(value) <= 5000),
  folder_id bigint REFERENCES folders(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'workshop_type') = (workshop_type_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_values_key ON custom_values(COALESCE(workshop_type_id, 0), key);

CREATE TABLE IF NOT EXISTS custom_fields (
  id bigserial PRIMARY KEY,
  model text NOT NULL CHECK (model IN ('contact','registration')),  -- fixed after create
  key text NOT NULL CHECK (key ~ '^[a-z0-9_]{1,60}$'),             -- merge tag {{<model>.<key>}}, frozen
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  data_type text NOT NULL CHECK (data_type IN ('TEXT','LARGE_TEXT','NUMERICAL','FLOAT','MONETORY','PHONE','EMAIL',
    'SINGLE_OPTIONS','MULTIPLE_OPTIONS','RADIO','CHECKBOX','DATE','DATE_TIME','URL')),
  placeholder text NOT NULL DEFAULT '' CHECK (length(placeholder) <= 120),
  options text[] NOT NULL DEFAULT '{}' CHECK (cardinality(options) <= 100),
  query_key text NOT NULL CHECK (query_key ~ '^[A-Za-z0-9_.-]{1,60}$'),
  capture boolean NOT NULL DEFAULT false,
  folder_id bigint REFERENCES folders(id),
  position int NOT NULL CHECK (position >= 0),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model, key),
  CHECK (data_type IN ('SINGLE_OPTIONS','MULTIPLE_OPTIONS','RADIO','CHECKBOX') OR cardinality(options) = 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_fields_query_key ON custom_fields(model, query_key) WHERE deleted_at IS NULL;

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS custom_fields_enc text;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS custom_fields_enc text;

-- Before and after for every owner config change. GHL keeps no history (CV 7).
CREATE TABLE IF NOT EXISTS config_changes (
  id bigserial PRIMARY KEY,
  entity text NOT NULL CHECK (entity IN ('custom_value','folder','custom_field','workshop_type','link_template','link_override')),
  entity_id bigint NOT NULL,
  ref text NOT NULL CHECK (length(ref) <= 200),                     -- key, slug or partner code, never PII
  before jsonb,
  after jsonb,
  affected_links int CHECK (affected_links >= 0),
  actor text NOT NULL CHECK (length(actor) <= 80),
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS config_changes_entity ON config_changes(entity, entity_id, ts DESC);
```

### 7.2 `db/migrations/017-link-templates.sql`

```sql
CREATE TABLE IF NOT EXISTS link_templates (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),  -- frozen
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  workshop_type_id bigint NOT NULL REFERENCES workshop_types(id),
  destination text NOT NULL CHECK (destination IN ('app','url')),
  destination_url text CHECK (destination_url ~ '^https://[^\s{}]+$' AND length(destination_url) <= 500),
  params jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(params) = 'array' AND jsonb_array_length(params) <= 30),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((destination = 'url') = (destination_url IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS link_templates_type ON link_templates(workshop_type_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS link_overrides (
  template_id bigint NOT NULL REFERENCES link_templates(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  params jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(params) = 'array' AND jsonb_array_length(params) <= 30),
  disabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id, creator_id)
);

ALTER TABLE clicks ADD COLUMN IF NOT EXISTS link_template_id bigint REFERENCES link_templates(id);
CREATE INDEX IF NOT EXISTS clicks_template ON clicks(link_template_id, ts) WHERE link_template_id IS NOT NULL;

-- Funnels can sit in a workshop type context (only if V2 packet 2 has shipped).
DO $$ BEGIN
  IF to_regclass('funnels') IS NOT NULL THEN
    ALTER TABLE funnels ADD COLUMN IF NOT EXISTS workshop_type_id bigint REFERENCES workshop_types(id);
  END IF;
END $$;
```

Param item shape, validated in code (a CHECK cannot walk the array cheaply): `{ "key": "<^[A-Za-z0-9_.-]{1,40}$, not creator or cid>", "value": "<string, max 500>" }`, keys unique within one list.

## 8. Modules

### 8.1 `lib/custom-values.js`

One merge engine for values and fields, so every surface renders through one function.

| Export | What |
|---|---|
| `keyFrom(name)` | Key rule from 1.1. Throws 400 on an empty result |
| `parse(text)` | Returns the tags in a text: `{ ns, type, key, fallback, raw }[]` |
| `render(text, ctx, mode)` | Pure. Section 5. Returns `{ out, missing: [keys] }` |
| `context(pool, { workshopTypeId })` | Cached resolved map (5.3): computed, type, global, plus type-qualified lookups on demand |
| `checkRefs(db, text, { allow })` | Save-time check: unknown keys and disallowed namespaces (for example `contact.*` on a page) give 400 naming them |
| `list`, `save`, `remove`, `move` | Custom values CRUD in one transaction each, with `config_changes`, `admin_audit`, `pg_notify`. `save` never updates `key` |
| `folders.*` | Create, rename, delete (refused when not empty), reorder |
| `fields.*` | Custom field CRUD (2.2), `validate(field, raw)` per type (2.3), `formFields(block, query, cookie)` for prefill (2.4), `write(db, privacy, { contactId, registrationId }, values)` |
| `usages(db, ref)` | Section 6 scan |
| `listen(pool)`, `invalidate(scope)` | 5.3 |

### 8.2 `lib/link-templates.js`

| Export | What |
|---|---|
| `list`, `get`, `save`, `archive` | Template CRUD with param validation (3.2, 7.2) and `checkRefs` |
| `override(db, templateId, creatorId, b)` | Per-partner params and disabled flag |
| `resolve(pool, template, creator, { incoming, clickId, override })` | Section 3.4 steps 3 to 6. Returns `{ url, omitted: [keys], truncated }` |
| `preview(pool, change)` | Section 6 step 1: counts, samples, problems, `rev` |
| `reassign(db, id, workshopTypeId, rev)` | Section 3.5 |
| `regenerate(pool, ids)` | Section 3.6 |
| `partnerLinks(pool, creatorId)` | Hub table rows (3.3) |
| `exportCsv(pool, templateIds)` | Owner CSV (3.3) |

### 8.3 Edits to existing files

| File | Change |
|---|---|
| `server.js` | `trackClick` lifted out of `/c/:code` (behaviour unchanged, existing tests pass); new `GET /w/:t/:code` before the `/w` route; admin routes in 8.4; `/hub/links` table; `/hooks/ghl/registered` capture (2.4) |
| `lib/store.js` | `click()` accepts `linkTemplateId`; `register()` accepts custom field values and writes them in its transaction |
| `lib/views.js`, funnel renderer | `render(..., 'html')` on the fields in 1.6; hidden captured fields on `/w` |
| Outbox and workflow runner (V2 0.2, 4.8) | Call `render` with the registration's workshop type context |
| `lib/runtime.js` | `customValues.listen(pool)` |

### 8.4 Routes

| Method and path | Who |
|---|---|
| GET `/admin/custom-values?scope=global\|<type slug>&q=&folder=` | owner |
| POST `/admin/custom-values/preview`, `/save`, `/:id/delete`, `/bulk` (move, delete) | owner |
| POST `/admin/folders/save`, `/:id/rename`, `/:id/delete` | owner |
| GET `/admin/custom-fields?model=`; POST `/admin/custom-fields/save`, `/:id/delete` | owner |
| GET `/admin/workshop-types`, `/admin/workshop-types/:id`; POST `/admin/workshop-types/save`, `/:id/archive` | owner |
| POST `/admin/workshops/:id/copy-next-week` | owner |
| GET `/admin/link-templates`, `/admin/link-templates/:id`; POST `/save`, `/preview`, `/:id/reassign`, `/:id/archive`, `/regenerate`, `/:id/overrides/:creatorId/save` | owner |
| GET `/admin/link-templates/export.csv?ids=` | owner, audited |
| GET `/admin/changes` | owner |
| GET `/w/:t/:code` | public |

## 9. Engineering constants

| Constant | Value | Where |
|---|---|---|
| Custom value max length | 5,000 chars | `custom-values.js`, CHECK |
| Key max length | 60 chars | both |
| Fallback max length | 200 chars | `custom-values.js` |
| Context cache TTL | 5 s | `custom-values.js` |
| Params per template or override | 30 | `link-templates.js`, CHECK |
| Param value max | 500 chars | `link-templates.js` |
| Redirect URL max | 2,000 chars | `link-templates.js` (LP 6) |
| Fields per form block | 20 | funnel block schema |
| `ca_cf` cookie max and life | 2 KB, 30 minutes | `custom-values.js` |
| Folder position step | 50 | both (CF 1) |
| Settings table page size | 20 | views (CV 4) |

## 10. Tests

`test/custom-values.test.js`

Syntax and keys
1. `keyFrom`: "Next Session Date" gives `next_session_date`; "Who referred you?" gives `who_referred_you`; all-symbol names give 400.
2. Renaming a value keeps its key; a second value whose name generates an existing key in the same scope gives 400; the same key in global and a type scope is allowed.
3. `{{custom_values.k}}`, `{{ custom_values.k }}` and `{{custom_values.k | "x"}}` all parse; `{{Custom_Values.k}}` does not resolve (case sensitive).

Resolution
4. Order: computed beats type beats global beats fallback; empty string counts as missing.
5. Type-qualified tag resolves that type from a global page.
6. Computed next session: picks the earliest future `scheduled` session of the type only; ignores drafts, cancelled, past and other types; none gives missing.
7. `display_locale` blank gives ISO date and 24 hour time in the session's timezone; a set locale formats with `Intl`; an invalid locale is refused at save.
8. Missing key: page renders the fallback or empty; message is `failed` naming the key; link omits the param.

Escaping
9. A value `<script>alert(1)</script>"'&` renders escaped in `html` mode on a funnel block and `/w`.
10. A value with CR and LF renders without them in `subject` mode.
11. A value `a&b=c d` in a link param arrives as one param `a&b=c d` after one decode (no double encoding, no param injection).
12. A value containing `{{custom_values.other}}` or `{{contact.email}}` renders literally (single pass).
13. Saving a template, funnel or link with an unknown key gives 400 naming it; `{{contact.*}}` on a funnel page gives 400.

Cache
14. After a save, the same process sees the new value on the next call.
15. Two pools (simulating two replicas): a save on one is seen by the other after the notify, without waiting for the TTL; with the listener stopped it is seen after the TTL.
16. The computed next session rolls to the following session once `starts_at` passes (fake clock), without any write.

Changes and audit
17. Every value save writes one `config_changes` row with before and after and one `admin_audit` row in the same transaction; a failed save writes neither.
18. Save with a stale `rev` gives 409 and writes nothing.
19. Delete of a value used by a template, funnel, message template or link template gives 409 listing the uses.
20. Admin routes without the admin cookie redirect or 401; POSTs without CSRF give 403; a creator session reaches none of them.

Custom fields
21. Each built type accepts a valid value and rejects an invalid one; option types reject unknown options.
22. Hidden field prefilled from `?query_key=`, case sensitive; a bad hidden value is dropped and the registration still succeeds; a bad visible value gives 400.
23. Values stored only encrypted; the plaintext does not appear in `registrations` or `contacts` rows.
24. `/hooks/ghl/registered` with a `page_url` carrying a captured `query_key` stores the value on the registration.
25. Deleting an option keeps old record values and shows the holding count.

`test/link-templates.test.js`

26. Approving a creator makes their link for every active template work at once; creating a template makes it work for every active creator at once.
27. Click on `/w/<t>/<code>`: one `clicks` row with `link_template_id`, same cookies as `/c/`, redirect carries template params resolved, then override params, then `creator` and `cid` last; `creator` and `cid` cannot be set by a template or override (400 at save).
28. Editing a global or type value changes the redirect of every partner link that uses it on the next click; no link row is touched.
29. Reassigning a template to another type: preview count equals active creators minus disabled overrides; after confirm every partner link resolves against the new type; the URL path is unchanged.
30. Money: a click on a template link, registration and Stripe sale credit the same creator with the same commission as the same journey through `/c/` (fixture compare with `test/p0.test.js`); hidden custom field values and template params never change `commissions`.
31. Unknown template or code gives the `/c/` dead link redirect; archived template and disabled override still log the click and send to the type's app page.
32. Over-length URL falls back to UTMs plus `creator` and `cid`, and `regenerate` reports it.
33. `regenerate` logs no clicks and reports missing values, archived types and types with no upcoming session.
34. `HEAD /w/<t>/<code>` logs no click.
35. Partner hub shows only that creator's links and never shows params or overrides; another creator's override is never visible (IDOR).
36. CSV export needs the admin session and writes an audit row.
37. Existing `/w/:code` and `/c/:code` tests pass unchanged after the `trackClick` refactor.

Both files wired through `test/index.js`.

## 11. Decisions for Brodie

1. The workshop types to create and their names. Nothing is seeded.
2. Per type: `display_locale` for dates and times, or blank for ISO.
3. Per template: UTMs and params, and whether it lands on the app page or the GHL page. If GHL, a hidden field per param on the GHL form, or the value is lost after the first page (LP 6).
4. Whether a shared Zoom link belongs in a public custom value at all, given personal join links (1.4 note).
5. Whether partners may add their own `utm_source` to a template link (current behaviour on `/c/` allows it; 3.4 step 4.1 keeps it).

## 12. Not built

- Custom field types TEXTBOX_LIST, FILE_UPLOAD, SIGNATURE, USER, RICH_TEXT, TIME (2.3).
- Raw HTML custom values (5.1).
- Smart-list filtering on custom field values (2.5 shortcut).
- A "custom value changed" workflow trigger (GHL lacks it too; nothing needs it while everything resolves live).
- Rotating a partner's code or a template slug. Both are frozen so posted links never break.
- Pushing values into GHL Custom Values. Only needed if GHL emails must show the same date (CF 10.7, LP 6); GHL messages already sent never change either way.
- Recurring session rules beyond "Copy to next week".
