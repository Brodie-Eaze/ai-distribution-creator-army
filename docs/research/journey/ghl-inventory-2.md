# GHL feature inventory 2: pipelines, payments, affiliates, memberships, communities

Research date 12 Dec 2026. Read only. Nothing in GHL was created, edited, sent or toggled.

Source tags:
- [api] read from the GHL MCP operation registry (operation schemas via describe_operation). No live records were pulled: every location this connection exposes is an AIFS partner or client sub-account, which is out of bounds for this research, so no execute_operation call was made.
- [docs] from GHL public help docs (help.gohighlevel.com) and the API reference (highlevel.stoplight.io), as known at research time.
- INFERRED: a reasoned guess, not confirmed by a source.
- No [ui] facts in this file: the logged-in Chrome walk was skipped for this area (see Gaps).

"Workshop fit" is one line on whether a creator-referral workshop business (creators refer people into a paid workshop, earn commission, buyers get onboarded into a programme) would use the feature.

---

## 1. Opportunities and pipelines

### 1.1 Pipelines and stages
- What it does: named sales pipelines, each an ordered list of stages. Opportunities move across stages on a Kanban board or list view. [docs]
- Key data: pipeline id, name, stages (id, name, position). Read via get-pipelines and get-pipeline. [api]
- Settings: stage order, whether a stage shows in the funnel and pie charts, pipeline visibility per user role. [docs]
- Connections: workflow triggers "Opportunity created", "Opportunity status changed", "Pipeline stage changed", "Stale opportunities"; workflow action "Create/Update opportunity" moves records between stages. Dashboard widgets read pipeline value and conversion. [docs]
- Workshop fit: yes. One pipeline for the buyer journey (registered, attended, booked call, paid seat, onboarded) and possibly one for creator recruitment.

### 1.2 Opportunity records
- What it does: one deal per contact per pipeline, with value, owner, status and source. [docs]
- Key data [api] (search-opportunity response): id, name, contactId, pipelineId, pipelineStageId, status (open, won, lost, abandoned), monetaryValue, assignedTo, followers, source, lostReasonId, customFields, notes, tasks, calendarEvents, createdAt, lastStageChangeAt, lastStatusChangeAt, lastActionDate.
- Forecast fields [api]: forecastProbability, effectiveProbability, forecastExpectedCloseDate, forecastOriginalCloseDate, forecastSlippageCount, forecastDaysSlipped, forecastLastSlippedAt. This is a deal forecasting layer: expected close date with slippage tracking.
- Filters [api]: by assignedTo, campaignId, contactId, country, date range, pipeline, stage, status, free text q; sort added or name; cursor pagination (startAfter, startAfterId). Advanced search (search-opportunities-advanced) takes a request body for compound filters.
- Workshop fit: yes. monetaryValue = seat price, source and campaignId = which creator or ad drove the deal.

### 1.3 Lost reasons
- What it does: a picklist of reasons a deal was lost; each lost opportunity carries lostReasonId. [api] get-lost-reason
- Workshop fit: yes, cheap to build and useful for "why didn't they buy" reporting.

### 1.4 Opportunity custom fields and custom objects
- What it does: custom fields scoped to the opportunity object (get-custom-fields-by-object-key) and fully custom objects with their own schema (get-object-by-location-id, get-object-schema-by-key). [api]
- Workshop fit: maybe. Custom fields on the deal (workshop date, cohort, referring creator) are useful. Custom objects only if creators need to be modelled as a separate entity, which our own database does anyway.

### 1.5 Opportunity followers, tasks, notes, owner round robin
- Followers list on each opportunity; tasks and notes are returned with the record when getTasks or getNotes is set. [api]
- Round robin owner assignment happens through the workflow "Assign to user" action rather than on the pipeline itself. [docs]
- Workshop fit: yes for owner and tasks (closers working booked calls). Followers optional.

---

## 2. Payments

