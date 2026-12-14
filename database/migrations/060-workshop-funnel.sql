-- Workshop funnel (docs/attribution/WORKSHOP-FUNNEL.md): creator pages, consent records, message classes and provider events,
-- per-workshop journey switch, owner alert severity. Additive only.

-- 3. One page per creator per workshop type. No slug is stored: pages resolve the live slug at request time (R-F04).
CREATE TABLE IF NOT EXISTS creator_pages (
  id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  workshop_type_id bigint NOT NULL REFERENCES workshop_types(id),
  template_funnel_id bigint NOT NULL REFERENCES funnels(id),
  fields jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(fields) <= 4096),
  enabled boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, workshop_type_id)
);

-- §9: page views and sign-ups split by template version (funnel_versions.id).
ALTER TABLE funnel_views ADD COLUMN IF NOT EXISTS version_id bigint REFERENCES funnel_versions(id);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS funnel_version_id bigint REFERENCES funnel_versions(id);
CREATE INDEX IF NOT EXISTS funnel_views_creator ON funnel_views(creator_id, ts) WHERE version_id IS NOT NULL;

-- R-F22. Append only: forget may null contact_id, nothing else changes or goes.
CREATE TABLE IF NOT EXISTS consent_records (
  id bigserial PRIMARY KEY,
  contact_id bigint REFERENCES contacts(id),
  channel text NOT NULL CHECK (channel IN ('email','sms')),
  class text NOT NULL CHECK (class IN ('transactional','marketing')),
  action text NOT NULL CHECK (action IN ('granted','withdrawn')),
  wording_version text NOT NULL CHECK (length(wording_version) <= 60),
  source text NOT NULL CHECK (length(source) <= 200),
  ip_hmac text,
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS consent_records_contact ON consent_records(contact_id, channel, at DESC);
CREATE OR REPLACE FUNCTION ca_consent_append_only() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'consent_records is append only'; END IF;
  IF NEW.contact_id IS NULL AND (to_jsonb(NEW) - 'contact_id') = (to_jsonb(OLD) - 'contact_id') THEN RETURN NEW; END IF;
  RAISE EXCEPTION 'consent_records is append only';
END $$;
DROP TRIGGER IF EXISTS consent_records_append_only ON consent_records;
CREATE TRIGGER consent_records_append_only BEFORE UPDATE OR DELETE ON consent_records FOR EACH ROW EXECUTE FUNCTION ca_consent_append_only();

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS sms_opted_out_at timestamptz;
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS visitor_tz text CHECK (length(visitor_tz) <= 64);

-- R-F41, R-F48, R-F53, R-F55: a message may go stale, carry tracked links, and records what the provider said.
-- transactional: the funnel class (R-F43). A marketing unsubscribe does not stop it; a bounce, complaint or STOP does.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS transactional boolean NOT NULL DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS stale_at timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS track_links boolean NOT NULL DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS delivered_at timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS clicked_at timestamptz;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS provider_status text CHECK (length(provider_status) <= 40);
CREATE INDEX IF NOT EXISTS messages_provider_ref ON messages(provider_ref) WHERE provider_ref IS NOT NULL;
CREATE TABLE IF NOT EXISTS message_events (
  id bigserial PRIMARY KEY,
  provider text NOT NULL CHECK (provider IN ('twilio','postmark','webhook')),
  event_id text NOT NULL CHECK (length(event_id) <= 200),
  message_id bigint REFERENCES messages(id),
  kind text NOT NULL CHECK (length(kind) <= 40),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);
-- Postmark (OWNER-DECISIONS M1) is a self-serve connection like Twilio: keys only in integrations.config_enc.
SELECT ca_extend_check('integrations', 'integrations_id_check', ARRAY['postmark']);
INSERT INTO integrations(id) VALUES ('postmark') ON CONFLICT DO NOTHING;
SELECT ca_extend_check('suppressions', 'suppressions_reason_check', ARRAY['complained','invalid']);

-- F4: the seeded journey runs for a workshop only when switched on; reminders and the GHL relay then stand down for it.
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS journey boolean NOT NULL DEFAULT false;
-- R-F41: when the wait before a send step was due, so the send can be skipped as stale.
ALTER TABLE workflow_runs ADD COLUMN IF NOT EXISTS due_at timestamptz;
SELECT ca_extend_check('workflow_log', 'workflow_log_outcome_check', ARRAY['skipped_stale']);
SELECT ca_extend_check('jobs', 'jobs_kind_check', ARRAY['funnel_smoke']);
SELECT ca_extend_check('events', 'events_type_known', ARRAY['zoom.connected','handover.ready']);

-- ADR-0017: page only for guest harm; everything else waits for business hours.
ALTER TABLE owner_alerts ADD COLUMN IF NOT EXISTS severity text NOT NULL DEFAULT 'business' CHECK (severity IN ('page','business'));

-- Funnel owner settings (cutoff, alert window, SMS help text, postal address, probe) live under the funnel_ prefix.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('funnel' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key LIKE ' || quote_literal('funnel\_%') || ')';
  END IF;
END $$;
