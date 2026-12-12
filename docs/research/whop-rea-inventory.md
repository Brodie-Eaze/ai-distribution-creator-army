# Whop web app inventory (clipper and affiliate side)

Captured 2026-12-12 with the rea MCP tools against a signed-out headless Chrome. No login, no form submits, no cookies, tokens or member data recorded. Only field names, enum strings and public constants appear here.

Script base used below: `A/` = `https://whop.com/_web/assets/gha-48941069407-1/`

## 0. How the app is built

- Vite/rolldown build with TanStack Router. Routes are declared in `A/index-B2QXLb-f.js`. Not Next.js.
- GraphQL: POST `https://whop.com/api/graphql/<operationName>`.
- REST: client factory with `{name, key, method, path, query, body, headers}` records. Base `https://api.whop.com/api/v1` (also proxied as `https://whop.com/api/v1`). Some calls send a `Whop-Private-Schema` header and mutating calls send `Idempotency-Key`.
- Realtime: protobuf over websocket, defined in `A/websockets-BR01zsiP.js`.
- Source maps: unavailable on every page analysed.

Page evidence:

| Page | Bundle analysis | Inspect | Result |
|---|---|---|---|
| / | ev_0d5bb12b4c87786d0feeada9762727adeeb0ce44a6ee3d4de5cda7d54038ed9a | ev_68b5da8ff5092d4d121bd7508f2d013c5d2c7f3273e088fcbc6186bb80775512 | home |
| /discover/ | ev_ce8c0fe2070965a5cfaf5718a12a50f5ea148d0ba9b4ea351077db83cf4f147a | ev_9281c06f843b709b19f71e135df5d8ffff5f410510b3edfc563210ab58c8ba31 | redirects to / |
| /content-rewards/ | ev_8c1a623ae1a548f15351a55b6ee80b1524972c858e22e7a3ada7a1b55bfd33d3 | network reload ev_517ba6d64c514935c5327fae324d711362b677fdfb8a2fe22a96b52688509e11 | ordinary store page (route `/_app/$whopRoute`), company biz_Wr1osgF3zLmQDH, slug `contentrewardscc` |
| /workforce/ | ev_6e3fd36968bb170b491ecf35dee2ef9b95e13fca5e02d42febb11b9288394a79 | ev_3b7dd633114578b07405d985746e07c4b3780f5f0c2150383ca91d4e6c2d79e5 | redirects to /?next=/workforce/ |
| /affiliates/ | ev_ba340169ce74949acb022e1f0bc719010ba25fa204946ce1c5630a4318226c8a | ev_23fcde6f9e90eb7bc485a62a57a7a14f7082c4fbb19409b472b0a3439c4dfe49 | redirects to /login/?next=/affiliates/dashboard/ |
| /login/ | ev_486f187b106142087773e134930ec10e1be303a89ee7e9b6615feebc48672dac | | login |
| /partners/ | ev_4ccc3d28e41e52222405ebf8529c3fade4ea4cb5a091622dee18cfb45b7194a6 | | public partners page |
| /dev/levels/ | ev_5a4459207a943f884306845302af709bee2f438f3224277723990d9a7aafa510 | | levels preview |
| /open-advertising-supply-protocol/ | ev_47ddbd1c05e296b639de3192a4529d2232477393be8076d3b232446b91ba0ead | | OASP |
| /content-rewards-terms-of-service | ev_64ae5dc99960e50ba3e490b5209a26401e37dbb9e304766a2278f1f9290682ff | | legal |
| /earnings-terms | ev_c8f1ffeacdee172babffcd3b8c8e332e07606cc89fdee78c07cee6ab486c96dc | | legal |

Lazy chunks fetched as static files through the browser: ev_d6be98173f6ea39a294cd97a01e3f67660e7a925fc6d55fc277dff0dd1935fed (batch 2) and ev_4854fbc6d9b9aef62085f6ce3c5b4334477b8ffd9b4e74be7a434e9468532f4d (batch 3). Public levels API: ev_b2d17da07edcbcd4e630a89e4c7db8adb8e62b74724d579697bcc9adef8aec59.

## 1. Routes (433 route ids in `A/index-B2QXLb-f.js`)

