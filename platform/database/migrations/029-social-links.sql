-- Creators link Instagram and TikTok by logging in there. The login proves the account is theirs, so a linked account is active without owner review.
-- Tokens are encrypted with the app key. Revoked links keep their row, without tokens, for the record.
CREATE TABLE IF NOT EXISTS social_links (
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL UNIQUE REFERENCES content_accounts(id),
  provider text NOT NULL CHECK (provider IN ('instagram','tiktok')),
  external_user_id text NOT NULL CHECK (length(external_user_id) BETWEEN 1 AND 100),
  token_enc text,
  scopes text NOT NULL DEFAULT '' CHECK (length(scopes) <= 500),
  access_expires_at timestamptz,
  refresh_expires_at timestamptz,
  status text NOT NULL DEFAULT 'linked' CHECK (status IN ('linked','expired','revoked')),
  last_error text CHECK (length(last_error) <= 300),
  linked_at timestamptz NOT NULL DEFAULT now(),
  refreshed_at timestamptz,
  revoked_at timestamptz,
  CHECK (status = 'revoked' OR token_enc IS NOT NULL)
);
-- One live link per platform user, so one Instagram login cannot feed two creators.
CREATE UNIQUE INDEX IF NOT EXISTS social_links_user ON social_links(provider, external_user_id) WHERE status <> 'revoked';

-- The state sent to the platform at login, bound to the creator who started it. Single use, ten minutes.
CREATE TABLE IF NOT EXISTS social_oauth_states (
  state_hash text PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  provider text NOT NULL CHECK (provider IN ('instagram','tiktok')),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Likes, comments, shares, reach and saves next to each view count, when the platform gives them.
ALTER TABLE content_account_post_views ADD COLUMN IF NOT EXISTS metrics jsonb CHECK (metrics IS NULL OR jsonb_typeof(metrics) = 'object');

-- A creator login activates an account, so activated_by records 'login' as well.
ALTER TABLE content_accounts DROP CONSTRAINT IF EXISTS content_accounts_activated_by_check;
ALTER TABLE content_accounts ADD CONSTRAINT content_accounts_activated_by_check CHECK (activated_by IN ('owner','connector','mcp','login'));

-- The two connectors now work, so they leave the stub status.
UPDATE connectors SET status = 'unconfigured' WHERE id IN ('instagram','tiktok') AND status = 'needs_creator_oauth';
