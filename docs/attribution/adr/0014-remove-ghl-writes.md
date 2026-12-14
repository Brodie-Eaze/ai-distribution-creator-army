# ADR-0014: Remove every write to GoHighLevel

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner

## Context

The brief says GHL is read only. The code still posts to GHL webhooks: `GHL_APPROVED_HOOK` (`server.js:136`), `GHL_HOOK` on apply (`server.js:285`), `GHL_WORKSHOP_HOOK` on register (`server.js:294`), resends (`server.js:445`, `server.js:453`), and `MOBILE_AUTH_EMAIL_HOOK` (`mobile-auth.js:23`, destination unknown).

## Decision

Remove each relay at the funnel cutover phase that replaces what it triggered (WORKSHOP-FUNNEL §10). Reads stay: `ghl-sync.js` (GET only) and the inbound hooks with a shared secret. A test fails if any outbound request targets a GHL host or a `GHL_*_HOOK` variable.

## Alternatives Considered

### Keep relays until GHL is retired
- **Why not**: it contradicts the brief and keeps two systems sending messages to the same person.

### Remove all relays at once now
- **Why not**: GHL workflows currently send the confirmations. Turning relays off before our messaging runs would leave registrants with no join link.

## Consequences

### Positive
- One sender per person; no double reminders.

### Negative
- The owner must switch off the matching GHL workflows by hand at each step. We cannot do it.

### Risks
- `MOBILE_AUTH_EMAIL_HOOK` may carry sign-in emails. It moves to our email adapter, and Q-F9 confirms its current target first.

## Research evidence
- `research/ghl.md`: inbound webhooks and API reads are enough to mirror GHL data without writing.

## Revision 2 amendment (14 Dec 2026)

`alt/PROPOSAL.md` D9 enforces read-only in three places. Checked against the repo: `ghl-sync.js` is already the only way out to GHL, has no method parameter and always sends `GET` with a path allowlist (`ghl-sync.js:23-34`). Added: the owner creates the GHL token with read scopes only (OWNER-DECISIONS R3), and the suite-wide outbound test (T-G15) stays. A runtime outbound allowlist is not added: there is one outbound GHL client and the test already fails on any other request.
