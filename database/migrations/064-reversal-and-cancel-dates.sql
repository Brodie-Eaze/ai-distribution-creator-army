-- When a commission was reversed before payout (refund, dispute or void), and when the owner cancelled a payout request.
-- The creator's bell and Results activity date these lines (journey audit 15 Dec, items 1, 2 and 20).
-- A trigger sets reversed_at, so every writer (Stripe sync, unattributed credit, review void) stamps it the same way.
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS reversed_at timestamptz;
ALTER TABLE payout_requests ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
CREATE OR REPLACE FUNCTION ca_commission_reversed_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.reversed_amount = 0 THEN NEW.reversed_at := NULL;
  ELSIF TG_OP = 'INSERT' OR NEW.reversed_amount > OLD.reversed_amount THEN NEW.reversed_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS commissions_reversed_at ON commissions;
CREATE TRIGGER commissions_reversed_at BEFORE INSERT OR UPDATE OF reversed_amount ON commissions FOR EACH ROW EXECUTE FUNCTION ca_commission_reversed_at();
