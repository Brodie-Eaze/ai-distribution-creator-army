# Public: Apply to create

Purpose: a prospective creator applies to join the Creator Army from the form on the landing page.
Who can see it: anyone, no session. The form is part of `/` (apps/landing/index.html, section `#apply`, line 334). Its endpoints are public POSTs in backend/server.js: `/api/apply/media` (line 279), `/api/apply` (lines 285-307), and GET `/api/questions` (line 758). `/api/apply` is the one public POST that still answers while the database is down (backend/server.js:258).
URL(s): `/#apply`, POST `/api/apply`, POST `/api/apply/media`, GET `/api/questions`.

## Controls
| Control | Role | Route / method | Handler | What it changes | What the user sees after | Proof test | Status |
|---|---|---|---|---|---|---|---|
| "First name" (input `#fn`, required) | public | sent in the JSON to POST `/api/apply` | client: inline submit handler in apps/landing/index.html; server: `cleanApplication` backend/lib/input.js:16 | `applications.payload_enc` | inline error "Please fill in first name." when empty | system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence" | works |
| "Last name" (input `#ln`, required) | public | as above | as above | as above | "Please fill in last name." when empty | as above | works |
| "Email" (input `#em`, required) | public | as above | as above; server also checks `validApplication` backend/lib/input.js:30 | `applications.email_hmac`, payload | "Please check your email address." when malformed | creator-portal#1 (fixed there); system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence" | works |
| "Mobile" (input `#mo`, required) | public | as above | as above | payload | "Please fill in mobile." when empty | as above | works |
| "Where are you based?" (input `#lo`, required) | public | as above | as above | payload `location` | named error when empty | MISSING | works (by code) |
| Platform checkboxes "Instagram", "TikTok", "YouTube", "Facebook", "LinkedIn", "X", "Threads", "Podcast" (toggle, at least one) | public | client only until submit | inline script `#pts` change handler | adds or removes a row with "<Platform> profile link" and "<Platform> audience size" | with none ticked: "Pick at least one platform you post on." | creator-portal#1; system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence" (server refuses an empty platform list with 400) | works |
| "<Platform> profile link" (url input in each platform row, required) | public | in `platforms[].link` | client `ok()` needs `https?://`; server `url()` in `cleanApplication` | payload `platforms`, `platform_links` | "Please check <platform> profile link. It should start with https://" | MISSING | works (by code) |
| "<Platform> audience size" (custom dropdown over a select: "Under 1k", "1k to 10k", "10k to 50k", "50k to 250k", "250k+") | public | in `platforms[].audience` | inline script `dd()` (ArrowUp, ArrowDown, Enter, Space, Escape, Tab, click) | payload | chosen size shows on the button | MISSING | works (by code) |
| "What do you make content about?" (input `#ni`, required) | public | `niche` | as above | payload | named error when empty | MISSING | works (by code) |
| "Who watches it?" (input `#pe`, required) | public | `audience` | as above | payload | named error when empty | MISSING | works (by code) |
| "How often do you post?" (custom dropdown `#fq`: "Daily", "A few times a week", "Weekly", "A few times a month") | public | `post_frequency` | inline script `dd()` | payload | value on the button | MISSING | works (by code) |
| "On camera?" (custom dropdown `#cm`: "Yes, I talk to camera", "Sometimes", "No, voiceover or text only") | public | `on_camera` | inline script `dd()` | payload | value on the button | MISSING | works (by code) |
| "Links to two or three posts you are proud of" (url inputs `#l1` required, `#l2`, `#l3` optional) | public | `post1..post3` | client `ok()`; server joins into `best_posts` | payload | "Please check a link to a post. It should start with https://" | MISSING | works (by code) |
| "Media kit or portfolio" (url input `#mk`, optional) | public | `media_kit` | server `url()` | payload | none | MISSING | works (by code) |
| "Upload your best work" (file input `#pfu`, many, images and mp4 or mov, up to 12, 100 MB each) | public | POST `/api/apply/media` (multipart, field `media`), one request per file, one after another, starting as soon as they are picked. Submit waits for them | client: portfolio IIFE at the end of apps/landing/index.html; server: backend/server.js, `uploads.receive(req, env, 'portfolio')`, written to disk as it arrives, one at a time per visitor, six in all | private portfolio file on disk or bucket (only an admin session can open `/admin/portfolio/<name>`); rate limit 30 per 10 minutes per IP (`portfolioLimited`) | a tile with the preview, "Uploading", then the file name kept; "Over 100 MB", "Too many uploads, wait a few minutes" or "Could not upload" on the tile | system.test.js: "admin password, signed session, CSRF and approval create hashed links" | works |
| "Remove" (button on each uploaded tile) | public | client only | portfolio IIFE `b.onclick` | removes the name from the list sent at submit | tile disappears | MISSING | works, but a file that had fully arrived stays stored |
| "Have you worked with brands before?" (input `#bw`, optional) | public | `brand_work` | server `str(…,500)` | payload | none | MISSING | works (by code) |
| "Why do you want to create with us?" (textarea `#wy`, optional) | public | `why` | server `str(…,1500)` | payload | none | MISSING | works (by code) |
| Owner questions (one textarea per question, `data-q`, required or "Optional") | public | GET `/api/questions` builds them; answers sent as `answers` | client: `fetch('/api/questions')` in the inline script; server: backend/server.js:767, `hub.answers` backend/lib/hub.js:414 | answers stored inside the encrypted payload | missing required answer: client names the field; server 400 "Please answer every required question." | p0.test.js: "custom application questions render, are required when set, and are stored encrypted with the application"; journeys-admin.test.js: "settings: apply form questions save and the public form reads them; blank ones are refused" | works |
| "I am 18 or over and agree to AI Distribution contacting me about my application by email and text." (checkbox `#ag`, required) | public | `consent`, `consent_text` | client `ok()`; server `validApplication` needs `consent === true` | payload `consent`, `consent_at`, `consent_text` | "Please tick the box to continue." | creator-portal#1 | works |
| Honeypot `company` (hidden input `#hp`) | public (bots) | `company` | `submissionGuard` backend/lib/input.js:42 | nothing is stored | 200, so a bot sees success | system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence" | works |
| Progress bar (`#bar`) | public | client only | inline `prog()` | nothing | fills as required fields pass | MISSING | works (by code) |
| "Submit application" (submit button) | public | POST `/api/apply`, JSON | backend/server.js:285-307 | `applications` row (status pending, `email_hmac`, `payload_enc`, `ip_hmac`) via `store.apply` backend/lib/store.js:29; receipt email queued in the outbox (`mail.applied`, key `creator.applied`, backend/lib/mail.js:57); team alert `team.notify(system,'applications',id)`; GHL relay to `GHL_HOOK` when relays are on (`ghlRelay` backend/server.js:137-139) and `relayed_at` or `relay_error` saved; per-IP limit 5 per 10 minutes | button reads "Sending...", then the form is replaced by "You are in the queue." with the spam folder note; 429: "Too many tries. Please wait a few minutes and try again."; other failure: "That did not send. Please try again in a moment." | system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence"; onboarding-b.test.js: "journey: apply sends a receipt once, approve sends the welcome email once with the one-time link"; system.test.js: "HTTP boundaries reject malformed attendance, oversized input and repeated submissions" | works (fixed since creator-portal#1 "no email confirmation of receipt") |
| Submit while the database is down | public | POST `/api/apply` | backend/server.js:291-305 (`relayOnly`) | nothing stored; relayed to GHL only | 200 when the relay worked; 503 when `GHL_HOOK` is not set, 502 when it failed; the page shows "That did not send." for both | review.test.js: "missing or invalid configuration preserves the landing page and original relay-only apply statuses" | works |
| "You are in the queue." (done panel) | public | none | apps/landing/index.html:371 | nothing | "We read every application and will email you." plus the private link and spam note | creator-portal#1 | works |

