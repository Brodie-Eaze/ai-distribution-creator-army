-- no-transaction
-- Affiliate links (docs/affiliate-spec/SPEC.md 1.1, 1.4 to 1.8): vanity slugs, per-creator links with status and destination control,
-- device rules, counted and filtered clicks, referral codes, review holds on commissions, workshop display zones, template keys.
-- Additive and idempotent. Runs statement by statement outside a transaction so the click index can be built CONCURRENTLY, which means
-- a statement must never end a line inside a function body: bodies below are written on one line.

-- Adds values to a CHECK (col IN (...)) list without losing the ones already there, whoever added them.
CREATE OR REPLACE FUNCTION ca_extend_check(tbl regclass, cname text, vals text[]) RETURNS void LANGUAGE plpgsql AS $$ DECLARE def text; names text[]; BEGIN SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint WHERE conrelid = tbl AND conname = cname; IF def IS NULL THEN RAISE EXCEPTION 'constraint % on % not found', cname, tbl; END IF; SELECT array_agg(m[1]) INTO names FROM regexp_matches(def, '''([^'']+)''', 'g') AS m; names := ARRAY(SELECT DISTINCT unnest(names || vals) ORDER BY 1); EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', tbl, cname); EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I CHECK (%s IN (%s))', tbl, cname, split_part(substring(def FROM 'CHECK \(\(?\(?([a-z_]+)'), ' ', 1), (SELECT string_agg(quote_literal(n), ',') FROM unnest(names) n)); END $$;

