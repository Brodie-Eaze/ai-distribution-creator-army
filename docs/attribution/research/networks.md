# How partner networks do server-side attribution

Research date: 14 Dec 2026. Public docs only. No accounts, no sign-ups, no data sent.

Vendors: impact.com, Everflow, PartnerStack, TUNE (formerly HasOffers).

Legend: [C] confirmed in a vendor doc linked below. [U] unconfirmed: third-party source, inference, or not found in public docs. Quotes are under 15 words.

---

## 1. Click ID design

| Vendor | Click ID | Shape | Who stores it | Notes |
|---|---|---|---|---|
| impact.com | `im_ref` on landing URL, sent back as `ClickId` [C] | Opaque string | Brand: first-party cookie or server-side [C] | Cookie lifetime "must match how long your contracts' referral window is set" [C]. The `irclickid` name is widely used on impact links but the current API docs say `im_ref` / `ClickId` [U]. |
| Everflow | `transaction_id` (landing macro `_ef_transaction_id`) [C] | 32-char hex, one per click session [C] | Advertiser. "Everflow doesn't retain this for you" [C] | Separate `conversion_id` (also 32-char hex) per conversion row. One click maps to many conversions (base, upsell, recurring) [C]. |
| PartnerStack | `gspk` query param (base64 partner key), `growSumoPartnerKey` first-party cookie [C]. S2S mode issues a per-session Click ID [C] | Partner key, not a per-click ID, in the JS flow | Brand, then passed to `POST /v1/customers` as `partner_key` [C] | Attribution is at **customer** level, not click level. |
| TUNE | `transaction_id` [C] | Truncated to 30 chars [C] | Advertiser server stores it and returns it on postback [C] | Repeat clicks with identical inputs can regenerate the same ID, so test orders dedupe [C, via third-party guide]. |

Takeaway: every network issues an opaque, server-generated ID per click and makes the advertiser hold it. Everflow's split of click ID (`transaction_id`) from conversion ID (`conversion_id`) is the cleanest model.

## 2. Server-to-server postbacks

- impact.com. Brand POSTs to the Conversions API. Required: `CampaignId`, `EventDate` (ISO 8601), `OrderId` when using `ActionTrackerId`, plus at least one attribution key (`ClickId`, `CustomerId`, `PromoCode`, `UniqueUrl`, mobile IDs) [C].
- Everflow. Advertiser fires a **GET** postback with `transaction_id` (required), amount, currency and other macros. POST-only systems need middleware [C]. A `verification_token` can be required; reversals that omit it "silently fail with no error message" [C].
- PartnerStack. Two shapes. JS flow: create customer with `partner_key`, then `POST /v2/transactions` (amount in cents, one of `customer_key` / `customer_external_key` / `customer_email`) [C]. S2S flow: send captured Click ID to the S2S endpoint with an auth token [C]. Payment webhooks from Stripe etc. also supported [C].
- TUNE. Advertiser calls the offer's postback URL with the stored `transaction_id` [C]. Rejections include IP not whitelisted, wrong protocol, invalid security token [C].

## 3. Event model (click to lead to sale to reversal)

| Stage | impact.com | Everflow | PartnerStack | TUNE |
|---|---|---|---|---|
| Click | Partner click, referral window starts [C] | Click creates `transaction_id` [C] | Link click sets cookie / Click ID [C] | Click session starts [C] |
| Lead / signup | Event types via `ActionTrackerId` / `EventTypeCode` [C] | Events by `event_id` / `adv_event_id`; `event_id=0` is base conversion [C] | Customer created (signup) [C] | Goals per offer [U] |
| Sale | Action with `OrderId`, amount [C] | Conversion with own `conversion_id` [C] | Transaction against customer [C] | Conversion [C] |
| Modify | Reason code required, max 1,000 mods per action [C] | Snapshot history records payout/revenue/amount changes [C] | Not documented [U] | Status update via API [C] |
| Reversal | Reason code, `Amount=0` for full reversal [C] | Reversal postback by `conversion_id`, `order_id`, `transaction_id`+`event_id`, or email [C] | Delete transaction endpoint; negative amounts allowed in schema but refund semantics undocumented [C/U] | Set status rejected [C] |