### 2.1 Payment integrations (Stripe, PayPal, Authorize.net, NMI, Square, LeadConnector Payments, custom providers)
- What it does: connects a merchant account to the sub-account so funnels, order forms, invoices, text to pay and memberships can charge cards. Test mode and live mode are separate. [docs]
- Key data: every payment record carries liveMode and paymentProviderType plus paymentProviderConnectedAccount. [api]
- Custom and white-label providers: agencies can register a white-label integration provider (list-integration-providers) and a custom payment provider app via the marketplace. [api] [docs]
- Workshop fit: yes, Stripe only. We charge the seat through Stripe directly.

### 2.2 Products and prices
- What it does: a catalogue of products, each with one or more prices. A price is one-time or recurring, with optional trial days, setup fee and number of installments (payment plan). [docs]
- Key data [api] (products.list-invoices response, a misnamed list-products operation): _id, name, description, productType (digital, physical, service), image, variants, collectionIds, availableInStore, slug, statementDescriptor, taxes, isTaxesEnabled, automaticTaxCategoryId. Prices listed per product via list-prices-for-product.
- Extras [api]: product collections (get-product-collection), inventory (get-list-inventory), product reviews (get-product-reviews), store stats (get-product-store-stats).
- Connections: products are attached to funnel order steps, invoices, coupons, affiliate campaigns (commission per product) and memberships (product grants course access). [docs]
- Workshop fit: yes. Workshop seat product with a one-time price and maybe an installment price. Collections, inventory and reviews are not needed.

### 2.3 Order forms (funnel and website checkout steps)
- What it does: a funnel or website page element that collects contact details and card, with one-step or two-step layout, order bump, and one-click upsell or downsell pages after it. [docs]
- Key data: each order records sourceType, sourceId, sourceName, sourceSubType and sourceMeta so you can tell which funnel and step sold it. Orders filter by funnelProductIds. [api]
- Connections: creates the contact, the order, the transaction, a subscription when the price is recurring, and fires "Order submitted" and "Payment received" workflow triggers. Affiliate tracking reads the affiliate cookie at checkout. [docs]
- Workshop fit: yes. This is the core checkout. We need one hosted checkout with optional bump.

### 2.4 Orders
- What it does: one record per checkout. [docs]
- Key data [api] (list-orders response): _id, contactId, contactName, contactEmail, amount, subtotal, discount, couponCode, currency, status, onetimeProducts, recurringProducts, totalProducts, fulfillmentStatus, liveMode, source fields, createdAt. Filters by paymentStatus (paid, unpaid, refunded, partially_paid), date range, contact, source.
- Order notes (list-order-notes) and fulfillment records with tracking (list-order-fulfillment). [api]
- Workshop fit: yes for the order record. Fulfillment and shipping no.

### 2.5 Transactions
- What it does: each individual charge, including refunds. List and get by id. [api] list-transactions, get-transaction-by-id
- Refunds are issued from the transaction in the UI; partial refunds supported. [docs]
- Workshop fit: yes. Commission clawback depends on knowing when a payment was refunded.

### 2.6 Subscriptions
- What it does: recurring billing objects created by recurring prices from checkouts, invoices or memberships. [docs]
- Key data [api] (list-subscriptions response): subscriptionId, status, amount, currency, contactId, entityId, entitySourceType (for example funnel), entitySourceName, subscriptionSnapshot, paymentProviderType, liveMode, and a payments collected count when getPaymentsCollectedCount is set.
- Actions in UI: cancel, pause, update payment method. [docs]
- Workshop fit: maybe. Only if seats are sold on a payment plan or there is an ongoing membership after the workshop.

### 2.7 Coupons
- What it does: discount codes applied at checkout. [docs]
- Key data [api] (list-coupons response): code, name, discountType, discountValue, startDate, endDate, status (scheduled, active, expired), usageCount, limitPerCustomer, productIds, priceIds, variantIds, applyToFuturePayments and its config (discount on renewals).
- Workshop fit: yes, lightly. A per-creator coupon code is a second attribution path when the referral link cookie is lost.