### Clipper and earner (personal)
- `/_app/workforce`, `/_app/workforce/`, `/_app/workforce/$experienceId/$postId` (search params `submission`, `bounty`)
- `/_app/bounties`, `/_app/bounties_/$tag`, `/_app/bounties_/reviewer-portal` (title "Bounty reviewer portal")
- `/_app/open-advertising-supply-protocol` with `/`, `$`, `available/`, `available/$bizId`, `budget/`, `cohorts/`, `leaderboard/`, `my-campaigns/`, `my-campaigns/$bizId`. Search params: `tab=my_campaigns`, runner `user_*`, campaign `adcamp_*`, business `biz_*`
- `/_app/$whopRoute/...` store pages. Content Rewards itself lives here.
- Legal: `/_legal/content-rewards-terms-of-service`, `/_legal/earnings-terms`, `/_legal/payout-terms`

### Affiliates and partners (personal)
- `/_app/affiliates`, `/`, `buyers/`, `buyers/$buyerId`, `buyers/marketplace`, `dashboard`, `partners/`, `partners/$`
- `/_app/partners`, `/`, `business/$businessId`, `dojo`, `start-earning` (steps profile, volume, payment, verification, verified), `user/$userId`, `verified`
- `/dev/levels`, `/dev/partner-advance`, `/dev/partner-dojo`, `/dev/partner-earnings`, `/dev/partner-celebration`

### Money (personal)
- `/_app/home`, `home/activity`, `home/balance/$asset` (+`/activity`), `home/cash/$currency`, `home/crypto/$symbol` (+`/activity`), `home/invest/`, `home/invest/terminal/`, `home/trade/`
- `/_app/cards`, `cards/transactions`; `/_app/invest`, `invest/terminal/`
- `/payouts/$companyId` (overview, balance/cash, balance/crypto), `/payouts/activate/$ledgerId`, `/wdrl_{$withdrawalTag}/`

### Other personal
- `/_app/@me` (`created`, `details`, `joined`, `journey`, `settings/`, `settings/$`, `settings/balance`), `/_app/@{$username}`
- `/_app/messages`, `/_app/chats`, `chats/$chatId`, `chats_/new`
- `/_app/trends`, `trends_/$businessType`, `trends_/$businessType_/$industryType` (+`_/products`), `trends_/leaderboard`, `trends_/products/$productCategory`
- `joined/$`, `experiences/$experienceId`, `apps`, `business-ideas`, `new-business` (+`/work`), `map`, `passkeys`, `/oasp`, `/bug-bounties`, `_network` marketing pages incl. `/network/products/payouts`, `/network/product/partners`

### Business dashboard (`/_app/dashboard/$bizId/...`, 130 route ids)
- Clipper side: `bounties/` (page title "Workforce", search param `create`), `bounties/$experienceId/$postId/`, `bounties/$experienceId/$postId/submissions`
- Affiliates: `affiliates/`, `affiliates/$affiliateId`, `affiliates/external-links`, `affiliates/portal`, `affiliates/revenue-share`, `affiliates/whops`
- Partners: `partners/`, `partners/dojo`, `partners/verified`
- Ads: `ads/`, `ads/$campaignId`, `ads/$campaignId/ad-groups/$adGroupId`, `ads/$campaignId/ad-sets/$adSetId`, `ads/$campaignId/edit`, `ads/create`, `ads/ein-letter`, `ads/settings/`, `ads/sign-agreement`
- Balance and reports: `balance/cash/$currency/`, `balance/credits/`, `balance/crypto/$symbol/`, `balance/usd/`, `reports/balance`, `reports/balance_/activity`, `reports/balance_/statements`, `reports/predicted-vs-actual`
- Rest: activity, analytics (+live), app-store (+$category, apps/$appId), apps/$appId, automations (+$automationId), billpay, boxes, cancelation-reasons, capital (+lender), cards (+onboarding, transactions), connected-companies, developer (api-logs, apps/$appId/{access-passes, agents, builds, oauth, permissions, products, settings, usage, webhooks}, authorized-apps, federated-credentials, webhooks/$webhookId), disputes, events, frontdesk, invest (+terminal), invoices (+$invoiceId, create), links/checkout (+$planId, create), links/tracking, new-site/$websiteId, payments (+$paymentId, authorization, health, rules, setup-intents), products (+$productId, create), promo, resolution-center, settings (+stripe-migrations), subaccounts, support, team (+applications, audit-logs, invites), trade, traffic, users (+$memberId, memberships, people/, people/$identifier), verifications, waitlists, websites (+$websiteId)

