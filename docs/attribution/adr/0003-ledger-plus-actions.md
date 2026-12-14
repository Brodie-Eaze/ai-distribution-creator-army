# ADR-0003: Append-only ledger with same-transaction projections

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: engineering lead

## Context

Credit decisions are overwritten in place (`registrations.creator_id`, `commissions.amount`) and only partly logged (`admin_audit`, `events`). Nobody can answer "why did this creator get credit" after the fact. About ten screens recount the same numbers differently (DESIGN §2 problem 5).

## Decision

Every fact goes into `attr_ledger` (append-only by trigger, unique idempotency key, actor, reason code, terms version, no PII). Projections `attr_signups`, `attr_leads`, `attr_actions`, `attr_action_changes` and `attr_identity_links` are written in the same transaction as their ledger row (R-64, R-65). A nightly checkpoint stores a SHA-256 digest per day for tamper evidence (R-66).

## Alternatives Considered

### Full event sourcing with an asynchronous projector
- **Pros**: projections rebuildable at any time; textbook CQRS.
- **Cons**: a tailer reading `bigserial` ids can skip rows committed out of order; needs a projector process and lag monitoring.
- **Why not**: one Postgres and one Node process. Same-transaction projections give the same audit value with no lag and no gap bug. A rebuild script still replays the ledger for checks.

### Per-row hash chain
- **Pros**: tamper evidence per row.
- **Cons**: every insert serialises on the previous row's hash; a writer with table access can recompute the chain anyway.
- **Why not**: daily digests give the same evidence without write contention. External anchoring is in the 10x list.

### Keep mutable tables plus `admin_audit`
- **Pros**: no new tables.
- **Cons**: machine decisions are not audited, and old values are lost.
- **Why not**: impact's model keeps every action change with a reason [impact §3].

## Consequences

### Positive
- `explain()` reads history, never recomputes.
- Replays are safe by key.

### Negative
- One extra insert per write. Ledger grows with clicks (DESIGN §20 limit 2).

### Risks
- Projection code and ledger kinds drift. Mitigation: the rebuild diff in reconciliation.

## Research evidence
- `research/impact.md` §3: action modifications with disposition codes, never silent edits.
- `research/networks.md` rule 12: append-only change log.
