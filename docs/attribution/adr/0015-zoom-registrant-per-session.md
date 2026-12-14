# ADR-0015: One Zoom registrant per sign-up, product type set by licence

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner

## Context

`zoom.js` already supports meetings and webinars with Server-to-Server OAuth, `addRegistrant`, signed webhooks and report import. `/w/<slug>` passes `sessionId=null` (`views.js`), so sign-ups from creator pages never become Zoom registrants.

## Decision

Every sign-up with a `w:` session creates one Zoom registrant through the existing job path (`workshops.register`, retry job `zoom_register`). Our system sends the confirmation and reminders, so Zoom's own emails stay off (`zoom_sends_emails=false`). Meeting or webinar is a per-session field set by the owner's licence (Q-F3); the code path is the same.

## Alternatives Considered

### Shared join link with no registrant
- **Pros**: no Zoom API calls.
- **Cons**: attendance cannot be tied to a person; anyone with the link joins.
- **Why not**: per-person attendance is the analytics the owner wants.

### Zoom Webinar only
- **Pros**: panelist controls, larger rooms.
- **Cons**: needs a webinar licence we have not confirmed.
- **Why not**: not ours to decide; both work.

## Consequences

### Positive
- Attended and no-show come from Zoom's participant report, per registrant.

### Negative
- Zoom API rate limits apply to registration bursts. The job queue absorbs them.

### Risks
- A registrant joining from another email shows as a no-show. The join link is personal, so this only happens if they forward it.

## Research evidence
- No external source; based on the existing `zoom.js` integration.

## Revision 2 amendment (14 Dec 2026)

Matches `alt/PROPOSAL.md` D5. Zoom emails stay off; the attended threshold is the existing per-workshop `attended_min_minutes` (`workshops.js:57`, used at `:405-408`), which the owner sets (OWNER-DECISIONS Z5). A time changed inside Zoom already raises an owner alert rather than moving our session (`zoom.js` webhook `updated` branch); that stays the rule, so our schedule is the one source of dates.
