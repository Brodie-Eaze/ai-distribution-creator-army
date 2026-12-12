ALTER TABLE applications ADD COLUMN relayed_at timestamptz;
ALTER TABLE applications ADD COLUMN relay_error text;
ALTER TABLE registrations ADD COLUMN relayed_at timestamptz;
ALTER TABLE registrations ADD COLUMN relay_error text;
ALTER TABLE registrations ADD COLUMN suggested_creator_id bigint REFERENCES creators(id);
ALTER TABLE registrations ADD COLUMN needs_review boolean NOT NULL DEFAULT false;
ALTER TABLE payments ADD COLUMN status text NOT NULL DEFAULT 'seat' CHECK (status IN ('seat','needs_review'));
ALTER TABLE payments ADD COLUMN stripe_balance_transaction_id text;
UPDATE payments SET status='needs_review' WHERE product_unverified;
ALTER TABLE commissions ADD COLUMN paid_at timestamptz;
ALTER TABLE commissions DROP CONSTRAINT commissions_payment_id_key;
ALTER TABLE commissions DROP CONSTRAINT commissions_amount_check;
ALTER TABLE commissions DROP CONSTRAINT IF EXISTS commissions_reversed_amount_check;
ALTER TABLE commissions DROP CONSTRAINT IF EXISTS commissions_check;
ALTER TABLE commissions DROP CONSTRAINT commissions_status_check;
ALTER TABLE commissions ADD CHECK (status IN ('pending','reversed','paid','clawback_owed'));
ALTER TABLE commissions ADD CHECK ((status='clawback_owed' AND amount<0 AND reversed_amount=0) OR
  (status<>'clawback_owed' AND amount>=0 AND reversed_amount>=0 AND reversed_amount<=amount));
CREATE UNIQUE INDEX commissions_payment_base ON commissions(payment_id) WHERE status<>'clawback_owed';
CREATE UNIQUE INDEX commissions_payment_clawback ON commissions(payment_id) WHERE status='clawback_owed';
-- Old direct-page fallback registrations had no recorded click; send them to review too.
UPDATE registrations r SET suggested_creator_id=creator_id,creator_id=NULL,attributed_at=NULL,needs_review=true
WHERE creator_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM clicks k
  WHERE k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id AND k.ts=r.attributed_at);
-- Preserve historical ledger rows; withhold unverified unpaid credits for owner review.
UPDATE payments p SET status='needs_review'
WHERE EXISTS (SELECT 1 FROM commissions co WHERE co.payment_id=p.id AND co.status IN ('pending','reversed')
  AND NOT EXISTS (SELECT 1 FROM clicks k WHERE k.creator_id=co.creator_id AND k.email_hmac=p.email_hmac
    AND k.ts BETWEEN p.ts-interval '90 days' AND p.ts)
  AND NOT EXISTS (SELECT 1 FROM registrations r WHERE r.creator_id=co.creator_id AND r.email_hmac=p.email_hmac
    AND r.attributed_at BETWEEN p.ts-interval '90 days' AND p.ts));
