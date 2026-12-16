-- A draft can be several videos and images in order. file stays the first one, so every draft already saved reads exactly as before.
-- Adds only: no row is rewritten, and nothing is dropped. Rolling the code back leaves these columns unused: the older code shows the first file.
-- Do not run the older code's hourly clean up once carousels exist: it looks only at file, so it could delete a shared later slide.
ALTER TABLE plan_drafts ADD COLUMN IF NOT EXISTS extra text[] NOT NULL DEFAULT '{}' CHECK (cardinality(extra) <= 9);
CREATE INDEX IF NOT EXISTS plan_drafts_extra ON plan_drafts USING gin (extra);
-- Uploaded but not sent yet: kept for the creator alone until this time, then the hourly clean up deletes it.
ALTER TABLE draft_cleanup ADD COLUMN IF NOT EXISTS held_until timestamptz;
