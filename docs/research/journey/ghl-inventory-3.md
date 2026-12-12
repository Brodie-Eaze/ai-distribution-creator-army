# GHL feature inventory 3: Sites

Area covered: funnels, websites, blogs, forms, surveys, quizzes, chat widget, QR codes, trigger links, URL redirects, media library, domains, SEO.

Method and tags
- [api] read from the GHL MCP connector's operation registry (describe_operation only, no records pulled). Every call was a schema read. Nothing in GHL was opened, changed or listed.
- [docs] from help.gohighlevel.com articles or GHL's own blog, plus well-documented product behaviour.
- [ui] none in this pass. The Chrome UI walk was skipped. The only sub-accounts on the connector are AIFS partner and AES client locations, and those are off limits. No Creator Army location showed up (a `creator` search returned only an AES client).
- INFERRED marks a guess.

Fit line: "Creator Army fit" says whether a creator-referral workshop business (creator posts link, audience registers for a Zoom workshop, attendees book a call, buyers pay a seat, creator earns commission) would use it.

---

## 1. Funnels

What it does. Multi-step page sequences (opt-in, thank you, order form, upsell, webinar registration, confirmation). Each funnel has ordered steps. Each step has a page and optional split-test variation. [docs]

Key settings and data
- Funnel list: `GET /funnels/funnel/list` with `type`, `category`, `name`, `parentId` (folders), `limit`, `offset`. Response keys `funnels`, `count`. The connector notes the unfiltered list currently fails upstream, so `type=funnel` or `type=website` must be passed. [api]
- Pages per funnel: `GET /funnels/page` with `funnelId`. Pages carry `_id`, `name`, `stepId`, `funnelId`, `deleted`, `updatedAt`. Page count endpoint also exists. [api]
- Per step: path slug, domain, page SEO meta, custom head/body code, tracking code at funnel level. [docs]
- Split testing: add a variation to a step and set traffic share with a slider. Per-variant stats sit on the step's Stats tab. [docs]
- Funnel stats: page views, unique views, opt-ins (any successful form submit on a step counts), opt-in rate, sales and earnings on order steps. [docs]
- Order forms and one-click upsell: V2 funnels with the native form plus a Sell Products element collect payment, then a button on the next step can charge the upsell with no card re-entry. One upsell product per step, chained for more. [docs]
- Templates, cloning between sub-accounts via snapshots or share links. [docs]

Connects to: forms, surveys, quizzes and calendars embedded as elements; products and payments for order steps; workflows (form submitted, order submitted, funnel page view triggers); domains; media library; tracking pixels; redirects. [docs]

Creator Army fit: yes, core. The workshop registration page, thank-you page with calendar add, and seat checkout. Per-creator attribution needs URL params captured into hidden fields. Split testing is useful once traffic is real.

## 2. Websites

What it does. Same builder and page model as funnels, but pages are a navigable site (menu, header, footer, global sections) rather than an ordered step sequence. Listed by the same funnel list endpoint with `type=website`. [api] [docs]

Key settings and data: pages, navigation menu, global sections, favicon, site-wide tracking code, per-page SEO, domain plus 404 page. Same element set as funnels (forms, calendars, video, countdown, etc.). [docs]

Connects to: blogs (blog page element), forms, chat widget embed, domains, redirects, media library. [docs]

Creator Army fit: light. A public brand site and a creators info page. We already host these outside GHL (Railway), so this is low priority to rebuild.

## 3. Blogs

What it does. Hosted blog with posts, authors, categories and a blog listing page that drops into a website. [docs]

Key settings and data
- Blogs per location: `GET` blogs by location. Posts: `GET /blogs/posts/all` with `blogId`, `limit` (up to 50), `offset`, `searchTerm`, `status` (ALL, DRAFT, PUBLISHED, SCHEDULED, SCHEDULE_FAILED, ARCHIVED, DELETED). [api]
- Post fields: title, description, urlSlug, canonicalLink, imageUrl, imageAltText, author, categories, tags, status, publishedAt, isAiGenerated, currentVersion. [api]
- Authors and categories have their own list endpoints. [api]
- AI post writing, scheduling, RSS. [docs]

Connects to: websites (blog element), SEO meta, media library, social planner (INFERRED for sharing posts).

Creator Army fit: no for v1. Creators bring the audience. A blog adds little to a workshop funnel.

## 4. Forms

What it does. Drag-and-drop forms that create or update a contact on submit. Embeddable in funnels, websites, or any external site by script or iframe. [docs]