-- 1.1 Vanity slugs. A retired slug keeps crediting the same creator and can never go to anyone else (the primary key keeps it).
CREATE TABLE IF NOT EXISTS creator_slugs (
  slug text PRIMARY KEY CHECK (slug ~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$' AND slug !~ '--'),
  creator_id bigint NOT NULL REFERENCES creators(id),
  source text NOT NULL CHECK (source IN ('auto','creator','owner')),
  created_at timestamptz NOT NULL DEFAULT now(),
  retired_at timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS creator_slugs_live ON creator_slugs(creator_id) WHERE retired_at IS NULL;
CREATE INDEX IF NOT EXISTS creator_slugs_creator ON creator_slugs(creator_id);
INSERT INTO creator_slugs(slug, creator_id, source) SELECT code, id, 'auto' FROM creators WHERE code ~ '^[a-z0-9](?:[a-z0-9-]{1,28}[a-z0-9])$' AND code !~ '--' ON CONFLICT DO NOTHING;

-- 1.4 Creator links.
ALTER TABLE link_templates ADD COLUMN IF NOT EXISTS create_for_every_creator boolean NOT NULL DEFAULT false;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS template_id bigint REFERENCES link_templates(id);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS is_default boolean NOT NULL DEFAULT false;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS sub_id text CHECK (sub_id ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','archived'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS status_reason text CHECK (length(status_reason) <= 200);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS destination_url text CHECK (destination_url ~ '^https://[^\s{}]+$' AND length(destination_url) <= 500);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS expires_at timestamptz;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS expired_url text CHECK (expired_url ~ '^https://[^\s{}]+$' AND length(expired_url) <= 500);
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS created_by text NOT NULL DEFAULT 'creator' CHECK (created_by IN ('system','creator','owner'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS health text CHECK (health IN ('ok','failing'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS health_checked_at timestamptz;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS health_failures int NOT NULL DEFAULT 0;
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
UPDATE creator_links SET status = 'archived' WHERE archived_at IS NOT NULL AND status <> 'archived';
CREATE UNIQUE INDEX IF NOT EXISTS creator_links_default ON creator_links(creator_id) WHERE is_default;
-- Rotation (9.4): the old campaign name keeps crediting the same link until it expires, then the link archives.
CREATE TABLE IF NOT EXISTS creator_link_aliases (
  creator_id bigint NOT NULL REFERENCES creators(id),
  campaign text NOT NULL CHECK (length(campaign) BETWEEN 1 AND 60),
  link_id bigint NOT NULL REFERENCES creator_links(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (creator_id, campaign)
);

-- 1.5 Device rules. First matching active rule wins: link rules, then template rules, then program rules.
CREATE TABLE IF NOT EXISTS link_rules (
  id bigserial PRIMARY KEY,
  scope text NOT NULL CHECK (scope IN ('program','template','link')),
  template_id bigint REFERENCES link_templates(id),
  link_id bigint REFERENCES creator_links(id),
  match_device text NOT NULL CHECK (match_device IN ('ios','android','desktop')),
  target_url text NOT NULL CHECK (target_url ~ '^https://[^\s{}]+$' AND length(target_url) <= 500),
  position int NOT NULL CHECK (position >= 0),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((scope = 'template') = (template_id IS NOT NULL)),
  CHECK ((scope = 'link') = (link_id IS NOT NULL))
);

-- 1.6 Clicks keep every request. counted says which ones credit anyone, filter_reason says why not.
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS link_id bigint REFERENCES creator_links(id);
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS sub_id text CHECK (sub_id ~ '^[A-Za-z0-9_-]{1,64}$');
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS slug text CHECK (length(slug) <= 30);
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS device text CHECK (device IN ('ios','android','desktop','other'));
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS counted boolean NOT NULL DEFAULT true;
ALTER TABLE clicks ADD COLUMN IF NOT EXISTS filter_reason text CHECK (filter_reason IN ('bot','prefetch','repeat','self','link_paused','link_archived','link_expired','creator_paused','agreement_missing'));
ALTER TABLE clicks DROP CONSTRAINT IF EXISTS clicks_counted_reason;
ALTER TABLE clicks ADD CONSTRAINT clicks_counted_reason CHECK (counted = (filter_reason IS NULL)) NOT VALID;
ALTER TABLE clicks VALIDATE CONSTRAINT clicks_counted_reason;
CREATE INDEX CONCURRENTLY IF NOT EXISTS clicks_repeat ON clicks(creator_id, ip_hmac, ts DESC) WHERE counted;
CREATE INDEX CONCURRENTLY IF NOT EXISTS clicks_link ON clicks(link_id, ts DESC) WHERE link_id IS NOT NULL;
-- Every number the app shows counts clicks through this view, so a filtered click can never leak into a total.
CREATE OR REPLACE VIEW counted_clicks AS SELECT * FROM clicks WHERE counted;

-- A typed or prefilled creator code is a touch of its own.
SELECT ca_extend_check('touches', 'touches_kind_check', ARRAY['code']);
ALTER TABLE touches ADD COLUMN IF NOT EXISTS sub_id text CHECK (sub_id ~ '^[A-Za-z0-9_-]{1,64}$');
SELECT ca_extend_check('payments', 'payments_touch_method_check', ARRAY['code']);

ALTER TABLE registrations ADD COLUMN IF NOT EXISTS referral_code text CHECK (referral_code ~ '^[a-z0-9-]{3,30}$');
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS attribution_method text CHECK (attribution_method IN ('click_param','cookie','code','email','manual'));
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT '{}' CHECK (flags <@ ARRAY['self_referral','disposable_email','same_ip_as_creator','code_cookie_conflict']::text[]);

ALTER TABLE commissions ADD COLUMN IF NOT EXISTS payable_at timestamptz;
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS review_status text NOT NULL DEFAULT 'clear' CHECK (review_status IN ('clear','held','approved','voided'));
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS review_reason text CHECK (length(review_reason) <= 200);
ALTER TABLE commissions ADD COLUMN IF NOT EXISTS flags text[] NOT NULL DEFAULT '{}' CHECK (flags <@ ARRAY['self_referral','disposable_email','same_ip_as_creator','code_cookie_conflict','creator_paused']::text[]);
UPDATE commissions SET payable_at = ts + interval '14 days' WHERE payable_at IS NULL;
-- The payable date follows the payment time if that is ever corrected (the hold is 14 days, COMMISSION_HOLD_DAYS in backend/lib/rules.js).
CREATE OR REPLACE FUNCTION ca_sync_payable_at() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN UPDATE commissions SET payable_at = NEW.ts + interval '14 days' WHERE payment_id = NEW.id AND status <> 'clawback_owed' AND payable_at IS DISTINCT FROM NEW.ts + interval '14 days'; RETURN NEW; END $$;
DROP TRIGGER IF EXISTS payments_payable_at ON payments;
CREATE TRIGGER payments_payable_at AFTER UPDATE OF ts ON payments FOR EACH ROW WHEN (OLD.ts IS DISTINCT FROM NEW.ts) EXECUTE FUNCTION ca_sync_payable_at();
-- Sign-ups a creator may be shown: their own sign-up through their own link is recorded and flagged but never counted for them (7.4).
CREATE OR REPLACE VIEW counted_registrations AS SELECT * FROM registrations WHERE NOT ('self_referral' = ANY(flags));

-- 1.2 (pause only): links stop crediting, the portal stays open, pending commission is untouched. Separate from status 'inactive'.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS paused_at timestamptz;
ALTER TABLE creators ADD COLUMN IF NOT EXISTS pause_reason text CHECK (length(pause_reason) <= 200);

-- 1.7 Workshops.
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS ics_sequence int NOT NULL DEFAULT 0 CHECK (ics_sequence >= 0);
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS display_zones text[] NOT NULL DEFAULT '{}' CHECK (cardinality(display_zones) <= 4);
ALTER TABLE workshops ADD COLUMN IF NOT EXISTS change_notice_template_id bigint REFERENCES message_templates(id);
-- Owner alerts that do not come from a workflow run (Zoom time changed outside the app, failing link destination).
ALTER TABLE owner_alerts ALTER COLUMN run_id DROP NOT NULL;

-- 1.8 Templates and change history.
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS system_key text CHECK (system_key ~ '^[a-z0-9_.]{3,60}$');
CREATE UNIQUE INDEX IF NOT EXISTS message_templates_system_key ON message_templates(system_key) WHERE system_key IS NOT NULL AND deleted_at IS NULL;
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS locked boolean NOT NULL DEFAULT false;
ALTER TABLE message_templates ADD COLUMN IF NOT EXISTS enabled boolean NOT NULL DEFAULT true;
ALTER TABLE message_templates DROP CONSTRAINT IF EXISTS message_templates_locked_enabled;
ALTER TABLE message_templates ADD CONSTRAINT message_templates_locked_enabled CHECK (NOT locked OR enabled) NOT VALID;
ALTER TABLE message_templates VALIDATE CONSTRAINT message_templates_locked_enabled;
SELECT ca_extend_check('config_changes', 'config_changes_entity_check', ARRAY['creator_link','link_rule','creator_slug','workshop','agreement_version','link_bulk','link_setting','ghl_checklist','commission_review','creator_pause']);
SELECT ca_extend_check('events', 'events_type_known', ARRAY['link.created','link.updated','commission.updated']);

-- Owner settings for links live in platform_settings, whose key list is a CHECK (same widening as 032). Idempotent: skipped once links_ keys are allowed.
DO $$ DECLARE old_check text; BEGIN SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint WHERE conrelid = 'platform_settings'::regclass AND conname = 'platform_settings_key_check'; IF old_check IS NOT NULL AND position('links' IN old_check) = 0 THEN ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check; EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' || substring(old_check FROM 8 FOR length(old_check) - 8) || ' OR key LIKE ' || quote_literal('links\_%') || ')'; END IF; END $$;
