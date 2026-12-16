-- Adds "changes needed" and a final decline, and a creator's note. 078 may already be applied somewhere, so it is not edited.
-- No existing row is rewritten. A decline made under 078 told the creator to send a new version, so it keeps closed = false and still takes one.
ALTER TABLE plan_drafts ADD COLUMN IF NOT EXISTS note text CHECK (length(note) <= 1000);
ALTER TABLE plan_drafts ADD COLUMN IF NOT EXISTS closed boolean NOT NULL DEFAULT false;
ALTER TABLE plan_drafts DROP CONSTRAINT plan_drafts_status_check, DROP CONSTRAINT plan_drafts_check1,
  ADD CONSTRAINT plan_drafts_status_check CHECK (status IN ('pending','approved','changes','declined')),
  ADD CONSTRAINT plan_drafts_reason_check CHECK ((status IN ('changes','declined')) = (decline_reason IS NOT NULL)),
  ADD CONSTRAINT plan_drafts_closed_check CHECK (NOT closed OR status = 'declined');