Everflow's reversal scope rules matter: reversing by `transaction_id` without `event_id` hits upsells and renewals too; reversing by `order_id` hits every conversion sharing it [C].

Everflow also purges click data after 90 days with no conversion; firing an earlier "anchor event" keeps the ID for later events [C].

## 4. Attribution windows and lookback

- impact.com. Referral window set per contract. The window that applies is the contract live on the action date; later contract edits do not change past actions [C]. Cookie typically 30 days [C]. Two windows exist: click referral and chained action [C, search summary]. First-click credit policy needs its own lookback window [C].
- Everflow. Conversion window per offer, under 90 days; conversions outside it are rejected automatically [C, search summary of helpdesk].
- PartnerStack. First-party cookie lasts 90 days from initial click [C, help-center snippet; full page returned 403].
- TUNE. Click and impression session lifespans set per offer, preset or custom hours. The one-month preset is 28 days [C]. Expired sessions cannot be attributed [C].

## 5. First vs last touch and touch priority

- impact.com. Default last click: last partner gets "100% of the credit" [C]. First click and Last to Cart (some editions) available [C]. Credit groups: a Preferred group wins if it holds the last click among participating groups [C].
- Everflow. Default last touch; first touch available at offer or advertiser level [C]. Identifier priority (click-based default) [C]:
  1. Explicit `transaction_id` (S2S or pixel)
  2. `transaction_id` from cookie (JS SDK)
  3. Fingerprinting
  4. Email (opt-in)
  5. Coupon code
  6. Clickless (offer ID + affiliate ID)

  Coupon-based priority moves coupon to the top, and falls back to click if no coupon [C]. Coupon priority needs `aid` on the postback [C].
- PartnerStack. Customer is bound to the partner key sent at customer creation [C]. Whether a later click overwrites the cookie (last touch) is not documented publicly [U]. One program's page says the 90-day window restarts on each new click [U].
- TUNE. Not documented in the sources found [U].

## 6. Multi-touch and partner collisions

- No vendor documents a payout split across several partners as a standard rule [U]. impact.com marketing describes linear and time-decay models as concepts, not contract options [C, search summary].
- Collisions are resolved by a single winner: last click (default everywhere found), first click, or a ranked override (impact credit groups, Everflow coupon vs click priority) [C].
- PartnerStack sidesteps click collisions by attributing once at customer creation [C]; subsequent transactions inherit that partner [inferred, U].

## 7. Deduplication and idempotency keys

| Vendor | Key | Behaviour |
|---|---|---|
| impact.com | `OrderId` per `ActionTrackerId`; `ActionId` | Duplicate `OrderId`s: updates go to the newest `ActionId` unless one is given [C]. `ActionId` "recommended when the deduplication window is short" [C]. |
| Everflow | `transaction_id` + `event_id`; `order_id`; email per event | Second conversion on same click rejected by default; `allow_duplicate_conversion` per offer [C]. Account setting "Reject Duplicate Conversion Order ID" [C]. One approved conversion per email per event unless duplicates allowed [C]. Dedupe downstream on `conversion_id`, never `transaction_id` [C]. |
| PartnerStack | `customer_key`, transaction `key` (4-255 chars) | Duplicate `customer_key` errors rather than upserts [U, third-party]. Transaction `key` dedupe behaviour undocumented [U]. |
| TUNE | `transaction_id`; optional `conversion_unique_id` | Code 12 "Duplicate Conversion" when same ID and multiple conversions disabled [C]. Code 18 "Duplicate Conversion by Unique ID" with "Limit Conversion by Unique ID" [C]. |

