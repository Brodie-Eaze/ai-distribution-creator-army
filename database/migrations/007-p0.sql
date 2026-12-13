-- Payout requests: the creator asks, the owner pays outside the app and records the transfer reference.
CREATE TABLE IF NOT EXISTS payout_requests (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id),
  amount_cents bigint NOT NULL CHECK (amount_cents >= 0), currency text NOT NULL DEFAULT 'aud',
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','paid','cancelled')),
  requested_at timestamptz NOT NULL DEFAULT now(), paid_at timestamptz, reference text, paid_by text, cancel_reason text,
  CHECK (status<>'paid' OR (reference IS NOT NULL AND paid_at IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS payout_requests_one_open ON payout_requests(creator_id) WHERE status='requested';
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS payout_request_id bigint REFERENCES payout_requests(id);
-- Rate fixed when the commission is created, so a later override never changes it.
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS rate_bp int NOT NULL DEFAULT 500;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS commission_rate_bp int CHECK (commission_rate_bp BETWEEN 0 AND 9000);
-- Payout details: ciphertext only, plus the last 3 digits for display.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS payout_details_enc text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS payout_method text CHECK (payout_method IN ('bank','other'));
ALTER TABLE creators ADD COLUMN IF NOT EXISTS payout_last3 text;
CREATE TABLE IF NOT EXISTS application_questions (
  id bigserial PRIMARY KEY, label text NOT NULL, required boolean NOT NULL DEFAULT false, position int NOT NULL DEFAULT 0,
  deleted_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE applications ADD COLUMN IF NOT EXISTS decline_reason text;
ALTER TABLE submissions ADD COLUMN IF NOT EXISTS reason_code text;
ALTER TABLE submissions DROP CONSTRAINT IF EXISTS submissions_status_check;
ALTER TABLE submissions ADD CONSTRAINT submissions_status_check CHECK (status IN ('pending','approved','changes','rejected'));
