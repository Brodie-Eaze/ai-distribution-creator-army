-- Sign-in links from the login page (review 15 Dec, items 4 and 5). They have their own token, so asking for one never replaces a new
-- creator's welcome link, and each works once within 30 minutes.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS signin_token_hash text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS signin_expires_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS creators_signin_token_hash ON creators(signin_token_hash) WHERE signin_token_hash IS NOT NULL;
