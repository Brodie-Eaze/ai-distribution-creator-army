ALTER TABLE creators ADD COLUMN IF NOT EXISTS password_hash text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS email_hmac text;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS leaderboard_visible boolean NOT NULL DEFAULT true;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS owner_note_enc text;
CREATE INDEX IF NOT EXISTS creators_email_hmac ON creators(email_hmac);
CREATE TABLE hub_items (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('content','lesson','announcement')),
  title text NOT NULL,
  section text NOT NULL DEFAULT '',
  platform text NOT NULL DEFAULT 'any',
  item_type text NOT NULL DEFAULT '',
  body text NOT NULL DEFAULT '',
  image_url text NOT NULL DEFAULT '',
  video_url text NOT NULL DEFAULT '',
  pinned boolean NOT NULL DEFAULT false,
  position int NOT NULL DEFAULT 0,
  published boolean NOT NULL DEFAULT true,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hub_items_kind ON hub_items(kind, position, id);
CREATE TABLE lesson_progress (
  creator_id bigint NOT NULL REFERENCES creators(id),
  lesson_id bigint NOT NULL REFERENCES hub_items(id),
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, lesson_id)
);
CREATE TABLE admin_audit (
  id bigserial PRIMARY KEY,
  ts timestamptz NOT NULL DEFAULT now(),
  action text NOT NULL,
  target text NOT NULL DEFAULT ''
);
CREATE TABLE hub_seed (done boolean PRIMARY KEY);
