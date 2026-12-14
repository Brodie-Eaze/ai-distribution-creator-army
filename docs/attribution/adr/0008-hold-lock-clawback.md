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
