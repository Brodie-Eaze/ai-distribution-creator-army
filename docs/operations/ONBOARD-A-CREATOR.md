# Onboarding a creator

## Before your first creator

Do these once. Both creator workflows in GHL are already published.

1. **Get the creator agreement checked.** Send your lawyer AGREEMENT-BRIEF-FOR-LAWYER.md. The onboarding page shows a placeholder agreement marked as a draft. Creators tick that they have read it, so it needs your lawyer first. The file is creators-variations/content/agreement.md.
2. **Publish the registration workflow.** Open Creator Army Workshop - Registration in GHL and flip Draft to Publish. It sends each workshop sign-up back to the site so the right creator gets credit. It no longer needs a secret header.
3. **Send registrants the Zoom link.** Nothing emails people who book a workshop seat yet. Add a confirmation email with the Zoom link and date to the registration workflow.
4. **Connect Stripe** so commission tracks itself. The steps are in SETUP-CREATOR-SYSTEM.md, section 2.
5. Optional: set DISCORD_INVITE in Railway to add a Discord step to onboarding.

Creator links already go to the workshop page on its preview address. When the page gets its own domain, change WORKSHOP_URL in Railway to the new address.

## Onboarding one creator

1. **Send them to the application.** https://creator-army-production.up.railway.app
2. **They apply.** You get an email headed "New Creator Army application" with their platforms, niche and audience. GHL adds the contact with the tag creator-army-applicant.
3. **Review them.** Open https://creator-army-production.up.railway.app/admin and sign in. The password is in ADMIN-LOGIN.txt. Approve or decline.
4. **Approval sends their links.** GHL emails the creator their onboarding page, creator link and dashboard, and tags them creator-army-creator. Admin also shows the links once on screen. Copy them if you want a backup.
5. **They finish onboarding.** On their onboarding page they save their link, accept the agreement and read the disclosure rules.
6. **They post.** Every click on their link is recorded. Sign-ups for the workshop are credited to them for 90 days.

## When something goes wrong

- **The creator never got the email.** Check the Creator Welcome workflow's execution log in GHL. If it failed, reissue their links from admin. That sends a fresh email and stops the old private links working. Their creator link stays the same.
- **An application or sign-up didn't reach GHL.** Admin lists it under Unrelayed with a Resend button.
- **A sign-up has no creator.** It appears under Unverified registrations in admin. Credit it by hand only if the referral looks real.

## Paying creators

Before you pay anyone, open admin and check three things: unverified registrations, payments waiting for review, and each creator's pending amount. Commission is 5% of cash collected after Stripe's fee. You make every transfer yourself, then mark it paid in admin. A refund after payout shows as clawback owed on that creator.
