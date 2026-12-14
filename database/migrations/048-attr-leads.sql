-- Leads and sign-ups (R-20 to R-36). One live lead per person; one sign-up per person and session.
CREATE TABLE IF NOT EXISTS attr_leads (
  id bigserial PRIMARY KEY,
  contact_id bigint NOT NULL REFERENCES contacts(id),
  creator_id bigint NOT NULL REFERENCES creators(id),
  state text NOT NULL CHECK (state IN ('provisional','locked','superseded','expired','rejected','void')),
  match_type text NOT NULL CHECK (match_type IN ('CLICK','CODE','PAGE','MANUAL','LEGACY')),
  click_id bigint REFERENCES clicks(id),
  click_at timestamptz,
  credited_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  terms_version int NOT NULL REFERENCES attr_terms(version),
  hold_reasons text[] NOT NULL DEFAULT '{}' CHECK (hold_reasons <@ ARRAY['unverified_code','page_only','self_referral','code_click_conflict']::text[]),
  flags text[] NOT NULL DEFAULT '{}',
  superseded_by bigint REFERENCES attr_leads(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (match_type <> 'CLICK' OR (click_id IS NOT NULL AND click_at IS NOT NULL)),
  CHECK (expires_at > credited_at)
);
CREATE UNIQUE INDEX IF NOT EXISTS attr_leads_one_live ON attr_leads(contact_id) WHERE state IN ('provisional','locked');
CREATE INDEX IF NOT EXISTS attr_leads_creator ON attr_leads(creator_id, credited_at);
CREATE INDEX IF NOT EXISTS attr_leads_contact ON attr_leads(contact_id, credited_at DESC);
CREATE INDEX IF NOT EXISTS attr_leads_click ON attr_leads(click_id) WHERE click_id IS NOT NULL;
CREATE TABLE IF NOT EXISTS attr_signups (
  id bigserial PRIMARY KEY,
  contact_id bigint NOT NULL REFERENCES contacts(id),
  session_key text NOT NULL CHECK (session_key ~ '^(w:[0-9]+|d:[0-9]+|none)$'),
  session_rule text NOT NULL CHECK (session_rule IN ('registered','next_scheduled','none')),
  workshop_id bigint REFERENCES workshops(id),
  registration_id bigint REFERENCES registrations(id),
  lead_id bigint REFERENCES attr_leads(id),
  source text NOT NULL CHECK (source IN ('app','funnel','page','ghl_hook','ghl_sync','manual','backfill')),
  vid text CHECK (vid ~ '^[A-Za-z0-9_-]{43}$'),
  click_ref_click_id bigint REFERENCES clicks(id),
  template_version int,
  signed_up_at timestamptz NOT NULL,
  outcome text CHECK (outcome IN ('attended','no_show')),
  outcome_at timestamptz,
  forgotten_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((session_rule = 'registered') = (workshop_id IS NOT NULL))
);
CREATE UNIQUE INDEX IF NOT EXISTS attr_signups_once ON attr_signups(contact_id, session_key) WHERE session_key <> 'none';
CREATE INDEX IF NOT EXISTS attr_signups_session ON attr_signups(session_key);
CREATE INDEX IF NOT EXISTS attr_signups_click_ref ON attr_signups(click_ref_click_id) WHERE click_ref_click_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_signups_lead ON attr_signups(lead_id);
CREATE INDEX IF NOT EXISTS attr_signups_registration ON attr_signups(registration_id) WHERE registration_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS attr_signups_contact ON attr_signups(contact_id, signed_up_at DESC);
-- Facts the engine could not place (attendance with no session, sales with no lead) wait here for the owner.
CREATE TABLE IF NOT EXISTS attr_unmatched (
  id bigserial PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('attendance','sale')),
  reason text NOT NULL CHECK (reason IN ('NO_SESSION','NO_LEAD','OUTSIDE_WINDOW')),
  ledger_id bigint REFERENCES attr_ledger(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by text CHECK (length(resolved_by) <= 80),
  resolution text CHECK (length(resolution) <= 300)
);
-- down: DROP TABLE attr_unmatched, attr_signups, attr_leads
