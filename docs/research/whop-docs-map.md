# Whop product and workflow map (public sources)

Compiled 12 Dec 2026 from public pages only. No login, no forms submitted. Every claim carries a source tag that points to the Sources list at the end. Anything a source does not state is marked UNCONFIRMED. Dollar figures and limits are copied from the cited page as published on the day of reading and can change.

Source tags used below look like `[S12]`. The full URL list is in section 9.

---

## 0. The headline finding before anything else

"Content Rewards" is no longer a Whop product in the way older guides describe it.

- Whop's own help center still documents Content Rewards as a Whop app you add from the Whop App Store, with an 11-field campaign form [S1].
- Content Rewards Inc. (Delaware, formed 5 June 2025, Beverly Hills) now runs Content Rewards as an independent marketplace with its own app at contentrewards.com since August 2026. It says Whop is a separate company that processes payments and creator payouts [S40][S44].
- Whop's blog post "Whop Clips" now says Whop Clips has moved to ContentRewards.com [S36].
- Content Rewards' Creator Terms (section 3.1, as quoted by Content Rewards) split the work: Content Rewards handles earning, submissions, view verification, fraud detection and campaign running; Whop handles withdrawals and the related KYC [S44].
- Campaign funding still runs inside Whop: "Funding only works inside Whop. Open Content Rewards from your Whop dashboard" [S50][S53].

Whop's own native equivalent is Bounties, which the API reference files under a "Workforce" group (Bounties, Bounty Submissions) [S3][S4][S30]. Bounties support a `clipping` goal type but pay a fixed reward per accepted submission, not per 1,000 views [S4].

So there are three clipper-facing systems to map:

1. Legacy Whop Content Rewards app (help center page still live) [S1].
2. Current Content Rewards at contentrewards.com, funded and paid out through Whop [S40]-[S58].
3. Whop Bounties ("Workforce" in the API) [S3][S4][S30].

---

## 1. Clipper side

### 1A. Content Rewards, legacy Whop app version (as documented on docs.whop.com)

#### Purpose

A Whop app that lets a business pay creators per 1,000 views on posts the business approves [S1].

#### Campaign types [S1]
- Clipping: creators cut existing long-form content into short clips for TikTok, YouTube Shorts, X and Instagram Reels.
- UGC: creators make original content featuring the brand.

#### Brand setup fields

(the form shown when the app is added) [S1]

| # | Field | What the doc says |
|---|---|---|
| 1 | Campaign name | Shown publicly to creators. Doc suggests putting the rate in the title. |
| 2 | Campaign type | Clipping or UGC. |
| 3 | Brand category | Helps creators understand the niche. |
| 4 | Campaign budget | Total spend, with a currency dropdown. Whop does not charge until payments are set up and funds deposited. |
| 5 | Reward rate | Amount paid per 1,000 views. |
| 6 | Minimum payout | Minimum a video must earn before it reaches the review queue. At $0 every submission must be reviewed. Example: $3 rate and $6 minimum means 2,000 views before review. |
| 7 | Maximum payout | Cap per single video. Example: $3,000 cap at $3 rate stops earning at 1 million views. |
| 8 | Flat fee bonus (optional) | Paid on every approved submission on top of the view reward. Example: $3 rate, $10 flat fee, 2,000 views = $16. |
| 9 | Platform selection | Which social platforms submissions are accepted from. |
| 10 | Available content | Brand guidelines, goals, examples, and for clipping the footage. Doc suggests a Google Doc link. |
| 11 | Requirements | Rules creators must meet before approval and payment. |

#### Campaign states visible in the legacy flow [S1]
- Pending budget, then Active once funding completes (about one minute).

#### Brand workflow (legacy) [S1]
1. In the whop, select Add app, open the Whop App Store, choose Content Rewards, select Add.
2. Fill the 11-field form above.
3. The Add budget popup opens. Pick a payment method (Whop balance, card, Cash App and others), enter an amount, select Send.
4. Campaign moves from Pending budget to Active.
5. Creators post content and submit.
6. Brand approves compliant submissions and rejects the rest.
7. After approval Whop pays the creator automatically based on views.
8. Top up any time: three dots (···) on the campaign, Add budget, amount, Send.

#### Member "rewards" meaning

The same page also describes a separate member rewards idea (points, badges, unlockable content for finishing courses or posting). It gives no fields or numbers [S1].

UNCONFIRMED for the legacy Whop app: creator-side submission steps, statuses, payout timing, fees and fraud rules. The Whop help page does not describe them [S1].

### 1B. Content Rewards today (contentrewards.com, payouts via Whop)

All facts in this subsection come from Content Rewards Inc.'s own FAQ, help center and articles. They are the operator's published rules, not Whop's.

#### Purpose

A marketplace where brands fund campaigns and creators earn on approved posts from their own social accounts [S40][S41].

#### Payout models

(picked on the first screen, locked after launch) [S40][S47][S48]
- CPM: rate per 1,000 views, with a minimum and a maximum per clip, set per platform.
- Per post: flat amount per approved post that reaches a minimum view count.
- Retainer: fixed amount per cycle (weekly, every two weeks or monthly) for an agreed number of posts, paid pro rata or all-or-nothing.
- Pool: budget split between creators by views when the brand ends the campaign. The FAQ lists four models [S40]; the "which pricing model" help article covers three (CPM, per post, retainer) [S48].

#### Brand campaign wizard steps and fields [S53]
1. New campaign, choose the model.
2. Details: name, description, type, category, thumbnail (all required), reference links, videos and files. Help article on briefs says up to four links under Reference materials [S47].
3. Configuration: who can join (Open to public, Application only, or Private), which platforms count (at least one required), budget (at least $1,000), and on CPM the rate per 1,000 views plus minimum and maximum per clip. Optional toggle: Require pre-approval before posting. Show on Discover is on by default for public campaigns.
4. Requirements: the written rules. A rule not written here is not a valid rejection reason. The Requirements step also offers toggles: brand mention in caption, face on camera, logo or watermark, minimum video length, no recycled content, link in bio, specific caption text, required sound [S47].
5. Creator details: who you want posting.
6. Campaign summary (preview as creators see it on Discover), then Fund now to pay in Whop, or Save as draft at any step.
7. Campaign goes live once payment confirms.

Locked after launch: model, platforms, access type, budget (budget only grows through top ups) [S48][S53].
Retainer extra fields: total budget, amount per cycle, cycle length, deliverables per cycle, pro rata or all-or-nothing [S48].

