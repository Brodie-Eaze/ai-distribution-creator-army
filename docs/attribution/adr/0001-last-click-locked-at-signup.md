# ADR-0001: Last counted click wins, credit locks at sign-up

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead

## Context

Today the sign-up credit (`store.js:62-87`), the sale credit (`payments.js:33-40`) and the reporting touch (`tracking.js:213-249`) are three separate calculations. A sale goes to the last touch in the 90 days before payment, so a second creator's click after the workshop can take a sale the first creator's workshop produced. The window is also measured from the click (`store.js:111`), not the sign-up. Creators are paid on workshop sign-ups that turn into partners, so the sign-up is the moment their work is done.

## Decision

The latest counted click inside `click_window_days` before the sign-up wins the lead (DESIGN R-21, R-22). A click lead is locked: later clicks by other creators are recorded as contenders and never change it (R-23). A sale inherits the person's live lead when it falls inside `sale_window_days` of the sign-up (R-31). A lead from a typed code or page context is provisional and a later click lead supersedes it.

## Alternatives Considered

### Last click at sale time (today)
- **Pros**: no change; matches GHL affiliate behaviour [ghl "how credit works"].
- **Cons**: a post-workshop click by anyone steals the sale; three code paths disagree.
- **Why not**: it rewards the last link the buyer saw, not the creator whose workshop sign-up produced the buyer.

### First click ever
- **Pros**: simple, stable.
- **Cons**: an old, stale click beats the creator who actually sent the person to a workshop.
- **Why not**: the window plus lock-at-sign-up already gives stability without crediting stale clicks.

### Multi-touch split
- **Pros**: shares credit.
- **Cons**: fractional cents, harder disputes, not how any network the research covers pays affiliates by default [networks §6].
- **Why not**: the owner's rule is one creator per sign-up.

## Consequences

### Positive
- One answer per person, explainable from the ledger.
- Matches PartnerStack customer-level attribution and impact's chained events [saas-trackers "PartnerStack", impact §4].

### Negative
- Behaviour change for sales where a later creator's click exists. Shadow mode lists every case (DESIGN §22 item 7).

### Risks
- A creator may farm sign-ups early to lock people. Mitigated by the `multi_signup_same_click` and `code_velocity` observe rules (R-81) and the sale window.

## Research evidence
- `research/impact.md` §3 and §4: actions inherit from the referring event; contract fixes the window.
- `research/networks.md` rule 6 and 8: one winner, losers recorded.
- `research/saas-trackers.md` "PartnerStack": attribute once at customer level.
