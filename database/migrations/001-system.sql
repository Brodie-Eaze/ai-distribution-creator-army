CREATE TABLE IF NOT EXISTS applications (
  id bigserial PRIMARY KEY, email_hmac text NOT NULL, payload_enc text NOT NULL,
  ip_hmac text NOT NULL, status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS creators (
  id bigserial PRIMARY KEY, application_id bigint UNIQUE NOT NULL REFERENCES applications(id), code text UNIQUE NOT NULL,
  display_name text NOT NULL, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive')),
  dashboard_token_hash text UNIQUE NOT NULL, onboarding_token_hash text UNIQUE NOT NULL,
  agreement_accepted_at timestamptz, agreement_version text, agreement_ip_hmac text,
  checklist jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS clicks (
  id bigserial PRIMARY KEY, creator_id bigint NOT NULL REFERENCES creators(id), ts timestamptz NOT NULL DEFAULT now(),
  ip_hmac text NOT NULL, ua text NOT NULL, utm jsonb NOT NULL DEFAULT '{}', cookie_id text NOT NULL, email_hmac text
);
CREATE INDEX IF NOT EXISTS clicks_cookie ON clicks(cookie_id, ts DESC);
CREATE INDEX IF NOT EXISTS clicks_email ON clicks(email_hmac, ts DESC);
CREATE TABLE IF NOT EXISTS registrations (
  id bigserial PRIMARY KEY, creator_id bigint REFERENCES creators(id), email_hmac text NOT NULL,
  payload_enc text NOT NULL, ip_hmac text NOT NULL, cookie_id text, attributed_at timestamptz,
  ts timestamptz NOT NULL DEFAULT now(), attended_at timestamptz
);
CREATE INDEX IF NOT EXISTS registrations_email ON registrations(email_hmac, ts DESC);
CREATE INDEX IF NOT EXISTS registrations_cookie ON registrations(cookie_id, ts DESC);
CREATE TABLE IF NOT EXISTS payments (
  id bigserial PRIMARY KEY, stripe_charge_id text UNIQUE NOT NULL, stripe_payment_intent_id text,
  email_hmac text, gross bigint NOT NULL CHECK (gross >= 0), fee bigint NOT NULL CHECK (fee >= 0),
  net bigint NOT NULL CHECK (net >= 0), currency text NOT NULL, ts timestamptz NOT NULL,
  refunded_amount bigint NOT NULL DEFAULT 0 CHECK (refunded_amount >= 0 AND refunded_amount <= gross),
  fee_pending boolean NOT NULL DEFAULT false, product_unverified boolean NOT NULL DEFAULT false
);
CREATE TABLE IF NOT EXISTS commissions (
  id bigserial PRIMARY KEY, payment_id bigint UNIQUE NOT NULL REFERENCES payments(id), creator_id bigint NOT NULL REFERENCES creators(id),
  amount bigint NOT NULL CHECK (amount >= 0), reversed_amount bigint NOT NULL DEFAULT 0 CHECK (reversed_amount >= 0 AND reversed_amount <= amount),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','reversed','paid')), ts timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS commissions_creator ON commissions(creator_id, ts DESC);
CREATE TABLE IF NOT EXISTS stripe_events (id text PRIMARY KEY, type text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