#### Access types [S56]
- Open: any creator can join and submit.
- Application only: creators answer questions, brand approves before they can submit.
- Private: never on Discover; invite by email or Whop username, or by invite link with an expiry and a use limit.

#### Funding rules [S50]
- First payment is the budget, at least $1,000. Later top ups are $100 or more ("Minimum is $100").
- Each approved clip draws creator payout plus platform fee from the budget as it settles. Example given: a $1,000 budget pays creators about $909 at the standard fee.
- Payment processing is Whop's fee on money coming in, shown before confirming, separate from the budget.
- When the budget runs out the campaign pauses and leaves Discover. Approved money still settles; new views stop earning until a top up.
- Top up is allowed while scheduled, active or paused [S40].
- Refund of unspent budget: clear the pending queue first, then use Hold to request refund. Campaign pauses at once. States shown: Refund requested, then Refund in review. Review takes 5 to 7 business days and delivered work is not refundable [S40][S50].

#### Brand fees [S40][S43]
- 10% platform fee on delivered work on every model, 8% for a verified organization (per the fraud article citing the costs page) [S43].
- Payment processing fee shown at checkout. No subscription.

#### Creator onboarding and connection [S51]
1. Settings, Accounts tab, Connect account, pick the platform.
2. Instagram, TikTok, YouTube and X connect by signing in on the platform and approving. Instagram must be a Business account.
3. Facebook connects by code: copy the code, post a Public Facebook Reel with the code in the caption, paste the Reel link, Verify (each check about 30 seconds).
4. Accounts linked inside Whop's own settings do not count.

#### Creator workflow: find and join [S52]
1. Open Discover. Search by name or filter by platform, model and category. Cards show platforms accepted and budget left; rate, minimum and maximum are on the campaign page.
2. Read the brief.
3. Open campaign: Join Campaign. Application campaign: Apply, pick the posting account, write why you fit, answer the brand's questions.
4. Button states: Application submitted, then Application pending, then Submit clip once approved, or Not eligible if declined. Removed creators see that they were removed.

#### Creator workflow: submit [S49]
1. Post publicly from a connected, verified account.
2. Within 30 minutes of posting, open the campaign, press Submit clip, paste the link (several links one per line are allowed).
3. Tick "I've read the requirements and accept that non-compliant submissions may be auto-rejected", press Submit clip.
4. Three checks must pass: posted from one of your linked accounts; not already submitted anywhere (a post can be submitted once, ever, to any campaign); posted within the last 30 minutes.
5. Pre-approval campaigns invert this: upload a draft file, choose the account you would post from, the team approves, rejects or asks for changes (every version kept), then post and submit the live link.

#### Review rules (brand side) [S42][S45][S46]
- Nothing is approved automatically. The brand or its agency reviews every clip.
- Brands get a 7-day window to approve, reject or ask for changes. If a clip is pending more than 7 days, Content Rewards may review it against the requirements.
- Each clip gets a review deadline once it reaches the campaign's payout threshold. Past it the clip is marked overdue. Overdue clips can pause new submissions when what they could pay exceeds remaining budget.
- Queue card shows video, estimated payout, engagement rate, bot likelihood and view curve. Sort by newest, oldest, highest or lowest views, highest or lowest bot confidence.
- Actions: Approve (fires at once, no confirmation), Reject (typed reason required, shown to creator), Hold to reject and ban (removes the creator from all of the brand's campaigns), Flag (freezes payout, sends to Content Rewards' team, creator is not shown the flag).
- Rejections must rest on the written brief.
- Decisions can change until the payout is paid. Rejecting an approved clip returns unpaid money to the budget.
- Brands can ban and unban creators from the Creators page [S56].
- Off-platform engagement of a creator met there for the same work is restricted by the Terms for six months (CPM) or twelve months (retainer) from the last campaign interaction [S56].

#### Creator-side statuses [S45][S54]
- Submissions page tabs: Pending, Approved, Rejected. The tab is the status.
- Earnings page sections: Queued (row labels Pending, Accumulating with pay date), Arriving (row label Processing with expected date), Received (row label Paid).
- Clip panel "Payout details": Total earned, Received, Pending, plus timeline labels Payout processing, Payout sent, Payout clawed back.
- Account states: Account suspended (Content Rewards decision, one appeal), Access denied: You've been removed from this organization (brand decision, not appealable through Content Rewards) [S57].

#### Brand-side payout statuses [S46]
- Payouts page: Pending, Cleared, Blocked (Blocked means a flag is open).

#### Campaign states seen by creators [S58]
- Budget spent: Submit clip greys out, campaign leaves Discover, nothing says paused.
- Brand ended: leaves Discover, submissions close, approved clips keep settling.
- Brand paused: Submit clip greys out and campaign leaves Discover. There is no Paused label for creators.

#### Payout timing [S41][S54]
- CPM, clips sent from 25 Sep 2026 14:00 UTC: views count from submission; approval sets aside everything earned so far. Pay comes in rounds of 7 days earning plus a 3-day hold, about every 10 days, until 30 days after submission.
- CPM, clips sent before that date: earn for 7 days after approval, 3-day hold, then pay.
- Per post: about 15 minutes after approval once the clip reaches its minimum views. If it never reaches the minimum, the amount goes back to the campaign.
- Retainer: about 15 minutes after the cycle ends.
- Pool: when the brand ends it, after the same 3-day hold.
- First CPM payout example: about 12 days after sending if approved within 2 days [S41].

#### Earning formula and caps [S41][S48]
- Earnings = (counted views / 1,000) x rate, up to the per-clip maximum. Views counted on the creator's post.
- A clip must reach the minimum payout before it earns anything (minimum / rate = view bar).
- Content Rewards' brand guidance (described as what brands have seen, not a requirement): rates that fill sit between $0.80 and $2.00 per 1,000 views, $1.00 most common; $2 usual minimum; $200 usual cap [S48].

#### Creator fees [S40][S41][S54]
- 10% of each payout on CPM campaigns on the current version, taken when the payout settles.
- Per post and retainer: 10% if campaign budget is under $5,000, nothing at $5,000 or more.
- Campaigns carried over from the previous version can still show 7%.

#### Withdrawal path [S41][S44]
1. Earnings, Withdraw on the balance card, any amount from $1 up to the Content Rewards Balance. No Content Rewards fee.
2. Money lands in the Whop Balance, usually within minutes.
3. On Whop, Balances, withdraw to a payout method added under Dashboard, Balances, Payout methods. Standard up to 5 business days; instant in minutes with Whop's fee.
4. Only money shown as Received can be withdrawn.

