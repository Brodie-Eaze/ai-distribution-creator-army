ALTER TABLE creators ADD COLUMN IF NOT EXISTS quiz_passed_at timestamptz;
ALTER TABLE hub_items DROP CONSTRAINT IF EXISTS hub_items_kind_check;
ALTER TABLE hub_items ADD CONSTRAINT hub_items_kind_check CHECK (kind IN ('content','lesson','announcement','drop'));
ALTER TABLE hub_items ADD COLUMN IF NOT EXISTS link_url text NOT NULL DEFAULT '';
CREATE TABLE submissions (id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id), url text NOT NULL, platform text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','changes')), reason text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), reviewed_at timestamptz);
CREATE INDEX submissions_creator ON submissions(creator_id, created_at);
CREATE INDEX submissions_pending ON submissions(status, created_at);
CREATE TABLE hub_seed2 (done boolean PRIMARY KEY);