## 8. Conversion status lifecycle

| Vendor | States |
|---|---|
| impact.com | Pending, then Approved/Locked on the locking date, then Cleared (paid) or Overdue if brand underfunded. Reversed voids cost while pending [C]. Approving early does not lock early [C]. |
| Everflow | `approved`, `rejected`, `pending`, `invalid` [C]. API can only set approved or rejected; cannot move back to pending or invalid [C]. Separate on-hold set: `on_hold`, `approved`, `rejected` [C]. Cap-blocked conversions sit in Pending [C]. |
| PartnerStack | Reward: `hold`, `pending`, `approved`, `declined`, `paid` [C]. Invoice has its own states including `flagged` and `locked` [C]. Status meanings not defined publicly [U]. |
| TUNE | `approved`, `pending`, `rejected` [C]. Pending is default when Conversion Approval is on and stays out of partner stats [C]. Rejected rows stay in reports but leave totals and earnings [C]. |

## 9. Payout locking periods

- impact.com. Action locking period per template term, fixed days or month-plus-day. Default recommendation 27 days after month end [C]. Once locked, no modification or reversal [C]. Late-submitted actions lock at the first midnight at least 24h after submission [C]. Open-ended locking for travel-style actions needs batch approve/reject [C]. Amazon uses 28 days [C].
- Everflow. No lock concept found. Reversal of a paid conversion becomes a clawback on partner invoices [C]. `unix_timestamp` backdates a reversal into the original period [C].
- PartnerStack. Invoice status includes `locked` [C]. Review windows are program-specific; one program lists 7 days [U].
- TUNE. Not documented in the sources found [U].

## 10. Fraud signals

- impact.com. Invalid Traffic detection covering bot clicks and cookie stuffing [C, marketing page]. Warns that partner self-reported server-side clicks are open to click spoofing [C]. Suspiciously high CVR flagged as a cookie-stuffing sign [C]. `IpAddress` on conversions used for fraud checks [C].
- Everflow. Third-party integrations: Anura (click fraud only, flagged clicks become Invalid Click, code 1018 `ANURA_FRAUD_CHECK`), IPQualityScore, 24metrics (VPN, duplicate IPs, IP reputation) [C]. Native docs say same IP across S2S conversions is expected, not fraud [C]. Referrer URL column recommended for spotting injected redirects [C]. Postback controls can auto-reject (code 26 `Blocked_Postback_Control`) [C].
- PartnerStack. Sift-backed monitoring [C]. Signals on partner join and on transaction: email matching or resembling an existing address, suspicious domain, IP linked to abuse or country mismatch, shared device fingerprint, distant location [C]. Self-referrals are caught but not listed as a separate rule [C]. Flagged partner or customer: rewards go to hold until disputed; removal 30 days after flag if no action [C].
- TUNE. Status codes: 11 Known Proxy, 13 No Referral URL, 14 IP not whitelisted, 16 Affiliate Pixel Loop Detected, 81-85 affiliate caps [C]. Proxy-IP conversions go to pending for manual review [C]. No explicit self-referral code [U].

Cookie stuffing and click spam controls beyond these are not described in public docs [U].

## 11. Audit trails

- impact.com. Every modification and reversal carries a reason code [C]. Up to 1,000 modifications per action [C]. Contract version is pinned per action date [C].
- Everflow. Conversion snapshots with an initiator (`manual`, `csv`, `bulk_payout_adjustment`, `reversal`, `twenty_four_metrics`, `avow`, `retroactive_tiered_commission`) and the fields that changed [C]. UI history shows reversal timestamps [C]. Advertiser Postback Report shows accepted and rejected postbacks with reasons [C].
- PartnerStack. Rewards carry `created_by`, `creation_source` (`manual`, `offer_trigger`, `import`, `drip`, `api_key`, `content_order`) and `decline_reason` [C].
- TUNE. Each conversion has a status message code [C]. Rejected conversions stay visible in reports [C].

