-- Custom values, custom fields and workshop types (research/custom-values-spec.md 1, 2, 3.1, 6, 7.1).
-- Needs workshops (012-workshops) and contacts (010-platform-foundations); refuses to run without them.
DO $$ BEGIN
  IF to_regclass('workshops') IS NULL OR to_regclass('contacts') IS NULL THEN
    RAISE EXCEPTION '016-custom-values needs workshops (V2 packet 1) and contacts (V2 packet 0)';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS workshop_types (
  id bigserial PRIMARY KEY,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$'),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  display_locale text CHECK (length(display_locale) BETWEEN 2 AND 35),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','archived')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS workshop_type_id bigint REFERENCES workshop_types(id);
CREATE INDEX IF NOT EXISTS workshops_type_next ON workshops(workshop_type_id, starts_at) WHERE status = 'scheduled';

-- One level of folders, for custom values (per scope) and custom fields (per model).
CREATE TABLE IF NOT EXISTS folders (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('custom_values','custom_fields')),
  workshop_type_id bigint REFERENCES workshop_types(id),
  model text CHECK (model IN ('contact','registration')),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  position int NOT NULL CHECK (position >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((kind = 'custom_fields') = (model IS NOT NULL)),
  CHECK (kind = 'custom_values' OR workshop_type_id IS NULL)
);

CREATE TABLE IF NOT EXISTS custom_values (
  id bigserial PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('global','workshop_type')),
  workshop_type_id bigint REFERENCES workshop_types(id),
  key text NOT NULL CHECK (key ~ '^[a-z0-9_]{1,60}$'),             -- frozen: code never updates key
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  value text NOT NULL DEFAULT '' CHECK (length(value) <= 5000),
  folder_id bigint REFERENCES folders(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'workshop_type') = (workshop_type_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_values_key ON custom_values(COALESCE(workshop_type_id, 0), key);

CREATE TABLE IF NOT EXISTS custom_fields (
  id bigserial PRIMARY KEY,
  model text NOT NULL CHECK (model IN ('contact','registration')),  -- fixed after create
  key text NOT NULL CHECK (key ~ '^[a-z0-9_]{1,60}$'),             -- merge tag {{<model>.<key>}}, frozen
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  data_type text NOT NULL CHECK (data_type IN ('TEXT','LARGE_TEXT','NUMERICAL','FLOAT','MONETORY','PHONE','EMAIL',
    'SINGLE_OPTIONS','MULTIPLE_OPTIONS','RADIO','CHECKBOX','DATE','DATE_TIME','URL')),
  placeholder text NOT NULL DEFAULT '' CHECK (length(placeholder) <= 120),
  options text[] NOT NULL DEFAULT '{}' CHECK (cardinality(options) <= 100),
  query_key text NOT NULL CHECK (query_key ~ '^[A-Za-z0-9_.-]{1,60}$'),
  -- Set on the first stored value; query_key is editable only while false (spec 2.2). Avoids decrypting every row to ask.
  query_key_locked boolean NOT NULL DEFAULT false,
  capture boolean NOT NULL DEFAULT false,
  folder_id bigint REFERENCES folders(id),
  position int NOT NULL CHECK (position >= 0),
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (model, key),
  CHECK (data_type IN ('SINGLE_OPTIONS','MULTIPLE_OPTIONS','RADIO','CHECKBOX') OR cardinality(options) = 0)
);
CREATE UNIQUE INDEX IF NOT EXISTS custom_fields_query_key ON custom_fields(model, query_key) WHERE deleted_at IS NULL;

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS custom_fields_enc text;
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS custom_fields_enc text;

-- Before and after for every owner config change. GHL keeps no history (CV 7).
CREATE TABLE IF NOT EXISTS config_changes (
  id bigserial PRIMARY KEY,
  entity text NOT NULL CHECK (entity IN ('custom_value','folder','custom_field','workshop_type','link_template','link_override')),
  entity_id bigint NOT NULL,
  ref text NOT NULL CHECK (length(ref) <= 200),                     -- key, slug or partner code, never PII
  before jsonb,
  after jsonb,
  affected_links int CHECK (affected_links >= 0),
  actor text NOT NULL CHECK (length(actor) <= 80),
  ts timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS config_changes_entity ON config_changes(entity, entity_id, ts DESC);
