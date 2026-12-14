-- While a deploy rolls out, code from before 068 still writes onboarding_token_hash without onboarding_expires_at, and byToken treats
-- a NULL expiry as expired. A new or changed welcome token with no expiry in the same statement gets 14 days (rules.WELCOME_LINK_DAYS).
CREATE OR REPLACE FUNCTION creators_welcome_expiry() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.onboarding_token_hash IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.onboarding_token_hash IS DISTINCT FROM OLD.onboarding_token_hash)
     AND (NEW.onboarding_expires_at IS NULL OR (TG_OP = 'UPDATE' AND NEW.onboarding_expires_at IS NOT DISTINCT FROM OLD.onboarding_expires_at)) THEN
    NEW.onboarding_expires_at := now() + interval '14 days';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS creators_welcome_expiry ON creators;
CREATE TRIGGER creators_welcome_expiry BEFORE INSERT OR UPDATE ON creators FOR EACH ROW EXECUTE FUNCTION creators_welcome_expiry();
-- Tokens the old code wrote before this ran: a creator who finished setup loses theirs, the rest get 14 days from now.
UPDATE creators SET onboarding_token_hash=NULL,onboarding_expires_at=NULL WHERE onboarding_completed_at IS NOT NULL AND onboarding_token_hash IS NOT NULL;
UPDATE creators SET onboarding_expires_at=now()+interval '14 days' WHERE onboarding_token_hash IS NOT NULL AND onboarding_expires_at IS NULL;
