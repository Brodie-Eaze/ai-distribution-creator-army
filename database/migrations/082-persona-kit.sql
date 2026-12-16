-- The persona kit: who a creator is to their audience, and what the team chose for them. Nothing shows to the creator until shared_at is set.
-- live=false is a suggestion the team has not shared yet. No names or contact details belong here; erasing a creator deletes both tables' rows.
CREATE TABLE IF NOT EXISTS creator_kits (
  creator_id bigint PRIMARY KEY REFERENCES creators(id) ON DELETE CASCADE, persona text NOT NULL CHECK (length(persona) BETWEEN 1 AND 80),
  intro text NOT NULL DEFAULT '' CHECK (length(intro) <= 600), shared_at timestamptz, updated_at timestamptz NOT NULL DEFAULT now(), updated_by text
);
CREATE TABLE IF NOT EXISTS creator_kit_items (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('idea','message','guideline','piece')), title text NOT NULL DEFAULT '' CHECK (length(title) <= 140), body text NOT NULL DEFAULT '' CHECK (length(body) <= 4000),
  format text NOT NULL DEFAULT '' CHECK (length(format) <= 60), platform text CHECK (platform IN ('tiktok','instagram','youtube','x','facebook')),
  hub_item_id bigint REFERENCES hub_items(id), live boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), removed_at timestamptz,
  CHECK ((kind = 'piece') = (hub_item_id IS NOT NULL)), CHECK (kind = 'piece' OR (title <> '' AND body <> ''))
);
CREATE INDEX IF NOT EXISTS creator_kit_items_creator ON creator_kit_items(creator_id, id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS creator_kit_items_piece ON creator_kit_items(creator_id, hub_item_id) WHERE removed_at IS NULL AND hub_item_id IS NOT NULL;
