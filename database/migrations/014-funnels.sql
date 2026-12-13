-- Funnels and landing pages (spec Packet 2.2). Funnel > ordered steps > variants (split test) > published versions.
-- Differences from the spec sketch: deleted steps release their slug and position (partial unique index, position NULL),
-- and the default funnel is a flag here, not a platform_settings key, so this file never rewrites that table's key list.
CREATE TABLE IF NOT EXISTS funnels (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  creators_can_link boolean NOT NULL DEFAULT false,
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS funnels_one_default ON funnels(is_default) WHERE is_default;

CREATE TABLE IF NOT EXISTS funnel_steps (
  id bigserial PRIMARY KEY,
  funnel_id bigint NOT NULL REFERENCES funnels(id),
  position int CHECK (position >= 0),
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,58}[a-z0-9])?$'),
  kind text NOT NULL CHECK (kind IN ('page','thank_you')),
  deleted_at timestamptz,
  CHECK ((deleted_at IS NULL) = (position IS NOT NULL)),
  UNIQUE (funnel_id, position)
);
CREATE UNIQUE INDEX IF NOT EXISTS funnel_steps_slug ON funnel_steps(funnel_id, slug) WHERE deleted_at IS NULL;

CREATE TABLE IF NOT EXISTS funnel_variants (
  id bigserial PRIMARY KEY,
  step_id bigint NOT NULL REFERENCES funnel_steps(id),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
  weight int NOT NULL DEFAULT 0 CHECK (weight BETWEEN 0 AND 100),
  draft jsonb NOT NULL DEFAULT '{"blocks":[]}',
  published_version_id bigint,
  archived_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS funnel_variants_step ON funnel_variants(step_id);

-- Every published version is kept (no cap).
CREATE TABLE IF NOT EXISTS funnel_versions (
  id bigserial PRIMARY KEY,
  variant_id bigint NOT NULL REFERENCES funnel_variants(id),
  content jsonb NOT NULL,
  published_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS funnel_versions_variant ON funnel_versions(variant_id, id DESC);
ALTER TABLE funnel_variants ADD CONSTRAINT funnel_variants_published FOREIGN KEY (published_version_id) REFERENCES funnel_versions(id);

CREATE TABLE IF NOT EXISTS funnel_views (
  id bigserial PRIMARY KEY,
  funnel_id bigint NOT NULL REFERENCES funnels(id),
  step_id bigint NOT NULL REFERENCES funnel_steps(id),
  variant_id bigint NOT NULL REFERENCES funnel_variants(id),
  cookie_id text NOT NULL CHECK (cookie_id ~ '^[\w-]{43}$'),
  creator_id bigint REFERENCES creators(id),
  link_id bigint REFERENCES creator_links(id),
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS funnel_views_variant ON funnel_views(variant_id, ts);
CREATE INDEX IF NOT EXISTS funnel_views_cookie ON funnel_views(cookie_id, ts DESC);

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS funnel_variant_id bigint REFERENCES funnel_variants(id);
CREATE INDEX IF NOT EXISTS registrations_funnel_variant ON registrations(funnel_variant_id) WHERE funnel_variant_id IS NOT NULL;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS funnel_id bigint REFERENCES funnels(id);
