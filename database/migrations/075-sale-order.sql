-- The times a sale's order is judged by, kept as received and never rewritten.
-- event_created, charge_created: Stripe's clock, whole seconds. received_at: our database's clock when the event reached us. created_at: the same
-- clock when we began to apply it (transaction start). Clicks are stamped by that clock too, at the start of their own transaction.
ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS charge_id text;
ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS event_created timestamptz;
ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS charge_created timestamptz;
ALTER TABLE stripe_events ADD COLUMN IF NOT EXISTS received_at timestamptz;
CREATE INDEX IF NOT EXISTS stripe_events_charge ON stripe_events(charge_id, created_at) WHERE charge_id IS NOT NULL;
-- unclear_order: the two clocks above share no proven bound, so the records cannot show that the credited click came before the payment.
ALTER TABLE commissions DROP CONSTRAINT IF EXISTS commissions_flags_check;
ALTER TABLE commissions ADD CONSTRAINT commissions_flags_check CHECK (flags <@ ARRAY['self_referral','disposable_email','same_ip_as_creator','code_cookie_conflict','creator_paused','unclear_order','click_unclear']::text[]) NOT VALID;
-- click_unclear: a browser this buyer signed up on clicked another creator, at the sign-up or since. Who made that click is not known.
-- Who to look at again. A click, a sign-up, a sale or a commission that names a buyer leaves a row here in its own transaction, so whichever of two
-- overlapping transactions is saved last always leaves one the other did not hide. A row is deleted only after that buyer's sales were looked at.
CREATE TABLE IF NOT EXISTS sale_checks (
  id bigserial PRIMARY KEY, email_hmac text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), tries int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS sale_checks_email ON sale_checks(email_hmac);
CREATE INDEX IF NOT EXISTS payments_email ON payments(email_hmac) WHERE email_hmac IS NOT NULL;
CREATE INDEX IF NOT EXISTS admin_audit_sale_order ON admin_audit(target, id) WHERE action IN ('sale order unclear','sale order recorded','commission approve','commission void','commission keep');
-- The lock is held to the end of the writer's transaction. A payout takes the same one alone before it decides (payments.settled), so a record is either
-- saved first and seen, or saved after the payout and brought back for review. 3 keeps these apart from the other advisory locks.
CREATE OR REPLACE FUNCTION queue_sale_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE who text;
BEGIN
  -- Sorted, so two writers never wait for each other.
  FOR who IN
    SELECT p.email_hmac FROM payments p WHERE TG_TABLE_NAME='commissions' AND p.id=(to_jsonb(NEW)->>'payment_id')::bigint AND p.email_hmac IS NOT NULL
    UNION SELECT to_jsonb(NEW)->>'email_hmac' WHERE TG_TABLE_NAME<>'commissions' AND to_jsonb(NEW)->>'email_hmac' IS NOT NULL
    -- A click carries no email (R-16). It is a record of everyone who signed up on that browser.
    UNION SELECT g.email_hmac FROM registrations g WHERE TG_TABLE_NAME='clicks' AND g.cookie_id=to_jsonb(NEW)->>'cookie_id' AND (g.own_visit OR 'click_unclear'=ANY(g.flags))
    ORDER BY 1
  LOOP
    PERFORM pg_advisory_xact_lock_shared(hashtextextended(who, 3));
    INSERT INTO sale_checks(email_hmac) VALUES (who);
  END LOOP;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS clicks_sale_check ON clicks;
CREATE TRIGGER clicks_sale_check AFTER INSERT OR UPDATE OF email_hmac,cookie_id,counted ON clicks FOR EACH ROW WHEN (NEW.counted OR NEW.filter_reason='repeat') EXECUTE FUNCTION queue_sale_check();
DROP TRIGGER IF EXISTS registrations_sale_check ON registrations;
CREATE TRIGGER registrations_sale_check AFTER INSERT OR UPDATE OF email_hmac,creator_id,attributed_at ON registrations FOR EACH ROW EXECUTE FUNCTION queue_sale_check();
DROP TRIGGER IF EXISTS payments_sale_check ON payments;
CREATE TRIGGER payments_sale_check AFTER INSERT ON payments FOR EACH ROW WHEN (NEW.email_hmac IS NOT NULL) EXECUTE FUNCTION queue_sale_check();
-- A refund writes the same email again. That is no new record, and taking the lock there would cross a payout that already holds the commission.
DROP TRIGGER IF EXISTS payments_email_sale_check ON payments;
CREATE TRIGGER payments_email_sale_check AFTER UPDATE OF email_hmac ON payments FOR EACH ROW WHEN (NEW.email_hmac IS NOT NULL AND NEW.email_hmac IS DISTINCT FROM OLD.email_hmac) EXECUTE FUNCTION queue_sale_check();
DROP TRIGGER IF EXISTS commissions_sale_check ON commissions;
CREATE TRIGGER commissions_sale_check AFTER INSERT OR UPDATE OF creator_id ON commissions FOR EACH ROW WHEN (NEW.status<>'clawback_owed') EXECUTE FUNCTION queue_sale_check();
-- Sales that were here before this table.
INSERT INTO sale_checks(email_hmac) SELECT DISTINCT email_hmac FROM payments WHERE email_hmac IS NOT NULL;
