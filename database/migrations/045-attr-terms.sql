-- Attribution engine, phase B (docs/attribution/DESIGN.md section 15). Versioned terms: window, rate and hold values (R-70 to R-73).
-- Version 1 holds the values in force before the engine (backend/lib/rules.js). Rows are append-only; a change is a new version.
CREATE TABLE IF NOT EXISTS attr_terms (
  version int PRIMARY KEY CHECK (version > 0),
  commission_bp int NOT NULL CHECK (commission_bp BETWEEN 0 AND 10000),
  click_window_days int NOT NULL CHECK (click_window_days > 0),
  sale_window_days int NOT NULL CHECK (sale_window_days > 0),
  hold_days int NOT NULL CHECK (hold_days >= 0),
  notice_days int NOT NULL DEFAULT 0 CHECK (notice_days >= 0),
  credit_policy text NOT NULL DEFAULT 'lock_at_signup' CHECK (credit_policy IN ('lock_at_signup','last_click_at_sale')),
  effective_from timestamptz NOT NULL UNIQUE,
  reason text NOT NULL CHECK (length(reason) BETWEEN 1 AND 300),
  created_by text NOT NULL CHECK (length(created_by) <= 80),
  created_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO attr_terms(version,commission_bp,click_window_days,sale_window_days,hold_days,notice_days,credit_policy,effective_from,reason,created_by)
  VALUES (1,500,90,90,14,0,'lock_at_signup','1970-01-01T00:00:00Z','Values in force before the engine (rules.js); credit policy per OWNER-DECISIONS C1','system') ON CONFLICT DO NOTHING;
DROP TRIGGER IF EXISTS attr_terms_append_only ON attr_terms;
CREATE TRIGGER attr_terms_append_only BEFORE UPDATE OR DELETE ON attr_terms FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
DROP TRIGGER IF EXISTS attr_terms_no_truncate ON attr_terms;
CREATE TRIGGER attr_terms_no_truncate BEFORE TRUNCATE ON attr_terms FOR EACH STATEMENT EXECUTE FUNCTION forbid_audit_change();
-- Publishing a terms version is a config change like any other (R-73).
SELECT ca_extend_check('config_changes', 'config_changes_entity_check', ARRAY['attr_terms']);
-- down: DROP TABLE attr_terms (only before phase E)
