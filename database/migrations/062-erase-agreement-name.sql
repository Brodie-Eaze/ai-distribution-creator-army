-- creator-lifecycle.md 5 (review 14 Dec, finding 4): erasure blanks the typed full name on an agreement acceptance. The row stays as the
-- contract record (version, body hash, time, surface); every other change and every delete are still refused.
CREATE OR REPLACE FUNCTION ca_agreement_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'UPDATE' AND NEW.typed_name_enc = 'erased' AND (to_jsonb(NEW) - 'typed_name_enc') = (to_jsonb(OLD) - 'typed_name_enc') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'agreement_acceptances is append-only' USING ERRCODE = 'restrict_violation';
END $$;
DROP TRIGGER IF EXISTS agreement_acceptances_append_only ON agreement_acceptances;
CREATE TRIGGER agreement_acceptances_append_only BEFORE UPDATE OR DELETE ON agreement_acceptances FOR EACH ROW EXECUTE FUNCTION ca_agreement_append_only();
