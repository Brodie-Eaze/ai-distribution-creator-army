# Runbook: a wrong payout or a wrong commission

The app never sends money. A "wrong payout" is one of: the owner sent the wrong amount or to the wrong person, a payout was recorded against the wrong creator, or a commission amount is wrong.

## Signals

- Owner alert `ops-money-over-net:<day>` (page): a commission is larger than its sale.
- `scripts/db-check-railway.sh creator-army` FAIL lines, for example `commission_exceeds_net`, `commission_amount_off_formula`, `open_payout_not_equal_to_lines`, `paid_commission_without_paid_payout`.
- Nightly attribution reconcile alert `attr-reconcile:<day>`.
- A creator reports a figure that does not match Earnings.

## First

1. Stop paying. Do not record more payouts until the cause is known.
2. Run `scripts/db-check-railway.sh creator-army` and save the output.
3. Take a backup: `scripts/db-backup.sh --railway Postgres-GMSw`.

## Cases

### Commission amount wrong before it is paid

Commission is 5% of net (`rules.js`, rate fixed on the row when it is created, from the terms version in force). Check the sale's gross, fee and net in Payouts against Stripe. A `fee_pending` sale uses an estimate until the 15 minute fee reconciliation reads the real fee; if the Stripe key is missing it never does. Fix the cause (key, terms) and let the fee reconciliation or a corrected Stripe event (`charge.refunded` for a refund) update it. Do not edit `commissions` by hand.

### Sale credited to the wrong creator

Attribution is last click inside 90 days. Check the attribution parity page and the sale's touches. If the rule was applied correctly, the credit is right by the published terms. If the data was wrong, fix forward in code and write it down; there is no in-app reassignment of a created commission.

### Owner sent too much or to the wrong account

The record in Creator Army is correct if it shows what was owed. Recover the money from the recipient outside the app. If the creator owes money back, a refund or dispute on the sale opens a clawback automatically; for anything else, deduct it by hand from the next payout and note the reference.

### Payout recorded against the wrong creator or with the wrong reference

Paid payouts and `admin_audit` are final by design (audit rows are append-only, migration 041). There is no undo button. Do not delete or update rows by hand. Record what happened in `docs/engineering/evidence/` with the payout ids, and recover the real money as above. A fix in the app for this case is a product change and is not built.

## After

Run db-check again. Zero FAIL. Note the incident and the fix.
