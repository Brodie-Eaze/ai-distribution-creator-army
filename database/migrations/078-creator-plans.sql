-- A plan for one creator: what to make, the drafts they send in, and the live post. 074 to 077 belong to the payout work.
CREATE TABLE IF NOT EXISTS plan_items (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 140), brief text NOT NULL CHECK (length(brief) BETWEEN 1 AND 4000),
  platform text NOT NULL CHECK (platform IN ('tiktok','instagram','youtube','x','facebook')), due_on date,
  kit_item_id bigint REFERENCES hub_items(id), created_at timestamptz NOT NULL DEFAULT now(), sent_at timestamptz, removed_at timestamptz,
  post_url text, post_key text UNIQUE, posted_at timestamptz, CHECK ((posted_at IS NULL) = (post_url IS NULL))
);
CREATE INDEX IF NOT EXISTS plan_items_creator ON plan_items(creator_id, id) WHERE removed_at IS NULL;
-- file is emptied when the video or image is deleted 90 days on (lib/plans.js expire). The rest of the draft stays as the record.
CREATE TABLE IF NOT EXISTS plan_drafts (
  id bigserial PRIMARY KEY, plan_item_id bigint NOT NULL REFERENCES plan_items(id), creator_id bigint NOT NULL REFERENCES creators(id),
  file text, media_kind text NOT NULL CHECK (media_kind IN ('video','image')), caption text NOT NULL CHECK (length(caption) BETWEEN 1 AND 2200),
  version int NOT NULL CHECK (version > 0), status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  decline_reason text, reviewed_by text, created_at timestamptz NOT NULL DEFAULT now(), reviewed_at timestamptz,
  UNIQUE (plan_item_id, version), CHECK ((status = 'pending') = (reviewed_at IS NULL)), CHECK ((status = 'declined') = (decline_reason IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS plan_drafts_one_pending ON plan_drafts(plan_item_id) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS plan_drafts_waiting ON plan_drafts(created_at) WHERE status = 'pending';
CREATE INDEX IF NOT EXISTS plan_drafts_file ON plan_drafts(file);
