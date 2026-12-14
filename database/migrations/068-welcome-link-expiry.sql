-- Welcome (setup) links stop working once setup is finished, and at most 14 days after they were made (rules.WELCOME_LINK_DAYS).
-- Sessions are not touched: they bind to dashboard_token_hash, which this leaves alone.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS onboarding_expires_at timestamptz;
ALTER TABLE creators ALTER COLUMN onboarding_token_hash DROP NOT NULL;
-- Live tokens: a creator who finished setup loses theirs. One still setting up gets 14 days from this deploy.
UPDATE creators SET onboarding_token_hash=NULL WHERE onboarding_completed_at IS NOT NULL;
UPDATE creators SET onboarding_expires_at=now()+interval '14 days' WHERE onboarding_token_hash IS NOT NULL AND onboarding_expires_at IS NULL;
