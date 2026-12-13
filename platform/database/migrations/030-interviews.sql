-- Interview step on an application: where it is up to, and private notes (encrypted in the app).
ALTER TABLE applications ADD COLUMN IF NOT EXISTS interview_status text;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS interview_notes_enc text;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS interview_updated_at timestamptz;
DO $$ BEGIN
  ALTER TABLE applications ADD CONSTRAINT applications_interview_status_check CHECK (interview_status IN ('link_sent','booked','done','no_show'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
-- The interview booking link lives in platform_settings, so its key joins the allowed list.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('interview_url' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key = ''interview_url'')';
  END IF;
END $$;
