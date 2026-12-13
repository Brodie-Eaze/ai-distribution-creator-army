# Creator Army affiliate build spec

What to build so that onboarding, emails, the agreement, links, tracking, workshop dates and link control work the way the leading affiliate platforms do it. The evidence for each choice is in [RESEARCH.md](RESEARCH.md), section by section.

Written 14 Dec 2026 against the `wire-engines` branch. Everything here extends what is already built. Nothing replaces the commission rules in `backend/lib/rules.js`.

Fixed rules that do not change:

- 5% (500 basis points) of cash collected net of Stripe fees. Per-creator rate override fixed on the commission when it is created.
- Last valid click inside 90 days before the payment wins.
- 14 day hold, then payable.
- Refunds reverse in proportion. A refund after payout becomes an amount owed back.
- Creators see "commission" and a dollar amount only. Rate, gross, fees and net stay in the admin console.
- Money is integer cents. The system never moves money. Stripe is read only. Code never writes to GoHighLevel.

## Contents

1. Data model
2. Routes
3. Onboarding
4. Emails
5. The agreement
6. Links
7. Tracking rules
8. Workshop dates, Zoom and custom values
9. Admin: Links control
10. Creator portal and iPhone app
11. Test plan
12. Decisions for the owner
13. Build order

---

## 1. Data model

One new migration, `database/migrations/033-affiliate.sql`. Every statement is additive. Existing columns keep working, so the migration can ship before the code that uses it.

### 1.1 Vanity slugs

```sql
-- One live slug per creator. A retired slug keeps redirecting to the same creator, because posts cannot be edited.
CREATE TABLE IF NOT EXISTS creator_slugs (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$'),
  creator_id bigint NOT NULL REFERENCES creators(id),
  source text NOT NULL CHECK (source IN ('auto','creator','owner')),
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS creator_slugs_live ON creator_slugs(creator_id) WHERE retired_at IS NULL;
-- Backfill: every creator's existing code becomes their first slug, so every link already posted keeps working.
INSERT INTO creator_slugs(slug, creator_id, source)
  SELECT code, id, 'auto' FROM creators WHERE code ~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$' ON CONFLICT DO NOTHING;
```

Slug rules:

- 3 to 30 characters, lower case letters, digits and single hyphens, no hyphen at either end.
- Auto slug on approval: display name lower cased, spaces to hyphens, other characters removed, cut to 30. On collision add `-2`, `-3` and so on.
- Reserved and refused: `admin`, `hub`, `app`, `api`, `w`, `c`, `f`, `p`, `go`, `start`, `join`, `auth`, `hooks`, `media`, `static`, `www`, `support`, `help`, `login`, plus the brand names `aidistribution`, `ai-distribution`, `creator-army`, `aifs`, and any slug that contains the word `official`.
- A creator may change their slug once from the portal or app. After that only the owner can change it. The old slug is retired, never deleted, and still credits the same creator.
- A retired slug can never be given to another creator.

### 1.2 Creators: onboarding, profile, tax

```sql
ALTER TABLE creators ADD COLUMN IF NOT EXISTS niche text NOT NULL DEFAULT '' CHECK (length(niche) <= 60);
ALTER TABLE creators ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 280);
ALTER TABLE creators ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;
-- Tax. ABN is personal data, so it is encrypted like payout details. Only the last 3 digits show in the console list.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS tax_residency text CHECK (tax_residency IN ('AU','other'));
ALTER TABLE creators ADD COLUMN IF NOT EXISTS abn_enc text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS abn_last3 text CHECK (abn_last3 ~ '^\d{3}$');
ALTER TABLE creators ADD COLUMN IF NOT EXISTS gst_registered boolean;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS tax_details_at timestamptz;
-- Pause: links stop crediting, portal stays open, pending commission is untouched. Separate from status 'inactive'.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS paused_at timestamptz;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS pause_reason text CHECK (length(pause_reason) <= 200);
```

ABN is checked for format and the ATO check digit algorithm before it is saved. A live lookup against the ABN Lookup web service is a later step (decision D9).

### 1.3 Agreement versions and acceptances

```sql
CREATE TABLE IF NOT EXISTS agreement_versions (
  version text PRIMARY KEY CHECK (version ~ '^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$'),
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[a-f0-9]{64}$'),   -- hash of content/agreement.md at publish
  change_summary text NOT NULL DEFAULT '' CHECK (length(change_summary) <= 2000),
  material boolean NOT NULL,          -- true: creators must accept again before their links credit them
  effective_at timestamptz NOT NULL,
  published_by text NOT NULL CHECK (length(published_by) <= 80),
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS agreement_acceptances (
  creator_id bigint NOT NULL REFERENCES creators(id),
  version text NOT NULL REFERENCES agreement_versions(version),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  typed_name_enc text NOT NULL,
  ip_hmac text NOT NULL,
  ua text CHECK (length(ua) <= 500),
  surface text NOT NULL CHECK (surface IN ('portal','app')),
  PRIMARY KEY (creator_id, version)
);
-- Backfill the version creators already accepted, so history starts complete.
```

`creators.agreement_accepted_at` and `agreement_version` stay and always hold the latest acceptance, so existing code keeps working. Acceptances are never updated or deleted.

### 1.4 Creator links

```sql
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS template_id bigint REFERENCES link_templates(id);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS sub_id text CHECK (sub_id ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS status_reason text CHECK (length(status_reason) <= 200);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS destination_url text CHECK (destination_url ~ '^https://[^\s{}]+$' AND length(destination_url) <= 500);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS expired_url text CHECK (expired_url ~ '^https://[^\s{}]+$' AND length(expired_url) <= 500);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT 'creator' CHECK (created_by IN ('system','creator','owner'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS health text CHECK (health IN ('ok','failing'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS health_checked_at timestamptz;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
UPDATE creator_links SET status = 'archived' WHERE archived_at IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS creator_links_default ON creator_links(creator_id) WHERE is_default;
```

`campaign` stays the per-creator link name used in the URL path (section 6.2). It keeps its `UNIQUE (creator_id, campaign)`. A sub-ID is a separate field, so one campaign link can be posted with several sub-IDs without new rows.

### 1.5 Device rules

```sql
-- First matching active rule wins, link rules before template rules before program rules.
CREATE TABLE IF NOT EXISTS link_rules (
  id bigserial PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('program','template','link')),
  template_id bigint REFERENCES link_templates(id),
  link_id bigint REFERENCES creator_links(id),
  match_device text NOT NULL CHECK (match_device IN ('ios','android','desktop')),
  target_url text NOT NULL CHECK (target_url ~ '^https://[^\s{}]+$' AND length(target_url) <= 500),
  position int NOT NULL CHECK (position >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'template') = (template_id IS NOT NULL)),
  CHECK ((scope = 'link') = (link_id IS NOT NULL))
);
```

Country rules are left out. The server has no trusted country source today (decision D12).

### 1.6 Clicks, touches, registrations, payments, commissions