### 2.8 Invoices
- What it does: one-off invoices sent by email and SMS with a hosted pay page. [docs]
- Key data [api] (text2pay-invoice body, which mirrors the invoice model): name, title, invoiceNumber and prefix, issueDate, dueDate, currency, items (product, price, qty, amount, taxes, one_time or recurring, setup fee item, tax inclusive), discount (percentage or fixed, limited to product ids), contactDetails, businessDetails, termsNotes, attachments, sentTo (email, cc, bcc, phone), liveMode, action (draft or send).
- Payment schedule [api]: split one invoice into several due amounts by fixed or percentage.
- Late fees [api]: fixed or percentage, repeating every minute to month or one time, grace period in days, maximum cap.
- Tips [api]: percentage options shown to the payer.
- Misc charges [api]: processing fee lines passed to the customer.
- Payment methods [api]: Stripe with an option to allow bank debit only.
- Manual payment recording (record-invoice) for cash or bank transfer. [api]
- Workshop fit: maybe. Useful for a buyer who wants to pay by bank transfer or pay in parts, outside the normal checkout.

### 2.9 Recurring invoice schedules
- What it does: a template that generates and optionally auto-charges invoices on a schedule. Create, schedule, update, cancel and turn on auto payment. [api] create-invoice-schedule, schedule-invoice-schedule, auto-payment-invoice-schedule, cancel-invoice-schedule
- Workshop fit: no for v1. Subscriptions cover recurring billing.

### 2.10 Invoice and estimate templates, estimates
- What it does: reusable invoice templates with their own late fee and payment method settings; estimates (quotes) that convert into invoices. [api] list-invoice-templates, create-estimate-template, create-invoice-from-estimate
- Workshop fit: no. We sell a fixed-price seat.

### 2.11 Text to pay
- What it does: create an invoice and send its pay link by SMS (and email) in one call. Action can be draft or send. [api] text2pay-invoice. In the UI it is a "Text to Pay" button in Conversations and Payments. [docs]
- Workshop fit: yes. A closer on a call texting the seat payment link is the most direct close path.

### 2.12 Taxes
- What it does: manual tax rates attached to products, or automatic tax via a tax category on items. [api] (taxes, automaticTaxCategoryId)
- Workshop fit: INFERRED maybe. Depends on whether GST or sales tax applies to the seat; ask the accountant.

### 2.13 Store, shipping and inventory
- What it does: ecommerce store settings, shipping zones, rates and carriers, inventory. [api] get-store-settings, list-shipping-zones, list-shipping-rates, list-shipping-carriers
- Workshop fit: no.

### 2.14 Payment links and documents and contracts
- Payment links: a shareable hosted link to buy a product without a funnel. [docs]
- Documents and contracts: proposals with e-signature and an optional payment block. [docs]
- Workshop fit: payment links yes (creators could share a direct pay link). Contracts maybe, if the seat needs signed terms before payment.

### 2.15 Wallet
- Agency or location wallet for usage-based charges (SMS, email, AI). [api] listWalletTransactions
- Workshop fit: no. This is GHL's own billing.

---

## 3. Affiliate manager

### 3.1 Campaigns
- What it does: an affiliate programme definition. Affiliates join a campaign and earn by its rules. [docs]
- Key data [api] (get-campaign response): name, description, currency, liveMode, domain, referralPermalink, referralRealLink, trackType, cookieLife (attribution window), products (which products pay commission), commissionType and commission, commissionV2 (per tier: defaultCommission, productBasedCommission, variableCommission, commissionLength), commissionTier, isGlobalCommission, calculateSetupFee (whether setup fees earn commission), payoutFrequency, secondTierCommission and secondTierCommissionType (sub-affiliate override), enableSubAffiliateLink, enableAutoEnrollSubAffiliate, subAfLink, subTrackType, leadCommissionV2 and leadCommissionTier (pay per lead, separate from pay per sale), stepId (funnel step tie in).
- Commission length [api]: commission can apply to the first payment only or to recurring payments for a set time. [docs]
- Workshop fit: yes, central. The creator programme is an affiliate campaign: referral link, cookie window, commission per seat, possibly a second tier for creators who recruit creators.

