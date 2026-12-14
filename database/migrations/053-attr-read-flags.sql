-- Phase E read cutover flags (docs/attribution/DESIGN.md section 21): one platform_settings row per screen, read_api_<screen> = 'on' or 'off'.
-- Absent means off, so every screen keeps today's numbers until the owner turns its flag on from the parity page.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('read\_api\_' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key LIKE ' || quote_literal('read\_api\_%') || ')';
  END IF;
END $$;
ALTER TABLE platform_settings DROP CONSTRAINT IF EXISTS platform_settings_read_api;
ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_read_api CHECK (key NOT LIKE 'read\_api\_%' OR value IN ('on','off'));
-- down: DELETE FROM platform_settings WHERE key LIKE 'read\_api\_%'; ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_read_api
