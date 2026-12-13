-- HTML landing pages (research/html-pages-spec.md). An html page is a funnel step with format 'html'.
DO $$ BEGIN
  IF to_regclass('funnel_steps') IS NULL OR to_regclass('workshop_types') IS NULL THEN
    RAISE EXCEPTION '019-html-pages needs 014-funnels and 016-custom-values';
  END IF;
END $$;

ALTER TABLE funnel_steps ADD COLUMN IF NOT EXISTS format text NOT NULL DEFAULT 'blocks' CHECK (format IN ('blocks','html'));
ALTER TABLE funnel_steps ADD COLUMN IF NOT EXISTS form_mode text CHECK (form_mode IN ('marked','first','off'));
ALTER TABLE funnel_steps ADD CONSTRAINT funnel_steps_form_mode CHECK ((format = 'html') = (form_mode IS NOT NULL));

ALTER TABLE funnel_variants ADD COLUMN IF NOT EXISTS paused_at timestamptz;

-- Content addressed asset bytes, shared across versions.
CREATE TABLE IF NOT EXISTS html_assets (
  sha256 text PRIMARY KEY CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  bytes bytea NOT NULL,
  size int NOT NULL CHECK (size >= 0),
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Every save is a row. Never updated, never capped.
CREATE TABLE IF NOT EXISTS html_versions (
  id bigserial PRIMARY KEY,
  variant_id bigint NOT NULL REFERENCES funnel_variants(id),
  public_key text NOT NULL UNIQUE CHECK (public_key ~ '^[\w-]{43}$'),
  html text NOT NULL,
  html_sha256 text NOT NULL CHECK (html_sha256 ~ '^[0-9a-f]{64}$'),
  consent_text text CHECK (length(consent_text) <= 1000),
  source text NOT NULL CHECK (source IN ('paste','file','zip','api','restore','duplicate')),
  restored_from bigint REFERENCES html_versions(id),
  warnings jsonb NOT NULL DEFAULT '[]',
  actor text NOT NULL CHECK (length(actor) BETWEEN 1 AND 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((source = 'restore') = (restored_from IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS html_versions_variant ON html_versions(variant_id, id DESC);
-- Versions are history: refuse UPDATE at the database too (spec 4.1).
CREATE OR REPLACE FUNCTION html_versions_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'html_versions rows are never updated'; END $$;
DROP TRIGGER IF EXISTS html_versions_frozen ON html_versions;
CREATE TRIGGER html_versions_frozen BEFORE UPDATE ON html_versions FOR EACH ROW EXECUTE FUNCTION html_versions_frozen();

CREATE TABLE IF NOT EXISTS html_version_files (
  version_id bigint NOT NULL REFERENCES html_versions(id),
  path text NOT NULL CHECK (length(path) BETWEEN 1 AND 200 AND path !~ '(^/|\\|(^|/)\.\.?(/|$))'),
  sha256 text NOT NULL REFERENCES html_assets(sha256),
  content_type text NOT NULL,
  PRIMARY KEY (version_id, path)
);

ALTER TABLE funnel_variants ADD COLUMN IF NOT EXISTS html_version_id bigint REFERENCES html_versions(id);

-- Scroll depth and click beacons. No PII: targets are data-track labels, link origin plus path, or a button name.
CREATE TABLE IF NOT EXISTS page_events (
  id bigserial PRIMARY KEY,
  view_id bigint NOT NULL REFERENCES funnel_views(id),
  kind text NOT NULL CHECK (kind IN ('scroll','click')),
  depth smallint CHECK (depth IN (25,50,75,100)),
  target text CHECK (length(target) <= 300),
  ts timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'scroll') = (depth IS NOT NULL)),
  CHECK ((kind = 'click') = (target IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS page_events_scroll ON page_events(view_id, depth) WHERE kind = 'scroll';
CREATE INDEX IF NOT EXISTS page_events_view ON page_events(view_id);

-- Owner settings live in platform_settings, whose key list is a CHECK. Widen it with the six page keys, keeping
-- whatever keys earlier migrations allowed, so this file never drops another packet's key.
DO $$ DECLARE keys text[]; BEGIN
  SELECT array_agg(DISTINCT k ORDER BY k) INTO keys FROM (
    SELECT (regexp_matches(pg_get_constraintdef(oid), '''([a-z0-9_]+)''', 'g'))[1] AS k FROM pg_constraint
      WHERE conrelid = 'platform_settings'::regclass AND conname = 'platform_settings_key_check'
    UNION SELECT unnest(ARRAY['pages_html_max_bytes','pages_zip_max_bytes','pages_zip_max_files','pages_zip_max_unzipped_bytes','pages_host','pages_same_origin'])) x;
  ALTER TABLE platform_settings DROP CONSTRAINT IF EXISTS platform_settings_key_check;
  EXECUTE format('ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (key = ANY (%L::text[]))', keys);
END $$;
