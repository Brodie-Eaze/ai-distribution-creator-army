# How SaaS affiliate trackers attribute conversions

Research date: 2026-12-14. Scope: Rewardful, FirstPromoter, Tapfiliate, Tolt, PromoteKit.

## Method and evidence

- Static read of each vendor's public tracking script, fetched once with curl and never executed. SHA-256 prefixes of the copies read:
  - `r.wdfl.co/rw.js` (11.5 KB, build sha `9596dc58`) `7969099aae841a1c`
  - `cdn.firstpromoter.com/fpr.js` (5.6 KB) `3a51d66999ae2e3c`
  - `script.tapfiliate.com/tapfiliate.js` (11.9 KB) `1dfa83a1b50579ad`
  - `cdn.tolt.io/tolt.js` (4.3 KB) `6e83f95ab44ed2f9`
  - `cdn.promotekit.com/promotekit.js` (270 KB, mostly a bundled public-suffix list) `8e9f36cf4013614b`
- Public docs and help pages for the server-side behaviour (listed under Sources).
- The REA browser tools need a local Chrome DevTools endpoint and a loaded page. Static reads of the scripts answered the client-side questions, so no browser capture was run and no request was sent to any vendor API.
- No sign-ups, form submissions or accounts. No personal data sent anywhere.

Labels used below:
- [code]: read directly in the script.
- [docs]: stated in the vendor's own docs or help pages.
- [3p]: third-party source only.
- [unconfirmed]: inferred or not found. Treat as a guess.

## Comparison table

