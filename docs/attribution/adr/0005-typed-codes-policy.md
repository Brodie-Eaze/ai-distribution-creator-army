# ADR-0005: Typed codes never beat a click

**Date**: 2026-12-14
**Status**: proposed
**Deciders**: owner

## Context

`code_wins` defaults to `on` (`links.js:19`), so a typed referral code overrides another creator's real click (`store.js:68-75`). The built-in workshop page also pre-fills the code (`views.js:29`), so a visit with no click is credited as if the person typed it. Anyone who knows a creator's code can claim a sign-up.

## Decision

Precedence is CLICK, then CODE, then PAGE (R-22). A typed code creates only a provisional lead, held for review, and never displaces a click candidate or a locked lead (R-26, R-27). A conflict adds `code_click_conflict`. The pre-fill is removed (R-25). `code_wins` is retired.

## Alternatives Considered

### Code always wins (today)
- **Pros**: creators can claim word-of-mouth sign-ups.
- **Cons**: leaked codes and pre-fill steal clicks; no proof the creator caused the visit.
- **Why not**: impact's "Credit If Winner" and leaked-code reversal show networks treat codes as weaker evidence [impact §5].

### Ignore codes entirely
- **Pros**: simplest, hardest to game.
- **Cons**: drops real offline referrals.
- **Why not**: a held provisional lead keeps them reviewable at low risk.

## Consequences

### Positive
- No more free credit from a guessed code.

### Negative
- Behaviour change; some sign-ups move from auto-credited to review (DESIGN §22 items 2 and 6).

### Risks
- Review queue load. Measured in shadow mode before money cutover.

## Research evidence
- `research/impact.md` §5: promo-code policies, Credit If Winner, leaked codes.
- `research/networks.md` rule 8: identifier priority puts explicit click ids above coupons.
