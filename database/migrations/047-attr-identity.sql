-- Visitor to person links (R-14 to R-16). No visitors table: a vid proves itself with its mac and clicks.cookie_id records first use.
CREATE TABLE IF NOT EXISTS attr_identity_links (
  id bigserial PRIMARY KEY,
  vid text NOT NULL CHECK (vid ~ '^[A-Za-z0-9_-]{43}$'),
  contact_id bigint REFERENCES contacts(id),
  creator_id bigint REFERENCES creators(id),
  source text NOT NULL CHECK (source IN ('signup','checkout','login','ghl_hook','ghl_sync','backfill')),
  first_seen_at timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  CHECK ((contact_id IS NULL) <> (creator_id IS NULL) OR contact_id IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS attr_identity_person ON attr_identity_links(vid, contact_id) WHERE contact_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS attr_identity_creator ON attr_identity_links(vid, creator_id) WHERE creator_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_identity_contact ON attr_identity_links(contact_id) WHERE contact_id IS NOT NULL;
-- Stripe customers linked to a lead by a reference match (R-40 order 2). Inert until phase G.
CREATE TABLE IF NOT EXISTS attr_stripe_customers (
  stripe_customer_id text PRIMARY KEY CHECK (stripe_customer_id ~ '^cus_'),
  contact_id bigint REFERENCES contacts(id),
  lead_id bigint,
  linked_at timestamptz NOT NULL,
  source text NOT NULL CHECK (length(source) <= 40)
);
-- down: DROP TABLE attr_stripe_customers, attr_identity_links