## 12. Privacy

- impact.com. `CustomerEmail` as SHA-1 or `customerEmailSha256`, lowercased and trimmed first; raw email not recommended [C]. impact.com HMACs every identifier and only stores and returns the HMAC [C]. `CustomerId` must be non-identifying; "plain text email addresses are not permitted" [C]. `TrackingConsent` boolean on conversions [C].
- Everflow. Email is an optional attribution and dedupe key [C]. Hashing and consent fields not found [U].
- PartnerStack. Transactions can be keyed by raw `customer_email` [C]. Consent handling not found [U].
- TUNE. Not found [U].

---

## Design rules for our engine

1. Issue an opaque, random click ID server-side on every click (32 hex chars like Everflow). Never derive it from partner or offer IDs.
2. Keep click ID and conversion ID separate. One click can produce many conversions; every conversion row gets its own immutable ID, and downstream systems dedupe on conversion ID.
3. Store clicks ourselves with an explicit retention window. Purge unconverted clicks after the window, and let an early anchor event (lead) pin the click for long sales cycles.
4. Accept conversions only by authenticated server-to-server call with a per-advertiser secret. Reject unsigned calls loudly, including reversals; no silent failures.
5. Require an idempotency key on every write: `(advertiser, event_type, order_id)` for conversions, a client-supplied key for modifications and reversals. A replay returns the original result, never a second row.
6. Model events as an append-only ledger: click, lead, sale, modify, reverse. Status is derived from the ledger; nothing is updated in place.
7. Use one attribution model per program, last touch by default, first touch opt-in with its own lookback. Pin the model and window to the contract version live at event time, as impact.com does.
8. Resolve partner collisions with a single winner and a documented, ordered identifier priority: explicit click ID, then first-party cookie, then coupon, then verified email match, then nothing. Record which rule won on every conversion.
9. Do not use device fingerprinting or IP matching as attribution keys. Use them only as fraud signals.
10. Attribute to the customer at the first qualifying event and let later transactions inherit that partner (PartnerStack pattern), unless the program explicitly re-opens attribution.
11. Status machine: `pending`, `approved`, `rejected`, `reversed`, `locked`, `paid`. Only forward transitions. `locked` and `paid` are terminal for edits; post-lock corrections become clawback entries on the next statement.
12. Lock on a fixed schedule (days after month end, set per contract). Approving early does not lock early. Late-arriving conversions lock no sooner than 24 hours after receipt.
13. Every modification and reversal must carry a reason code, an actor, a source (api, ui, csv, fraud rule) and a timestamp, and must be scoped explicitly: base event only, one order, or whole click. Default to the narrowest scope.
14. Cap modifications per conversion and alert on outliers.
15. Run fraud checks before payout, not before tracking. Flagged conversions move to `hold`, never silently drop. Signals: self-referral (partner email, domain, payout account or device matches customer), duplicate IP or device across conversions, proxy or VPN IP, conversion with no referrer, implausible click-to-conversion time, abnormal CVR per partner. Unresolved holds expire to rejected after a set period.
16. Treat partner-reported server-side clicks as low trust. Prefer clicks we redirect ourselves.
17. Reject conversions outside the window or with an unknown or expired click ID with a specific reason code, and expose a postback report showing every accepted and rejected call with its reason.
18. Never store raw customer email in attribution tables. Accept SHA-256 of the lowercased, trimmed email, then re-hash with our own HMAC key before storage. Customer IDs we receive must be non-identifying.
19. Carry a consent flag on every click and conversion. Without consent, attribute on the click ID only and store no device or IP signals beyond what fraud checks need for the retention period.
20. Keep rejected and reversed rows visible in reporting but out of totals and partner earnings.

---

## Sources