| Point | Rewardful | FirstPromoter | Tapfiliate | Tolt | PromoteKit |
|---|---|---|---|---|---|
| Link params | `via` always, plus extra names from `data-rewardful-params`. Also read from the URL hash as `#via=x` or `#via-x` [code] | `fp_ref, fpr, via, ref, a, _from, _by, deal, _go, _get`, plus an optional custom param placed first [code] | `ref` by default (configurable), legacy `tap_a` + `tap_s`, `click_id`, `tm_*` metadata. Query and hash both parsed [code] | `tolt, ref, aff, via, lmref, fpr, tap_s, afmc, f2f-ref, join, ali` (includes competitors' params) [code] | `ref, aff, promocode, via` [code] |
| Click call | `POST https://api.getrewardful.com/referrals/track`, JSON `{link_token or referral_id or id, api_key, location, referrer, title}` [code] | `POST https://t.firstpromoter.com/tr`, form-encoded `{event:"click", tid, ref_id, url, referrer, domain, ...}`. A repeat click from the same ref goes as `sendBeacon` to `/rc` [code] | `GET` (or `POST` if the URL exceeds 2083 chars) `https://frstre.com/event/` with `{acc, aid, sid, refc, pm, ref, cup, int, sv}`. Returns `vid` [code] | `POST <AWS API Gateway>/v1/clicks` with `{public_id, param, code, page, referrer}`. Returns `click_id, referral, cookie_duration, partner_id` [code] | `POST https://www.promotekit.com/api/referrals/track` with `{organizationUid, code}` [code] |
| Storage | Cookie `rewardful.referral` holding JSON `{id, affiliate, campaign, coupon, cookie}` [code] | Cookies `_fprom_tid` (visitor id), `_fprom_ref` (promoter ref), `_fprom_details` (1 day) [code] | `tap_vid` in a first-party cookie and in localStorage. Optional third-party cookie through an iframe at `b.frstre.com`. `tap_debug` [code] | Cookies `tolt_referral` and `tolt_data` (JSON `{click_id, cookie_duration, partner_id, customer_id, program_id}`) [code] | Cookie `promotekit_referral` [code] |
| Lifetime | The server sets it in the track response. Default 60 days, configurable per campaign [code + docs] | 60 days in the client fallback, overridden by the server's `cookie_life` [code + docs] | Browser cookie lasts 365 days. Crediting window ("cookie time") is server-side: default 45 days, maximum 365 [code + docs] | From the server's `cookie_duration`, fallback 30 days [code] | From the server's `cookie_duration` [code] |
| Visitor / referral ids | Server-issued referral UUID. The client never mints ids [code] | Client mints a UUIDv4 `tid` per new click. The server returns `ref_id` and `tid` [code] | Server-issued `vid`. All vids found across stores are sent; the alphabetically first is primary [code] | Server-issued `referral` and `click_id` [code] | Server-issued `referral` [code] |
| First vs last click | Configurable per campaign. First-touch is the default for new campaigns [docs]. The client sends both the old referral and the new token, so the server decides [code] | Last click on the client: a new `ref_id` that differs from the cookie mints a new `tid` and overwrites both cookies [code] | Last click ("Last Cookie Counts"). An affiliate-owned coupon, a known customer id or a lifetime-commission lock overrides it [docs] | First click on the client: if a `tolt_referral` or `tolt_data` cookie exists, URL params are ignored and no click is recorded [code] | First click on the client: if the cookie exists, no new track call is made [code] |
| Manual override | `rewardful('source', token)` re-tracks if the token differs from the stored affiliate [code + docs] | `fpr('click', {...})`, `fpr('urlTracking')`, and `ref_id` on the API "for special cases" [code + docs] | `tap('click', {referral_code})`, `tap('detect', {...})` [code] | None in the script [code] | None in the script [code] |
| Cross-subdomain | The cookie domain comes from the server response, so the server can scope it to the parent domain. SameSite=None; Secure on https [code] | The client computes the registrable domain with a regex and sets `domain=.example.com` [code] | `domain=.<host minus www>` unless the `cookie_domain` option is set [code] | `domain=` set from the public-suffix-list parse, with psl loaded at runtime from cdn.jsdelivr.net [code] | `domain=` set from the bundled public-suffix-list parse [code] |
| Cross-domain | `?referral=<uuid>` preloads an existing referral. `data-domains` auto-appends it to outbound links [code] | `fpr('crossDomain', [domains])` adds `?fpc=<tid>--<base64(ref_id)>` to matching links. The receiver reads it, writes cookies and strips it [code] | Server-side: keep the click id and create the conversion from your server [docs] | Not in the script [code] | Not in the script [code] |
| Signup / lead tie | Forms with `data-rewardful` get a hidden `referral` input (plus `coupon`). `rewardful('convert', {email})` sends `POST /referrals/{id}/convert` [code]; the server matches the newest Stripe customer with that email created in the last 24 h [docs] | `fpr('referral', {email or uid})` posts `event=referral` to `/tr` with the `tid` [code + docs]. Server-side: send the `_fprom_tid` value as `tid` [docs] | `tap('lead' or 'trial' or 'customer', customerId)` posts to `tapi.tapfiliate.com/customers/` with `sta` [code] | `tolt.signup(email)` posts to `/signup?id=<referral>`, with an in-flight guard per email. The returned `customer_id` is stored in `tolt_data` [code] | `promotekit.refer(email, customerId)` posts to `/api/referrals/refer` [code] |
| Payment match | Stripe customer metadata key `referral`, read on customer created or updated [docs]. `client-reference-id` is set on Stripe Buy Buttons and Pricing Tables, and `client_reference_id` on Payment Links [code] | Stripe webhooks [docs]. `tid` passed as Checkout `client_reference_id` [docs]. `fp_uid` in customer metadata [3p: FP help centre per search summary, not read directly] | Stripe customer id `cus_` and charge id `ch_`. `tap('conversion', chargeId, amount, {customer_id})` [docs]. `tapi.tapfiliate.com/conversions/` takes `vid`, `tid` (external id), `tam` (amount) and options [code] | `tolt_referral` in Checkout Session or Customer metadata. One-time payments need `customer_creation: "always"` [docs]. The script auto-adds `client_reference_id` to `buy.stripe.com` links and the attribute to Stripe Pricing Tables and Buy Buttons [code] | Not confirmed. `customerId` is passed on refer [code]; Stripe mapping unconfirmed |
| Webhooks | Customer created or updated, invoice paid, invoice refunded [docs] | `invoice.payment_succeeded`, `charge.succeeded`, `charge.refunded`, `charge.dispute.created`, `customer.subscription.deleted`, `checkout.session.completed`, `customer.discount.created` (100% coupon) [docs] | Stripe integration exists. Exact events [unconfirmed] | Stripe Connect, "no webhook to set up" [docs] | [unconfirmed] |
| Refunds / chargebacks | Partial refund recalculates an unpaid commission. Full refund deletes it [docs] | `charge.refunded` and `charge.dispute.created` both count as refunds [docs]. Refund API needs an event id to avoid duplicates [docs] | Manual approve, disapprove or modify; balance corrections [docs titles only, detail unconfirmed] | Refunds tracked automatically; effect on commission not documented [docs] | [unconfirmed] |
| Hold / pending | Pending for 30 days by default, adjustable. Due once the minimum payout threshold is met. Payout email on the 1st [docs] | [unconfirmed] | Approval workflow exists [docs titles]; default hold [unconfirmed] | [unconfirmed] | [unconfirmed] |
| Recurring | Commission on each paid invoice from a referred customer [docs] | Recurring through `invoice.payment_succeeded` [docs] | Recurring through customer id plus charge id. "Lifetime commissions" lock the customer [docs] | Renewals tracked; customer metadata keeps later payments with the partner [docs] | [unconfirmed] |
| Coupons | `Rewardful.coupon` from the campaign, injected into forms. Coupon tracking and double-sided incentives on all plans [code + docs] | 100%-discount signup event [docs]; promo-code attribution [unconfirmed] | `options.coupons` lets a conversion attribute with no `vid`; an affiliate coupon beats the cookie [code + docs] | Tolt creates Stripe coupons and promotion codes for partner codes [docs] | `promocode` URL param only [code] |
| Self-referral / fraud | Undisclosed methods. Red flags include shared IP, odd hours, fake sign-ups, shared payment method. Owner reviews by email [docs] | [unconfirmed] | [unconfirmed] | Client-side signup double-submit guard only [code] | [unconfirmed] |
| Ad-blocker / ITP | Custom domain on the Growth plan [docs]; whether it covers tracking is [unconfirmed]. API host is a third-party domain [code] | Server-side API with `tid` [docs]. Tracker host `t.firstpromoter.com` [code] | Click host `frstre.com`, a domain without the brand name [code]. Multi-store vid (cookie, localStorage, optional 3p). `getTrackingId()` for server-side handoff [code] | Third-party AWS host, and psl loaded from jsdelivr, which is one more thing a blocker can stop [code] | None seen [code] |
| Dedupe / idempotency | `track()` only once per page load [code]. The server holds the referral id, so repeat visits reuse it [code] | Repeat clicks from the same ref go to `/rc`, skipping reloads and back/forward navigations. Only one in-flight request per endpoint [code]. Refund needs an `event_id` [docs] | External `tid` on conversions [code]. Only fires in the top window, never in iframes [code] | In-flight lock per signup email [code] | No new track if a cookie exists [code] |

## Per-vendor notes

### Rewardful

- Thin client, server owns the state. The script never mints an id. It sends the link token to `/referrals/track` and stores whatever the server returns, including the cookie `expires` and `domain` attributes. Any non-200 response deletes the cookie (`i()` in the `n()` request helper) [code].
- Token parsing [code]:
  - Tokens are lowercased and must match `[a-z0-9-]+`.
  - Hash tokens accept `via-token` as well as `via=token`, which survives some redirectors that drop query strings.
  - A `?referral=<UUID>` param is validated against a UUID v1 to v5 regex before use.
- Repeat visit with a new link. If a cookie exists and the URL carries a new token, the client sends both `link_token` and `referral_id`. The first-touch or last-touch decision is made server-side per campaign [code + docs].
- Stripe wiring is mostly declarative. These elements get the referral id as client reference id: `stripe-buy-button[data-rewardful]`, `stripe-pricing-table[data-rewardful]` and `a[data-rewardful]` Payment Links [code].
- Server-side matching [docs]:
  - Stripe customer metadata `referral` is read on customer created or updated.
  - `convert({email})` is the fallback. It only matches customers created in the last 24 h.
- Commissions [docs]:
  - Based on the amount actually paid, after discounts and balance debits.
  - Pending for 30 days by default.
  - A partial refund recalculates an unpaid commission. A full refund deletes the commission record.

### FirstPromoter

- The client mints the visitor id. It generates a UUIDv4 `tid` locally on each new referral click, then posts the click. The server answers with `ref_id`, `tid` and an optional `cookie_life` in days. The client fallback lifetime is 86400 minutes, which is 60 days [code].
- Last click on the client [code]:
  - When the URL ref differs from the cookie ref, the script mints a new `tid` and overwrites both cookies.
  - When the URL ref matches the cookie, it beacons a cheap repeat-click to `/rc`.
  - The repeat-click beacon is skipped when the navigation type is `reload` or `back_forward`, so refreshes do not inflate click counts.
- One endpoint for every event. `referral` and `sale` go through `/tr` with an `event` field. Nothing is sent without a `tid` [code].
- URL hygiene [code]:
  - Optionally strips referral params with `history.replaceState` when the server returns `clean_url`.
  - Always strips the cross-domain `fpc` param after reading it.
- Test mode. `?test_mode=1` skips reading cookies [code].
- Server-side path. Read `_fprom_tid` and send it as `tid`. For Stripe Checkout, pass it as `client_reference_id` [docs].
- Stripe webhooks [docs]:
  - Disputes are booked as refunds.
  - A 100%-discount coupon counts as a signup.
  - Charges with no customer email are ignored.

### Tapfiliate

- Separate hosts. Clicks go to `frstre.com/event/`. Conversions and customers go to `tapi.tapfiliate.com` [code].
- Belt-and-braces visitor id. `tap_vid` is written to every enabled store: first-party cookie (1 year), localStorage, and optionally a third-party iframe cookie at `b.frstre.com`. On read, all values are collected and de-duplicated. Every vid is sent with a conversion so the server can pick [code].
- Conversions without a cookie. A conversion is still accepted with no `vid` when it carries `attribution_id`, `coupons` or `customer_id` [code]. That is how coupon and repeat-customer attribution works without a cookie.
- Crediting window is separate from cookie lifetime. The cookie lives a year, but the crediting window ("cookie time", 45 days by default) is enforced server-side. It is counted from the last click and changes apply at once [docs].
- Override order. An affiliate-owned coupon or a known customer id is checked before the click. Lifetime commissions lock a customer to one affiliate [docs].
- No iframe tracking. It refuses to track inside iframes (`window.self === window.top`) [code].
- Server-side handoff. `getTrackingId()` returns all vids joined with `__` for your server to store. It is disabled when third-party cookies are on [code].

### Tolt

- Firm first click on the client. Any existing Tolt cookie stops the click call entirely, even for a different partner's link [code]. Whether the server can override that is [unconfirmed].
- Reads other vendors' link params (`fpr`, `tap_s`, `lmref`, `via`) so migrated affiliate links keep working [code].
- Third-party loads at runtime. It fetches `psl.min.js` from `cdn.jsdelivr.net` before it can set the cookie domain. If jsdelivr is blocked, the script never initialises [code].
- API host. It calls a raw AWS API Gateway URL rather than a branded domain [code].
- Stripe [docs]:
  - Metadata `tolt_referral` goes on the Checkout Session or the Customer. Customer metadata is what keeps renewals attributed.
  - One-time payments need `customer_creation: "always"`.
  - Connect access is read-only apart from creating coupons and promotion codes for partners.
  - An option excludes Stripe tax from the commission base.

### PromoteKit

- Minimal design [code]:
  - Track once if no cookie exists.
  - Store the returned `referral` for `cookie_duration` days.
  - Call `refer(email, customerId)` at signup.
- Bug: param key and value disagree. The key is chosen with priority `ref > aff > promocode > via`, but the value with priority `aff > promocode > ref > via`. If a URL carries both `ref` and `aff`, the reported `param` and `code` come from different params [code].
- Errors delete attribution. Any network or parse error on `refer` deletes the cookie, so a flaky signup request loses the referral [code].
- Heavy bundle. It ships the full public-suffix list inside the script (270 KB) [code].

## Patterns worth copying

1. Server-issued ids, server-set cookie attributes (Rewardful, Tolt, PromoteKit). Expiry, domain and the attribution rule change without shipping a new script. A thin client is easy to audit.
2. Keep the crediting window separate from cookie lifetime (Tapfiliate). Keep the browser id for a long time and enforce the window server-side. Changing the window then applies to existing visitors at once, and the data still exists for analysis.
3. Attribution rule decided server-side, with both candidates sent (Rewardful). The client reports the stored referral and the new token. The server applies first-touch or last-touch per campaign and logs both.
4. Durable keys on the billing object (Rewardful `referral`, Tolt `tolt_referral` on Customer). Once the affiliate is on the Stripe customer, every renewal and refund webhook resolves without cookies.
5. Declarative Stripe decoration. Attach `client_reference_id` automatically to Buy Buttons, Pricing Tables and Payment Links when a referral exists (Rewardful, Tolt).
6. Cookieless attribution paths. Accept a conversion with no visitor id if it carries an affiliate coupon or a known customer id (Tapfiliate). Coupons beat cookies, and they work through ad blockers and across devices.
7. Repeat-click hygiene (FirstPromoter). Send a cheap beacon for repeat clicks and skip reloads and back/forward navigations. Click counts stay honest.
8. Cross-domain handoff token (FirstPromoter `fpc`, Rewardful `?referral=`). Decorate outbound links, read the token on the far side, write a first-party cookie, then strip the param.
9. Server-side handoff API (Tapfiliate `getTrackingId`, FirstPromoter `_fprom_tid` as `tid`). Read the id at signup and persist it in your own database next to the user. From then on, attribution does not depend on the browser.
10. Idempotency keys on money events (FirstPromoter refunds need an event id; Tapfiliate external `tid`). Key every commission and reversal on the billing provider's event or charge id.
11. Pending period tied to the refund policy, plus a payout threshold (Rewardful). Default 30 days.
12. Treat disputes as refunds (FirstPromoter maps `charge.dispute.created` to a refund).

## Mistakes to avoid

1. Hard first-click with no server override (Tolt, PromoteKit). A stale cookie from a partner months ago blocks a fresh, legitimate referral, and the newer click is never even logged. Record every click; decide attribution server-side.
2. Deleting attribution on transient errors (PromoteKit `refer`, and Rewardful on any non-200 track). A 500 or a timeout should never wipe a referral. Retry it, and only drop the referral on an explicit "invalid" answer.
3. Runtime dependency on a public CDN for core logic (Tolt loads psl from jsdelivr). One blocked host means zero tracking. Bundle a small domain helper, or let the server return the cookie domain.
4. Shipping the whole public-suffix list to every visitor (PromoteKit, 270 KB). Have the server return the cookie domain, as Rewardful does.
5. Inconsistent param precedence (PromoteKit key/value mismatch). Parse params in one pass that returns the name and value together.
6. Regex-guessed registrable domain (FirstPromoter `{3,}` / `{4,}` heuristic). It can mis-scope cookies on multi-part TLDs like `.com.au`. Use an explicit configured domain.
7. Email-only matching with a short window (Rewardful `convert` only matches customers created in the last 24 h, newest first). Retries, shared emails and late customer creation break it. Prefer `client_reference_id` or customer metadata written at checkout.
8. Ignoring zero-amount and email-less charges silently (FirstPromoter ignores them by design). Fine for commissions, but log them so trial-to-paid journeys stay traceable.
9. Third-party API hosts with brand names (`api.getrewardful.com`, `t.firstpromoter.com`). These are the easiest targets for blocklists. A first-party proxy path (for example `/_a/track`) or a server-side handoff avoids it. Tapfiliate's `frstre.com` host is a weaker version of the same idea; that this is its purpose is [unconfirmed].
10. Iframe blind spots (Tapfiliate refuses iframes; Rewardful warns about double counting inside them). Pass the referral id into embedded checkouts explicitly.
11. Self-referral checks that live only in an email to the owner (Rewardful). Run them before a commission becomes due, using signals such as matching email or domain, payment fingerprint and IP. Hold flagged commissions automatically.

## Open items (unconfirmed)

- FirstPromoter: hold or pending defaults, self-referral rules, and whether `fp_uid`/`fp_tid` metadata is read from Stripe customers (seen only in a search summary of its help centre).
- Tapfiliate: exact Stripe webhooks, default approval hold, and refund reversal mechanics.
- Tolt and PromoteKit: refund and chargeback handling, hold periods, fraud checks, and whether the server can override client first-click.
- Rewardful: exact customer/invoice metadata keys it writes back to Stripe, and whether the custom domain covers the tracking API.
- No live network capture was made, so response shapes come from how the scripts consume them, not from observed traffic.

## Sources

- Scripts: `https://r.wdfl.co/rw.js`, `https://cdn.firstpromoter.com/fpr.js`, `https://script.tapfiliate.com/tapfiliate.js`, `https://cdn.tolt.io/tolt.js`, `https://cdn.promotekit.com/promotekit.js`
- [Rewardful JS API](https://developers.rewardful.com/javascript-api/overview)
- [Rewardful: how it uses Stripe](https://help.rewardful.com/en/articles/2213091-how-does-rewardful-use-my-stripe-account)
- [Rewardful: refund handling](https://www.rewardful.com/automated-refund-handling)
- [Rewardful: first or last touch](https://www.rewardful.com/first-or-last-touch-attribution)
- [Rewardful: self-referral detection](https://www.rewardful.com/self-referral-fraud-detection)
- [Rewardful: cookie validity](https://help.rewardful.com/en/articles/2155812-how-long-are-referral-cookies-valid)
- [Rewardful: paying commissions](https://help.rewardful.com/en/articles/2773351-how-do-i-pay-commissions)
- [Rewardful llms.txt](https://www.rewardful.com/llms.txt)
- [FirstPromoter: how it works](https://docs.firstpromoter.com/how-it-works.md)
- [FirstPromoter: Stripe integration](https://docs.firstpromoter.com/integrations/billing/stripe.md)
- [FirstPromoter: tracking API v2 spec](https://docs.firstpromoter.com/api-reference-v2/api-admin/tracking-api/openapi-v2-tracking.json)
- [FirstPromoter: refund API](https://docs.firstpromoter.com/api-reference-v2/api-admin/tracking-api/refund.md)
- [FirstPromoter: Stripe Checkout help](https://help.firstpromoter.com/en/articles/4670575-stripe-checkout-integration)
- [Tapfiliate: how tracking works](https://support.tapfiliate.com/en/articles/1444510-how-tracking-works)
- [Tapfiliate: Last Cookie Counts rule](https://support.tapfiliate.com/en/articles/1530321-last-cookie-counts-rule)
- [Tapfiliate: cookie time](https://support.tapfiliate.com/en/articles/1442200-cookie-time)
- [Tapfiliate: Stripe integration](https://support.tapfiliate.com/en/articles/1693871-integrating-with-stripe)
- [Tolt: Stripe setup](https://help.tolt.com/en/articles/6843411-how-to-set-up-stripe-with-tolt)
