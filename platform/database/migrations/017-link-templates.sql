-- Workshop link templates and per-partner overrides (research/custom-values-spec.md 3.2 to 3.4, 7.2).
-- No row per partner link: the set is every active template times every active creator.
CREATE TABLE IF NOT EXISTS link_templates (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),  -- frozen
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  workshop_type_id bigint NOT NULL REFERENCES workshop_types(id),
  destination text NOT NULL CHECK (destination IN ('app','url')),
  destination_url text CHECK (destination_url ~ '^https://[^\s{}]+$' AND length(destination_url) <= 500),
  params jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(params) = 'array' AND jsonb_array_length(params) <= 30),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((destination = 'url') = (destination_url IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS link_templates_type ON link_templates(workshop_type_id) WHERE status = 'active';

CREATE TABLE IF NOT EXISTS link_overrides (
  template_id bigint NOT NULL REFERENCES link_templates(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  params jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(params) = 'array' AND jsonb_array_length(params) <= 30),
  disabled boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (template_id, creator_id)
);

ALTER TABLE clicks ADD COLUMN IF NOT EXISTS link_template_id bigint REFERENCES link_templates(id);
CREATE INDEX IF NOT EXISTS clicks_template ON clicks(link_template_id, ts) WHERE link_template_id IS NOT NULL;

-- Funnels can sit in a workshop type context (only if V2 packet 2 has shipped).
DO $$ BEGIN
  IF to_regclass('funnels') IS NOT NULL THEN
    ALTER TABLE funnels ADD COLUMN IF NOT EXISTS workshop_type_id bigint REFERENCES workshop_types(id);
  END IF;
END $$;
