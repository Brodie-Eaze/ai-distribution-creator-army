# GoHighLevel (LeadConnector) Affiliate Manager: how attribution works

Research date: 14 Dec 2026. Sources are public scripts served by GHL CDNs, one passive browser capture of gohighlevel.com (itself a GHL funnel), and public help, ideas and API docs. Nothing was submitted, no account was used, and no affiliate link was clicked. Where behaviour lives on GHL's servers and cannot be seen from the client, it is marked unconfirmed or inferred.

## Summary

GHL affiliate tracking is a cookie pair plus a server-issued visitor fingerprint. The link carries `?am_id=<referral id>` (or `?sam_id=` for sub-affiliate recruitment). On landing, the page POSTs the `am_id`, the current URL and any existing fingerprint to a `validate` endpoint. The server answers with a fingerprint and an expiry, and the page writes `am_id` and `am_fingerprint` cookies that live until that expiry (the campaign "cookie life"). Every new `am_id` visit overwrites the cookie, so the client behaves as last click, which matches GHL's own statement that all campaigns are last click.

Conversions are tied to the affiliate on the server. GHL funnels and forms send the same fingerprint with their events. On non-GHL sites, a small `am.js` library posts the email or user id (`external-lead`) or the Stripe Checkout Session id (`external-stripe-lead`) together with `amId` and `fingerprint`. Commissions are created from Stripe payments: per invoice for recurring products, on success for one-time ones. Refunds and chargebacks are not reversed automatically; GHL's docs tell admins to review payouts by hand.

Contact attribution, separate from affiliates, is a 30-minute rolling session in localStorage (`user-session-attribution.js`). It stores a first and a latest `attributionSource` per contact with UTM, click-id and referrer fields.

## Link and capture

