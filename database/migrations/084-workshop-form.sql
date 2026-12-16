-- Workshops > Landing page: which registration custom fields are on the sign-up form, in order, and which must be answered.
-- Extends the platform_settings key check the same way 061 did, once.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('workshop_form' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key = ' || quote_literal('workshop_form') || ')';
  END IF;
END $$;
