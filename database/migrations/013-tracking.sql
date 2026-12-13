-- Packet 3 tracking (spec 3.2, numbered 013 for this build). Every tracked visit is a touch; contacts,
-- registrations and payments point at their first and last touch. Touches are reporting only: commissions never read them.
-- funnel_view_id has no foreign key: funnel_views belongs to the funnels packet, which may land after this file.
-- 'manual' is ours: an owner credit on a sale with no link or email touch (GHL calls hand entries 'CRM UI').
CREATE TABLE IF NOT EXISTS touches (
  id bigserial PRIMARY KEY,
  cookie_id text CHECK (cookie_id ~ '^[\w-]{43}$'),
  contact_id bigint REFERENCES contacts(id),
  kind text NOT NULL CHECK (kind IN ('link','funnel','form','ghl','manual')),
  creator_id bigint REFERENCES creators(id),
  link_id bigint REFERENCES creator_links(id),
  click_id bigint REFERENCES clicks(id),
  funnel_view_id bigint,
  payment_id bigint REFERENCES payments(id),
  medium text NOT NULL CHECK (medium IN ('creator_link','funnel','workshop_page','ghl_form','manual_credit')),
  medium_id text CHECK (length(medium_id) <= 100),
  url text CHECK (length(url) <= 2000),
  referrer text CHECK (length(referrer) <= 500),
  utm_source text CHECK (length(utm_source) <= 200),
  utm_medium text CHECK (length(utm_medium) <= 200),
  utm_campaign text CHECK (length(utm_campaign) <= 200),
  utm_content text CHECK (length(utm_content) <= 200),
  utm_term text CHECK (length(utm_term) <= 200),
  utm_matchtype text CHECK (length(utm_matchtype) <= 50),
  campaign_id text CHECK (length(campaign_id) <= 100),
  ad_group_id text CHECK (length(ad_group_id) <= 100),
  ad_id text CHECK (length(ad_id) <= 100),
  fbclid text CHECK (length(fbclid) <= 500),
  gclid text CHECK (length(gclid) <= 500),
  msclkid text CHECK (length(msclkid) <= 500),
  dclid text CHECK (length(dclid) <= 500),
  wbraid text CHECK (length(wbraid) <= 500),
  gbraid text CHECK (length(gbraid) <= 500),
  ctwa_clid text CHECK (length(ctwa_clid) <= 500),
  session_source text NOT NULL CHECK (session_source IN ('Paid Search','Paid Social','Direct Traffic',
    'Organic Search','Social Media','Referrals','Others','CRM UI','Third-Party')),
  ip_hmac text,
  ua text CHECK (length(ua) <= 500),
  ts timestamptz NOT NULL DEFAULT now(),
  CHECK (kind IN ('ghl','manual') OR cookie_id IS NOT NULL OR contact_id IS NOT NULL),
  CHECK (kind = 'manual' OR url IS NOT NULL)
);
CREATE INDEX IF NOT EXISTS touches_cookie ON touches(cookie_id, ts DESC);
CREATE INDEX IF NOT EXISTS touches_contact ON touches(contact_id, ts);
CREATE UNIQUE INDEX IF NOT EXISTS touches_click ON touches(click_id) WHERE click_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS touches_manual ON touches(payment_id) WHERE kind = 'manual';

ALTER TABLE contacts ADD COLUMN IF NOT EXISTS first_touch_id bigint REFERENCES touches(id);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS last_touch_id bigint REFERENCES touches(id);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS first_touch_id bigint REFERENCES touches(id);
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS last_touch_id bigint REFERENCES touches(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS first_touch_id bigint REFERENCES touches(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS last_touch_id bigint REFERENCES touches(id);
ALTER TABLE payments ADD COLUMN IF NOT EXISTS touch_method text CHECK (touch_method IN ('link','email','manual'));
ALTER TABLE creator_links ADD COLUMN IF NOT EXISTS utm_content text CHECK (length(utm_content) <= 60);