```sql
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS link_id bigint REFERENCES creator_links(id);
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS sub_id text CHECK (sub_id ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS slug text CHECK (length(slug) <= 30);
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS device text CHECK (device IN ('ios','android','desktop','other'));
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS counted boolean NOT NULL DEFAULT true;
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS filter_reason text CHECK (filter_reason IN
  ('bot','prefetch','repeat','self','link_paused','link_archived','link_expired','creator_paused','agreement_missing'));
ALTER TABLE clicks ADD CONSTRAINT clicks_counted_reason CHECK (counted = (filter_reason IS NULL));
CREATE INDEX IF NOT EXISTS clicks_repeat ON clicks(creator_id, ip_hmac, ts DESC);
CREATE INDEX IF NOT EXISTS clicks_link ON clicks(link_id, ts DESC) WHERE link_id IS NOT NULL;

-- A typed or prefilled creator code is a touch of its own.
-- touches.kind gains 'code'; touches.medium gains 'referral_code'. Rewrite both CHECKs.
ALTER TABLE touches ADD COLUMN IF NOT EXISTS sub_id text CHECK (sub_id ~ '^[A-Za-z0-9_-]{1,64}$');

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS referral_code text CHECK (referral_code ~ '^[a-z0-9-]{3,30}$');
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS attribution_method text CHECK (attribution_method IN
  ('click_param','cookie','code','email','manual'));
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT '{}' CHECK (flags <@ ARRAY
  ['self_referral','disposable_email','same_ip_as_creator','code_cookie_conflict']::text[]);

-- payments.touch_method gains 'code'. Rewrite the CHECK.

ALTER TABLE commissions ADD COLUMN IF NOT EXISTS payable_at timestamptz;   -- ts + hold, set on insert
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'clear'
  CHECK (review_status IN ('clear','held','approved','voided'));
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT '{}' CHECK (flags <@ ARRAY
  ['self_referral','disposable_email','same_ip_as_creator','code_cookie_conflict','creator_paused']::text[]);
UPDATE commissions SET payable_at = ts + interval '14 days' WHERE payable_at IS NULL;
```

A commission is payable when `status = 'pending'`, `review_status IN ('clear','approved')` and `payable_at <= now()`. A `held` commission never becomes payable on its own. A `voided` commission has its amount fully reversed with the reason in `admin_audit`.

### 1.7 Workshops

```sql
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS ics_sequence int NOT NULL DEFAULT 0 CHECK (ics_sequence >= 0);
-- Time zones the date is shown in, in order, for the "4:00 PM PT | 7:00 PM ET" style line.
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS display_zones text[] NOT NULL DEFAULT '{}' CHECK (cardinality(display_zones) <= 4);
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS change_notice_template_id bigint REFERENCES message_templates(id);
```

### 1.8 Templates and change history

```sql
-- System emails are found by key, so code never depends on a template id.
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS system_key text CHECK (system_key ~ '^[a-z0-9_.]{3,60}$');
CREATE UNIQUE INDEX IF NOT EXISTS message_templates_system_key ON message_templates(system_key) WHERE system_key IS NOT NULL AND deleted_at IS NULL;
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false;  -- account emails: editable, never switched off
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
ALTER TABLE message_templates ADD CONSTRAINT message_templates_locked_enabled CHECK (NOT locked OR enabled);

-- config_changes.entity gains 'creator_link','link_rule','creator_slug','workshop','agreement_version','link_bulk'. Rewrite the CHECK.
```

`config_changes` is the single history log for links, rules, slugs, reschedules and agreement versions. It already stores `before`, `after`, `affected_links`, `actor` and `ts`, and never holds personal data.

---

## 2. Routes

Existing routes stay. New and changed ones:

### Public

