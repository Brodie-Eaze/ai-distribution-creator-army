# Content Rewards master teardown

Compiled 12 Dec 2026 from six read-only research passes plus a completeness pass (sections 2.12, 4.6, 5.16 to 5.20) on contentrewards.com, docs.contentrewards.com, help.contentrewards.com and the public sitemaps. Nobody signed in, signed up, connected an account, joined or applied to a campaign, submitted a link, paid or withdrew. No cookies, tokens, emails or other people's usernames are recorded here.

Source tags:
- [code] shipped JavaScript or rea evidence. Chunk files live under `https://contentrewards.com/c/_next/static/chunks/` (creator zone) or `https://contentrewards.com/_next/static/chunks/` (root zone) unless a full URL is given. The main RPC client is `1whicd-gl0nu6.js` in the creator zone.
- [page] rendered public page text, public HTML, sitemaps, robots.txt and unauthenticated HTTP probes of public URLs (status codes, headers and JSON from signed-out GETs).
- [docs] docs.contentrewards.com (OpenAPI `2026-10-01`, llms.txt, llms-full.txt, agents.md, mcp-tools.json) and the Intercom help center at help.contentrewards.com. Help articles are cited by number where known.

INFERRED marks a reading no source states outright. Section 9 lists what is still UNCONFIRMED.

rea evidence ids used:
- ev_e3a0aa8b216f8800913b55f1cb45a28bb6b1a23b4de8e09f0ca751779c387018: analyze_web_bundle on `/login` (62 scripts).
- ev_a40cf1cb8906a2fab0d7dc9ab7d95ec382317668c09c39e5649df84b31f6a0ce: inspect_web_page on `/c/get-started`, redirected to `/login?role=creator&intent=signup`. No XHR captured.
- ev_d114e7302393df97cdccab8885ba18802449e0e2886dd51a83d4dae9215b11cb: analyze_web_bundle on discover (89 scripts, no source maps).
- ev_3820602d02913fe3a281c6437aaf3edfee0cd2b53d6941189882787079ecd7ac: inspect_web_page on a campaign page (passive attach, 0 requests).
- ev_d458c220d28af11e5110388969dba0c86d619631ed9b511377338cb73583ae69: analyze_web_bundle on `/c/submissions`.
- ev_f0e04ffec71f6ee66f1eec1cc8e1340ddc7ed4341fc4b1716d3e4b8e1dce7d35: analyze_web_bundle on `/c/campaigns` (79 scripts, no source maps).
- ev_136589e582091ced80dd2127009b879fbc7f114e49aeb9edac89ce4b20e82f9d: inspect_web_page on `/c/partner` signed out (shell only).
- ev_a647f666482c1e22bd342172dc62ca775d9fd2668772d5d80ef7b6c01aade327: analyze_web_bundle on `https://contentrewards.com/` (homepage).
- ev_a2055de74312e195d4dd1c4e88c152fd1d4abe6c5b1a0db5f2f07053a3dba50d: analyze_web_bundle on `/c/giveaway`, redirected to `/login?role=creator&next=%2Fc%2Fgiveaway` (69 scripts).

Source maps: none for app code. Only two PostHog maps were served [code ev_a647f666].

---

## 1. Product overview and actors

### 1.1 What it is
- A marketplace where brands fund campaigns and creators earn on approved social posts. Four payout models: CPM (per 1,000 counted views), per post, retainer (fixed per cycle) and pool (a share of a pot split by counted views) [docs][code module 759342].
- Run by Content Rewards Inc., a "Delaware company set up June 5, 2025", Beverly Hills, CA. It started on Whop in late 2024 and launched its own app in August 2026 [page /about].
- Footer: "Run by Content Rewards Inc., independent of Whop. Whop processes payouts." [page /pricing, footer].
- Whop's role: brand funding checkout, creator withdrawals to the Whop balance, Whop-embedded app mode under `/c/:experienceId/…`, and Whop identity handoff [code][docs][page].
- Marketing claims, as stated, not verified: "3M+ creators signed up", "600,000+ have posted", "$18M+ paid to creators", "1,900+ brands and agencies", "6,000+ funded campaigns" [page /about]; "200 agencies", "24/7 support" [page /pricing]; Discover "2M monthly visits", case study "zero to 100,000 clips in 40 days" [page /agencies].
- App version at time of read: `{"version":"2.1.509"}` from `/c/api/app-version` [page].
- Brand colours: Orange #FF6207, Charcoal #252525, White, gradient #FF6207 to #FB7F2F [page /branding].

### 1.2 Stack
- Two Next.js apps. Root zone at `/_next/static/chunks/*`; creator zone with basePath `/c` at `/c/_next/static/chunks/*`. Turbopack, React, zod schemas [code ev_d114, ev_f0e04ffe].
- Served through CloudFront and OpenNext: headers `x-opennext: 1`, `x-powered-by: Next.js` [page].
- Root `/login` is prerendered (`x-nextjs-prerender: 1,1`, `x-nextjs-cache: HIT`, `s-maxage=31536000`, `x-nextjs-stale-time: 180`). `/c/*` pages are `private, no-cache, no-store` [page].
- API client is a Hono `hc` typed proxy, `I(baseUrl,{fetch,headers})`, base `` `/api/${service}` `` from module 901751. Services: analytics, application, auth, campaign, ledger, organization, partner, payments, platform, submission, user [code 1whicd-gl0nu6.js]. Live root is `https://contentrewards.com/api/<service>/…`; the `/c/api/campaign/…` path returns the HTML shell [page].
- Next server actions are used heavily (`next-action` header, `createServerReference`) [code].
- Vendors: PostHog behind first-party `/ingest/` and `/c/ingest` (us.i.posthog.com), Sentry (`ingest.us.sentry.io`, env production, tunnel `/c/monitoring`), Google Tag Manager `GTM-TPZG265Q`, Ahrefs analytics, gt-next i18n (`api.gtx.dev`, `cdn.gtx.dev`, timeout 6e4 ms) [code][page]. Help center on Intercom [docs]. Homepage dns-prefetches `cdn.sanity.io` and preconnects to `crusercontent.com`; article pages show no Sanity image URLs, so Sanity use is INFERRED (weak) [page].
- Public developer API at `https://api.contentrewards.com/v1` and an MCP server at `https://mcp.contentrewards.com/mcp` [docs].

### 1.3 Actors
| Actor | What they do | Source |
|---|---|---|
| Creator (clipper, UGC, editor, influencer) | Connects social accounts, joins or applies, posts, submits, earns, withdraws, appeals | [code][docs] |
| Brand organization | Creates and funds campaigns, reviews applications and submissions, refunds unspent budget | [code][docs] |
| Organization roles | Owner, Admin, Moderator (code and API), plus Member in the Org Terms. "The last Owner cannot be removed or demoted." No view-only role | [code][docs][page Org §11.1][docs 15319822] |
| Verified organization | Org flag `Verified`: 8% fee, per-post settlement within minutes, rejections not appealable | [page /brands-terms][docs] |
| Brand account (`bra_`) | Read-only reporting identity for a client brand; roles admin, member; never sees rates, fees, spend or creator earnings | [docs] |
| Agency | Runs one organization per brand; can act for a brand through `delegated/*` routes; own fee separate from the budget | [code][docs 15319822] |
| Partner | Refers creators (track A) or introduces businesses (track B) for a share | [code][page /partner-terms] |
| Community or hub owner | Public profile at `/<handle>` with Join Discord or Join Whop, campaign list and campaign record | [page /reach][code] |
| Content Rewards staff | Fees per campaign, review holds, fraud cases, bans, appeals, refunds, discover curation, impersonation, partner credits, deals | [code admin.*][docs][page] |
| Third-party fraud provider | Produces the 0 to 100 Bot Score | [page Creator §9.1, Privacy §6.1] |
| Whop | Funding checkout, payout rail, embedded app host | [code][page] |
| API and MCP clients | Org API keys, OAuth apps, AI agents (known clients claude, claude-code, chatgpt, codex, cursor, vscode, zed, goose, gemini-cli, grok) | [code][docs] |

---

## 2. App map

### 2.1 Root zone, static (46) [code]
`/ /about /agencies /articles /auth/google/confirm /book-a-demo /book-a-demo/start /branding /brands-terms /careers /confirmation /copyright /cpm-calculator /creators /dev/onboarding /dev/routes /dev/whop-embed /discord /embed/qualify /faqs /ftc-compliance /get-started /gta6-contest-rules /home /launch-a-campaign /login /news /onboarding /partner-terms /partners /partners/introductions /partners/introductions/new /partners/payouts /partners/sign-in /press /pricing /pricing/creators /privacy-policy /pro-creators /refer /refer/request /signup /sitemap /terms /updates /webinar`

Also referenced: `/create-campaign` and `/webinar` in the support-widget exclusion list, and a theme route list `["/brands-terms","/careers","/copyright","/discover","/ftc-compliance","/gta6-contest-rules","/login","/onboarding","/partner-terms","/privacy-policy","/terms"]` with key `cr-home-theme` [code 1y5pl1jzgcqfa.js].

### 2.2 Root zone, dynamic [code]
`/articles/:slug /case-study/:slug /partners/introductions/:id /partners/welcome/:token /pay/:token /share/:token /share/report/:token /share/report/:token/submissions`

Brand and community vanity profiles at `/<handle>` [page sitemap-hubs.xml][code 1ljh6snea30td.js].

### 2.3 Root route handlers [code]
- `POST /login/code {attempt, crSessionId, email}`; may return `passwordRequired`, which switches to `POST /login/password`.
- `POST /login/verify {attempt, crSessionId, email, next, otp}`.
- `POST /login/google {campaign, next, role}`, 15 s timeout. Then `/auth/google/confirm` and `POST /auth/google/confirm/continue`.
- `GET|POST /discord/connection`; a 401 sends the user to `/login?next=/discord`.
- `POST /sign-out`; clears localStorage and sessionStorage keys `cr-account-pill, cr-brands-directory, cr-query-cache, cr_get_started_v1, cr-support-chat-drafts`.
- `POST /session-refresh` (SessionRecovery hook).
- `GET /session-profile`: `no-store`, 5 s timeout, 3 tries, backoff 300 ms x n, no retry on status under 500. Fields used: email, avatarUrl, displayName, id, name [code 23qltqmriy4u9.js].
- `POST /feedback {category, message, page, path}` returns `{success, error}`; only category `"other"` recovered [code 1y5pl1jzgcqfa.js].
- `POST /api/leads/intake {source:"Brand Hero - Get Started", workEmail, ...attribution}` with `keepalive:true`, then `router.push("/book-a-demo/start")`. Attribution keys `utm_source, utm_medium, utm_campaign, utm_term, utm_content, referrer, referrerDomain` [code 00898j5rd52fx.js, ev_a647f666].
- `/api/geo`, `/api/share/report/…` [code].

### 2.4 Creator zone `/c`, static (27 plus extras) [code]
- Creator: `/c /c/home /c/discover /c/discover/black-friday /c/campaigns /c/submissions /c/drafts /c/earnings /c/finance /c/analytics /c/pages /c/giveaway /c/settings /c/support /c/onboarding /c/get-started /c/unsubscribe /c/delete-account /c/connect/done /c/connect/payouts-return`.
- Partner: `/c/partner /c/partner/earnings /c/partner/get-started /c/partner/introduce /c/partner/payments /c/partner/people /c/partner/settings`.
- Also in route tables: `/c/gta`, `/c/black-friday`, `/c/monitoring` (Sentry tunnel), `/c/ingest` [code ev_f0e04ffe]. `/c/login` returns 200 with an empty "Campaigns" shell and robots `noindex` [page].

### 2.5 Creator zone, dynamic [code]
- `/c/campaigns/:campaignId`, `/c/discover/:category`, `/c/get-started/campaign/:campaignId`, `/c/invite/:token`, `/c/invite/community/:token`, `/c/profiles/:key`.
- Partner: `/c/partner/join/:handle/welcome`, `/c/partner/people/businesses/:introductionId`, `/c/partner/people/creators/:attributionId`.
- Whop-embedded mirror `/c/:experienceId/…` for home, discover, campaigns, campaigns/:campaignId, drafts, earnings, submissions, analytics, settings, support, profiles/:key and the partner pages.

### 2.6 Creator zone route handlers [code]
`/c/api/identity/${provider}` (GET, no-store, fallback server action `listIdentityAccounts`), `/c/api/discover-pages/claim` (POST only, GET is 405 [page]), `/c/api/app-version`, `/c/api/beacon` (GET is 405 [page]; INFERRED POST only), `/c/ingest` (PostHog; `/c/ingest/decide` returns 200 [page]), `/ingest/t` (telemetry sink).

### 2.7 Brand console inside `/c` [code]
- Campaign console tabs: `details | finance | submissions | drafts | applicants | invites | creators | analytics | history`.
- Builder wizard sections: `details | configuration | cpmBonus | deliverables | requirements | creatorDetails | preview | application | other`. Wizard entry: `model_picker | template | empty_state | scratch | resume | edit | duplicate`.
- Org settings tabs: `organization | community | team | integrations | experiences | developers`.
- Campaign detail tabs (public): `overview | leaderboard | analytics` [code 1ljh6snea30td.js].
- Creator settings tabs: Profile, Accounts, Notifications. Support tabs: Inbox, Waiting, Done [page].
- Submissions page tabs: Clips or Retainer, then Approved, Pending, Rejected. Earnings sections: Queued ("Still accumulating:"), Arriving, Received [page][code].

### 2.8 Discover routes
- Hubs: `/c/discover/{clipping,ugc,tiktok,youtube,instagram,x,high-paying,music}` [page sitemap-hubs.xml]; `/c/discover/gta6` seen [page].
- Reserved slugs: `clipping, ugc, tiktok, youtube, instagram, x, high-paying, game, creator, brand, black-friday, all, beginner, for-you, grid, home, new, saved, search, top-searched, trending` [code module 68910, 3v2rz3i9tgcet.js].

### 2.9 Status probes (signed out) [page]
- `/c/get-started` 307 to `/c/get-started/enter` 307 to `/login?role=creator&intent=signup`. The 307 is `application/json` with `vary: rsc, next-router-state-tree…`.
- 200 shells: `/c/login`, `/c/onboarding`, `/c/home`, `/c/settings`, `/c/delete-account`, `/c/unsubscribe`, `/c/support`, `/c/invite/`, `/c/invite/community/`, `/c/connect/done`, `/c/submissions`, `/c/drafts`, `/c/earnings`, `/c/analytics`, `/c/profiles/`. In headless Chrome `/c/earnings` redirected to `/login?role=creator&next=%2Fc%2Fearnings`.
- `/c/finance` returns 500.
- `/blog` 308 to `/articles`.

