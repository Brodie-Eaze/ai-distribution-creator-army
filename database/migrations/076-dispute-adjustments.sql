-- One row per Stripe dispute, so a charge can have several, and an event that arrives late or before its charge is still counted right.
CREATE TABLE IF NOT EXISTS stripe_disputes (id text PRIMARY KEY, charge_id text NOT NULL, amount bigint NOT NULL CHECK (amount >= 0), status text NOT NULL, event_created timestamptz);
CREATE INDEX IF NOT EXISTS stripe_disputes_charge ON stripe_disputes(charge_id);
-- A settled debt whose dispute is then won is owed back to the creator (DESIGN R-57): the same kind of line, above zero.
DO $$ DECLARE n text; BEGIN
  SELECT conname INTO n FROM pg_constraint WHERE conrelid='commissions'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%clawback_owed%' AND pg_get_constraintdef(oid) ~ 'amount < 0';
  IF n IS NOT NULL THEN EXECUTE format('ALTER TABLE commissions DROP CONSTRAINT %I', n);
    ALTER TABLE commissions ADD CONSTRAINT commissions_amounts CHECK ((status='clawback_owed' AND amount<>0 AND reversed_amount=0) OR
      (status<>'clawback_owed' AND amount>=0 AND reversed_amount>=0 AND reversed_amount<=amount));
  END IF;
END $$;
-- Creators older code left short: add the missing line and say so. Paid and settled lines are only read.
WITH short AS (
  SELECT c.id,c.payment_id,c.creator_id,p.currency,
    -COALESCE((SELECT sum(x.amount) FROM commissions x WHERE x.payment_id=c.payment_id AND x.status='clawback_owed' AND x.settled_at IS NOT NULL),0)
      + c.reversed_amount - round(c.amount::numeric*LEAST(p.gross,p.refunded_amount+p.disputed_amount)/p.gross) AS v
  FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status='paid' AND p.gross>0
), added AS (
  INSERT INTO commissions(payment_id,creator_id,amount,status,ts) SELECT payment_id,creator_id,v,'clawback_owed',now() FROM short WHERE v>0
  ON CONFLICT(payment_id) WHERE status='clawback_owed' AND settled_at IS NULL DO NOTHING RETURNING payment_id
) INSERT INTO admin_audit(action,target,detail) SELECT 'commission owed back to creator',s.id::text,s.v||' cents '||s.currency||': the debt was settled, then the dispute was won' FROM short s JOIN added a USING(payment_id);