### 3.2 Affiliates
- What it does: one record per affiliate, linked to a contact. [api] [docs]
- Key data [api] (create-affiliate body and response): firstName, lastName, email, phone, companyName, website, social URLs (Facebook, X, YouTube, LinkedIn, Instagram), avatar, country, address, VAT id, campaignIds, commissionTier, parentAffiliateId (sub-affiliate of), contactId, active, revenue, W-8 and W-9 form fields.
- Lifecycle actions [api]: update status (approve or decline), suspend, move to another campaign, change referral id (the slug in the link), validate a referral id.
- Workshop fit: yes. Creator profile, approval, suspension and custom slug all map directly.

### 3.3 Affiliate portal
- What it does: a hosted login portal where affiliates see their links, clicks, leads, customers, commissions and payouts, and download media. [docs]
- Workshop fit: yes. This is the creator dashboard we are building.

### 3.4 Affiliate media
- What it does: creative assets (images, swipe copy) per campaign shown in the portal. List, update, delete. [api] list-affiliate-media
- Workshop fit: yes. Creators need ready-made posts and links.

### 3.5 Referred customers and leads
- What it does: the people each affiliate referred, both leads (opted in) and customers (paid). [api] list-customers, validate-customer-lead
- Workshop fit: yes. Shows the creator their funnel from registration to paid seat.

### 3.6 Commissions
- What it does: one record per commissionable event. [api] list-commissions
- Key data [api]: affiliateId, campaignId and name, customer, productId and name, qty, amount, commissionAmount, commissionType, commission, productCommission, tier, unitDiscount, isTrial, transactionId, transactionAt, eventId, dueAt (when it becomes payable, which is how a hold or refund window works), payoutId, currency, liveMode, status (pending, approved, paid, denied).
- Workshop fit: yes, central. Pending until the refund window closes, then approved, then paid. Denied covers refunds and fraud.

### 3.7 Payouts and payout methods
- What it does: groups approved commissions into payouts. Payout methods per affiliate, with country-to-bank-field mappings for bank details. [api] list-payouts, list-payout-methods, list-country-bank-mappings
- Payouts are recorded in GHL but the money moves outside it (PayPal, bank) and is marked paid. [docs] INFERRED that no automated disbursement runs for standard accounts.
- Workshop fit: yes for the ledger. Money movement stays manual and outside the platform.

### 3.8 Tax forms
- W-8 and W-9 fields on the affiliate record. [api]
- Workshop fit: yes for US creators. Collecting tax forms before first payout is a compliance need.

---

## 4. Memberships and courses

### 4.1 Products (course containers)
- What it does: a membership "product" is a course. Its structure is categories (modules), optional sub-categories, and posts (lessons). [api] import-courses
- Key data [api]: product title, description, image, instructor name and bio; each category and post has title, visibility (published or draft), thumbnail; each post has contentType (video, assignment, quiz, funnel), description, video URL, and downloadable materials (PDF, slides, audio, spreadsheets and many other file types).
- List courses: list-courses. [api]
- Workshop fit: yes. Pre-workshop prep and post-workshop replays and resources.

### 4.2 Offers and access
- What it does: an offer grants access to one or more course products. Offers can be free or paid and are attached to a funnel checkout so purchase grants access automatically. [docs]
- Access can also be granted or revoked by workflow action "Grant offer" or "Revoke offer". [docs]
- Workshop fit: yes. Paying for a seat should open the workshop area automatically.