## 2. Operations

Totals: 135 REST operations, 138 GraphQL operations (41 mutations), plus the websocket protobuf messages in section 2.4.

### 2.1 Bounties and Workforce (clipper core)

| Op | Method and path | Fields | Source |
|---|---|---|---|
| ListBounties | GET /bounties | query: account_id, user_id, status, business_goal_type, country, experience_id, query, created_after, created_before, order, direction, first, after, last, before | `A/ListBounties-DmIauaUc.js` |
| RetrieveBounty | GET /bounties/{id} | query: affiliate_code | `A/RetrieveBounty-DPYSeKWc.js` |
| UpdateBounty | PATCH /bounties/{id} | body: title, description, allowed_country_codes, gross_reward_amount, accepted_submissions_limit, publish_at, frequency, publish_at_timezone | `A/update-bounty-rest-Cj-UU1et.js` |
| CancelBounty | POST /bounties/{id}/cancel | | `A/types-BfQSEfEP.js` |
| RetrieveBountySubmission | GET /bounty_submissions/{id} | query: account_id, include_worker_stats | `A/RetrieveBountySubmission-BTeoNCMn.js` |
| VoteBountySubmission | POST /bounty_submissions/{id}/vote | headers Whop-Private-Schema, Idempotency-Key; errors 401, 409 | `A/bounties_.reviewer-portal-0-R2V7DO.js` |
| ListBountyVotes | GET /bounty_votes | query: bounty_submission_id, decision, created_after, created_before, order, direction, first, after, last, before | same |
| RetrieveBountiesHome | GET /users/me/bounties_home | Whop-Private-Schema | `A/workforce-DpZQ2Uri.js` |
| ListForum | GET /forums | query: after, before, first, last, product_id, account_id | `A/bounties-CwWwnrII.js` |
| coreApplyForBountyWaitlist | GraphQL mutation | applyForBountyWaitlist(input) returns waitlistStatus | `A/bounties-CwWwnrII.js` |
| coreFetchCompanyBountyWaitlistStatus | GraphQL query | company(id).bountyWaitlistStatus | same |
| fetchBountySubmissionsProofComments | GraphQL query | company.bounty.bountySubmissions{nodes{id claimerForumComments{...}} pageInfo} | `A/_experienceId._postId.submissions-6_vIOlgt.js` |
| coreBountySubmissionClaimerComments | GraphQL query | retrieveBountySubmissionForReview(id){claimerForumComments{content attachments muxAssets gifs}} | `A/bounties_.reviewer-portal-0-R2V7DO.js` |

REST bounty fields read by the Workforce home (`A/workforce-DpZQ2Uri.js`): accepted_submissions_limit, accepted_submissions_per_user_limit, active_claim, allowed_country_codes, available_actions, available_to_earn, budget_amount, business_goal_type, discussion_experience_id, discussion_post_id, experience_id, expires_at, hosting_account, live_count, open_count, min_total_verified_duration_seconds, net_reward_amount, spots_remaining, viewer_accepted_submissions_count, viewer_region_locked. Bounty card link is `/workforce/{experienceId}/{postId}`.

Other bounty fields: viewer_can_moderate, unresolved_submissions_count, cancel_requested_at, scheduled_publish_at, scheduled_frequency (`A/types-BfQSEfEP.js`); gross_paid_out_amount, planned_budget_amount, remaining_live_budget_amount, is_public (`A/bounties-CwWwnrII.js`).

Submission fields (owner view, `A/_experienceId._postId.submissions-6_vIOlgt.js`): status, claimed_at, submitted_at, created_at, denial_reason, internal_status, worker_workforce_standing, viewer_can_manage_workforce, worker{id, username, profile_picture}, latest_proof_livestream_feed{started_at, ended_at, recording_url, thumbnail_url}.