### Link format
- Query key `am_id`, fixed for every campaign. Only the value (the affiliate's referral id) can be customised, per an ideas-board request. The campaign builder shows the URL with an `<<affiliate_id>>` placeholder.
- `sam_id` is a second key handled by the same funnel code. It sets a `sam_id` cookie instead of `am_id`. Inferred meaning: sub-affiliate (recruit) link, since GHL supports sub-affiliates and up to 7 tiers.
- The link points at any page of a configured source: a funnel, website, store or "External Website". Tracking covers the whole source, including subdomains for external sites.

### Capture on GHL-hosted funnels and sites

Script: `stcdn.leadconnectorhq.com/_preview/BQyaHo6m.js`, a Nuxt chunk
1. The form, survey and booking components check `route.query.am_id` or `route.query.sam_id` when they mount.
2. They call `POST {REST_API_URLS}/affiliate-manager/affiliate-campaign/validate` with body `{locationId, funnelId, amId, samId, fingerprint, accessUrl}`. `fingerprint` is the existing `am_fingerprint` cookie or `""`. `accessUrl` is `window.location.href`.
3. If the response has `valid && fingerprint && timestamp`, the page writes cookies `am_fingerprint` and `am_id` (or `sam_id`) with `expires = new Date(timestamp)`, `path=/` and `samesite=none`.
4. Errors are swallowed (`catch{}`), so a failed validate leaves no trace on the client.
- Capture runs in the form component's non-iframe branch. Inside an iframe, the form asks the parent page for query params over `postMessage` (`fetch-query-params` in `form_embed.js`). Whether `am_id` is validated in that path is unconfirmed.

### Capture on external (non-GHL) websites

Script: `https://link.msgsndr.com/js/am.js`, 4.5 KB, bundles js-cookie 3.0.5
- Exposes `window.affiliateManager` with `init(locationId, brandedUrl, domain)`, `trackLead({email, uid})` and `trackStripeCheckout({sessionId})`.
- `init` reads `am_id` from the URL. If present, it calls `POST {brandedUrl}/affiliate-manager/affiliate-campaign/v2/external-validate` with `{locationId, domain, amId, fingerprint, accessUrl}`.
- The response provides `cookieLife` (days) and `fingerprint`. The script sets `am_id` and `am_fingerprint` for `cookieLife` days on the cookie `domain` passed to `init`. That is how one link covers subdomains.
- A queue `window._affiliateManager` can hold `["event","signup"]`, `["email",x]` and `["uid",y]` entries. After validation, the script fires `trackLead` for them. This handles a signup that happens on the landing page.
- The exact install snippet GHL hands out (the `init` arguments and the value of `brandedUrl`) is unconfirmed. The help article shows only screenshots.
- The separate "External Tracking" script (`external-tracking.js`, `data-tracking-id="tk_..."`) contains no affiliate code. It handles external form capture and page views only.

### What the server receives
- The validate call gets the full landing URL, so UTMs and click ids on the affiliate link reach the server. Whether they are stored against the click is unconfirmed.
- Click counting: the "Clicks" metric is very likely a count of validate calls. Inferred, because there is no other client beacon.

## Storage and windows

| Key | Where | Set by | Lifetime | Purpose |
|---|---|---|---|---|
| `am_id` | cookie, path `/` | funnel chunk / `am.js` | campaign cookie life (server `timestamp` or `cookieLife` days) | referral id, overwritten by each new `am_id` visit |
| `am_fingerprint` | cookie | same | same | server-issued visitor id that joins click to conversion |
| `sam_id` | cookie | funnel chunk | same | sub-affiliate referral id |
| `am_signed_up` | cookie | `am.js` | 365 days | email or uid already reported, blocks duplicate lead posts |
| `msgsndr_id` | first-party cookie, SameSite Lax | funnel runtime | not measured | fallback visitor fingerprint |
| `location_<locationId>` | localStorage | funnel runtime | none | stored fingerprint per sub-account |
| `_ud` | localStorage | funnel runtime / `form_embed.js` | none | "sticky contact": `customer_id`, names, `location_id` after a submit |
| `v2_contact_session_<loc>_session_id` | localStorage with expiry wrapper | `user-session-attribution.js` | 30 min sliding | attribution session id |
| `v2_history_<loc>`, `v2_session_history_<loc>` | localStorage | same | none | page-visit history and session ids for the contact |
| `lc_session_<trackingId>` | cookie, 1 day, SameSite Lax (sessionStorage fallback) | `external-tracking.js` | 1 day | external tracking session, a new UUID on every page load |

### Cookie window
- Set per campaign ("cookie duration" under Additional Settings). GHL's docs give no default, minimum or maximum. One third-party guide says the default is 365 days: unconfirmed.
- The server picks the expiry on every validate, so admins can change the window without a script change.

### First vs last touch
- Client side, last click: every new `am_id` visit overwrites the cookie. GHL ideas board (Feb 2025): "all campaigns are set to Last Click attribution by default." There is no first-click toggle as of that post. Requests for one are still open.
- Once a contact is an affiliate lead or customer, whether a later click by another affiliate re-assigns them on the server is unconfirmed.

### Cross-domain
- No link decoration and no cross-domain id passing for affiliates. Cookies are first party to the landing domain. `am.js` widens them to the `domain` passed to `init` (subdomains only).
- The fingerprint is sent back to the server on each validate, so two domains in the same sub-account could be joined server side if a visitor shows up with the same fingerprint. In practice the fingerprint is per-domain storage, so cross-domain journeys break. Inferred.

## Conversion matching

### Leads (pay per lead and lead status)
- GHL forms, surveys, calendars and chat: the submission goes to `backend.leadconnectorhq.com` (`/forms/submit`, cross-origin, no cookies sent) and carries the fingerprint. The fingerprint is resolved in this order: `userSessionAttribution.getUserFingerprint(loc)`, then `location_<loc>`, then the cookie named after the location, then `msgsndr_id`, then a new UUID. The server joins that fingerprint to the one it handed out at validate. Inferred from the code: the cookie values cannot reach the cross-origin API, so the fingerprint is the only possible join key.
- External sites: `affiliateManager.trackLead({email, uid})` POSTs `{locationId, email, uid, amId, fingerprint}` to `/affiliate-manager/affiliates/external-lead`. It only fires when `am_id`, `am_fingerprint` and an email or uid are all present. The `am_signed_up` cookie stops a repeat post for the same email or uid.
- Dedupe across devices and browsers is server side and unconfirmed. Contacts in GHL dedupe on email or phone, so an affiliate lead is probably keyed to the contact record.
- Manual assignment: admins can add a lead to an affiliate by hand, and the public API has `Create commission`.

### Sales
- GHL funnels, order forms and the store use the native checkout, which runs on the same page session and fingerprint. This is the only path GHL support calls supported for Stripe ("internal cart and checkout").
- External Stripe Checkout: `affiliateManager.trackStripeCheckout({sessionId})` POSTs `{locationId, checkoutSessionId, amId, fingerprint}` to `/affiliate-manager/affiliates/external-stripe-lead`. The server can then read the Checkout Session from the connected Stripe account and link its customer to the affiliate. Inferred.
- External Website campaigns: commissions come from the connected Stripe account only. Recurring products earn on each subscription invoice payment, one-time products when the payment succeeds. A payment linked to an invoice counts once, via the invoice.
- Stripe Payment Links break attribution. No affiliate metadata reaches the Checkout Session. Support's reply on that request: "your current setup is not going to work for the Affiliate Manager."
- How a later Stripe payment maps to an affiliate (Stripe customer id, email or contact id) is unconfirmed. The commission object exposes `transactionId`, `eventId` and `customer{_id,email}`, which points to the contact or customer record as the link.

### Contact attribution (all GHL contacts, not affiliate-specific)
- `user-session-attribution.js` (served from `link.msgsndr.com/js/`) posts to `services.msgsndr.com/attribution_service/user_session_v3/create_session` and `/update_session/{id}`. The body holds `sessions` (page visit), `initialReferrer`, `locationId`, `fingerprint` and `sessionId`.
- Page-visit payload fields: `source`, `referrer`, `keyword` (`utm_term` or `utm_content` or `keyword`), `adSource`, `url_params` (every query param), `page{url,title}`, `campaign` (`utm_campaign` or `campaign`), `contactSessionIds`, `type`, `pageVisitType`, `parentId`, `domain`.
- Session rule: 30 minutes sliding. A new session starts when the referrer or campaign differs from the last visit. The same URL is not re-logged within 24 hours.
- `adSource` order: `gclid`, then google; `msclkid`, then bing; `dclid`, then yahoo; otherwise `utm_source`, `ds_e1` or "direct".
- Referrer override params: `hl_referrer`, and `rf=false` blanks the referrer. In an iframe, the URL is taken from `document.referrer`.
- Contact API fields (`attributionSource` = first, `lastAttributionSource` = latest): `url, campaign, campaignId, utmSource, utmMedium, utmContent, referrer, fbclid, gclid, msclikid, dclid, fbc, fbp, fbEventId, userAgent, ip, medium, mediumId`. `utmTerm` and `sessionSource` are not in the schema.
- First never changes. Latest updates on each qualifying interaction: form or survey, booking, chat after contact info, order form, external form.
- Session Source classes are rule-ordered: Paid Search (adwords, `gclid`, `wbraid`, `gbraid`, `msclkid`), Paid Social (`fb_ad`, `linkedin_ad`, `twitter_ad`, `reddit_ad`, `ctwa_clid`), Social Media, Organic Search, Referrals, Direct Traffic, Others, CRM UI, Third-Party.

## Commission lifecycle

- Models: pay per lead or pay per sale. Flat or percentage, with a campaign default plus per-product overrides.
- Recurring: commissions are booked on every subscription invoice, including upgrades, downgrades and renewals ("tracked automatically"). There is no documented cap or "first N months" option, so in practice this is a lifetime recurring commission while the subscription lives. A cap setting is unconfirmed.
- Multi-tier: up to 7 tiers under Advanced Commissions, each at the default or a custom rate. The commission object carries `tier`. Sub-affiliate signups can be enabled, and new customers can be auto-enrolled as sub-affiliates.
- Statuses: `pending`, `approved`, `paid`, `denied` (public API enum). Fields include `commissionAmount, amount, unitDiscount, commission, commissionType, transactionId, eventId, payoutId, isTrial, liveMode, dueAt, currency`. `dueAt` implies a payout due date from payout terms. The hold-period length is unconfirmed.
- Payouts: the admin approves or denies. Payment runs automated via PayPal or manually (Stripe, bank, Wise, cheque). Payout terms can exclude setup fees.
- Refunds and clawbacks: not automatic. The docs say: "Refunds and chargebacks aren't reflected automatically." Users have open requests for refund-adjusted commissions (Dec 2023, 37 votes), negative commissions, and a workflow action to deny on refund. The only tools today are `Deny commission` and `Delete commission` (API or UI) before payout. There is no clawback after payout.
- No backfill: sales from before a campaign or feature launch are not credited.

## Weak points

- Client-side validate only. Funnels validate only when the form, survey or booking component mounts with `am_id` in the URL. If the visitor lands on a page with no such component, attribution depends on GHL's page-level code, which was not found in the chunks reviewed. Unconfirmed gap.
- Ad blockers and privacy tools. All capture is JS plus first-party cookies posting to `backend.leadconnectorhq.com`, `link.msgsndr.com` and `services.msgsndr.com`. A blocklist that covers `msgsndr` or `leadconnectorhq` kills the validate call, and the affiliate gets nothing. There is no server-side redirect hop that would record the click without JS.
- Safari ITP. The cookies are written by `document.cookie`, so Safari caps them at 7 days, or 24 hours when the link carries a click id and the referrer is a known tracker. A 30, 60 or 365 day campaign window is therefore much shorter on Safari. Inferred from standard ITP behaviour, not tested.
- `samesite=none` without `secure`. The funnel chunk sets `samesite=none` and never sets `secure`. Chrome rejects SameSite=None cookies without Secure. Unless the cookie helper adds Secure by default, the funnel `am_id` cookie may silently fail to persist. Unconfirmed, worth testing in our own build.
- Cross-device. The join key is a per-browser fingerprint, with no login or email stitching at click time. A click on mobile followed by a purchase on desktop is lost unless the lead was captured first with email on the clicking device.
- Cross-domain. Cookies do not travel between root domains. A funnel on domain A with checkout on domain B loses the affiliate.
- Stripe Payment Links and non-Stripe processors. These are unsupported. External sites must call `trackStripeCheckout` with the session id themselves.
- Last click only. A coupon site or toolbar that fires `am_id` at the last moment takes the credit. There is no first-click option.
- Refunds. Commissions on refunded sales stay unless an admin denies them by hand. There is no clawback after payout.
- Silent failures. Validate and lead calls swallow errors (`catch{}`, a no-op logger in `am.js`). Nobody sees a dropped attribution.
- Iframe embeds. External Tracking does not support iframe forms. The affiliate flow inside iframe forms is unconfirmed.
- Dedupe cookie on the client. `am_signed_up` is a 365-day cookie holding the raw email or uid in plain text on the client.
- localStorage bug in the attribution script. `typeof localStorage !== undefined` is always true (a string compared to `undefined`). Every "cookie" in `user-session-attribution.js` goes to localStorage, and the cookie fallback can never run. Safari caps script-writable storage at 7 days of no interaction, so sessions and history are lost there too.

## What to copy and what to fix in our engine

- Copy: server-issued visitor id returned at click validation; server-controlled cookie expiry; one validate endpoint shared by hosted and external sites; Stripe Checkout Session id as the sale join key; per-invoice recurring commissions; commission status enum `pending → approved → paid | denied`.
- Fix: record the click server side through a redirect hop (works without JS and survives ad blockers), set the cookie from our server response (first-party HTTP cookie, longer life on Safari), write Stripe `client_reference_id` or metadata at checkout creation, stitch on email at lead capture, offer first-click or a lock-in after lead, and reverse commissions automatically on `charge.refunded` and `charge.dispute.created`, with clawback against the next payout.

## Evidence

Public scripts fetched as text (not run outside the browser capture). SHA-256 prefixes are from 14 Dec 2026:

| Script | SHA-256 prefix | Key identifiers |
|---|---|---|
| `https://link.msgsndr.com/js/am.js` | `2f695b7b006710b6` | `g="am_id"`, `f="am_fingerprint"`, `l="am_signed_up"`, `window.affiliateManager=E` |
| `https://stcdn.leadconnectorhq.com/_preview/BQyaHo6m.js` | `099c1c866554fc7f` | `ValidateAffiliateCampaign`, `"/affiliate-manager/affiliate-campaign/validate"`, `samesite:"none"` |
| `https://stcdn.leadconnectorhq.com/_preview/BwHHenuo.js` | `ca42f062b6a5a16a` | `ht("msgsndr_id")`, `window.userSessionAttribution?.getUserFingerprint(t)` |
| `https://link.msgsndr.com/js/user-session-attribution.js` | `dfebe6fc5abf08be` | `user_session_v3/create_session`, `setCookieMinute(this.sessionKey(), sessionId, 30)` |
| `https://link.msgsndr.com/js/external-tracking.js` | `efe60b58f9f60b0a` | `GLOBAL_TRACKING_KEY="_lcTracking"`, `lc_session_${e}`, `"external_form_submission"` |
| `https://link.msgsndr.com/js/form_embed.js` | `37e5b57b58ecd056` | `"fetch-query-params"`, `"set-sticky-contacts"`, `ce("_ud")` |

Endpoints seen in code:
- `POST /affiliate-manager/affiliate-campaign/validate` (funnels)
- `POST /affiliate-manager/affiliate-campaign/v2/external-validate` (am.js)
- `POST /affiliate-manager/affiliates/external-lead`
- `POST /affiliate-manager/affiliates/external-stripe-lead`
- `POST https://services.msgsndr.com/attribution_service/user_session_v3/create_session` and `/update_session/{id}`
- `POST https://backend.leadconnectorhq.com/external-tracking/events`
- `/forms/submit`, `/forms/form-survey-event` on `REST_API_URLS`

Short code quotes:
- am.js: `t&&(this.cookie.set(g,e,t.cookieLife),this.cookie.set(f,t.fingerprint,t.cookieLife))`
- am.js: `if(this.cookie.get(l)&&this.cookie.get(l)==I(e))` ("already signed up")
- funnel chunk: `if(i.valid&&i.fingerprint&&i.timestamp)`
- attribution script: `lastSession.referrer != this.guessReferrer() ||` (new session rule)

Browser capture (REA `capture_browser_scenario`, headless Chrome, `https://www.gohighlevel.com/`, no params, 6 s):
- Cookies seen: `msgsndr_id` (host-only, Lax), plus GA, Bing and Cloudflare cookies.
- Session storage: `ghl_geo_country_v1`. No `am_*` keys, as expected with no `am_id`.
- GHL's own partner program runs on FirstPromoter (`cdn.firstpromoter.com/fprom.js`, `gohighlevel.firstpromoter.com`, `?fp_ref=` links), not on its own Affiliate Manager.

Docs and threads:
- External website campaigns: https://help.gohighlevel.com/support/solutions/articles/155000004508-affiliate-manager-external-website-support
- One-time and recurring products (refund quote, invoice dedupe): https://help.gohighlevel.com/support/solutions/articles/155000009782-using-one-time-and-recurring-products-in-external-website-campaigns
- Create campaign (cookie duration, 7 tiers): https://help.gohighlevel.com/support/solutions/articles/155000003641-how-to-create-an-affiliate-campaign
- How it works: https://help.gohighlevel.com/support/solutions/articles/155000003637-how-does-the-affiliate-manager-work
- Glossary: https://help.gohighlevel.com/en/support/solutions/articles/155000003633-glossary
- Attribution source rules: https://help.gohighlevel.com/support/solutions/articles/48001219997-understanding-attribution-source
- External form tracking: https://help.gohighlevel.com/support/solutions/articles/155000006092
- Commissions API: https://marketplace.gohighlevel.com/docs/ghl/affiliate-manager/commissions and `/list-commissions`
- Contact attribution fields: https://marketplace.gohighlevel.com/docs/ghl/contacts/get-contact
- Last-click statement: https://ideas.gohighlevel.com/affiliate-manager/p/first-click-last-click-toggle-affiliate-comision-attribution
- `am_id` key is fixed: https://ideas.gohighlevel.com/affiliate-manager/p/allow-custom-affiliate-tracking-url-keys-per-campaign-not-just-referral-id-token
- Refund requests: https://ideas.gohighlevel.com/affiliate-manager/p/adjust-commissions-based-on-refunds
- Stripe Payment Links unsupported: https://ideas.gohighlevel.com/invoice/p/stripe-product-links-not-tracking-metadata-for-affiliates
