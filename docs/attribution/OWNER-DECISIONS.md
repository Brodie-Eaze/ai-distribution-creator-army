# Owner decisions

Date: 14 Dec 2026. These are the choices only the owner can make. Both designs' open questions are merged here with duplicates removed (DESIGN §23 and WORKSHOP-FUNNEL §12 map their old ids to these). The first option in each list is the recommendation. Nothing here is decided in code: each answer becomes a setting, a terms version or a template choice.

Engineering can build and run shadow mode before any of these are answered. The ones marked **before money cutover** must be answered before phase F. The ones marked **before funnel launch** must be answered before phase F4.

---

## Credit rules

**C1. When two creators both reached a person, who gets the sale?** (before money cutover)
1. The creator whose link brought them to the workshop sign-up, locked for the sale window. Rewards the creator whose work produced the buyer, and stops later link drops in comment threads from taking it.
2. The last creator link the person clicked before paying (today's rule). Rewards whoever posted last.

**C2. Should credit lock only after the person proves their email (opens the join link or attends)?**
1. No, lock at sign-up, and rely on the shared-browser rule and fraud flags. Simpler for creators to understand, and the squatting case is already contained.
2. Yes. Stronger against creators registering other people's emails, but a real guest who never clicks anything can be taken by a later creator.

**C3. What should a typed referral code do when there was no click?**
1. Give the creator a provisional sign-up, held for your review before any sale pays. Keeps word-of-mouth referrals without letting a leaked code take credit.
2. Ignore typed codes entirely. Hardest to game, loses offline referrals.

**C4. A person pays in instalments. Does every instalment pay the creator?**
1. Each payment must fall inside the sale window from sign-up (today). No change from what creators get now.
2. Lock the customer to the creator for every later payment. More generous, and a payment years later still pays out.

**C5. A sale comes in for a creator who is now inactive. What happens?**
1. Hold it for your review. You decide case by case with a reason.
2. Reverse it automatically. Cleaner, but a creator who left on good terms loses a sale they produced.

**C6. Should a held sale you never review expire?**
1. Yes, reverse it after a period you set, with a reason code. Stops held money sitting forever.
2. No, hold until reviewed (today).

**C7. Fraud thresholds and rules.** (after two weeks of shadow data)
1. Set thresholds for code velocity, one click crediting many people, click-to-sign-up speed and conversion outliers from the observed data the console shows. Numbers from real traffic, not guesses.
2. Leave every rule in observe mode.
Also: do creator terms ban bidding on your brand name in paid search? If yes, a rule can flag creator clicks that arrive from search ads.

**C8. How much notice do creators get before a terms change takes effect?**
1. A notice period you set, stored on each terms version. Creators are never surprised by a rate or window change.
2. Effective immediately for new leads only. Existing leads keep their terms either way.

## Payments and Stripe

**P1. How do partners pay today, and may the system create the payment link?** (before money cutover)
1. Sales sends a Stripe Checkout link created by this system for that person. Every sale then matches its creator exactly, even with a different billing email. The system never moves money; the customer pays Stripe.
2. Keep the current link or form. Sales match by email only, and a different billing email lands in the unattributed queue.
Tell us what is used today: Payment Link, Checkout from another system, invoice, or a GHL order form.

**P2. Is the Stripe dispute fee taken off the commission base?**
1. No, commission stays on the original net; a lost dispute reverses the commission only. Creators are not charged for your payment processor's fee.
2. Yes, subtract it.

**P3. A creator owes a clawback and earns nothing more to net it against. What happens?**
1. Carry it forward against future earnings and write it off after a period you set. No awkward invoices to creators.
2. Write it off at once.
3. Ask the creator to repay.

## Messaging and consent

**M1. Which email provider and sending domain?** (before funnel launch)
1. Postmark, with separate transactional and broadcast streams, on a subdomain you control. Built for join-link delivery.
2. Amazon SES with configuration sets. Cheaper, more setup and monitoring.
We need DNS access for SPF, DKIM and DMARC either way.

**M2. Which countries do you text, and who holds the Twilio account?** (before funnel launch)
1. Australia and the US from the start, with a dedicated AU number or registered sender ID, and US 10DLC registration in your business name. Covers both audiences.
2. Australia only at launch.

**M3. Which messages are transactional and which are marketing?** (counsel; before funnel launch)
1. Transactional: confirmation, join link, reminders, cancellation, new time. Marketing: replays, no-show follow-ups, next-session offers, anything sales-related. The safe split.
2. Treat the replay sent to someone who attended as transactional. Counsel must agree.

**M4. Consent wording, AU quiet hours and STOP reminder cadence.** (counsel; before funnel launch)
1. Counsel signs off the checkbox wording, your quiet hours for AU, and how often marketing SMS repeat the STOP line. Each is versioned so a record proves what a person agreed to.
2. Launch with email only until counsel signs off SMS.

**M5. Reminder timings and copy.**
1. Day before, hour before and starting now. A common, simple set.
2. Keep your current `workshop_reminders` timings, which carry over automatically.

**M6. Do AU and US visitors need a cookie notice for the creator tracking cookie?** (counsel)
1. Ask counsel; the cookie is first party and used only for the creator program.
2. Show a notice anyway.

## Zoom

**Z1. Zoom Meetings or Webinars, and how many people per session?**
1. Meetings with registration, with a capacity set from your licence. What the code supports today.
2. Webinars, if you need more seats or panelists.

**Z2. How long before a session starts does it stop taking sign-ups?**
1. A cutoff you set in minutes. Stops people booking a session that is about to start.
2. Take sign-ups until the start time.

**Z3. How long before a session should missing join links wake someone?**
1. A window you set; inside it, a guest without a join link pages the on-call person.
2. Never page; check the console before each session.

**Z4. Where are replays hosted and how long do replay links work?**
1. A host you choose, with a link lifetime you set.
2. No replays.

**Z5. How many minutes must someone stay to count as attended?**
1. A minimum you set per workshop (the setting exists today). Stops a 30-second drop-in counting as attended.
2. Any time at all counts.

## Creator-facing data

**D1. Should creators see how many of their partners are pending, ready or paid?**
1. No. Show partner counts per session only. Paired with a payout, counts by payment state let a creator divide and work out the commission per partner, and from that the price.
2. Yes, and accept that creators can do that arithmetic.

**D2. Should tiny per-session counts be hidden from creators?**
1. Show exact counts per session, never by day. Counts are what you asked for, and no day-level detail points at one person.
2. Hide counts below a minimum you set.

## Rollout

**R1. How long should shadow mode run before money cutover?**
1. At least one full payout cycle with zero unexplained differences. Every rule then meets real refunds and payouts before it pays anyone.
2. A fixed period you set.

**R2. How long do we keep attribution records?** (accountant to confirm)
1. Commission and ledger records for the accounting period your accountant sets; unconverted click details deleted once they can no longer credit anyone (already designed).
2. Keep everything indefinitely.

**R3. Once the new workshop pages are live, can the GHL registration webhook be retired?**
1. Yes, retire it after the funnel cutover. Until then, add the shared secret header in the GHL workflow and create the GHL token with read-only scopes.
2. Keep it as a backup source.

**R4. When you add a new workshop type, should every approved creator get a page for it automatically?**
1. Yes, for every type that has a published default page. One click stays one click.
2. You choose which creators get each type.

**R5. Bounce and complaint alert thresholds.**
1. Set after two weeks of real sending data. Numbers from real traffic.
2. Use the provider's published guidance from day one.

**R6. Where does `MOBILE_AUTH_EMAIL_HOOK` point today and what does it send?**
1. Tell us first, then it moves to our own email adapter. It may carry sign-in emails, so switching it off blind could lock creators out of the app.
2. Move it to our adapter now and watch for failed sign-ins.

**R7. Who works the sales handover queue, and what makes someone ready for sales?**
1. Attended the session, shown in the console queue for a named person. Simple and measurable.
2. Attended, or watched the replay past a point you set.
