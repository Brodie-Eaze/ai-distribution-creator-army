# ADR-0008: Hold, lock date and clawback

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner

## Context

`commissions.payable_at` is the sale plus 14 days, but some screens compute `p.ts + HOLD` themselves (`console-data.js:120`). Refunds never decrease (`payments.js:121`), disputes before the charge are dropped (`payments.js:150`), and review holds are a separate column with no reason list.

## Decision

Actions follow impact: state `PENDING`, `APPROVED`, `REVERSED`, with `lock_at` a date, not a state (R-50). The lock job approves only when the date has passed, no hold remains, the fee is known and the payment is a seat (R-52). Before payment, refunds and disputes change `current_amount_cents` with a reason code (R-54). After payment, a negative adjustment is netted in the next payout (R-57), mapped to today's `clawback_owed`. Refund amounts come from Stripe's current value, ordered by event time (R-55). Orphan disputes are stored and applied when the charge arrives (R-56).

## Alternatives Considered

### Freeze actions at lock (impact's rule)
- **Pros**: payouts are final sooner.
- **Cons**: a refund on day 15 would then need an adjustment even before payout.
- **Why not**: today's code edits until paid and the owner has not asked to change that. Adjustments only after payment keeps behaviour.

### Delete reversed commissions
- **Why not**: loses the audit trail; networks keep rejected rows visible [networks rule 15].

## Consequences

### Positive
- Every amount change has a reason and an actor.

### Negative
- Two amount fields to explain to the owner (intended and current).

### Risks
- Held actions with no review sit forever. Q4 asks whether they expire.

## Research evidence
- `research/impact.md` §3: action states, LockingDate, IntendedAmount, disposition codes.
- `research/saas-trackers.md` "mistakes": treat disputes as refunds; never delete on transient errors.

## Revision 2 amendment (14 Dec 2026)

Two corrections from review.
- Ordering refunds by `event.created` fails when two events share a second. The engine now re-fetches the charge, with its refunds and disputes, from the Stripe API (read only) under the charge lock on every money event, and applies Stripe's current totals (DESIGN R-55). Order stops mattering, orphan disputes disappear (the fetch creates the payment), and the `attr_stripe_objects` table is deleted.
- Adjustments after payment may be positive. A dispute that is lost, clawed back and then won must give the money back; revision 1's `CHECK (current_amount_cents <= 0)` made that impossible. The invariant moves to reconciliation: cleared plus open amounts per sale stay between 0 and intended (DESIGN R-57, §19 check 2).
- The payout run is refused while a money check is red (R-53a), and the payout and lock job lock action rows, so a refund during a payout lands wholly before or wholly after it.
- `alt/PROPOSAL.md` D7 moves pending actions to a separate `payable` state and keeps amounts as a sum of entries. The `current_amount_cents` plus `attr_action_changes` pair here gives the same audit with one fewer state; kept.
