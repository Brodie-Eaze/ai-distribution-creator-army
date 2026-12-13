-- Seat sales recorded by hand (bank transfer, finance) sit in payments beside Stripe charges, marked manual.
-- Not named 'source': portal.js selects p.* beside its own source column.
-- Their stripe_charge_id is a generated 'manual_' key so the existing unique ledger key still holds.
ALTER TABLE payments ADD COLUMN IF NOT EXISTS manual boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS manual_note_enc text;
ALTER TABLE payments ADD COLUMN IF NOT EXISTS recorded_at timestamptz;
-- One owner credit per payment: who, the touch date checked against the attribution window, and the encrypted reason.
CREATE TABLE IF NOT EXISTS payment_credits (
  id bigserial PRIMARY KEY,
  payment_id bigint NOT NULL UNIQUE REFERENCES payments(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  commission_id bigint NOT NULL REFERENCES commissions(id),
  touch_at timestamptz NOT NULL,
  reason_enc text NOT NULL,
  credited_at timestamptz NOT NULL DEFAULT now()
);
