# Attribution engine: design

Status: proposed, for CTO, engineering lead and DevOps review. Date: 14 Dec 2026. Branch: `wire-engines`.
Revision 2, 14 Dec 2026: merged with the competing proposal `alt/PROPOSAL.md` and hardened after an adversarial review. `REVIEW.md` records every change and why. `OWNER-DECISIONS.md` holds every choice only the owner can make.
Companion files: `WORKSHOP-FUNNEL.md` (the funnel this engine sits behind), `adr/` (one record per decision), `TEST-PLAN.md` (every rule as a test).

How to read this. Every binding rule has an id (`R-xx`). Tests in `TEST-PLAN.md` cite these ids. A rule says "must" and means it. Anything that needs the owner is in `OWNER-DECISIONS.md` (section 23 maps the old question ids), not decided here. File references are `path:line` on this branch as read on 14 Dec 2026.

Research used: `research/impact.md` (primary model), `research/networks.md`, `research/saas-trackers.md`, `research/ghl.md`. Citations look like `[impact §3]` or `[networks rule 6]`.

---

## 1. Goals and non-goals

### Goals
1. One credit rule, written once, that decides which creator a workshop sign-up belongs to and which creator earns on a later Stripe payment. Today the sign-up credit (`store.js:62-87`), the sale credit (`payments.js:33-40`) and the reporting touch (`tracking.js:213-249`) are three separate computations that can disagree.
2. Mirror impact.com's action model where it fits [impact §3]: an append-only ledger, derived actions with state `PENDING`, `APPROVED`, `REVERSED`, a lock date separate from state, intended and current amounts, a match type, a pinned terms version, and a reason code and actor on every change.
3. Close the 15 known problems listed in section 2, each with a test.
4. One read API that the console, hub, portal and mobile app all call, so every screen shows the same number for the same question.
5. Per-workshop analytics for creators (counts only) and per-session creator tables for the owner (with money).
6. Change nothing silently. A shadow mode runs the engine beside today's code, records every disagreement, and blocks cutover until each one is explained. History is backfilled. Rollback is one setting.

### Non-goals
- Moving money. The engine computes what is owed. People pay. `payouts.js` keeps recording payments that humans make.
- Writing to GoHighLevel. GHL may send us webhooks and we may read its API (`ghl-sync.js` is GET-only, `ghl-sync.js:31-34`). Nothing here posts to GHL.
- Multi-touch or split credit. One winner per person per lead [networks §6].
- Fingerprint attribution. Device and IP signals are fraud signals only [impact "don't copy" 1, networks rule 9].
- Any change to Amala projects.
- New runtime dependencies. The only dependency stays `pg` (`package.json`).

---

## 2. Today's code and the 15 known problems

| # | Problem | Where (verified) | Closed by |
|---|---|---|---|
| 1 | `/api/register` with any email plus a creator's own referral code credits with no click, and the typed code beats a real click from another creator because `code_wins` defaults to `on` | `store.js:68-75`, `links.js:19` (`code_wins: 'on'`), `server.js:290-293` | R-21 to R-27, ADR-0005 |
| 2 | `/hooks/ghl/registered` has no shared secret and no rate limit | `server.js:298-306` (comment at `:300` says so) | R-60, R-61 |
| 3 | The built-in workshop page pre-fills `referral_code` with the creator slug, so a no-click visit is credited as a typed code and skips review | `views.js:29`, called from `server.js:581`, `engine-routes.js:288` | R-25 |
| 4 | The click id leaks into redirect URLs (`cid=`), and the `ca_cid`/`ca_ref` cookies are unsigned | `links.js:262-266`, `link-templates.js:73-80`, `server.js:118`, `link-click.js:61` | R-10 to R-15, ADR-0002 |
| 5 | The reporting touch (`payments.last_touch_id`, `tracking.js:241`) and the commission creator (`payments.js:33-49`) are computed separately; about ten screens recount stats their own way | `server.js:610`, `server.js:666`, `hub.js:228`, `hub.js:318`, `console-data.js:120`, `links.js:247-250`, `portal.js:29-41`, `mobile-data.js:83-94`, `console-pages.js:79-80` | R-90 to R-95, section 17 |
| 6 | Cross-creator email back-fill: a click inherits the email of whoever last registered on that browser, and a verified sign-up stamps its email onto every click on that cookie, so a sale can match a click by another creator | `store.js:48`, `store.js:113`, matched at `payments.js:34` | R-16, R-41 |
| 7 | `registrations.attributed_at` holds the click time, not the sign-up time, so the sale window is measured from the click | `store.js:111` | R-30 |
| 8 | CGNAT: repeat dedupe on IP plus user agent merges two people and hands the second person the first person's cookie id | `store.js:39-45` | R-13 |
| 9 | `Store.attend` marks the latest registration for an email, which can be another creator's | `store.js:175-178` | R-36 |
| 10 | One person gets several rows: app sign-up plus GHL hook plus GHL sync | `server.js:304`, `ghl-sync.js:106`, `store.js:97-106` | R-32 |
| 11 | Sales are matched by Stripe email only. `metadata.ca_cid` is read (`payments.js:132`) but nothing ever sets it | `payments.js:132`, `stripe.js:23` | R-40 to R-44, ADR-0007 |
| 12 | `/w/<slug>` redirects to the GHL page with no `cid` (`server.js:577-578`); `/w/<template>/<creator>` records a click without the paused, self, bot or onboarding filters | `server.js:577-578`, `engine-routes.js:276-285` | R-17, R-18 |
| 13 | A dispute that arrives before its charge is dropped (`payments.js:150`); a refund can never go down because `refunded_amount` uses `GREATEST` | `payments.js:121`, `payments.js:150` | R-55, R-56 |
| 14 | `payments.js` hardcodes `'90 days'` while `rules.WINDOW` exists | `payments.js:35`, `payments.js:39`, `rules.js:1` | R-70, ADR-0004 |
| 15 | Hand credits skip the review flags; deactivated creators still earn | `unattributed.js:36-65` (no `reviewFlags`), `payments.js:30` (hand credit bypass), `payments.js:84-87` (checks `paused_at` only) | R-28, R-51 |

What is good and stays:
- Keyed, purpose-separated HMAC for email and IP (`security.js:15-19`).
- Encrypted payloads (`registrations.payload_enc`, `contacts.profile_enc`).
- The click redirect at `/c/<slug>` with its filter order (`link-click.js:15-27`).
- Per-charge advisory locks (`payments.js:118`).
- Stripe event dedupe (`stripe_events`, `payments.js:117`).
- Integer-cent money with half-up rounding (`rules.js:5-12`).
- The append-only audit triggers from migration 041.
- The events bus with dedupe keys and a PII check (`platform.js:288-305`).
- The jobs queue with backoff (`platform.js:11`).

---

## 3. Vocabulary

