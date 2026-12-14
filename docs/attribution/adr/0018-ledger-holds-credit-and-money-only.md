# ADR-0018: The ledger holds credit and money facts only

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: engineering lead

## Context

Revision 1 wrote clicks, visitor issue, page views, message statuses, consent changes and provisioning into `attr_ledger`, beside the credit and money facts. Each of those already has a home: `clicks`, `funnel_views` (`014-funnels.sql:51`), `messages`, `consent_records` (append only), `admin_audit`. Copying them made the ledger grow with page traffic, added a write to every click, and needed an `attr_visitors` table for no reader.

## Decision

`attr_ledger` records identity links, sign-ups, lead decisions, attendance, sales, action changes, terms and forget. Everything else stays in its own table, and `read.js` joins across them. `attr_visitors` is deleted; a visitor id proves itself with its MAC.

## Alternatives Considered

### Everything in one ledger (revision 1)
- **Pros**: one place to read.
- **Cons**: duplicate writes, a ledger sized by traffic, two sources for one fact.
- **Why not**: the audit question the ledger answers is "why did this creator get credit and money", and none of the removed facts change that answer.

## Consequences

### Positive
- A click costs one insert again. The ledger grows with sign-ups and sales.

### Negative
- `explain()` reads `clicks` for click detail, as the admin views already do.

### Risks
- None new; the removed rows were copies.

## Research evidence
- `research/impact.md` §3: the action record and its modifications are the audit trail.
