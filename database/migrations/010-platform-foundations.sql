-- Platform v2 foundations (spec Packet 0.1). Owner settings, encrypted integration keys, contacts with
-- GHL-named first and last attribution, domain events, message outbox, suppressions and a job queue.
-- Sorts after 010-accounts-hub.sql; depends only on 001 tables.

-- Owner settings. No row means not set: the feature it drives stays off.
CREATE TABLE IF NOT EXISTS platform_settings (
  key text PRIMARY KEY CHECK (key IN ('timezone','owner_notify_email','registration_host',
    'creator_sees_registrant_names','privacy_url','terms_url','business_name',
    'quiet_start_hour','quiet_end_hour')),
  value text NOT NULL CHECK (length(value) <= 500),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Self-serve integrations. Secrets only inside config_enc (context 'integrations.config:<id>').
CREATE TABLE IF NOT EXISTS integrations (
  id text PRIMARY KEY CHECK (id IN ('zoom','email','sms','ghl')),
  enabled boolean NOT NULL DEFAULT false,
  config_enc text,
  status text NOT NULL DEFAULT 'unconfigured' CHECK (status IN ('unconfigured','ok','error','disabled')),
  last_ok_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now()
);
INSERT INTO integrations(id) VALUES ('zoom'),('email'),('sms'),('ghl') ON CONFLICT DO NOTHING;

-- One row per person, keyed by email. profile_enc = {first_name,last_name,email,phone} from the latest form.
-- attribution_source (first, never changes once set) and last_attribution_source use GHL AttributionSource
-- key names. ip and userAgent are never stored; url and referrer are kept without query string.
CREATE TABLE IF NOT EXISTS contacts (
  id bigserial PRIMARY KEY,
  email_hmac text NOT NULL UNIQUE,
  phone_hmac text,
  profile_enc text NOT NULL,
  email_consent_at timestamptz,
  sms_consent_at timestamptz,
  consent_text text CHECK (length(consent_text) <= 400),
  attribution_source jsonb,
  last_attribution_source jsonb,
  forgotten_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS contacts_phone ON contacts(phone_hmac) WHERE phone_hmac IS NOT NULL;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS contact_id bigint REFERENCES contacts(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS contact_id bigint REFERENCES contacts(id);
CREATE INDEX IF NOT EXISTS registrations_contact ON registrations(contact_id, ts DESC);
CREATE INDEX IF NOT EXISTS payments_contact ON payments(contact_id, ts DESC);

-- Domain events. Written in the same transaction as the change. data holds ids, amounts (integer cents)
-- and currency only: never a name, email, phone, join link or message body.
CREATE TABLE IF NOT EXISTS events (
  id bigserial PRIMARY KEY,
  type text NOT NULL CHECK (type IN ('creator.approved','link.clicked','registration.created','attendance.recorded',
    'attendance.no_show','sale.created','commission.created','commission.reversed',
    'commission.available','payout.requested','payout.paid','inbound.received')),
  dedupe_key text NOT NULL UNIQUE CHECK (length(dedupe_key) <= 200),
  creator_id bigint REFERENCES creators(id),
  contact_id bigint REFERENCES contacts(id),
  data jsonb NOT NULL DEFAULT '{}',
  occurred_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  workflows_done_at timestamptz,
  hooks_done_at timestamptz,
  bus_done_at timestamptz,
  bus_attempts int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS events_workflows_pending ON events(id) WHERE workflows_done_at IS NULL;
CREATE INDEX IF NOT EXISTS events_hooks_pending ON events(id) WHERE hooks_done_at IS NULL;
CREATE INDEX IF NOT EXISTS events_bus_pending ON events(id) WHERE bus_done_at IS NULL;
CREATE INDEX IF NOT EXISTS events_contact ON events(contact_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS events_creator ON events(creator_id, occurred_at DESC);

-- Owner-written message templates. Merge fields only from the list in spec 0.4.
CREATE TABLE IF NOT EXISTS message_templates (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  subject text CHECK (length(subject) <= 200),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 10000),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (channel = 'sms' OR subject IS NOT NULL)
);

-- Outbox. Nothing sends directly; everything is queued here with an idempotency key.
CREATE TABLE IF NOT EXISTS messages (
  id bigserial PRIMARY KEY,
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  audience text NOT NULL CHECK (audience IN ('contact','creator','owner')),
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  to_hmac text NOT NULL,
  payload_enc text NOT NULL,              -- {to, subject, body}
  marketing boolean NOT NULL,
  idempotency_key text NOT NULL UNIQUE CHECK (length(idempotency_key) <= 200),
  source text NOT NULL CHECK (source IN ('workshop','workflow','notification','owner')),
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sending','sent','failed','suppressed','cancelled')),
  send_after timestamptz NOT NULL DEFAULT now(),
  attempts int NOT NULL DEFAULT 0,
  locked_at timestamptz,
  provider_ref text CHECK (length(provider_ref) <= 200),
  last_error text CHECK (length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  CHECK ((audience = 'contact') = (contact_id IS NOT NULL)),
  CHECK ((audience = 'creator') = (creator_id IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS messages_due ON messages(send_after) WHERE status = 'queued';
CREATE INDEX IF NOT EXISTS messages_contact ON messages(contact_id, created_at DESC);
CREATE INDEX IF NOT EXISTS messages_to ON messages(channel, to_hmac) WHERE status = 'queued';

CREATE TABLE IF NOT EXISTS suppressions (
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  to_hmac text NOT NULL,
  reason text NOT NULL CHECK (reason IN ('unsubscribed','stop','bounced','owner')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (channel, to_hmac)
);

-- Delayed work. data holds ids only.
CREATE TABLE IF NOT EXISTS jobs (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('zoom_register','zoom_report','ghl_sync')),
  key text NOT NULL UNIQUE CHECK (length(key) <= 200),
  run_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','running','done','failed')),
  attempts int NOT NULL DEFAULT 0,
  data jsonb NOT NULL DEFAULT '{}',
  locked_at timestamptz,
  last_error text CHECK (length(last_error) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS jobs_due ON jobs(run_at) WHERE status = 'queued';