impact.com
- [Action and conversion field references (v12)](https://integrations.impact.com/brand-api-reference/brand-api-reference-v12/reference/action-and-conversion-field-references)
- [API tracking integration](https://integrations.impact.com/impact-brand/docs/api-tracking-integration)
- [Action life cycle and finance](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/actions-and-payouts/understand-the-action-life-cycle-and-finance)
- [Set action locking and payment scheduling periods](https://help.impact.com/brand/what-would-you-like-to-learn-about/getting-started/set-action-locking-and-payment-scheduling-periods)
- [Open-ended locking](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/actions-and-payouts/open-ended-locking-explained)
- [Referral window explained](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/contracts-and-template-terms/referral-window-explained)
- [Credit policies overview](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/credit-policies/credit-policies-overview)
- [Last click credit policy](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/credit-policies/last-click-credit-policy-explained)
- [First click credit policy](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/credit-policies/first-click-credit-policy-explained)
- [Credit groups](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/actions-and-payouts/credit-groups-explained)
- [Batch modifications and reversals](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/submit-and-modify-conversion-data/batch-modify-conversion-data/submit-batch-modifications-and-reversals)
- [Customer email hashing](https://integrations.impact.com/impact-brand/docs/hashing-security)
- [Cookie stuffing glossary](https://impact.com/impglossary/cookie-stuffing/)
- [Prevent and monitor creator fraud](https://help.impact.com/brand/what-would-you-like-to-learn-about/creator-program/protect-and-monitor-your-creator-program/prevent-and-monitor-creator-fraud)

Everflow
- [Understanding transaction and conversion IDs](https://helpdesk.everflow.io/customer/understanding-transaction-and-conversion-ids)
- [S2S postback tracking](https://helpdesk.everflow.io/customer/understanding-tracking-with-server-to-server-postbacks)
- [Reversal postbacks](https://helpdesk.everflow.io/customer/reversal-postback-setup-for-processing-canceled-transactions)
- [Conversion updates API](https://developers.everflow.io/docs/network/conversion_updates)
- [PATCH conversion by transaction ID](https://developers.everflow.io/api-reference/patch-networksreportingconversionsbytxnid)
- [Conversion attribution priority](https://helpdesk.everflow.io/customer/everflows-conversion-attribution-priority)
- [First touch vs last touch](https://helpdesk.everflow.io/customer/choosing-between-first-touch-last-touch-attribution)
- [Fraud prevention and detection](https://helpdesk.everflow.io/customer/fraud-prevention-detection)
- [Comparing anti-fraud integrations](https://helpdesk.everflow.io/customer/comparing-anti-fraud-integrations)
- [Conversions error code guide](https://helpdesk.everflow.io/customer/conversions-error-code-reference-guide)

PartnerStack
- [Advanced usage (gspk, cookie, customers)](https://docs.partnerstack.com/v1.0/docs/advanced-usage)
- [S2S tracking](https://docs.partnerstack.com/docs/server-to-server-s2s-tracking.md)
- [Create a transaction](https://docs.partnerstack.com/reference/post_v2-transactions.md)
- [List rewards](https://docs.partnerstack.com/reference/get_v2-rewards-2.md)
- [Fraud monitoring](https://docs.partnerstack.com/docs/fraud-monitoring.md)
- [Cookie windows and attribution logic](https://support.partnerstack.com/hc/en-us/articles/360009312753-Cookie-windows-and-attribution-logic) (403 to automated fetch; search snippet only)

TUNE
- [Conversion status codes](https://developers.tune.com/network-docs/conversion-status-codes)
- [Receiving conversions via postback URL](https://support.tune.com/hc/en-us/articles/4413247665431-Receiving-Conversions-via-Postback-URL)
- [Approving and rejecting conversions](https://support.tune.com/hc/en-us/articles/4413246900375-Approving-and-Rejecting-Conversions)
- [Offer settings, session lifespan](https://support.tune.com/hc/en-us/articles/1500007705101)
- [Conversion unique ID dedupe](https://support.tune.com/hc/en-us/articles/1500008248141)
