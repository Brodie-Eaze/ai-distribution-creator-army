-- Commission actions and their change log (R-50 to R-58, ADR-0008). Until money cutover every action mirrors a legacy
-- commission (match_type LEGACY). commission_id is ON DELETE SET NULL because legacy deletes an open clawback that a
-- won dispute cancels (payments.js syncCommission); the mirror must never block that delete.
CREATE TABLE IF NOT EXISTS attr_actions (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('sale','adjustment')),
  payment_id bigint NOT NULL REFERENCES payments(id),
  parent_action_id bigint REFERENCES attr_actions(id),
  lead_id bigint REFERENCES attr_leads(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  contact_id bigint REFERENCES contacts(id),
  match_type text NOT NULL CHECK (match_type IN ('STRIPE_REF','CUSTOMER','EMAIL','MANUAL','LEGACY')),
  state text NOT NULL CHECK (state IN ('PENDING','APPROVED','REVERSED')),
  review text NOT NULL DEFAULT 'none' CHECK (review IN ('none','held','approved','voided')),
  hold_reasons text[] NOT NULL DEFAULT '{}',
  terms_version int NOT NULL REFERENCES attr_terms(version),
  rate_bp int NOT NULL CHECK (rate_bp BETWEEN 0 AND 10000),
  currency text NOT NULL CHECK (currency ~ '^[a-z]{3}$'),
  base_net_cents bigint NOT NULL,
  intended_amount_cents bigint NOT NULL,
  current_amount_cents bigint NOT NULL,
  event_at timestamptz NOT NULL,
  referring_at timestamptz,
  lock_at timestamptz NOT NULL,
  locked_at timestamptz,
  cleared_at timestamptz,
  commission_id bigint REFERENCES commissions(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'adjustment' OR (current_amount_cents BETWEEN 0 AND intended_amount_cents)),
  CHECK (kind = 'sale' OR parent_action_id IS NOT NULL),
  CHECK ((state = 'APPROVED') = (locked_at IS NOT NULL) OR state = 'REVERSED'),
  CHECK (cleared_at IS NULL OR state <> 'PENDING')
);
CREATE UNIQUE INDEX IF NOT EXISTS attr_actions_sale ON attr_actions(payment_id) WHERE kind = 'sale';
CREATE UNIQUE INDEX IF NOT EXISTS attr_actions_open_adj ON attr_actions(parent_action_id) WHERE kind = 'adjustment' AND cleared_at IS NULL;
CREATE INDEX IF NOT EXISTS attr_actions_creator ON attr_actions(creator_id, event_at);
CREATE INDEX IF NOT EXISTS attr_actions_lockable ON attr_actions(lock_at) WHERE state = 'PENDING';
CREATE INDEX IF NOT EXISTS attr_actions_commission ON attr_actions(commission_id) WHERE commission_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS attr_action_changes (
  id bigserial PRIMARY KEY,
  action_id bigint NOT NULL REFERENCES attr_actions(id),
  field text NOT NULL CHECK (field IN ('current_amount_cents','state','review','hold_reasons','base_net_cents')),
  old jsonb,
  new jsonb,
  reason_code text NOT NULL CHECK (reason_code IN ('ORDER_UPDATE','ITEM_RETURNED','CONS_FRAUD','DISPUTE_WON','CONS_ERROR','ORDER_ERROR','CREATOR_DISPUTE',
    'NOT_COMPLIANCE_TERMS','CREATOR_NOT_ACTIVE','TEST_ACTION','SELF_REFERRAL','LOST_PRECEDENCE','LEAD_LOCKED','SUPERSEDED_BY_CLICK','WINDOW_ENDED',
    'OUTSIDE_WINDOW','NO_LEAD','NO_SESSION','REVIEW_APPROVED','REVIEW_VOIDED','LEGACY_IMPORT','RESET','OTHER')),
  actor text NOT NULL CHECK (length(actor) <= 80),
  ledger_id bigint NOT NULL REFERENCES attr_ledger(id),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS attr_action_changes_action ON attr_action_changes(action_id, id);
DROP TRIGGER IF EXISTS attr_action_changes_append_only ON attr_action_changes;
CREATE TRIGGER attr_action_changes_append_only BEFORE UPDATE OR DELETE ON attr_action_changes FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
-- The ledger's typed keys to the projections, added unvalidated then validated (they are empty on first run).
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname='attr_ledger_lead_fk') THEN
    ALTER TABLE attr_ledger ADD CONSTRAINT attr_ledger_lead_fk FOREIGN KEY (lead_id) REFERENCES attr_leads(id) NOT VALID;
    ALTER TABLE attr_ledger ADD CONSTRAINT attr_ledger_signup_fk FOREIGN KEY (signup_id) REFERENCES attr_signups(id) NOT VALID;
    ALTER TABLE attr_ledger ADD CONSTRAINT attr_ledger_action_fk FOREIGN KEY (action_id) REFERENCES attr_actions(id) NOT VALID;
    ALTER TABLE attr_ledger VALIDATE CONSTRAINT attr_ledger_lead_fk;
    ALTER TABLE attr_ledger VALIDATE CONSTRAINT attr_ledger_signup_fk;
    ALTER TABLE attr_ledger VALIDATE CONSTRAINT attr_ledger_action_fk;
  END IF;
END $$;
-- down: DROP TABLE attr_action_changes, attr_actions