Reviewer portal fields (`A/bounties_.reviewer-portal-0-R2V7DO.js`): decision, rejection_reason_code, rejection_reason_details, viewer_vote, votes_cast, resolved_count, resolved_at, approval_rate, platform_approval_rate, earned_this_week_cents, earned_this_month_cents, total_earned_cents, worker_review_stats, worker_bounty_attempts, capture_clips, proof_livestream_feeds, duration_seconds, video_url, failure_message, funnel_id.

GraphQL fragment `ForumBountyCardPost.bounty` (`A/ForumBountyCardPostFragmentDoc-rimQCpeJ.js`): id title description status scheduledFrequency currency totalAvailable rewardPerUnitAmount acceptedSubmissionsLimit acceptedSubmissionsCount submissionsClosedAt canEdit totalPaid spotsRemaining regionLockedForViewer isStarterBounty allowedCountryCodes createdAt updatedAt commentCount reactionCount viewCount activeProofLivestreamFeeds experience requester.

### 2.2 Ad campaigns for runners (OASP)

From `A/use-runner-campaigns-Bx5peogw.js`:
- ClaimAdCampaign POST /ad_campaigns/{id}/claim (Idempotency-Key; errors 409, 429)
- AbandonAdCampaign POST /ad_campaigns/{id}/abandon
- ListClaimableAdCampaignAccounts GET /ad_campaigns/claimable_accounts (query industry_type, account_id, stats_from, stats_to, time_zone, page, per_page)
- ListHeldAdCampaignAccounts GET /ad_campaigns/held_accounts (query affiliate_user_id, first, after)
- Fields: account_id, account_name, account_logo_url, ad_campaign, ad_group, advertiser_id, affiliate_claimed_at, affiliate_user_id, budget_amount, campaign_budget, campaign_count, campaign_type, claim_id, content_review{status, tags}, country_groups, delivery_status, effective_budget, open_budget, score_breakdown, spend_potential, target_result_event.
- Websocket message `go_fetch_claimable_ad_campaigns` (field 434) in `A/websockets-BR01zsiP.js`.

### 2.3 Affiliates

| Op | Kind | Fields | Source |
|---|---|---|---|
| coreCreateAffiliateApplication | mutation | (companyId, customFieldResponses) returns id status createdAt | `A/use-submit-affiliate-application-DEzgXaUR.js` |
| coreApproveAffiliateApplication | mutation | approveAffiliateApplication(input) returns id status | `A/portal-BsBFrN9W.js` |
| coreDenyAffiliateApplication | mutation | denyAffiliateApplication(input) returns id status denialReason | same |
| coreFetchAffiliateApplications | query | AffiliateApplicationFragment: id status createdAt denialReason user customFieldResponses{question answer} | `A/operations-BLOrOxoL.js` |
| fetchCompanyAffiliates | query | CompanyAffiliate: id totalPlanCount totalOverridesCount companyMember user status affiliateType totalReferrals totalReferralEarnings customerRetention customerRetention90Days totalRevenue mrr activeMembersCount | same |
| fetchRevsharePartners | query | RevsharePartner on AffiliateOverride: id overrideRole fee calculationMethod isCompanyWide totalReferralEarnings affiliate accessPass | `A/revenue-share-BWRog4lI.js` |
| coreCreateRevShareAffiliate | mutation | (companyId, userIdentifier, allocations[RevShareAllocationInput]) returns id | same |
| fetchCompanyUserReferralLogs | query | AffiliateReferralLog: id amount createdAt affiliateType buyerCompanyMember plan{id formattedPrice accessPass} | `A/_affiliateId-QKfJ2h4i.js` |
| coreFetchUserAffiliateCompanies | query | userAffiliateCompanies(first, after, query, status: AccessPassAffiliateStatuses){company clicksCount conversionsCount totalEarned} | `A/useCoreFetchUserAffiliateCompaniesQuery-DS_9SzEr.js` |
| coreGetAffiliateLinksSearch | query | affiliateLinksSearch nodes: id name linkType formattedPrice referralLink convertedUsers createdAt userClicksCount userUsersCount userTotalUsdEarned userConversionRate affiliatePayoutType affiliateRate | `A/company-affiliate-links-table-D_jlBWUX.js` |
| coreFetchHasAffiliateCompanies | query | viewer.user.userAffiliateCompanies(first:1).totalCount | `A/dashboard-DBRiPWbU.js` |
| RetrieveAffiliate | GET /affiliates/{id} | | `A/_affiliateId-QKfJ2h4i.js` |
| ListOverridesAffiliate | GET /affiliates/{id}/overrides | query override_type | same |
| Retrieve/Update/DeleteOverrideAffiliate | GET/PATCH/DELETE /affiliates/{id}/overrides/{override_id} | | `A/revenue-share-BWRog4lI.js`, `A/revshare-percentage-schema-CfiA9hyM.js` |
| RetrieveAccountAffiliateProgram | GET /accounts/{account_id}/affiliate_program | auth false | `A/account-affiliate-program-query-Cn1ZYmzv.js` |

