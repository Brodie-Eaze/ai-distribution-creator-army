CREATE TABLE creator_links (
  id bigserial PRIMARY KEY,
  creator_id bigint NOT NULL REFERENCES creators(id),
  label text NOT NULL,
  source text NOT NULL,
  campaign text NOT NULL,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (creator_id, campaign)
);
