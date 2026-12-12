-- Chargebacks: the disputed amount counts as a reversal until the dispute is won.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS disputed_amount bigint NOT NULL DEFAULT 0 CHECK (disputed_amount >= 0);
-- Clawbacks: settled when netted into a payout or recovered by the owner. One open clawback per payment.
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS settled_at timestamptz;
DROP INDEX IF EXISTS commissions_payment_clawback;
CREATE UNIQUE INDEX IF NOT EXISTS commissions_payment_clawback_open ON commissions(payment_id) WHERE status='clawback_owed' AND settled_at IS NULL;
-- Where each payout went: method, last 3 digits and a hash of the details ciphertext at request or payment time.
ALTER TABLE payout_requests ADD COLUMN IF NOT EXISTS payout_method text;
ALTER TABLE payout_requests ADD COLUMN IF NOT EXISTS payout_last3 text;
ALTER TABLE payout_requests ADD COLUMN IF NOT EXISTS details_hash text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS payout_details_changed_at timestamptz;
-- Rate override history, so a sale earns the rate in force when it happened.
CREATE TABLE IF NOT EXISTS creator_rate_changes (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id),
  rate_bp int CHECK (rate_bp BETWEEN 0 AND 9000), changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS creator_rate_changes_creator ON creator_rate_changes(creator_id, changed_at DESC);
INSERT INTO creator_rate_changes(creator_id,rate_bp,changed_at)
  SELECT id,commission_rate_bp,'-infinity' FROM creators c WHERE commission_rate_bp IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM creator_rate_changes h WHERE h.creator_id=c.id);
