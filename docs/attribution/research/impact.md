# impact.com partner tracking, reverse engineered

Research date: 14 Dec 2026. Public material only: one live Universal Tracking Tag (UTT) captured with REA from a public retail homepage, plus impact.com public docs. No sign-ups, no forms, no logins, no personal data sent. The only network traffic generated was a normal anonymous page load.

This goes deeper than `networks.md` and does not repeat its tables. Read that first.

Legend: [C] confirmed, with the URL or the UTT module id. [U] unconfirmed or inferred. Quotes are under 15 words.

Evidence base for the browser tag:
- Script: `https://d.impactradius-event.com/A119822-1eb0-43de-95fe-3053aaab3d711.js`, loaded by `https://www.ulta.com/`. Header comment: build `80d9e068`, version `3.9.0`, generated 2026-11-11 [C].
- Captured with REA `capture_browser_scenario` (response body), decoded locally, split into its 95 webpack modules. Module ids below (e.g. `8898`) refer to that build. Nothing was executed outside the REA browser.
- A second REA capture of the plain homepage recorded the tag's own network calls and the cookies it left [C].
- The account hosts its tag on the legacy `d.impactradius-event.com`, not `utt.impactcdn.com`. The tag itself loads helper scripts from `utt.impactcdn.com` (`d.js`, `pde.js`) [C, module `8546`].

---

## Summary

The UTT is a small command bus, not a cookie dropper. `ire(command, ...args)` queues calls before the script loads and replays them in order once it does. Twelve public commands sit on that bus: `consent`, `crossMonetization`, `debug`, `generateClickId`, `identify`, `identifyUser`, `secureConversion`, `timingMetrics`, `track`, `trackCart`, `trackConversion`, `trackQuality` [C, bootstrap tail].

The tag keeps very little state in the browser. It stores a first-party visitor id (`IR_PI`, 365 days), one per-program session cookie (`IR_<campaignId>`) holding the last source, session start and click id, and a few localStorage keys. The referral window itself (30 days, 90 days, whatever the contract says) is enforced on impact's servers, keyed on click id, visitor id and customer id. The browser never decides who gets paid.

Every page view on a program site is classified. If the landing URL carries a click id, the tag stores it and ties it to the customer. If not, it runs per-program rules over the referrer and UTM tags and reports the visit as direct, organic referral, paid search, paid social, email, SMS or AI assistant traffic. That lets impact see a later non-partner touch that should break a partner's last click.

Server side, conversions go to `POST /Advertisers/{AccountSID}/Conversions`, are queued, and become Actions. Actions are `PENDING`, `APPROVED` or `REVERSED`, lock on a contract-defined date, then clear when paid. Every change carries a disposition code, and the contract live on the action date fixes the payout and window.

---

## 1. Browser tag (UTT)

### 1.1 Loader and command queue