### 2.10 Sitemaps and robots [page]
- `/sitemap.xml` is an index of 4 files: `sitemap-pages.xml` (23 URLs), `sitemap-articles.xml` (238 `/articles/*`, lastmod 2026-11-08 to 2026-12-12), `sitemap-hubs.xml` (33), `sitemap-campaigns.xml`.
- `sitemap-campaigns.xml` returned 786 `/c/campaigns/<uuid>` URLs with lastmod on one read and "Campaign sitemap temporarily unavailable" on another.
- sitemap-pages: `/ /articles /creators /agencies /pricing /launch-a-campaign /pricing/creators /cpm-calculator /book-a-demo /careers /about /faqs /press /discord /branding /pro-creators /terms /privacy-policy /brands-terms /partner-terms /gta6-contest-rules /ftc-compliance /copyright`.
- sitemap-hubs: the 9 discover pages plus 24 handles: artist-influence, reach, cliplaunch, sound-network, bloxclips, the-clip-ship, clip-farm, clip-influence, clipping-culture, cliphaus, virality, arabic-clipping, syndicate, clippedin, clipup-official, shuffle-clipping, clipix, cliphouse, bounty, evangelist, creatorxchange, kyro-clips, french-clipping, yomi-denzel-clipping.
- robots.txt disallows `/api/ /book-a-demo/start /confirmation /dev/ /home /onboarding /partners /refer /session-profile`. The AI-crawler group (GPTBot, ClaudeBot, PerplexityBot and others) also gets `/share/`.

### 2.11 Marketing shell [page]
- Top nav: logo, Brands (`/`), Creators, Discover (`/c/discover`), Solutions (dropdown), Resources (dropdown), Sign in, Book a Call (`/book-a-demo`), Launch a Campaign. Banner "Are you a creator? Click Here to Start Earning" to `/c/get-started/enter`. Dropdown contents are not in SSR HTML.
- Footer: Creators, Agencies, Brand Kit (`/branding`), Pricing, About, Guides (`/articles`), Cookie settings, Privacy, Terms, Copyright, plus TikTok, X, Instagram, YouTube, LinkedIn and Discord links.
- Assets: `/files/content-rewards-brand-kit.zip` (4.6 MB), `/assets/branding/*` logos and app tiles.

### 2.12 Pages dissected in the completeness pass [page, signed-out GET 12 Dec 2026]
- `/creators`: hero "Get paid to clip videos and create content"; a live strip of campaign cards showing spent over budget, creator count and rate per 1K; an estimator "Paste your video and see estimated earnings" with a sample "Net payout"; a paid-to-creators ticker with Last week, Last month, All time; a sort menu (Featured, Budget, CPM, Paid out, Creators, each highest to lowest); four campaign kinds (Clipping, Sound, Logo, UGC on camera or faceless); testimonials with earnings claims; "It only takes 12 clicks to make your first dollar"; the creator FAQ. Testimonial figures are company claims, not verified.
- `/pro-creators`: "Invite only", "picked by our team", and creators can apply. Each applicant gets their own goal and deadline. Step 1 submit clips by the deadline ("Any campaign counts"), step 2 earn the goal from those clips (clips submitted by the deadline count even if they pay later), step 3 staff check the clips. Perks: a Pro Creator badge brands and agencies see, being reviewed first by some campaigns, a members-only Discord with coaching and live calls; "Coming soon": first dibs on exclusive campaigns and weekly bonuses. No goal amount is published.
- `/refer`: business introduction programme, invite only. "You earn 30% of our profit on everything they spend, for as long as they keep spending", paid monthly; rate or terms can change for the future with notice and never reduce what is already earned; either side can end it; no cost. Distinct from the creator affiliate programme, which "pays on what a referred creator earns". Compare Partner Terms Schedule B in section 6, which words the base as the org fee and creator fee CR keeps.
- `/partners` redirects to `/partners/sign-in`: email plus six-digit code, "Only partners the team has approved can sign in."
- `/faqs`: brand-side answers. "Every submission carries a bot likelihood score before anyone approves it"; "We are also rolling out independent view verification with an outside company that checks view counts separately from us, currently in beta with selected agencies"; top-ups allowed while scheduled, active or paused; pay at checkout or from an existing balance; reporting covers views, approved submissions, likes, comments and effective CPM by campaign, platform and day, CSV export and a shareable live link; an agency account holds each client brand with its own campaigns, budget and settings; team roles owner, admin, moderator, member; "a seven day window to approve, reject or ask for changes"; refunds deduct approved creator payouts first.
- `/launch-a-campaign`: "Fund it in Content Rewards. It goes live once paid." "choose Fund & launch and pay by card, bank or crypto. The total includes processing". This conflicts with the Whop-only funding wording in 5.2 and the docs; see section 9.
- `/press`: press kit with company facts (Beverly Hills, CA; "$18M+ paid to creators across 6,000+ funded campaigns; 3M+ creators signed up"), SVG logos and official accounts.
- `/careers`: three openings, Customer Success Manager, Sales (closer), Senior Engineer, all Global, full time.
- `/embed/qualify`: lead qualifier. Role Brand or Agency; goal Views, Sales, Users or Traffic; investment $500 to $5000, $5k to $10k, $10k to $30k, $30k+.
- `/confirmation` (after a booked demo): "Discovery demo", 20 minutes, invite arrives within 2 minutes; a "Claim your account" form with work email, first and last name and intent (Launch UGC campaigns, Find creators, Affiliate program, Agency services). Not submitted.
- Redirects: `/webinar` 307 to `/book-a-demo`; `/news` 301 to `/articles`; `/updates` 307 to `/`; `/home` 307 to `/login?next=%2Fhome`.
- `/c/giveaway` signed out redirects to `/login?role=creator&next=%2Fc%2Fgiveaway`; 69 scripts, none naming giveaway; the RPC client has no `giveaway` string [code ev_a2055de74312e195d4dd1c4e88c152fd1d4abe6c5b1a0db5f2f07053a3dba50d][code 1whicd-gl0nu6.js]. `/c/pages` and `/c/analytics` return 200 shells and were not opened signed in.

---

## 3. Data model

### 3.1 Identifiers and money (public API) [docs]
- IDs are opaque, up to 255 chars, path regex `^<prefix>_[0-7][0-9a-hjkmnp-tv-z]{25}$`. Prefixes: `org_ bra_ cmp_ sub_ cr_` (legacy `cre_`) `app_ crs_ mde_ whe_ evt_ whd_ key_ fbk_ req_ pay_ cr_app_ whsec_`. A brand creator `id` has no prefix and is campaign-scoped.
- Money is `{value:int, currency:"usd"}` in cents. Null is never 0.
- Times are RFC 3339 UTC with milliseconds; `created_at` whole seconds with ties broken by id; dates `YYYY-MM-DD` UTC.
- Enums are extensible; unknown values are treated as "other".
- The app uses cents and basis points throughout: `budgetCents, budgetSpentCents, rateCents, baseRateCents, topRateCents, restOfWorldRateCents, cpmMinRateCents, cpmMaxRateCents, minPayoutCents, maxPayoutCents, maxPayoutNetCents, capCents, defaultCapCents, creatorFeeBps, creatorFeeCents, rateBps, shareBps, topShareBps, budgetProgressBps, holdDays, paidViewDays, botMonitoringDays, viewsToMinimum, postCap` [code].

### 3.2 Campaign
App card (discover list) fields [page]: `banner, budgetCents, categories[{id,name}], cpmMaxRateCents, cpmMinRateCents, createdAt, description, geoPriced, id, launchDate, listedAt, metrics{approvedSubmissionCount, budgetProgressBps, budgetSpentCents, chartPoints, creatorCount, metricsUpdatedAt, paidOutCents, topClips, topEarners, totalViews}, name, organizationExperienceId, organizationId, organizationLogoUrl, organizationName, organizationProfileHandle, organizationVerified, payouts[{maxPayoutCents,minPayoutCents,payoutType,platform,rateCents}], payoutType, platforms, primaryPayoutCents, private, referenceMaterials, requiresApplication, retainerSpotsTotal, status, updatedAt, briefCounts{contentRules,creatorRequirements,references}`.

Also read by code: `group{id,name,cover,description,campaignIds,summary{rates,pool{budgetCents,split}}}`, `coBrand`, `bonus{live,rateCents}`, `retainerCycleLength`, `metrics.poolSplit` [code 1t4qkykvo-7av.js].

Detail sample (RSC) [page]: `feeSchedule:"standard"`, `showBeforeLaunch:false`, `showOnDiscover:true`, `status:"active"`, `statusReason:"funded"`, `type:"cpm"`, `organizationPrivate:false`, `configuration.content.contentCategories`, `contentTypes`, `creator.creatorTypes`, `display.hiddenCreatorSubmissions:true`, `requirement.preApproval:false`, `budget:100000`, `payoutModel:[{platform:"tiktok", rate:125, minPayout:125, maxPayout:10000}]` (cents). Code also reads `requirement.autoTrack` [code]. Detail props: `lead, quietGate, signedOutJoin{href,hasOwnExperienceId}, showGroup, cardMissing, groupScope` [page].

Public API Campaign [docs]: `{id, organization, brand_account{id,name}|null, name, description, access, visibility, status, type, platforms[CampaignPlatform]|null, planned_launch_at, from_earlier_version, created_at}`.

CampaignPlatform [docs]: `{platform, rate, min_payout, max_payout, min_views, country_rates{groups[{name,countries ISO2[],rate}], other_countries, unknown_country}}`. Rates are before the creator fee; the budget also pays the CR fee. Country basis: TikTok and YouTube use viewer country, Instagram uses follower country; an Instagram account with no follower report (for example under 100 followers) earns the `unknown_country` rate.

CampaignBudget [docs]: `{basis:"reserved", budget, spent (includes CR fee and agency margin), remaining = budget minus spent minus refund_hold (not below 0), pending_funds, refund_hold, state, as_of}`.

CampaignHistory [docs]: `{days[{date, spent, spent_to_date, views, views_to_date}], adjustments, spent, state, start_date, end_date}`. `spent = adjustments + sum of days.spent`; a day can be negative; CPM bonus is included.

CampaignResource [docs]: `{kind: file|link, type: video|image|brand_asset, format: mp4|mov|m4v|webm|png|jpg|webp|zip|pdf|psd|ai|null, name, position, url}`. The dashboard converts PNG and JPEG uploads to WebP. App resource kinds: `reference|footage|sound|requirement|brief|creator_requirements|dos|donts` [code].

Campaign group (grouped campaigns): a parent with several child campaigns, shown as "This is a grouped campaign. Pick the one that matches how you post." [code 3yarkrru1wy-g.js].

### 3.3 Campaign enums
| Enum | Values | Source |
|---|---|---|
| App status | active, draft, paused, completed, archived, pending, scheduled | [code] |
| API status | active, archived, draft, paused, scheduled | [docs] |
| Run state | running, paused, ended | [code] |
| statusReason seen | funded | [page] |
| Payout type (app) | cpm, perPost, retainer, pool, plus cpmBonus | [code module 759342, 24ntu8iz2iigp.js] |
| Payout bitmask | cpm 1, retainer 2, perPost 4, pool 8 | [code 24ntu8iz2iigp.js] |
| API type | cpm, per_post, pool, retainer (create via API is `cpm` only) | [docs] |
| Retainer cycle | weekly, bi-weekly, monthly (default monthly) | [code] |
| Retainer terms | pro-rated, all-or-nothing | [page Terms] |
| Access | open, application | [docs] |
| Visibility | public, private (terms also name application-only) | [docs][page] |
| Content type | clipping, ugc, influencer, theme-page | [code] |
| Content type ids | clipping, ugc-with-face, ugc-faceless, slideshows, sound, reposting | [page RSC] |
| Creator types | clipper, ugc, editor, influencer | [page RSC] |
| Content kinds (marketing) | Clipping, Sound, Slideshows, Logo, UGC | [page /about] |
| Platforms | tiktok, instagram, youtube, x, facebook | [code][docs] |
| Manage action | pause, resume, launch, archive, unarchive, delete, edit, top_up, share, refund | [code] |
| Deposit kind | initial, top_up; top-up vs resume: top_up, resume | [code] |
| Budget state | funded, unfunded, unknown, unresolved | [docs] |
| History state | complete, updating, unknown | [docs] |
| Brand campaign group filter | live (active+paused), upcoming (draft+scheduled), ended (archived) | [docs] |
| Botting stop reason | botted_traffic, relaunch_later, performance, other | [code] |
| Fee schedule seen | standard | [page RSC] |
| Discover page kind | camera, faceless, music, more | [code module 923461] |

Campaign transitions [docs]:
1. draft to active on funding, or to scheduled if `planned_launch_at` is in the future. A scheduled campaign launches at or shortly after the time [page].
2. active to paused on budget out, a manual pause or a refund request (webhook `campaign.paused` cause `budget_exhausted | manual | refund_requested`).
3. paused cannot resume while a refund is open; funding does not resume it.
4. archived restores to paused, except an ended pool.
5. A pool archives when it is ended. CR may end a pool with "no new approved Submissions for 30 days" [page Terms].
6. After launch the model, platforms, access and budget are locked; budget only grows by top-up [docs 16822142, 15319798].

### 3.4 Application
- App record: `{campaignId, createdAt (appliedAt), id, motivation (reason), reviewedAt, socialAccountIds, status, userId, campaign:{private,requiresApplication,status,type}}`, query key `my-applications` [code 41m71-_l2jj--.js].
- API: `{id app_, campaign, campaign_access: application|open, creator cr_|null, status: pending|approved|rejected (reversible), accounts[{platform, handle, profile_url, status: pending|approved|rejected}], answers[{question, answer[]}]|null, reviewed_at, updated_at}`. When `creator` turns null (account deleted), stored data must be deleted [docs].
- App statuses: pending, approved, rejected, withdrawn. Labels "Application approved/pending/declined/withdrawn" [code 41m71].
- Screening question types: input, textarea, select, checkbox, file [code 41m71].
- Retainer campaigns require an application form [code].

### 3.5 Submission
API object [docs]: `{id, campaign, creator{id cr_, username, display_name, posting_account{handle, profile_url}}|null, status, flagged, flag{cause, placed_by}|null, deleted, banned_by, reviewed_by, reviewed_at, review_comment, post{url, platform, caption, views, likes, comments, shares, thumbnail_url, status}, terms{rate, min_payout, max_payout, min_views, country_rates, source}, payout{creator_earnings{paid, pending}, spent{paid, pending}, last_paid_at}|null, moderation, stats_updated_at, updated_at, from_earlier_version}`.

