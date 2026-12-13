-- Workshop settings the owner edits in the console: the workshop page link (overrides WORKSHOP_URL) and the upcoming dates.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
  EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
    substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key = ''workshop_url'')';
END $$;
CREATE TABLE IF NOT EXISTS workshop_dates (
  id bigserial PRIMARY KEY,
  starts_at timestamptz NOT NULL,
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 120),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS workshop_dates_starts ON workshop_dates(starts_at);
