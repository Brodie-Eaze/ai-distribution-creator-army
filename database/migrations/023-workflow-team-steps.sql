-- Owner-only workflow effects. Text that can contain a person's details is sealed.
CREATE TABLE workflow_step_effects (
  key text PRIMARY KEY CHECK (key ~ '^wf:[0-9]+:[\w-]+$'),
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE owner_tasks (
  id bigserial PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  step text NOT NULL,
  idempotency_key text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('task','approval')),
  title_enc text NOT NULL, -- owner_tasks.title
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  due_at timestamptz,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','approved','rejected','timed_out','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);
CREATE INDEX owner_tasks_open ON owner_tasks(due_at,id) WHERE status='open';
CREATE TABLE contact_notes (
  id bigserial PRIMARY KEY,
  contact_id bigint NOT NULL REFERENCES contacts(id),
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  idempotency_key text NOT NULL UNIQUE,
  body_enc text NOT NULL, -- contact_notes.body
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX contact_notes_contact ON contact_notes(contact_id,id);
CREATE TABLE owner_alerts (
  id bigserial PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  idempotency_key text NOT NULL UNIQUE,
  body_enc text NOT NULL, -- owner_alerts.body
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX owner_alerts_unread ON owner_alerts(id) WHERE read_at IS NULL;
CREATE TABLE workflow_drip_windows (
  workflow_id bigint NOT NULL REFERENCES workflows(id),
  step text NOT NULL,
  ends_at timestamptz NOT NULL,
  used int NOT NULL CHECK (used > 0),
  PRIMARY KEY (workflow_id,step)
);
-- Slack URLs contain credentials, so they cannot use webhook_endpoints.url (plain text).
CREATE TABLE workflow_slack_deliveries (
  id bigserial PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES workflow_runs(id),
  idempotency_key text NOT NULL UNIQUE,
  url_enc text NOT NULL, -- workflow_slack_deliveries.url
  body_enc text NOT NULL, -- workflow_slack_deliveries.body
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','delivered','failed')),
  attempts int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  response_code int,
  last_error text,
  locked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz
);
CREATE INDEX workflow_slack_due ON workflow_slack_deliveries(next_attempt_at) WHERE status='queued';
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
  EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
    substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key = ''slack_webhook_url'')';
END $$;
