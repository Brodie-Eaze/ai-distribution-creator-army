-- no-transaction
-- Hot-table indexes for the credit rule (R-21) and session assignment (R-33), built without blocking writes.
CREATE INDEX CONCURRENTLY IF NOT EXISTS clicks_cookie_counted ON clicks (cookie_id, ts DESC) WHERE counted;
CREATE INDEX CONCURRENTLY IF NOT EXISTS workshops_starts ON workshops (starts_at) WHERE status IN ('scheduled','ended');