| Field | Values | Source |
|---|---|---|
| status | pending, approved, rejected (rejected can go back to pending) | [docs] |
| flagged | boolean, pay on hold; read separately from status and deleted | [docs] |
| flag.cause | blocked, botting (only CR can clear), post_deleted, other | [docs] |
| flag.placed_by | content_rewards, organization | [docs] |
| deleted | boolean; count deleted submissions in totals | [docs] |
| post.status | active, deleted; a deleted post's views and earnings still count | [docs] |
| post.views | lifetime platform views, not counted views | [docs] |
| reviewed_by | automatic, content_rewards, organization, unknown | [docs] |
| banned_by | none, organization, content_rewards, unknown | [docs] |
| terms.source | campaign, creator, creator_group, submission | [docs] |
| App review state | pending, approved, rejected, flagged | [code 12g_64t80e4vb.js] |
| Review decision | approve, reject, flag | [code] |
| Draft review decision | approve, reject, request_changes | [code] |
| Bot score bucket | low, medium, high, unknown | [code 12g_64t80e4vb.js] |
| Flag type | `bot_score_threshold`; open only when not deleted and status is not `dismissed` | [code 2ma84taifa5ig.js, 0p_pv6hbz2zyv.js] |
| Submit reject reason | duplicate_post, oauth_required, post_age, required_sound, unlinked_account, unsupported_platform, other | [code 1ljh6snea30td.js] |
| Submit checks | account, duplicate, freshness, sound; result pass, fail, pending | [code] |
| URL assessment | empty, unsupported, incomplete, ready | [code] |
| Pay state | pending, paid, blocked | [code] |
| Hold reason | pending_reviews, paused_pending_reviews, refund_requested, wrong_status, platform_hold, minimums_updating, none | [code 12g_64t80e4vb.js] |
| Terms states (legal) | Pending, approved, rejected, flagged (botting), settled, reversed (clawback) | [page Terms] |
| Migrated clip rejection text | "Imported from V1" | [docs] |

Transitions [docs][page]:
1. Created as pending while post data is fetched.
2. pending to approved (brand, automatic, or CR after more than 7 days pending) or rejected (typed reason).
3. approved to rejected by the brand until the payout has paid; unpaid set-aside money returns to the budget.
4. rejected to pending on a successful appeal or restore.
5. Deleting a pending submission rejects it, except earlier-version ones.
6. flagged sits alongside status; an open botting flag blocks brand review and pauses payout.

ModerationEntry [docs]: `{id mde_, action: submitted|approved|rejected|restored|deleted, at, by{kind: automatic|content_rewards|creator|organization|unknown, person{id,name,username}|null, role: owner|admin|moderator|null}, comment}`. App timeline kinds add `appeal_filed, appeal_approved, appeal_declined, appeal_superseded, appeal_no_action` [code 0p_pv6hbz2zyv.js].

Brand-facing objects [docs]: BrandSubmission `{post_url, posted_at, submitted_at, posting_account{platform, handle}, views, likes, comments, shares, deleted}`; BrandCreator `{id, accounts[], submissions, views}`; BrandCampaignHistory days `{date, spent (with fees), submissions, views}`; BrandSubmissionHistory days `{date, views, likes, comments, shares}`.

### 3.6 Draft (pre-approval)
- States: pending, changes_requested, approved, rejected, posted. Draft review: pending, approved, rejected, changes_requested [code].
- Every version is kept; after approval the creator posts from an approved account and submits the live link, which is reviewed again [code `/submission-drafts*`][docs].
- An unapproved draft stays the creator's property [page Creator §17.4].

### 3.7 Appeal [code][docs]
- Status: open, approved, declined, superseded, no_action [code 2ma84taifa5ig.js module 603995].
- Subject types: submission, campaign, organization [code 0p_pv6hbz2zyv.js].
- Evidence: up to 5 files, body up to 2000 chars, file name up to 200, key up to 255. Types image/gif, jpeg, png, webp, video/mp4, quicktime, webm, application/pdf. Video max `0x6400000` = 104,857,600 bytes [code 1t4li9964dwtl.js]. INFERRED: `0x1400000` (20,971,520) is the image cap.

### 3.8 Payout, balance and withdrawal
- App payout row status: upcoming, pending, processing, paid, suspended. Mapping: completed to paid; else pending; else upcoming if due date is in the future; else processing [code 186oygu-69ce2.js].
- Earnings UI: Queued ("Still accumulating:"), Arriving (shown as Processing), Received [page][docs]. Brand payouts page: Pending, Cleared, Blocked [docs].
- Timeline label "Payout clawed back", marked Returned [docs].
- Withdrawal rail: whop, off_platform; results succeeded, failed; statuses approved, pending, failed [code 2415a2kcet_6x.js]. Failure codes: NO_WHOP_ACCOUNT, INSUFFICIENT_FUNDS, PROVIDER_ERROR, OTHER [code].
- MCP payout: `{id pay_, amount, campaign, submission|null (retainer), status: paid|pending|reversed, paid_at}`; balance `{available, withdrawal_pending, as_of}` [docs].
- Statements in USD with reference format `CR-RA-2026-09-005855` [docs].

### 3.9 Funding
- Funding shortfall body: `availableCents, debtCents, legacyEscrowCents, platform?, reason: lane_empty|lane_parked, remainingCents, requiredCents, shortfallCents` [code module 982118].
- Deposits: quote, create, checkout, Elements, wallet checkout, clearing, confirm, events; pay links `/pay/:token` [code]. INFERRED: "Elements" and "setupIntent" naming means Stripe Elements alongside Whop checkout.

### 3.10 Creator terms (overrides) [docs]
`{campaign, creator, comment (=reason), max_earnings, platforms[], updated_at}`. cpm and per_post only. `max_earnings` 1 to 10,000,000,000 cents or null, applies retroactively and raising it releases held earnings. Platform terms replace the Pro Creator rate.

### 3.11 Identity and accounts
- Identity providers: discord, facebook-page, instagram, tiktok-account, twitter, whop, youtube. Targets: social_account, identity, whop_payout [code].
- Verify-fail reasons: code_not_found, expired, mismatch, provider_error, cancelled [code].
- Profile link state: active, broken [code].
- Creator gate branch: BANNED, DASHBOARD, DASHBOARD_FALLOPEN, EXPERIENCE_NOT_READY, OWNER_SETUP, RECONNECTING, SIGNED_OUT. Access level: admin, customer, no_access, unknown [code].
- Session start reason: new, inactivity, cap, identity_change, handoff [code].
- Account deletion: request, confirm, cancel ("Keep my account"); 30-day close [code][page].

### 3.12 Organization and invites [code]
- Org roles owner, admin, moderator. Actor: agency, brand, creator.
- Invite result: granted, already_invited, joined, already_member, public, expired, exhausted, revoked, banned, error.
- Invite-link state: active, expired, exhausted, revoked, invalid.
- Deal answer: accepted, declined (INFERRED mapping).
- Ban types (legal): suspend, ban, org-wide ban, permanent ban for botting; a ban can block every linked social account [page Terms].

### 3.13 Partner [code][page]
- Tracks: creators and businesses (INFERRED from copy). Memberships apply, accept terms, approve, decline, end, rate.
- Codes: up to 5 per partner, 3 to 64 chars, landing page up to 200 chars and "cannot carry a referral or campaign tag" [code 2vkbf2t-k8tpc.js].
- Objects: introductions, attributions (confirm, dispute, end), credits (release, reject, held totals), releases [code].

### 3.14 Webhook endpoint [docs]
`{status: enabled|disabled, disabled_cause: access_revoked|disabled_by_content_rewards|disabled_by_you|failing|gone, enabled_events, api_version, secret, url}`.

### 3.15 Discover page (community page) config [code module 923461, 11nstq7hut0du.js]
- `name` up to 40, `slug` (regex `^(?!.*\d{3})[a-z][a-z0-9-]{0,23}$`, reserved-slug check), `kind`, `heading` up to 60, `line` up to 160.
- `logo` key `discover-pages/<slug>/logo/<uuid>.(png|jpg|jpeg|webp)`.
- `look: black-friday` requires `until` and forbids `heading`.
- `popup{title up to 60, body up to 300, button{label up to 24, href discord invite}}`, `discord` must start `https://discord.gg/`, `website` https only up to 255 with blocked TLDs (alt, arpa, corp, home, internal, invalid, lan, local, localdomain, localhost, onion, test), `assigns: joiners`.
- Public text rejects URLs, "discord.gg", `<>@%{}`, currency symbols and invisible characters.

---

## 4. API inventory

### 4.1 Internal app RPC (`/api/<service>`) [code 1whicd-gl0nu6.js]
- 735 call sites by one regex, 739 by another; 686 named methods extracted. Response envelope `{success, data|error:{code,message}, pagination?.nextCursor}` [page live probes: `GET /api/auth/authenticate/session` returns 401 `NOT_AUTHORIZED` "No session or token provided"; `GET /api/platform/support-threads/availability` returns 401 "Authentication required"].
- A 401 calls `recoverSession` once and retries [code]. One pass also saw `Authorization: Bearer <token>` with a token-invalidation hook [code ev_f0e04ffe].
- Headers: `x-cr-app: creators`, `x-cr-aid` (anonymous visitor id), `sentry-trace`, `baggage`, `traceparent` [code 0wut95jqv0y7d.js].
- `Idempotency-Key` on createCampaign, createCampaignGroup, fundCampaign, moveCampaign, adminCreateCampaignFront, openFraudCase, createDepositCheckout, createElementsDeposit, requestWithdrawal, creator-payout-accounts withdrawals [code].

Call sites per service [code]:
| service | sites | named |
|---|---|---|
| campaign | 212 | 188 |
| submission | 127 | 120 |
| platform | 89 | 84 |
| payments | 63 | 57 |
| organization | 59 | 57 |
| partner | 50 | 45 |
| analytics | 43 | 43 |
| user | 41 | 35 |
| auth | 40 | 31 |
| ledger | 6 | 5 |
| application | 5 | 4 |

Top path groups by unique path and method: admin 164, campaigns 105, submissions 46, organizations 38, brand-accounts 38, stats 34, support-threads 22, authenticate 18, me 17, delegated 16, appeals 15, social-media-accounts 13, deposits 12, creator-payout-accounts 12, members 10 [code].

Error code to HTTP status (app) [code module 982118, 2415a2kcet_6x.js]:
| Status | Codes |
|---|---|
| 0 | NETWORK_ERROR |
| 400 | BAD_REQUEST, INVALID_CURSOR, WHOP_API_ERROR |
| 401 | CLAIM_REQUIRED, INVALID_API_KEY, NOT_AUTHORIZED, VERIFICATION_REQUIRED |
| 403 | BANNED, CREATOR_BANNED, FORBIDDEN, INSUFFICIENT_SCOPE |
| 404 | NOT_FOUND |
| 409 | CONFLICT, REVIEW_STALE |
| 412 | REVIEW_ORDER_REQUIRED |
| 413 | PAYLOAD_TOO_LARGE |
| 422 | BUDGET_EXHAUSTED, CREATOR_CAP_REACHED, IDEMPOTENCY_KEY_REUSED, SUBMISSIONS_ON_HOLD, VALIDATION, VALIDATION_ERROR |
| 429 | TOO_MANY_REQUESTS |
| 500 | INTERNAL, INTERNAL_ERROR |
| 503 | SERVICE_UNAVAILABLE |
| 504 | TIMEOUT |

#### auth service `/api/auth` [code]
- authenticate: `GET session`, `POST sign-in`, `POST sign-up`, `POST sign-in/google`, `POST sign-in/one-time-token`, `POST sign-in/one-time-token/preview`, `POST sign-out`, `POST browser-handoff`, `POST browser-handoff/redeem`, `POST link-social`, `GET accounts`, `GET accounts/link-outcome`, `POST accounts/unlink`, `POST accounts/whop-unlink`, `POST whop-business/start {organizationId}`, `GET whop-business/outcome`, `POST payout-change/code`, `POST payout-change/sign-in-ref`.
- authorize: `GET|POST impersonation`, `POST resolve`.
- OAuth: `/oauth/interactions/:uid/{approve,deny}`; org `oauth-apps` GET, POST; `testers` POST {email}, `testers/:userId` DELETE; `approval-request` POST, DELETE; `branding` PUT; `callbacks` PUT; `oauth/grants` GET; `oauth/grants/:grantId/revoke`.
- Keys: org `api-keys` POST, `api-keys/step-up` POST, `service-accounts` GET, `service-accounts/:sa/keys/:keyId/revoke`; `brand-accounts/:brandAccountId/api-keys` GET, POST, revoke.
- No client call site was found for these auth methods. INFERRED: root route handlers call them server-side.