| Method and path | Does |
|---|---|
| `GET /c/:slug` | Default link. Resolves live or retired slug, then the creator's code for old links. Logs the click, sets cookies, redirects. Section 7.2. |
| `GET /c/:slug/:campaign` | A named campaign link of that creator, for example `/c/maya/tiktok-bio`. `?sub=` sets a sub-ID. |
| `GET /c/:slug/qr.svg`, `GET /c/:slug/:campaign/qr.svg` | QR code (vendored `toqr`) for the link with `utm_medium=qr` added. Cached for a day. Does not log a click. |
| `GET /w/:slug` | Workshop page for that creator. Reads `cid` from the query or cookie. Shows the next session from the workshop record. |
| `POST /w/register` | Registration. Fields: first name, email, phone (optional), consent, referral code (prefilled from the cookie's creator slug, editable), hidden `cid`. Creates contact, registration, Zoom registrant, touch. |
| `GET /w/event/:workshop_id.ics` | Calendar file with `UID:workshop-<id>@<host>`, `SEQUENCE:<ics_sequence>`, `METHOD:REQUEST`. No join link in it unless the registrant's signed token is on the URL. |

### Creator portal (`/hub`) and app (`/api/m/v1`)

| Portal | App | Does |
|---|---|---|
| `GET /hub/start` | `GET /onboarding` | Onboarding checklist with progress (section 3) |
| `POST /hub/agreement` | `POST /agreement/accept` | Accept the current version, typed full name required |
| `POST /hub/profile` | `PATCH /me/profile` | Photo, display name, niche, bio |
| `POST /hub/tax` | `PATCH /me/tax` | Residency, ABN, GST registered |
| `POST /hub/slug` | `PATCH /me/slug` | One self-serve slug change |
| `GET /hub/links`, `POST /hub/links` | `GET /links`, `POST /links` | List and build links: platform or campaign name, optional sub-ID |
| `POST /hub/links/:id/archive` | `POST /links/:id/archive` | Creator archives their own non-default link |

Creators cannot pause, redirect or edit the destination of a link. Only the owner can.

### Admin console (`/admin`)

| Method and path | Does |
|---|---|
| `GET /admin/links` | Links control list (section 9) |
| `GET /admin/links/:id` | One link: URL, QR, status, destination, rules, clicks by day, history |
| `POST /admin/links/:id` | Change status, destination override, expiry, expired URL |
| `POST /admin/links/bulk/preview` | Takes a filter or id list and an action, returns how many links change and three sample before and after URLs |
| `POST /admin/links/bulk` | Applies it. Up to 500 links a call. One `config_changes` row with `entity='link_bulk'` and `affected_links`, plus one row per link |
| `POST /admin/links/:id/rotate` | New campaign name for the link. The old URL keeps working as an alias for 365 days, then archives |
| `GET/POST /admin/links/rules` | Device rules at program, template or link scope |
| `POST /admin/links/health` | Runs the health check now |
| `POST /admin/creators/:id/pause`, `/resume` | Pause or resume a creator's links |
| `POST /admin/creators/:id/slug` | Owner sets a slug |
| `POST /admin/workshops/:id/reschedule` | The one-step reschedule (section 8.3) |
| `GET /admin/workshops/:id/ghl-values` | The text to paste into GHL custom values while GHL pages are still in use (section 8.5) |
| `POST /admin/agreement/publish` | Publish a new agreement version with change summary and "material" tick |
| `POST /admin/commissions/:id/review` | Approve or void a held commission, with a reason |

### Outbound webhooks

Added to the existing `webhook_endpoints` delivery, signed as today. Names follow Dub's: `creator.approved`, `creator.onboarded`, `link.created`, `link.updated`, `click.counted` (off by default, high volume), `lead.created` (registration), `lead.attended`, `sale.created`, `commission.created`, `commission.updated` (held, approved, voided, reversed), `commission.clawback` (negative amount), `workshop.rescheduled`. Payloads carry ids, creator code, amounts in cents and timestamps. No names, emails or phone numbers unless the endpoint has `include_pii`.

---

## 3. Onboarding

### 3.1 Steps and order

Built on the existing path in `apps/creator-portal/backend/path-views.js`. Each step ticks itself from a real record. The same steps show in the portal and the app, and finishing one on either shows on both.

| # | Step | Required for | Ticks when |
|---|---|---|---|
| 1 | Accept the creator agreement | Links | `agreement_acceptances` has the current version |
| 2 | Pass the rules check (9 of 10) | Links | `quiz_passed_at` set (built) |
| 3 | Set a password, or sign in with Apple or Google in the app | Nothing, recommended | `password_hash` or a `mobile_identities` row |
| 4 | Profile: photo, display name, niche, short bio | Leaderboard | photo and niche set |
| 5 | Connect a social account | View counts | a `content_accounts` row linked |
| 6 | Your links: copy your default link, or make one per platform | Done when one link is copied or one campaign link exists | `creator_links` row created by the creator, or a copy event |
| 7 | Payout and tax details | First payout, never links | `payout_details_enc` and `tax_details_at` set |
| 8 | Get the app and switch on notifications | Nothing, recommended | a `mobile_devices` row |

Links are created at approval (section 6.1) but are hidden, and do not credit anyone, until steps 1 and 2 are done. Before then the Links page says "Finish steps 1 and 2 to switch on your links". A click on a creator who has not accepted the current agreement is logged with `filter_reason = 'agreement_missing'` and does not count.

`onboarding_completed_at` is set the first time steps 1, 2, 6 and 7 are all done. That is the moment the `creator.onboarded` webhook and the "You're all set" email fire.

### 3.2 Progress display

- Portal and app home show "Setup: 4 of 8" with a thin progress bar and the next open step as the main button. Required steps are listed first.
- After onboarding is complete the checklist folds into one line "Setup complete" under Settings.
- A yellow banner stays on Home and Payouts while step 7 is open and the creator has any commission, saying payout details are needed before they can be paid (GHL and impact.com pattern).

### 3.3 Reminders

Only for open required steps (1, 2, 6, 7). Sent through the existing outbox, so consent, quiet hours and idempotency already apply. Idempotency key `onb:<creator id>:<reminder number>`.

| Reminder | When | Condition |
|---|---|---|
| 1 | 48 hours after approval | Step 1 or 2 open |
| 2 | 5 days after approval | Step 1, 2 or 6 open |
| 3 | 10 days after approval | Any of 1, 2, 6 open. Last one. |
| Payout details | When the first commission becomes payable | Step 7 open |

A push notification goes with each reminder when the app is installed. After reminder 3 the creator shows in the console's "Stuck in setup" list and no further reminders go.

### 3.4 What the owner sees

- Creators list: an Onboarding column with "4 of 8", "Done", or "Stuck: agreement". Filter by stuck step.
- Home, "Needs attention": creators approved more than 10 days ago with steps 1 or 2 open, and creators with payable commission but no payout details.

---

## 4. Emails

All emails use one branded wrapper: black header with the AI Distribution · Creator Army wordmark, white body, Inter with system fallbacks, pink #ff3d77 for the single button, plain footer with the business name, ABN, postal address and, for anything that is not an account email, an unsubscribe link. Sent from the business's own domain (decision D10). Every template is stored in `message_templates` with a `system_key`, editable in the console with a test send. Account emails are `locked` (editable, never switched off).

Merge tags available in every creator email: `{{creator.first_name}}`, `{{creator.link}}` (default link), `{{creator.code}}` (slug), `{{creator.dashboard_url}}`, `{{creator.app_url}}`, plus all `{{custom_values.*}}` including the computed `next_session_*` values. Event emails add the fields listed per email. Amounts are AUD with the dollar sign and two decimals.

Voice: plain, short sentences, no dashes, no hype, no income claims, one button.

### 4.1 Creator emails

| Key | Locked | Trigger | Subject | Outline |
|---|---|---|---|---|
| `creator.applied` | yes | Application submitted | We got your application | Thanks. We read every one. You will hear from us within N days (custom value `review_days`). No action needed. |
| `creator.approved` | yes | Owner approves | You're in. Here's how to start | Welcome line. Three steps: read and accept the agreement, take the rules check, grab your link. Button: Start setup (one-time onboarding link). App download line. Who to reply to with questions. |
| `creator.declined` | yes | Owner declines | About your Creator Army application | Thanks for applying. Not this time. The reason if the owner gave one (`{{application.decline_reason}}`). When they can apply again (30 days). |
| `creator.onboarding_1` | no | Reminder 1 | Two steps left before your link works | Which steps are open, in a short list. Button: Finish setup. |
| `creator.onboarding_2` | no | Reminder 2 | Your link is ready when you are | Same list. One line on what the workshop is and when the next one runs (`{{custom_values.next_session_date}}`). |
| `creator.onboarding_3` | no | Reminder 3 | Still want to post for us? | Last reminder. Open steps. "Reply if something is stopping you." |
| `creator.onboarded` | yes | Onboarding complete | You're all set | Their default link in full. Next workshop date and time. Where to find posts to share. Disclosure rule in one line: start every post with #ad or use the paid partnership label. |
| `creator.first_signup` | no | First counted registration through their link | Someone signed up through your link | First name initial only if decision D11 allows, else "Someone". Workshop date. "You'll get a note if they join as a partner." |
| `creator.commission_created` | yes | Commission created | You earned a commission | Amount. "It becomes payable on {{commission.payable_date}} once the 14 day hold ends." No rate, gross or fees. |
| `creator.commission_payable` | yes | `payable_at` reached and clear | Your commission is ready to be paid | Amount now payable. If payout details are missing, the button goes to them. |
| `creator.commission_held` | yes | Commission held for review | We're checking a commission | Amount. A plain reason category ("this sale needs a quick check"). No accusation. Usually takes N days. |
| `creator.commission_reversed` | yes | Refund or dispute reverses commission | A commission has changed | Old and new amount. If already paid, the amount owed back and that it comes off the next payout. |
| `creator.paid` | yes | Owner marks a payout paid | We've paid you | Amount, date, payment reference, last 3 digits of the account. |
| `creator.agreement_updated` | yes | New agreement version published | We've updated the creator agreement | The change summary. If material: "Your links keep working until {{agreement.effective_date}}. Accept the new version before then." Button: Read and accept. |
| `creator.workshop_changed` | no | Workshop rescheduled | The workshop time has changed | Old and new time in their zone. "Your link has not changed. Anyone who signed up has been told." |
| `creator.link_paused` | yes | Owner pauses a link or the creator | One of your links is paused | Which link. Reason if given. Clicks still go to the workshop page but do not credit you while paused. Reply to talk to us. |
| `creator.inactive_30` | no | No counted click in 30 days and onboarded | New posts ready for you | Two or three newest content kit items. Button: See posts. |

### 4.2 Registrant emails (people who sign up for the workshop)

Existing confirmation and reminder templates move to system keys. Zoom's own emails stay off (`zoom_sends_emails = false`) so people get one set of emails from us.

| Key | Trigger | Subject | Outline |
|---|---|---|---|
| `registrant.confirmed` | Registration | You're booked for {{custom_values.next_session_title}} | Date and time in their zone and in the workshop's display zones. Personal join link button. Add to calendar links (Google, Outlook, .ics). What to bring. |
| `registrant.reminder_24h` | 24 hours before | Tomorrow: {{workshop.title}} | Time, join link, one line on what they'll learn |
| `registrant.reminder_1h` | 1 hour before | Starting in an hour | Join link only |
| `registrant.reminder_10m` | 10 minutes before (SMS if consented, else email) | We're starting soon | Join link |
| `registrant.time_changed` | Reschedule | New time for {{workshop.title}} | Old time struck through, new time, "your join link is the same", updated .ics attached with the new sequence |
| `registrant.cancelled` | Workshop cancelled | {{workshop.title}} is cancelled | Apology, next session date with a one-click rebook link |
| `registrant.replay` | After the workshop, to no-shows | Missed it? Watch the replay | Replay link with expiry date |

Reminder offsets 24 hours, 1 hour and 10 minutes match GHL's webinar defaults.

### 4.3 Owner alerts

Through the existing `owner_alerts`: new application, commission held for review, link health failing, creator stuck in setup, Zoom registration failed.

---

## 5. The agreement

The current draft is `content/agreement.md`; the brief for the lawyer is `docs/operations/AGREEMENT-BRIEF-FOR-LAWYER.md`. The outline below is what the reviewed agreement should cover. Every clause needs a lawyer's review before launch. Nothing here is legal advice.

1. Parties and acceptance. AI Distribution (entity name and ABN) and the creator. Creator must be 18 or over and approved. Accepted by typing their full name and ticking, recorded with version, time and device. No link credits anyone until accepted.
2. What the creator does. Shares honest invitations to the free live workshop through their own channels and tracked links. Has no authority to sell, quote prices, promise outcomes, give financial advice or sign anything for the business.
3. Independent contractor. No employment, agency or partnership. The creator decides how and when they post. No exclusivity either way.
4. Commission. 5% of cash actually collected from a referred person's partner seat purchase, after payment processing fees, in AUD, rounded to the cent. Instalments earn as each is collected. State whether the amount includes GST (decision D5). No commission on the creator's own purchase or that of their own business (decision D6).
5. Attribution. A referral counts when the person clicks the creator's link or enters their code and pays within 90 days. If several creators are involved, the last valid click wins, except that a code the person types themselves wins over a click (decision D3). The business's tracking records decide. Clicks from bots, repeat clicks and paused links do not count.
6. Hold, refunds and clawbacks. Commission is held 14 days. A refund or chargeback reverses commission in proportion. If it was already paid, the amount is owed back and comes off the next payout, and any remainder is repayable within 30 days of a written request. Set a longest clawback period (recommended: the refund policy period plus 120 days for chargebacks).
7. Payouts. Paid by bank transfer by the business, by hand, in AUD, on a stated schedule with a stated minimum (decision D4). Requires a signed current agreement, payout details and tax details. Unpaid balances below the minimum roll over.
8. Tax. The creator gives an ABN, or the business withholds 47% where the law requires and pays it to the ATO. If the creator is GST registered and both parties agree, the business issues recipient created tax invoices and the creator agrees not to issue their own. Overseas creators: handled case by case (decision D5). The creator is responsible for their own tax.
9. How the creator may promote. Their own audience on their own accounts. Approved product information only. Their own voice, not scripted claims.
10. What is not allowed. Bidding on AI Distribution brand terms in search ads. Spam or unsolicited messages. Cookie stuffing, forced or hidden clicks, link shorteners that hide the destination. Self-referral and buying through their own link. Coupon and deal sites. Fake reviews or testimonials. Pretending to be AI Distribution or its staff. Brand names in domains, handles or ads. Paid ads that use the creator's link without written approval.
11. No earnings claims. No income figures, screenshots of earnings, lifestyle shots that suggest results, "passive income", "quit your job" or guarantees about the partner seat or about creator commission. Only claims the business has supplied in writing. The business may ask to see a script or ad first and may require a post to be removed.
12. Disclosure. Every post that carries the link or code says it is an ad at the start, with "#ad" or the platform's paid partnership label, clear without clicking "more". Vague tags (sp, collab, ambassador) are not enough. Applies to stories, videos (said out loud and on screen) and bios with the link. Covers ACCC rules and, where US audiences are reached, the FTC Endorsement Guides. The business will never ask a creator to hide the relationship.
13. Brand and content. Limited, revocable licence to use the brand assets in the content kit. The creator owns what they make and grants the business a licence to repost it with credit (decision D7). Licence ends for new uses on termination.
14. Privacy and messages. The creator never collects or uploads other people's contact details for the business, and sends no commercial email or SMS without consent, sender identification and an unsubscribe, as the Spam Act requires. The business uses click and sign-up data only for attribution, payment, fraud checks and reporting, as its privacy policy describes. The creator sees only counts and, if decided, first initials of people they referred.
15. Checks and holds. The business may check any referral, hold commission while it does, and ask for reasonable evidence. Held commission found valid is released.
16. Term and ending. Either side can end with 30 days' written notice. The business can end or pause at once for breach. On ending, commission on sales paid before the end date is still paid after its hold, unless ended for breach involving that sale. Links stop crediting on the end date.
17. Changes. The business gives at least 30 days' notice of a change by email and in the portal. Material changes need fresh acceptance before the effective date, or links stop crediting from that date until accepted. Never "posted equals accepted".
18. Liability. No promise of earnings or of any number of workshops. Liability limits to the extent the Australian Consumer Law allows. The creator is responsible for their own content and indemnifies the business for claims caused by their breach.
19. Confidentiality. Non-public information about the business, partners and other creators stays confidential.
20. Governing law. Laws of the state the business is registered in, its courts, after a 14 day good faith talk.
21. General. Notices by email, whole agreement, no assignment by the creator, severability.

The portal shows a plain summary above the full text: what you earn, when you get paid, what you must do on every post, what is not allowed, how either side can end it.

---

## 6. Links

### 6.1 Auto-creation on approval

In the same transaction that creates the creator:

1. Create the slug (section 1.1).
2. Create the default `creator_links` row: `is_default = true`, `campaign = 'main'`, `created_by = 'system'`, `template_id` = the program's default template.
3. For each active link template marked "create for every creator" (new boolean on `link_templates`, default false), create one row with `campaign` = the template slug.
4. Write one `link.created` webhook and one `config_changes` row per link.

A new template marked "create for every creator" later creates its row for every active creator in one transaction, with the count shown before saving (the existing template preview already counts affected links).

### 6.2 URL shapes

| Link | URL |
|---|---|
| Default | `https://<link host>/c/maya` |
| Campaign | `https://<link host>/c/maya/tiktok-bio` |
| With sub-ID | `https://<link host>/c/maya/tiktok-bio?sub=dec-reel-2` |
| QR | `https://<link host>/c/maya/qr.svg` |
| Old code links | `https://<link host>/c/<code>?utm_source=instagram` keep working |

`<link host>` is `PUBLIC_URL` until a short domain is set (decision D8). Both work at once so changing host never breaks old posts.

UTM values come from the template params (built) and from the campaign name: a campaign named after a platform (`instagram`, `tiktok`, `youtube`, `facebook`, `linkedin`, `x`) sets `utm_source` to it. Program-level UTM defaults live on the default template.

### 6.3 Link builder (portal and app)

- Pick a platform or type a campaign name (3 to 30 characters, slug rules). Optional sub-ID.
- Shows the full URL, a Copy button, a QR button and a Share button (app uses the native share sheet).
- Limit of 20 active links per creator (decision, recommended).
- Each link shows clicks, sign-ups and attended for the last 30 days.
- A sub-ID helper explains: "Use a different sub-ID for each post to see which one worked."

### 6.4 QR codes

SVG from the vendored encoder, black on white, with `utm_medium=qr` on the encoded URL so scans show as their own source. A PNG at 1024 pixels for printing is generated from the SVG in the browser.

### 6.5 Deep links

The app registers universal links for `/c/*` on the link host so a creator tapping their own link on the phone opens the link's page in the app, not a click. A visitor never has the app, so their click always goes to the browser and is logged. Links open well in Instagram and TikTok in-app browsers because the redirect is server-side and the cookie is first-party on our host.

### 6.6 Creator code fallback

- The slug is also the creator's code. It is shown on their link page as "Your code".
- The registration form has a "Referral code (optional)" field. It is prefilled with the slug of the creator in the visitor's cookie and can be edited.
- A valid code that matches a live or retired slug creates a touch with `kind = 'code'`, `medium = 'referral_code'`.
- For the partner seat purchase, the owner creates a Stripe promotion code with the same text as the creator's slug by hand, if decision D3 says codes should work at checkout. Creator Army reads the promotion code from the payment through the existing read only Stripe calls and treats it as a code touch at payment time. Nothing in Creator Army creates Stripe objects.

---

## 7. Tracking rules

### 7.1 Events

| Event | Source | Stored in | Counted when |
|---|---|---|---|
| View | Connectors (Instagram `views`, TikTok `view_count`, YouTube `viewCount`, Apify, manual, Claude MCP) | `content_view_snapshots` (built) | Latest snapshot per post. Per-creator total is the sum of the latest snapshot of each post in the range. |
| Click | `/c/...` | `clicks` | `counted = true` |
| Registration (lead) | `/w/register`, GHL hook | `registrations`, `workshop_registrants` | One per contact per workshop |
| Attended | Zoom participant report or webhook | `workshop_registrants.outcome = 'attended'` | At least `attended_min_minutes` in the room (built) |
| Sale | Stripe webhook | `payments`, `commissions` | Product is a seat (built) |
| Refund, dispute | Stripe webhook | `payments.refunded_amount`, `disputed_amount` | Built |

### 7.2 The click

In order, for `GET /c/:slug[/:campaign]`:

1. Resolve the slug (live, then retired, then old creator code). Unknown slug: redirect to `/w/`, log nothing.
2. `HEAD` request: redirect, log nothing (built).
3. Work out the filter reason, first match wins:
   - `prefetch`: request has `Purpose: prefetch` or `Sec-Purpose: prefetch`.
   - `bot`: user agent matches the bot list (7.3).
   - `creator_paused`: `creators.paused_at` set or status not active.
   - `agreement_missing`: the creator has not accepted the current agreement version, or has not passed the rules check.
   - `link_archived`, `link_paused`, `link_expired`: from the link row.
   - `self`: the request carries the creator's own signed-in session cookie, or `ca_preview` (built).
   - `repeat`: a counted click for the same creator with the same `ip_hmac` and user agent in the last 60 minutes.
4. Insert the click with `counted` and `filter_reason`, `link_id`, `sub_id`, `slug`, `device` (from the user agent: ios, android, desktop, other).
5. If counted: create the touch (built), set `ca_cid` (keep the existing id if the cookie is valid) and `ca_ref` for 90 days, `SameSite=Lax`, `Secure`, `HttpOnly`.
6. If `repeat`: do not create a new touch, but do refresh the cookie expiry. The earlier touch already credits the same creator.
7. If any other filter: set no cookie and leave any existing cookie as it is.
8. Pick the destination: expired link uses `expired_url` or the workshop page; device rule if one matches; link `destination_url` override; funnel destination (built); template destination; `/w/<slug>`.
9. Add the tracked UTM params, `creator=<slug>` and `cid=<click id>` to the destination (`cid` is the visitor id, the same value as the cookie, as Dub does with `dub_id`). Paused, archived and creator-paused links add no `creator` or `cid`.
10. 302 redirect.

### 7.3 Bot list

Matched case-insensitively against the user agent. Link preview fetchers and crawlers only. In-app browsers of Instagram, TikTok, Facebook, LinkedIn, Snapchat and X are real people and must count.

`facebookexternalhit`, `facebookcatalog`, `meta-externalagent`, `Twitterbot`, `LinkedInBot`, `Slackbot`, `Slack-ImgProxy`, `Discordbot`, `TelegramBot`, `WhatsApp/` without `Mobile` (the preview fetcher), `SkypeUriPreview`, `Googlebot`, `AdsBot-Google`, `Google-InspectionTool`, `bingbot`, `Applebot`, `DuckDuckBot`, `YandexBot`, `Baiduspider`, `Bytespider`, `PetalBot`, `AhrefsBot`, `SemrushBot`, `MJ12bot`, `DotBot`, `GPTBot`, `ClaudeBot`, `PerplexityBot`, `HeadlessChrome`, `PhantomJS`, `curl/`, `Wget/`, `python-requests`, `python-httpx`, `Go-http-client`, `node-fetch`, `axios/`, `okhttp` without a browser token, empty user agent.

The list lives in one constant in `backend/lib/tracking.js` with a test per entry and a test that the Instagram, TikTok and Facebook in-app user agents are not matched.

### 7.4 Registration attribution

When `/w/register` is submitted, the creator is chosen in this order:

1. Referral code typed or edited by the person, if it matches a slug. Method `code`. If it differs from the cookie's creator, add flag `code_cookie_conflict` (decision D3 sets whether code or click wins; recommended code).
2. `cid` from the hidden form field (came from the redirect URL). Method `click_param`.
3. `ca_cid` cookie. Method `cookie`.
4. Email match against earlier touches of the same contact in 90 days. Method `email` (built).
5. None: registration has no creator and goes to the unattributed list (built).

The touch chain is kept for reporting (first and last touch, built). The registration's creator is the last valid touch inside 90 days, with step 1 overriding when a code was typed.

Flags on the registration, which do not stop it being recorded:

- `self_referral`: registration email hash equals the creator's email hash.
- `same_ip_as_creator`: the registration IP hash equals an IP hash from the creator's own sessions in the last 30 days.
- `disposable_email`: the email domain is on a disposable domains list kept in the repo.

Counts shown to creators exclude registrations flagged `self_referral`.

### 7.5 Sale attribution

Built rule, unchanged: the contact's last valid touch inside the 90 days before the payment time wins, by cookie or email (`touch_method` `link` or `email`). Added:

- A promotion code on the payment that matches a slug is a code touch at payment time, method `code`, and wins under decision D3.
- Only touches from counted clicks exist, so bots, repeats and paused links never win a sale.
- The commission copies the registration flags that apply to the same contact, and adds `creator_paused` if the creator is paused at payment time.
- Any flag sets `review_status = 'held'`. A held commission is never payable until the owner approves or voids it. Recommended defaults: `self_referral` void, `same_ip_as_creator` approve after a look, `disposable_email` approve (the payment is real), `code_cookie_conflict` approve, `creator_paused` decide by the reason for the pause.
- `payable_at = ts + 14 days`. If a hold extends because of review, `payable_at` does not change; payable needs both the date and a clear review.

### 7.6 Dedupe

| What | Rule |
|---|---|
| Clicks | Repeat rule in 7.2. All rows kept, `counted` marks which count. |
| Touches | One per counted click (unique index, built). One code touch per contact per creator per day. |
| Registrations | One per contact per workshop (built unique). A second sign-up for the same workshop updates the existing row. |
| Attended | One outcome per registrant (built). |
| Payments | Unique Stripe charge id (built). Stripe events deduped by event id (built). |
| Commissions | One per payment (built unique). |
| Emails | Outbox idempotency key per event (built). |

### 7.7 Refunds and disputes

Built and unchanged: proportional reversal, `clawback_owed` lines after payout, dispute handling. Added: a `commission.updated` or `commission.clawback` webhook, the `creator.commission_reversed` email, and the Payouts screen nets clawback lines against the next payout.

### 7.8 Views and CPM ingestion

- Reuse the content connectors and `content_view_snapshots`. Each snapshot is tied to a post on a creator's linked account, so views roll up to the creator.
- Instagram media insights `views` and `reach`, allowing up to 48 hours of lag and treating an empty result as "no data", not 0. TikTok Display API `view_count` with the creator's own token. YouTube `videos.list` `statistics.viewCount` in batches of 50 ids.
- Refresh: daily for posts under 30 days old, weekly to day 90, then stop. Same as the content campaign windows.
- Reported per creator and per link: views, clicks, click-through rate (counted clicks per 1,000 views), registrations per 1,000 views, and commission per 1,000 views (the creator's effective CPM, shown in the console only).
- View spike check (built `VIEW_JUMP_MULTIPLE`): a post whose views jump by more than the set multiple between snapshots with no matching rise in likes and comments is flagged and left out of per-1,000 figures until reviewed.
- Referral commission never pays on views (decision D7). Content campaigns keep their own per-1,000-view pay through `cpmEarned`.

---

## 8. Workshop dates, Zoom and custom values

### 8.1 One source of truth

The `workshops` row holds the start time, time zone, length, Zoom id and `ics_sequence`. Nothing else stores the date. GHL's current setup holds the date in six separate custom values plus three calendar URLs with the start written in, and they already disagree (RESEARCH.md section 8). That is what this design removes.

### 8.2 Computed values

`custom-values.js` already computes `next_session_id`, `next_session_starts_at`, `next_session_date`, `next_session_time`, `next_session_timezone`, `next_session_title` per workshop type, and rolls them over when a session starts. Add:

| Key | Example for a session at 2026-12-18 00:00 UTC, zone America/Los_Angeles, display zones LA, New York, Sydney |
|---|---|
| `next_session_weekday` | Thursday |
| `next_session_date_long` | Thursday 17 December |
| `next_session_times` | 4:00 pm PT · 7:00 pm ET · Friday 11:00 am AEDT |
| `next_session_google_calendar_url` | Google Calendar template URL with the UTC start and end |
| `next_session_outlook_url` | Outlook web compose URL with the same times |
| `next_session_ics_url` | `/w/event/<id>.ics` |
| `next_session_countdown_iso` | `2026-12-18T00:00:00Z` for the page countdown |

Zone labels come from a small map (America/Los_Angeles to PT, America/New_York to ET, Australia/Sydney to AEDT or AEST by date, Australia/Brisbane to AEST, Australia/Perth to AWST), because `Intl` in `en-AU` prints US zones as GMT-8.

### 8.3 Reschedule in one step

`POST /admin/workshops/:id/reschedule` with the new local date, time and zone, plus "Tell registrants" (on by default) and "Tell creators" (on by default). Shows a preview first: old and new time in every display zone, how many registrants and creators will be told, and that Zoom may send its own update email.

On confirm, in one transaction plus the Zoom call (most of this is built in `workshops.save`):

1. Update `starts_at`, bump `ics_sequence` by 1.
2. PATCH the Zoom meeting or webinar start time once (built). If Zoom fails, roll back and show the Zoom error (built).
3. Cancel queued reminders for this workshop (built `cancelQueued`). Reminders are keyed by the start time, so new ones queue for the new time on their own (built).
4. Queue `registrant.time_changed` for every registered contact, key `ws:<id>:moved:<new start epoch>:<registrant>`, with the .ics at the new sequence.
5. Queue `creator.workshop_changed` for every onboarded creator with a counted click in the last 90 days, key `ws:<id>:moved:<epoch>:c:<creator>`.
6. Emit `workshop.rescheduled` per registrant (built) and once to webhooks.
7. Invalidate the custom values cache (`custom-values.invalidate`), so every page reads the new time on the next request.
8. Write a `config_changes` row, entity `workshop`, before and after start times, actor.

Creator links do not change, because they never contain the date. The workshop page, confirmation page, emails sent after the change and calendar files all show the new time from the moment the transaction commits. Emails already sent cannot change, which is why step 4 exists.

### 8.4 Zoom

- One Zoom meeting or webinar per workshop date. No recurring meetings, because occurrence ids can change when a series is edited.
- Registrants are added through the API (built). The personal join link is stored encrypted (built).
- `zoom_sends_emails = false` by default, `registrants_confirmation_email` off, so people get our emails only. Zoom may still email registrants when the time changes and that cannot be switched off. The reschedule preview says so.
- Never retry a failed registration in a loop (Zoom allows 3 requests a day for the same registrant on the same meeting). Failed ones go to the console with a Retry button (built).
- `meeting.updated` webhook: if the start time in `object` differs from ours, show an owner alert "Zoom time changed outside Creator Army" with a button to accept Zoom's time through the same reschedule flow. Never accept it silently.
- Before launch, test in a sandbox that a join link still works after a PATCH to the time (test W5).

### 8.5 While GHL still hosts pages or emails

Code never writes to GHL. Until the workshop page and emails move to Creator Army (decision D1), the reschedule result page shows a "Copy to GHL" panel with the exact text for each GHL custom value found in the account, worked out from the one workshop record:

| GHL key | Value for the example session |
|---|---|
| `masterclass_event_date__time` | `12-17-2026 04:00 PM` |
| `masterclass_event_date` | `December 17th` |
| `masterclass_event_time` | `4 PM PT \| 7 PM ET` |
| `aifs_partner_workshop_date_month` | `12` |
| `aifs_partner_workshop_date_day` | `17` |
| `add_to_google_calendar_link` and the Outlook and iCal ones | The AddEvent URL with `start=2026-12-17 19:00:00`, `end=2026-12-17 20:30:00`, `timezone=America/New_York`, rest unchanged |

Each line has a Copy button. The panel also shows a checklist the owner ticks as they paste, saved on the `config_changes` row, so there is a record that GHL was updated.

---

## 9. Admin: Links control

A new tab under Links in the console, beside Link templates, Custom values and Attribution. House console style: dense table, filters on top, no cards.

### 9.1 List

Columns: creator, link (slug and campaign, copy button), template, status, destination (template, override, or rule), sub-IDs seen, clicks 30 days (counted and filtered), sign-ups 30 days, last click, health, updated.

Filters: creator, template, status, has override, health failing, created by, no clicks in 30 days. Search by slug or creator name. Sort by any number column.

### 9.2 Bulk actions

Select rows or "all matching the filter". Actions:

- Pause (with reason, optional email to creators)
- Resume
- Archive
- Set destination override, or clear it
- Set expiry and expired URL
- Move to a template
- Add or remove a device rule
- Export CSV (built for templates, extended to links)

Every bulk action goes through `/admin/links/bulk/preview` first: "This changes 48 links of 31 creators", with three sample links before and after. Applying writes one `link_bulk` history row and one per link.

### 9.3 Per creator overrides

On a creator's page, a Links section lists their links with the same controls, plus the existing per-template parameter overrides (`link_overrides`, built). Creator-level pause sits on the creator page (pauses every link at once, `creators.paused_at`).

### 9.4 Rotation

- Rotate a link: give it a new campaign name. The old URL keeps working for 365 days as an alias that credits the same creator, then archives. Used when a link is being abused or scraped.
- A/B test a destination: point the template at a funnel with variants (`funnel_variants`, built). No new code for split testing.

### 9.5 Redirect rules

Device rules at program, template and link scope (section 1.5). The rules screen shows the order they are checked in and a tester: pick a device, enter a link, see where it would go.

### 9.6 UTM defaults

The default template's parameters are the program UTM defaults (built). The template editor shows "applies to N links" before saving (built).

### 9.7 History

A History tab shows `config_changes` for links, rules, slugs and bulk actions: when, who, what, before and after, links affected. Filter by creator and by link. History is never edited or deleted.

### 9.8 Health

A daily job requests each distinct destination (not each link) with a GET and a 10 second timeout. A 2xx or 3xx after up to 5 redirects is `ok`. Two failures in a row set `failing` on every link using that destination and raise an owner alert. The job identifies itself in its user agent and never logs a click.

---

## 10. Creator portal and iPhone app

| Surface | Portal | App |
|---|---|---|
| Setup checklist and progress | `/hub/start`, Home banner | Onboarding screens, Home card |
| Agreement with plain summary, typed name accept | `/start/` (built), versions | Onboarding |
| Profile | Settings | Me |
| Tax and payout details | Settings, Payouts | Me, Earnings |
| Slug and code | Links | Post |
| Link builder, QR, share | Links | Post (share sheet) |
| Link stats: clicks, sign-ups, attended per link and sub-ID | Links, Results | Earnings |
| Views per post | Results | Earnings |
| Workshop date and time in their zone | Home, Workshops | Home |
| Commission list with payable date and held notes | Payouts | Earnings |
| Paused link or account notice | Banner | Banner |

Push notifications (built service): first sign-up, commission created, commission payable, paid, workshop time changed, link paused, setup reminders.

---

## 11. Test plan

Numbers use these fixtures. Seat gross 699,700 cents (A$6,997.00). Stripe fee in the fixture 11,925 cents. Net 687,775 cents. Rate 500 basis points. These figures were checked against `backend/lib/rules.js`.

### Commission and money

| # | Case | Expected |
|---|---|---|
| M1 | Seat paid, creator A last click 10 days before | Commission 34,389 cents (A$343.89). `payable_at` = payment time + 14 days. |
| M2 | Rate override 1,000 bp for creator A | Commission 68,778 cents |
| M3 | Instalment gross 200,000 cents, fee 3,430 | Net 196,570, commission 9,829 cents |
| M4 | Half refund (349,850) before payout on M1 | Reversed 17,195, remaining 17,194 |
| M5 | Full refund before payout on M1 | Reversed 34,389, remaining 0, status reversed |
| M6 | Full refund after M1 was paid | `clawback_owed` line of -34,389. Next payout reduced by A$343.89. Email `creator.commission_reversed` sent once. |
| M7 | Payment at 2026-12-14 00:00 UTC | Payable at 2026-12-28 00:00 UTC, not at 2026-12-27 23:59:59 |
| M8 | Held commission, payable date passed | Not payable until owner approves. After approve, payable at once. |
| M9 | Voided commission | Amount fully reversed, reason in audit, never payable, creator email `creator.commission_reversed` |

### Attribution windows

Reference time 2026-12-14 00:00 UTC. 90 days before is 2026-09-15 00:00 UTC.

| # | Case | Expected |
|---|---|---|
| A1 | Touches A at 2026-09-15 00:00, B at 2026-09-16, C at 2026-12-01 | C wins |
| A2 | Touches A at 2026-09-15 00:00 and B at 2026-09-16 | B wins |
| A3 | Only touch A at exactly 2026-09-15 00:00:00.000 | A wins (window includes its start) |
| A4 | Only touch A at 2026-09-14 23:59:59.999 | No creator. Sale goes to unattributed. |
| A5 | Click A on phone, registers with email X, pays 20 days later on laptop with Stripe email X | A credited, method `email` |
| A6 | Cookie says A (clicked 10 days ago), person types code `b-slug` at registration | B credited, flag `code_cookie_conflict`, commission held for review (if D3 = code wins) |
| A7 | No click, code typed `maya` | Maya credited, method `code` |
| A8 | Code typed is Maya's retired slug | Maya credited |
| A9 | `cid` in the form but no cookie (cookie blocked) | Credited, method `click_param` |
| A10 | Click on A's paused link, then sale | A not credited from that click. If no other touch, unattributed. |

### Clicks

| # | Case | Expected raw / counted |
|---|---|---|
| C1 | 3 clicks same IP and user agent on A within 40 minutes | 3 / 1, two rows with `repeat` |
| C2 | Then a 4th at 61 minutes after the first counted click | 4 / 2 |
| C3 | Same IP, different user agent, within 40 minutes | 2 / 2 |
| C4 | Same IP and user agent, clicks on A then B | 2 / 2 |
| C5 | User agent `facebookexternalhit/1.1` | 1 / 0, `bot`, no cookie set |
| C6 | Instagram in-app user agent on iPhone | 1 / 1 |
| C7 | TikTok in-app user agent on Android | 1 / 1 |
| C8 | `Sec-Purpose: prefetch` | 1 / 0, `prefetch` |
| C9 | `HEAD` request | 0 / 0, redirect only |
| C10 | Creator clicks own link while signed in to the portal | 1 / 0, `self` |
| C11 | Archived link | 1 / 0, `link_archived`, redirect to workshop page with no `creator` param |
| C12 | Expired link with `expired_url` set | 1 / 0, `link_expired`, redirect to `expired_url` |
| C13 | Paused creator | 1 / 0, `creator_paused`, existing cookie unchanged |
| C14 | Old link `/c/<code>?utm_source=instagram` | Counted, credited to the same creator |
| C15 | Retired slug | Counted, credited to the same creator |
| C16 | iPhone with an iOS device rule | Redirect to the rule's URL, click still counted |
| C17 | Redirect URL | Contains `creator=<slug>`, `cid=<43 char id>` and the UTM params, nothing else from the incoming query |

### Registrations, flags and dedupe

| # | Case | Expected |
|---|---|---|
| R1 | Same email registers twice for the same workshop | 1 registration, 1 Zoom registrant |
| R2 | Same email registers for two workshops | 2 registrations |
| R3 | Creator registers with their own email through their link | Recorded, flag `self_referral`, not in creator's counts |
| R4 | Disposable email domain | Recorded, flag `disposable_email`, counted |
| R5 | Self-referral then sale | Commission 34,389 created with `review_status = 'held'`. Owner voids, reversed 34,389. |

### Onboarding and emails

| # | Case | Expected |
|---|---|---|
| O1 | Approve | Slug, default link and template links created in one transaction. `creator.approved` queued once. |
| O2 | Approve twice (double click) | One creator, one email |
| O3 | Steps 1 and 2 open at 48 hours | `creator.onboarding_1` sent once |
| O4 | Steps done before 48 hours | No reminders |
| O5 | Reminder 3 sent, still open | No more reminders, shows in "Stuck in setup" |
| O6 | Steps 1, 2, 6, 7 done | `onboarding_completed_at` set, `creator.onboarded` sent once, webhook once |
| O7 | Accept agreement in the app | Portal shows step 1 done on reload |
| O8 | New material version published | Every creator gets `creator.agreement_updated`. After the effective date, clicks of creators who have not accepted are logged as `agreement_missing` and not counted until they accept. |
| O9 | Unsubscribed creator | Reminders and inactivity emails suppressed. Account emails still sent. |
| O10 | Test send of each template | Renders every merge tag, no `{{` left, button links work |

### Workshop dates and Zoom

Session at 2026-12-18 00:00 UTC, zone America/Los_Angeles, display zones LA, New York, Sydney.

| # | Case | Expected |
|---|---|---|
| W1 | Workshop page | "Thursday 17 December", "4:00 pm PT · 7:00 pm ET · Friday 11:00 am AEDT" |
| W2 | Reschedule to 2026-12-19 00:00 UTC | Zoom PATCH called once, `ics_sequence` 0 to 1, queued reminders cancelled, one `registrant.time_changed` per registrant, one `creator.workshop_changed` per eligible creator, history row written |
| W3 | Page after W2 | Shows Friday 18 December 4:00 pm PT on the next request with no restart |
| W4 | Creator link URLs after W2 | Identical to before |
| W5 | Zoom sandbox: register, PATCH time, open the stored join link | Join link still opens the meeting. If not, block launch and re-register in the reschedule flow. |
| W6 | Reschedule repeated with the same time | No emails, no Zoom call |
| W7 | Reschedule submitted twice (double click) | One set of emails (idempotency keys) |
| W8 | .ics after W2 | Same UID, `SEQUENCE:1`, new start |
| W9 | `meeting.updated` from Zoom with a different start | Owner alert, our time unchanged until accepted |
| W10 | GHL copy panel for W1 | `12-17-2026 04:00 PM`, `December 17th`, `4 PM PT \| 7 PM ET`, `12`, `17` |
| W11 | Reminder 24 hours before at the new time | Queued once, none at the old time |

### Links control

| # | Case | Expected |
|---|---|---|
| L1 | Bulk pause 48 links | Preview says 48 links, 31 creators. After apply, 48 link rows `paused`, 1 bulk history row plus 48 link rows. |
| L2 | Bulk set destination override then clear it | Links follow the template again |
| L3 | Rotate a link | New URL counted, old URL counted for the same creator until 365 days, then `link_archived` |
| L4 | Health check on a 404 destination twice | Every link using it `failing`, one owner alert |
| L5 | Creator tries to edit a destination through the API | 403 |
| L6 | Creator makes a 21st active link | Refused with a clear message |
| L7 | Creator changes slug once, then again | First allowed, second refused. Old slug still credits them. |
| L8 | Slug `admin` or another creator's retired slug | Refused |

### Views

| # | Case | Expected |
|---|---|---|
| V1 | Post snapshots 1,000 then 4,000, latest 4,000; 20 counted clicks | Views 4,000, 5.0 clicks per 1,000 views |
| V2 | Instagram returns an empty set | Shown as "no data", not 0, previous snapshot kept |
| V3 | View jump over the set multiple with flat likes | Post flagged, left out of per-1,000 figures |
| V4 | Content campaign at 200 cents per 1,000, min 1,000 views, min payout 500, max 50,000: 250,000 views | 50,000 cents (capped) |
| V5 | Same campaign, 123,456 views | 24,691 cents |
| V6 | Same campaign, 2,400 views | 0 (below the 500 cent minimum) |

---

## 12. Decisions for the owner

Each has a recommendation. The ten that block the build most come first.

| # | Decision | Recommendation |
|---|---|---|
| D1 | Where the workshop sign-up page and registrant emails live: Creator Army or GHL | Creator Army. One record drives the page, emails and Zoom, and sign-ups are credited the moment they happen. GHL can still get each contact through a webhook the team sets up. |
| D2 | Hold period against the refund policy | Keep 14 days only if the seat's refund window is 14 days or less. Otherwise set the hold to the refund window and keep the clawback clause for chargebacks. |
| D3 | A typed referral code against a cookie click from another creator | The typed code wins, flagged for a look. It is the person's own choice. Also decide whether codes work at Stripe checkout (needs promotion codes made by hand). |
| D4 | Payout schedule and minimum | Monthly on a fixed day for everything payable by the end of the previous month, A$50 minimum, balance rolls over. |
| D5 | Tax: ABN required, GST, overseas creators | ABN required before the first payout for Australian creators. Commission stated as GST inclusive, with RCTIs for GST registered creators if the accountant agrees. Overseas creators by individual agreement for now. |
| D6 | Commission on a creator's own purchase | None. Self-referred sales are held and voided. |
| D7 | Views: report only, or pay per view on referrals | Report only. Keep per-view pay inside content campaigns. Paying per view on the workshop link pays for attention, not partners. |
| D8 | Link host: the current domain or a short branded domain | Buy a short domain for links before launch. Every link printed or posted afterwards carries it, and the old host keeps working. |
| D9 | ABN check | Format and check digit at entry now. Live ABN Lookup before the first payout later. |
| D10 | Who sends creator emails | Creator Army from the business's own domain, so every lifecycle email is tied to a real event in this system. |
| D11 | What creators see about their sign-ups | Counts plus first initial and city if known. No names, no emails. |
| D12 | Country redirect rules | Not now. They need a trusted country source such as a CDN header. Device rules cover the app store case. |
| D13 | Pending commission when a creator is ended | Paid after its hold for sales before the end date, unless ended for breach involving that sale. |
| D14 | Repeat click window | 60 minutes per IP and user agent, as Dub does. |
| D15 | Active link limit per creator | 20 |
| D16 | Slug changes | One by the creator, unlimited by the owner, old slugs never reused. |
| D17 | Paused link behaviour | Still redirects to the workshop page, no credit, so old posts never show an error. |
| D18 | Agreement changes | 30 days' notice. Material changes need re-acceptance by the effective date or links stop crediting. |
| D19 | Disclosure standard | "#ad" at the start of every post or the platform's paid partnership label, and said out loud in videos. |
| D20 | Zoom meeting or webinar | Webinar for public workshops over 100 people, meeting for smaller ones. One per date either way. |

---

## 13. Build order

Each step ships with its tests from section 11 before the next starts.

1. Migration 033 and the click rules (7.2, 7.3, 7.6). Tests C1 to C17.
2. Slugs, default links on approval, campaign links, sub-IDs, QR, link builder (6). Tests O1, O2, L6 to L8, C14, C15.
3. Registration attribution with `cid` handoff and referral code, flags (7.4). Tests A6 to A10, R1 to R5.
4. Commission review and payable date (7.5). Tests M1 to M9, A1 to A5.
5. Links control (9). Tests L1 to L5.
6. Reschedule in one step, computed values, .ics, GHL copy panel (8). Tests W1 to W11, with W5 in a Zoom sandbox.
7. Onboarding steps, progress, reminders, agreement versions (3, 5). Tests O3 to O9.
8. Email set and wrapper (4). Test O10 for every template.
9. View reporting per creator and link (7.8). Tests V1 to V6.

The agreement goes to the lawyer in parallel with step 1, so the reviewed text is ready by step 7.
