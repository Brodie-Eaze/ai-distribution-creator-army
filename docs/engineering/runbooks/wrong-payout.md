# Runbook: a wrong payout or a wrong commission

The app never sends money. A "wrong payout" is one of: the owner sent the wrong amount or to the wrong person, a payout was recorded against the wrong creator, or a commission amount is wrong.

## Signals

- Owner alert `ops-money-over-net:<day>` (page): a commission is larger than its sale.
- `scripts/db-check-railway.sh creator-army` FAIL lines, for example `commission_exceeds_net`, `commission_amount_off_formula`, `open_payout_not_equal_to_lines`, `paid_payout_not_equal_to_lines`, `paid_line_waiting_again`, `paid_commission_without_paid_payout`.
- Recording or requesting a payout says "An earlier payout needs checking before anything more is paid".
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

The sale goes to the creator of the buyer's own sign-up ([rules](../../tracking/README.md)). Check the sale's records on Review sales. Until it is paid, the owner can void it there with a reason. If the rule was applied correctly, the credit is right by the published terms. If the data was wrong, fix forward in code and write it down; there is no in-app reassignment of a created commission.

### Owner sent too much or to the wrong account

The record in Creator Army is correct if it shows what was owed. Recover the money from the recipient outside the app. If the creator owes money back, a refund or dispute on the sale opens a clawback automatically; for anything else, deduct it by hand from the next payout and note the reference.

### Payout recorded against the wrong creator or with the wrong reference

Paid payouts and `admin_audit` are final by design (audit rows are append-only, migration 041). There is no undo button. Do not delete or update rows by hand. Record what happened in `docs/engineering/evidence/` with the payout ids, and recover the real money as above. A fix in the app for this case is a product change and is not built.

### An earlier payout needs checking

A payout that is marked paid no longer equals its settled lines, so one of its lines was changed outside the app (a restore, a hand edit). Left alone, that line could be paid a second time, so nothing more can be recorded for that creator until it is right. Other creators are not affected.

1. `node scripts/tracking-reconcile.js --detail` names the payout, what was sent and what its lines add up to now.
2. Find which lines it covered. The audit log says so when its entry has a `lines` list, and the audit log refuses changes: `SELECT action,detail FROM admin_audit WHERE (action IN ('payout request marked paid','payout lines confirmed') AND target='<payout id>') OR (action='pay all recorded' AND detail LIKE 'payout <payout id>:%')`. `c12` is commission 12, `e3` is content earning 3.
3. If no entry has a `lines` list (an older version recorded it), or two entries disagree, read its lines from a backup taken before the damage. If there is none, do not guess: match the bank statement with the creator and keep their payouts stopped.
4. Confirm with the bank statement that the transfer was made. The app only holds the owner's record of it.
5. After a backup, put back exactly those lines: `status='paid'`, `payout_request_id` and `paid_at` as on the payout (for a settled debt or a returned commission, `settled_at` instead). This is the one hand edit this page allows. Run step 1 again: zero mismatches.

### Payouts with no lines on record

`payoutsUnverified` in the reconcile notes (with `--detail`, the payout ids), or `paid_payout_lines_not_on_record` in db-check, counts paid payouts whose audit entry names no lines because an older version recorded them.

These are **not protected**. Only their total is checked. If one of their lines was swapped for another of the same amount, the app does not notice and could pay a sale twice.

Before the first live payout on this version, the count must be 0, or the owner has accepted the risk in writing for each payout listed.

1. Get evidence from outside the current rows: the bank statement line (date, amount, reference) for the transfer, and the payout's lines from a backup taken close to the day it was paid.
2. Compare that with the rows as they are now. If they differ, treat it as damage (above). Do not confirm it.
3. If they agree, add one audit entry. Action `payout lines confirmed`, target the payout id, detail `evidence <bank reference>, <backup file>: lines c12 e3` (lines sorted as text). An entry without the evidence part is ignored. Never copy the current rows into an entry without step 1: that would only record the damage as right.
4. If there is no backup that old, the lines cannot be known. Do not add an entry. The owner decides: stop payouts to that creator, or go on and accept that a swapped line would not be noticed. Write the decision in `docs/engineering/evidence/`.

`paidWithoutPayout` in the reconcile notes, or `paid_line_without_payout` in db-check, counts lines marked paid that belong to no payout. Only that mark says they were paid, so they are not protected either. Find the transfer on the bank statement for each one and keep the list with the decision above.

What this cannot see: a payout record that is itself missing. After a restore from before a payout, record that payout again from the bank statement before paying anyone ([database-restore.md](database-restore.md), step 7).

## After

Run db-check again. Zero FAIL. Note the incident and the fix.