## Jobs
### Apply to become a creator
1. Fill name, email, mobile and location (inputs). proof: system.test.js: "forms validate, honeypots disappear and missing relays succeed after encrypted persistence"
2. Tick platforms and give a link and audience size for each. proof: same test (empty list is 400)
3. Answer content questions, links, optional uploads ("Upload your best work"). proof: system.test.js: "admin password, signed session, CSRF and approval create hashed links"
4. Answer the owner's extra questions. proof: p0.test.js: "custom application questions render, are required when set, and are stored encrypted with the application"
5. Tick consent and press "Submit application". proof: onboarding-b.test.js: "journey: apply sends a receipt once, approve sends the welcome email once with the one-time link"
6. See "You are in the queue." and receive the receipt email. proof: same test
Job proof: onboarding-b.test.js: "journey: apply sends a receipt once, approve sends the welcome email once with the one-time link". Status: works

### Apply twice with the same email
1. Submit the form a second time with the same email (after the rate window). proof: MISSING
2. The page shows the same thanks. Nothing new is saved, the first application stays as it was, and the answer is the same as for a new person. proof: portfolio-files.test.js: "nobody can tell from the answer who has applied before"
Job proof: same test. Status: works

## Data shown
| Figure | Source (file:line) | Agrees with elsewhere? |
|---|---|---|
| Extra questions and whether each is required | `hub.questions`, served by backend/server.js:767 | Same rows the console Settings page edits (`#apply`, POST /admin/settings/save, backend/lib/console-settings.js saveQuestions). |

## Applicant files

- A file goes into `portfolio` as soon as it has fully arrived, before the form is submitted. Live uses the same folder, so a roll back or forward keeps every file in reach.
- An application that names a file the server does not have is not saved (410, with the names). The form sends those files again and asks the applicant to submit once they finish.
- Nothing deletes applicant files. Some end up with no saved application naming them: the form was abandoned, "Remove" was pressed after the file arrived, the person had already applied, the application was passed on while the database was down, or the creator was erased. How long to keep them is the owner's decision.
- Open gap: erasing a creator clears the application, including its list of files, but the files stay on disk, as they do on live. Do not delete them because no saved application names them. Nothing records who uploaded a file, and two people with the same video share one. Tried on made-up data, that rule lost a file another person then submitted, and a crash part way left a file with no record of whose it was.
- Closing it needs three things: an owner for each new upload, the files to delete written down in the same transaction as the erase, and no older release running beside it. Files from before then have no known owner, so a person has to decide about those.
- `node scripts/portfolio-storage.js` gives the totals. It never shows names or people.
