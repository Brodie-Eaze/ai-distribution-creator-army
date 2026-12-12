-- Accounts hub: the owner activates each creator social account before any connector reads it.
-- Reuses content_accounts (migrated, not duplicated). verified_* becomes activated_*.
ALTER TABLE content_accounts RENAME COLUMN verified_at TO activated_at;
ALTER TABLE content_accounts RENAME COLUMN verified_by TO activated_by;
ALTER TABLE content_accounts ADD COLUMN status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','suspended'));
UPDATE content_accounts SET status = CASE WHEN removed_at IS NOT NULL THEN 'suspended' WHEN activated_at IS NOT NULL THEN 'active' ELSE 'pending' END;
ALTER TABLE content_accounts ADD CONSTRAINT content_accounts_active_stamped CHECK (status <> 'active' OR activated_at IS NOT NULL);
ALTER TABLE content_accounts ADD COLUMN suspended_at timestamptz;
ALTER TABLE content_accounts ADD COLUMN last_sync_at timestamptz;
ALTER TABLE content_accounts ADD COLUMN last_sync_status text CHECK (last_sync_status IN ('ok','error','refused'));
ALTER TABLE content_accounts ADD COLUMN last_sync_source text CHECK (length(last_sync_source) <= 40);
ALTER TABLE content_accounts ADD COLUMN follower_count bigint CHECK (follower_count >= 0);
ALTER TABLE content_accounts ADD COLUMN follower_count_at timestamptz;
DROP INDEX IF EXISTS content_accounts_unverified;
CREATE INDEX IF NOT EXISTS content_accounts_status ON content_accounts(status, created_at);

-- Posts a connector found on an active account, submitted or not. One row per post, ever.
CREATE TABLE IF NOT EXISTS content_account_posts (
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES content_accounts(id),
  post_key text NOT NULL UNIQUE CHECK (length(post_key) <= 200),
  url text NOT NULL CHECK (length(url) <= 500),
  posted_at timestamptz,
  found_by text NOT NULL CHECK (length(found_by) <= 40),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  ignored_at timestamptz
);
CREATE INDEX IF NOT EXISTS content_account_posts_account ON content_account_posts(account_id, posted_at DESC);

-- View counts a connector saw on an account post. source is the connector id, or 'demo' for local demo data.
CREATE TABLE IF NOT EXISTS content_account_post_views (
  id bigserial PRIMARY KEY,
  post_id bigint NOT NULL REFERENCES content_account_posts(id),
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  external_id text NOT NULL CHECK (length(external_id) BETWEEN 1 AND 200),
  views bigint NOT NULL CHECK (views >= 0),
  observed_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id)
);
CREATE INDEX IF NOT EXISTS content_account_post_views_series ON content_account_post_views(post_id, observed_at DESC);

-- One row per connector pass over an account.
CREATE TABLE IF NOT EXISTS content_account_syncs (
  id bigserial PRIMARY KEY,
  account_id bigint NOT NULL REFERENCES content_accounts(id),
  source text NOT NULL CHECK (length(source) BETWEEN 1 AND 40),
  result text NOT NULL CHECK (result IN ('ok','error','refused')),
  detail text NOT NULL DEFAULT '' CHECK (length(detail) <= 300),
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS content_account_syncs_account ON content_account_syncs(account_id, ts DESC);

-- Who made the submission: the creator, or the owner attaching a found post on their behalf.
ALTER TABLE content_submissions ADD COLUMN source text NOT NULL DEFAULT 'creator' CHECK (source IN ('creator','owner'));

-- MCP scopes for accounts.
ALTER TABLE connector_tokens DROP CONSTRAINT connector_tokens_scopes_check;
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_scopes_check CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['views:write','campaigns:read','submissions:read','submissions:review','accounts:read','accounts:write']::text[]);
