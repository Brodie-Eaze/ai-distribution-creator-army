-- The payable date follows a corrected payment time with the hold of the terms version in force at that time, not a fixed 14 days
-- (review 15 Dec 2). Only unpaid lines move: a paid, reversed or owed-back line keeps the date it was settled under.
CREATE OR REPLACE FUNCTION ca_sync_payable_at() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE due timestamptz := NEW.ts + (SELECT hold_days FROM attr_terms WHERE effective_from <= NEW.ts ORDER BY effective_from DESC LIMIT 1) * interval '1 day';
BEGIN
  UPDATE commissions SET payable_at = due WHERE payment_id = NEW.id AND status = 'pending' AND paid_at IS NULL AND payable_at IS DISTINCT FROM due;
  RETURN NEW;
END $$;
