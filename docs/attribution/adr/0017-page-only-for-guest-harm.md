# ADR-0017: Page a person only for guest harm in the next few hours

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, DevOps

## Context

Revision 1 paged "now" for money reconciliation failures and for any three provider failures in a row. The team is small and nothing pays out automatically, so a money mismatch at 3am harms no one until a human runs a payout. A guest who cannot register, has no join link, or gets no reminder before a session is harmed within hours. `alt/PROPOSAL.md` (Operations) draws the line there.

## Decision

Page only for: registration failing, the synthetic probe failing twice, join links missing or transactional sends failing or stalled for a session inside the owner-set window. Money checks, shadow diffs, fraud observations and GHL hook errors go to a business-hours queue or the weekly digest. A payout run is refused while any money check is red (DESIGN R-53a), which is the control that makes waiting safe.

## Alternatives Considered

### Page on money mismatches (revision 1)
- **Why not**: wakes someone for a problem that cannot cost money before morning, and trains people to ignore pages.

### Page on nothing; daily email only
- **Why not**: a broken registration form during a launch loses sign-ups by the minute.

## Consequences

### Positive
- Every page has a guest waiting on it.

### Negative
- Money problems found at night wait until morning.

### Risks
- Someone runs a payout from outside the console. Mitigation: payouts are recorded only through `payouts.js`, which checks the reconcile state.

## Research evidence
- `alt/PROPOSAL.md`, "What pages at 3am".
