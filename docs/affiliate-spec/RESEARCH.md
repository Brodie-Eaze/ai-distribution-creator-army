# Affiliate and creator platforms: how they do it

Research date 13 to 14 Dec 2026. Public docs, help centres, API references and two public tracking scripts. Nothing was signed up for, no credentials were entered and no files were downloaded. GoHighLevel was read through the GHL MCP with GET calls only. Nothing in GHL was created, changed, sent or triggered.

Wording is summarised. Where a fact could not be confirmed on a primary page it is marked unverified. Some help centres (ATO, ACCC, PartnerStack support) refused automated fetches, so those facts rest on search result text and are marked (snippet).

The build spec that uses this research is [SPEC.md](SPEC.md).

## Contents

1. Onboarding a newly approved creator
2. Welcome and onboarding emails
3. The creator agreement
4. Affiliate links
5. Tracking and attribution
6. Workshop date changes in real time
7. Admin link control
8. What we found in the owner's GoHighLevel account
9. What Creator Army already does

---

## 1. Onboarding a newly approved creator

| Platform | Order of steps | What gates links or payouts | Reminders | Source |
|---|---|---|---|---|
| Dub Partners | Apply with an email. Unverified tab until they create a partner account with that email, then Pending. Approve manually, in bulk, or auto-approve per group. Risk-flagged applications are never auto-approved. Plain-language screening can auto-reject but never auto-approve. Rejection reason is shared and reapply is blocked for 30 days by default. | Payouts need Stripe Express or a verified USDC wallet, plus a tax form. Dub may hold payouts until tax forms arrive. | Owner can remind an unverified applicant once every 24 hours. | [program applications](https://dub.co/help/article/program-applications), [partner terms](https://dub.co/legal/partners), [receiving payouts](https://dub.co/help/article/receiving-payouts) (snippet) |
| PartnerStack | Network application, then program application, then link once both are approved. Pending partners see only Messages. A worked example (Monday.com) goes: apply, review and tier, two invite emails, onboarding page with video, kickoff call, academy, brand assets. | Program tabs stay locked while pending. | Action emails for first click, first signup, first paid account, and 7 and 14 day check-ins. | [network](https://support.partnerstack.com/hc/en-us/articles/20574018677395) (snippet), [applications](https://support.partnerstack.com/hc/en-us/articles/360009224813) (snippet), [onboarding play](https://partnerstack.com/resources/partner-playbook/plays/onboarding-and-activating-referrals-for-a-partner-program), [emails](https://support.partnerstack.com/hc/en-us/articles/360009053554) (snippet) |
| Tapfiliate | Account, terms checkbox (only if terms are set), profile, address, how they will promote, payout method. Manual approval by default with a Pending folder. | Google sign-up skips the terms checkbox. We should not copy that gap. | Not stated | [sign-up and onboarding](https://support.tapfiliate.com/en/articles/13399159-affiliate-sign-up-and-onboarding), [approving](https://support.tapfiliate.com/en/articles/3560820-approving-or-disapproving-your-affiliates) |
| GoHighLevel Affiliate Manager | Accept commission terms (an uploaded PDF up to 5 MB), upload W-9 or W-8, add payout method. | Nothing blocks automatically. Admins see a Compliance column and a "Compliance pending" card. Affiliates see banners. | Banners only. Welcome email is built by the owner from the "Affiliate Enrolled In Campaign" workflow trigger. | [consent, tax, payout](https://help.gohighlevel.com/support/solutions/articles/155000009781-setting-up-affiliate-consent-tax-forms-and-payout-details), [payouts](https://help.gohighlevel.com/support/solutions/articles/48001208136-affiliate-payouts-where-how-when-can-i-get-paid-) (snippet) |
| Rewardful | On first login: two-step verification, payout method, tax or identity documents if asked, confirm payout details. | Payout setup before first payout. | Recommends two emails: an intro once setup is done, and a reminder a few days before the first payout. | [managed payouts](https://help.rewardful.com/en/articles/11930692-help-your-affiliates-get-started-with-managed-payouts) |
| impact.com | First login to a brand requires banking details from a yellow notice bar. | Payouts held until a tax form is approved. | Email plus dashboard banner when payment requirements are unmet. | [set up payments](https://creatorsupport.freshdesk.com/support/solutions/articles/155000003013-set-up-your-payments) (snippet), [tax documents](https://help.impact.com/partner/what-would-you-like-to-learn-about/platform-features/finance/finance-documents/electronic-tax-documents-for-partners-explained) (snippet) |
| FirstPromoter | Payouts through Stripe's own onboarding. | Two-factor auth required before payouts. | Inactivity email exists (see section 2). | [how payouts work](https://help.firstpromoter.com/en/articles/9019492-how-payouts-work-in-firstpromoter) (snippet) |
| Refersion | Marketplace approval can take up to 14 business days. Enrolment by checkbox or button. | Each merchant sets its own payment rules. | Not stated | [signing up with merchants](https://support.refersion.com/en/articles/4704057-signing-up-with-merchants) (snippet) |
| Post Affiliate Pro | Terms acceptance is a tracked event: the merchant gets an "Affiliate Accepted Terms" notification. | Not stated | Inactivity warning email | [email templates](https://www.postaffiliatepro.com/features/email-templates-notifications/) |
| UpPromote, GoAffPro, Tolt | Onboarding order unverified. UpPromote has a "setting reminder" email. GoAffPro sends a welcome email on approval. | | | [UpPromote emails](https://docs.uppromote.com/outreach/affiliate-communication/email), [GoAffPro welcome](https://docs.goaffpro.com/affiliate-email/setup-welcome-email) |

#### Pattern to copy

Manual approval with a reason on decline (Dub). Agreement acceptance is a hard gate with no sign-in shortcut around it (the Tapfiliate gap). Links are created at approval but stay locked until the agreement and rules check are done. Payout and tax details are required before the first payout, not before links (Rewardful, impact.com), so a creator can start posting on day one. The admin list shows a compliance or onboarding status per creator (GHL, impact.com). The creator sees a checklist and a banner. Reminder emails go only for steps still open, and stop when they are done.

---

## 2. Welcome and onboarding emails

| Platform | Default emails | Merge tags | Branding | Source |
|---|---|---|---|---|
| Tolt | Welcome, first referral, new referral, paid, invitation, approved, declined. Invitation, approved and declined cannot be switched off. | "Dynamic tags", partner name confirmed | Subject, body and button editable, test send, own sending domain by DNS | [notifications](https://help.tolt.com/en/articles/11059651-how-to-manage-automated-email-notifications-for-partners), [own domain](https://help.tolt.com/en/articles/6926793-how-to-send-emails-from-your-own-domain) |
| FirstPromoter | Promoter accepted (with optional delay), rejected, pending, lead signup, reward created, payout completed, count reached, inactivity, recurring. Plus confirmation, password reset, verification code. | `{{promotion.referral_link}}`, `{{promoter_campaign.promo_code}}`, `{{promoter.name}}`, `{{promoter.balance}}`, `{{payout.amount}}`, `{{company.promoters_login}}`, `{{promoter_campaign.rejection_reason}}` | One template wraps every email. Editable from and reply-to. | [emails section](https://help.firstpromoter.com/en/articles/8974813-emails-section-in-firstpromoter) |
| Refersion | Eight: affiliate new, pending, denied. Conversion approved, pending, denied. Payment new, gift card. Each can be switched off. | Referral link and login link tags | Logo from settings, show or hide link and coupon, custom sender domain on the top plan | [templates](https://support.refersion.com/en/articles/4708315-how-to-customize-your-email-templates) |
| UpPromote | Pending, approved, denied affiliate. New coupon. New, approved, denied, paid referral. Setting reminder. | Not listed | Per-program templates, merchant email as sender | [email](https://docs.uppromote.com/outreach/affiliate-communication/email) |
| Post Affiliate Pro | Signup approved, pending, declined. Sale, commission status, refund or chargeback. Account status, inactivity warning. Payout processed, minimum payout reached. Optional reports. Merchant alerts for accepted terms and changed payout details. | `{$name}` style | Full HTML, plain text fallback | [email templates](https://www.postaffiliatepro.com/features/email-templates-notifications/) |
| Tapfiliate | Triggered on affiliate approved or disapproved, commission created or updated, payment created. Sample set: welcome, first conversion, payout, milestone, inactive reminder. | Link, coupon, conversion and commission tags | Not stated | [trigger emails](https://support.tapfiliate.com/en/articles/1353359-trigger-emails) |
| PartnerStack | Application submitted, declined, partner joined. First clicks, first signup, first paid account. 7 and 14 day check-ins. | unverified | unverified | [rules](https://support.partnerstack.com/hc/en-us/articles/360009053154) (snippet) |
| Dub | Approval notice, rejection with reason. Custom email campaigns need a verified email domain. | unverified | Own domain | [email campaigns](https://dub.co/help/article/email-campaigns) (snippet) |
| GHL Affiliate Manager | No built-in set found. The owner builds them in workflows. | | | [how it works](https://help.gohighlevel.com/support/solutions/articles/155000003637-how-does-the-affiliate-manager-work) |

#### Pattern to copy

One branded wrapper for every email (FirstPromoter). A fixed set of lifecycle emails tied to real events: received, approved, declined with reason, onboarding reminder, links live, first referral, commission created, commission payable, paid, reversed, agreement changed, inactive. Account emails (approved, declined, agreement changed, payout) cannot be switched off (Tolt). Every email can be test sent. Merge tags cover name, link, code, dashboard link, amount and rejection reason. Sending from the business's own domain. Nudges that are promotional carry the sender's identity and an unsubscribe for the Spam Act (section 3).

---

## 3. The creator agreement

What real programs put in their affiliate terms:

- Stripe ([affiliate terms](https://stripe.com/legal/affiliate-terms)): no bidding on its trade marks, with forfeit of at least 30 days of commission on breach. Email only to people who consented, with opt-out and physical address. Only codes issued through the program. No cookie stuffing. Disclosure near each sponsored link. Stripe can void, reduce or reverse commission and offset it against later payments. Terms can change at any time and continuing counts as acceptance (the weak version, not one to copy).
- Snov.io ([affiliate terms](https://snov.io/affiliate-terms)): tax, self-referral and own-company purchases earn nothing. Refunds and chargebacks come off the next payout. No brand PPC without permission. Disclosure required.
- Dub partner terms ([terms](https://dub.co/legal/partners)): commission only after the client's payment arrives. Holds for fraud or missing tax forms. Clawbacks offset against future commission, any remainder repayable within 30 days. No multiple accounts, no false claims, no taking payment directly from the client. 30 days' notice to end, or immediately on breach.
- Hold versus refund window: guidance is to hold commission at least as long as the refund window ([Reditus](https://getreditus.com/resources/glossary/commission-hold-period), snippet). A 14 day hold is safe only if refunds and chargebacks after day 14 are covered by a clawback clause.

Australian and US points the agreement has to cover:

- Disclosure. FTC Endorsement Guides (16 CFR 255, revised 2023) require disclosure of a material connection, and the advertiser can be liable too ([Federal Register](https://www.federalregister.gov/documents/2023/07/26/2023-14795/guides-concerning-the-use-of-endorsements-and-testimonials-in-advertising)). ACCC sweep released 7 Dec 2023 found 81% of 118 influencers raised concerns, mainly undisclosed brand relationships, and called out vague tags such as "sp", "collab" and "ambassador" ([ACCC](https://www.accc.gov.au/media-release/scrutiny-of-influencers-and-businesses-for-misleading-advertising-and-online-reviews-continues), snippet). A business was penalised for telling influencers not to disclose ([ACCC, PhotobookShop](https://www.accc.gov.au/media-release/photobookshop-pays-penalties-for-influencer-reviews), snippet). AANA Code of Ethics 2.7 requires advertising to be clearly distinguishable ([Ad Standards](https://adstandards.com.au/article/influencer-marketing-guide-disclosing-ad-content)). The text of the ACCC's 2024 influencer guidance is unverified.
- Earnings claims. Claims about future earnings from a business opportunity need reasonable grounds under the Australian Consumer Law, and the business carries the burden for future-matter claims ([ACCC](https://www.accc.gov.au/business/advertising-and-promotions/false-or-misleading-claims), snippet; [2012 FCA 534](https://www.judgments.fedcourt.gov.au/judgments/Judgments/fca/single/2012/2012fca0534)). NSW Fair Trading lists "guaranteed income with little effort" as a warning sign ([NSW](https://www.fairtrading.nsw.gov.au/trades-and-businesses/business-essentials/advertising-and-marketing-your-business/business-opportunity-advertisements)). Whether a $6,997 partner seat is a "business opportunity" for these rules is for the lawyer.
- Tax. No ABN quoted on a payment over $75 (excluding GST) generally means the payer withholds 47% ([ATO](https://www.ato.gov.au/businesses-and-organisations/hiring-and-paying-your-workers/payg-withholding/payments-you-need-to-withhold-from/withholding-from-suppliers/withholding-if-abn-not-provided), snippet). GST registration is required at $75,000 turnover ([ATO](https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/registering-for-gst), snippet). A recipient created tax invoice needs a written agreement and both parties registered for GST ([ATO](https://www.ato.gov.au/businesses-and-organisations/gst-excise-and-indirect-taxes/gst/tax-invoices), snippet). Whether commission is quoted including or excluding GST is a drafting choice, unverified as to common practice.
- Spam Act 2003. Commercial email and SMS need consent, sender identification and an unsubscribe honoured within 5 working days. The business that authorised a third party message must still be named ([ACMA](https://www.acma.gov.au/Industry/Marketers/Anti-Spam), snippet).
- Privacy Act 1988. Generally applies over $3M turnover, smaller businesses can opt in, reform is pending ([Linklaters](https://www.linklaters.com/insights/data-protected/data-protected---australia), snippet, may be dated).
- Contractor status. The Fair Work "whole of relationship" test applies from 26 Aug 2024 ([Fair Work](https://www.fairwork.gov.au/about-us/workplace-laws/legislation-changes/closing-loopholes/independent-contractor-changes), snippet).

#### Pattern to copy

The clause outline in SPEC.md section 6 combines Dub (clawback offset, 30 day repay, notice to end), Stripe (trade mark bidding ban, consented email only, code use), Snov.io (no self-referral), and the Australian points above. Every clause needs a lawyer's review before launch.

---

## 4. Affiliate links

| Platform | Link shape and param | Auto-created on approval | Vanity and sub-IDs | Code fallback | Source |
|---|---|---|---|---|---|
| Dub Partners | Short link `getacme.link/{partnerName}` or query param `acme.com?via={partnerName}` | Yes. Default links are set per group and created for every current and future partner. Editing the default destination updates every partner link. Deleting a default keeps existing partner links so stats and commission survive. | API `key` (custom slug), `keyLength` 3 to 190, `prefix`, `domain`. Partners make extra links within a link limit and allowed formats ("Any URL" on a domain or "Single URL"). Group UTM template with `{{PARTNER_NAME}}` and `{{PARTNER_LINK_KEY}}`. | Discount codes per partner (`discount_code.created` webhook) | [partner link settings](https://dub.co/help/article/partner-link-settings), [create link](https://dub.co/docs/api-reference/endpoint/create-a-link), [webhooks](https://dub.co/docs/webhooks/event-types) |
| Rewardful | `?via=token` | Yes, a token per affiliate | Extra links in the portal by Liquid variables. UTMs can be added. Custom token settable in code. REST endpoint creates links. | Stripe promotion codes assigned per affiliate. A sale credits the link or the code, never both. | [existing URLs](https://help.rewardful.com/en/articles/12856689-tracking-referred-visits-from-existing-affiliate-urls), [extra links](https://help.rewardful.com/en/articles/5343067-add-additional-links-to-the-affiliate-portal), [promotion codes](https://help.rewardful.com/en/articles/9336630-how-to-use-promotion-codes-for-referral-tracking) |
| FirstPromoter | `?fpr=joe13`. Also accepts `via`, `fp_ref`, `deal`, `ref`, `_from`, `_by`, `_go` | Yes | Promoter can rename their token into a vanity link, add named links to different pages, and give each a sub-ID (`fp_sid`). Reports by sub-ID. | Coupon tracking credits with no click | [tracking without fpr.js](https://docs.firstpromoter.com/guides/tracking-without-fprjs), [link tracking](https://firstpromoter.com/features/affiliate-link-tracking), [sub-IDs](https://help.firstpromoter.com/en/articles/8971361-how-to-use-sub-ids-in-firstpromoter) |
| Tolt | `ref`, `via` or `aff`, by program setting | Yes | unverified | Unique partner coupon codes track with no link | [Paddle Tolt guide](https://developer.paddle.com/integrations/tolt.md) |
| Tapfiliate | `?ref=` by default, `referral_code_param` renames it | Yes | unverified | Coupon linked to an affiliate beats the cookie | [JS tracking](https://developers.tapfiliate.com/tracking/javascript) |
| impact.com | Tracking links with `subId1`, `subId2`, `subId3`, `sharedId` (255 alphanumeric chars each) | Yes | Vanity links supported, same sub-IDs. Direct tracking by landing page params (`irmp` required). | Not checked | [sub-ID parameters](https://help.impact.com/partner/what-would-you-like-to-learn-about/platform-features/tracking/tracking-links/link-parameters/sub-id-and-shared-id-parameters-explained-for-partners), [direct tracking](https://help.impact.com/other/reference-documentation/direct-tracking-parameters) |
| PartnerStack | `ps_partner_key`, `ps_xid` (V2) | Yes | Up to 3 default links per group, 50 in total | Not checked | [PartnerStack.js](https://docs.partnerstack.com/docs/step-1-install-partnerstackjs), [links](https://support.partnerstack.com/hc/en-us/articles/360009180814) |
| GHL Affiliate Manager | `?am_id={{referral_id}}`. The key `am_id` is fixed per sub-account, only the value changes per affiliate. | Yes, per campaign on enrolment | No custom key per campaign (an open feature request) | Not checked | [how it works](https://help.gohighlevel.com/support/solutions/articles/155000003637-how-does-the-affiliate-manager-work), [feature request](https://ideas.gohighlevel.com/affiliate-manager/p/allow-custom-affiliate-tracking-url-keys-per-campaign-not-just-referral-id-token) |

Dub link features that matter for us: `rewrite` (cloaking), `geo` (country to URL map), `ios` and `android` URLs, `expiresAt` with `expiredUrl`, `password`, `testVariants` (2 to 4 URLs, 10 to 90% each), `tagIds`, `folderId`, `utm_*` ([create link](https://dub.co/docs/api-reference/endpoint/create-a-link)). QR codes and deep links exist as Dub help articles; their bodies were not read (unverified detail).

#### Pattern to copy

A default link per creator, created on approval from a program-level template (Dub). A readable vanity slug that the creator can change, with the old slug kept working (FirstPromoter lets promoters rename; we add the safety of keeping the old one, because posts cannot be edited). Extra links per platform and campaign, each with a free-text sub-ID (impact.com, FirstPromoter). A program-level UTM template with merge tags that cascades to every link (Dub). A creator code that works without a click, for the days between the workshop and a $6,997 purchase on another device (Rewardful, Tapfiliate, Tolt). A QR code per link.

---

## 5. Tracking and attribution

### 5.1 Public tracking scripts, inspected

Rewardful `rw.js` (fetched from `https://r.wdfl.co/rw.js`):

- Cookie `rewardful.referral`, path `/`, JSON value. `SameSite=None; Secure` on HTTPS, otherwise `Lax`.
- Cookie life is not hard coded. It comes from the API response's `expires` in days. An invalid cookie is deleted, and so is the cookie on any non-200 response.
- Reads `via` plus any names in `data-rewardful-params`.
- Calls `POST https://api.getrewardful.com/referrals/track` and `POST /referrals/{id}/convert`.
- Writes the referral id into Stripe: `client-reference-id` on buy buttons and pricing tables, `client_reference_id` appended to payment links, a hidden `referral` input on forms, plus `coupon` when one exists.
- `data-domains` lists other domains that get the referral param appended, which is how it crosses domains.

Dub `script.js` (fetched from `https://www.dubcdn.com/analytics/script.js`):

- Cookies `dub_id` (the click id) and `dub_partner_data` (partner name, image, discount). 90 days, `SameSite=Lax`, path `/`, domain is the host without `www.`.
- Last click overwrites `dub_id`. A first-click setting keeps the first value.
- Reads `via`. One `POST {apiHost}/track/click` per page load with `domain`, `key`, `url`, `referrer`.
- A `dub_id` query param is written straight to the cookie with no tracking call. This is how a server-side redirect hands its click id to the landing page.

### 5.2 Windows and models

| Platform | Cookie or id | Default window | Model | Source |
|---|---|---|---|---|
| Dub | `dub_id` | 90 days | Last click, first click optional | [attribution](https://dub.co/docs/concepts/attribution) |
| Rewardful | `rewardful.referral` | 60 days, per campaign | First touch is the default for new campaigns | [cookie validity](https://help.rewardful.com/en/articles/2155812-how-long-are-referral-cookies-valid) |
| FirstPromoter | `_fprom_tid`, `_fprom_ref` | unverified | First or last per campaign (secondary source) | [fpr.js](https://docs.firstpromoter.com/script-docs/fpr-js-docs) |
| Post Affiliate Pro | `PAPVisitorId`, also in localStorage | 60 days, per campaign | "Overwrite cookies" set globally, per campaign or per affiliate | [cookie settings](https://support.qualityunit.com/830633-Cookie-settings) |
| PartnerStack | `ps_xid`, `ps_partner_key` | 90 days | Last click | [S2S](https://docs.partnerstack.com/docs/getting-integrated-with-s2s) |
| Refersion | "Attribution Window" | 90 days | Last touch | [cookie days](https://support.refersion.com/commissions-and-offers/cookie-days) |
| Tolt | `tolt_data` | 30 days (secondary source) | unverified | [tolt.js](https://docs.tolt.com/javascript/overview) |

### 5.3 Lead and sale attribution

- Dub: `POST https://api.dub.co/track/lead` with `clickId`, `eventName`, `customerExternalId`. Dedupes on `customerExternalId` plus `eventName`, first event wins. `track.sale` takes `customerExternalId`, `amount` in cents, `paymentProcessor`, `invoiceId` for idempotency, and links to the earlier lead ([track lead](https://dub.co/docs/api-reference/endpoint/track-lead), [attribution](https://dub.co/docs/concepts/attribution)).
- Rewardful: Stripe `client_reference_id` on Checkout, or customer metadata `referral` ([server-side checkout](https://help.rewardful.com/en/articles/9014067-integration-using-stripe-server-side-checkout)).
- Tolt: `tolt_referral` in Stripe metadata. A checkout with no Stripe customer cannot be credited ([Stripe setup](https://help.tolt.io/en/articles/6843411-how-to-set-up-stripe-with-tolt)).
- FirstPromoter: `POST /api/v2/track/signup` with `email` or `uid`, `tid` (cookie value), and `ref_id` as a fallback when there is no click ([tracking without fpr.js](https://docs.firstpromoter.com/guides/tracking-without-fprjs)).
- Tapfiliate: `tap('customer', id)` records a lead. Later conversions with that customer id go to the same affiliate for life. `externalId` must be unique, so a reloaded thank-you page does not double count ([JS tracking](https://developers.tapfiliate.com/tracking/javascript)).
- GHL Affiliate Manager: a lead is credited when the contact completes a form, survey or calendar booking through the link. A later purchase credits the affiliate. Pay per lead and pay per sale, flat, percentage, recurring or tiered ([how it works](https://help.gohighlevel.com/support/solutions/articles/155000003637-how-does-the-affiliate-manager-work)).

### 5.4 Cross-device and cookie loss

- Every platform that sells to people who buy days later falls back to a code or a customer match. Refersion says link tracking only works on the same device and browser outside private mode, and its coupon and email methods ignore the window ([cookie days](https://support.refersion.com/commissions-and-offers/cookie-days)).
- Tapfiliate and Dub key every later sale to the customer id from the lead, so one lead feeds every future sale on any device.
- PartnerStack notes Safari caps the life of script-set cookies ([support](https://support.partnerstack.com/hc/en-us/articles/360019537774)). A cookie set by the server in a redirect response is the stronger option.

### 5.5 Repeat clicks, bots, self-referral, refunds

- Dub: counts only the first click per IP and user agent in a 1 hour window. Stopped counting bots such as Googlebot and Twitterbot ([dedupe](https://dub.co/changelog/deduplicate-clicks-tracking), [analytics](https://dub.co/blog/introducing-new-analytics)).
- Post Affiliate Pro: "recognise multiple repeating clicks from the same IP within N seconds", optionally checking the user agent too. Each detection can be "Decline" (kept but marked) or "Don't save". "Delete cookie after lead or sale" pays only the first sale after a click ([fraud protection](https://support.qualityunit.com/012297-Fraud-protection), [cookie settings](https://support.qualityunit.com/830633-Cookie-settings)).
- Dub risk rules: duplicate account, matching or similar customer email, self-referral, disposable email domain, shared payment card, banned referral source, paid traffic, network ban. Actions: resolve, ban, mark commission as fraud, ask for details. Optional auto-cancel of email-matched self-referrals ([fraud detection](https://dub.co/help/article/fraud-detection)).
- Tapfiliate: flags self-referral by comparing the customer to the affiliate's own details, shows device and referrer per conversion, and lets conversions stay pending ([fraud](https://support.tapfiliate.com/en/articles/5898063-how-does-tapfiliate-prevent-fraud)).
- Refunds: Rewardful deletes unpaid commission on a full refund and reduces it on a partial one ([refunds](https://www.rewardful.com/automated-refund-handling)). Dub sends a negative `commission.created` for a clawback. Tapfiliate leaves refunds to the owner.

### 5.6 Webhooks and postbacks

Dub's events: `partner.enrolled`, `program_application.created`, `partner.merged`, `lead.created`, `sale.created`, `commission.created`, `bounty.created`, `bounty.updated`, `discount_code.created`, `discount_code.deleted`, `message.received`, `link.created`, `link.updated`, `link.deleted`, `link.clicked` ([event types](https://dub.co/docs/webhooks/event-types)). PartnerStack's server-to-server conversion is `POST https://partnerlinks.io/conversion/xid` with the click id and a unique customer key ([conversions](https://docs.partnerstack.com/docs/step-3-tracking-conversions)). Payload shapes for other platforms are unverified.

### 5.7 Views, impressions and CPM

- Dub, Rewardful, FirstPromoter, Tolt, Tapfiliate, PartnerStack: no impression or CPM payout found. They count clicks.
- impact.com: click payouts (CPC V2 rules by browser, location, device). No impression payout type confirmed ([CPC V2](https://help.impact.com/brand/what-would-you-like-to-learn-about/platform-features/contracts-and-template-terms/template-terms/payout-adjustments/set-your-click-payout-rules-with-cpc-v2)).
- Post Affiliate Pro tracks banner impressions and supports CPM, counting repeats from the same visitor ([CPM](https://cdn.qualityunit.com/features/cpm-impression-tracking)).
- Content Rewards on Whop reads each post's public view count on a schedule, watches each clip for a tracking window (usually 30 days, sometimes 7), gives every submission a 0 to 100 bot score that pauses payout above a threshold, and has a person make the final call. Spikes with few likes or comments are suspicious ([view fraud](https://contentrewards.com/articles/clipping-view-fraud.md), [FAQ](https://contentrewards.com/faq), [Whop](https://docs.whop.com/manage-your-business/growth-marketing/content-rewards)). These are the operator's own claims.
- Platform APIs: Instagram deprecated `impressions`, `plays` and related metrics from 21 Apr 2025 in favour of `views`, with up to 48 hours of lag and an empty set (not 0) when data is missing ([changelog v22](https://developers.facebook.com/docs/graph-api/changelog/version22.0), [media insights](https://developers.facebook.com/docs/instagram-platform/reference/instagram-media/insights)). TikTok Display API `/v2/video/query/` at 600 requests a minute, `view_count` field confirmed for v1, v2 table unverified ([rate limit](https://developers.tiktok.com/docs/en/tiktok-api-v2-rate-limit)). YouTube `videos.list` with `part=statistics` returns `viewCount` at 1 quota unit a call ([quota](https://developers.google.com/youtube/v3/determine_quota_cost)).

#### Pattern to copy

Server-side redirect that logs the click, sets a first-party cookie, and also puts the click id on the destination URL (Dub's `dub_id` handoff), so the registration form reads it even if the cookie is lost. The registration becomes the lead, keyed to a contact (Dub, Tapfiliate). Sales attach to the contact's last valid click in the window; email match and creator code cover cross-device. Repeat clicks within an hour from the same IP and user agent are kept but not counted (Dub, Post Affiliate Pro "Decline"). Known crawlers and link preview fetchers are kept but not counted. Self-referral and disposable email flags hold the commission for review (Dub, Tapfiliate). Refunds reverse in proportion and paid commission becomes an amount owed back (Rewardful, Dub). Views come from official APIs as snapshots and are reported per creator, not paid, unless a content campaign pays them.

---

## 6. Workshop date changes in real time

### 6.1 GoHighLevel custom values

- Merge tag syntax `{{custom_values.key}}`, spaces inside the braces ignored. Work in conversations (SMS, email, DMs), workflows, websites and funnels, email campaigns and templates (body, subject, from name) and Social Planner ([merge fields](https://help.gohighlevel.com/support/solutions/articles/48001161575)).
- Changing a value updates it wherever it is used. GHL does not say whether already scheduled emails change. A sent email is fixed text (inference).
- API: `GET`, `POST`, `PUT`, `DELETE` on `/locations/{locationId}/customValues` ([API](https://marketplace.gohighlevel.com/docs/ghl/locations/get-custom-values)).
- GHL webinar funnels take a fixed date and time, time zone defaulting to America/New_York, with reminders at 24 hours, 1 hour and 10 minutes in the funnel's workflow. There is no native Zoom integration; you paste a link ([webinar funnels](https://help.gohighlevel.com/support/solutions/articles/155000004125)).
- "Set Event Start Date" workflow action can take a date from a contact field, and waits count from it ([event start date](https://help.gohighlevel.com/support/solutions/articles/155000003357-workflow-action-event-start-date)). Whether a custom value can be the source, and what happens to contacts already waiting when the date changes, is unverified.

### 6.2 Zoom

- Registrants are created with `POST /meetings/{id}/registrants` or `POST /webinars/{id}/registrants`, each returning a personal `join_url` ([Meetings API](https://developers.zoom.us/docs/api/meetings/)). The request bodies were not read on the page (unverified detail).
- Whether a `join_url` survives a `PATCH` to the start time is not stated by Zoom (unverified). It is tied to the registrant and meeting id, not the time (inference). WebinarJam documents that moving a session that has not started keeps links valid ([WebinarJam](https://support.webinarjam.com/en/articles/15370047-edit-or-reuse-a-webinar-schedule)). Test in a sandbox before launch.
- A PATCH to the time can email every registrant even with `registrants_confirmation_email=false`, per a Zoom product manager in 2019, with mixed reports since ([dev forum](https://devforum.zoom.us/t/updating-a-meeting-sends-emails-to-meeting-registrants/6365), [later thread](https://devforum.zoom.us/t/update-meeting-enable-send-reminder-email/53862)). Treat Zoom's own update email as something we cannot switch off.
- `registrants_confirmation_email` controls the email on registration. `registrants_email_notification` controls approve, deny and cancel emails ([dev forum](https://devforum.zoom.us/t/registrants-confirmation-email-vs-registrants-email-notification/12113.md)).
- Occurrence ids of recurring meetings can change after the series is edited ([dev forum](https://devforum.zoom.us/t/do-occurrence-ids-stay-the-same-after-updating-a-recurring-meeting/145615.md)). One meeting per workshop date avoids this.
- `meeting.updated` carries `object` and `old_object` with only the changed fields ([dev forum](https://devforum.zoom.us/t/getting-different-structure-of-zoom-event-type-meeting-updated/70543)).
- Participant report `GET /report/meetings/{id}/participants` pages with `page_size` and `next_page_token` (token lasts about 15 minutes). `registrant_id` is opt-in through `include_fields` ([dev forum](https://devforum.zoom.us/t/participant-reports-with-include-fields-registrant-id/42861)).
- Limits: per user per UTC day, 3 registration requests for the same registrant on the same meeting and 100 meeting or webinar create or update requests. Light endpoints run 4 a second on Free, 30 on Pro, 80 on Business and up ([rate limits](https://developers.zoom.us/docs/api/rate-limits/)). Do not retry a failed registration in a loop.

### 6.3 Calendar files

The same `UID` with a higher `SEQUENCE` replaces the earlier event, and `DTSTAMP` breaks ties. Send the update with `METHOD:REQUEST` ([RFC 5546](https://datatracker.ietf.org/doc/html/rfc5546.html), read through secondary summaries).

#### Pattern to copy

One workshop record holds the start time, time zone, Zoom id and an ICS sequence number. Every page, email and calendar link reads it at the moment it is shown or sent. Creator links carry only the creator, never the date, so they never change (GHL's `am_id` works the same way). Reminder send times are worked out when they fire. A reschedule is one change: PATCH Zoom once, bump the ICS sequence, cancel queued reminders and requeue them, send one "time changed" email, and log the change.

---

## 7. Admin link control

- Dub is the only platform with full link control in public docs. `PATCH https://api.dub.co/links/bulk` applies one change to up to 100 links by id. Domain and key cannot be changed in bulk. No webhooks fire on bulk edits. Editable: destination, geo, ios, android, archived, expiry and expired URL, password, cloaking, test variants, UTMs ([bulk update](https://dub.co/docs/api-reference/endpoint/bulk-update-links)). Group UTM templates and default destinations cascade to every partner link ([partner link settings](https://dub.co/help/article/partner-link-settings)). `link.created`, `link.updated`, `link.deleted` webhooks act as an audit feed. A per-link history screen and link health checks are unverified.
- Post Affiliate Pro: per-affiliate override of cookie overwrite, fraud actions per detection type ([cookie settings](https://support.qualityunit.com/830633-Cookie-settings)).
- Tapfiliate: affiliate can be marked Fraud (hidden from payouts) or disapproved into Archived and reapproved later ([fraud](https://support.tapfiliate.com/en/articles/5898063-how-does-tapfiliate-prevent-fraud)).
- Rewardful, FirstPromoter, Tolt, impact.com, PartnerStack, Refersion: link-level pause, geo rules and A/B are unverified.

#### Pattern to copy

Each link has a status (active, paused, archived), an optional destination override, an optional expiry with a fallback page, and device rules. A paused or archived link still logs the click and still sends the visitor somewhere useful, never a 404, so old posts do not die. Bulk actions on a filtered selection with a preview of how many links change. Template changes cascade, with the count shown before saving (Creator Army already does this for templates). Every change is written to a history log with who, when, before and after. A scheduled health check opens each destination and flags any that fail.

---

## 8. What we found in the owner's GoHighLevel account

Read with GET calls only on the AI Funding Solutions sub-account, 14 Dec 2026.

- Affiliate Manager: `list-campaigns` returned 0 campaigns. The Affiliate Manager is not in use, so there is nothing to migrate from it.
- Custom values for the workshop: the date is held in several separate values that each have to be edited by hand:
  - `masterclass_event_date__time` = `09-15-2026 04:00 PM`
  - `masterclass_event_date` = `September 13th`
  - `masterclass_event_time` = `4 PM PT | 7 PM ET`
  - `aifs_partner_workshop_date_month` = `09`, `aifs_partner_workshop_date_day` = `15`
  - `add_to_google_calendar_link`, `add_to_outlook_calendar_link`, `add_to_ical_link`: AddEvent URLs with the start and end written into the URL (`start=2026-09-15 19:00:00`, `timezone=America/New_York`) and the location set to `{{contact.webinar_join_link}}`
  - `masterclass_zoom_link` is empty
- The values disagree with each other (13th in one, 15th in the others), which is exactly the failure a single source of truth prevents.
- The per-person Zoom join link lives on the contact (`{{contact.webinar_join_link}}`), not in a custom value.
- Calendars: 43 calendars, all appointment calendars (round robin or personal) for demo, application, onboarding and support calls. None is a workshop or webinar calendar.
- No contact data was read.

---

## 9. What Creator Army already does

Read from the `wire-engines` branch.

- `/c/<code>` logs a click server-side (`store.click`), sets `ca_cid` (43 character id) and `ca_ref` cookies for 90 days, and 302s to a funnel, the GHL page with the code and click id, or `/w/<code>`. A `HEAD` request is redirected without logging. A `ca_preview` cookie skips logging.
- Every tracked visit becomes a `touches` row with GHL's attribution field names and session source rules (`backend/lib/tracking.js`).
- Attribution is last touch within 90 days (`rules.lastTouch`), commission 500 basis points of net, 14 day hold, proportional refund reversal, `clawback_owed` for refunds after payout (`backend/lib/rules.js`, migrations 001, 002, 007).
- `link_templates` and `link_overrides` give owner-defined link templates per workshop type, with per-creator parameter overrides, a disabled flag, a change preview with affected link counts, and a `config_changes` log.
- Custom values exist with `{{custom_values.key}}` tags, and computed values `next_session_date`, `next_session_time`, `next_session_timezone`, `next_session_starts_at` come from the next scheduled workshop and roll over on time (`backend/lib/custom-values.js`).
- Workshops create Zoom meetings or webinars, register people through the Zoom API with a personal join link, send reminders from `workshop_reminders`, and import attendance (`backend/lib/workshops.js`, `zoom.js`).
- Onboarding path: agreement, rules check (9 of 10 to pass, unlocks links), password, first link (`apps/creator-portal/backend/path-views.js`).
- Messages go through an outbox (`messages`) with idempotency keys, consent checks and quiet hours. Outbound webhooks exist (`webhook_endpoints`, `webhook_deliveries`).
- View counts come in through connectors for Instagram, TikTok, YouTube, Apify, manual and Claude MCP, stored as snapshots (`content_view_snapshots`), with `cpmEarned` for content campaigns.

Gaps against the patterns above, all covered in SPEC.md:

1. No bot or repeat-click filter on `/c/`.
2. Links do not carry the click id to our own workshop page, only to GHL.
3. No vanity slug separate from the code, no slug history, no sub-ID.
4. No creator code fallback at registration or checkout.
5. No link status (paused, archived), expiry or device rules on creator links, and no bulk actions or health check.
6. Agreement acceptance keeps only the latest version, with no history and no re-acceptance flow.
7. No onboarding reminders, profile or payout and tax steps in the path, and no onboarding status for the owner.
8. No fixed set of lifecycle emails with a branded wrapper.
9. Rescheduling a workshop does not bump a calendar sequence, cancel and requeue reminders, or send a change notice in one step.
10. No self-referral or disposable email flags on registrations and sales.