#### View counting and fraud rules [S43][S46][S55]
- Views read from each platform's public count on a schedule, so they lag the platform. Creator Terms section 4.1 says views are verified through platform APIs.
- Each submission carries a 0 to 100 bot score (higher is worse), produced with a third-party fraud provider (Brand Terms section 8.1).
- A score at or above the fraud threshold may auto-flag the clip and pause its payout. Threshold is a platform default the brand can adjust per campaign (section 8.2). No clip is rejected on the score alone.
- Monitoring window usually 30 days, sometimes 7.
- Creator Terms 12.1 and 12.2 ban bought or generated views, likes, followers or engagement, botting, view farms, click farms and engagement pods. Section 13.2: botting means a permanent ban. Section 13.4: losses from confirmed fraud can be offset against a banned creator's balance.
- Clip rejected for fake views: unpaid set-aside money returns to the campaign, fee included. One appeal per clip, answered in 2 to 7 days. A verified agency makes the final call on its own rejections.
- Independent outside view verification is "in beta with selected agencies" [S40].
- Reasons payout trails platform views: earning window ended, per-clip cap reached, campaign paused or out of budget, post private or missing for a while [S41].

#### Common rejection reasons

[S40]: wrong platform, missing tags or disclosure, reused content, post edited or deleted after submitting.

#### Brand reporting

[S40]: views, approved submissions, likes, comments and effective CPM by campaign, platform and day; CSV export; shareable live analytics link.

#### Agency accounts

[S40]: each client brand sits under the agency with its own campaigns, budget and settings; roles owner, admin, moderator, member.

### 1C. Workforce: Whop Bounties (native Whop, API reference group "Workforce")

#### Purpose

A paid task with a reward pool escrowed up front. Workers submit work, a person reviews it, and approval releases the reward [S3][S4].

#### Objects

[S3][S5]: bounty `bnty_`, bounty submission `btys_`, capture clip `bclip_` (data capture only) [S30].

#### Create fields (`POST /bounties`) [S4][S30]

| Field | Required | Rule |
|---|---|---|
| title | yes | Short task name. |
| description | yes | Full instructions shown to workers. |
| gross_reward_amount | yes | Whole USD per accepted submission. Platform fees and affiliate shares come out of it, not on top. |
| accepted_submissions_limit | no | Winner slots, default 1. Escrow = reward x limit, must be at least $5. |
| accepted_submissions_per_user_limit | no | Default 1, cannot exceed the limit. A worker runs one attempt at a time. |
| account_id | no | Funds from that account's balance. Default is the caller's personal balance. |
| experience_id | conditional | Required unless account_id is set. Public experience for open bounty, private for invited. Without it the bounty anchors in the account's public forum. |
| allowed_country_codes | no | ISO alpha-2 list. Empty means worldwide. |
| business_goal_type | no | clipping, post_engagement, owned_account_growth, ugc_content, local_activation, data_capture, other. Declared once. |
| capture_spec | no | Only with data_capture (clip length, total verified duration 1 to 12 whole hours, bitrate, frame gap and similar). |
| publish_at | no | Creates a hidden draft that funds and publishes at that time. |
| publish_at_timezone | conditional | Required when publish_at is set. |
| frequency | no | once (default), hourly, daily, weekly, monthly. Only with publish_at. Each occurrence is a separate bounty with its own escrow. |

#### Bounty response fields worth knowing