Company queries go through `company.creatorDashboardTable(tableFilters)`. Product fields `globalAffiliateStatus`, `globalAffiliatePercentage` (`A/index-B2QXLb-f.js`).

### 2.4 Content Rewards (websocket protobuf, `A/websockets-BR01zsiP.js`)

No REST or GraphQL op for Content Rewards campaigns was found in client code. The model is only visible in these protobuf messages:
- ContentRewardsCampaign (offset ~34688): id, allow_instagram, allow_tiktok, allow_x, allow_youtube, total_budget, category, content_type, expires_at, pending_submissions_count, requirements, reward_rate_per_thousand_views, status, submissions_count, title, total_paid, file_upload_required, total_view_count, auto_approve_submissions_in_hours, required_description_text, required_creator_bio_link, required_tiktok_audio, required_instagram_audio, fixed_reward_per_submission, total_pending_payouts
- ContentRewardsSubmission (~45069): id, total_paid, total_view_count, content_url, platform, status, campaign_id, platform_post_id, user_id, user, attachments, total_like_count, total_comment_count, total_save_count, total_share_count, total_repost_count
- Bounty (~14784): id, base_unit_amount, budget, reward_per_unit, total_paid, bounty_submissions_count, description, rich_description, title, user, status, allow_instagram, allow_tiktok, allow_youtube, allow_x, allow_payout_multiples, allow_multiple_submissions, reward_unit, experience_id, vote_threshold, bounty_type, total_available, bot_id, accepted_submissions_limit, accepted_submissions_count, spots_remaining, base_unit_reward
- BountySubmission (~24616): id, bounty_id, user, content, denial_reason, status, claimed_at, submitted_at, expires_at, verified_votes_count, rejected_votes_count, latest_proof_summary, experience_id
- Feed wrappers: {campaign, latest_submission, hottest_submission} (~94760); {bounty, latest_submission} (~97331)

Fee proto (`A/common-Rfct2pD3.js` ~86253): percent_of_platform_spend, percent_of_seller_payment, percent_of_content_rewards_campaign_maker, percent_of_content_rewards_earner, with previous_rates and current_rates. Names only, no values in client.

### 2.5 Partners

REST (from `A/partners-CZ7iq70h.js`, `A/partner-referral-requests-9sO-LUbI.js`, `A/RetrievePartnerLeaderboard-C59ojOHF.js`, `A/partner-fees-BIw8HtaD.js`): RetrievePartner /partners/{id}; ListPartnerBusinesses /partners/businesses; Retrieve and Delete /partners/businesses/{id}; ListPartnerBusinessEarnings /partners/businesses/{id}/earnings; RetrievePartnerLeaderboard /partners/leaderboard (period, internal, internal_referrers, first, after); partner_referral_requests List, Create, Accept, Decline, Cancel; ListWhopPartnerEnabledAccounts /accounts/whop_partner_enabled; RetrievePartnerFeeOptions /partners/fee_options.

Metrics: partner_projected_earnings, partner_payouts, partner_volume, partner_businesses, partner_link_clicks. Chart keys include sales, commission_advance, ad_spend, card_interchange, withdrawal, transfer, business_referral, onboarding_reward, partner_reward, verified_partner_referral_payback (`A/use-partners-chart-data-BeEg16OL.js`). Fields new_partner_payout_percentages{sales, adSpend}, partner_org_payout_percentage, partners_avg_earnings_30d.

