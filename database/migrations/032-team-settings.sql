-- Team and settings redesign. Internal staff accounts, one-time invites, the Google sign-in connection and the new owner settings keys.
-- Staff are not creators: they have their own table and their own session. The password login stays as the break-glass owner.

-- Email is encrypted (context staff.email) and looked up by its HMAC. profile_enc holds name, phone, job title, time zone, signature and notification choices.
-- perms is null while the person has their role's default access; a custom grid is stored as { areas: { <area>: { v, e } }, rec } and the role becomes custom.
CREATE TABLE IF NOT EXISTS staff (
  id bigserial PRIMARY KEY,
  email_hmac text NOT NULL UNIQUE,
  email_enc text NOT NULL,
  role text NOT NULL CHECK (role IN ('owner','admin','member','read_only','custom')),
  perms jsonb,
  status text NOT NULL DEFAULT 'invited' CHECK (status IN ('invited','active','deactivated')),
  prev_status text CHECK (prev_status IN ('invited','active')),
  profile_enc text,
  photo_url text NOT NULL DEFAULT '' CHECK (photo_url = '' OR photo_url ~ '^/media/[a-f0-9]{40}\.(png|jpg|webp)$'),
  invited_by text NOT NULL DEFAULT '',
  last_active_at timestamptz,
  last_invited_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Only the SHA-256 of the signed token is stored. A token works once (used_at), until it expires, and not after a newer one replaced it (revoked_at).
CREATE TABLE IF NOT EXISTS staff_invites (
  id bigserial PRIMARY KEY,
  staff_id bigint NOT NULL REFERENCES staff(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  used_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS staff_invites_staff ON staff_invites(staff_id);

-- Google sign-in credentials are a self-serve connection like Zoom and Twilio: encrypted in integrations.config_enc.
ALTER TABLE integrations DROP CONSTRAINT IF EXISTS integrations_id_check;
ALTER TABLE integrations ADD CONSTRAINT integrations_id_check CHECK (id IN ('zoom','email','sms','ghl','google'));
INSERT INTO integrations(id) VALUES ('google') ON CONFLICT DO NOTHING;

-- New owner settings: the program name, the work domain staff sign in with, and which alert emails the owner wants.
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('team_domain' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) ||
      ' OR key IN (''program_name'',''team_domain'',''notify_applications'',''notify_payouts'',''notify_connections''))';
  END IF;
END $$;
