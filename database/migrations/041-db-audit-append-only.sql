-- The audit trails are append-only. A trigger (not a role grant, because the app connects as the database owner) refuses
-- UPDATE, DELETE and TRUNCATE, so a bug or a stray query cannot rewrite history. Idempotent.
CREATE OR REPLACE FUNCTION forbid_audit_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'restrict_violation'; END $$;
DROP TRIGGER IF EXISTS admin_audit_append_only ON admin_audit;
CREATE TRIGGER admin_audit_append_only BEFORE UPDATE OR DELETE ON admin_audit FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
DROP TRIGGER IF EXISTS admin_audit_no_truncate ON admin_audit;
CREATE TRIGGER admin_audit_no_truncate BEFORE TRUNCATE ON admin_audit FOR EACH STATEMENT EXECUTE FUNCTION forbid_audit_change();
DROP TRIGGER IF EXISTS config_changes_append_only ON config_changes;
CREATE TRIGGER config_changes_append_only BEFORE UPDATE OR DELETE ON config_changes FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
DROP TRIGGER IF EXISTS config_changes_no_truncate ON config_changes;
CREATE TRIGGER config_changes_no_truncate BEFORE TRUNCATE ON config_changes FOR EACH STATEMENT EXECUTE FUNCTION forbid_audit_change();