### 2.6 Payouts, ledger, balances

CreatePayout POST /payouts; CreatePayoutQuote /payouts/quotes; payout methods List, Create, Delete; supported_methods; paypal_link_sessions; plaid_link_tokens; RetrieveLedgerAccount /ledger_accounts/{id} (`A/RetrieveLedgerAccount-BHUNX4c0.js`); ListAccountReserves; RetrieveAccountFees; RetrieveUserFees; ListFinancialActivity /financial_activity; GetFinancialReport. GraphQL coreFetchWhopPaymentsAccountStatus, fetchViewerUserWhopPaymentsInfo.

WhopPaymentsLedgerAccount fields: reservePercentage, reserveDelayDays, withdrawalFrequency, instantPayoutFee, balanceCaches{balance pendingBalance reserveBalance totalWithdrawableBalance}.

164 financial line types (`A/ListFinancialActivityRequestLineTypesItem-CUnM7cgZ.js`). Clipper and affiliate relevant ones: partner_grant_reward, onboarding_reward, levels_rebate, platform_affiliate_payment, ad_publisher_payout, payment_revshare_payout.

### 2.7 Notifications

ListNotificationBadges /notifications/badges; ListNotificationTopics; MarkNotificationsRead; RetrieveNotification; /users/me/preferences/notifications (list topics, list experiences, set) (`A/use-notification-counts-Cfa1kisQ.js`). GraphQL fetchSimpleNotificationPreference, coreFetchAiChatNotificationBadges. Notification scope enum (`A/notifications.enums-DRaFPDrB.js`): UNKNOWN, GENERIC, EXPERIENCE, COMPANY, COMPANY_TEAM, ACCESS_PASS.

### 2.8 Levels

ListLevels GET /levels and ListLevelRules GET /levels/rules, both `auth:false` (`A/level-rate-states-DN4GWJh7.js`). Fields: level, minimum_points, unlocks, unlock_step_points, unlock_step_discounted_volume, fees.card_processing{percentage, fixed, region, regions, adjustable}. Level status values: current, unlocked, already_lower, next, future.

### 2.9 Permission scopes (`A/index-B2QXLb-f.js`)

content_rewards: basic:read, basic:export, create, update, delete, moderate_submission. bounty: basic:read, create, update, submission:create, submission:delete, submission:vote, capture_clip:create, capture_clip:complete, capture_clip:discard. affiliate: basic:read, create, update. partner: basic:read, create, fees:update, commission_advance:accept, commission_advance:update, referral_request:* , invite:create, handoff. payout: account:read, account:update, withdraw_funds, transfer_funds, destination:read, withdrawal:read. Webhook scopes include webhook_receive:payout_accounts, webhook_receive:withdrawals, webhook_receive:ad_campaigns.

## 3. Enums and status strings

Protobuf enums, confirmed by fromJSON mapping in `A/websockets-BR01zsiP.js`:
- Bounty status: UNKNOWN_STATUS, PUBLISHED, ARCHIVED
- Bounty reward_unit: UNKNOWN_REWARD_UNIT, PER_SUBMISSION, PER_VIEW
- Bounty bounty_type: UNKNOWN_TYPE, CLASSIC, USER_FUNDED, WORKFORCE
- Bounty submission status: UNKNOWN_STATUS, PENDING, APPROVED, DENIED, CLAIMED, SUBMITTED, EXPIRED, UNCLAIMED
- Content rewards campaign status: UNKNOWN, ACTIVE, PENDING, EXPIRED, ARCHIVED
- Campaign content_type: UNKNOWN_CONTENT_TYPE, UGC, CLIPPING, FACELESS, OTHER_CONTENT_TYPE
- Campaign category: UNKNOWN_CATEGORY, CREATOR, BRAND, INFLUENCER, STREAMER, MUSICIAN, OTHER, ECOMMERCE, LOGO, MUSIC, PODCAST, SOFTWARE, STREAM, ENTERTAINMENT, PRODUCTS, PERSONAL_BRAND
- Content rewards submission status: UNKNOWN, PENDING, APPROVED, REJECTED, FLAGGED
- Platform: UNKNOWN_PLATFORM, INSTAGRAM, TIKTOK, X, YOUTUBE
- Proof recording status: RECORDING, PROCESSING, COMPLETED, FAILED

