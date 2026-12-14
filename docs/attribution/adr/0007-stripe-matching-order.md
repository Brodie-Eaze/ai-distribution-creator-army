# ADR-0007: Stripe sale matching order, reference first

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead

## Context

Sales match by the charge email only (`payments.js:33-40`). `metadata.ca_cid` is read (`payments.js:132`) but nothing sets it. A typo or a different billing email loses the creator's sale, and a shared email can credit the wrong one.

## Decision

Match a charge in this order: `STRIPE_REF` (our signed lead reference in `client_reference_id` or metadata), `CUSTOMER` (known Stripe customer), `VISITOR` (signed `ca_vid` in metadata), `EMAIL` (charge email HMAC), else the unattributed queue (R-40). A match selects a person; the creator always comes from the lead (R-41). If the reference and the email disagree, the reference wins and the action is held (R-42). Phase G adds an engine-created Checkout Session per lead so the reference exists, subject to owner questions Q1 and Q2.

## Alternatives Considered

### Email only (today)
- **Why not**: fails on alternate emails and cannot prove which lead the buyer came from.

### Email first, reference as tiebreak
- **Why not**: the reference is the explicit id; every network studied ranks explicit ids above email [networks rule 8].

### Rely on a GHL order form's metadata
- **Why not**: we cannot write to GHL to add our reference, so it can never carry one.

## Consequences

### Positive
- Deterministic matches when the buyer pays through our link.

### Negative
- Needs a Checkout Session flow we do not have today (`stripe.js:23` only reads sessions).

### Risks
- If partners keep paying through a channel we do not control, only `EMAIL` works and nothing improves. Q1 decides it.

## Research evidence
- `research/saas-trackers.md` "Rewardful", "Tolt": `client_reference_id` and customer metadata as durable keys.
- `research/networks.md` rule 8.
