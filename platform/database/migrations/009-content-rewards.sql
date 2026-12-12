-- Content Rewards: AI Distribution campaigns that pay creators for posts. Money in AUD cents.
-- No rate, budget, minimum or window has a default: the owner enters each one per campaign.

CREATE TABLE IF NOT EXISTS content_campaigns (
  id bigserial PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  brief text NOT NULL DEFAULT '' CHECK (length(brief) <= 10000),
  platforms text[] NOT NULL DEFAULT '{}' CHECK (platforms <@ ARRAY['tiktok','instagram','youtube','x','facebook']::text[]),
  access text NOT NULL CHECK (access IN ('open','application')),
  payout_type text NOT NULL CHECK (payout_type IN ('cpm','per_post')),
  currency text NOT NULL DEFAULT 'aud' CHECK (currency = 'aud'),
  budget_cents bigint CHECK (budget_cents > 0),
  spent_cents bigint NOT NULL DEFAULT 0 CHECK (spent_cents >= 0),
  rate_cents bigint CHECK (rate_cents > 0),
  min_payout_cents bigint CHECK (min_payout_cents >= 0),
  max_payout_cents bigint CHECK (max_payout_cents > 0),
  min_views bigint CHECK (min_views >= 0),
  max_posts_per_creator int CHECK (max_posts_per_creator > 0),
  tracking_window_days int CHECK (tracking_window_days > 0),
  review_deadline_days int CHECK (review_deadline_days > 0),
  submit_window_hours int CHECK (submit_window_hours > 0),
  starts_at timestamptz,
  ends_at timestamptz,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','live','paused','ended')),
  pause_reason text CHECK (pause_reason IN ('manual','budget_exhausted')),
  launched_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (budget_cents IS NULL OR spent_cents <= budget_cents),
  CHECK ((status = 'paused') = (pause_reason IS NOT NULL)),
  CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at),
  CHECK (payout_type = 'cpm' OR (min_payout_cents IS NULL AND max_payout_cents IS NULL)),
  CHECK (min_payout_cents IS NULL OR max_payout_cents IS NULL OR min_payout_cents <= max_payout_cents),
  -- Out of draft, every owner-entered number must be present.
  CHECK (status = 'draft' OR (
    budget_cents IS NOT NULL AND rate_cents IS NOT NULL AND min_views IS NOT NULL
    AND tracking_window_days IS NOT NULL AND review_deadline_days IS NOT NULL AND submit_window_hours IS NOT NULL
    AND starts_at IS NOT NULL AND ends_at IS NOT NULL AND launched_at IS NOT NULL AND cardinality(platforms) > 0
    AND (payout_type <> 'cpm' OR (min_payout_cents IS NOT NULL AND max_payout_cents IS NOT NULL))))
);
CREATE INDEX IF NOT EXISTS content_campaigns_status ON content_campaigns(status, starts_at);

