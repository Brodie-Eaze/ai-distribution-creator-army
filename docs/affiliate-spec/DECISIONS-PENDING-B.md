# Decisions pending, part B (onboarding, emails, agreement)

Defaults applied from SPEC section 12. Each can be changed in Admin, Agreement (business details and terms) without code. Nothing here is legal advice.

## Needs the owner before launch

1. Lawyer review of the agreement. `content/agreement.md` is a full 21 clause draft. Admin sees a "needs a lawyer's review" note. Creators never see it. Publishing is refused until the business identity fields are filled and the owner ticks approval.
2. Business identity: legal entity name, ABN, address, contact email. Left blank on purpose. Set on /admin/agreement.
3. Email sender domain. Emails go through the existing signed email connector. Sending from the business's own domain (SPF, DKIM) needs setup outside this code.
4. The existing GoHighLevel approve relay is untouched. Until it is switched off, a creator may get both the GHL welcome and the new welcome email.
5. Set `owner_notify_email` in settings, or the "creator stuck" owner alert is logged but not sent.

## Defaults applied (spec section 12)

- D2 Hold 14 days. Clawback window 134 days (hold plus 120), because the real refund window is unknown. Settings: `clawback_days`.
- D4 Payouts monthly with A$50 minimum. No fixed pay day is invented. Settings: `payout_schedule`, `payout_minimum_cents`.
- D5 Commission is GST inclusive. ABN is asked for Australian residents before the first payout, or they tick that they have none.
- D6 No commission on your own purchase or one by a business you control.
- D9 ABN checked by check digit only. No live ABR lookup.
- D10 Emails from the business's own domain (see item 3).
- D11 Registrant first initial and city may be shown to creators.
- D13 Pending commission is still paid after a creator ends the agreement.
- D18 30 days notice for changes. A material version needs at least that notice and creators must re-accept. A plain wording change is announced but needs no action. Setting: `change_notice_days`.
- D19 `#ad` or the platform paid partnership label at the start of every post.
- Reminders 48 hours, 5 days and 10 days after approval, each sent once, stopped as soon as the steps are done. After the third, the owner is alerted and the creator shows as "Stuck" in the console.
- `review_days` blank leaves the number out of the application receipt.
- The decline email shares the internal reason only when `share_reason=on` is posted (no checkbox in the admin UI yet).

## Deferred

- Admin editing of email text (templates are code). Spec 1.8 `message_templates.system_key`.
- Backfill: creators who ticked the old placeholder agreement must accept the new published version.
- PDF is the browser print page ("Print or save as PDF"). No PDF dependency was added.
- Mobile app screens (`apps/mobile` untouched). The API endpoints exist and match the portal.
