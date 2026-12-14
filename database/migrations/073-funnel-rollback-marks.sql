-- A version taken off by Roll back is marked, so the next Roll back goes to the publish before it and never back to this one.
ALTER TABLE funnel_versions ADD COLUMN IF NOT EXISTS rolled_back_at timestamptz;