-- Self-declared social accounts. Handle encrypted; HMAC for uniqueness and URL matching.
CREATE TABLE IF NOT EXISTS content_accounts (
  id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  platform text NOT NULL CHECK (platform IN ('tiktok','instagram','youtube','x','facebook')),
  handle_enc text NOT NULL,
  handle_hmac text NOT NULL,
  verified_at timestamptz,
  verified_by text CHECK (verified_by IN ('owner','connector')),
  removed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((verified_at IS NULL) = (verified_by IS NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS content_accounts_handle ON content_accounts(platform, handle_hmac) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS content_accounts_creator ON content_accounts(creator_id) WHERE removed_at IS NULL;
CREATE INDEX IF NOT EXISTS content_accounts_unverified ON content_accounts(created_at) WHERE verified_at IS NULL AND removed_at IS NULL;

-- Content terms acceptance (text supplied by Brodie, D1).
ALTER TABLE creators ADD COLUMN IF NOT EXISTS content_terms_version text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS content_terms_accepted_at timestamptz;

CREATE TABLE IF NOT EXISTS content_campaign_members (
  id bigserial PRIMARY KEY,
  campaign_id bigint NOT NULL REFERENCES content_campaigns(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  status text NOT NULL CHECK (status IN ('joined','applied','approved','declined','banned','left')),
  pitch_enc text,
  decline_reason text CHECK (length(decline_reason) <= 300),
  ban_reason_code text CHECK (ban_reason_code IN ('requirements_not_met','missing_or_unclear_proof','wrong_or_unrelated_submission','fake_or_manipulated_proof','policy_or_safety_issue','other')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, creator_id),
  CHECK ((status = 'banned') = (ban_reason_code IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS content_members_creator ON content_campaign_members(creator_id);
CREATE INDEX IF NOT EXISTS content_members_applied ON content_campaign_members(campaign_id, created_at) WHERE status = 'applied';

CREATE TABLE IF NOT EXISTS content_submissions (
  id bigserial PRIMARY KEY,
  campaign_id bigint NOT NULL REFERENCES content_campaigns(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  account_id bigint NOT NULL REFERENCES content_accounts(id),
  platform text NOT NULL CHECK (platform IN ('tiktok','instagram','youtube','x','facebook')),
  url text NOT NULL CHECK (length(url) <= 500),
  post_key text NOT NULL CHECK (length(post_key) <= 200),   -- '<platform>:<post id>'
  posted_at timestamptz NOT NULL,                           -- creator-declared
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  reason_code text CHECK (reason_code IN ('requirements_not_met','missing_or_unclear_proof','wrong_or_unrelated_submission','fake_or_manipulated_proof','policy_or_safety_issue','other')),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  flagged_at timestamptz,
  flag_cause text CHECK (flag_cause IN ('manual','view_drop','view_jump','proof_reused')),
  flag_note text CHECK (length(flag_note) <= 500),
  -- Terms copied from the campaign at submit time; later campaign edits never change them.
  payout_type text NOT NULL CHECK (payout_type IN ('cpm','per_post')),
  rate_cents bigint NOT NULL CHECK (rate_cents > 0),
  min_payout_cents bigint CHECK (min_payout_cents >= 0),
  max_payout_cents bigint CHECK (max_payout_cents > 0),
  min_views bigint NOT NULL CHECK (min_views >= 0),
  tracking_window_days int NOT NULL CHECK (tracking_window_days > 0),
  submitted_at timestamptz NOT NULL DEFAULT now(),
  review_due_at timestamptz NOT NULL,
  reviewed_at timestamptz,
  approved_at timestamptz,
  CHECK ((status = 'rejected') = (reason_code IS NOT NULL)),
  CHECK ((flagged_at IS NULL) = (flag_cause IS NULL)),
  CHECK (status <> 'approved' OR approved_at IS NOT NULL)
);
-- One post, one submission, ever: any campaign, any status.
CREATE UNIQUE INDEX IF NOT EXISTS content_submissions_post ON content_submissions(post_key);
CREATE INDEX IF NOT EXISTS content_submissions_queue ON content_submissions(review_due_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS content_submissions_creator ON content_submissions(creator_id, submitted_at DESC);
CREATE INDEX IF NOT EXISTS content_submissions_campaign ON content_submissions(campaign_id, status);

-- Connector registry. One row per lib/connectors module. Secrets only inside config_enc.
CREATE TABLE IF NOT EXISTS connectors (
  id text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9-]{1,39}$'),
  kind text NOT NULL CHECK (kind IN ('mcp','api','manual')),
  enabled boolean NOT NULL DEFAULT false,
  auto_verify boolean NOT NULL DEFAULT false,
  config_enc text,
  status text NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('unconfigured','ok','error','disabled','needs_creator_oauth')),
  last_run_at timestamptz,
  last_ok_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS connector_tokens (
  id bigserial PRIMARY KEY,
  purpose text NOT NULL CHECK (purpose IN ('ingest','mcp')),
  connector_id text REFERENCES connectors(id),
  label text NOT NULL DEFAULT '' CHECK (length(label) <= 80),
  token_hash text NOT NULL UNIQUE,
  scopes text[] NOT NULL CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY['views:write','campaigns:read','submissions:read','submissions:review']::text[]),
  created_at timestamptz NOT NULL DEFAULT now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  CHECK (purpose <> 'ingest' OR (connector_id IS NOT NULL AND scopes = ARRAY['views:write']::text[])),
  CHECK (purpose <> 'mcp' OR (connector_id IS NULL AND NOT ('views:write' = ANY(scopes))))
);
CREATE INDEX IF NOT EXISTS connector_tokens_active ON connector_tokens(connector_id) WHERE revoked_at IS NULL;

-- View counts as a time series. Every row records where the count came from.
CREATE TABLE IF NOT EXISTS content_view_snapshots (
  id bigserial PRIMARY KEY,
  submission_id bigint NOT NULL REFERENCES content_submissions(id),
  source_kind text NOT NULL CHECK (source_kind IN ('creator','owner','connector')),
  connector_id text REFERENCES connectors(id),
  external_id text CHECK (length(external_id) BETWEEN 1 AND 200),
  reported_views bigint NOT NULL CHECK (reported_views >= 0),
  verified_views bigint CHECK (verified_views >= 0),
  proof_url text CHECK (length(proof_url) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
  heuristic text CHECK (heuristic IN ('view_drop','view_jump','proof_reused')),
  observed_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reject_note text CHECK (length(reject_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((source_kind = 'connector') = (connector_id IS NOT NULL)),
  CHECK ((source_kind = 'connector') = (external_id IS NOT NULL)),
  CHECK (source_kind <> 'creator' OR proof_url IS NOT NULL),
  CHECK ((status = 'verified') = (verified_views IS NOT NULL))
);
-- Replays from a connector are no-ops.
CREATE UNIQUE INDEX IF NOT EXISTS content_snapshots_external ON content_view_snapshots(connector_id, external_id) WHERE connector_id IS NOT NULL;
-- One creator snapshot waiting for review per post.
CREATE UNIQUE INDEX IF NOT EXISTS content_snapshots_one_pending ON content_view_snapshots(submission_id) WHERE status = 'pending' AND source_kind = 'creator';
CREATE INDEX IF NOT EXISTS content_snapshots_series ON content_view_snapshots(submission_id, observed_at DESC);
CREATE INDEX IF NOT EXISTS content_snapshots_pending ON content_view_snapshots(created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS content_snapshots_proof ON content_view_snapshots(proof_url) WHERE proof_url IS NOT NULL;

-- Content earnings ledger, parallel to commissions. Same states and payout linkage.
CREATE TABLE IF NOT EXISTS content_earnings (
  id bigserial PRIMARY KEY,
  submission_id bigint NOT NULL REFERENCES content_submissions(id),
  campaign_id bigint NOT NULL REFERENCES content_campaigns(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  snapshot_id bigint REFERENCES content_view_snapshots(id),
  amount bigint NOT NULL,
  reversed_amount bigint NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reversed','paid','clawback_owed')),
  capped text CHECK (capped IN ('max_payout','budget')),
  currency text NOT NULL DEFAULT 'aud' CHECK (currency = 'aud'),
  ts timestamptz NOT NULL DEFAULT now(),
  paid_at timestamptz,
  settled_at timestamptz,
  payout_request_id bigint REFERENCES payout_requests(id),
  CHECK ((status = 'clawback_owed' AND amount < 0 AND reversed_amount = 0)
      OR (status <> 'clawback_owed' AND amount > 0 AND reversed_amount BETWEEN 0 AND amount)),
  CHECK (status <> 'reversed' OR reversed_amount = amount),
  CHECK (status <> 'paid' OR paid_at IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS content_earnings_creator ON content_earnings(creator_id, ts DESC);
CREATE INDEX IF NOT EXISTS content_earnings_submission ON content_earnings(submission_id);
CREATE INDEX IF NOT EXISTS content_earnings_campaign ON content_earnings(campaign_id);
CREATE INDEX IF NOT EXISTS content_earnings_payable ON content_earnings(creator_id)
  WHERE payout_request_id IS NULL AND (status = 'pending' OR (status = 'clawback_owed' AND settled_at IS NULL));
-- At most one clawback per submission (no restore path in P0).
CREATE UNIQUE INDEX IF NOT EXISTS content_earnings_one_clawback ON content_earnings(submission_id) WHERE status = 'clawback_owed';

-- Audit detail for MCP intents and ingest counts.
ALTER TABLE admin_audit ADD COLUMN IF NOT EXISTS detail text CHECK (length(detail) <= 500);

-- Owner settings for content rewards. No row means not set: the feature it drives stays off.
CREATE TABLE IF NOT EXISTS content_settings (
  key text PRIMARY KEY CHECK (key IN ('terms_approved_version','view_jump_multiple','sweep_minutes','ban_scope')),
  value text NOT NULL CHECK (length(value) <= 200),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Set when the owner bans a creator from every campaign (ban scope "all").
ALTER TABLE creators ADD COLUMN IF NOT EXISTS content_banned_at timestamptz;