#### campaign service `/api/campaign` [code]
- Discover (public reads confirmed signed out [page]): `GET campaigns/discover` (query `collapseGroups, limit, view, cursor, category, contentTag, payoutType, platform, search, sortBy, minBudgetCents, maxBudgetCents, organizationId, forYou, row`; default `{collapseGroups:"true",limit:"50",view:"summary"}`; response `pagination{count,cursor,limit,nextCursor,pageIndex,servingId}`), `GET campaigns/discover/facets`, `GET campaigns/discover/public-home` (grid, hero, mostSearched, newest, topClips), `discover/hero`, `discover/top-searched?range=24h|7d|30d`, `discover/home` (`{rows,tasteNeeded,variant:"control"}`), `discover/home/rows/:key`, `discover/beginner`, `discover/gta`, `discover/gta/leaderboard`, `discover/:campaignId`, `discover/:campaignId/join-url` (returns a Whop checkout URL), `discover/:campaignId/quiet-gate` (401 signed out), `discover/organizations/:organizationId/catalogue`, `discover/organizations/stats?organizationIds=`, `POST discover/search {presets:{categories,contentTags,numeric,payoutTypes,platforms,sortBy?},query}` (modes browse, keyword, ai, pending), `POST discover/session`, `PUT|DELETE discover/:campaignId/save`, `PUT|DELETE discover/:campaignId/not-interested`, `GET discover/saved`.
- Row params: `{limit:"6", forYou?, payoutType:"perPost", row: for_you|new, sortBy: newest|featured}`; trending `{limit:"9",row:"trending",sortBy:"trending"}`; org list `{limit:"100",sortBy:"featured",organizationId}` up to 10 pages; brand profile `{collapseGroups:"false",organizationId,sortBy:"newest"}` [code 1t4qkykvo-7av.js, 0pt191p08g-f9.js].
- Join and apply: `POST campaigns/:id/join?source=`, `DELETE campaigns/:id/join`, `POST campaigns/:id/apply`, `POST campaigns/:id/apply/accounts`, `POST campaigns/:campaignId/disclaimers/:version/confirmation`, `POST campaigns/:campaignId/requirements/confirm`, `GET campaigns/:campaignId/requirements` (401 signed out), `GET campaigns/:campaignId/disclaimers/live`, `GET invite-links/:token`, `POST invite-links/:token/redeem`.
- CRUD and lifecycle: `POST campaigns` (Idem), `POST campaigns/create-as-actor`, `GET|PATCH|DELETE campaigns/:id`, `POST campaigns/:id/update-as-actor`, `GET campaigns`, `POST campaigns/batch`, `POST campaigns/:id/manage`, `POST campaigns/:id/fund` (Idem), `POST campaigns/:id/fund-as-actor`, `GET campaigns/:id/deposits/:depositId/funding`, `campaigns/:id/{move,move-preview,joins}`, `GET campaigns/:id/daily-history`, `GET campaigns/:id/settings-history`.
- Brief: `requirements/import`, `requirement-imports`, `requirement-imports/:jobId`, disclaimers list, publish, live, remove; resources CRUD on `campaigns/:id/resources[/:resourceId]`; `campaigns/footage/{drive-folder,link-preview}`; `sounds/resolve`.
- Invites: `campaigns/:id/invites` GET, POST, `invites/:userId` DELETE; invite links GET, POST, DELETE.
- Creators: `DELETE campaigns/:campaignId/creators/:userId`, `POST .../creator-overrides/:userId/earlier-clips/preview`, `campaigns/my-creator-fees`.
- Applications: `GET campaigns/:id/applications`, `.../applications/:applicationId/social-accounts`, `POST campaigns/applications/{review-queue,review-page,review-facets,review-counts,review-account-requests,batch}`, `campaigns/applications/organization[/:applicationId]`, `application-forms[/:id]` CRUD.
- Other: `campaign-groups[/:id][/report]`, `campaign-groups/for-campaign/:campaignId`, `campaigns/{budget-blocks,periods,geo-rate-history,fronts}`.
- Brand accounts: `brand-accounts/:slug/campaigns[/:campaignId[/accounts|/audience|/budget|/clips|/clips/:submissionId/views|/creators|/sentiment|/summary|/transactions]]`, `brand-accounts/:slug/{top-clips,agencies,library/campaigns,library/clips}`, invites (create, resend, revoke), members (remove, set role), logo and photo presign.
- Staff: `admin/campaigns/:id/{fee,feature-flags/:flagKey,review-hold,api-access}` (fee GET returns 401 `INVALID_API_KEY` "Requires service API key" signed out; `/campaigns/:id/fee` is 404 [page]), `admin/campaign-api-access`, `admin/snapshot(s)`, `admin/fronts` (documents, mark-paid, payment, close), `admin/fraud-cases` (preview, advance, return, dispute-links), `admin/organizations/:id/fraud-case`, `admin/discover/{brain, brain/suggestions/:id/decision, clips, clips/exclusions, search-insights, section-pins, boosts, gta-row, hero, hero/settings, pace/:campaignId}`.

#### submission service [code]
- `GET /submissions`, `GET /submissions/:id`, `POST /submissions`, `DELETE /submissions/:id`, `DELETE /submissions/:id/own`, `POST /submissions/:id/appeal`, `POST /submissions/:id/{approve,reject,review}`, `POST /submissions/:id/botting/{overturn,review-requests,review-request-checks}`, `POST /submissions/:id/rejection-reason-checks`, `POST /submissions/:id/unblock`, `POST /submissions/:id/views` (setSubmissionViews), `GET|PUT|DELETE /submissions/:id/payout-override`, `PUT|DELETE /submissions/:id/judge-feedback/:checkKey`, `GET /submissions/:id/platform-analytics`, `GET /submissions/counts`.
- Reads: `campaign-summary, campaign-audience, campaign-sentiment, candidate-videos, candidate-videos/availability, auto-track, auto-track/history, intake, judge-suggestions, review-exposure, review-exposure/latched, created-series, exports/:id`.
- Posts: `create-as-actor, manual-submit, manual-submit/post-cap, moderation, timelines, payout-counts, payout-page, creator-roster, creator-summary, exports, report-metadata`.
- Drafts: `GET|POST /submission-drafts`, `GET|PATCH /submission-drafts/:id`, `POST /submission-drafts/:id/review`, `GET /submission-drafts/{counts,campaign-summary}`, `POST /submission-drafts/presign`, `/presign/slides`.
- Appeals: `GET|POST /appeals`, `GET /appeals/:id`, `POST /appeals/:id/decision`, `GET /appeals/:id/evidence/:fileId/url`, `GET|POST /appeals/:id/messages`, `POST /appeals/:id/seen`, `GET|POST /appeals/:id/ban-reversal`, `GET /appeals/:id/ban-reversal/preview`, `GET /appeals/{eligibility,standing,availability,cases}`.
- Pools: `GET /pools/:campaignId/me`, `GET /pools/:campaignId/standings`, `GET /pools/:campaignId/end-preview`, `POST /pools/:campaignId/end`, `GET /admin/pools/:campaignId`.

#### analytics service [code]
- `GET stats/submissions/:submissionId`, `.../series`, `GET stats/paid-views`, `GET stats/{posting-times,selection,top-posts}`, `POST stats/{money,clip-totals}`, `GET stats/creators/:creatorId[/submissions]`, `GET stats/campaigns/:campaignId`, `GET stats/organizations/:organizationId`, `GET ui/user/summary`.
- Staff: `stats/discover/{ranker/active, ranker/models, ranker/promote, brain, brain/ranges, campaign-marts, earners-board, health/overview, served-campaigns, creator-behavior, creator-submissions}`.

#### payments and ledger services [code]
- Withdrawals: `GET /withdrawals` (limit default "20", cursor), `POST /withdrawals` (Idempotency-Key).
- Creator payout accounts: `GET /creator-payout-accounts`, `GET .../supported-methods`, `POST .../methods`, `DELETE .../methods/:id`, `POST .../methods/:id/default`, `POST .../payout-email`, `.../payout-email/code`, `POST .../portal`, `POST .../withdrawals` (idempotency-key), `.../withdrawals/quotes`, `.../withdrawals/code`, `.../withdrawals/:id/retry-payout`.
- Payouts: `GET /payouts` (limit "100", cursor, `status:"completed"`, submissionIds, userIds, organizationIds), `GET /payouts/{received-summary,campaign-summary,campaign-finance-summary,campaign-resume-preview}`, `POST /accounts/batch-balances`, `accounts/{history,campaign-last-spend}`.
- Deposits: `POST deposits/quote`, `POST deposits`, `POST deposits/checkout`, `POST deposits/elements`, group checkout and Elements, `POST deposits/wallet-checkout`, `GET deposits/:id`, `GET deposits/:id/clearing`, `POST deposits/:id/confirm`, `POST deposits/:id/events`, `GET deposits`; `GET /pay/:token`, `POST /pay/:token/deposits`, `GET /pay/:token/deposits/:depositId`, `POST /pay/:token/deposits/:depositId/charge`; `payment-methods/setup`, `payment-methods/elements-setup[/:setupIntentId]`; `organization-withdrawals/:organizationId` GET, POST.
- Staff: `admin/creator-payout-accounts/:userId/whop` GET, `.../reset` POST, `admin/creator-payout-accounts/provision` POST, `POST /admin/adjustments`, `POST /admin/adjustments/:adjustmentId/approve`, `POST /admin/creator-bank-withdrawals/:id/close-last-mile`, `GET /admin/fraud/payout-signals`, `POST /admin/fraud/reviews/lookup`, `PUT /admin/fraud/reviews`.

#### organization service [code]
- `organizations` GET, POST; `organizations/lookup` POST; `organizations/:organizationId` GET, PATCH; `capabilities/me`, `permissions/me`, `profile`, `profile/discord[-connection]`, `profile/links/{discord,whop}` PUT, `profile/links/:kind` DELETE, `privacy` PATCH, `verified` PATCH, `flags/:flagKey` PATCH, `invite-links[/:linkId]`, `affiliates` GET, `community-candidates` GET; `brand-connections[/:brandAccountId/campaigns]`, `brand-setup-links[/:linkId[/resend]]`, `campaign-brand-links`, `campaigns/:campaignId/brand-account` PUT; `organizations/profiles/:key`.
- Whop: `POST organizations/:id/whop` (provisionBrandWhop), `PUT .../profile/links/whop`, `POST .../payout-business/connect`, `PUT .../payout-business`, `GET .../payout-businesses`, `GET .../withdrawal-destination`.
- Members: `members/:organizationId` GET, POST (memberAction), `.../me`, `.../invites`, `.../community`, `.../bans/:userId`, `.../banned-ids`, `.../banned-teammates`, `.../ban-reason-checks`, `members/me/community-standing`.
- Brand setup and invites: `brand-setup-links/{claim,join,website-logo,logo-uploads}`, `brand-setup-links/:token`, `brand-invites/:token`, `brand-invites/accept`.
- Deals: `GET deals`, `GET deals/summary`, `POST deals/:dealId/answer`; staff `admin/deals[/:dealId[/close|/recipients]]`.
- Delegated (agency for a brand): `delegated/self/{brand-accounts,organizations,campaigns,submissions[/:id],payouts,balance,feedback}`, `POST delegated/self/submissions`, `delegated/brand-accounts/:brandAccountId/campaigns[/:campaignId[/budget|/history|/creators|/submissions[/:submissionId/history]]]`.

#### partner service [code]
`me` GET; `me/memberships/:track/apply`, `.../accept-terms`; `me/codes` POST, `me/codes/:codeId` PATCH; `me/introductions` GET, POST, `me/introductions/:id` GET, PATCH; `me/creators[/:attributionId]`; `me/credits`, `me/releases`; `me/agencies/:key` GET, `me/agencies/:key/link` POST (cookie name `cr_partner_agency=`); `referrals/{clicks,codes,attributions}` POST. Staff: `admin/partners[/:partnerId[/holds]]`, `admin/memberships/:id/{approve,decline,end,rate}`, `admin/introductions[/:id[/link|/unlink]]`, `admin/attributions[/:id/{confirm,dispute,end}]`, `admin/credits[/release|/reject|/release-preview|/held-totals]`, `admin/applications`, `admin/campaign-decisions[/:campaignId]`.

#### user and platform services [code]
- Account deletion: `account-deletion/{request,confirm,cancel}`, `account-deletion/signed-out/{request,confirm}`, `GET account-deletion`, `admin/account-deletions/:id/stop`.
- Staff: `admin/ban`, `admin/unban`, `users/platform-bans`, `users/impersonation-candidates`, `admin/social-media-accounts/bot-scores`, `admin/creator-clip-limits` GET, PUT, feature-flag and audit-log admin APIs.
- Support threads and social-media-accounts are itemized in 4.6 [code 1whicd-gl0nu6.js].

#### Next server actions (64 named) [code]
acceptPartnerTerms, addApplicationAccountsAction, applyToCampaignAction, applyToPartnerTrack, cancelSocialMediaVerification, claimPartnerRecord, commitLocale, confirmAccountDeletionByEmail, confirmCampaignDisclaimerAction, confirmMyAccountDeletion, createPartnerAgencyLink, createPartnerCode, deleteSocialMediaAccounts, deleteSupportChatMessageAction, disconnectIdentityAccount, editSupportChatMessageAction, fileAppealAction, getAppealCaseAction, getAppealEligibilityAction, getAppealStandingAction, getIdentityLinkOutcome, getMyAccountDeletion, getMyEmailPreferences, getPayoutIdentity, getPresignedUrl, getVerificationCodeForSocialAccount, joinBrandDiscordsAction, joinCampaignAction, keepMyAccount, leaveCampaignAction, linkExperienceToOrg, listAppealCasesAction, listAppealMessagesAction, listAutoJoinServersAction, listIdentityAccounts, listMyAppGrantsAction, loadPublicOrganizationProfileAction, markAppealSeenAction, markSupportChatReadAction, openSupportChatAction, postAppealMessageAction, postSupportChatMessageAction, redeemInviteLinkAction, refreshSession, removeCreatorPage, requestAccountDeletionByEmail, requestMyAccountDeletion, requestWithdrawalAction, retrieveBrandDiscordAction, revokeMyAppGrantAction, sendPayoutChangeCodeAction, setDiscordAutoJoinAction, setEmailPreferenceFromLink, setMarketingOptIn, setMyEmailPreference, setPartnerCodeLanding, setViewAsCreator, signAppealProofAction, signOutAction, stageSupportChatFileAction, startIdentityConnection, startWhopPayoutLink, unlinkExperienceFromOrg, unlinkWhopConnection, updateCreatorProfile, verifySocialMediaAccounts.

Action ids seen: joinCampaignAction 40c3d843858746150a167bb951402cda92f99de015, leaveCampaignAction 4027266201ab5cec0e40909f966251f8e605d2d764, applyToCampaignAction 40c9b9b735f07773aac1a5e43b9f5e859e5c1400dd, addApplicationAccountsAction 40acc2095fbe56dac7118ffb1bcbddc9216b1670c0, confirmCampaignDisclaimerAction 40e64880ee871e774a7a75784919afadf22d01e994 [code 41m71-_l2jj--.js, 0wut95jqv0y7d.js].