Key settings and data
- Forms list: `GET /forms/` with `limit` (max 50), `skip`, `type` (folder), `query`. Returns `id`, `name`, `locationId`. [api]
- Submissions: `GET /forms/submissions` with `formId`, `startAt`, `endAt` (defaults to the last month), `q` (contact id, name, email or phone), `limit` up to 100, `page`. Each submission has `id`, `contactId`, `formId`, `name`, `email`, `createdAt` and `others` (all other answers plus page and attribution data). [api]
- Field types: standard contact fields, custom fields, hidden fields, consent checkboxes, file upload, payment element, captcha. [docs]
- Settings: on-submit action (message or redirect URL), sticky contact (prefill for known visitors), add tags, notify users, field-level conditional logic. [docs]
- Hidden fields can be filled from URL query params, which is how UTM and referral codes get captured. [docs]

Connects to: contacts (create or merge by email and phone), custom fields, workflows (Form Submitted trigger with form filter), funnels and websites, attribution reporting, payments (order forms). [docs]

Creator Army fit: yes, core. Workshop registration and creator applications both are forms. Must keep the creator code hidden field and dedupe by email. Our own `/api/register` already does this outside GHL.

## 5. Surveys

What it does. Multi-slide forms, one question group per slide, with branching logic between slides and disqualification rules. [docs]

Key settings and data
- Submissions: `GET /surveys/submissions` with `surveyId`, dates, `q`, `limit`, `page`. Item fields `id`, `contactId`, `surveyId`, `name`, `email`, `createdAt`, `others`. [api]
- Survey list: `GET` surveys per location. [api]
- Settings: slide logic jump rules, disqualify (end survey with a message or redirect), progress bar, scoring fields (INFERRED), sticky contact, on-submit redirect. [docs]

Connects to: contacts and custom fields, workflows (Survey Submitted trigger), funnels, QR codes. [docs]

Creator Army fit: yes. A creator application (audience size, niche, platforms) with disqualify rules is a survey. Also a post-workshop qualifier before booking.

## 6. Quizzes

What it does. Scored or outcome-based quizzes built on the survey engine, with result screens per score band or outcome. [docs]

Key settings and data: questions with point values, correct answers, result pages by score range, show score to taker, redirect by outcome. Shows in QR code destinations as its own type. [docs] No dedicated quiz endpoint was found in the API registry (INFERRED: quiz results arrive as survey-style submissions and custom field values).

Connects to: contacts, custom fields, workflows, QR codes. [docs]

Creator Army fit: maybe. A "which partner path fits you" quiz could warm a creator's audience before the workshop. Not needed for v1.

## 7. Chat widget

What it does. Website chat bubble that collects name, phone and email then opens a conversation in the GHL inbox. Supports live chat, SMS fallback, and AI bot replies (Conversation AI). [docs]

Key settings and data: greeting, avatar, colours, required fields, consent text, office hours, auto-reply, "Live chat" versus "SMS chat" mode, embed script per widget. [docs] No read endpoint for widget config surfaced in the registry. [api]

Connects to: conversations inbox, contacts, workflows (Customer Replied, chat started), Conversation AI bots. [docs]

Creator Army fit: low. Registrants rarely need chat before a free workshop. Could help on the seat checkout page. Skip for v1.

## 8. QR codes

What it does. Generates trackable QR codes that point at a destination and log scans. [docs]

Key settings and data
- Destination types: Website, Review Link, Call, SMS, Email, Payment, WhatsApp, Funnel, Form, Survey, Quiz, and app store links. [docs]
- Website QR codes follow the page if its slug or domain changes. [docs]
- Design options (colour, logo), download as image. [docs]
- Automation trigger on scan is a community feature request, not confirmed as shipped. Trigger links inside QR URLs are also a request. [docs]

Connects to: funnels, forms, surveys, quizzes, payments, media. [docs]

Creator Army fit: low. Creators post links, not printed codes. A QR on a live-workshop slide pointing to the booking page is the one real use, and any QR library does that.

## 9. Trigger links

What it does. Short tracked links. When a known contact clicks one from a GHL email or SMS, the click is logged against the contact and can fire a workflow. [docs]

Key settings and data
- `GET /links/` returns `id`, `name`, `redirectTo`, `fieldKey` (the merge field such as `{{trigger_link.xyz}}`), `locationId`. A search endpoint and get-by-id exist too. [api]
- Only fires for clicks that carry the contact context (sent from GHL messages). Anonymous clicks from a social post are not tied to a contact. [docs] INFERRED from how the link is resolved.