- The page snippet defines a stub `ire` that pushes argument arrays onto `ire.a`. On load the real tag replaces `window.ire`, then replays `ire.a` on a `setTimeout(0)` [C, bootstrap tail].
- The dispatcher runs one command at a time. If a command is in flight, new calls are pushed to a queue and drained after the callback fires [C, module `6145`].
- Unknown commands return the error string `unknown action` [C, module `8714`].
- A second entry point reads `window.impactDataLayer` (`dlk`), so a tag manager can push `{action, parameters, priority}` objects instead of calling `ire` [C, modules `8546`, `6145`].
- `aia` is a server-configured list of auto-invoked actions, sorted by priority. This is the "Auto Invoke" feature that fires `identify` without site code [C, module `6145`; feature described at [UTT version 3 explained](https://help.impact.com/other/reference-documentation/utt-version-3-explained)].
- `window.irEvent` exposes lifecycle hooks: `on`, `off`, `setNewSessionCallback`, `setPageViewCallback`, `enforceDomNode` [C, bootstrap tail].
- Internal plugins auto-run at start-up: `chatbotDetection`, `loadDebug`, `gatewayClickCheck`, `external`, `squatch` [C, bootstrap tail].

### 1.2 Account config baked into the script

Each account gets its own file. The config block at the end of the Ulta file contains [C, bootstrap tail]:

| Key | Example | Meaning |
|---|---|---|
| `acid` | `A119822-...` | Account id, sent on telemetry |
| `z9[].id` | `3037` | Campaign (program) id |
| `td` | `ulta.ztk5.net` | Tracking domain for this program |
| `ad` | `174717` | Default ad id |
| `ti` | `['6722','23876','38174']` | Action tracker ids that belong to this program |
| `d` | regex on `ulta.com` | Site definition. Conversions can be refused if the page host does not match (`verifySiteDefinitionMatch`) [C, module `9402`] |
| `gc` | `clickId` | Landing query parameter holding the click id. Default is `irclickid` when unset [C, modules `8898`, `2837`] |
| `gp` | `irgwc` | Gateway flag appended by impact's redirect |
| `cc` | rule sets 47755, 47756, ... | Non-partner channel rules (see 1.5) |
| `pc` | rule set 52269 | Partner rules matched on referrer, e.g. a link shortener domain |
| `dc` / `oc` / `ds` | `878` / `2447` / `123240` | Source ids for direct, other referrer, and direct new session |
| `csc`, `ccc`, `cec` | `img`, `iframe`, `img` | Transport per call type (click, conversion, event) |
| `ver`, `ze`, `zg` | `U184`, `IR_`, `IR_PI` | Tag version and cookie prefixes |

A base64 JSON default config is also embedded (module `8546`) [C]:

| Key | Value | Use |
|---|---|---|
| `dbu` | `https://utt.impactcdn.com/d.js` | Debugger, loaded when URL has `impactDebugger` |
| `fqu` | `https://fqtag.com/implement.js` | Forensiq quality tag (now Protect) |
| `squ` | `https://fast.ssqt.io/squatch-js@2` | SaaSquatch referral widget (impact Advocate) |
| `ddd`, `dde` | `d.impct.site`, `d` | Telemetry and default tracking host |
| `cpd` | `p.impct.site` | Host used for consent events when consent is not granted |
| `cttl` | `2592000000` | 30 days in ms, TTL for loyalty consent state |
| `z1g`, `tmlr`, `rsk` | `impact-loyalty`, `impact-tmlr`, `impact-referral` | localStorage keys |
| `tblk` | Amazon host regex | Links never rewritten |
| `z1q`, `z1r` | Long regexes of rival affiliate networks | Detect other networks' click URLs. Where they are used in this build is [U] |
| `z5g` | AI crawler UA regex | Bot detection, see 1.9 |
| `tcf` | `[[721,1]]` | IAB TCF vendor 721, purpose 1 |

The point for us: impact ships rules as data inside the tag. Channel rules, site definitions and transports change without the brand redeploying anything.

### 1.3 Click id handling

- Landing parameter: `irclickid` by default, overridable per program (`gc`). `im_ref` does not appear anywhere in this build [C, string search]. impact's API docs describe `im_ref` for API-only integrations [C, [API tracking integration](https://integrations.impact.com/impact-brand/docs/api-tracking-integration)]. Both are live naming schemes. The UTT one is what browser-tagged brands see.
- `irgwc=1` marks a click that came through impact's redirect. `gatewayClickCheck` reports an error when `irgwc` is present but the click id is missing, meaning a redirect on the brand's side stripped it [C, module `2614`].
- `identify` reads the click id from the URL and writes it into `IR_<campaignId>` before anything else [C, module `8898`, call to `z2r`].
- `generateClickId(callback)` returns, in order: the click id stored in `IR_<campaignId>`; else a client-made id derived from the visitor id; else it asks the server for a fresh first-party id and derives from that [C, module `2800`]. The derived id is `~` plus a rotating substitution cipher over `<ms timestamp>-0-<visitorId>`, reversed [C, module `5423`, `z2n`]. It is obfuscated, not secret. Its purpose is to give server-to-server integrations a click id when the URL had none [C, [UTT functions](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/javascript-tag-tracking/tracking-with-utt-javascript-functions)].
- On outbound clicks to impact tracking links (`/c/<n>/<n>/<n>`) or to the program's tracking domain, the tag appends `pd=` with page and referral context (referrer plus `utm_*`) [C, modules `3004`, `1890`, `2479`].
- Links to sister sites (`ssd`) are rewritten through `https://<td>/c/<acid>/<ad>/<campaign>?u=<destination>` so the click carries across domains [C, module `2598`]. `identify` can also append the click id to cross-domain links (`crossDomain`) [C, module `5216`].
- Partner click passthrough: `subid1..3`, `sharedid`, `adcampaign`, `adgroup`, `kw`, `param1..10`, `subacctid` and similar are copied from the landing URL onto the click event. Default mapping: `utm_campaign` to `adcampaign`, `utm_content` to `adtype`, `utm_term` to `kw` [C, modules `8898`, `9402`].

### 1.4 What it stores

| Store | Name | Content | Lifetime | Source |
|---|---|---|---|---|
| Cookie | `IR_PI` | `visitorId|refreshAt`. Visitor id is server-issued (`fpc`) or `crypto.randomUUID()` | 365 days; `refreshAt` is now + 1 day, after which the tag re-confirms with the server | [C, modules `5423`, `2390`] |
| Cookie | `IR_<campaignId>` (seen: `IR_3037`) | `ts|sourceId|sessionStart|clickId|irgclid`. `sourceId` is a partner id or `c-<channelId>` | Written with no expiry, so a browser-session cookie per static read [U]. Seen in capture on `.ulta.com`, `Secure`, `SameSite=Lax`, not HttpOnly [C, REA storage] | [C, module `9814`, `z2r`] |
| Cookie | `IR_MPS` | `ts|sessionStart`, page session | Not set in capture [U] | [C, module `9814`] |
| Cookie | `IR_gbd` | Probe to find the registrable root domain | Set for 1 hour, deleted at once | [C, module `426`] |
| Cookie | `IR_ct` | Legacy counter | Deleted on load | [C, module `7274`] |
| localStorage | `impact-loyalty` | `{clickId, ts}` for rewards members | 30 days (`cttl`) | [C, modules `8956`, `7274`] |
| localStorage | `impact-referral` | First referrer plus `utm_*`, kept for the visit | Overwritten when referrer domain changes | [C, module `1890`] |
| localStorage | `impact-tmlr` | Last timing-metrics send time | Throttle | [C, module `5503`] |
| localStorage | `impact-events` | Legacy | Deleted on load | [C, module `7274`] |

Root-domain trick: the tag writes `IR_gbd` at `ulta.com`, then `www.ulta.com`, and keeps the shortest domain where the cookie sticks. All IR cookies are then set on that domain, `Secure`, `path=/` [C, module `426`]. This is the same approach Google Analytics uses.

Session: a source is "current" until it is older than the program's `iw` minutes (default 30) [C, module `9814`, `z2q`]. A new session triggers re-classification of the visit.

### 1.5 Channel classification on every visit

When the landing URL has no click id, `identify` decides what kind of visit this is [C, module `8898`]:

1. A partner rule (`pc`) or source rule (`sc`) matches. Credit that partner.
2. Else a channel rule (`cc`) matches. Record `c-<channelId>`.
3. Else a referrer exists. Record `oc` (other referral).
4. Else direct: `dc`, or `ds` on a new session.

Rules are AND lists inside OR lists, with operators `c` contains, `ca` contains any, `m` equals, `ma` equals any, `r` regex, `sw`, `ew`, `p` present, `np` absent, and negations `nc`, `nm`, `nr` [C, modules `3299`, `7354`]. Targets: `rd` referrer domain, `ru` referrer URL, `lq` landing query, `lp` landing parameter.

Ulta's live rules [C, config]:
- 47755 paid search: `gclid` or `msclkid` (and not youtube.com), or `utm_medium` paid_search, or `cpc` from google, bing, apple-ads.
- 47756 paid social: `fbclid`, `ttclid`, `rdt_cid`, `li_fat_id`, `epik`, or paid-social `utm_medium`.
- 47783 display, 49275 push, 47784 email, 47785 SMS.
- 66057 AI assistants: referrer or `utm_source` in chatgpt.com, claude.ai, gemini, perplexity, copilot, grok, meta.ai, duck.ai, unless `utm_medium` looks paid.

The click event is only sent when the computed source differs from the one already in `IR_<campaignId>` [C, module `8898`]. Search-engine referrers also yield `searchtxt` from `q`, `p`, `query` and so on [C, module `8898`].

Why it matters: impact sees the brand's own channels touching the visitor after a partner click. Whether a channel touch actually removes partner credit depends on the program's crediting settings [U].

### 1.6 Network calls

URL shape: `https://<td>/<code>/<ids...>` where `<code>` is chosen by event type and transport [C, modules `5016` `It`, `1374`]:

| Event | Code by transport (beacon / xhr / image / iframe) | Path ids |
|---|---|---|
| Partner or direct click (`identify`) | `bc` / `xc` / `pc` / `ifc` | `sourceId/adId/campaignId` |
| Channel click | `bch` / `xch` / `pch` / `ifch` | same |
| `identifyUser` | `cur` / `xur` / `ur` / `iur` | `campaignId` |
| `trackConversion`, `secureConversion` | `bconv` / `xconv` / `jconv` / `jifconv` | `actionTrackerId/campaignId` |
| `track` (custom event) | `evb` / `evx` / `evp` / `evi` | `sourceId/campaignId` |
| `trackCart` | `ceb` / `cex` / `ce` / `ce` | `actionTrackerId/campaignId` |
| `consent` | `bcc` / `xcc` / `pcc` / `pcc` | `campaignId` |

Observed on a plain homepage visit: `POST https://ulta.ztk5.net/xc/123240/174717/3037`, i.e. a direct-new-session "click" (source `123240`), ad `174717`, program `3037`. Body fields: `custid`, `_ir`, `landurl`, `owf` [C, REA capture]. The site passed an anonymous UUID as `custid`, which shows brands do send non-login ids there [C].

Common fields on every event [C, modules `8175`, `8281`]:
- `clickid` from `IR_<campaignId>`.
- `irgclid` when configured.
- `consentStatus`.
- `_ir` = `version|visitorId|sessionStart|build`.
- Partner passthrough `ccid`, `sowid`, `taskid`, `postid` from the landing URL (creator platform ids) [C, module `8281`].

Transports: XHR sends with `withCredentials=true`, so cookies on the tracking domain also travel [C, module `6715`]. Fallback order is xhr, then beacon, then image [C, module `1374`]. Payloads are form-encoded; some calls send a base64 JSON blob `b` with a timestamp [C, module `8259`, `Cn`].

Server responses can carry `fpc` (a first-party visitor id the tag then writes to `IR_PI`) and `tps`, a list of partner postbacks. The tag fires `tps` as image or iframe pixels, or writes HTML into a hidden iframe named `impactPostbackFrame<n>` [C, module `5277`]. That is how a partner's own pixel can fire on the brand's confirmation page.

### 1.7 First party vs third party

- Brand-domain cookies (`IR_PI`, `IR_<cid>`) are first party, written by JavaScript, and survive ITP's third-party block. ITP caps script-written cookies to 7 days in Safari, so the 365-day `IR_PI` is shorter there [U, browser behaviour, not in impact docs].
- The tracking domain here is `ulta.ztk5.net`, which is not on `ulta.com`. Its cookies are third party to the brand page [C, config]. impact's docs say a tracking domain on the brand's own domain (e.g. `goto.example.com`) avoids ITP problems [C, [ITP compliance](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/set-up-tracking/determine-your-programs-itp-compliance)].
- So the design is belt and braces: the server issues a visitor id, the tag pins it in a first-party cookie, and every event carries it in `_ir` whether or not third-party cookies work.

### 1.8 Identity: customer id and hashed email

- `identify({customerId, customerEmail, customProfileId})` [C, docs and module `8898`]. `customProfileId` must be 7 or more characters, 3 or more distinct, no spaces, not "undefined", "unknown" or "null" [C, [UTT functions](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/javascript-tag-tracking/tracking-with-utt-javascript-functions)].
- Email handling, in the tag [C, module `8259`]: fields `customerEmail`, `email`, `custemail`, `customerEmailSha256` are lowercased and trimmed. A plain email is hashed twice: SHA-1 into `custemail` (module `378`, SHA-1 constants) and SHA-256 into `customerEmailSha256` (module `9560`). A 64-hex value is taken as an existing SHA-256. The raw email never leaves the page.
- `identifyUser` sends `custid`, `custemail`, `customerEmailSha256`, `customProfileId` with the stored click id to `/<code>/<campaignId>`. It refuses to resend an identical payload on the same page (`identify already fired with same data payload`) and flags `missingIdentifyInfo` when no identifier is present [C, module `1142`].
- So the tie between visitor and customer is made on impact's server: click id + visitor id + customer id + email hashes arrive together, and later conversions from any device that carry the same customer id or hash can be joined back [U for the server join; the client half is C].

### 1.9 Consent

- Commands: `ire('consent', 'DEFAULT' | 'UPDATE', {tracking: 'GRANTED' | 'DENIED'})` [C, modules `8904`, `6414`, `753`]. `DEFAULT` + `DENIED` becomes state `INITIATED`. There is also a `LOYALTY` state.
- If the page runs an IAB TCF CMP (`__tcfapi`), the tag listens for `tcloaded` / `useractioncomplete` and treats consent as granted only when vendor 721 and purpose 1 are both consented. Non-GDPR TCF results count as granted [C, module `7102`].
- While consent is unknown, `trackConversion`-style sends and `generateClickId` are queued, not dropped [C, modules `8281`, `2800`].
- On `DENIED` the tag deletes `IR_PI` and every `IR_<campaignId>` cookie at every domain level, and stops writing cookies [C, module `5423`, `z34`].
- Denied or initiated consent events go to `p.impct.site`, a separate host, instead of the brand tracking domain [C, module `8956`].
- Loyalty override: a landing URL with `im_rewards=1` and a click id records a loyalty consent in localStorage for 30 days and sets state `LOYALTY`, which re-enables tracking [C, modules `2837`, `8956`]. Loyalty members have agreed to tracking through the rewards terms [U, purpose inferred].
- The API side has a `TrackingConsent` boolean on conversions, reporting only [C, [field reference](https://integrations.impact.com/brand-api-reference/brand-api-reference-v12/reference/action-and-conversion-field-references)].

### 1.10 Quality and bot hooks in the tag

- `trackQuality` loads `fqtag.com/implement.js` (Forensiq, now Protect) with `org`, `rt` (click or action), `p` source id, `sl` score, `rd` page, `rf` referrer, `cmp`, `s` session [C, module `5553`]. `identify` and `trackConversion` call it when the program has `fq` set [C, modules `8898`, `2726`].
- `chatbotDetection` matches the user agent against AI crawlers and agents (GPTBot, ClaudeBot, Claude-User, PerplexityBot, Grok, Bytespider and others) and logs a `chatbot` event to `d.impct.site/d` with page and referral data [C, modules `4528`, `8546`].
- `timingMetrics` reports navigation timing to the same host, throttled through `impact-tmlr` [C, module `5503`].

---

## 2. Server-to-server API

- Endpoint: `POST https://api.impact.com/Advertisers/<AccountSID>/Conversions`, form-encoded, HTTP Basic with AccountSID and AuthToken. Success returns `Status: QUEUED` and a `QueuedUri` to poll [C, search summary of [submit a conversion](https://integrations.impact.com/impact-brand/reference/submit-a-conversion); auth confirmed on [reverse an action](https://integrations.impact.com/impact-brand/reference/reverse-an-action)].
- Required: `CampaignId` (always), `EventDate` (ISO 8601; `NOW` only as a last resort because it records processing time), `ActionTrackerId` or `EventTypeCode`, and at least one attribution key [C, [field reference](https://integrations.impact.com/brand-api-reference/brand-api-reference-v12/reference/action-and-conversion-field-references)].
- Attribution keys: `ClickId` (string 64, not unique to one click), `CustomerId` (string 255, non-identifying, "plain-text email addresses are not permitted"), `OrderPromoCode` (string 255, attributes only if assigned to a partner), `UniqueUrl`, mobile ids [C, same].
- Chained events: the child event must reuse the parent's `CustomerId` [C, same]. This is how a lead becomes a sale without a new click.
- Order fields: `OrderId` (64), `Amount` (pre-tax, pre-shipping, post-discount), `OrderDiscount`, `OrderSubtotal`, `CurrencyCode` (defaults to account currency), `CustomerStatus` (30), `IpAddress`, `PropertyId`, `TrackingConsent` [C, same].
- Items: indexed `ItemSku1`, `ItemSubTotal1`, `ItemQuantity1`, `ItemCategory1`... Do not send `Amount` with item fields [C, search summary of [API implementation](https://integrations.impact.com/integration-guides/for-brands/tracking-integrations/api-online-sale/implementation)].
- Browser equivalents (module `6312`): `orderId`→`oid`, `customerStatus`→`cs`, `orderPromoCode`→`pmoc`, `currencyCode`→`currcd`, `orderSubTotalPostDiscount`→`amount`, items→`sku1`, `amt1`, `qty1`, `cat1`, `p1` (item promo code), plus 25 custom `money`, `numeric`, `date`, `text` slots each [C].
- `secureConversion(actionTrackerId, edata, iv, opts)` posts an encrypted order blob plus IV instead of readable fields [C, module `6624`]. Presumably the brand's server encrypts the order so the browser cannot tamper with amounts [U].
- Dedupe: `OrderId` per action tracker; `ActionId` recommended "when the deduplication window is short" [C, field reference]. Exact dedupe window length is [U].
- Retries: impact recommends an "intelligent retry policy" [C, search summary]. No idempotency header is documented [U].

## 3. Action lifecycle and locking

- States: `PENDING`, `APPROVED`, `REVERSED`. There is no `LOCKED` state value; locking is a date [C, [Actions v12](https://integrations.impact.com/brand-api-reference/brand-api-reference-v12/reference/actions/actions)].
- Dates on each action: `CreationDate`, `EventDate`, `ReferringDate` (winning click time), `LockingDate` (after which no edits; Pending becomes Approved), `ClearedDate` (paid) [C, same].
- Money on each action: `Amount`, `IntendedAmount`, `DeltaAmount`, `Payout`, `IntendedPayout`, `DeltaPayout`, `ClientCost` (payout plus fees) [C, same]. Intended vs current vs delta is the audit trail in the row itself.
- `ReferringType` names how the click was matched, e.g. `CLICK_COOKIE`, `CLICK_FINGERPRINT` [C, same]. So impact does use fingerprint matching as an attribution fallback. How the fingerprint is built is [U].
- Reverse: `DELETE /Advertisers/{AccountSID}/Actions` with `ActionId` or `ActionTrackerId`+`OrderId`, and a required `DispositionCode`. Pending payouts are cancelled; the response is queued [C, [reverse an action](https://integrations.impact.com/impact-brand/reference/reverse-an-action)].
- Modify: update endpoint, default reason `ORDER_UPDATE`; setting `Amount=0` also reverses, but the reverse endpoint is preferred. Item edits always use `ORDER_UPDATE` [C, search summary of [update an action](https://integrations.impact.com/impact-brand/reference/update-an-action)].
- Reason codes: `ORDER_UPDATE`, `ITEM_RETURNED`, `CONS_FRAUD`, `CONS_ERROR`, `ORDER_ERROR`, `PUB_ACT_DISPUTE`, `ADV_ACT_DISPUTE`, `NOT_COMPLIANCE_TERMS`, `ITEM_OUT_OF_STOCK`, `TEST_ACTION`, `PARTNER_NOT_ACTIVE`, `CREDITED_DIFFERENT_MP`, `OTHER`. `RESET` undoes a modification before lock. Cap of 1,000 modifications per action [C, search summary of [batch reference](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/submit-and-modify-conversion-data/batch-modify-conversion-data/batch-modifications-and-reversals-reference)].
- Pay-per-task amounts cannot be edited, only reversed in full [C, reverse page].
- Contract versioning: the contract live on the action date sets the window and payout. Past actions keep the old terms "even if the contract has since been updated" [C, [referral window](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/contracts-and-template-terms/referral-window-explained)]. Term changes carry a Change Notice Period in days, and new terms either Replace contracts or are Proposed for partner approval [C, [create template terms](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/contracts-and-template-terms/template-terms/create-template-terms)].
- Payout terms: a template term holds Default Payout, payout groups (one applies per action, most specific first), referral window, action locking, credit policy and Payout Scheduling (days after lock until payment) [C, same and [customer status mapping](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/set-up-tracking/configure-customer-status-mapping)].

## 4. Identity and cross-device

- Browser: visitor id in `IR_PI`, click id in `IR_<cid>`, customer id and two email hashes sent by `identifyUser` alongside both [C, section 1.8].
- Server: `CustomerId` and hashed email on conversions are attribution keys in their own right [C, field reference]. A purchase on a phone with no cookie can therefore credit a click from a laptop when both events carry the same customer id [U for exact join rules; impact's docs describe the purpose, not the algorithm].
- impact HMACs every identifier and stores only the HMAC (from `networks.md`, [C]).
- `CustomerStatus` (`New`, `Existing`, and a `Re-Engaged` report category) is supplied by the brand. impact says it "does not have any way" to tell new from existing customers itself [C, [customer status mapping](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/set-up-tracking/configure-customer-status-mapping)].

## 5. Promo codes

- A tracking promo code is assigned to exactly one partner when created [C, [promo codes FAQ](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/promo-codes/promo-codes-faq)].
- Credit policies: Always Credit, Credit If Involved, Credit If Winner. Under Always Credit the partner's clicks stop being tracked and show as zero [C, FAQ and search summary]. Exact behaviour of the other two is [U] from public pages.
- Match types: exact (case-insensitive) or regex (case-sensitive), e.g. `^(SUMMER).*` [C, FAQ].
- Collisions: credit groups beat promo codes, except when both contracts are Preferred, then the code wins [C, FAQ].
- Leaked codes: a code used by a partner it is not assigned to is flagged invalid and reversed, so nobody is paid [C, FAQ]. Expired-contract codes stay assigned and land in the Invalid Conversions Report [C, FAQ].
- Promo Code Monitoring scans the web for assigned codes and raises violations automatically [C, search summary].
- Item-level promo codes exist in the tag (`p1`, `pd1`) next to order-level `pmoc` [C, module `6312`].

## 6. Fraud and quality

- Click risk filter with three signals: data-center IP, HTTP request anomaly, known proxy [C, [filter high risk traffic](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/protect-and-monitor-your-performance-program/event-risk/filter-high-risk-traffic)].
- Three levels:
  - Relaxed: analysed, no action.
  - Moderate (recommended): removed from reports and CPC, still attributes, actions reviewable before payout.
  - Strict: cannot attribute at all; support must enable it.
- Proxy-flagged events "should be carefully reviewed before approving payouts" [C, same]. No numeric thresholds are published [C, same].
- Forensiq (Protect) runs in the browser via `trackQuality` and scores clicks and actions per session [C, module `5553`]. It uses the IAB spiders and bots list plus its own crawler list [C, search summary of [IVT article](https://help.impact.com/en/support/solutions/articles/48001237009-dom-metrics-invalid-traffic-ivt-)].
- Site definition check refuses conversions fired from a host that is not the brand's (`verifySiteDefinitionMatch`) [C, module `9402`].
- AI-agent traffic is detected and logged separately [C, module `4528`].
- Gateway check catches landing pages that lost the click id [C, module `2614`].

---

## What we copy

Context: Node + Postgres, creators as partners, two conversion types (workshop sign-up, Stripe payment), 5% commission, 90-day window, 14-day hold.

1. **Command queue on the page.** Ship a 2 KB `cah('cmd', ...args)` stub that queues into `cah.q`, and a loader that replays it. Commands: `identify`, `trackSignup`, `consent`. Nothing else in v1.
2. **Our click redirect, our click id.** Creator links go to `go.<ourdomain>/c/<creatorId>/<linkId>`. We insert a `clicks` row (`click_id` = 128-bit random, base64url; `creator_id`, `link_id`, `ts`, `ip_hash`, `ua_hash`, `referrer_host`, `landing_url`) and redirect with `?cahid=<click_id>&cahgw=1`. The gateway flag lets the tag report a stripped click id, as `irgwc` does.
3. **Two cookies, first party, on our root domain.** `cah_vid` = server-issued visitor UUID, 365 days, refreshed from the server daily. `cah_src` = `clickId|creatorId|ts`, written only when a new click arrives. Set both from the server with `Set-Cookie` (HttpOnly, Secure, SameSite=Lax) on the landing response, so Safari's 7-day cap on script cookies does not apply. Use the `IR_gbd` probe only if we ever need a script-set fallback.
4. **The window lives in Postgres, not in the cookie.** Attribution query: latest non-expired click for this visitor or customer where `now() - clicks.ts <= contract.window_days` (90). Cookie lifetime is a convenience, never the rule.
5. **identify ties visitor to customer.** On workshop sign-up and on Stripe checkout session creation, call `POST /t/identify` with `cah_vid`, current click id, our internal `customer_id`, and `email_sha256` (lowercase, trim, SHA-256 in the browser or server). Store in `identity_links(visitor_id, customer_id, email_hmac, click_id, ts)`. Re-HMAC the hash with our key before storage.
6. **Stripe is the conversion source of truth.** Put `click_id`, `visitor_id`, `customer_id` into Checkout Session `metadata`. The `checkout.session.completed` and `invoice.paid` webhooks create the conversion server side. The browser never reports a payment amount (the reason `secureConversion` exists).
7. **Conversion row mirrors impact's Action.** `conversions(id, event_type, order_id, customer_id, creator_id, click_id, referring_type, referring_ts, event_ts, amount_cents, intended_amount_cents, payout_cents, intended_payout_cents, currency, customer_status, promo_code, contract_version_id, state, locking_date, cleared_at)`. Unique on `(event_type, order_id)` where `order_id` is the Stripe PaymentIntent or invoice id. A replay returns the existing row.
8. **Record how we matched.** `referring_type` in (`CLICK_COOKIE`, `CLICK_ID_METADATA`, `CUSTOMER_ID`, `EMAIL_HASH`, `PROMO_CODE`). This is impact's `ReferringType` and makes disputes answerable.
9. **Chained events reuse the customer.** A workshop sign-up is the parent; the later Stripe payment inherits its creator through `customer_id` if it lands inside 90 days of the original click. No second click needed.
10. **States and dates.** `pending` on creation, `locking_date = event_ts + 14 days`, then a nightly job moves pending to `approved` and freezes it. `cleared_at` set when the payout run pays it. Approving early does not move the lock date.
11. **Reversals by reason code.** Stripe `charge.refunded` or `charge.dispute.created` before lock sets `state = reversed`, `payout_cents = 0`, reason `ITEM_RETURNED` or `CONS_FRAUD`. Partial refunds write a modification with reason `ORDER_UPDATE` and new amount; payout recomputes at 5%. After lock, a refund becomes a negative adjustment on the creator's next statement.
12. **Modifications as an append-only table.** `conversion_changes(conversion_id, field, old, new, reason_code, actor, source, ts)`. Keep impact's reason list minus the ones we do not need: `ORDER_UPDATE`, `ITEM_RETURNED`, `CONS_FRAUD`, `CONS_ERROR`, `ORDER_ERROR`, `CREATOR_DISPUTE`, `NOT_COMPLIANCE_TERMS`, `TEST_ACTION`, `CREATOR_NOT_ACTIVE`, `OTHER`, plus `RESET`. Cap and alert on modification count.
13. **Contract versions pinned per conversion.** `contracts(id, creator_id, version, commission_bps = 500, window_days = 90, hold_days = 14, effective_from, notice_days)`. The conversion stores `contract_version_id` from the version live at `event_ts`. Changes never rewrite history.
14. **Customer status from our own data.** We know whether a Stripe customer has paid before, so we set `customer_status` (`new`, `existing`) ourselves. Unlike impact, we do not need the brand to send it. Keep the column so a future payout group can pay new customers differently.
15. **Promo codes as an attribution key.** `promo_codes(code, creator_id, match_type exact|prefix, policy)`. Read the code from the Stripe discount on the session. Exact match is case-insensitive. A code used by a creator it is not assigned to is recorded but not paid (`NOT_COMPLIANCE_TERMS`). Default policy: credit the code owner only if no other creator has a later click (impact's "Credit If Winner" idea).
16. **Visit classification, lightweight.** On landing without `cahid`, classify the visit as direct, referral, paid search (`gclid`, `msclkid`), paid social (`fbclid`, `ttclid`), email, or AI assistant (chatgpt.com, claude.ai, perplexity.ai and similar), using impact's rule shape: rules as JSON data, AND within a rule, OR across rules. Log it. Use it for reporting first; decide later whether a paid touch should break a creator's credit.
17. **Consent gate.** `cah('consent','default',{tracking:'denied'})` queues identify and blocks cookie writes. `granted` flushes the queue. `denied` deletes `cah_vid` and `cah_src`. The click row from the redirect still exists, keyed only by the opaque click id.
18. **Click quality checks without a vendor.** Flag clicks from data-center ASNs and known proxies, headless or bot user agents, and AI crawler user agents (reuse impact's `z5g` list as a starting point). Flagged clicks stay in the table, are excluded from creator stats, and any conversion they attribute goes to `hold` for review. This mirrors impact's Moderate level.
19. **Site check.** The identify and sign-up endpoints reject calls whose `Origin` is not on our allowlist, as `verifySiteDefinitionMatch` does.
20. **Rejected and reversed rows stay visible.** Reports show them with their reason; totals and creator earnings exclude them.

## What we deliberately don't copy

1. **Fingerprint attribution (`CLICK_FINGERPRINT`).** We attribute on click id, customer id, email hash or promo code only. Fingerprints are fraud signals, never credit.
2. **Third-party tracking domain.** No `brand.ztk5.net` equivalent. Everything runs on our own domain.
3. **Client-side conversion amounts.** No `trackConversion` with an amount from the page. Stripe webhooks are the only money source.
4. **Partner postback injection (`tps`, `impactPostbackFrame`).** We will not run creator-supplied pixels or HTML on our checkout pages.
5. **Iframe and image pixel transports.** Server-set cookies plus `fetch` with `keepalive` are enough.
6. **SHA-1 email hashes.** SHA-256 only, then HMAC with our key.
7. **Client-made click ids (`generateClickId`).** Every click id comes from our redirect. A visit without one is not a creator click.
8. **Cross-monetization, loyalty override, SaaSquatch and Forensiq loaders.** Out of scope and each adds third-party code to our pages.
9. **Rival-network link detection (`z1q`, `z1r`).** We are not a network competing for last click with other networks.
10. **Per-account generated tag files.** One static script for all of our pages, config fetched from our API, so a rule change is a database row, not a rebuild.
11. **Queued async conversion submission.** impact returns `QUEUED` and a poll URI because it serves thousands of brands. We write the conversion in the webhook transaction and return its id.
12. **1,000-modification budget.** A creator conversion should change a handful of times at most. We cap far lower and alert.

---

## Sources

UTT capture (REA)
- Script `https://d.impactradius-event.com/A119822-1eb0-43de-95fe-3053aaab3d711.js`, build `80d9e068`, version 3.9.0, loaded from `https://www.ulta.com/`.
- Observed call `POST https://ulta.ztk5.net/xc/123240/174717/3037` and cookie `IR_3037` on `.ulta.com`.

impact.com docs
- [UTT JavaScript functions](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/javascript-tag-tracking/tracking-with-utt-javascript-functions)
- [UTT version 3 explained](https://help.impact.com/other/reference-documentation/utt-version-3-explained)
- [ITP compliance](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/set-up-tracking/determine-your-programs-itp-compliance)
- [Action and conversion field references (v12)](https://integrations.impact.com/brand-api-reference/brand-api-reference-v12/reference/action-and-conversion-field-references)
- [API tracking integration](https://integrations.impact.com/impact-brand/docs/api-tracking-integration)
- [Submit a conversion](https://integrations.impact.com/impact-brand/reference/submit-a-conversion)
- [API online sale implementation](https://integrations.impact.com/integration-guides/for-brands/tracking-integrations/api-online-sale/implementation)
- [Actions (v12)](https://integrations.impact.com/brand-api-reference/brand-api-reference-v12/reference/actions/actions)
- [Reverse an action](https://integrations.impact.com/impact-brand/reference/reverse-an-action)
- [Update an action](https://integrations.impact.com/impact-brand/reference/update-an-action)
- [Batch modifications and reversals reference](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/submit-and-modify-conversion-data/batch-modify-conversion-data/batch-modifications-and-reversals-reference)
- [Referral window explained](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/contracts-and-template-terms/referral-window-explained)
- [Create template terms](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/contracts-and-template-terms/template-terms/create-template-terms)
- [Configure customer status mapping](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/tracking/set-up-tracking/configure-customer-status-mapping)
- [Promo codes FAQ](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/promo-codes/promo-codes-faq)
- [Filter high risk traffic](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/protect-and-monitor-your-performance-program/event-risk/filter-high-risk-traffic)
- [DOM metrics, invalid traffic](https://help.impact.com/en/support/solutions/articles/48001237009-dom-metrics-invalid-traffic-ivt-)