### 4.2 Public REST API v1 [docs]
- Base `https://api.contentrewards.com/v1`, HTTPS only (plain http gets a firewall 403). No test mode; every call is live. Alpha; every op has `x-stability-level: alpha`.
- Auth `Authorization: Bearer crk_live_<12>_<38>`; scanner regex `\bcrk_(live|test)_[0-9A-Za-z]{12}_[0-9A-Za-z]{38}\b`; `crk_test_` returns 401 `invalid_api_key`. No CORS.
- Headers: optional `Api-Version: 2026-10-01` (default is the version current at key creation), optional `Api-Context: org_…`. Response `Request-Id` (`req_…`), `Api-Version`, `RateLimit-Policy`, `RateLimit`, `RateLimit-Reason`, `Retry-After`, plus `Deprecation`, `Sunset`, `Link` on deprecated inputs.
- Errors are RFC 9457 Problem `{type https://docs.contentrewards.com/errors/<code>, title, status, code, detail, request_id, errors[{code, detail, pointer}]}`. Entry codes: unrecognized_key, invalid_type, invalid_value, invalid_format, too_small, too_big, repeated, invalid_id, invalid_cursor.
- Pagination: `limit` 1 to 100 (default 20), `cursor` up to 2048 chars valid 7 days and tied to endpoint, filters and version; response `{object:"list", data, has_more, next_cursor}`; no total count; newest first except webhook endpoints, `stats_updated_gte` and brand creators.
- Idempotency-Key 1 to 255 chars `[A-Za-z0-9._:-]`, required on create campaign, fund, creator terms set and remove, add resource, submit, approve, reject, webhook create and test. Same key and body returns the first result; different body is 422 `idempotency_key_reused`. A deleted webhook's key stays reserved at least 7 days.
- Body limit 1,048,576 bytes (413). PATCH uses `application/merge-patch+json`. Timeouts about 10 s typical, 25 s max, up to 50 s for history and submit. URLs over about 8 KB get 414.

| Method and path | Scope | Notes |
|---|---|---|
| GET /v1/api_key | api_key:read | ApiKey `{id key_, name, organization, scopes[], expires_at, created_at, livemode}` |
| GET /v1/applications, /{app_} | applications:read | filters campaign, created_gte, creator, status[], updated_gte |
| GET /v1/brand_accounts/{bra_}/campaigns[/{cmp_}[/budget,/creators,/history,/submissions,/submissions/{sub_}/history]] | campaigns:read | org key gets `context_not_allowed` |
| GET /v1/campaigns | campaigns:read | brand_account, status[]; no date filter |
| POST /v1/campaigns | campaigns:write, Idem | draft; body banner_url, budget, name 1 to 255, description up to 1024, payouts up to 5, type "cpm"; 409 while CR reviews the org |
| GET /v1/campaigns/{cmp_} | campaigns:read | |
| PATCH /v1/campaigns/{cmp_} | campaigns:write | description, payouts (merge by platform), status active or paused; atomic; changes apply to later posts only |
| GET /v1/campaigns/{cmp_}/budget | campaigns:read | CampaignBudget |
| GET /v1/campaigns/{cmp_}/history | campaigns:read | up to 366 days per call, 365-day default |
| POST /v1/campaigns/{cmp_}/fund | campaigns:read + funds:write, Idem | `{amount}`; 422 `balance_insufficient`; paused stays paused |
| GET, POST /v1/campaigns/{cmp_}/resources; PATCH, DELETE …/{crs_} | campaigns:read / write | max 20 links |
| GET, POST /v1/campaigns/{cmp_}/creator_terms[/{cr_}], POST …/{cr_}/remove | creator_terms:read / write | reason 3 to 500 chars |
| POST /v1/feedback | feedback:write | message up to 4000; deduped per UTC hour |
| GET /v1/organizations/{org_} | org:read | name, description, logo_url, public_profile_slug |
| GET /v1/submissions | submissions:read | filters include creator_username, include_payout, include_moderation, deleted, stats_updated_gte, url |
| POST /v1/submissions | submissions:write, Idem | `{campaign, creator, url}`; only creators the org already works with |
| GET /v1/submissions/{sub_} | submissions:read | |
| POST /v1/submissions/{sub_}/approve | submissions:review, Idem | reserves pay on cpm and per_post; nothing on retainer or pool |
| POST /v1/submissions/{sub_}/reject | submissions:review, Idem | reason 1 to 2000, shown to the creator |
| GET /v1/submissions/{sub_}/moderation | submissions:read | |
| GET, POST /v1/webhook_endpoints; GET, PATCH, DELETE …/{whe_}; POST …/rotate_secret; POST …/test | webhooks:manage | max 10 per org; secret returned once |

Scopes: api_key:read, applications:read, campaigns:read, campaigns:write, creator_content:read, creator_terms:read, creator_terms:write, feedback:write, funds:read, funds:write, org:read, submissions:read, submissions:review, submissions:write, team:read, webhooks:manage; sign-in only earnings:read, my_submissions:write [docs]. API writes and "Submit for creator" are enabled per org by emailing support; until then writes return 403 `permission_denied` [docs].

Public API error codes [docs]:
| Code | Status | Agent action |
|---|---|---|
| balance_insufficient | 422 | ask_person |
| budget_exhausted | 422 | ask_person |
| claim_required | 403 | never returned in this version |
| conflict | 409 | stop |
| context_not_allowed | 403 | check_access |
| creator_banned | 403 | stop |
| creator_cap_reached | 422 | stop |
| idempotency_key_reused | 422 | fix_request |
| insufficient_scope | 403 | ask_person |
| internal_error | 500 | retry_once |
| invalid_api_key | 401 | ask_person |
| invalid_cursor | 400 | restart_paging |
| invalid_id | 400 | fix_request |
| invalid_request | 400 | fix_request |
| invalid_state | 409 | stop |
| invalid_token | 401 | reconnect (MCP only) |
| method_not_allowed | 405 | fix_request |
| not_acceptable | 406 | MCP only |
| payload_too_large | 413 | fix_request |
| permission_denied | 403 | stop |
| rate_limited | 429 | retry_after |
| resource_missing | 404 | check_access |
| review_order_required | 409 | fix_request |
| service_unavailable | 503 | retry_after |
| submissions_on_hold | 422 | ask_person |
| timeout | 504 | narrow_and_retry |
| unsupported_api_version | 400 | fix_request |
| unsupported_media_type | 415 | MCP only |
| upstream_unavailable | 502 | never returned in this version |
| verification_required | 403 | never returned in this version |

Note the app map and public API disagree on some statuses: REVIEW_ORDER_REQUIRED is 412 in the app [code] and 409 in the API [docs]; CLAIM_REQUIRED and VERIFICATION_REQUIRED are 401 in the app [code] and 403 in the API [docs].

### 4.3 Webhooks [docs]
- Events: `submission.created`, `submission.approved` (data `{campaign, creator, submission, previous_status, status}`), `submission.rejected` (not sent when a creator deletes their own pending post), `campaign.activated`, `campaign.paused` (cause budget_exhausted, manual, refund_requested), `campaign.archived`, `webhook_endpoint.test`.
- Envelope `{id evt_, object:"event", type, api_version, created_at, livemode, data}`; no money or creator text.
- Headers `webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<b64>`, `content-rewards-delivery-id: whd_…`. HMAC-SHA256 with the base64-decoded secret after `whsec_` over `id.timestamp.rawBody`, 5 minute tolerance, Standard Webhooks format.
- 2xx within 10 s; redirects are failures; up to 10 retries over at least 73.5 h; 413 not retried; auto-disabled after 72 h of failures; 410 disables at once; events kept 7 days; re-enabling flushes the backlog. Up to 6 enabled events per endpoint; https on 443, public domain, up to 2048 chars.

### 4.4 MCP server [docs]
- `https://mcp.contentrewards.com/mcp` (read and write) and `/mcp/readonly`. Streamable HTTP, stateless, one JSON-RPC message per POST, up to 1 MB, no batches. Protocol versions 2026-07-28, 2025-11-25, 2025-06-18, 2025-03-26, 2024-11-05, 2024-10-07.
- Every tool requires `intent` (stored up to 15 months, capped at 500 chars). Write tools take `idempotency_key`.
- Key tools: add_campaign_resource, approve_submission, create_campaign, create_submission, fund_campaign (key only), get_api_key, get_application, get_brand_campaign, get_brand_campaign_budget, get_brand_campaign_history, get_brand_submission_history, get_campaign, get_campaign_budget, get_campaign_history, get_creator_terms, get_organization, get_submission, get_submission_moderation, list_applications, list_brand_campaign_creators, list_brand_campaign_submissions, list_brand_campaigns, list_campaign_resources, list_campaigns, list_creator_terms, list_submissions, move_campaign_resource, reject_submission, remove_campaign_resource, remove_creator_terms, send_feedback, set_creator_terms, update_campaign.
- Sign-in-only tools: get_me, get_my_balance, list_my_payouts, list_my_submissions, get_my_submission, list_my_campaigns, create_my_submission.
- Differences from REST: list limit up to 25; no creator text or payout fields; adds a `formatted` money string; errors as `isError` results without Retry-After.
- OAuth with PKCE at `https://id.contentrewards.com` (`/oauth2/register`, `/authorize` S256 only, `/token`, `/revoke`). Codes 60 s, access tokens 10 min, refresh 30 days unused and 90 days max, rotated on each use, reuse revokes the sign-in. Read-only scope set `org:read campaigns:read submissions:read earnings:read`; write adds `submissions:review submissions:write campaigns:write my_submissions:write`. Access tokens are refused on REST.
- Registered apps: client id `cr_app_`, up to 5 apps per org, 5 callbacks and 10 testers each, up to 5 approval requests per 24 h. Client registration types in code: cimd, dcr, org_app, preregistered [code].

### 4.5 Rate limits [docs]
- General 25 rps per key (burst 50), 50 rps per org (burst 100), reported but not enforced during alpha.
- Per org per minute, burst 10: approve 120, reject 120, submit 60, create draft 30, update campaign 60, fund 30, resource add, move and remove 60 each, webhook create, update, delete and rotate 30 each, webhook test 10, creator terms set and remove 120 each, campaign history 120. Feedback 10 per key per minute; 200 per day per key or sign-in; 1,000 per day per org; 200 per day per person.
- Failed-auth IP block: 429 with `RateLimit-Reason: failed-auth`; IPv6 blocked per /64.
- `stats_updated_gte` reads lag: "A read covers the changes made up to 30 seconds before its first page" [docs llms-full.txt].
- Feedback `context` body: any JSON object up to 16,384 bytes after secret redaction, nested up to 16 levels [docs llms-full.txt].
- Write pause: "If an organization's approvals through the API look unusual, we pause its writes". The approval that set it off still goes through; later writes return 403 `permission_denied` until support turns them back on; reads keep working [docs llms-full.txt].
- Scope bundles in the key dialog: `campaigns:read` preselected; `submissions:review` and `submissions:write` each include `submissions:read`; `campaigns:write` includes `campaigns:read`; `creator_terms:write` includes `creator_terms:read`; selecting `funds:write` also selects `campaigns:read` [docs llms-full.txt]. This closes the old UNCONFIRMED item on the `campaigns:write` include list.
- OAuth sign-in lifetime: "You sign in again after 90 days, or after 30 days unused"; owners are emailed when an app first reads the org [docs llms-full.txt].

### 4.6 RPC families added by the completeness pass [code 1whicd-gl0nu6.js]
Method names and paths come from a static parse of the Hono `hc` proxy chain `r(b.<path>.$<verb>(...))` in the RPC client. 703 named methods resolved to a verb and path this way (earlier passes counted 686 named). Body fields remain unknown unless noted. INFERRED marks any purpose read only from a method name.

| Family | Verb and path (method) |
|---|---|
| Support threads | GET `support-threads` (listSupportThreads); PUT `support-threads` (openSupportThread); POST `support-threads/message-checks` (checkSupportThreadOpener); GET `support-threads/{availability,entry,filter-options,subject,tab-counts,unread-count}`; GET `support-threads/:threadId`, `/history`, `/messages`; POST `/messages`, `/message-checks`, `/files` (stageSupportThreadFile), `/read`, `/status`, `/spam/delete`, `/spam/inbox`; PATCH, DELETE `/messages/:messageId`; GET `/messages/:messageId/files/:fileId/url`; staff POST `admin/support-threads/close` |
| Social accounts | GET, DELETE `social-media-accounts` (delete body `{ids, userId}`); POST `social-media-accounts/prepare` (generateSocialMediaAccountVerificationCode); POST `/verify`; DELETE `/pending/:id`; vouching: GET, POST `/vouched`, DELETE `/vouched/:id`, GET, POST `/vouched-creators`, DELETE `/vouched-creators/:userId`, GET `/vouchers`, DELETE `/vouchers/:organizationId`; staff GET `admin/social-media-accounts/:id/history`, `/handoffs`, POST `/bot-scores`, `/clip-history` |
| Chats and channels | GET `chats`, `chats/summary`, `chats/sync`; POST `chats/direct` (openDirectChat); GET, POST `chats/:chatId/messages`; POST `chats/:chatId/read`, `/attachments`; GET `channels/:channelId`; POST `channels/:channelId/attachment-urls`; PATCH `messages/:messageId`; staff GET `admin/chats`, `admin/chats/:chatId/messages` |
| Blocks | GET `blocks`; PUT, DELETE `blocks/:type/:id` (blockParty, unblockParty) |
| Platform messages | GET `platform-messages`; POST `platform-messages/read`; staff POST `admin/platform-messages`, GET `admin/platform-reads` |
| Refund requests | POST, GET `refund-requests`; POST `refund-requests/:id/cancel`; GET `campaigns/:campaignId/refund-rejections`; staff GET `admin/refund-requests`, POST `/search`, `/:id/review`, `/:id/cancel` |
| Retainer contracts | GET `retainer-contracts`; PUT `retainer-contracts/:contractId/terms`; POST `retainer-contracts/:contractId/end` |
| Payment links | POST, GET `payment-links`; GET `payment-links/settings`; DELETE `payment-links/:id`; POST `/:id/resend`; GET `brand-accounts/:slug/payment-links`; payment methods DELETE `payment-methods/:id`, PATCH `/:id/primary`, GET `payment-methods/elements-config` |
| Check results (submit checks) | GET `check-results`, `check-results/stats`; POST `check-results/:id/adjudicate` |
| Judge feedback | GET `judge-feedback`, `judge-feedback/summary`; PUT, DELETE `submissions/:id/judge-feedback/:checkKey`; GET `submissions/judge-suggestions` |
| Botting responses | GET `botting-responses`; PATCH `botting-responses/:id` (setBottingResponseStatus); POST `submissions/:id/botting/review-request-checks` (checkBottingReviewNote) |
| Flags and disputes | GET `flags/:id`; POST `flags/:id/manage`; GET `disputes`; staff GET `admin/disputes`, `admin/fraud/disputes`, POST `admin/fraud/disputes/return-check`, GET `admin/fraud/pre-funding` (listPrefundingSignals) |
| Creator and group terms | GET `campaigns/:campaignId/creator-overrides`; GET, PUT, DELETE `/creator-overrides/:userId`; POST `/creator-overrides/:userId/earlier-clips` (applyCreatorRateToEarlierClips) and `/preview`; GET `/group-overrides`, PUT, DELETE `/group-overrides/:group`; GET `campaigns/group-overrides-status`; GET, PUT, DELETE `campaigns/:campaignId/organization-creator-terms[/:userId]` (as actor); GET `campaigns/:campaignId/my-payout-terms`; GET `campaigns/my-custom-rates` |
| Webhook endpoints (app side) | GET, POST `webhook-endpoints`; GET, PATCH, DELETE `webhook-endpoints/:id`; POST `/:id/rotate-secret`, `/:id/test` |
| API usage | POST `api-usage/requests`, `api-usage/summary` |
| Email preferences | GET, PATCH `email-preferences/me`; POST `email-preferences/by-token` |
| Feedback | POST, GET `feedback`; PATCH `feedback/:feedbackId`; POST `feedback/api`, `feedback/content-reports`, `feedback/reports`, `feedback/transcribe`; POST `delegated/self/feedback` |
| Discord | POST `discord/servers` (listDiscordAutoJoinServers), `discord/servers/join`; org `profile/discord/join`, `profile/discord-connection` GET, POST |
| Referrals (creator side) | GET `referrals/me`; POST `referrals/{clicks,codes,attributions}` |
| Uploads and users | POST `assets/presign`, `uploads/presign`, `uploads/avatar`; GET `users/me`, GET, PATCH `users/:id`, POST `users/batch-users` |
| Misc reads | GET `configuration`, `listed-campaigns`, `organizations/acting`, `campaigns/discover/{activity,category-views,search/status,top-clips}`, POST `campaigns/discover/home/refresh`; POST `erasure/telemetry` (eraseTelemetry) |
| Experiments | GET `experiments/{overview,readout,onboarding-funnel}` |
| Audit | GET `audit/events`, `audit/events/:id`, `audit/health`; staff GET, POST `admin/audit-log` |
| Event hub (staff) | `admin/event-hub/subscribers` GET, POST; `/:id` GET, PATCH, DELETE; `/:id/{enable,disable,replay,rotate-secret}` POST; `/:id/deliveries` GET; `admin/event-hub/deliveries/:id`, `admin/event-hub/events` GET |
| Feature flags (staff) | GET `admin/feature-flags`; GET, PUT `/:flagKey/config`; GET `/:flagKey/holders`; POST `/:flagKey/preview`; DELETE `/:flagKey/organizations/:organizationId`, `/:flagKey/users/:userId`; per-scope overrides on brand accounts, campaigns, organizations, users |
| Other staff | `admin/holds/:holdId/release`; `admin/reconciliation`; `admin/transactions`; `admin/codes/reserve`; `admin/brand-accounts[/:id]`, `admin/brand-accounts/preview` (createPreviewBrand), `/:id/members`, `/:id/preview-campaigns`; `admin/campaigns/:campaignId/creator-post-caps/:userId` GET, PUT, DELETE; `admin/campaigns/:campaignId/share-group` GET, PUT; `admin/users/:id/{exclusive-creator,handle}` PUT; `admin/users/:userId/{memberships,social-accounts}`; `admin/organizations/:organizationId/{members,profile}`; `admin/members/ban-history`; `admin/releases` |
| Brand account extras | `brand-accounts/:slug/{overview,report,team,top-creators}` GET; `join-requests` GET, `/:requestId/{approve,decline}` POST; `profile-photo-adoptions` POST |
| Analytics extras | GET `stats/{summary,creator-leaderboard,report-payments,report-rows}`; POST `stats/{brand-creator-counts,brand-creator-groups,brand-posting-accounts,brand-rows,brand-stats,brand-windows}` |


