-- The clicks that can credit a sign-up: every counted one, plus a visit that was only not counted because someone with the same network and
-- browser had just clicked (a person of their own, with their own visitor id). A refresh by a browser that has a counted click is left out,
-- so its sign-up still belongs to the link it clicked first. Click totals keep reading counted_clicks.
CREATE OR REPLACE VIEW credit_clicks AS SELECT * FROM clicks k WHERE counted OR (filter_reason='repeat' AND NOT EXISTS
  (SELECT 1 FROM clicks c WHERE c.cookie_id=k.cookie_id AND c.creator_id=k.creator_id AND c.counted AND c.ts<=k.ts));
-- shared_click: the sign-up came with a click id from a page address that had already signed someone else up, so it was held for the owner.
-- click_unclear: the browser's own signed id clicked one creator last while its cookie still named another, so which came last is not known.
ALTER TABLE registrations DROP CONSTRAINT IF EXISTS registrations_flags_check;
ALTER TABLE registrations ADD CONSTRAINT registrations_flags_check CHECK (flags <@ ARRAY['self_referral','disposable_email','same_ip_as_creator','code_cookie_conflict','shared_click','click_unclear']::text[]) NOT VALID;
-- own_visit: cookie_id came from the browser's own signed cookie, so that browser is this person's. False when it only came from a page address or
-- form: that names the click to credit, never who the browser belongs to (DESIGN R-12, T-B4).
ALTER TABLE registrations ADD COLUMN IF NOT EXISTS own_visit boolean NOT NULL DEFAULT true;