| Term | Meaning | Stored in |
|---|---|---|
| Visitor | One browser, named by a server-issued id `vid` (43 chars, same shape as today's `ca_cid`) | cookie `ca_vid`; `clicks.cookie_id` |
| Click | One request to a creator entry URL, recorded server side | `clicks` (existing) |
| Click ref | A signed reference to one click, carried in the landing URL as `k` (R-12). Holds no visitor id | URL, `ca_v` page token |
| Counted click | A click with `counted=true` (`043-affiliate-links.sql:69-73`) | view `counted_clicks` |
| Person | One human, keyed by `contacts.id` (unique on `email_hmac`, `010-platform-foundations.sql:31`) | `contacts` |
| Sign-up | One person registering for one session | `attr_signups` |
| Lead | The credit unit: one person credited to one creator for one sale window | `attr_leads` |
| Session | One scheduled workshop occurrence, named by `session_key` (`w:<workshops.id>`, `d:<workshop_dates.id>` for history, `none`) | `workshops`, `workshop_dates` |
| Sale | One Stripe charge for the partner seat | `payments` (existing) |
| Action | The commission record for one sale, impact's Action [impact §3] | `attr_actions` |
| Adjustment | A negative action against a paid sale (clawback) | `attr_actions` with `kind='adjustment'` |
| Terms | Versioned window, rate and hold values | `attr_terms` |
| Ledger entry | One immutable fact with an idempotency key | `attr_ledger` |

---

## 4. Pipeline

```
 creator post
     |
     v
 GET /c/<slug>[/<campaign>]  or  /w/<template>/<slug>   (one handler, R-17)
     |  filter: bot, prefetch, paused, onboarding, link state, self   (link-click.js:15-27)
     |  insert clicks row (no ledger row: clicks is the fact, section 11)
     |  Set-Cookie ca_vid=<vid>.<mac> (HttpOnly, Secure, SameSite=Lax)    (R-10)
     v
 302 to the workshop page with ?k=<signed click ref>  (no visitor id, R-12)
     |
     v
 POST registration  (/p/_register, /f/.../register, /api/register, GHL hook)
     |  identity: vid -> person (attr_identity_links)                      (R-16)
     |  sign-up: dedupe on (person, session_key)                            (R-32)
     |  credit rule: CLICK > CODE > PAGE, lock on CLICK per credit_policy   (R-20..R-27)
     |  session: registered session, else first scheduled after             (R-33)
     |  ledger signup.received, lead.credited | lead.contender
     v
 Zoom registrant -> confirmation -> reminders      (WORKSHOP-FUNNEL.md)
     |
     v
 attended / no_show (Zoom report, GHL attended hook)                         (R-35, R-36)
     |
     v
 Stripe charge.succeeded
     |  re-fetch the charge from Stripe (read only) under the charge lock   (R-55)
     |  match: STRIPE_REF > CUSTOMER > EMAIL > none -> unattributed queue    (R-40)
     |  window: lead.credited_at <= sale <= lead.expires_at                  (R-31)
     |  action PENDING, intended = current = 5% of net, lock_at = sale + 14d (R-50)
     |  fraud and review holds                                               (R-28, R-80)
     v
 lock job: PENDING and lock_at passed and no hold and fee known -> APPROVED  (R-52)
     |
     v
 payout run (human pays, payouts.js) -> cleared_at                           (R-53)

 refunds / disputes:  before paid -> current_amount recomputed, reason code  (R-54)
                      after paid  -> adjustment (clawback) netted next payout (R-57)
```

---

## 5. Identity

R-10. Visitor id. The server issues every visitor id. The cookie is `ca_vid=<vid>.<mac>`, where:
- `vid` is 32 random bytes in base64url, from `security.token()`;
- `mac` is the first 22 base64url characters of `HMAC-SHA256(deriveKey(HMAC_KEY,'visitor'), vid)`.

The cookie is set with `Set-Cookie` on the click redirect response:
- `HttpOnly`, `Secure` when `PUBLIC_URL` is https, `SameSite=Lax`, `Path=/`;
- `Max-Age` equal to `click_window_days` of the terms live at issue time.

A server-set HTTP cookie avoids Safari's 7-day cap on script-written cookies [ghl "weak points", impact §1.7].

R-11. A `ca_vid` whose mac does not verify is ignored and a new `vid` is issued. A legacy unsigned `ca_cid` is accepted for one `click_window_days` after cutover, only when a `clicks` row with that `cookie_id` exists. It yields match quality `legacy_cookie` in the ledger. After that period the reader is removed.

R-12. No visitor id in URLs, and no unsigned id of any kind. Destination URLs carry neither `cid` nor `creator` (today `links.js:262-266` and `link-templates.js:73-80` append both).

The redirect appends exactly one parameter to every destination, on our host or not: `k=<click ref>`. This is grafted from `alt/PROPOSAL.md` D3 because the realistic path is a tap inside the Instagram or TikTok in-app browser followed by "Open in browser", and a cookie set inside the in-app browser does not reach Safari or Chrome. A URL parameter does.
- `click ref` is `base64url(click_id, expires_epoch).<mac>` under `deriveKey(HMAC_KEY,'clickref')`. It carries no visitor id, so a copied URL can never join two people's browsers.
- It is accepted for a sign-up only while the page token is valid (12 h, `SESSION_MS` in `html-serve.js:28`), and never past `click_window_days`.
- The page copies it into the signed page token `ca_v` and the form posts it back. The GHL hook reads it from `page_url` during the transition.
- It never creates an identity link (R-14). Only the `ca_vid` cookie does.
- Reuse. A click ref that already produced a lead for person P1 yields only a `PAGE` candidate for any other person P2, and the lead gets flag `shared_click`. So a landing URL pasted into a group chat cannot hand one click's credit to everyone who opens it.

`cah` from revision 1 is retired; `k` replaces it everywhere.

R-13. CGNAT. A repeat click is decided on `vid`, never on IP plus user agent alone.
- A request with a valid `ca_vid` that has a counted click for the same creator inside `repeat_window_minutes` (`links.js:19`, default 60) is recorded with `filter_reason='repeat'`.
- A request without a cookie always gets a new `vid`.
- If its IP HMAC and user agent match a counted click for the same creator inside the repeat window, it is recorded `counted=false, filter_reason='repeat'` for stats only. It still gets its own fresh `vid`.

The `cookieId = prior.cookie_id` reuse at `store.js:45` is removed.

R-14. Identity links. When a request carries a verified `vid` and names a person, the engine upserts `attr_identity_links(vid, contact_id, source)`. A request names a person in these cases:
- a sign-up form;
- a checkout start;
- a creator-app login, which is never a buyer identity and is recorded with `source='login'` only for the self-referral check.

`first_seen_at` is kept and `last_seen_at` is updated. This is impact's `identify` step done server side [impact §1.8, §4].

R-15. Email. Emails enter the engine only as `privacy.email(email)` (`security.js:17`): lowercase, trim, then HMAC-SHA256 under the `email` purpose key. No raw email is written to any `attr_*` table or to `attr_ledger.data`.

R-16. No email on clicks. `clicks.email_hmac` is no longer written: remove `store.js:48` subselect and `store.js:113` update.
- Click to person joins go only through `attr_identity_links`.
- A click on a visitor linked to person P can credit P only through the credit rule in section 6, never through an email join.

### Entry points (R-17, R-18)

R-17. Every creator entry URL runs the same handler, `engine/attribution/click.js` (today `link-click.js`). That covers `/c/<slug>`, `/c/<slug>/<campaign>`, `/w/<template>/<slug>` and `/w/<slug>`.
- The filter order is `link-click.js:15-27`: bot, prefetch, creator paused or inactive, onboarding, link archived, paused or expired, self.
- Prefetch also covers subresource loads: a request whose `Sec-Fetch-Dest` header is present and is not `document` is filtered `prefetch` (from `alt/PROPOSAL.md`). An `<img>` or `<iframe>` pointing at a creator link therefore never counts and never sets a cookie, which closes cookie stuffing in browsers that send the header.
- `/w/<template>/<slug>` (`engine-routes.js:276-285`) gets the same filters, and cookies are set only when the click is counted or a repeat (`link-click.js:61`).

R-18. `/w/<slug>` is a creator entry. It records a click, then serves our workshop page (`WORKSHOP-FUNNEL.md`). The GHL redirect at `server.js:578` is removed at funnel cutover. Until then it redirects with `k`, never with `cid`.

---

## 6. The credit rule

This decides the lead. A sale only inherits from a lead (section 8).

R-20. Inputs at sign-up: the person `P`; the sign-up time `t` (the server's receive time, or the source's own submission time for GHL sync, `store.js:94`); the verified visitor `V` (the `ca_vid` cookie only); the verified click ref `K` (R-12); a typed code `C`; the page creator `G`, meaning the creator whose page rendered the form, taken from the signed page token `ca_v` (`html-serve.js:205`); and the source.

R-21. Candidates. Each is computed independently:
- `CLICK`: the latest counted click `k` such that:
  - `k.id` is `K`, or `k.cookie_id` is `V`, or is a `vid` linked to `P` in `attr_identity_links` with `first_seen_at <= t`;
  - `k.creator` is active;
  - `t - click_window_days <= k.ts <= t`.
  Ties on `ts` break on the higher `clicks.id`.
- `CODE`: `C` trimmed and lowercased resolves through `links.resolveCreator` (`links.js:222-229`) to an active creator.
- `PAGE`: `G` resolves to an active creator.

R-22. Precedence: `CLICK` over `CODE` over `PAGE`. One winner. The losers are written to the ledger as `lead.contender` with reason `LOST_PRECEDENCE` [networks rule 8, impact §5 "Credit If Winner"].

R-23. Lock. A person has at most one live lead, meaning `state in ('provisional','locked')` and `expires_at > t`.
- A `CLICK` lead is `locked`. A later sign-up by the same person inside the lead's life never changes the creator. New candidates are written as `lead.contender` with reason `LEAD_LOCKED`.
- A `CODE` or `PAGE` lead is `provisional`. A later `CLICK` candidate for a different creator supersedes it: the old lead goes to `superseded` with reason `SUPERSEDED_BY_CLICK`, and a new locked lead is created. A later `CODE` or `PAGE` candidate never supersedes a provisional lead.

R-23a. Credit policy is a terms field, not code. `attr_terms.credit_policy` is `lock_at_signup` (default, the rule above, which `alt/PROPOSAL.md` D2 reaches independently as "first qualifying registration wins") or `last_click_at_sale` (today's behaviour). Under `last_click_at_sale`, at sale time the engine also looks for the latest counted click by a different active creator on any visitor linked to the buyer with `L.credited_at < k.ts <= s` inside `click_window_days`. If one exists it supersedes the lead (reason `SUPERSEDED_BY_CLICK`) and the sale inherits the new lead. A lead pins its terms version, so flipping the policy only affects leads credited afterwards. The choice is the owner's (OWNER-DECISIONS C1).

R-23b. Shared browser. When the winning `CLICK` candidate's visitor `V` is already linked to a different person's live lead, the new lead is created `provisional` with flag `shared_visitor`, never `locked`. A real click on the person's own device later supersedes it. This stops one browser registering many real people's emails to lock them to one creator (lead squatting), without blocking a household that shares a laptop from being credited at all.

R-24. Expiry. A lead's `expires_at` is `credited_at + sale_window_days` from its terms. When a sign-up arrives after `expires_at`, the old lead moves to `expired` (reason `WINDOW_ENDED`) in the same transaction and the rule runs fresh.

R-25. No pre-fill. The workshop page never pre-fills `referral_code` (remove the value at `views.js:29`). Only text the person types is a `CODE` candidate. The creator a page was rendered for is a `PAGE` candidate, never a `CODE`.

R-26. Typed codes:
- may create a provisional lead when no locked lead exists;
- may not displace a `CLICK` candidate or a locked lead;
- may not displace an earlier provisional lead.

A conflict where `CODE` names a different creator from the winning `CLICK` adds flag `code_click_conflict` to the lead. The `code_wins` setting (`links.js:19-21`) is retired. ADR-0005 records the behaviour change.

R-27. Review. Every `CODE` lead carries hold reason `unverified_code`. Every `PAGE` lead carries `page_only`.
- Provisional leads count in creator stats only after review. The exception is `CODE`, which counts as a sign-up but its sale action is held (R-51).
- `PAGE` leads are invisible to the creator until the owner confirms them. This is parity with `needs_review` today (`store.js:85`, `store.js:140-144`).
- Confirming writes `lead.confirmed` (actor owner, reason required) and sets `state='locked'`.

R-28. Self-referral. A candidate is self-referral when any of these hold:
- the creator's `email_hmac` equals `P`'s;
- `V` is linked to the creator in `attr_identity_links` with `source='login'`;
- the click was filtered `self` (`link-click.js:25`).

With setting `self_referral='hold'` (`links.js:19`, default) the lead is created with hold reason `self_referral`. With `'block'` no lead is created and the ledger records `lead.rejected` with reason `SELF_REFERRAL`. The same check runs for owner hand credits (R-51).

R-29. Inactive or paused creators. A creator with `status<>'active'` or `paused_at` set cannot be a `CODE` or `PAGE` candidate. Their clicks are already uncounted (`link-click.js:18`).

R-30. `credited_at` is the sign-up time `t`. The click time is stored separately as `click_at`. This fixes problem 7.

R-31. Sale window. A sale at time `s` can use lead `L` only if `L.credited_at <= s <= L.expires_at`. Both bounds come from the lead's pinned terms.

Pseudo code (the whole rule, in one transaction holding `pg_advisory_xact_lock(hashtextextended(email_hmac,0))`, the lock `store.js:96` already takes):

```
signup(P, t, V, C, G, source, session_key, idem):
  if ledger has idem: return stored result                       # R-63
  s = signups.find(P, session_key)                               # R-32
  if s: ledger signup.duplicate; return s
  L = leads.live(P, t)                                           # expires lazily, R-24
  cands = [click(P,V,t), code(C), page(G)] filtered active, not null
  win = first by precedence CLICK, CODE, PAGE (CLICK: latest ts, then id)
  if L.state == locked:           record contenders(LEAD_LOCKED); lead = L
  elif L.state == provisional:
      if win.type == CLICK and win.creator != L.creator: supersede(L); lead = create(win)
      else: record contenders(LEAD_LOCKED); lead = L
  elif win: lead = create(win)   # self-referral, flags and holds applied here
  else: lead = null
  s = signups.insert(P, session_key, lead, t, V, source)
  ledger signup.received, lead.credited or lead.contender
```

---

## 7. Sessions and attendance

R-32. Sign-up dedupe. One `attr_signups` row per `(contact_id, session_key)` when `session_key<>'none'`.
- The app, the funnel, `/p`, the GHL hook and GHL sync all resolve to the same row.
- For `session_key='none'`, a second submission by the same person within `REGISTRATION_DEDUPE_MS` (`rules.js:4`, 10 minutes) of the first returns the first.
- `registrations` rows keep being written in phases A to D for compatibility. `attr_signups.registration_id` points at the first.

R-33. Session assignment:
- When the sign-up names a Zoom session (`workshop_registrants.workshop_id`), `session_key='w:'||workshop_id`, with `session_rule='registered'`.
- Otherwise it is the first session with `starts_at >= t`, taken from `workshops` with `status in ('scheduled','ended')`, then `session_rule='next_scheduled'`.
- If no such session exists, `session_key='none'` and `session_rule='none'`.

This is the rule at `console-pages.js:75-80`, moved into the engine. Three differences, each listed in section 22:
- a sign-up already tied to a Zoom session is never also counted in a date window;
- `workshop_dates` are used only in backfill, as `d:<id>`, because they carry no Zoom session;
- the bound is inclusive at `starts_at`.

R-34. When a session is cancelled, sign-ups keep their `session_key`. When a session is rescheduled, `session_key` does not change because the id does not change. Assignment is fixed at sign-up and never recomputed. A later re-registration for another session is a new sign-up row.

R-35. Zoom attendance. `workshops.importReport` (`workshops.js:381-422`) sets `workshop_registrants.outcome`. The engine writes `attendance.recorded` or `attendance.no_show` for the sign-up `(contact_id, 'w:'||workshop_id)`, with idempotency key `att:w:<workshop_id>:<contact_id>:<outcome>:<import_run>`. The sign-up's `outcome` is the latest import's value. A manual re-import that changes `no_show` to `attended` is a new fact, not a key reuse, so it applies and raises no alert. Reports read the projection, so a flipped outcome is counted once.

R-36. GHL attendance hook (`server.js:307-311`, email only). The engine attaches attendance to the person's sign-up whose session has `started_at` (or `starts_at` when `started_at` is null) at or before the hook's receive time. Of those, the latest session wins. If none exists, the event goes to `attr_unmatched` with reason `NO_SESSION` for owner review. The latest registration for the email is no longer used (`store.js:177-178`). Attendance never changes a lead's creator.

---

## 8. Sales

R-40. Match order for one Stripe charge, first hit wins:

| Order | Match type | Key | Source |
|---|---|---|---|
| 1 | `STRIPE_REF` | `client_reference_id` or `metadata.ca_lead` = `l-<lead_id>-<mac>` | Checkout Session we create (ADR-0007), read by PaymentIntent through `stripe.js:23` |
| 2 | `CUSTOMER` | Stripe customer id found in `attr_stripe_customers` | set when a `STRIPE_REF` sale links the customer |
| 3 | `EMAIL` | charge email HMAC (`payments.js:18`), then `contacts`, then the person's live lead | charge billing, receipt or metadata email |
| 4 | none | | goes to the unattributed queue (`unattributed.js:26-32`) with reason `NO_LEAD` or `OUTSIDE_WINDOW` |

R-41. A match only selects a person or lead. The creator always comes from the lead. No sale is ever matched to a click directly. This retires the `counted_clicks` email branch at `payments.js:34-36`.

Revision 1 had a `VISITOR` match on `metadata.ca_vid` and a sale-time click lead. Both are deleted: nothing sets `ca_vid` on a charge (R-12 keeps ids out of URLs, and a Checkout Session we create carries `STRIPE_REF`), so the branch could never run. The only sale-time click lookup left is the `last_click_at_sale` policy (R-23a), which goes through identity links, not charge metadata.

`CUSTOMER` only matches once phase G links a Stripe customer to a lead, so it is inert until then.

R-41a. Lock order. The sale path takes the charge lock (`payments.js:118`), resolves the person, then takes the person lock (`pg_advisory_xact_lock(hashtextextended(email_hmac,0))`, the lock sign-up uses) before reading the live lead. Sign-up never takes a charge lock, so the order is always charge then person and the two cannot deadlock. Without this, a sale and a sign-up for the same person in the same second could attach the sale to a lead that the sign-up is superseding.

R-42. Conflict. If the order-1 key names lead A and the email resolves to a person whose live lead B has a different creator, A wins. The action gets hold reason `ref_email_conflict`. Both are in the ledger.

R-43. Seat filter. Unchanged. A charge whose products are not in `STRIPE_SEAT_PRODUCT_IDS` is ignored. A product mismatch sets `payments.status='needs_review'` (`payments.js:9-19`). No action is created for `needs_review` until the owner approves (`payments.js:154-161`).

R-44. Repeat payments by one person, such as instalments, each create their own action. Each must pass R-31 against the lead. This keeps today's behaviour, where each payment needs a touch inside 90 days (`payments.js:35`). Whether to lock a customer to the creator for every later payment is question Q3.

---

## 9. Actions: amounts, states, hold, lock, reversal

R-50. Creation. One sale action per `(payment_id, mode)`:
- `rate_bp` comes from `creator_rate_changes` live at the sale time, else the terms' `commission_bp` (`payments.js:47-48`);
- `base_net_cents` is the Stripe net after fees (`payments.js:15`);
- `intended_amount_cents = commission(base_net_cents, rate_bp)` (`rules.js:12`, half-up);
- `current_amount_cents` starts equal to the intended amount;
- `state='PENDING'`;
- `lock_at = event_at + hold_days`;
- `referring_at` is the lead's `click_at` or its `credited_at`;
- `currency` and `base_net_cents` are the balance transaction's settlement currency and net. A charge whose settlement currency differs from its charge currency keeps today's route to review (`payments.js:13-14`).

R-51. Holds. `hold_reasons` is the union of:
- the lead's holds (`unverified_code`, `page_only`, `self_referral`, `code_click_conflict`);
- the sale's own checks: `self_referral` (buyer email equals creator email, `payments.js:86`), `creator_paused`, `creator_inactive`, `ref_email_conflict`;
- fraud rule holds (R-80).

An owner hand credit (`unattributed.credit`) runs the same checks and gets the same holds. It no longer bypasses them. A creator whose `status='inactive'` at the sale gets `creator_inactive`. Whether that should reverse instead of hold is question Q5.

R-52. Lock. A job every tick (60 s, `platform.js:11`) moves `PENDING` to `APPROVED` and sets `locked_at=now()` when all of these hold:
- `lock_at <= now()`;
- `hold_reasons` is empty, or `review='approved'`;
- the payment's `fee_pending=false`;
- `payments.status='seat'`.

Approving early does not move `lock_at` [impact §3, networks §8]. Ledger: `action.locked`, actor `job:lock`.

The job selects candidates `FOR UPDATE SKIP LOCKED`, so two processes never lock the same action and a refund holding the row is waited for on the next tick, not raced.

R-53. Paid. `payouts.js` marks commissions paid (`payouts.js:154`). The engine mirrors that to `attr_actions.cleared_at` and writes ledger `action.cleared`, actor `owner`. The engine never initiates a payout. The payout transaction locks the actions it clears `FOR UPDATE`, so a refund that lands during a payout is applied either before (as a change) or after (as an adjustment), never half to each.

R-53a. A payout run is refused while any money reconciliation check (section 19, checks 1 to 3 and 7) is failing. That is the control that replaces paging a person at night for money problems: nothing is paid on a red ledger.

R-54. Before payment, refunds and disputes change `current_amount_cents` in place:
- `current = intended - refundReversal(intended, gross, min(gross, refunded + disputed))`, the formula at `payments.js:64-65`, `rules.js:17-21`;
- each change writes `attr_action_changes` with reason `ITEM_RETURNED` (refund), `CONS_FRAUD` (dispute opened), `DISPUTE_WON` (dispute won), or `ORDER_UPDATE` (fee confirmation);
- full reversal sets `state='REVERSED'`, reason `ITEM_RETURNED` or `CONS_FRAUD`.

This keeps today's edit-until-paid behaviour, and it departs from impact, which freezes edits at lock (ADR-0008).

R-55. Re-fetch, do not order. On every charge, refund or dispute event, after taking the charge lock, the engine fetches the charge with its refunds and disputes from the Stripe API (a GET, read only) and applies Stripe's current totals: `amount_refunded`, and the sum of disputes not won. The event body is only a trigger. `GREATEST` (`payments.js:121`) is removed, so a failed or cancelled refund lowers the amount. Revision 1 ordered events by `event.created`, which is in whole seconds, so two events in one second could leave the older state applied. Re-fetching makes order irrelevant and deletes the `attr_stripe_objects` table. If the fetch fails, the handler returns 500 and Stripe retries, and the event is not marked seen. The fetch runs inside the lock with the existing Stripe client timeout, which holds one charge's lock for at most that long.

R-56. A dispute for a charge we have not seen fetches the charge (R-55) and inserts the payment in the same transaction, so there is no orphan to store. Today it is dropped at `payments.js:150`.

R-57. After payment, a change creates or updates one open adjustment per sale: `kind='adjustment'`, linked by `parent_action_id`, amount = the recomputed current amount minus what has already been cleared for that sale (parent plus settled adjustments). It is usually negative (today's clawback, `payments.js:54-62`, mapped to `commissions.status='clawback_owed'`). It can be positive: a dispute lost and clawed back, then won, gives the creator the money back through a positive adjustment. Revision 1 forbade positive adjustments, which left that case with no way to pay. The invariant, checked nightly (section 19 check 2), is that cleared plus open amounts for one sale stay between 0 and the intended amount. What happens to a clawback the creator never earns back is the owner's call (OWNER-DECISIONS P3).

R-58. Void. The owner can void any non-cleared action with a reason, which sets `state='REVERSED'` and reason `NOT_COMPLIANCE_TERMS` or `CONS_FRAUD`. Voiding a cleared action creates an adjustment.

Reason codes (closed list, a `CHECK` constraint): `ORDER_UPDATE`, `ITEM_RETURNED`, `CONS_FRAUD`, `DISPUTE_WON`, `CONS_ERROR`, `ORDER_ERROR`, `CREATOR_DISPUTE`, `NOT_COMPLIANCE_TERMS`, `CREATOR_NOT_ACTIVE`, `TEST_ACTION`, `SELF_REFERRAL`, `LOST_PRECEDENCE`, `LEAD_LOCKED`, `SUPERSEDED_BY_CLICK`, `WINDOW_ENDED`, `OUTSIDE_WINDOW`, `NO_LEAD`, `NO_SESSION`, `REVIEW_APPROVED`, `REVIEW_VOIDED`, `LEGACY_IMPORT`, `RESET`, `OTHER`. These are impact's list [impact §3, "what we copy" 12] plus the engine's own credit reasons.

---

## 10. Terms

R-70. All window, rate and hold values come from `attr_terms`. No literal `'90 days'`, `WINDOW`, `HOLD` or `RATE_BP` remains in attribution or payment code (`payments.js:35,39`, `rules.js:1,11,13`, `unattributed.js:51`). `rules.js` keeps `commission`, `refundReversal` and `roundRatio` as pure functions.

R-71. Version 1 is seeded from today's values:
- `commission_bp=500` (`rules.js:11`);
- `click_window_days=90` and `sale_window_days=90` (`rules.js:1`);
- `hold_days=14` (`rules.js:13`, set by the owner 12 Dec 2026);
- `effective_from='1970-01-01T00:00:00Z'`.

R-72. The live version for an event at time `x` is the row with the greatest `effective_from <= x`.
- A lead pins its version at `credited_at`.
- An action pins its version at `event_at` for rate and hold.
- The sale window always comes from the lead's version.

A new version never changes a pinned row [impact §3 "contract versioning"].

R-73. Terms rows are append-only (trigger, as in migration 041). `effective_from` must be at least now plus `notice_days`, and `notice_days` defaults to 0 until the owner sets a notice policy (Q7). Creating a version needs the owner role, a reason, and writes `config_changes` and `admin_audit`.

---

## 11. Ledger

R-60 to R-63 cover webhooks and idempotency (section 14). The ledger rules:

R-64. `attr_ledger` is append-only. A trigger rejects `UPDATE` and `DELETE`, as `041-db-audit-append-only.sql` does for `admin_audit`. Every row has:
- `idempotency_key` (unique);
- `kind`;
- `mode` (`shadow`, `live`, `backfill`), which says which path wrote the row. It is provenance only; projections carry no mode (R-65);
- `occurred_at`, `recorded_at`;
- `actor`;
- `reason_code` (nullable only for kinds that record a plain fact);
- `terms_version` where relevant;
- typed foreign keys;
- `data jsonb` capped at 4 KB.

`data` passes `platform.checkData` (`platform.js:288-296`), which rejects PII keys and non-integer money.

R-65. Projections (`attr_signups`, `attr_leads`, `attr_actions`, `attr_action_changes`, `attr_identity_links`) are written in the same transaction as their ledger row. Projections are not split by mode. There is one engine view of leads and sign-ups from the first backfill onwards, and one table of actions that mirrors legacy until money cutover and is engine-owned after it (section 21). There is no asynchronous tailer, so the bigserial commit-order gap cannot drop an entry. A rebuild script replays the ledger by `id` into empty projection tables and diffs them against the live ones.

R-66. Checkpoint. A nightly job writes `attr_ledger_checkpoints(day, first_id, last_id, row_count, digest)`. `digest` is SHA-256 over the canonical JSON of the day's rows in `id` order. The reconciliation job recomputes every past digest weekly, and a mismatch is a P1 alert. This is tamper evidence without per-row chain contention (ADR-0003).

The ledger is the credit and money record. It does not copy facts that already have an append-only home: clicks stay in `clicks`, page views in `funnel_views` (`014-funnels.sql:51`), messages in `messages`, consent in `consent_records`, provisioning in `admin_audit`. Revision 1 wrote all of those into the ledger too; that doubled the write cost of every click and page view for no question anyone asks of the ledger.

Ledger kinds (closed list): `identity.linked`, `signup.received`, `signup.duplicate`, `session.assigned`, `lead.credited`, `lead.contender`, `lead.superseded`, `lead.expired`, `lead.confirmed`, `lead.rejected`, `lead.voided`, `attendance.recorded`, `attendance.no_show`, `sale.received`, `sale.matched`, `sale.unmatched`, `action.created`, `action.modified`, `action.held`, `action.reviewed`, `action.locked`, `action.reversed`, `action.cleared`, `adjustment.opened`, `adjustment.modified`, `adjustment.settled`, `terms.published`, `forget.applied`.

---

## 12. Fraud and quality

R-80. Hold, never drop [networks rule 15]. A fraud signal adds a hold reason or a flag. It never deletes a row or skips a ledger entry. Every rule lives in `attr_fraud_rules` with `mode in ('off','observe','hold')`. `observe` records the signal in the ledger and on the console without holding.

R-81. Rules and their state at launch:

| Rule | Signal | Launch mode | Threshold |
|---|---|---|---|
| `self_referral` | R-28 | hold (follows `links_self_referral`) | none |
| `bot_prefetch` | `tracking.botReason` (`tracking.js:49-53`) | click not counted (today) | none |
| `code_velocity` | provisional `CODE` leads per creator per rolling window | observe | owner sets (Q6) |
| `multi_signup_same_click` | one `click_id` credited to more than one person | observe | owner sets (Q6) |
| `disposable_email` | `disposable-domains.js` (today, `store.js:78`) | hold on sale action | none |
| `same_ip_as_creator` | today's query (`store.js:79-80`) | hold on sale action | none |
| `fast_click_to_signup` | seconds between click and sign-up | observe | owner sets (Q6) |
| `creator_cvr_outlier` | sign-ups per counted click per creator against the program median | observe | owner sets (Q6) |

No threshold is invented here. In `observe` the console shows each distribution, so the owner can set a threshold from real data.

R-82. One click, one click ref or one visitor crediting more than one person is always flagged in the ledger, whatever the rule's mode, and the later leads follow R-12 (click ref) and R-23b (visitor).

R-83. Data-center and proxy IP checks are not in v1. They need the raw IP at click time and a maintained ASN list, which is a new data dependency. This is listed in section 24.

---

## 13. Privacy, consent, retention, right to be forgotten

R-84. PII classes:
- Email and phone are HMAC only in attribution tables.
- Names and the raw form payload stay encrypted where they are today (`registrations.payload_enc`, `contacts.profile_enc`).
- The ledger holds ids, HMACs and integer amounts only.
- The creator read scope returns no person-level rows, no money and no rates (section 17).

R-85. Right to be forgotten. `contacts.forget` (existing, with `tracking.forget`, `tracking.js:291-296`) also does the following:
- nulls `attr_identity_links.contact_id` for the person;
- sets `attr_signups.forgotten_at`;
- writes `forget.applied` to the ledger.

Leads and actions keep `contact_id` as a bare integer. With the contact's HMAC and profile erased, it no longer identifies anyone. Financial records stay because commission history must remain auditable. How long they stay is question Q8.

R-86. Retention, the parts decided without the owner:
- `clicks.ip_hmac` and `clicks.ua` for clicks that never became a lead are nulled once the click is older than `click_window_days`, because they can no longer credit anyone.
- Ledger and actions are kept until the owner sets a period (Q8).

R-87. Consent. Attribution cookies are set by our server for the creator program's own function, and no third-party tag is added. Whether a cookie notice is needed for the audiences we serve (AU, US) is a question for counsel (Q9). The registration consent checkbox stays mandatory (`html-serve.js` requires it). Messaging consent is in `WORKSHOP-FUNNEL.md`.

---

## 14. Idempotency and webhook security

R-60. `/hooks/ghl/registered` requires header `x-ghl-secret` equal to `GHL_INBOUND_SECRET`, compared with `secretEqual`, as `/hooks/ghl/attended` already does (`server.js:308`).
- The owner adds the header in the GHL workflow's webhook action. That is configuration the owner does inside GHL. We do not write to GHL.
- It is rate limited with the existing machine-endpoint limiter values (`ingestLimited`, 60 per minute, `server.js:115`), keyed on the secret, not the IP, because GHL posts from shared IPs.
- Click credit from this hook requires a valid `k` click ref in `page_url`. A raw `cid` is ignored. With no token, the hook's `creator` field is a `PAGE` candidate.

R-61. A request without the header gets 401. A request over the limit gets 429. Both are written to `attr_ingest_log` (source, status, reason, received_at, body SHA-256; never the body).

R-62. Idempotency keys. Every write carries one, and a replay returns the stored result:

| Write | Key |
|---|---|
| Click | `click:<clicks.id>`, the row id from the insert (`store.js:47`) |
| App or funnel sign-up | `signup:app:<sha256(email_hmac, session_key, form_nonce)>`, where `form_nonce` is the `ca_v` token id or a hidden nonce minted per page view. The payload hash for R-63 covers only the decision inputs (person, session, `K`, `V`, code, page creator), so a resubmit that fixes a typo in a first name is a plain replay, not a `key_reuse` alert |
| GHL registered hook | `signup:ghl:<sha256(raw body)>` |
| GHL sync | `signup:ghlsync:<GHL submission id>` |
| Owner confirm or void | `review:<entity>:<id>:<decision>:<request nonce>` |
| Zoom attendance | `att:w:<workshop_id>:<contact_id>:<outcome>:<import_run>` (R-35) |
| GHL attendance | `att:ghl:<sha256(raw body)>` |
| Stripe | `stripe:<event.id>` (today's `stripe_events` table stays the first gate) |
| Lock job | `lock:<action_id>` |
| Payout clear | `clear:<action_id>:<payout_request_id>` |
| Terms | `terms:<version>` |
| Backfill | `backfill:<table>:<id>` |
| Shadow | the live key prefixed `shadow:` |

R-63. Replays. A duplicate `idempotency_key` on `attr_ledger` (unique violation inside a savepoint) means the work was done. The handler returns the projection row the original produced and writes nothing else. A replay with the same key and a different payload hash is recorded in `attr_ingest_log` as `key_reuse` and raises an owner alert.

---

## 15. Schema (migrations 045 to 051)

Conventions follow the repo:
- `bigserial` ids;
- `timestamptz`;
- integer cents in `bigint`;
- `CHECK` constraints for enums;
- one statement per line;
- `-- no-transaction` first line for files with `CREATE INDEX CONCURRENTLY` (`db.js:27-29`).

Each migration is additive (expand phase). Indexes on existing hot tables are built concurrently in a separate no-transaction file. Down steps are listed. In production, rollback is a forward migration [database-migrations skill].

### 045-attr-terms.sql
```
attr_terms(
  version int PRIMARY KEY CHECK (version > 0),
  commission_bp int NOT NULL CHECK (commission_bp BETWEEN 0 AND 10000),
  click_window_days int NOT NULL CHECK (click_window_days > 0),
  sale_window_days int NOT NULL CHECK (sale_window_days > 0),
  hold_days int NOT NULL CHECK (hold_days >= 0),
  notice_days int NOT NULL DEFAULT 0 CHECK (notice_days >= 0),
  credit_policy text NOT NULL DEFAULT 'lock_at_signup' CHECK (credit_policy IN ('lock_at_signup','last_click_at_sale')),
  effective_from timestamptz NOT NULL UNIQUE,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 300),
  created_by text NOT NULL CHECK (length(created_by) <= 80),
  created_at timestamptz NOT NULL DEFAULT now())
seed: (1, 500, 90, 90, 14, 0, 'lock_at_signup', '1970-01-01Z', 'Values in force before the engine (rules.js); credit policy per OWNER-DECISIONS C1', 'system')
Shadow and backfill run on the seeded default. The owner answers C1 before phase F; if the answer is `last_click_at_sale`, version 1 is reseeded before cutover (no lead has paid on it yet), so no terms change notice is needed.
trigger attr_terms_append_only: BEFORE UPDATE OR DELETE -> raise
down: DROP TABLE attr_terms (only before phase E)
```

### 046-attr-ledger.sql
```
attr_ledger(
  id bigserial PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  kind text NOT NULL CHECK (kind IN (<section 11 list>)),
  mode text NOT NULL CHECK (mode IN ('shadow','live','backfill')),
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL CHECK (actor ~ '^(system|owner|staff:[0-9]+|webhook:(stripe|zoom|ghl)|job:[a-z_]+|backfill)$'),
  reason_code text CHECK (reason_code IN (<section 9 list>)),
  terms_version int REFERENCES attr_terms(version),
  creator_id bigint REFERENCES creators(id),
  contact_id bigint REFERENCES contacts(id),
  click_id bigint REFERENCES clicks(id),
  lead_id bigint, signup_id bigint, action_id bigint,        -- FKs added in 048/049
  payment_id bigint REFERENCES payments(id),
  workshop_id bigint REFERENCES workshops(id),
  data jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(data) <= 4096))
index attr_ledger_contact (contact_id, occurred_at) WHERE contact_id IS NOT NULL
index attr_ledger_creator (creator_id, occurred_at) WHERE creator_id IS NOT NULL
index attr_ledger_action (action_id) WHERE action_id IS NOT NULL
index attr_ledger_lead (lead_id) WHERE lead_id IS NOT NULL
trigger attr_ledger_append_only
attr_ledger_checkpoints(day date PRIMARY KEY, first_id bigint NOT NULL, last_id bigint NOT NULL,
  row_count bigint NOT NULL, digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'), computed_at timestamptz NOT NULL DEFAULT now())
attr_ingest_log(id bigserial PRIMARY KEY, source text NOT NULL, status int NOT NULL, reason text, body_sha256 text,
  idempotency_key text, received_at timestamptz NOT NULL DEFAULT now())
```

### 047-attr-identity.sql
```
-- No attr_visitors table: a vid proves itself with its mac (R-10), and clicks.cookie_id already records first use.
attr_identity_links(id bigserial PRIMARY KEY, vid text NOT NULL CHECK (vid ~ '^[A-Za-z0-9_-]{43}$'),
  contact_id bigint REFERENCES contacts(id),            -- nulled by forget
  creator_id bigint REFERENCES creators(id),            -- set for source='login'
  source text NOT NULL CHECK (source IN ('signup','checkout','login','ghl_hook','ghl_sync','backfill')),
  first_seen_at timestamptz NOT NULL, last_seen_at timestamptz NOT NULL,
  CHECK ((contact_id IS NULL) <> (creator_id IS NULL) OR contact_id IS NULL))
unique attr_identity_person (vid, contact_id) WHERE contact_id IS NOT NULL
unique attr_identity_creator (vid, creator_id) WHERE creator_id IS NOT NULL
index attr_identity_contact (contact_id) WHERE contact_id IS NOT NULL
attr_stripe_customers(stripe_customer_id text PRIMARY KEY CHECK (stripe_customer_id ~ '^cus_'),
  contact_id bigint REFERENCES contacts(id), lead_id bigint, linked_at timestamptz NOT NULL, source text NOT NULL)
```

### 048-attr-leads.sql
```
attr_leads(id bigserial PRIMARY KEY,
  contact_id bigint NOT NULL REFERENCES contacts(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  state text NOT NULL CHECK (state IN ('provisional','locked','superseded','expired','rejected','void')),
  match_type text NOT NULL CHECK (match_type IN ('CLICK','CODE','PAGE','MANUAL','LEGACY')),
  click_id bigint REFERENCES clicks(id), click_at timestamptz,
  credited_at timestamptz NOT NULL, expires_at timestamptz NOT NULL,
  terms_version int NOT NULL REFERENCES attr_terms(version),
  hold_reasons text[] NOT NULL DEFAULT '{}' CHECK (hold_reasons <@ ARRAY['unverified_code','page_only','self_referral','code_click_conflict']::text[]),
  flags text[] NOT NULL DEFAULT '{}',
  superseded_by bigint REFERENCES attr_leads(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (match_type <> 'CLICK' OR (click_id IS NOT NULL AND click_at IS NOT NULL)),
  CHECK (expires_at > credited_at))
unique attr_leads_one_live (contact_id) WHERE state IN ('provisional','locked')
index attr_leads_creator (creator_id, credited_at)
index attr_leads_contact (contact_id, credited_at DESC)
attr_signups(id bigserial PRIMARY KEY,
  contact_id bigint NOT NULL REFERENCES contacts(id),
  session_key text NOT NULL CHECK (session_key ~ '^(w:[0-9]+|d:[0-9]+|none)$'),
  session_rule text NOT NULL CHECK (session_rule IN ('registered','next_scheduled','none')),
  workshop_id bigint REFERENCES workshops(id),
  registration_id bigint REFERENCES registrations(id),
  lead_id bigint REFERENCES attr_leads(id),
  source text NOT NULL CHECK (source IN ('app','funnel','page','ghl_hook','ghl_sync','manual','backfill')),
  vid text CHECK (vid ~ '^[A-Za-z0-9_-]{43}$'),
  click_ref_click_id bigint REFERENCES clicks(id),      -- the K used, for the R-12 reuse rule
  template_version int,
  signed_up_at timestamptz NOT NULL,
  outcome text CHECK (outcome IN ('attended','no_show')), outcome_at timestamptz,
  forgotten_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((session_rule = 'registered') = (workshop_id IS NOT NULL)))
unique attr_signups_once (contact_id, session_key) WHERE session_key <> 'none'
index attr_signups_session (session_key)
index attr_signups_click_ref (click_ref_click_id) WHERE click_ref_click_id IS NOT NULL
index attr_signups_lead (lead_id)
attr_unmatched(id bigserial PRIMARY KEY, kind text NOT NULL, reason text NOT NULL, ledger_id bigint REFERENCES attr_ledger(id),
  created_at timestamptz NOT NULL DEFAULT now(), resolved_at timestamptz, resolved_by text, resolution text)
```

`state='locked'` is allowed for a `CODE` or `PAGE` lead only after a `lead.confirmed` ledger row. A `CHECK` cannot read the ledger, so `signup.js` enforces it and reconciliation check 4 (section 19) proves it nightly.

### 049-attr-actions.sql
```
attr_actions(id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('sale','adjustment')),
  payment_id bigint NOT NULL REFERENCES payments(id),
  parent_action_id bigint REFERENCES attr_actions(id),
  lead_id bigint REFERENCES attr_leads(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  contact_id bigint REFERENCES contacts(id),
  match_type text NOT NULL CHECK (match_type IN ('STRIPE_REF','CUSTOMER','EMAIL','MANUAL','LEGACY')),
  state text NOT NULL CHECK (state IN ('PENDING','APPROVED','REVERSED')),
  review text NOT NULL DEFAULT 'none' CHECK (review IN ('none','held','approved','voided')),
  hold_reasons text[] NOT NULL DEFAULT '{}',
  terms_version int NOT NULL REFERENCES attr_terms(version),
  rate_bp int NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
  base_net_cents bigint NOT NULL,
  intended_amount_cents bigint NOT NULL,
  current_amount_cents bigint NOT NULL,
  event_at timestamptz NOT NULL, referring_at timestamptz,
  lock_at timestamptz NOT NULL, locked_at timestamptz, cleared_at timestamptz,
  commission_id bigint REFERENCES commissions(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'adjustment' OR (current_amount_cents BETWEEN 0 AND intended_amount_cents)),
  CHECK (kind = 'sale' OR parent_action_id IS NOT NULL),           -- adjustments may be either sign (R-57)
  CHECK ((state = 'APPROVED') = (locked_at IS NOT NULL) OR state = 'REVERSED'),
  CHECK (cleared_at IS NULL OR state <> 'PENDING'))
unique attr_actions_sale (payment_id) WHERE kind = 'sale'
unique attr_actions_open_adj (parent_action_id) WHERE kind = 'adjustment' AND cleared_at IS NULL
index attr_actions_creator (creator_id, event_at)
index attr_actions_lockable (lock_at) WHERE state = 'PENDING'
attr_action_changes(id bigserial PRIMARY KEY, action_id bigint NOT NULL REFERENCES attr_actions(id),
  field text NOT NULL CHECK (field IN ('current_amount_cents','state','review','hold_reasons','base_net_cents')),
  old jsonb, new jsonb, reason_code text NOT NULL, actor text NOT NULL,
  ledger_id bigint NOT NULL REFERENCES attr_ledger(id), at timestamptz NOT NULL DEFAULT now())
trigger attr_action_changes_append_only
ALTER TABLE attr_ledger ADD FOREIGN KEY (lead_id) REFERENCES attr_leads(id) NOT VALID, ... (signup_id, action_id), then VALIDATE
```

### 050 (deleted in revision 2)
`attr_stripe_objects` is gone. Re-fetching the charge (R-55) replaces per-object ordering and orphan storage. The number 050 is left unused so later file names stay as reviewed.

### 051-attr-ops.sql
```
attr_fraud_rules(rule text PRIMARY KEY, mode text NOT NULL CHECK (mode IN ('off','observe','hold')),
  threshold numeric, window_minutes int CHECK (window_minutes > 0),
  updated_by text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())
seed: the R-81 rows; thresholds NULL; modes as listed
attr_shadow_diffs(id bigserial PRIMARY KEY,
  entity text NOT NULL CHECK (entity IN ('registration','payment','session_count','creator_metric','screen')),
  entity_ref text NOT NULL, legacy jsonb NOT NULL, engine jsonb NOT NULL,
  diff_kind text NOT NULL, known_problem int CHECK (known_problem BETWEEN 1 AND 15),
  first_seen_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz, resolution text, resolved_by text,
  UNIQUE (entity, entity_ref, diff_kind))
attr_reconcile_runs(id bigserial PRIMARY KEY, started_at timestamptz NOT NULL, finished_at timestamptz,
  checks jsonb NOT NULL DEFAULT '{}', failures int NOT NULL DEFAULT 0)
platform_settings: add 'attribution_mode' to the key CHECK (010-platform-foundations.sql:7); value IN ('legacy','shadow','engine'); default row 'legacy'
```

### 052-attr-indexes.sql (`-- no-transaction`)
```
CREATE INDEX CONCURRENTLY IF NOT EXISTS clicks_cookie_counted ON clicks (cookie_id, ts DESC) WHERE counted
CREATE INDEX CONCURRENTLY IF NOT EXISTS workshops_starts ON workshops (starts_at) WHERE status IN ('scheduled','ended')
```

How the new tables relate to the existing ones:
- `attr_signups.registration_id` points to `registrations`.
- `attr_actions.payment_id` points to `payments`.
- `attr_actions.commission_id` points to `commissions`, the compatibility row that `payouts.js` keeps reading until phase F.
- `contacts` is the person.
- `clicks` stays the click table, with one new behaviour: `email_hmac` stops being written (R-16).

---

## 16. Module layout and the read API

```
backend/engine/attribution/
  README.md        pipeline diagram (section 4), rule ids, how to add a source
  index.js         wiring: mode switch (legacy | shadow | engine), exports the stages
  ids.js           vid issue and verify, click ref sign and verify, lead ref sign and verify (R-10..R-12, R-40)
  terms.js         live(x), publish(...)                                (R-70..R-73)
  ledger.js        append(db, entry) with idempotency, checkData, replay return (R-62..R-65)
  click.js         entry handler (moved from link-click.js), repeat rule   (R-13, R-17, R-18)
  identity.js      link(vid, person|creator), linkedVisitors(person)    (R-14..R-16)
  signup.js        dedupe, candidates, precedence, lock, self-referral (R-20..R-32)
  session.js       assign(t, workshopId) -> session_key                 (R-33, R-34)
  attendance.js    fromZoom, fromGhl                                    (R-35, R-36)
  sale.js          match order, window, lead-at-sale exception          (R-40..R-44)
  action.js        create, recompute, hold, review, void                (R-50, R-51, R-54, R-58)
  stripe.js        re-fetch charge, apply current totals                (R-55, R-56)
  lock.js          tick job                                             (R-52)
  clawback.js      adjustments after payment                            (R-57)
  fraud.js         rules table, observe and hold                        (R-80..R-82)
  compat.js        actions -> commissions mirror, registrations mirror (phases D..F)
  read.js          the one read API                                     (section 17)
  explain.js       "why did this creator get credit"                    (section 17.3)
  shadow.js        run engine in shadow, diff writer                    (section 21)
  backfill.js      history replay                                       (section 21)
  reconcile.js     nightly checks, checkpoints                          (section 19)
```

`backend/lib/*` call sites change to one call each:
- `link-click.handle` becomes `attribution.click.handle`;
- `store.register` and `engine-routes.register` call `attribution.signup.record`;
- `payments.handleStripe` calls `attribution.sale.fromCharge` after the payment upsert;
- `handleDispute` calls `attribution.stripe.dispute`;
- `workshops.importReport` and `store.attend` call `attribution.attendance`;
- `unattributed.credit` calls `attribution.action.manualCredit`.

R-90. `read.js` is the only module allowed to compute a creator or session number shown on any screen. A lint test (`tests/attribution-read-only.test.js`) fails if `counted_clicks`, `counted_registrations`, `commissions` or `attr_` appear in a `SELECT` outside `read.js`, `explain.js`, `reconcile.js`, `shadow.js`, `payouts.js` and the engine's own write modules.

R-91. Read API (all take `db` and a time range `[since, until)` in UTC, built with `metrics.window` for Brisbane days, `metrics.js:11-13`):

| Function | Scope | Returns |
|---|---|---|
| `creatorSummary(db, creatorId, range)` | creator | `{clicks, visitors, signups, attended, no_show, partners}` integers |
| `creatorWorkshops(db, creatorId, range)` | creator | `[{session_key, title, starts_at, signups, attended, no_show, partners}]` |
| `creatorLinks(db, creatorId, range)` | creator | `[{link_id, clicks, signups, attended, partners}]` |
| `creatorCreatives(db, creatorId, range)` | creator | `[{item_id, clicks, signups, partners}]` |
| `creatorCredits(db, creatorId)` | creator | `{partners_pending, partners_ready, partners_paid, partners_reversed}` counts only. Off by default behind `creator_credit_states`; see R-95 |
| `adminCreators(db, range)` | admin | creator rows with the creator fields plus `cash_net_cents`, `commission_cents` by state, by currency |
| `adminSession(db, sessionKey)` | admin | `[{creator_id, signups, attended, no_show, partners, cash_net_cents, commission_cents}]` plus an unattributed row |
| `adminSessions(db, range)` | admin | session rows with totals |
| `adminActivity(db, range)` | admin | recent sign-ups and sales from the ledger, self-referrals flagged |
| `adminOwed(db)` | admin | payable now, held, waiting on fees, open adjustments |
| `explain(db, ref)` | admin | evidence list (17.3) |

R-92. Creator scope functions select no money column, no rate and no person-level row. A test asserts that the JSON returned by every creator-scope function contains no key matching `/amount|cents|net|gross|rate|fee|price|email|name|phone/`.

---

## 17. Analytics

### 17.1 Metric definitions (the single source)

| Metric | Definition |
|---|---|
| clicks | counted clicks for the creator, by `clicks.ts` |
| visitors | distinct `clicks.cookie_id` over those clicks |
| signups | distinct `(contact_id, session_key)` in `attr_signups` whose lead belongs to the creator and has `state in ('locked','provisional')` with no `page_only` hold, by `signed_up_at` |
| attended | those sign-ups with `outcome='attended'`, by `outcome_at` |
| no_show | those sign-ups with `outcome='no_show'`, by `outcome_at` |
| partners | distinct `contact_id` with a sale action for the creator in `state<>'REVERSED'`, by `event_at` (a sale with no contact counts once per payment, as `store.js:273` does) |
| cash_net_cents (admin) | sum of `payments.net` less the proportional reversal (`store.js:263`, `REVERSED`) for those sales, per currency |
| commission_cents (admin) | sum of `current_amount_cents` per state, plus open adjustments |

R-93. Which session a partner belongs to: the latest session with `outcome='attended'` for that person before `event_at`. Failing that, the session of the sign-up that created the lead.

R-94. Self-referral sign-ups are excluded from creator counts, as `counted_registrations` does today (`043-affiliate-links.sql:98`). They show only in admin views with their flag.

R-95. Inference guard on creator surfaces (from `alt/PROPOSAL.md` "a real leak to flag").
- Creators are paid by a person, so a creator who sees "2 partners paid" next to a bank transfer can divide and learn the per-partner commission, and from the published rate, the price. Splitting partner counts by payment state makes that division exact. `creatorCredits` therefore ships off (`creator_credit_states='off'`) and the owner decides (OWNER-DECISIONS D1).
- Partner and attendance counts are given to creators per session and as a total only, never as a daily series. A daily partner series would tell a creator on which day a friend they referred bought a seat.
- Clicks and sign-ups may be shown by day, because they describe the creator's own audience and carry no purchase.

### 17.2 Creator per-workshop view (portal, hub, app)
One row per session the creator has at least one sign-up in, newest first: session title, start time in Brisbane and in the viewer's own zone, signups, attended, no_show, partners. A total row sits at the bottom. There are no names, emails, amounts or rates, and no percentage that implies money.

Whether to suppress small counts is question Q10. The design does not invent a minimum cell size.

### 17.3 Admin per-session creator table and "why this creator got credit"
- `adminSession` gives one row per creator plus one "No creator" row.
- Each row links to its sign-ups (admin only; names come from `contacts.profile_enc` with an audit row `contact view`, as `tracking.timeline` does at `tracking.js:257`).
- `explain(ref)` returns, in order:
  1. the winning candidate: type, creator, click id and time, link and campaign, `vid` short hash;
  2. every contender with its losing reason;
  3. the terms version and its values;
  4. holds and flags, with the rule that set each;
  5. every review decision with actor, reason and time;
  6. the sale match path, meaning which of the five keys hit and which were tried;
  7. every action change with reason code;
  8. the ledger entry ids for each line.

  It reads only the ledger and projections. It never recomputes, so it shows what was decided at the time.

### 17.4 Screens moved onto the read API

| Screen | Today | Becomes |
|---|---|---|
| Console home totals | `server.js:601` `groupedMetrics` | `adminCreators` |
| Console home activity sign-ups | `server.js:610` raw `registrations` (includes self-referral) | ledger-backed list from `read.adminActivity` |
| Creator detail lifetime | `server.js:666` counts commissions incl. reversed as partners | `creatorSummary(all time)` admin variant |
| Hub overview money | `hub.js:228-231` | `adminOwed` |
| Hub daily chart | `hub.js:318` earned by `c.ts` | `adminCreators` daily series by `event_at` |
| Console owed | `console-data.js:115-123` uses `p.ts + HOLD`, not `payable_at` | `adminOwed` (uses `lock_at`) |
| Link list | `links.js:246-251` | `creatorLinks` |
| Portal report | `portal.js:29-41`, `:95-125`, campaign by `utm` | `creatorSummary`, `creatorLinks` |
| Mobile creatives | `mobile-data.js:83-94` sales by email join | `creatorCreatives` |
| Console workshops | `console-pages.js:65-97` | `adminSessions`, `adminSession` |
| Portal money columns | `portal.js:10` (`earned`), `:60-64` (amounts) | removed from creator scope; `creatorCredits` counts |

---

## 18. Webhook ordering and failure

- Stripe:
  - The signature is verified first (`server.js:262`).
  - `stripe_events` dedupe comes next (`payments.js:117`).
  - Then the per-charge advisory lock (`payments.js:118`), then the charge re-fetch (R-55), then the person lock (R-41a).
  - The engine runs inside the payment transaction under a savepoint in shadow mode (the `reportSale` pattern, `payments.js:103-107`), and without a savepoint in engine mode. In engine mode a failure rolls back the whole event, Stripe retries it, and the event is not marked seen.
- Zoom: as today (`zoom.js:147-215`). Attendance goes to the engine through `importReport`.
- GHL: R-60, R-61. These are best-effort sources. A failure never loses a sign-up, because the app path is primary after funnel cutover.

---

## 19. Observability, reconciliation, alerts

Metrics are structured log lines `attr.metric name=value tags` and rows in `attr_reconcile_runs`. There is no new metrics dependency. Counters:
- `clicks.counted`, `clicks.filtered{reason}`;
- `signups{source}`, `leads{match_type,state}`, `contenders{reason}`;
- `sales.matched{match_type}`, `sales.unmatched{reason}`;
- `actions{state}`, `holds{reason}`;
- `stripe.refetch_failed`, `ingest.rejected{source,status}`, `shadow.diffs{known_problem}`.

Nightly reconciliation (`reconcile.js`, job `attr_reconcile`, 03:00 Brisbane) checks:
1. Every `payments` row with `status='seat'` has exactly one live sale action, or one `attr_unmatched` row with a reason.
2. Every action's `current_amount_cents` equals the formula in R-54 recomputed from its payment, and for each sale the cleared amount plus open adjustments lies between 0 and the intended amount (R-57).
3. Every live action with a `commission_id` matches that commission's `creator_id`, `amount`, `reversed_amount` and status mapping.
4. No locked `CODE` or `PAGE` lead lacks a `lead.confirmed` ledger row.
5. At most one live lead per person (also enforced by the unique index).
6. Every `attr_signups` row has a `session_key`. Every `w:` key points to an existing workshop.
7. Ledger checkpoints recompute equal, for the last day nightly and all days weekly.
8. Stripe cross-check: list charges for the last `hold_days` through the Stripe API, which is read only, and confirm each seat charge has a `payments` row.
9. Shadow: unexplained diffs count, while in shadow mode.

Alert policy (ADR-0017, taken from `alt/PROPOSAL.md`): a person is woken only for something that hurts a guest in the next few hours. Money never pays out automatically, so money problems wait for daylight, and R-53a stops any payout run while a money check is red. Alerts go through `owner_alerts` (`023-workflow-team-steps.sql`) and an outbox email to `owner_notify_email`; the paging channel for the first row is DevOps' choice.

| Severity | Condition | Who acts |
|---|---|---|
| Page now | the funnel alerts in `WORKSHOP-FUNNEL.md` §11 (registration failing, join links missing, transactional sends failing or stalled before a session, synthetic probe failing) | on-call |
| Business hours, same day | checks 1, 2, 3 or 7 fail; ledger insert errors in engine mode; lock job last success older than 3 ticks while due `PENDING` actions exist; `key_reuse` | engineering lead, owner sees the payout block |
| Weekly digest | unexplained shadow diffs; GHL hook 401s; fraud rule observations above their threshold once set | owner |

Runbook entries ship in `backend/engine/attribution/README.md`, one per alert: what it means, the query to inspect, the safe action, and how to roll back.

---

## 20. Load assumptions and scale limits

No traffic numbers are assumed here. The owner and DevOps measure current volume with the queries below before phase B, and the figures go into `docs/attribution/CAPACITY.md`.

```
SELECT date_trunc('day', ts) d, count(*) FROM clicks WHERE ts > now() - interval '30 days' GROUP BY 1 ORDER BY 1;
SELECT date_trunc('day', ts) d, count(*) FROM registrations WHERE ts > now() - interval '30 days' GROUP BY 1 ORDER BY 1;
SELECT max(c) FROM (SELECT date_trunc('minute', ts) m, count(*) c FROM clicks WHERE ts > now() - interval '30 days' GROUP BY 1) x;
```

Cost per event, by design:
- A click is one transaction: one advisory lock, one indexed lookup for repeat, one insert into `clicks`, plus `touches` as today. No ledger row.
- A sign-up is one transaction under the person lock: about ten indexed reads and four inserts.
- A sale is one transaction under the charge lock.

Every read path is index-backed (section 15).

Known limits, in the order they bite as volume grows:
1. **Single Node instance.** `rateLimiter` is in process (`input.js:32`), and `workshop-settings` copies settings into `process.env` (comment at `workshop-settings.js:3`). The engine runs on one instance, as the app does today. Revision 1 added a shared `rate_limits` table in phase B; it is deleted from v1 because nothing runs a second instance, and it made funnel phase F1 depend on attribution phase B. When DevOps adds a second instance, that change brings the shared limiter with it. `shortcut: one instance, upgrade when a second instance is deployed.`
2. **Ledger size.** `attr_ledger` grows by one row per sign-up, lead decision and money change. Clicks and page views no longer write to it (section 11), so it grows far slower than revision 1 assumed. When its size makes autovacuum or the checkpoint job slow (measured, not guessed), partition by month on `occurred_at`. The unique `idempotency_key` then becomes `(idempotency_key, occurred_at)` plus a lookup table. This is a planned contract change, not a v1 cost.
3. **Read API.** It is views and indexed aggregates. When `pg_stat_statements` shows a read function above the page's time budget, add the rollup table `attr_daily(creator_id, day, session_key, metric, n)`. The lock and reconcile jobs maintain it, and it rebuilds from projections.
4. **Click burst from one viral post.** The repeat lookup is keyed on `vid` plus creator, so the advisory lock no longer serialises one IP across all its visitors. Bursts are bounded by Postgres insert throughput, not by lock contention.

---

## 21. Rollout: shadow, compare, cutover, rollback

`platform_settings.attribution_mode` controls everything:
- `legacy`: today's code only;
- `shadow`: legacy decides money. The engine owns leads and sign-ups (its own view, which no screen pays from), mirrors every legacy commission into `attr_actions` as `match_type='LEGACY'`, and records its own would-be action for each sale only as a diff;
- `engine`: the engine decides, owns `attr_actions`, and mirrors `commissions` and `registrations.creator_id`.

Why no `mode` on projections (revision 2, ADR-0009 amended). Revision 1 split every projection by mode and ran shadow (phase C) before backfill (phase D). Two failures follow. Shadow decided every returning person's credit without their history, so its diffs were mostly noise. And on the day of money cutover the live engine had no leads at all, because every lead was a `shadow` or `backfill` row, so every sale from an existing person fell to the unattributed queue. One projection set, filled by backfill first, then kept current by shadow, then made authoritative by a setting, has neither failure and needs no copy step.

| Phase | What ships | Behaviour change | Exit gate |
|---|---|---|---|
| A. Guards | The section 22 "now" items, each its own flag, owner-approved one by one | yes, listed | owner sign-off per item |
| B. Schema | migrations 045 to 052, modules with no callers | none | migrations applied, reconcile runs green on empty tables |
| C. Backfill | `backfill.js` replays history up to the instant `T0` (below) | none | every historic diff tagged with a known problem or accepted by the owner |
| D. Shadow | from `T0`, the engine runs in savepoints after legacy at every call site, on top of the backfilled projections; `attr_shadow_diffs` written; console page "Attribution parity" | none | the owner sets the period; zero unexplained diffs across it |
| E. Read cutover | screens move to `read.js` one at a time behind `read_api_<screen>` flags; each screen shows old and new side by side to the owner for one week | numbers change where section 22 says | owner accepts each screen |
| F. Money cutover | `attribution_mode='engine'`; `syncCommission` no longer writes; `compat.js` mirrors actions to `commissions` | the credit rules in section 22 take effect | first lock run and first payout reconcile clean |
| G. Checkout reference | engine-created Checkout Sessions with `client_reference_id` (ADR-0007), if Q2 says yes | sales match by reference first | reference match rate reported |
| H. Contract | stop writing `registrations.attributed_at`, `clicks.email_hmac`, `payments.touch_method` for credit; payouts read `attr_actions` directly | none visible | one full payout cycle green |

Shadow details:
- Each call site runs legacy, then `SAVEPOINT attr_shadow`, then the engine (ledger rows marked `mode='shadow'`), then `RELEASE`. On error it rolls back to the savepoint and logs `attr.shadow.error`. The legacy write is never affected, the same guarantee `reportSale` gives (`payments.js:103-107`).
- The diff writer compares the following, and upserts `attr_shadow_diffs` keyed by `(entity, entity_ref, diff_kind)`:
  - registration: legacy `creator_id` against the engine lead creator;
  - payment: legacy commission creator, amount, status and `payable_at` against the engine's would-be action, computed in memory and never stored as an action: creator, `current_amount_cents`, state and `lock_at`;
  - session_count: `console-pages` counts against `adminSessions`;
  - creator_metric: `groupedMetrics` against `adminCreators`.
- `known_problem` is filled when the diff matches a signature:
  - legacy credited by `code` with a counted click for another creator: problem 1;
  - legacy `attributed_at` equals a click ts: problem 7;
  - legacy attendance on a different registration: problem 9;
  - two legacy registrations for one person and session: problem 10;
  - legacy sale matched through `clicks.email_hmac` set by another creator's registration: problem 6.

Backfill (phase C):
- `T0` is fixed when backfill starts. Backfill replays rows with `ts < T0`, and shadow handles every event at or after `T0`. Shadow is switched on at `T0`, before backfill finishes, so no event falls in a gap; a shadow sign-up for a person whose history is not yet replayed is marked `pending_backfill` in its diff and re-diffed when backfill completes.
- Order of replay: `clicks` by id, then `registrations` and `workshop_registrants` by ts, then `payments` by ts, `commissions`, `payment_credits`, and payouts.
- Everything is written with `mode='backfill'` and keys `backfill:<table>:<id>`.
- Historic commissions are imported as actions with `match_type='LEGACY'`, reason `LEGACY_IMPORT`, and their exact legacy amounts and states. The engine's own recomputation of the same payment is stored only as a shadow diff. Past money is never rewritten.
- It is resumable from its last key and bounded per batch.

Money cutover (phase F) details:
- `LEGACY` actions still pending at the flip keep their legacy amount and `lock_at = commissions.payable_at`. From the flip on, the lock job, refunds and disputes handle them with the same formula legacy used, so no promised amount moves.
- The credit rules in section 22 apply to leads and sales from the flip onwards. Past money is never re-decided.

Rollback:
- From F to D: set `attribution_mode='shadow'`. Legacy `syncCommission` resumes for new events, and the engine goes back to mirroring them as `LEGACY` actions.
- Commissions written by `compat.js` stay valid rows of the same shape, so `payouts.js` and legacy recompute keep working on them.
- Live actions created during F stay in the ledger. Reconcile check 3 reports any that legacy later changes.
- Rolling back from E is per-screen flags. Phases A and B need no rollback beyond flags, because the schema is additive.

---

## 22. Behaviour changes the owner must approve

Now (phase A, each behind its own flag):
1. GHL registered hook requires the secret header (R-60). The owner must add the header in GHL first, or sign-ups from GHL stop being credited.
2. Remove `referral_code` pre-fill (R-25). Visits that today credit as `code` become `PAGE` leads for review.
3. `/w/<template>/<creator>` applies the click filters (R-17). Paused creators and self clicks stop being counted there.
4. `payments.js` uses the shared window constant (R-70). No numeric change.
5. Stop writing `clicks.email_hmac` (R-16). Sales that matched only through a back-filled click email stop matching. Today those go to the creator whose click happened to carry the email.

At money cutover (phase F):

6. Typed code no longer beats a click (R-26). `code_wins='on'` today.
7. First lead locks the person for the sale window (R-23). Today a later click or code by another creator can take the sale (last touch at `payments.js:40`).
8. The sale window is measured from the sign-up, not the click (R-30, R-31). Some late sales that legacy rejects become creditable, and the reverse can happen for leads from code.
9. Hand credits get review holds (R-51).
10. Inactive creators' new sales are held (R-51).
11. Session counts exclude sign-ups already tied to a Zoom session from date windows (R-33).
12. Creator portal and app stop showing amounts (R-92). Today `portal.js:10,60-64` show earned, gross and net to creators. Counts of credits by state stay off until the owner answers D1 (R-95).
13. A URL click ref used by a second person gives only a `PAGE` candidate (R-12), and a browser already linked to another person's lead gives only a provisional lead (R-23b).
14. A sale's commission base and refund amounts follow Stripe's current charge totals on every event (R-55). Today refunds only ever go up.

---

## 23. Open questions for the owner

All owner questions now live in `OWNER-DECISIONS.md`, merged with the competing proposal's and grouped. The old ids map as follows, so tests and ADRs that cite them still resolve: Q1 and Q2 to P1, Q3 to C4, Q4 to C6, Q5 to C5, Q6 to C7, Q7 to C8, Q8 to R2, Q9 to M6, Q10 to D2, Q11 to R1, Q12 to R3. The text below is kept for reference only.

- Q1. Stripe checkout today: Payment Link, Checkout Session from another system, invoice, or a GHL order form? ADR-0007 phase G depends on it. If a GHL order form takes the payment, metadata is GHL's and only `EMAIL` matching is possible.
- Q2. May the engine create Stripe Checkout Sessions (customer pays; the engine never moves money) for a per-lead pay link used by sales?
- Q3. Instalments or repeat seat payments: should a person become locked to the creator for all later payments (PartnerStack pattern), or must each payment fall inside 90 days of sign-up (today's behaviour, kept by default)?
- Q4. Should an unresolved review hold expire to `REVERSED` after a period, and if so how long? Today holds never expire.
- Q5. Sales for a creator who is inactive at the sale: hold (default here) or reverse?
- Q6. Thresholds for `code_velocity`, `multi_signup_same_click`, `fast_click_to_signup` and `creator_cvr_outlier`, set after two weeks of observe-mode data.
- Q7. Notice period before a terms change takes effect for existing creators.
- Q8. Retention period for ledger, leads, actions and clicks that did convert, plus the accounting record period for commission history (accountant to confirm).
- Q9. Counsel's view on a cookie notice for AU and US visitors.
- Q10. Minimum count before a creator sees a per-session number (privacy for tiny sessions), or show exact counts.
- Q11. The observation period for shadow mode before money cutover.
- Q12. Confirm `/hooks/ghl/registered` is still needed once the funnel runs on our pages, or retire it.

---

## 24. What would make this 10x better (board pitch, not in the build plan)

- First-party tracking subdomain as the only creator link host (`go.<brand>` via the existing `link_host` setting), with an edge worker that issues the `vid` and writes clicks to a durable queue. Click capture would survive a database incident, and global latency would drop. The cost is a second runtime and an at-least-once queue to reconcile.
- Server-side conversion APIs (Meta Conversions API, TikTok Events API) fed from the ledger for `Lead` and `Purchase`. Owner-run ads could then optimise on real partner sales, with hashed identifiers only and consent checked per event. It needs a consent-flag audit first.
- Click-quality scoring with data-center and proxy detection at click time, using a maintained ASN list or a vendor such as IPQualityScore. It would only add holds, never credit, mirroring impact's Moderate level [impact §6].
- Externally anchored ledger checkpoints: publish the daily digest to an append-only store we do not control (an object store with object lock, or a public timestamping service). Creators and auditors could then verify that their history was not rewritten.
- A creator-facing statement: a signed monthly PDF of credit counts by state, generated from the ledger. It answers disputes before they reach the owner.
- An incrementality test harness: holdout geos or times per creator cohort, measuring lift rather than last click. It tells the business which creators create demand and which only capture it.