---

## 5. Workflows

### 5.1 Brand onboarding and lead capture
1. Work email in the homepage hero posts `/api/leads/intake` and routes to `/book-a-demo/start` [code ev_a647f666]. Alternatives: `/launch-a-campaign`, `/book-a-demo` [page].
2. Get-started funnel steps: entry, role, email, code, existing_account, business, choice, brand_details, agency_details, contact, details, campaign, qualify, region, picker, confirmation, claim, dashboard [code].
3. Root state `cr_get_started_v1`: arms control, schedule_first, signup_first; role agency or brand; demoChoice book_now or details_first; state `{v:1, answers, email, startedAt, arm, role, demoChoice, attempt, codeSentTo}`, expiring after 864e5 ms (24 h) [code].
4. Book-a-demo outcomes: brand, agency, creator, verified, existing_dashboard, existing_book, book_now, details_first, booked, self_serve, blocked_market, calendar, reschedule, done, dashboard, review. Form fields: agencySpend, audience, budget, businessType, companyName, contentType, firstName, goal, hasContent, hearAbout, interestedIn, lastName, launchTiming, pastCampaign, phone, verifiedAgency, website, workEmail [code].
5. Whop business link: `authenticate/whop-business/start`, Whop, `whop-business/outcome`, then `organizations/:id/whop`, `payout-business/connect`, `profile/links/whop` [code].

### 5.2 Brand launches a campaign, by payout model
Common steps [docs 16822142, 15319798][page]:
1. New campaign, pick the model. The model cannot change later.
2. Details: name, description, type, category, thumbnail, references.
3. Configuration: access public (Show on Discover on by default) or private (invite by email or Whop username); joining Open to public or Application only; platforms; budget at least $1,000; rates; optional pre-approval.
4. Requirements: the written rules are the only valid grounds for rejection. Rules sent only through other channels such as Discord "are not enforceable against Creators" [page Org §5.6].
5. Creator details, Campaign summary, then Fund now in Whop. Save as draft on every step. The Whop processing fee is itemized and added on top [page Org §4.2].
6. Live when payment confirms; status active with `statusReason:"funded"` [page RSC]. `createCampaign` and `fundCampaign` send Idempotency-Key [code].

Per model:
- CPM: per-platform rate, min payout and max payout; optional per-country rates; optional `min_views`; optional CPM bonus [docs][code]. Validation: "With the platform fee, a clip at the max payout costs more than the budget. Lower the max payout." [code]. Budget reserved as views accrue [page Terms].
- Per post: fixed amount per approved post; budget reserved at approval [page Terms]. Validation: "Rate per post times max posts per creator can't exceed your total budget" [code].
- Retainer: requires an application form ("Retainer campaigns require an application form. Set access to applications to continue.") [code]; cycle weekly, bi-weekly or monthly [code]; terms pro-rated or all-or-nothing; "The per-Cycle retainer amount must be less than the total budget" [page Terms]; budget reserved at cycle open [page Terms]; retainer deliverables are work for hire [page Creator §17.3].
- Pool: pays nothing until ended, then splits by counted views and archives [docs]. Standings visible during the campaign; split fields `shareBps`, `topShareBps` [code]. Brand ends it with `end-preview` then `end` [code]; CR may end it after 30 days without new approved submissions [page Terms].
- Grouped campaigns: one group with child campaigns per posting style [code].
- Via public API: only `type: "cpm"` drafts can be created; pool and retainer payouts and country rates cannot be edited by PATCH [docs].

After launch: model, platforms, access and budget locked; top-ups $100 or more, only inside Whop [docs]. Optional extras: application form, invites and invite links, resources, disclaimers, requirement import jobs [code].

### 5.3 Creator connects accounts, finds, joins or applies
1. Sign up or in: `/login?intent=signup`, `/login?role=creator&next=<path>` or `/c/get-started` (two 307s) [code][page]. Must be 18+ [page Terms].
2. Email, `POST /login/code`; if `passwordRequired`, password form; else 6-digit code with 30 s resend cooldown [code][page]. `POST /login/verify`; events `auth_otp.verified`, `auth_session.established {method, newAccount, inWhopApp}` [code]. Or Google: `POST /login/google`, `/auth/google/confirm`, `/continue`; failure lands on `?error=google` [code]. Google is hidden inside an iframe or when the user agent matches `/\bWhop\//` [code].
3. Guided start steps: welcome, track, page-kind, followers, make, experience, clipped, wall, ugc-formats, hours, estimate, based, language, hardest, topics, apps, handle, no-account, accounts, how, sign-in, terms, code, heard, setup, finding, fits, no-fits. Lanes clipping, ugc, influencer. `cr_hear_about`: linkedin, x, instagram, youtube, tiktok, whop, referral, other [code].
4. Connect accounts in Settings, Accounts, Connect account. TikTok, Instagram, YouTube and X by OAuth; Instagram must be a Business (terms: Professional, Business or Creator) account. Facebook: copy a code, post a public Reel with it in the caption, paste the link, press Verify; each check takes about 30 s; Facebook code valid 24 h. Bio-code verification is also offered. Accounts linked only in Whop do not count [docs][page Terms §14.4].
5. Discover: public home, rows, search (browse, keyword, AI), filters and sorts (see 5.3a) [code]. Cards show a `servingId` for ranking attribution [page].
6. Open a card: plain click opens a preview, modified or middle click opens a new tab [code]. An interest popup appears after 10 seconds on a campaign opened from Discover, once per campaign, never if already joined [code].
7. CTA state machine on the campaign page [code module 694829, 0wut95jqv0y7d.js]:
   1. If `opensAt` is set: `opens` (countdown, disabled).
   2. Base state: `maxReached`, else `clipLimit`, else `postCap`, else `submit` (disabled when inactive).
   3. If `requiresApplication`: `canSubmit` gives base; loading gives `loading`; error gives `tryAgain`; no application gives `apply` if a form exists, else `applicationsNotOpen`; `pending` gives `pendingReview`; `approved` gives base; `withdrawn` gives `applicationWithdrawn`; anything else gives `notEligible`.
   4. Otherwise `joinRequired` null gives `loading`, true gives `join`, false gives base. `joinRequired` is true when the creator has not joined and the campaign is not private.
8. Join: `POST campaigns/:id/join?source=` or `joinCampaignAction` [code]. Signed out, Join goes to a Whop checkout deeplink `whop.com/checkout/plan_…?redirect_url=whop.com/experiences/exp_…/campaigns/<id>` from `discover/:id/join-url` [page].
9. Apply: select linked accounts, answer screening questions, `POST /apply`; add accounts later via `apply/accounts` [code]. Validation messages: noAccount "Select at least one account to apply with", noLinkedAccount, noForm, formLoading, formFailed, screeningInvalid, lowEffort ("Some answers don't respond to the brand's questions…"), uploading [code 41m71].
10. Confirm the disclaimer or requirements if asked [code].
11. Leave is allowed until the first clip or draft [code].

5.3a Discover filters [code module 908945, 30gnqgsh5x8d6.js]:
- Sorts: featured, newest, cpm (Highest CPM), budget, payout (sent as `sortBy=paidOut`), creators.
- Payout model filter cpm, perPost, retainer, pool (pool and retainer shown only when loaded or selected).
- Budget buckets: any; Under $5K (`maxBudgetCents=499999`); $5K to $100K (500000 to 9999999); $100K+ (`minBudgetCents=10000000`).
- Type tabs All, Clipping, UGC (`contentTag=ugc-with-face,ugc-faceless`).
- Default state `{budget:any, categories:[], models:[], platforms:[], q:"", sort:featured, type:all}`. URL keys budget, category, model, niche, payoutType, platform, q, search, section, sort, sortBy, style, type, scope. Feed scope everywhere, brands, org.
- staleTime 300000 ms, query key `["discover","feed",params]`.
- Modal copy: CPM "per 1,000 views on approved clips"; perPost "a fixed amount for every approved post"; pool "a share of the pool, split by views"; retainer "for completing the content required each cycle" [code 3yarkrru1wy-g.js].
- Quiet campaign: brand has not reviewed a clip in 30 days; experiment `first_submit_active_only`, arms control, hide_and_warn [code 1ljh6snea30td.js].

### 5.4 Creator posts and submits within the window
1. Pre-approval campaigns: upload a draft (presigned upload), pick accounts; brand approves, rejects or requests changes; every version kept [code][docs].
2. Post publicly from a connected account. FTC disclosure required at the start of the video and caption (see section 6) [page /ftc-compliance].
3. Within 30 minutes of posting, open the campaign, press Submit clip, paste one or more links (one per line), tick the requirements box [docs][page Creator §7.12].
4. Checks: linked account, not already submitted, under 30 minutes old, and required sound where set (`account | duplicate | freshness | sound`) [docs][code].
5. Server reject reasons: duplicate_post, oauth_required, post_age, required_sound, unlinked_account, unsupported_platform, other [code].
6. A post can go to one campaign only, ever, and never again after a rejection [code][docs].
7. Shows as Pending while post data is fetched [docs].
8. Submit-flow entry: home, campaign_detail, campaign_list, submissions, checklist, draft_actions; path direct or draft; source picker or paste [code].
9. Brand-side manual submit for a creator exists (`manual-submit`, `create-as-actor`, API `POST /v1/submissions` once enabled) [code][docs].

### 5.5 View tracking and bot scoring
1. Views are read from each platform on a schedule, not live [docs]. Staff can set views (`POST /submissions/:id/views`) [code].
2. Tracking window "usually 30 days and sometimes 7" from submission; the Glossary says 7 days by default; the Terms say "normally 30 days from submission" [docs][page]. API: tracking stops about 30 days after submit [docs].
3. Recurring CPM earning window ends at the earlier of 30 days after the clip first meets its minimum payout and the end of its tracking window [page Creator §7.7].
4. Bot Score 0 to 100, higher is worse, "produced with the help of a third-party fraud-detection provider" [page Creator §9.1]. Buckets low, medium, high, unknown [code].
5. Crossing the threshold auto-flags the clip with `bot_score_threshold`; payout waits for a person [docs 16822143][code]. The score "does not by itself approve or reject" [page]. The threshold number is not public.
6. An open botting flag blocks brand review and pauses payout [page Terms]. Only CR clears a botting flag [docs].
7. Staff decide: overturn (`botting/overturn`) or reject for fake views [code][docs]. The creator can request a botting review (`botting/review-requests`, INFERRED from the name) and appeal once [code][docs].

