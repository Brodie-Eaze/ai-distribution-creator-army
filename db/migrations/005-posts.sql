CREATE TABLE creator_posts (id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id), item_id bigint REFERENCES hub_items(id), platform text NOT NULL, posted_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX creator_posts_creator ON creator_posts(creator_id, posted_at);
CREATE INDEX creator_posts_item ON creator_posts(item_id);
