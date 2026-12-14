# ADR-0013: Provider adapters, message classes and consent

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner, engineering lead

## Context

Email goes to a generic signed webhook (`engine-delivery.js:7-14`); SMS goes to Twilio REST (`engine-delivery.js:16-23`). There is no inbound STOP or bounce handling, adapter errors are not marked retryable, and quiet hours use one timezone and apply to marketing only (`platform.js:418-432`).

## Decision

One adapter interface per channel: `send(message) -> {provider_id}` or a typed error `{retryable, reason}`. Every message has a class: `transactional` (confirmation, join link, reminders for a session the person registered for) or `marketing` (replays to no-shows, sales handover, anything after the session). Consent, suppression and quiet hours are checked at drain time per class (WORKSHOP-FUNNEL §7). Inbound webhooks handle STOP, START, HELP, bounces and complaints. The provider choice is the owner's (Q-F1, Q-F2).

## Alternatives Considered

### One vendor for everything (for example Twilio with SendGrid)
- **Pros**: one contract.
- **Cons**: couples deliverability of both channels to one vendor's reputation.
- **Why not**: the adapter keeps either choice open; the owner picks.

### Treat every message as marketing
- **Pros**: strictest.
- **Cons**: a confirmation with the join link could be held by quiet hours and arrive after the session.
- **Why not**: Spam Act and CAN-SPAM treat messages a person asked for differently; counsel confirms the class list (Q-F6).

## Consequences

### Positive
- STOP is honoured on the next drain, well inside any legal limit.

### Negative
- Class tagging must be right on every template. The builder requires a class on each send step.

### Risks
- A misclassified marketing message sent as transactional. Mitigation: classes are fixed per template, reviewed by the owner, and listed in the console.

## Research evidence
- `research/ghl.md`: GHL handles STOP inside its own SMS; once messages leave GHL we must handle it ourselves.

## Revision 2 amendment (14 Dec 2026)

Both designs split transactional from marketing mail onto separate streams or subdomains, and both leave the classification of each template to counsel. Kept as decided here. Quiet hours now use the owner's existing hour settings in the recipient's zone instead of hard-coded hours (WORKSHOP-FUNNEL R-F44). The alternative's idle second email provider is left out of v1: the adapter interface makes adding one a configuration change when the owner wants it.