### 5.6 Review: approve, reject, ban, flag
1. Brand opens Submissions, Pending. Cards show video, estimated payout, engagement, bot likelihood and view curve [docs 16822143].
2. Approve fires at once. On CPM it sets aside money for views earned so far [docs]. API approve reserves pay on cpm and per_post [docs].
3. Reject needs a typed reason (1 to 2000 chars; gibberish or a CR-reserved reason returns `invalid_request`); shown to the creator [docs]. Rejection reason checks exist (`rejection-reason-checks`) [code].
4. "Hold to reject and ban" bans the creator from all the brand's campaigns [docs]. Member ban reason checks exist [code].
5. Flag needs a reason and hold-to-confirm, freezes the payout and sends the case to staff [docs]. Flag cause `blocked` usually means rejection [docs].
6. Review deadline: within 72 hours after a submission reaches its minimum payout or view threshold, and overdue submissions before newer ones [page Org §6.9]. The FAQ says a seven day window. API returns `review_order_required` if newer items are approved first [docs].
7. Overdue clips: "Submissions on hold" when the brand has overdue reviews; also an unapproved-submission limit that pauses new submissions when what pending clips could pay exceeds the remaining budget [page Terms §7.14][docs].
8. CR may review a submission pending more than 7 days, or override a brand decision for misuse [page Creator §7.2, Org §6.3].
9. The brand can reverse a decision until the payout has paid [docs].
10. Staff review holds per campaign (`admin/campaigns/:id/review-hold`) [code].
11. Application review: review queue, page, facets, counts, account requests, batch decisions [code].

### 5.7 Appeals
1. Start appeal on a rejected clip (`POST /appeals` or `/submissions/:id/appeal`); reason up to 2000 chars; up to 5 files [code][docs].
2. Windows: rejections within 30 days, ban or botting decisions within 180 days, one appeal per decision [page Creator §10.3]. Help center: one per rejected clip, one per suspension [docs].
3. Target answer: 2 to 7 days [docs]; Terms say "10 business days" [page].
4. A rejection by a Verified Organization cannot be appealed; a verified agency decides its own rejections [page][docs].
5. Thread in Support (`/appeals/:id/messages`, `/seen`); decision `/appeals/:id/decision`; approved restores prior state; declined is final; a ban approval triggers `ban-reversal` [code][docs].

### 5.8 Payout rounds, hold and clawback
1. CPM, clips sent before 25 September 2026 14:00 UTC: earn 7 days after approval, then a 3-day hold, pay about day 10 [docs].
2. CPM, clips sent since: rounds of 7 days earning plus 3 days hold, about every 10 days, until 30 days after submission [docs][page Creator §7.3, Org §6.2]. A clip usually earns for 30 days after submission [page /c/discover FAQ].
3. CPM bonus: earns for 7 to 30 days after reaching the bonus minimum, ending by 30 days after submission; pays once, 3 days after the period ends; rate and max are before creator fees [code 1w7elv7x0660-.js].
4. Per post: pays about 15 minutes after approval once minimum views are reached [docs 16822143]; help center also says 15 to 30 minutes [docs]; Terms say "within minutes of approval for Verified Organizations, and within 3 business days for other Organizations" [page].
5. Retainer: about 15 minutes after the cycle ends [docs].
6. Pool: when the brand ends it, after the same 3-day hold [page /pricing/creators].
7. Money path: Pending (Queued), Accumulating with a pay date, Arriving or Processing during the hold, Paid into the Content Rewards Balance net of fee [docs].
8. Hold reasons on pay: pending_reviews, paused_pending_reviews, refund_requested, wrong_status, platform_hold, minimums_updating [code].
9. Clawback: rejecting an approved clip returns the set-aside money; a clip rejected for fake views returns unpaid money to the campaign, shown as "Payout clawed back", marked Returned [docs]. A ban returns pending and approved-but-unpaid amounts to the campaign. Settled money can only be offset for confirmed fraud. Withdrawn money is never touched [docs].
10. Staff tools: payout overrides per submission, adjustments with approval, fraud payout signals and reviews [code].

### 5.9 Withdraw to Whop
1. Minimum $1 available; no CR fee [docs 16817239][page].
2. Idempotent `POST /withdrawals` or `requestWithdrawalAction`, to the linked Whop balance [code].
3. Link payouts with `startWhopPayoutLink`; unlink with `unlinkWhopConnection` [code]. Payout changes need an emailed code (`payout-change/code`) [code].
4. From Whop to bank, PayPal or wallet: standard up to 5 business days; instant lands in minutes and carries Whop's fee [docs]. Terms say typically about 3 to 5 business days, or instant for a fee charged by Whop [page Creator §3.1].
5. A second rail exists: `creator-payout-accounts` with methods, quotes, codes, last-mile retry and `/c/connect/payouts-return` ("We confirm the payout identity there, not from this page.") [code][page]. INFERRED: a direct bank path alongside Whop.
6. Withdrawal failure codes NO_WHOP_ACCOUNT, INSUFFICIENT_FUNDS, PROVIDER_ERROR, OTHER [code].

### 5.10 Refunds of unspent budget
1. Clear the pending queue, including submissions that reached their threshold [docs][page].
2. "Hold to request refund"; the campaign pauses (`campaign.paused` cause refund_requested) [docs].
3. Status Refund requested, then Refund in review, then a staff decision; reviewed manually in 5 to 7 business days [docs][page FAQ].
4. Administrative hold usually 10% of unspent budget, up to 20% [docs 15319798]; Terms: refund fee "of up to 20% of the refundable Campaign balance" [page Org §10.4].
5. Whop processing fee not refunded [page Org §10.5]. Refund is credited to the org's CR balance in USD, not the original payment method [page Org §10.7]. Delivered work is not refundable [docs].
6. Org withdrawals: `organization-withdrawals/:organizationId` [code].

### 5.11 Identity handoff with Whop
1. In the Whop app the creator lands on `/c/:experienceId/*` and the gate resolves to one of the branch states in 3.11 [code].
2. Leaving Whop: `browser-handoff` mints a token, `/redeem` exchanges it; return URL carries `cr_aid, cr_sid, cr_serving, cr_tab`, arrival `whop_handoff` [code]. Params are stripped and re-added only for the CR origin or allowed Whop hosts (`whop.com`, a production `*.apps.whop.com` app, a `dev-` variant, `dash.whop.com`) [code].
3. `/login?reason=handoff` reads a `cr-handoff-hint` email from sessionStorage [code]. `reason=claim_required` or `verification_required` means a Whop account must claim or verify a CR account [code].
4. Whop chat errors include `whop_identity_changed` ("Your linked Whop account changed. Ask them to message you again.") [code].

### 5.12 Account deletion [page /c/delete-account][code]
1. Withdraw your balance and close any brand you run.
2. Enter the email, get a code (`account-deletion/signed-out/request`), confirm. A 30-day clock starts and the account stops earning.
3. "Keep my account" (`keepMyAccount`) stops it before day 30. After the first 6 days, cancelling requires reconnecting social accounts [page Terms §13.6].
4. Access to connected social accounts ends 6 days after the request, or when the 30 days start if later. The deletion record is kept 24 months; payment records permanently.

### 5.13 Agency
1. One organization per brand; the brand funds it in Whop [docs 15319822].
2. Clear Pending daily in every organization, send a weekly report, make the add-budget call around week 3 [docs 15319822].
3. Act for a brand through `delegated/*`; brand accounts with read-only keys for clients [code][docs].

### 5.14 Partner
1. Apply per track; creator referral starts right away, business applications are reviewed by hand [code copy].
2. A creator counts if the partner's link was the last one opened within 30 days before signup; a business counts when reported from the partner page or on signup within 30 days of opening the link [page /partner-terms].
3. Earnings held for review, released to the CR balance, withdrawn through Whop [page]. Hold copy: "Payments are on hold while the team checks something. You keep earning..." [code].

### 5.15 Staff
- Fees, feature flags, review holds and API access per campaign; discover curation (hero, pins, boosts, pace, GTA row, clip exclusions, brain suggestions, ranker promotion); fraud cases (open, advance, return funds); campaign fronts (mark paid); impersonation; bans; account deletion stop; partner credits; deals for agencies; appeals; refunds; DMCA (restore 10 to 14 business days after counter-notice) and NCII (within 48 hours) [code][docs][page].

### 5.16 Support thread [code 4.6; order INFERRED from method names]
1. Check availability (`GET support-threads/availability`, 401 signed out [page]) and the entry point (`GET support-threads/entry`), or find an existing thread for a subject (`GET support-threads/subject`).
2. Screen the opening message (`POST support-threads/message-checks`), then open the thread (`PUT support-threads`).
3. Stage files (`POST /:threadId/files`), screen each message (`POST /:threadId/message-checks`), post it (`POST /:threadId/messages`). Edit or delete own messages (PATCH, DELETE). Server actions mirror this: openSupportChatAction, stageSupportChatFileAction, postSupportChatMessageAction, editSupportChatMessageAction, deleteSupportChatMessageAction, markSupportChatReadAction [code].
4. Read state and counts: `/read`, `unread-count`, `tab-counts` (Inbox, Waiting, Done tabs [page]). Status changes via `/status`; spam moves via `/spam/delete` and `/spam/inbox`; staff bulk close `admin/support-threads/close`.
5. Appeals use a separate thread under `/appeals/:id/messages` (5.7).

### 5.17 Social account verification and vouching [code 4.6]
1. `POST social-media-accounts/prepare` issues a verification code; `POST /verify` checks it (server actions getVerificationCodeForSocialAccount, verifySocialMediaAccounts); `DELETE /pending/:id` cancels (cancelSocialMediaVerification).
2. Remove accounts with `DELETE social-media-accounts {ids, userId}`.
3. Vouching: an organization can vouch for a social account or a creator (`vouched`, `vouched-creators`); a creator can list and remove orgs vouching for them (`vouchers`). INFERRED: vouching lets a trusted creator skip some checks or caps; the effect is not stated in code read or docs.

### 5.18 Refund request (app RPC) [code 4.6][docs][page]
1. Brand `POST refund-requests` (after clearing pending reviews, 5.10); `POST refund-requests/:id/cancel` withdraws it.
2. Staff search and review (`admin/refund-requests/search`, `/:id/review`) or cancel; past rejections listed per campaign (`campaigns/:campaignId/refund-rejections`).
3. Review takes 5 to 7 business days and approved creator payouts are deducted first [page /faqs].

### 5.19 Retainer contracts and payment links [code 4.6]
1. Retainer: list contracts, set terms (`PUT retainer-contracts/:contractId/terms`), end a contract (`POST /end`). Cycle and pro-rated or all-or-nothing terms are in 3.3.
2. Payment links: an org creates a link (`POST payment-links`), resends or revokes it; a payer opens `/pay/:token` and pays a deposit (`POST /pay/:token/deposits`, `/charge`) [code 4.1]. INFERRED: lets an agency have a client brand pay a campaign deposit.

### 5.20 Submit-check adjudication [code 4.6]
Check results (account, duplicate, freshness, sound) are listed (`check-results`, `check-results/stats`) and a person can adjudicate one (`POST check-results/:id/adjudicate`). Judge feedback per check key is saved on a submission (`judge-feedback/:checkKey`). INFERRED: an automated "judge" suggests decisions (`judge-suggestions`) and reviewers correct it.

---

## 6. Fees, limits and constants

| Item | Value | Source |
|---|---|---|
| Brand platform fee | 10% standard, 8% Verified, "charged only on work you approve" | [page /pricing][page Org §4.1][docs] |
| Fee example | $1,000 budget pays creators about $909 at standard | [docs] |
| Whop processing fee on funding | Passed through, itemized, added to the deposit, not refundable | [page Org §4.2, §10.5][docs] |
| Creator fee, CPM and pool | Flat 10% | [page /pricing/creators][page Creator §5.1] |
| Creator fee, per post and retainer | 10% under $5,000 budget; 0% ("Premium") at $5,000 or more | [page Creator §5.2][docs 15725120] |
| Later budget increase | Does not change the fee for existing work | [page Creator §5.2] |
| Legacy creator fee | Earlier-version campaigns can show 7% | [docs 15725120] |
| Creator overrides | "a few creators have their own fee"; creator override and tier in fee copy | [docs][code] |
| Creator fee worked example | $1.75 per 1,000 x 8,000 views = $14.00, minus $1.40, $12.60 | [docs 15725120] |
| Per post example | $50 post pays $45 on a $3,000 campaign, $50 on an $8,000 one | [docs 15725120] |
| Cap example | $1 per 1,000, $400 max, 500,000 views: $500.00 earned, capped $400.00, fee $40.00, $360.00 received | [docs 16829621] |
| Minimum campaign budget | $1,000 (CPM, per post, retainer); no maximum | [page Creator §6, Org §5][page FAQ] |
| Top-up minimum | $100 | [docs] |
| Refund fee | Usually 10% of unspent, up to 20% | [docs 15319798][page Org §10.4] |
| Refund review time | 5 to 7 business days | [page FAQ] |
| Minimum withdrawal | $1, no CR fee | [docs][page] |
| Whop payout speed | Standard up to 5 business days (terms: about 3 to 5); instant for a Whop fee | [docs][page] |
| Submission window | 30 minutes after posting | [docs][page Creator §7.12] |
| CPM round | 7 days earning + 3-day hold, about every 10 days, to 30 days after submission | [docs][page] |
| CPM cutover date | 25 September 2026 14:00 UTC | [docs] |
| Per post settlement | About 15 minutes (help); within minutes Verified, within 3 business days others (terms) | [docs][page] |
| Retainer settlement | About 15 minutes after cycle end | [docs] |
| Pool settlement | 3-day hold after end; CR may end after 30 idle days | [page] |
| Tracking window | Usually 30 days, sometimes 7 (glossary says 7 default) | [docs][page] |
| CR review of stale pending | More than 7 days pending | [page Creator §7.2, Org §6.3] |
| Brand review deadline | 72 hours after threshold (terms) vs 7 days (FAQ) | [page] |
| Bot score | 0 to 100, threshold not public | [docs][page] |
| Appeal windows | Rejection 30 days, ban or botting 180 days, one per decision | [page Creator §10.3] |
| Appeal answer target | 2 to 7 days (help) vs 10 business days (terms) | [docs][page] |
| Appeal evidence | 5 files, 2000-char body, video up to 104,857,600 bytes | [code 1t4li9964dwtl.js] |
| Account deletion | 30 days to close; 6-day social access cutoff; record kept 24 months | [page] |
| OTP | 6 digits, 30 s resend; rate buckets cooldown (30 s or less), burst (600 s or less), daily | [page][code] |
| Partner creator referral | 3% of the creator's net payout for 12 months, 30-day last-click window | [page /partner-terms Schedule A] |
| Partner business intro | 30% of the org fee and creator fee CR keeps; optional per-business cap; intro lapses after 6 months without signup | [page /partner-terms Schedule B] |
| Partner math | US cents, half a cent rounded up; re-apply usually 30 days after decline | [page /partner-terms] |
| Partner codes | Up to 5, 3 to 64 chars, landing up to 200 chars | [code 2vkbf2t-k8tpc.js] |
| Non-circumvention | 6 months CPM, 12 months per post, retainer, pool; damages greater of $1,000 or 2x the fees | [page Org §15.2 to 15.3] |
| Liability cap (creator) | Greater of 12 months' fees paid or US $500; arbitration opt-out within 30 days | [page Creator §19.2, §18.4] |
| CPM benchmarks | $0.80 to $2.00 fills, $1.00 most common, $1.50 to $2.00 most reliable, below $0.50 about half never start; min payout $2 typical, cap $200 typical (85K to 330K views); spend about 4 to 5% of budget a week; $5,000+ budgets drew hundreds of clips, under $2,000 often none | [docs 15319800] |
| CPM calculator | Rate "$1 to $2" per 1,000 on clipping, "Up to 10%" fee; currencies USD, EUR, GBP, CAD, AUD, AED, SGD | [page /cpm-calculator] |
| Discover budget buckets | Under $5K, $5K to $100K, $100K+ | [code 30gnqgsh5x8d6.js] |
| Interest popup | After 10 s, once per campaign | [code] |
| Quiet campaign | No brand review in 30 days | [code] |
| Time constants | 60 s, 1 h, 1 day, 1 s; video aspect 16/9 | [code module 759342] |
| Unknown constants | 30, 10, 100, 160, 20000 in the appeal module | [code 1t4li9964dwtl.js] |
| API keys | Up to 25 per org; expiry 7, 30, 60, 90, 180 days, 1 year, custom up to 730 days, or none; 6-digit email code valid 5 minutes; revoke in about 1 minute | [docs] |
| Webhooks | 10 per org, 6 events each, 10 retries over at least 73.5 h, disable after 72 h | [docs] |
| FTC | Disclosure at the start of video (oral within first 10 seconds) and top of caption; platform toggles; "#Collab", "#Sp" non-compliant; non-compliance means rejection and forfeiture | [page /ftc-compliance §3 to §8] |
| Political content | Not allowed on TikTok or X | [page Creator §12.11] |
| NCII takedown | Within 48 hours | [page Creator §12.8] |
| DMCA restore | 10 to 14 business days after counter-notice | [page] |
| OAuth migration notice | At least 2 weeks | [page Creator §14.4] |
| Telemetry sampling | `auth_session.established` 100% ClickHouse and PostHog; `creator_gate.resolved` 100% ClickHouse, 10% PostHog | [code] |
| Black Friday Heist contest | 1 point per dollar, 2 from Nov 22 2026, 3 on "3x" campaigns; top 20 win GTA VI, #1 also a console; 100-point minimum; ran Nov 18 to Dec 9 2026 | [page /gta6-contest-rules] |
| Business intro (refer page) | "30% of our profit on everything they spend", paid monthly, for as long as they spend | [page /refer] |
| Pro Creator | Invite only or apply; personal goal and deadline; amounts not published | [page /pro-creators] |
| Brand funding methods (marketing) | "card, bank or crypto", total includes processing | [page /launch-a-campaign] |
| Demo call | 20 minutes; invite within 2 minutes | [page /confirmation] |
| Lead qualifier budget bands | $500 to $5000, $5k to $10k, $10k to $30k, $30k+ | [page /embed/qualify] |
| API change-feed lag | 30 s | [docs llms-full.txt] |
| API feedback context | 16,384 bytes, 16 levels | [docs llms-full.txt] |
| OAuth re-sign-in | 90 days max, 30 days unused | [docs llms-full.txt] |

