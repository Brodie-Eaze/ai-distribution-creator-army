-- Packet 6 (spec 6.2, numbered 015 for this build): partner apps, scoped partner keys, signed outbound webhooks
-- and the read-only GHL mirrors. webhook_endpoints and webhook_deliveries come from packet 4 (011-workflows.sql);
-- the IF NOT EXISTS copies below only matter if that file is ever absent, and every column packet 6 needs is added by ALTER.

CREATE TABLE IF NOT EXISTS partner_apps (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  ref_key_enc text NOT NULL,       -- per-app key for opaque contact refs, context 'partner_apps.ref_key'
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS partner_app_creators (
  partner_app_id bigint NOT NULL REFERENCES partner_apps(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  status text NOT NULL CHECK (status IN ('requested','approved','revoked')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  PRIMARY KEY (partner_app_id, creator_id)
);
CREATE INDEX IF NOT EXISTS partner_app_creators_creator ON partner_app_creators(creator_id);

ALTER TABLE connector_tokens ADD COLUMN IF NOT EXISTS partner_app_id bigint REFERENCES partner_apps(id);
ALTER TABLE connector_tokens DROP CONSTRAINT IF EXISTS connector_tokens_purpose_check;
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_purpose_check CHECK (purpose IN ('ingest','mcp','partner'));
ALTER TABLE connector_tokens DROP CONSTRAINT IF EXISTS connector_tokens_scopes_check;
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_scopes_check CHECK (cardinality(scopes) > 0 AND scopes <@ ARRAY[
  'views:write','campaigns:read','submissions:read','submissions:review','accounts:read','accounts:write',
  'creators:read','events:read','registrations:read','attendance:read','commissions:read','payouts:read','webhooks:write']::text[]);
ALTER TABLE connector_tokens ADD CONSTRAINT connector_tokens_partner_shape CHECK (
  (purpose = 'partner') = (partner_app_id IS NOT NULL)
  AND (purpose <> 'partner' OR (connector_id IS NULL AND scopes <@ ARRAY['creators:read','events:read','registrations:read',
    'attendance:read','commissions:read','payouts:read','webhooks:write']::text[]))
  AND (purpose = 'partner' OR NOT (scopes && ARRAY['creators:read','events:read','registrations:read',
    'attendance:read','commissions:read','payouts:read','webhooks:write']::text[])));
CREATE INDEX IF NOT EXISTS connector_tokens_partner ON connector_tokens(partner_app_id) WHERE partner_app_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  secret_enc text NOT NULL,        -- context 'webhook_endpoints.secret'
  include_pii boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','deleted')),
  consecutive_failures int NOT NULL DEFAULT 0,
  last_ok_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id bigserial PRIMARY KEY,
  endpoint_id bigint NOT NULL REFERENCES webhook_endpoints(id),
  event_id bigint REFERENCES events(id),
  run_id bigint,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  body_enc text NOT NULL,          -- context 'webhook_deliveries.body'
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','delivered','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  response_code int,
  last_error text CHECK (length(last_error) <= 300),
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
CREATE INDEX IF NOT EXISTS webhook_deliveries_due ON webhook_deliveries(next_attempt_at) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint ON webhook_deliveries(endpoint_id, id DESC);

ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS include_pii boolean NOT NULL DEFAULT false;
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS partner_app_id bigint REFERENCES partner_apps(id);
ALTER TABLE webhook_endpoints ADD COLUMN IF NOT EXISTS event_types text[] NOT NULL DEFAULT '{}';
ALTER TABLE webhook_endpoints ADD CONSTRAINT webhook_endpoints_partner_no_pii CHECK (partner_app_id IS NULL OR NOT include_pii);

-- GHL mirrors (read only from GHL).
CREATE TABLE IF NOT EXISTS ghl_submissions (
  id text PRIMARY KEY CHECK (length(id) <= 100),
  form_id text NOT NULL CHECK (length(form_id) <= 100),
  contact_id bigint REFERENCES contacts(id),
  registration_id bigint REFERENCES registrations(id),
  touch_id bigint REFERENCES touches(id),
  submitted_at timestamptz NOT NULL,
  imported_at timestamptz NOT NULL DEFAULT now()
);
-- monetary_value_cents: GHL sends a decimal; kept in integer cents like every other amount here. Display only.
CREATE TABLE IF NOT EXISTS ghl_opportunities (
  id text PRIMARY KEY CHECK (length(id) <= 100),
  contact_id bigint REFERENCES contacts(id),
  pipeline_id text CHECK (length(pipeline_id) <= 100),
  stage_id text CHECK (length(stage_id) <= 100),
  status text CHECK (length(status) <= 40),
  monetary_value_cents bigint,
  ghl_updated_at timestamptz,
  imported_at timestamptz NOT NULL DEFAULT now()
);
-- One row. start_on is the owner's first sync date (no default); synced_on moves forward after each good run.
CREATE TABLE IF NOT EXISTS ghl_sync_state (
  id int PRIMARY KEY CHECK (id = 1),
  start_on date,
  synced_on date,
  last_run_at timestamptz,
  last_result jsonb
);
INSERT INTO ghl_sync_state(id) VALUES (1) ON CONFLICT DO NOTHING;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'app' CHECK (source IN ('app','ghl_hook','ghl_sync'));
