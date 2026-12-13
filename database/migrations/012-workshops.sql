-- Platform v2 Packet 1: workshop sessions on Zoom (spec 1.3). Sorts after 012-unattributed-sales.sql and
-- depends only on 001 and 010-platform-foundations (contacts, message_templates).
-- Drafts may be incomplete; start, timezone, duration and the Zoom emails choice are required once scheduled.
CREATE TABLE IF NOT EXISTS workshops (
  id bigserial PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 200),
  agenda text NOT NULL DEFAULT '' CHECK (length(agenda) <= 2000),
  zoom_kind text NOT NULL CHECK (zoom_kind IN ('meeting','webinar')),
  starts_at timestamptz,
  timezone text CHECK (length(timezone) BETWEEN 1 AND 64),
  duration_minutes int CHECK (duration_minutes BETWEEN 1 AND 1440),
  capacity int CHECK (capacity BETWEEN 1 AND 4999),
  attended_min_minutes int CHECK (attended_min_minutes >= 0),
  zoom_sends_emails boolean,
  confirmation_template_id bigint REFERENCES message_templates(id),
  replay_url text CHECK (replay_url ~ '^https://' AND length(replay_url) <= 500),
  replay_expires_at timestamptz,
  registration_open boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','scheduled','ended','cancelled')),
  zoom_id text CHECK (zoom_id ~ '^\d{1,20}$'),
  zoom_uuid text CHECK (length(zoom_uuid) <= 100),
  zoom_error text CHECK (length(zoom_error) <= 300),
  started_at timestamptz,
  ended_at timestamptz,
  report_imported_at timestamptz,
  report_error text CHECK (length(report_error) <= 300),
  unmatched_participants int CHECK (unmatched_participants >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status IN ('draft','cancelled') OR zoom_id IS NOT NULL),
  CHECK (status = 'draft' OR status = 'cancelled' OR (starts_at IS NOT NULL AND timezone IS NOT NULL AND duration_minutes IS NOT NULL AND zoom_sends_emails IS NOT NULL)),
  CHECK (NOT registration_open OR status = 'scheduled'),
  CHECK (replay_expires_at IS NULL OR replay_url IS NOT NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS workshops_zoom ON workshops(zoom_kind, zoom_id) WHERE zoom_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workshops_upcoming ON workshops(starts_at) WHERE status = 'scheduled';

-- One row per person per session. first_creator_id is set once; last_creator_id moves when the same person
-- registers again through another creator link. join_url_enc uses context 'workshop_registrants.join_url'.
CREATE TABLE IF NOT EXISTS workshop_registrants (
  id bigserial PRIMARY KEY,
  workshop_id bigint NOT NULL REFERENCES workshops(id),
  registration_id bigint REFERENCES registrations(id),
  contact_id bigint NOT NULL REFERENCES contacts(id),
  first_creator_id bigint REFERENCES creators(id),
  last_creator_id bigint REFERENCES creators(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','registered','failed','cancelled')),
  zoom_registrant_id text CHECK (length(zoom_registrant_id) <= 100),
  join_url_enc text,
  zoom_error text CHECK (length(zoom_error) <= 300),
  first_joined_at timestamptz,
  attended_seconds int CHECK (attended_seconds >= 0),
  outcome text CHECK (outcome IN ('attended','no_show')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workshop_id, contact_id),
  CHECK (status <> 'registered' OR (zoom_registrant_id IS NOT NULL AND join_url_enc IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS workshop_registrants_zoom ON workshop_registrants(workshop_id, zoom_registrant_id) WHERE zoom_registrant_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS workshop_registrants_first_creator ON workshop_registrants(first_creator_id, created_at DESC);
CREATE INDEX IF NOT EXISTS workshop_registrants_last_creator ON workshop_registrants(last_creator_id, created_at DESC);

CREATE TABLE IF NOT EXISTS workshop_reminders (
  id bigserial PRIMARY KEY,
  workshop_id bigint NOT NULL REFERENCES workshops(id),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  template_id bigint NOT NULL REFERENCES message_templates(id),
  minutes_before int NOT NULL CHECK (minutes_before >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workshop_id, channel, minutes_before)
);

-- Webhook replay guard: sha256 of the raw body.
CREATE TABLE IF NOT EXISTS zoom_events (
  id text PRIMARY KEY CHECK (id ~ '^[a-f0-9]{64}$'),
  event text NOT NULL CHECK (length(event) <= 80),
  received_at timestamptz NOT NULL DEFAULT now()
);