Ownership [page Creator §17.3 to §17.8, Org §12]: an approved submission grants CR and the brand a perpetual, worldwide, royalty-free, non-exclusive, sublicensable licence including paid ads; retainer deliverables are work for hire; brand-supplied footage means the brand owns the final clip; an unapproved draft stays the creator's; name and likeness limited to that campaign and clip; portfolio use allowed unless the brand opts out.

---

## 7. Differences vs Whop Workforce (Bounties)

Source for the Whop side: `/Users/Brodie/ai-distribution-creator-army/WHOP-TEARDOWN.md` sections 2.2, 2.3, 3.1, 3.2 and 4.

| Area | Content Rewards | Whop Workforce / Bounties |
|---|---|---|
| Operator | Content Rewards Inc., own app; Whop only funds and pays out [page] | Whop native, business "More" menu, Beta and waitlist [ui] |
| Pay unit | CPM, per post, retainer, pool, CPM bonus [code][docs] | Fixed reward per accepted submission; protobuf `PER_VIEW` exists but no view tracking seen [docs][code] |
| Proof | A public post URL from a linked social account, checked for account, duplicate, freshness, sound [docs][code] | Livestream or screen recording, or links and files, up to 10 each [ui][docs] |
| Account linking | OAuth per platform, Facebook Reel code, bio code; Whop-linked accounts do not count [docs] | Not required; deliverable is uploaded proof [docs] |
| Submission window | 30 minutes after posting [docs] | One attempt at a time, no posting window [docs] |
| Eligibility | Open, application with screening, private invite, invite links; creator caps and post caps [code][docs] | Country list; per-user accepted limit, default 1 [docs] |
| Funding | Minimum $1,000, top-ups $100+, via Whop checkout, fee itemized on top [docs][page] | Escrow of reward x slots at create, at least $5 [docs] |
| Fees | Brand 10% or 8% inside the budget; creator 10% or 0% on large per post and retainer [page][docs] | Net reward after a platform fee; about 30% INFERRED from displayed amounts [ui] |
| Review | Brand approves, rejects with typed reason, reject-and-ban, flag to staff; 72 h deadline, overdue first [docs][page] | Dashboard approve or deny; reviewer portal with votes and `vote_threshold`; reason codes [code][docs] |
| Reject reasons | Free text from the brand; submit-time codes duplicate_post, post_age and others [code][docs] | Codes requirements_not_met, missing_or_unclear_proof, wrong_or_unrelated_submission, fake_or_manipulated_proof, policy_or_safety_issue, other [code] |
| Fraud | Bot score 0 to 100 from a third-party provider, auto-flag, CR-only clear, permanent ban, linked-account blocks [docs][page] | Approval rates per worker and platform; `fake_or_manipulated_proof` reason [code] |
| Payout timing | Rounds of 7 + 3 days, 30-day window; per post minutes to 3 business days [docs][page] | On approval, from escrow [docs] |
| Clawback | Unpaid set-aside returns; confirmed fraud offsets settled balance [docs] | No clawback described; payouts on approval [docs] |
| Appeals | One per decision, 30 or 180 day windows [page] | None documented |
| Ending | Budget out pauses; refund of unspent with up to 20% fee [docs][page] | Cancel refunds immediately if nothing is in flight [docs] |
| Statuses | Submission pending, approved, rejected plus separate flagged and deleted [docs] | in_progress, submitted, approved, denied [docs] |
| Developer surface | REST v1, webhooks, MCP, OAuth apps, scoped keys, idempotency [docs] | REST bounties and submissions; no approve call; no bounty webhooks [docs] |
| Rights | Perpetual licence to brand on approval; work for hire on retainer [page] | Not documented in the Whop teardown |

INFERRED: Content Rewards is built for distribution at volume (views are the product), Bounties for task completion (the deliverable is the product). The legacy Whop-hosted Content Rewards app (`ContentRewardsCampaign`, `auto_approve_submissions_in_hours`, statuses ACTIVE, PENDING, EXPIRED, ARCHIVED) is a predecessor; CR's new app has no auto-approval (the marketing and legal pass found "There is no auto-approval") [code Whop][page].

---

## 8. What this means for the AI Distribution Creator Army build

Context from `WHOP-TEARDOWN.md` section 5: our program pays 5% of cash collected net of fees on a $6,997 AUD seat inside a 90-day credit window, with manual payouts the owner makes outside the app. Nothing below moves money. Every figure below is ours or copied from the rows above; no new numbers.

### P1
1. Posting window and proof checks. Require each submitted post to be from a creator's registered handle, never submitted before, and submitted soon after posting. Mirror the four checks (account, duplicate, freshness, required element) with codes like CR's `duplicate_post`, `post_age`, `unlinked_account`, `unsupported_platform`. The window length is our call [code][docs].
2. One post, one campaign. Dedupe on canonical post URL across all campaigns, and block resubmission after rejection [code][docs].
3. Review deadline with oldest-first ordering. Show an overdue badge and refuse approval of newer items while older ones are overdue (CR `review_order_required`). Set our own deadline; CR's two sources disagree (72 h vs 7 days) [page][docs].
4. Separate `flagged` and `deleted` from `status` on submissions and commission lines, so a hold never rewrites a decision [docs].
5. Ledger states with set-aside and reversal: pending, available, paid, reversed, plus a hold reason list modelled on CR's (pending_reviews, refund_requested, platform_hold). A refund inside our 90-day window writes a reversal line shown to the creator as clawed back [code][docs].
6. Appeals: one per decision, a fixed window, reason text and up to a few evidence files, a threaded message log and a final decision recorded in audit [code][page].
7. Reject-and-ban and flag-to-owner actions in the review queue, each needing a typed reason and hold-to-confirm, logged to audit [docs].
8. Requirements as the only valid grounds for rejection, versioned, with creator confirmation stored per version (CR disclaimers and requirements confirm) [code][page Org §5.6].
9. FTC disclosure rule in the content kit and as a review checklist item (start of video, top of caption, platform paid-partnership toggle; "#Collab" not enough) [page /ftc-compliance].
10. Application screening with typed questions (input, textarea, select, checkbox, file), pending, approved, rejected, withdrawn, and low-effort answer detection as a reviewer hint [code].
11. Idempotency keys on every write that creates a payout request or a ledger line [code][docs].
12. Creator-facing payout timeline ("Queued", "Arriving", "Received") mapped to our pending, available, paid [page][docs].
13. Per-creator override record with a required reason and audit, matching CR creator terms (reason 3 to 500 chars) [docs].
14. Account deletion flow with a cooling-off period and retention of payment records, aligned with our PII-first default [page].

### P2
1. View tracking for any future per-view pay, only from platform APIs or reviewed evidence, with a monitoring window, a fraud score and clawback before settlement. Until then, no per-view pay (unchanged from the Whop teardown) [docs][page].
2. Pool or leaderboard prize model: a fixed pot split by a counted metric at the end of a period, with standings visible during it [docs][code].
3. Signed outbound webhooks in Standard Webhooks format (`webhook-id`, `webhook-timestamp`, `webhook-signature`), retries and auto-disable [docs].
4. Read-only client or partner reporting identity like CR brand accounts (no rates, fees or earnings exposed) [docs].
5. Public creator discover page with saved and not-interested states, only if we run more than one campaign [code].
6. Partner referral tracks (creator referral vs business introduction) with last-click attribution and held credits released by the owner [page /partner-terms][code].
7. Quiet-campaign warning when the owner has not reviewed in a set period [code].
8. MCP or API surface for the owner's own agents, read-only first, with `intent` logged per call [docs].
9. Shareable live report link for a campaign (CR `/share/report/:token`) [code].

---

## 9. UNCONFIRMED

1. Request and response body field names for most of the 735 to 739 RPC calls, including apply, apply accounts, create submission, withdraw, appeal and decision. The callers sit in route chunks that only load after sign-in [code].
2. Whether app RPC auth is a session cookie, a Bearer token, or both. One pass saw `Authorization: Bearer` plus a 401 invalidation hook; others saw session recovery via `/session-refresh` [code].
3. The bot score threshold value, and whether it is per campaign [docs][code].
4. Server-side fee percentages per campaign (`admin/campaigns/:id/fee`, `feeSchedule`), the creator fee tiers and how creator overrides are stored [code].
5. Partner commission rate and cap values in code; only the Partner Terms' standard 3% and 30% are known [page][code].
6. Brand review deadline: 72 hours (Org Terms §6.9) vs seven days (FAQ) [page].
7. Tracking window: usually 30 days vs 7 days by default (Glossary) [docs][page].
8. Per post settlement: about 15 minutes, 15 to 30 minutes, or within 3 business days for non-verified orgs [docs][page].
9. Appeal answer time: 2 to 7 days vs 10 business days [docs][page].
10. Error status mismatches between app and public API: REVIEW_ORDER_REQUIRED 412 vs 409; CLAIM_REQUIRED and VERIFICATION_REQUIRED 401 vs 403 [code][docs].
11. Purpose of `/c/api/beacon` (INFERRED POST-only telemetry) and why `/c/finance` returns 500 [page].
12. Whether `creator-payout-accounts` is a live direct-to-bank rail alongside Whop, and what provider backs it [code].
13. Whether "Elements" and "setupIntent" deposits mean Stripe [code].
14. Meaning of appeal-module constants 30, 10, 100, 160, 20000, and whether `0x1400000` is the image size cap [code].
15. Purpose of the 12 hard-coded campaign UUIDs exported as `R` in module 68910 (INFERRED featured or pinned) [code].
16. `sitemap-campaigns.xml` state: 786 URLs on one read, "temporarily unavailable" on another [page].
17. Contents of the Solutions and Resources nav dropdowns [page].
18. Whether Sanity backs any content [page].
19. RESOLVED: `campaigns:write` includes `campaigns:read`; full bundle rules in 4.5 [docs].
20. The logged-in apply modal, brand console and campaign wizard at runtime; not opened because nobody signed in [code].
21. Privacy Policy sections 1 to 5, 8, 9 and 11 to 13; Org Terms §§14 and 16 to 26; Creator Terms §§18 to 33 beyond the opt-out and liability lines were not read [page].
22. The server action ids behind the 40 hex `next-action` values seen on `/c/submissions` [code].
23. How `deals` work for agencies beyond list, summary, answer and the staff routes [code].
24. Whether the marketing claims (creators, paid out, brands, campaigns, agencies, monthly visits) are current; they are stated by the company and not verified [page].
25. Funding rail: `/launch-a-campaign` says pay "by card, bank or crypto" in Content Rewards, while docs and Terms say fund and top up inside Whop. Which rails are live, and whether Elements is Stripe, is not confirmed [page][docs][code].
26. Business intro rate base: "30% of our profit" on /refer vs 30% of the org fee and creator fee CR keeps in Partner Terms Schedule B [page].
27. What vouching does (4.6, 5.17), what `flags/:id/manage`, `disputes` and `botting-responses` cover for creators, and the request bodies of every 4.6 call [code].
28. Pro Creator goal amounts, the "reviewed first" mechanism and the weekly bonus terms [page].
29. Pages behind sign-in not rendered: `/c/giveaway`, `/c/pages`, `/c/analytics`, `/c/partner/*`, the brand console [code][page].
30. Independent view verification vendor ("an outside company", beta with selected agencies) and whether it is the same as the Bot Score provider [page /faqs].
