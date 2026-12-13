-- no-transaction
-- Hot-path indexes found by EXPLAIN on seeded data (600k clicks, 150k registrations): per-creator metrics, the review queue,
-- the relay queues, payout lookups. Built CONCURRENTLY so writes are never blocked; the runner executes this file statement by statement.
CREATE INDEX CONCURRENTLY IF NOT EXISTS clicks_creator_ts ON clicks (creator_id, ts DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS registrations_creator_ts ON registrations (creator_id, ts DESC) WHERE creator_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS registrations_review ON registrations (ts DESC, id DESC) WHERE needs_review;
CREATE INDEX CONCURRENTLY IF NOT EXISTS registrations_suggested ON registrations (suggested_creator_id) WHERE suggested_creator_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS registrations_unrelayed ON registrations (id DESC) WHERE relayed_at IS NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS applications_unrelayed ON applications (id DESC) WHERE relayed_at IS NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS touches_creator_ts ON touches (creator_id, ts DESC) WHERE creator_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS payments_ts ON payments (ts DESC);
CREATE INDEX CONCURRENTLY IF NOT EXISTS payments_email ON payments (email_hmac) WHERE email_hmac IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS commissions_payout ON commissions (payout_request_id) WHERE payout_request_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS content_earnings_payout ON content_earnings (payout_request_id) WHERE payout_request_id IS NOT NULL;
CREATE INDEX CONCURRENTLY IF NOT EXISTS payment_credits_creator ON payment_credits (creator_id);
CREATE INDEX CONCURRENTLY IF NOT EXISTS messages_creator ON messages (creator_id) WHERE creator_id IS NOT NULL;
