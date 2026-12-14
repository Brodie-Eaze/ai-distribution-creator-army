-- money.md B6: the owner chooses whether the GoHighLevel sign-up hook needs the shared secret header ('require', the default, or 'open').
-- Extends the platform_settings key check the same way 060 did, once.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('ghl_registered_auth' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) || ' OR key = ' || quote_literal('ghl_registered_auth') || ')';
  END IF;
END $$;