Connects to: email and SMS builders (inserted as merge field), workflows (Trigger Link Clicked trigger with link filter), contact activity. [docs]

Creator Army fit: yes, but narrow. Good for "click to join the Zoom" and "click to book" in reminder emails, so attendance intent is logged. It cannot do creator referral attribution, because creator links are clicked by strangers. Our own `/r/<code>` links cover that.

## 10. URL redirects

What it does. Path redirects on a connected domain (for example `/join` to a funnel step or any external URL). [docs]

Key settings and data: `GET /funnels/lookup/redirect/list` with `limit`, `offset`, `search`, response key `data`. Each redirect has domain, path, target URL and type (301 or 302 per docs, INFERRED as the only options). [api] [docs]

Connects to: domains, funnels and websites. [docs]

Creator Army fit: yes, small. Short vanity paths per creator (`/sam`) to a tagged registration URL. Our own app can serve these more simply.

## 11. Media library

What it does. Shared file store for images, video, docs used across pages, emails, social and courses. [docs]

Key settings and data: `GET /medias/files` with `type` (file or folder), `parentId`, `query`, `sortBy`, `sortOrder`, `limit`, `offset`, `fetchAll`; scoped by `altId` plus `altType=location`. Response key `files`. Upload and delete endpoints exist (not called). [api] Files get a public CDN URL. [docs]

Connects to: every builder (funnels, websites, emails, social planner, memberships). [docs]

Creator Army fit: yes, for the creator kit. Creators need swipe images, videos and captions. We already run a creative vault outside GHL, so reuse that rather than rebuild.

## 12. Domains

What it does. Connect custom domains and subdomains to funnels, websites, blogs, membership portal and email sending. [docs]

Key settings and data: domain or subdomain, DNS records (A or CNAME to GHL), SSL auto-provisioned, default page and 404 page per domain, robots.txt, sitemap, per-domain tracking code. [docs] No domain endpoint surfaced in the read registry. [api]

Connects to: funnels, websites, blogs, redirects, memberships, dedicated email sending domain. [docs]

Creator Army fit: yes, but already solved. The Railway app sits on our own domain. Only needed if workshop pages stay in GHL.

## 13. SEO

What it does. Page-level search and social meta for funnels, websites and blogs. [docs]

Key settings and data: page title, description, keywords, social share image (Open Graph), canonical link on blog posts [api], custom head code per page, sitemap and robots per domain, page speed settings like lazy load (INFERRED). [docs]

Connects to: funnels, websites, blogs, domains. [docs]

Creator Army fit: low for search, high for social previews. The share image and title that render when a creator posts the link matter. Organic search does not.

---

## What the workshop business actually needs from Sites

| Need | GHL feature | Rebuild? |
|---|---|---|
| Registration page per workshop, creator code kept | Funnels + Forms (hidden fields from URL) | Yes, in our app. Already partly built (`/w/`, `/api/register`) |
| Dedupe repeat registrations | Forms sticky contact, contact merge | Yes, missing today |
| Thank-you page with calendar add and Zoom link | Funnel step | Yes |
| Seat checkout with optional upsell | Order form + one-click upsell | Yes, or keep Stripe Checkout |
| Creator application with knock-out rules | Surveys | Yes, small |
| Tracked clicks in reminder emails | Trigger links | Yes, as signed per-registrant links |
| Vanity creator paths | URL redirects | Yes, a route table |
| Social share preview | SEO meta | Yes, per page |
| Creator asset kit | Media library | Reuse creative vault |
| Page stats and split tests | Funnel stats, split testing | Later |
| Blogs, chat widget, QR codes, quizzes, websites | Various | Skip for v1 |

Sources
- [Split Testing in Funnels](https://help.gohighlevel.com/support/solutions/articles/48001230918-split-testing-in-funnels)
- [Funnel Statistics](https://help.gohighlevel.com/support/solutions/articles/48001190447)
- [Order Upsell in Forms](https://help.gohighlevel.com/support/solutions/articles/155000006914-how-to-use-order-upsell-in-forms)
- [QR Code Builder Redirect Options](https://help.gohighlevel.com/support/solutions/articles/155000005489)
- [QR Code Generation and Download Guide](https://help.gohighlevel.com/support/solutions/articles/155000004583)
- [Website QR Codes That Follow Page Changes](https://help.gohighlevel.com/support/solutions/articles/155000003196-create-website-qr-codes-that-follow-page-changes)
- [QR code automation trigger request](https://ideas.gohighlevel.com/qr-codes/p/qr-code-automation-trigger)
