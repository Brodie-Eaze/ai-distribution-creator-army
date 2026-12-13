-- Affiliate onboarding, tax details and the versioned creator agreement (affiliate spec 1.2 and 1.3).
-- Additive and idempotent: every statement can run twice, and the columns stay unused until the code that reads them ships.
-- Part A (migration 043) may add some of the same creator columns. IF NOT EXISTS makes that harmless.

-- 1.2 Creators: profile, tax, completion and pause.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS niche text NOT NULL DEFAULT '' CHECK (length(niche) <= 60);
ALTER TABLE creators ADD COLUMN IF NOT EXISTS bio text NOT NULL DEFAULT '' CHECK (length(bio) <= 280);
ALTER TABLE creators ADD COLUMN IF NOT EXISTS onboarding_completed_at timestamptz;
-- ABN is personal data: encrypted like payout details (context creators.abn). Only the last 3 digits are shown in the console list.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS tax_residency text CHECK (tax_residency IN ('AU','other'));
ALTER TABLE creators ADD COLUMN IF NOT EXISTS abn_enc text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS abn_last3 text CHECK (abn_last3 ~ '^\d{3}$');
ALTER TABLE creators ADD COLUMN IF NOT EXISTS gst_registered boolean;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS tax_details_at timestamptz;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS paused_at timestamptz;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS pause_reason text CHECK (length(pause_reason) <= 200);

-- 1.3 Agreement versions. body holds the exact published text, so the hash can always be re-checked and old versions can be shown.
-- A version label is the publish date, with .1 .2 and so on for more than one on a day.
CREATE TABLE IF NOT EXISTS agreement_versions (
  version text PRIMARY KEY CHECK (version ~ '^\d{4}-\d{2}-\d{2}(\.\d{1,2})?$'),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 100000),
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[a-f0-9]{64}$'),
  change_summary text NOT NULL DEFAULT '' CHECK (length(change_summary) <= 2000),
  material boolean NOT NULL,
  effective_at timestamptz NOT NULL,
  published_by text NOT NULL CHECK (length(published_by) <= 80),
  published_at timestamptz NOT NULL DEFAULT now()
);
-- Who accepted what. typed_name_enc is the typed full name (context agreement_acceptances.typed_name). ip_hmac is the keyed hash of the address.
-- consents records which separate ticks were given, so a tick the creator did not make is never claimed.
CREATE TABLE IF NOT EXISTS agreement_acceptances (
  creator_id bigint NOT NULL REFERENCES creators(id),
  version text NOT NULL REFERENCES agreement_versions(version),
  body_sha256 text NOT NULL CHECK (body_sha256 ~ '^[a-f0-9]{64}$'),
  accepted_at timestamptz NOT NULL DEFAULT now(),
  typed_name_enc text NOT NULL,
  ip_hmac text NOT NULL,
  ua text CHECK (length(ua) <= 500),
  surface text NOT NULL CHECK (surface IN ('portal','app')),
  consents jsonb NOT NULL DEFAULT '{}',
  PRIMARY KEY (creator_id, version)
);
-- The working copy the owner edits before publishing. One row.
CREATE TABLE IF NOT EXISTS agreement_drafts (
  id smallint PRIMARY KEY CHECK (id = 1),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 100000),
  updated_by text NOT NULL CHECK (length(updated_by) <= 80),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- Versions and acceptances are history: never updated or deleted (trigger from migration 041).
DROP TRIGGER IF EXISTS agreement_versions_append_only ON agreement_versions;
CREATE TRIGGER agreement_versions_append_only BEFORE UPDATE OR DELETE ON agreement_versions FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();
DROP TRIGGER IF EXISTS agreement_acceptances_append_only ON agreement_acceptances;
CREATE TRIGGER agreement_acceptances_append_only BEFORE UPDATE OR DELETE ON agreement_acceptances FOR EACH ROW EXECUTE FUNCTION forbid_audit_change();

-- Owner settings used by the agreement and the emails. Appended to the existing key list only when missing.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('legal_entity_name' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) ||
      ' OR key IN (''legal_entity_name'',''business_abn'',''business_address'',''business_contact_email'',''payout_minimum_cents'',''payout_schedule'',''clawback_days'',''change_notice_days'',''gst_treatment'',''review_days'',''agreement_approved_by''))';
  END IF;
END $$;

-- creator.onboarded is an outbound event, written when steps 1, 2, 6 and 7 are first all done.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='events'::regclass AND conname='events_type_known';
  IF old_check IS NOT NULL AND position('creator.onboarded' IN old_check) = 0 THEN
    ALTER TABLE events DROP CONSTRAINT events_type_known;
    EXECUTE 'ALTER TABLE events ADD CONSTRAINT events_type_known CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR type IN (''creator.onboarded''))';
  END IF;
END $$;

-- Onboarding queries: stuck list and reminders read approved creators that are not complete.
CREATE INDEX IF NOT EXISTS creators_onboarding_open ON creators(created_at) WHERE onboarding_completed_at IS NULL AND status = 'active';

-- A person who applied is not yet a creator or a contact. 'applicant' lets the application receipt and the decline note use the same outbox
-- (idempotency, suppression, logging) without inventing a contact row. The pairing checks for contact and creator stay as they are.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='messages'::regclass AND conname='messages_audience_check';
  IF old_check IS NOT NULL AND position('applicant' IN old_check) = 0 THEN
    ALTER TABLE messages DROP CONSTRAINT messages_audience_check;
    ALTER TABLE messages ADD CONSTRAINT messages_audience_check CHECK (audience IN ('contact','creator','owner','applicant'));
  END IF;
END $$;