REST and UI strings:
- Bounty business_goal_type: clipping, post_engagement, owned_account_growth, ugc_content, local_activation, data_capture (`A/workforce-DpZQ2Uri.js`; `other` is the fallback in `A/use-bounty-draft-BoHi5ObF.js`)
- Bounty frequency: once, hourly, daily, weekly, monthly (`A/bounty-schedule-_Gf3xEk5.js`). Schedule errors: past, too_far
- Bounty display state, derived client side: open, scheduled, completed, cancelled, unavailable. archived maps to completed when spots remaining is 0, else cancelled. INFERRED that canceled (REST) is the server spelling and cancelled the UI label.
- Bounty submission REST statuses seen in owner filters: pending, claimed, submitted, approved, denied, rejected, awarded, remaining, closed, completed (`A/_experienceId._postId.submissions-6_vIOlgt.js`). Some of these are chart keys (awarded, remaining), not statuses. INFERRED.
- Reviewer vote decision: accept/deny actions (`accept_submission`, `deny_submission` analytics); vote outcome strings achieved, not_achieved; submission state `submitted`
- Rejection reason codes: requirements_not_met, missing_or_unclear_proof, wrong_or_unrelated_submission, fake_or_manipulated_proof, policy_or_safety_issue, other (`A/bounties_.reviewer-portal-0-R2V7DO.js`)
- Workforce standing: joined, invited, pending, not_joined (`A/use-bounty-workforce-toggle-9vHcPQrc.js`, `A/bounties-CwWwnrII.js`)
- Bounty waitlist use cases: ugc "User-generated content (UGC)", affiliate "Affiliate campaigns", marketing, sales, other (`A/bounties-CwWwnrII.js`)
- Ad content review status: in_review, reviewed (`A/use-runner-campaigns-Bx5peogw.js`)
- Affiliate application status: pending, approved, denied (`A/portal-BsBFrN9W.js`)
- GlobalAffiliateStatuses: disabled, enabled. AffiliateReferralLogTransactionTypes: earning, reversal
- PayoutAccountStatuses: connected, disabled, needs_completion (`A/PayoutAccountStatuses-CDvUUJhf.js`)
- Partner tiers: first, second, blueprint. Commission advance: offered, funded, completed, clawed_back. Partner status: active

## 4. Constants (exact, with source)

Content Rewards: no CPM value, no minimum views and no fee percentage exist in the client code. Only the field names `reward_rate_per_thousand_views`, `auto_approve_submissions_in_hours`, `fixed_reward_per_submission` and the four `percent_of_content_rewards_*` fee fields. Those values come from the server per campaign.

Bounty draft reward guidance, `A/use-bounty-draft-BoHi5ObF.js`:
- `var we=30` is the minimum sample size before a goal-specific band is used.
- Global fallback: `{sampleSize:1966,rewardP25:1,rewardP50:3,rewardP75:10,rewardP90:30,medianEarners:4,medianBudget:15}`
- clipping: `{sampleSize:71,rewardP25:1,rewardP50:3,rewardP75:6,rewardP90:25,medianEarners:2,medianBudget:10}`
- post_engagement: `{sampleSize:136,rewardP25:.25,rewardP50:.5,rewardP75:1,rewardP90:25,medianEarners:10,medianBudget:9.45}`
- ugc_content: `{sampleSize:35,rewardP25:2.25,rewardP50:5,rewardP75:5,rewardP90:10,medianEarners:3,medianBudget:12}`
- owned_account_growth: `{sampleSize:11,...,rewardP50:3,...,medianEarners:20,medianBudget:50}`; local_activation `{sampleSize:6,...,rewardP50:10,...,medianBudget:112.5}`; data_capture `{sampleSize:9,...,rewardP50:5,...,medianBudget:5}`; other `{sampleSize:507,rewardP25:1,rewardP50:3,rewardP75:10,rewardP90:20,medianEarners:5,medianBudget:20}`
- The UI shows P25 to P75 as the suggested USD reward range per unit (`lowUsd`, `highUsd`, `medianUsd`). INFERRED that these are snapshot stats baked into the build.
- Bounty title `maxLength:100`; another limit `var ve=5e3` (INFERRED character limit for description); `q=500` (use not traced).
- `min_total_verified_duration_seconds` is shown in hours: `Math.round(n/3600)` (`A/workforce-DpZQ2Uri.js`).

