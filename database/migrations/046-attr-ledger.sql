-- Attribution ledger (R-64 to R-66, ADR-0003, ADR-0018): credit and money facts only, append-only, one idempotency key per row.
-- lead_id, signup_id and action_id get their foreign keys in 049, once those tables exist.
CREATE TABLE IF NOT EXISTS attr_ledger (
  id bigserial PRIMARY KEY,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  kind text NOT NULL CHECK (kind IN ('identity.linked','signup.received','signup.duplicate','session.assigned','lead.credited','lead.contender',
    'lead.superseded','lead.expired','lead.confirmed','lead.rejected','lead.voided','attendance.recorded','attendance.no_show','sale.received',
    'sale.matched','sale.unmatched','action.created','action.modified','action.held','action.reviewed','action.locked','action.reversed',
    'action.cleared','adjustment.opened','adjustment.modified','adjustment.settled','terms.published','forget.applied')),
  mode text NOT NULL CHECK (mode IN ('shadow','live','backfill')),
  occurred_at timestamptz NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now(),
  actor text NOT NULL CHECK (actor ~ '^(system|owner|staff:[0-9]+|webhook:(stripe|zoom|ghl)|job:[a-z_]+|backfill)$'),
  reason_code text CHECK (reason_code IN ('ORDER_UPDATE','ITEM_RETURNED','CONS_FRAUD','DISPUTE_WON','CONS_ERROR','ORDER_ERROR','CREATOR_DISPUTE',
    'NOT_COMPLIANCE_TERMS','CREATOR_NOT_ACTIVE','TEST_ACTION','SELF_REFERRAL','LOST_PRECEDENCE','LEAD_LOCKED','SUPERSEDED_BY_CLICK','WINDOW_ENDED',
    'OUTSIDE_WINDOW','NO_LEAD','NO_SESSION','REVIEW_APPROVED','REVIEW_VOIDED','LEGACY_IMPORT','RESET','OTHER')),
  terms_version int REFERENCES attr_terms(version),
  creator_id bigint REFERENCES creators(id),
  contact_id bigint REFERENCES contacts(id),
  click_id bigint REFERENCES clicks(id),
  lead_id bigint,
  signup_id bigint,
  action_id bigint,
  payment_id bigint REFERENCES payments(id),
  workshop_id bigint REFERENCES workshops(id),
  data jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(data) <= 4096)
);
CREATE INDEX IF NOT EXISTS attr_ledger_contact ON attr_ledger(contact_id, occurred_at) WHERE contact_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_ledger_creator ON attr_ledger(creator_id, occurred_at) WHERE creator_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_ledger_action ON attr_ledger(action_id) WHERE action_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_ledger_lead ON attr_ledger(lead_id) WHERE lead_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_ledger_recorded ON attr_ledger(recorded_at);
DROP TRIGGER IF EXISTS attr_ledger_append_only ON attr_ledger;
CREATE TRIGGER attr_ledger_append_only BEFORE UPDATE OR DELETE ON attr_ledger FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
-- No TRUNCATE trigger: the ledger references clicks and payments, so a TRUNCATE ... CASCADE of those (test isolation) reaches it.
-- Row-level UPDATE and DELETE stay refused; TRUNCATE needs the table owner.
-- Nightly tamper evidence: one SHA-256 digest per Brisbane day of ledger rows (R-66).
CREATE TABLE IF NOT EXISTS attr_ledger_checkpoints (
  day date PRIMARY KEY,
  first_id bigint NOT NULL,
  last_id bigint NOT NULL,
  row_count bigint NOT NULL,
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{64}$'),
  computed_at timestamptz NOT NULL DEFAULT now()
);
-- Rejected and replayed inbound writes (R-61, R-63). Never the body, only its hash.
CREATE TABLE IF NOT EXISTS attr_ingest_log (
  id bigserial PRIMARY KEY,
  source text NOT NULL CHECK (length(source) <= 40),
  status int NOT NULL,
  reason text CHECK (length(reason) <= 200),
  body_sha256 text CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
  idempotency_key text CHECK (length(idempotency_key) <= 200),
  received_at timestamptz NOT NULL DEFAULT now()
);
-- down: DROP TABLE attr_ingest_log, attr_ledger_checkpoints, attr_ledger (only before phase E)
