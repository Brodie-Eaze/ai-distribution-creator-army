-- Workshops > Landing pages: the session each page signs people up for. Empty means the next open session.
ALTER TABLE funnels ADD COLUMN IF NOT EXISTS workshop_id bigint REFERENCES workshops(id) ON DELETE SET NULL;
-- The built-in page has no row of its own, so its session is a setting. Extends the key check the same way 084 did, once.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('workshop_page_session' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key = ' || quote_literal('workshop_page_session') || ')';
  END IF;
END $$;