[S30]: budget_amount, net_reward_amount (worker quote after platform fee), affiliate_share_amount (referrer cut taken from the worker's post-fee reward), spots_remaining, accepted/denied/unresolved/awaiting_review counts, gross_paid_out_amount, viewer_accepted_submissions_count, accepted_deliverable_types (content_url, media, data_capture), funding_account, hosting_account, discussion thread IDs, cancel_requested_at, submissions_closed_at, scheduled_publish_at, scheduled_frequency.

#### Bounty statuses [S30]
- scheduled: unpublished draft.
- open: accepts new submissions.
- closed: live, no new submissions (also the state of a pending cancel).
- completed: every winner slot paid.
- canceled: ended before filling slots.
- Legacy "Workforce Bounty" object uses published, archived, scheduled; legacy bounty types are classic, user_funded, workforce [S30][S31].

#### Submission statuses [S4][S30]
- in_progress: active attempt without proof yet.
- submitted: awaiting a decision.
- approved: accepted and paid from escrow.
- denied: rejected, `denial_reason` when a presentable one exists.
- null: attempt ended without proof; hidden from every public list.
- Public submissions list shows only submitted, approved, denied.

#### Submission fields

[S4][S30]: deliverable with up to 10 urls, up to 10 file_ids, caption (at least one link or file); optional affiliate_code; optional capture metadata (city, country, device, fov, operator, site, station); timestamps claimed_at, submitted_at, resolved_at.

#### Capture clip statuses (data_capture only)

[S30]: recording, verifying, ready, failed.

#### Poster workflow [S4]
1. API key needs `bounty:create` and `payout:transfer_funds`; reading needs `bounty:basic:read`.
2. `POST /bounties` with title, description, reward, slots, goal, funding account, countries.
3. Escrow is taken at create, or at publish_at for scheduled drafts.
4. Edit: scheduled drafts accept every field. Published bounties accept only title, description, allowed_country_codes, business_goal_type, and not at all once a submission reaches submitted or approved or the bounty stops taking attempts.
5. Poll `GET /bounty_submissions?bounty_id=...&status=submitted`. Docs suggest about once a minute, backing off when quiet.
6. Approve or deny in the Whop dashboard. The API has no approve or deny operation.
7. Cancel with `POST /bounties/{id}/cancel`: immediate refund if nothing is in flight; otherwise stops new submissions and cancels once in-flight work resolves. Repeat is a no-op. Fully paid bounty returns 400.

#### Worker workflow [S4][S30]
1. Find bounties (`GET /bounties` filters by status, goal, country, experience, text).
2. `POST /bounty_submissions` with bounty_id and deliverable. That single call sends it to review on a standard bounty. Needs a user credential; account API keys cannot submit.
3. data_capture: create without deliverable to start a claimed attempt, record clips in the Whop app, then `POST /bounty_submissions/{id}/submit` once enough validated time exists.
4. Livestream proof: attempt needs an ended proof stream, can attach a deliverable on submit; runs through a surface the public API does not expose.
5. Withdraw own attempt with `DELETE /bounty_submissions/{id}`.

#### Rules that pass schema validation but still fail

[S4]: experience_id missing with no account_id; frequency without publish_at; capture_spec on a non-data_capture goal; deliverable with no link and no file.

#### Limits and gaps
- Bounties emit no webhooks [S4].
- The API text mentions "reviewers start voting", "tips" and "reviewer rewards" without further explanation [S30]. How reviewer voting works is UNCONFIRMED.
- No per-view (CPM) pricing on Bounties. View tracking for bounties is UNCONFIRMED; the documented model is a fixed reward per accepted submission [S4].
- Whether a dashboard screen is called "Workforce" is UNCONFIRMED. The name appears as the API reference group [S2][S29].

---

## 2. Affiliates

### 2A. Business side

#### Purpose

Pay a commission when someone's referral link brings in a paying member [S6][S10].

#### Where

Dashboard, Marketing dropdown, Affiliates [S6][S10].

#### Affiliate types [S6][S7][S8][S9]
- Global affiliates: any Whop user can promote across the Whop marketplace. Default 30% commission.
- Member affiliates: existing customers. Separate Member affiliate rate. If Member rate is 0%, members earn the Global rate.
- Custom affiliates: invited individually, percent or fixed, recurring or first payment, limited to chosen products or plans.
- Revenue share: split revenue at transaction level, calculated after all Whop fees, deposited into the partner's Whop balance.

#### Fields
- Per product: Global affiliate rate, Member affiliate rate; confirm with the blue tick button [S6][S8]. API equivalents: `global_affiliate_status` (enabled or disabled), `global_affiliate_percentage`, `member_affiliate_status`, `member_affiliate_percentage` [S30].
- Custom invite: User (email, Whop username or user ID), Reward type Percent or Fixed, Duration Recurring payments or First payment, Only allow referring to these products [S7].
- Revenue share invite: User, Share % across all products, per-product override [S9].
- Account-level: affiliate_instructions, affiliate_application_required, featured_affiliate_product_id, application questions (text fields) [S11][S30].

#### API overrides [S11]
- standard: plan_id, commission_type percentage (1 to 100) or flat_fee (dollars), applies_to_payments first_payment or all_payments. Returns product_direct_link and checkout_direct_link.
- rev_share: always percentage; product_id optional (omit for account-wide). Revenue basis enum pre_fees or post_fees exists in the schema [S30].
- Override fields: override_type, commission_type, commission_value, applies_to_payments, plan_id, product_id, applies_to_products (single_product, all_products), the two links, total_referral_earnings_usd.

#### Statuses [S30]
- Affiliate: active, archived, deleted.
- Product affiliate enrollment: active, archived.
- Membership commission source: custom, member, marketplace, global.

#### Business workflows
1. Turn on and set rates: Dashboard, Marketing, Affiliates, Set the affiliate commission for a specific whop (or product), edit Global and Member rate, confirm [S6][S8].
2. Custom rate: Set an affiliate commission for a specific user, enter user, choose Percent or Fixed, Recurring or First payment, pick products, Invite [S6][S7].
3. Revenue share: Share your revenue, enter user, Share %, product overrides [S9].
4. Edit: three dots next to the affiliate, Manage, three dots on the plan reward, Edit. Global rate can also be edited from the store page's Edit affiliates button [S6].
5. Remove: archive the affiliate (owners and admins). Archived affiliates earn nothing on new sales but keep recurring commission on sales closed before archiving [S6].

#### Rules and limits
- Attribution cookie window 30 days by default [S11].
- Payout waiting period usually 14 days, up to 30 [S6][S10].
- Refunds reverse commissions; disputes, refunds and fraud detection return the commission to the business [S11][S12].
- No sub-affiliates [S6].
- No affiliate webhooks in v1; poll overrides and compare total_referral_earnings_usd [S11].
- Suspected affiliate fraud: contact Whop Support [S6].
- Analytics widgets include Top affiliates and Affiliate Fees [S22].

#### Leaderboard (business affiliates)

UNCONFIRMED. No public doc found for a per-business affiliate leaderboard. The Partners program has a leaderboard (2B).

#### Waitlist or application for affiliates

Supported as `affiliate_application_required` plus application questions [S11][S30]. The approval screen flow is UNCONFIRMED.

### 2B. Whop Partners (refer businesses to Whop)

#### Purpose

Earn on businesses you bring onto Whop [S13][S14][S15].

#### Rates and income sources
- Help center: 30% of Whop's profit from businesses you refer [S15].
- API: payout_percentages per income source as a fraction; sales, transfer and card_interchange are shares of Whop's gross profit, ad_spend is a share of spend [S14]. Schema also lists `withdrawal` as an income source [S30].
- Example in the guide: 30% of $1,000 gross profit is $300; 1% of $20,000 ads spend is $200 [S13].

#### Workflows [S13][S15]
1. Share link `https://whop.com/network/?a=[username]` from whop.com/partners.
2. Or New referral: business name, optional website and estimated annual revenue, owner email, Create & invite. Whop creates the business and emails the owner.
3. Existing business: post-onboarding attribution request; the owner accepts in business settings. Only within the business's first 120 days if it has made sales.
4. Partners can lower an attributed business's processing fees within the allowed range; the owner is notified.

#### Statuses
- Referred business: active, removed; plus referral_started_at and referral_expires_at [S14].
- Earnings: awaiting_settlement, pending, completed, canceled, reversed [S13][S14].
- Referral requests: pending, accepted, denied, cancelled; request types manual, ownership_transfer, link, lead [S30].
- CPA advance: projected, available, accepted, funded, clawed_back, completed, expired, withdrawn [S30].

#### Leaderboard

[S14]: `GET /partners/leaderboard`, period day, month, year, last_30_days, all_time. Anonymous callers get rankings; authenticated callers also get their own standing.

### 2C. Earner side (affiliate)

#### Workflow [S12]
1. Resources, Affiliates, Refer buyers to open the affiliate marketplace (accounts, commission rates, earning stats).
2. Become affiliate on an offer.
3. View assets, copy the affiliate link.
4. Track: Affiliates in the left sidebar, Stats section.
5. Withdraw: Profile, Balance, Withdraw (or Confirm withdrawal) [S12][S20].

#### Rules

14-day wait, some up to 30 days; disputes, refunds and fraud return the commission [S12][S20]. Affiliates need a Whop account to be paid [S11].

---

## 3. Earner account

### Balance

- View from Dashboard, Balances or from Profile, Balance [S17].
- Balance shows amount withdrawable now, balance available soon, and the date pending funds become available [S17].
- Sale funds available for withdrawal in 1 to 4 business days [S20].
- Reserves can hold part of the balance against refunds and disputes [S5][S16].

### Withdrawals

#### Steps [S17]
1. Dashboard, Balances (or Profile, Balance).
2. Withdraw.
3. Enter amount or Max, Continue.
4. Review, Payout.

#### Rules [S16][S17][S18][S20]
- Minimum withdrawal $10 "if applicable" [S17].
- Standard payouts up to 5 business days; instant in minutes and can draw on unsettled funds [S18].
- Instant daily limit $9,999 to a bank or other method, $49,999 for Whop Card top-up, one shared daily total, resets midnight US Central. Some accounts have no limit [S16].
- Withdrawals can be flagged for manual compliance review, and then instant is not offered [S18].
- Payout method must belong to you or your verified business. Paying someone else needs Send or Pay bills [S18].
- Failed payout amount returns to available balance [S20].

#### Automatic withdrawals

[S17]: Balances, three dots, Automatic withdrawals, choose frequency, choose minimum balance to keep, Confirm. API frequency values: manual, daily, weekly, monthly [S30].

#### Payout statuses
- Help center: Requested, Processing / In Transit, Completed, Canceled [S20].
- API: requested, in_review, processing, completed, reversed, canceled, failed, denied; speed standard or instant; source api, dashboard, automatic [S30].

#### Payout methods and fees [S18][S19]
- Bank, mobile wallet or crypto wallet in 170+ countries and territories.
- Next day ACH $2.50; Instant bank (RTP) 4% + $2.50; Crypto 5% + $1.00; Venmo 5% + $2.50 (US only); Bank wire $23.00; International local banks vary.
- PayPal payouts only for PayPal purchases; Coinbase payouts only for crypto purchases.
- Preferred settlement currency: USD, EUR, GBP, CAD or AUD, 0.5% on each converted sale.

#### Pay your team

[S21]: Dashboard, Team, Pay, amount, balance, note, Send; or Pay button on any user's profile. 3% fee. Recipient cashes out from Profile, Balance.

### KYC and verification

- Withdrawals need Whop Payments set up: Balances, Set up Whop Payments, choose country, complete KYC (details, bank, ID upload) [S17].
- API verification: `POST /verifications` returns a hosted session_url (Sumsub); user uploads ID and selfie; `identity_profile.updated` webhook signals changes [S23].
- US individuals must supply a tax identification number (SSN) for the payout account [S23].
- Identity profile status: not_started, pending, manual_review, approved, rejected, action_required. Payout account status: connected, disabled, action_required, pending_verification, verification_failed, manual_review, denied, not_started, blocked_by_parent [S30].
- Sanctioned countries rejected with `address_country_sanctioned` [S23].

### Tax forms

UNCONFIRMED. No Whop doc found describing W-9, W-8 or 1099 collection or issuance for earners. The only Whop-side fact found is the SSN requirement for US payout accounts [S23].

### Levels and "0% fees"

- Whop Levels is for businesses, not withdrawal fees [S37].
- Points: 10 per dollar spent on Whop Cards and Whop Ads, 1 per dollar invested; extra points for creating a Whop Card, adding it to Apple Pay, and posting in WhopX [S37].
- Level 1 at 5,000 points; level 10 at 100M points gives 0% on US, Canada, EU, UK and Australia cards [S37].
- Example: level 2 is 2.4% on US and Canadian cards, 1.7% on EU, UK and Australia cards [S37].
- Points reset on the 1st of each month; level persists across all your businesses; discount paid as a monthly rebate on unlocked volume only [S37].
- A ledger line type `levels_points_partner` exists [S30].

### Notifications, messages, Pulse

- Notifications API: list, badges, topics, send, mark read; user notification preferences per experience and topic [S30][S24].
- Messages: channels (private, community, support), DMs with accept or decline, pin, mark read, reactions, polls, search [S30].
- Team payments trigger an email and a DM notification to the recipient [S21].
- "Pulse" in the API is `GET /events/pulse`: an anonymized platform-wide feed of recent money movement (type, USD amount, coarse location, minute timestamp) [S38]. A user-facing Pulse activity screen for earners is UNCONFIRMED.

---

## 4. Business dashboard

| Area | What it does | Key fields, statuses, steps | Source |
|---|---|---|---|
| Home / Analytics | Widgets under Stats, categories Users, Payments, Resolution Center | Widgets include Top users, New users, Time spent, Page visits, Users breakdown (Joined, Renewing, Trialing, Paused), Paid active users, Trial conversion, Top affiliates, Gross revenue, MRR, ARR, Revenue after fees, Payments breakdown (Paid, Failed, Past due, Canceled, Refunded, Pending), Churn rate, Sales tax withheld, Affiliate fees, Disputes count, Dispute alerts count. Steps: Home, + Add, pick widgets, Apply, drag, Done | [S22] |
| Products | What you sell | Name (max 80 chars), headline (max 80), banner, pricing one-time, subscription or free, currency, waitlist, free trial, payment methods, apps, product page media and description. Advanced: stock, show on store page, pre-checkout questions, auto-expire access, redirect after checkout, internal name. Billing cycles weekly, monthly, yearly | [S25][S26] |
| Variants (plans) | Purchasable configuration with its own price and billing | ID prefix `plan_` | [S5] |
| Checkout links | Shareable checkout per price | Free, one-time, recurring, split payment; payment methods; advanced options | [S27] |
| Waitlists | Collect details before admitting | Approve, deny, Admit all entries, Export, contact; pre-checkout questions | [S28] |
| Payments, Refunds, Disputes | Payment records | Resolution Center: customer claim, notification, response, decision; auto-respond refund thresholds; Whop decides if no reply in 7 days; one appeal each side, then final | [S32] |
| Users / Customers | Users and Memberships tables | User status joined, left, paused, churned, renewing, paid once. Membership actions: transfer link, ban, add free days, apply promo, pause payments, cancel, terminate, access details. API membership statuses trialing, active, past_due, completed, canceled, expired, unresolved, scheduled (plus drafted, canceling in list views) | [S33][S30] |
| Invoices | Bill a customer | Customer, due date, description, one-time or recurring amount, optional pass processing fees, Send; reminders at 3, 7, 14, 30, 60 days; void; PDF download | [S34] |
| Promo codes | Discounts | Code, discount, duration, eligible users, expiry (default one month), usage limit (default 100), one per customer (default on), apply to specific whops; manual Expire | [S35] |
| Tracking links | Attribute traffic | Marketing, Tracking links; metrics clicks, revenue, conversion rate, converted users | [S39] |
| Automations | Member messages | Settings, Automations; User joins and User leaves (off by default) | [S59] |
| Ads | Whop Ads | Campaign, ad group, ad hierarchy; funding by credit card, Whop Card or pending Whop balance; Whop Pixel; integrations Everflow, Triple Whale, Cometly, Trackbee, Cortana | [S60][S5] |
| Affiliates | See section 2A | | [S6] |
| Partners | See section 2B | | [S13] |
| Cards | Whop-issued Visa from balance | Use pending balance, 5% cashback at select merchants (Uber named), Apple Pay, employee cards with limits | [S61] |
| Capital | Business funding from Whop's lending partner | API tag exists with no listed endpoints; screens UNCONFIRMED | [S30] |
| Websites | Hosted site, app type `website` | whop.site address or custom domain, versioned deploys, pixel pre-installed; blueprint creators earn 10% of Whop's profit on sales from sites that deploy them | [S62] |
| Community apps | Chat, forums, courses, events, livestreams | Added from the App Store; apps can be added more than once; per-app Configure | [S63][S64][S65] |
| App Store | Browse and install apps | Categories incl. Community, Business & Productivity, Games, Trading, AI, Education; filters Newest, Trending, Most Addicting | [S64] |
| Team | Roles | Owner, Operations, Sales, Support, Advertiser, plus custom roles; Require 2FA toggle; invite by email | [S66] |
| Subaccounts | Pay affiliates, partners, team; platforms collect for sellers | Each subaccount may need KYC before payouts | [S67] |
| Developer | API keys, webhooks, OAuth | Owner-only access to developer tools per the role table | [S66][S68] |
| Levels | Fee rebate ladder | See section 3 | [S37] |

#### Team role summary [S66]
- Owner: everything, including payouts, API keys, webhooks, transfer ownership, crypto wallets.
- Operations: everything except payouts, developer tools, analytics and account profile settings, and crypto wallets.
- Sales: view members, plans, payments, promo codes; create plans; chat and forums; view tracking links and waitlists.
- Support: moderate chat and livestreams, support tickets, courses, experiences, mute and ban.
- Advertiser: ad campaigns, analytics and balance view.

#### Webhook delivery rules

[S68]: Standard Webhooks signatures (HMAC-SHA256 over `{id}.{timestamp}.{body}` with the `ws_` secret); respond 2xx within 5 seconds; at-least-once delivery; 12 retries over about 3 days; deliveries kept 30 days; endpoint disabled after 72 hours of failures with 10 or more failed deliveries; order not guaranteed.

---

## 5. Developer API: every resource and webhook event

Base URL `https://api.whop.com/api/v1`, sandbox `https://sandbox-api.whop.com/api/v1`. Pin `Api-Version-Date`. Spec: `https://api.whop.com/api/v1/openapi.json` (403 paths when read) [S29][S30].

### 5A. Resource groups (from the OpenAPI x-tagGroups) [S30]

| Group | Resources (endpoint count) |
|---|---|
| Core Resources | Accounts (21), Users (19), Members (9), Team Members (5), Search (1), External Accounts (5), Social Accounts (5, deprecated), Imports (4) |
| Payments | Payments (17), Invoices (13), Confirmation Tokens (1), Payment Method Types (0), In Person Payments (3), Payment Quotes (2), Setup Intents (6), Refunds (2), Resolution Center Cases (11), Dispute alerts (2), Disputes (7), Payment Rules (9), Financing Applications (5) |
| Money | Deposits (2), Transfers (6), Payouts (11), Ledgers (3), Cards (6), Capital (0), Cashback Rules (4), Swaps (4), Trades (6), Verifications (5) |
| Commerce | Products (7), Variants (6), Promo Codes (6), Checkout Configurations (4), Waitlist Entries (7), Memberships (14), Shipments (5), Reviews (3), Review reports (1), Product Affiliates (1), Plans (6, deprecated) |
| Websites | Domains (6), Apps (9), App Builds (4), App Pages (0), App Installations (3), Experiments (9), Payment Method Domains (5, deprecated) |
| Ads | Ad Campaigns (9), Ad Groups (8), Ads (13), Audiences (5), Ad Pixels (5) |
| Analytics | Stats (8), Reports (0), People (2), Events (4), Exports (3), Economic Intelligence (2), Recommended Actions (6) |
| Communication | Channels (13), Channel Members (5), Messages (12), Livestreams (7), Articles (5), Notifications (6), Email addresses (7), Automations (7), Automation Steps (6), Automation Enrollments (3) |
| Partners | Partners (11), Partner Referral Requests (7) |
| Workforce | Bounties (7), Bounty Submissions (5) |
| Media | Files (4), Media (2) |
| Developer | API Keys (7), Identity Tokens (1), Webhooks (9), Permissions (1), Api Logs (1), Feedback (1) |
| Courses | Course Captions (0) |
| Outside the tag groups but present as paths | Affiliates (10), Access tokens (1), Account links (1), Ai chats (5), Authorized users (4), Company token transactions (3), Course chapters (5), Course lessons (8), Course lesson interactions (2), Course students (2), Courses (5), Experiences (8), Fee markups (3), Forums (3), Forum posts (4), Identity profiles (4), Ledger accounts (1), Payment methods (3), Payout accounts (1), Payout methods (2), Reactions (4) |

Legacy API sections (separate, older): Developer, CRM, AI, Identity, Bounties, Cards, Payins, Courses, Engagement, Payouts, Ads [S31].

### 5B. Resources relevant to a creator program [S30]

#### Workforce
- Bounties: `GET /bounties`, `POST /bounties`, `GET /bounties/{id}`, `PATCH /bounties/{id}`, `POST /bounties/{id}/cancel`, `GET /bounties/{bounty_id}/submissions` (public, auth optional), `GET /bounties/{bounty_id}/submissions/{id}`.
- Bounty Submissions: `GET /bounty_submissions`, `POST /bounty_submissions`, `GET /bounty_submissions/{id}`, `POST /bounty_submissions/{id}/submit`, `DELETE /bounty_submissions/{id}`.

#### Content Rewards

no Content Rewards resource exists in the Whop API spec (no matching resource or field name found) [S30]. Content Rewards' own developer documentation is described as unreleased [S39b].

#### Affiliates
- Affiliates: list, create, retrieve, archive, unarchive, overrides list/create/retrieve/update/delete.
- Product Affiliates: `GET /product_affiliates` (enrollment ID prefix `apaf_`).
- Account affiliate program: `GET /accounts/{account_id}/affiliate_program` (no auth needed); change via account preferences.
- Memberships: assign affiliate to membership [S11].

#### Partners
- `POST /partners` (enroll), `GET /partners/{id}`, `GET /partners/businesses`, `GET/PATCH/DELETE /partners/businesses/{id}`, `GET /partners/businesses/{id}/earnings`, `POST /partners/businesses/{id}/resend_invite`, `POST /partners/businesses/{id}/accept_commission_advance`, `GET /partners/fee_options`, `GET /partners/leaderboard`.
- Partner Referral Requests: list, create, retrieve, update, accept, cancel, decline.

#### Payouts and money movement
- Payouts: list, create (after `POST /payouts/quotes`), retrieve, cancel, saved payout methods CRUD, supported methods, PayPal link sessions.
- Payout methods, Payout accounts (read).
- Transfers: list, create, retrieve, recipients, claim links (retrieve, claim). Transfer status processing, succeeded, failed.
- Deposits, Swaps, Cards, Cashback Rules (includes `POST /cashback_rules/payout`).
- Verifications and Identity profiles.
- Fee markups (platform markups on subaccounts).

#### Ledger
- `GET /financial_activity` (ledger activity rows with line_type, amount, available_at, posted_at), `GET /financial_reports`, `GET /financial_reports/breakdown`, `GET /ledger_accounts/{id}` (ledger types primary, pool).
- 362 ledger line types. Ones relevant here include affiliate_fee, marketplace_affiliate_fee, payment_referral, payment_referral_payable, payment_referral_reversal, payment_revshare, payment_revshare_payout, platform_affiliate_payment, company_referral, referral_bonus, partner_grant_reward, onboarding_reward, levels_points_partner, cashback, withdrawal, withdrawal_fee, withdrawal_clawback, platform_balance_transfer_incoming/outgoing, ad_publisher_payout. No bounty-specific or content-reward line type name was found.

#### Community tokens

Company token transactions (add, subtract or transfer tokens for a member) [S30].

### 5C. Every webhook event in the spec [S30][S68]

account.deleted, account.financing_approved, account.financing_denied, account.financing_disabled, account.updated, ad.updated, ad_campaign.payment_failed, ad_campaign.updated, ad_group.updated, app_installation.created, app_installation.deleted, card.canceled, card.created, card.frozen, card.updated, card_application.approved, card_application.created, card_application.denied, card_application.updated, card_transaction.completed, card_transaction.created, card_transaction.declined, card_transaction.reversed, card_transaction.updated, chat.message.created, chat.reaction.created, course_lesson_interaction.completed, deposit.succeeded, dispute.created, dispute.updated, dispute_alert.created, domain.created, domain.deleted, domain.updated, entry.approved, entry.created, entry.deleted, entry.denied, events.created, export.completed, export.failed, financial_activity.funds_available, identity_profile.updated, invoice.created, invoice.marked_uncollectible, invoice.paid, invoice.past_due, invoice.voided, ledger_account.funds_available, member.created, member.updated, membership.activated, membership.trial_ending_soon, membership.updated, payment.authorized, payment.canceled, payment.created, payment.failed, payment.pending, payment.requires_action, payment.succeeded, payout.created, payout.reversed, payout.updated, payout_account.status_updated, payout_method.created, plan.created, plan.deleted, plan.updated, product.created, product.deleted, product.published, product.unpublished, product.updated, refund.created, refund.updated, resolution_center_case.created, resolution_center_case.decided, resolution_center_case.updated, setup_intent.canceled, setup_intent.requires_action, setup_intent.succeeded, shipment.created, shipment.updated, shipping_address.changed, swap.completed, transfer.completed, transfer.created, transfer.failed, verification.succeeded.

Not present: any bounty, bounty_submission, affiliate, partner or content reward event [S4][S11][S30].

### 5D. ID prefixes [S5]

biz_ account, user_ user, prod_ product, plan_ variant, mem_ membership, exp_ experience, app_ app, pay_ payment, ch_ checkout configuration, ldgr_ ledger account, idpf_ identity profile, sacc_ external account, aff_ affiliate, adcamp_ ad campaign, adgrp_ ad group, ad_ ad, bnty_ bounty, btys_ bounty submission, coma_ referred business, icrd_ card, course_ course, file_ file. Also seen in the spec: aovr_ affiliate override [S11], apaf_ product affiliate, bclip_ capture clip, wdrl_ / cofr_ payout IDs, potk_ payout method [S30].

---

## 6. What this means for building a clipper program on Whop rails

Facts only, drawn from the sections above.

- Whop itself exposes no per-view campaign object. Per-view clipping with view tracking, bot scores and rounds lives in Content Rewards, a separate company that uses Whop to fund campaigns and pay creators [S40][S44].
- Whop's native tool for paying for clips is Bounties: fixed reward per accepted submission, escrowed, approval only in the Whop dashboard, no webhooks, poll for status [S4].
- Paying arbitrary amounts to creators from your own system would use Transfers or Payouts, with KYC via Verifications [S23][S30].

---

## 7. UNCONFIRMED items (no public source found)

1. Creator-side steps, statuses, timing, fees and fraud rules for the legacy Whop-hosted Content Rewards app.
2. How reviewer voting, tips and reviewer rewards on Bounties work.
3. A dashboard screen named "Workforce".
4. Any view tracking on Whop Bounties.
5. A per-business affiliate leaderboard, and the screen flow for approving affiliate applications.
6. W-9, W-8 or 1099 handling for Whop earners.
7. A user-facing "Pulse" activity screen.
8. Capital screens, eligibility and terms.
9. Earner-side "levels"; Levels as documented apply to businesses' processing fees.
10. Content Rewards' "Pool" model fields (only described in FAQ, not in the create-campaign article).
11. Whether Content Rewards' 8% verified-organization brand fee appears anywhere other than the fraud article's summary of the costs page.

---

## 8. Notes on source reliability

- docs.whop.com and the OpenAPI spec are Whop's own documentation. The docs say to treat them as the source of truth for API behavior [S29].
- contentrewards.com pages and help.contentrewards.com are published by Content Rewards Inc., the operator. Several are marketing articles that also carry rules; where an article cites a help center page, the help center page was read directly where possible.
- whop.com/blog posts are marketing. The Content Rewards blog post (dated 3 Mar 2025) predates the spin-out and still describes an in-Whop setup [S35b].

---

## 9. Sources

Whop help center and developer docs
- [S1] https://docs.whop.com/memberships-and-access/third-party-apps/content-rewards.md
- [S2] https://docs.whop.com/llms.txt
- [S3] https://docs.whop.com/developer/bounties/overview.md
- [S4] https://docs.whop.com/developer/bounties/run-a-bounty-program.md
- [S5] https://docs.whop.com/developer/concepts.md
- [S6] https://docs.whop.com/affiliates/promote-your-business.md
- [S7] https://docs.whop.com/affiliates/setup-custom.md
- [S8] https://docs.whop.com/affiliates/setup-global.md
- [S9] https://docs.whop.com/affiliates/setup-rev-share.md
- [S10] https://docs.whop.com/manage-your-business/growth-marketing/affiliate-program.md
- [S11] https://docs.whop.com/developer/guides/affiliates.md
- [S12] https://docs.whop.com/affiliates/be-an-affiliate.md
- [S13] https://docs.whop.com/partners.md
- [S14] https://docs.whop.com/developer/partners/overview.md
- [S15] https://docs.whop.com/refer-businesses-to-whop.md
- [S16] https://docs.whop.com/manage-your-business/manage-payouts/instant-withdrawals.md
- [S17] https://docs.whop.com/manage-your-business/manage-payouts/set-up-payouts.md
- [S18] https://docs.whop.com/manage-your-business/manage-payouts/payout-methods.md
- [S19] https://docs.whop.com/fees.md and https://docs.whop.com/payments-and-billing/fees/fees.md
- [S20] https://docs.whop.com/manage-your-business/manage-payouts/troubleshoot-payouts.md
- [S21] https://docs.whop.com/manage-your-business/manage-payouts/pay-your-team.md
- [S22] https://docs.whop.com/manage-your-business/manage-business/analytics.md
- [S23] https://docs.whop.com/developer/verification/overview.md
- [S24] https://docs.whop.com/developer/guides/notifications.md
- [S25] https://docs.whop.com/manage-your-business/products/create-product.md
- [S26] https://docs.whop.com/manage-your-business/payment-processing/set-up-pricing.md
- [S27] https://docs.whop.com/manage-your-business/payment-processing/create-checkout-link.md
- [S28] https://docs.whop.com/manage-your-business/products/create-waitlist.md
- [S29] https://docs.whop.com/developer/platform-map.md and https://docs.whop.com/_llms/en/for-developers/api-reference/current-api.txt
- [S30] https://api.whop.com/api/v1/openapi.json (read 12 Dec 2026; schemas Bounty, WorkforceBounty, BountySubmission, PublicBountySubmission, BountyCaptureClip, BountyTypes, Affiliate, ProductAffiliate, AccountAffiliateProgram, IdentityProfile, PayoutAccount, LedgerActivity, PartnerReferralRequest, PartnerAdvance, PartnerPayoutRate, AccountWithdrawalScheduleControl, Membership; webhooks object)
- [S31] https://docs.whop.com/_llms/en/for-developers/api-reference/legacy-api.txt
- [S32] https://docs.whop.com/manage-your-business/manage-payments/resolution-center.md
- [S33] https://docs.whop.com/manage-your-business/manage-payments/manage-users.md
- [S34] https://docs.whop.com/manage-your-business/manage-payments/send-invoice.md
- [S35] https://docs.whop.com/manage-your-business/growth-marketing/promo-codes.md
- [S38] https://docs.whop.com/api-reference/events/retrieve-the-pulse-feed.md
- [S39] https://docs.whop.com/manage-your-business/growth-marketing/tracking-links.md
- [S59] https://docs.whop.com/manage-your-business/growth-marketing/automated-messaging.md
- [S60] https://docs.whop.com/manage-your-business/growth-marketing/ads.md
- [S61] https://docs.whop.com/whop-finance/cards.md
- [S62] https://docs.whop.com/developer/websites/overview.md
- [S63] https://docs.whop.com/add-apps.md
- [S64] https://docs.whop.com/whop-apps/whop-app-store.md
- [S65] https://docs.whop.com/developer/communities/overview.md
- [S66] https://docs.whop.com/manage-your-business/team-management/manage-team-roles.md
- [S67] https://docs.whop.com/manage-your-business/manage-payouts/subaccounts.md
- [S68] https://docs.whop.com/developer/guides/webhooks.md

Whop blog
- [S35b] https://whop.com/blog/content-rewards/
- [S36] https://whop.com/blog/whop-clips/
- [S37] https://whop.com/blog/whop-levels.md

Content Rewards Inc. (operator of Content Rewards)
- [S39b] https://contentrewards.com/llms.txt
- [S40] https://contentrewards.com/faqs.md
- [S41] https://contentrewards.com/articles/clipping-payouts-explained
- [S42] https://contentrewards.com/articles/how-long-does-clip-review-take
- [S43] https://contentrewards.com/articles/clipping-view-fraud
- [S44] https://contentrewards.com/articles/is-content-rewards-part-of-whop
- [S45] https://help.contentrewards.com/en/articles/15319801-approval-and-review
- [S46] https://help.contentrewards.com/en/articles/16822143-review-submissions
- [S47] https://help.contentrewards.com/en/articles/15319807-write-a-brief-creators-will-follow
- [S48] https://help.contentrewards.com/en/articles/15319800-which-pricing-model-should-i-use
- [S49] https://help.contentrewards.com/en/articles/15319814-submit-a-video
- [S50] https://help.contentrewards.com/en/articles/15319798-fund-your-account
- [S51] https://help.contentrewards.com/en/articles/16746780-connect-your-social-accounts
- [S52] https://help.contentrewards.com/en/articles/16817237-find-and-apply-to-a-campaign
- [S53] https://help.contentrewards.com/en/articles/16822142-create-a-campaign
- [S54] https://help.contentrewards.com/en/articles/15319815-payouts
- [S55] https://help.contentrewards.com/en/articles/16829638-why-your-view-count-does-not-match-ours
- [S56] https://help.contentrewards.com/en/articles/16830149-who-posts-for-you-and-how-they-find-your-campaign
- [S57] https://help.contentrewards.com/en/articles/16829639-your-account-was-suspended-or-you-were-removed-from-a-campaign
- [S58] https://help.contentrewards.com/en/articles/16829640-the-campaign-ended-paused-or-ran-out-of-budget
