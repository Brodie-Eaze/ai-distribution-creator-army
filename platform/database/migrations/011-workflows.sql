-- Platform v2 workflow engine (spec Packet 4.2). Sorts after 011-accounts-review-fixes.sql and depends on
-- 010-platform-foundations.sql (events, contacts). Inbound hooks from 4.2 are not part of this packet.

CREATE TABLE IF NOT EXISTS workflows (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  folder text NOT NULL DEFAULT '' CHECK (length(folder) <= 60),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','paused','archived')),
  draft jsonb NOT NULL,
  version int NOT NULL DEFAULT 0,
  first_published_at timestamptz,
  sys text UNIQUE CHECK (sys ~ '^[a-z_]{1,40}$'),
  sys_taken_over boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS workflow_versions (
  workflow_id bigint NOT NULL REFERENCES workflows(id),
  version int NOT NULL,
  def jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (workflow_id, version)
);
CREATE TABLE IF NOT EXISTS workflow_runs (
  id bigserial PRIMARY KEY,
  workflow_id bigint NOT NULL,
  version int NOT NULL,
  event_id bigint NOT NULL REFERENCES events(id),
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  status text NOT NULL CHECK (status IN ('waiting','running','done','stopped','failed')),
  step text CHECK (step ~ '^[\w-]{1,40}$'),
  wake_at timestamptz,
  waiting jsonb,                   -- {step, event_type?, next?} while parked on a wait
  ctx_enc text,                    -- sealed run state (context 'workflow_runs.ctx')
  attempts int NOT NULL DEFAULT 0,
  started_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  why text CHECK (length(why) <= 300),
  locked_at timestamptz,
  UNIQUE (workflow_id, event_id),
  FOREIGN KEY (workflow_id, version) REFERENCES workflow_versions(workflow_id, version)
);
CREATE INDEX IF NOT EXISTS workflow_runs_due ON workflow_runs(wake_at) WHERE status = 'waiting';
CREATE INDEX IF NOT EXISTS workflow_runs_contact ON workflow_runs(contact_id, status);
CREATE INDEX IF NOT EXISTS workflow_runs_creator ON workflow_runs(creator_id, status);
CREATE INDEX IF NOT EXISTS workflow_runs_waiting_event ON workflow_runs((waiting->>'event_type'), contact_id) WHERE status = 'waiting' AND waiting IS NOT NULL;

CREATE TABLE IF NOT EXISTS workflow_log (
  id bigserial PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  ts timestamptz NOT NULL DEFAULT now(),
  step text,
  step_type text CHECK (length(step_type) <= 40),
  outcome text NOT NULL CHECK (outcome IN ('entered','ok','skipped','retry','failed','waiting','woke','finished','stopped')),
  attempt int NOT NULL DEFAULT 1,
  sent boolean NOT NULL DEFAULT false,  -- a contact message was queued; counts toward the daily cap
  detail_enc text                  -- context 'workflow_log.detail'
);
CREATE INDEX IF NOT EXISTS workflow_log_run ON workflow_log(run_id, ts);
CREATE INDEX IF NOT EXISTS workflow_log_sent ON workflow_log(ts) WHERE sent;

CREATE TABLE IF NOT EXISTS contact_tags (
  contact_id bigint NOT NULL REFERENCES contacts(id),
  tag text NOT NULL CHECK (tag ~ '^[a-z0-9][a-z0-9 _-]{0,39}$'),
  added_at timestamptz NOT NULL DEFAULT now(),
  run_id bigint REFERENCES workflow_runs(id),
  PRIMARY KEY (contact_id, tag)
);

-- Outbound webhooks, owner-managed. Packet 6 adds partner endpoints and event fan-out.
CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  url text NOT NULL CHECK (url ~ '^https://' AND length(url) <= 500),
  secret_enc text NOT NULL,        -- context 'webhook_endpoints.secret'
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
  run_id bigint REFERENCES workflow_runs(id),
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