Affiliates:
- Global affiliate percentage input: `min:0, max:90`, placeholder `30` (`A/whops-DVim4uZr.js`).
- Revshare percentage schema: positive, max 100 (`A/revshare-percentage-schema-CfiA9hyM.js`).

Partners, `A/partner-fees-BIw8HtaD.js`: `c=30,l=1,u=2.7,d=6` used as defaults salesCommission 30, adsCommission 1, cardFee 2.7, bnplFee 6; `h=365`.

Levels, live from GET https://whop.com/api/v1/levels and /levels/rules (ev_b2d17da07edcbcd4e630a89e4c7db8adb8e62b74724d579697bcc9adef8aec59):

| Level | minimum_points | Card fee US % | EU % | BR % | unlock_step_points |
|---|---|---|---|---|---|
| 0 | 0 | 2.7 | 2.7 | 8.0 | 500 |
| 1 | 5,000 | 2.6 | 2.2 | 7.7 | 10,000 |
| 2 | 100,000 | 2.4 | 1.7 | 7.2 | 50,000 |
| 3 | 500,000 | 2.1 | 1.4 | 6.6 | 100,000 |
| 4 | 1,000,000 | 1.8 | 1.1 | 6.0 | 250,000 (unlocks trends) |
| 5 | 2,500,000 | 1.5 | 0.9 | 5.4 | 1,000,000 |
| 6 | 10,000,000 | 1.2 | 0.7 | 4.8 | 3,000,000 |
| 7 | 30,000,000 | 0.9 | 0.5 | 4.2 | 5,000,000 |
| 8 | 50,000,000 | 0.6 | 0.3 | 3.8 | 7,500,000 |
| 9 | 75,000,000 | 0.3 | 0.15 | 3.4 | 10,000,000 |
| 10 | 100,000,000 | 0.0 | 0.0 | 3.0 | 10,000,000 |

Level 0 regional card fees: ca, eu, uk, au 2.7; co, mx, cl, ar 2.9; pe 4.9; br 8.0. Level 0 unlock_step_discounted_volume 50.00 USD.

Point rules: cards 10 points per 1 USD; ads 10 per 1 USD; trading 1 per 1 USD; partners 1 point per 3 referred points. Client copy in `A/levels-format-DBfLsSPe.js`: `l={cards:10,ads:10,trading:1}`.

Not real values: `/dev/levels` preview data and `withdraw-journey-demo` fees are demo fixtures. Ignore them.

Other: trends thresholds `{minPrevious30DayGmv:4e4,minBusinesses:10}` and `{minPrevious30DayGmv:1e4,minBusinesses:5}` (`A/index-B2QXLb-f.js` ~757060). Ads defaults ageMin 18, ageMax 65, countries US, CA, GB, AU.

## 5. Content Rewards page network shape (signed out)

From ev_517ba6d64c514935c5327fae324d711362b677fdfb8a2fe22a96b52688509e11. Shapes only. Responses held member usernames, which are left out.
- coreFetchCompanySocialLinks: publicCompany{id socialLinks{id website url title order}}
- coreFetchCompanyMembersList: retrieveCompany.members{nodes{id profile{id createdAt name username roles lastSeenAt isFollowedByViewer profilePicture}} totalCount}
- coreFetchCompanyTeamUsers
- GET /api/v1/accounts/biz_Wr1osgF3zLmQDH/tracking_pixels returns {pixels:[]}

## 6. Gaps

- Signed out, so no authenticated response bodies. Every field list comes from client code.
- About 2,700 lazy chunk names exist; 32 clipper and affiliate chunks were fetched and read. Others (bounty create form internals, workforce reviewer onboarding, Content Rewards app UI) were not.
- The Content Rewards campaign UI is an embedded app (`content_rewards` internal identifier). Its own code was not reached, so the campaign REST or GraphQL ops are unknown.
