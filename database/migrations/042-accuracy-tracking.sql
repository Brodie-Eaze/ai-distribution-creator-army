-- Tracking accuracy. Every windowed metric (clicks and sign-ups per creator and day) reads by creator and time; these keep that fast as the click table grows.
CREATE INDEX IF NOT EXISTS clicks_creator_ts ON clicks(creator_id, ts);
CREATE INDEX IF NOT EXISTS registrations_creator_ts ON registrations(creator_id, ts) WHERE creator_id IS NOT NULL;
