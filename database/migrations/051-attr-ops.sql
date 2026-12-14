-- Fraud rules, shadow diffs, reconcile runs and the mode switch (R-80 to R-82, sections 19 and 21). 050 is unused on purpose.
CREATE TABLE IF NOT EXISTS attr_fraud_rules (
  rule text PRIMARY KEY CHECK (rule ~ '^[a-z_]{1,40}$'),
  mode text NOT NULL CHECK (mode IN ('off','observe','hold')),
  threshold numeric,
  window_minutes int CHECK (window_minutes > 0),
  updated_by text NOT NULL CHECK (length(updated_by) <= 80),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- No threshold is invented: the owner sets them from observed data (OWNER-DECISIONS C7).
INSERT INTO attr_fraud_rules(rule,mode,updated_by) VALUES ('self_referral','hold','system'),('bot_prefetch','hold','system'),('code_velocity','observe','system'),
  ('multi_signup_same_click','observe','system'),('disposable_email','hold','system'),('same_ip_as_creator','hold','system'),
  ('fast_click_to_signup','observe','system'),('creator_cvr_outlier','observe','system') ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS attr_shadow_diffs (
  id bigserial PRIMARY KEY,
  entity text NOT NULL CHECK (entity IN ('registration','payment','session_count','creator_metric','screen')),
  entity_ref text NOT NULL CHECK (length(entity_ref) <= 80),
  legacy jsonb NOT NULL,
  engine jsonb NOT NULL,
  diff_kind text NOT NULL CHECK (length(diff_kind) <= 60),
  known_problem int CHECK (known_problem BETWEEN 1 AND 15),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolution text CHECK (length(resolution) <= 300),
  resolved_by text CHECK (length(resolved_by) <= 80),
  UNIQUE (entity, entity_ref, diff_kind)
);
CREATE INDEX IF NOT EXISTS attr_shadow_diffs_open ON attr_shadow_diffs(known_problem, diff_kind) WHERE resolved_at IS NULL;
CREATE TABLE IF NOT EXISTS attr_reconcile_runs (
  id bigserial PRIMARY KEY,
  started_at timestamptz NOT NULL,
  finished_at timestamptz,
  checks jsonb NOT NULL DEFAULT '{}',
  failures int NOT NULL DEFAULT 0
);
-- The mode switch (legacy | shadow | engine), the backfill instant T0, backfill completion, and the creator credit-state switch (R-95).
DO $$ DECLARE old_check text; BEGIN
  SELECT pg_get_constraintdef(oid) INTO old_check FROM pg_constraint
    WHERE conrelid='platform_settings'::regclass AND conname='platform_settings_key_check';
  IF old_check IS NOT NULL AND position('attribution_mode' IN old_check) = 0 THEN
    ALTER TABLE platform_settings DROP CONSTRAINT platform_settings_key_check;
    EXECUTE 'ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_key_check CHECK (' ||
      substring(old_check FROM 8 FOR length(old_check)-8) ||
      ' OR key IN (''attribution_mode'',''attribution_t0'',''attribution_backfill_done'',''creator_credit_states''))';
  END IF;
END $$;
ALTER TABLE platform_settings DROP CONSTRAINT IF EXISTS platform_settings_attribution_mode;
ALTER TABLE platform_settings ADD CONSTRAINT platform_settings_attribution_mode CHECK (key <> 'attribution_mode' OR value IN ('legacy','shadow','engine'));
-- No row is seeded: an absent attribution_mode means 'legacy', and platform settings stay empty until someone sets them.
-- down: DROP TABLE attr_reconcile_runs, attr_shadow_diffs, attr_fraud_rules; DELETE FROM platform_settings WHERE key LIKE 'attribution_%'
