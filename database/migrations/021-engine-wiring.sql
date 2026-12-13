ALTER TABLE link_templates ADD COLUMN session_id bigint REFERENCES workshops(id) ON DELETE SET NULL;

ALTER TABLE clicks ADD COLUMN captured_fields_enc text;

CREATE TABLE mobile_sessions (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators ON DELETE CASCADE,
  token_hash text UNIQUE NOT NULL, binding text NOT NULL, device_label text NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(), last_seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX mobile_sessions_creator ON mobile_sessions(creator_id);
CREATE TABLE magic_links (
  creator_id bigint PRIMARY KEY REFERENCES creators ON DELETE CASCADE, binding text NOT NULL,
  token_hash text NOT NULL UNIQUE, code_hash text NOT NULL, expires_at timestamptz NOT NULL,
  attempts smallint NOT NULL DEFAULT 0
);
CREATE TABLE mobile_step_up (
  session_id bigint REFERENCES mobile_sessions ON DELETE CASCADE, purpose text NOT NULL,
  code_hash text NOT NULL, expires_at timestamptz NOT NULL, attempts smallint NOT NULL DEFAULT 0,
  PRIMARY KEY(session_id,purpose)
);
CREATE TABLE mobile_devices (
  id bigserial PRIMARY KEY, session_id bigint NOT NULL UNIQUE REFERENCES mobile_sessions ON DELETE CASCADE,
  token_enc text NOT NULL, token_hash text NOT NULL UNIQUE, provider text NOT NULL, platform text NOT NULL,
  app_version text, locale text, time_zone text, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE mobile_notifications (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators ON DELETE CASCADE,
  source text NOT NULL, key text NOT NULL, title text NOT NULL, body text NOT NULL, deep_link text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(), read_at timestamptz, UNIQUE(creator_id,source)
);
CREATE INDEX mobile_notifications_inbox ON mobile_notifications(creator_id,created_at DESC,id DESC);
CREATE TABLE mobile_preferences (
  creator_id bigint PRIMARY KEY REFERENCES creators ON DELETE CASCADE,
  show_amounts boolean NOT NULL DEFAULT false, topics jsonb NOT NULL DEFAULT '{}'
);
CREATE TABLE mobile_requests (
  creator_id bigint REFERENCES creators ON DELETE CASCADE, key uuid NOT NULL, path text NOT NULL,
  response jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(creator_id,key)
);
CREATE TABLE deletion_requests (
  creator_id bigint PRIMARY KEY REFERENCES creators ON DELETE CASCADE, requested_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);
CREATE FUNCTION revoke_mobile_sessions() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status OR NEW.dashboard_token_hash IS DISTINCT FROM OLD.dashboard_token_hash THEN
    DELETE FROM mobile_sessions WHERE creator_id=NEW.id;
    DELETE FROM magic_links WHERE creator_id=NEW.id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER revoke_mobile_after_change AFTER UPDATE OF status,dashboard_token_hash ON creators
  FOR EACH ROW EXECUTE FUNCTION revoke_mobile_sessions();

CREATE TABLE mobile_identities (
  provider text NOT NULL CHECK (provider IN ('apple','google')),
  subject text NOT NULL,
  creator_id bigint NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  PRIMARY KEY(provider,subject),
  UNIQUE(provider,creator_id)
);
