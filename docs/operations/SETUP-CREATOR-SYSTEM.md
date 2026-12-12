# Creator Army: what you need to connect

To onboard a creator step by step, see ONBOARD-A-CREATOR.md.

Site: https://creator-army-production.up.railway.app
Admin: https://creator-army-production.up.railway.app/admin (password in ADMIN-LOGIN.txt next to this file)

Every value below goes into Railway, not into chat: project Brodie, service creator-army, Variables tab. The site redeploys itself when you save.

## 1. GHL: four workflows

Make these in the AI Distribution sub-account. Each of the first three starts with an Inbound Webhook trigger. Copy the URL GHL shows you into the Railway variable named.

### Creator applications → `GHL_HOOK`
Fields sent: first_name, last_name, email, phone, location, platform_list, platform_links, niche, audience, post_frequency, on_camera, best_posts, media_kit, brand_work, why, consent_text, consent_at, utm.
Action: create or update the contact, tag "creator applicant", notify yourself to review /admin.

### Workshop registrations → `GHL_WORKSHOP_HOOK`
Fields sent: first_name, last_name, email, phone, consent_text, consent_at, creator_code, creator_name, utm.
Action: create or update the contact, save creator_code to a custom field, add them to the workshop, send the Zoom link and reminders.

### Approved creator welcome → `GHL_APPROVED_HOOK`
Fields sent: email, first_name, link, dashboard_url, onboarding_url.
Action: email the creator their onboarding link and dashboard link. Allow contacts to re-enter, because reissuing links fires it again.

### Workshop attended (GHL calls the site)
Trigger: whatever marks someone as attended in your Zoom or GHL setup.
Action: Webhook, POST to `https://creator-army-production.up.railway.app/hooks/ghl/attended`
Header: `x-ghl-secret` set to the value of `GHL_INBOUND_SECRET` (already set in Railway, copy it from there).
Body: `{"email":"{{contact.email}}"}`

## 2. Stripe

1. Developers → Webhooks → add endpoint `https://creator-army-production.up.railway.app/hooks/stripe`, events `charge.succeeded` and `charge.refunded`. Put its signing secret in `STRIPE_WEBHOOK_SECRET`.
2. Developers → API keys → create a restricted key with read access to Charges, Balance transactions, PaymentIntents and Checkout Sessions. Put it in `STRIPE_SECRET_KEY`. This is how the site reads the real Stripe fee so commission is 5% after fees.
3. Put the partner seat's product ID (starts with `prod_`) in `STRIPE_SEAT_PRODUCT_IDS`. Only payments for that product earn commission. Anything else waits in admin for you to check.

## 3. Optional

- `DISCORD_INVITE`: the creators-only Discord invite link. The Discord step is hidden until it is set.
- `NEXT_WORKSHOP`: shown on the workshop page, written like `2026-12-17T18:00:00+10:00 | Live partner workshop`.

## How you run it

- New applications appear in /admin. Approve gives the creator a link, a workshop page, an onboarding page and a dashboard.
- Before you pay anyone, open /admin and check: Unverified registrations, payments waiting for review, and each creator's pending amount. Look at each new partner the system credits and make sure the referral looks real. A creator could click their own link and register someone they did not refer.
- Mark paid when you have sent the money. You make every transfer yourself. Commission is only payable once Stripe's fee is known.
- A refund after you have paid shows as clawback owed on that creator. Recovering it is up to you; the site records it but does not net it off later payouts yet.

## Still to do on your side

- The creator agreement on the onboarding page is a placeholder marked as a draft. It needs your lawyer before creators sign it. The file is content/agreement.md.

## Workshop page in GHL

The workshop page creators send people to lives in GHL, as a copy of the AI Millionaire funnel page.

1. In GHL, duplicate the AI Millionaire page (aidistributionpartner.com/women-millionaire or the James version). Change the button and form so they register people for the free live workshop instead of booking a demo.
2. Add two hidden fields to the form: `creator` and `cid`. Set each to fill from the URL parameter with the same name.
3. Build a workflow on that form submission:
   - Webhook: POST to `https://creator-army-production.up.railway.app/hooks/ghl/registered` with header `x-ghl-secret` set to the GHL_INBOUND_SECRET value in Railway. Body: `first_name`, `last_name`, `email`, `phone`, `consent` set to `on`, `creator`, `cid`.
   - Email and SMS the Zoom link and the reminders.
4. In Railway, set `WORKSHOP_URL` on the creator-army service to the published page address.

When WORKSHOP_URL is set, every creator link (/c/code) records the click and then sends the person to the GHL page with `creator` and `cid` attached. The sign-up comes back through the webhook and is credited to that creator for 90 days. A sign-up without a matching click goes to Unverified registrations in /admin.