### 4.3 Drip and lesson locking
- Lessons or modules can be dripped by days after enrolment or locked until a prior lesson is complete. [docs]
- Workshop fit: maybe. Useful for onboarding steps after purchase.

### 4.4 Quizzes, assignments, certificates
- Quiz and assignment are lesson types. [api] Certificates on completion exist in Memberships. [docs]
- Workshop fit: maybe for certificates (a completion badge for creators or buyers). Quizzes no for v1.

### 4.5 Client portal and course app
- A branded login portal (web and the "ClientClub" style mobile app) where members see courses and communities. [docs]
- Workshop fit: yes in spirit. Our creator portal plays this role; a separate buyer area may be needed.

### 4.6 Membership analytics
- Progress per member and per lesson, completion rates. [docs]
- Workshop fit: maybe. Attendance and replay completion are useful signals for follow-up.

---

## 5. Communities

### 5.1 Groups and channels
- What it does: a community group with channels (public or private), posts, comments, likes and member roles. [api] (get-community-users notes: channels are public or private, members must be Active and hold a role to post) [docs]
- Social Planner can publish to a connected Community channel, posting as a chosen member. [api] create-post, get-community-users
- Membership checks: validate-community-user-membership. [api]
- Workshop fit: maybe. A creator-only group for tips and leaderboards could help retention, but Slack or Discord might do it with no build.

### 5.2 Gamification and leaderboard
- Points per post, comment and like, levels, and a leaderboard; levels can unlock courses. [docs]
- Workshop fit: maybe. A creator leaderboard on referrals is more useful than one on posting.

### 5.3 Paid groups and course links
- Groups can be free or paid and can bundle courses so community members see course content in the group. [docs]
- Workshop fit: no for v1.

### 5.4 Events and calendar in community
- Groups can show scheduled events. [docs] INFERRED that these tie to GHL calendars.
- Workshop fit: maybe. Showing the next workshop date inside the creator area is useful, but a plain list does it.

---

## Cross-feature connections that matter for a creator-referral workshop

1. Creator shares referral link (affiliate campaign, cookieLife sets the window).
2. Visitor opts in on a funnel; the lead is attributed to the affiliate (leadCommission if configured) and an opportunity is created in the pipeline.
3. Visitor buys a seat on an order form, or a closer sends text to pay; this creates order, transaction, maybe subscription, and moves the opportunity to won.
4. Payment creates a commission in pending with a dueAt date. A refund inside the window moves it to denied.
5. After dueAt, commission is approved, batched into a payout, paid outside GHL, and marked paid.
6. Purchase grants the membership offer so the buyer gets workshop content; workflows send reminders.

## Build shortlist (what we would reverse engineer)

Must: pipeline with stages and won or lost plus lost reasons; opportunity value, owner, source and creator attribution; Stripe checkout with one-time and installment prices; orders and transactions with refund state; coupons per creator; text to pay link; affiliate campaign with cookie window and per-product commission; affiliate record with approve, suspend, custom slug and tax form; referred leads and customers list; commission ledger with pending, approved, paid, denied and dueAt hold; payout batches and payout methods; creative media library; course area unlocked by purchase.

Maybe later: second-tier commission for creator recruiters; lead-based commission; payment schedules on invoices; drip lessons and certificates; community leaderboard.

Skip: estimates, invoice templates and recurring invoice schedules, store, shipping, inventory, product reviews, wallet, custom objects, paid community groups.

## Gaps

- No live data was read. The only locations on this GHL connection belong to AIFS partners and clients, so record counts, real campaign settings and stage names were not checked.
- The Chrome UI walk was not done for this area, so settings screens (for example the affiliate campaign builder and order form element options) are described from API fields and docs, not from screens.
- Docs facts were not re-fetched page by page this session; anything that drives a build decision should be confirmed on the help page first.
