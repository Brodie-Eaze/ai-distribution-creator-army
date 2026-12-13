-- GHL parity (tracking): medium holds GHL's capture asset type ('form', 'survey', ...) instead of our fixed list,
-- a form touch may have no page url, touches carry the partner link template, and contacts get GHL's plain Contact Source.
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'touches'::regclass AND contype = 'c'
    AND (pg_get_constraintdef(oid) LIKE '%creator_link%' OR pg_get_constraintdef(oid) LIKE '%url IS NOT NULL%') LOOP
    EXECUTE format('ALTER TABLE touches DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
UPDATE touches SET medium = 'form' WHERE medium IN ('workshop_page', 'ghl_form');
ALTER TABLE touches ADD CONSTRAINT touches_medium_len CHECK (length(medium) BETWEEN 1 AND 100);
ALTER TABLE touches ADD CONSTRAINT touches_url_needed CHECK (kind IN ('manual', 'form') OR url IS NOT NULL);
ALTER TABLE touches ADD COLUMN IF NOT EXISTS link_template_id bigint REFERENCES link_templates(id);
ALTER TABLE contacts ADD COLUMN IF NOT EXISTS source text CHECK (length(source) <= 200);

-- GHL parity (events): workshop reschedule and cancel (Appointment Status), contact tag changes (contact_tag trigger),
-- message replies (stopOnResponse) and partner app install and uninstall (AppInstall, AppUninstall).
DO $$
DECLARE c record;
BEGIN
  FOR c IN SELECT conname FROM pg_constraint WHERE conrelid = 'events'::regclass AND contype = 'c' AND pg_get_constraintdef(oid) LIKE '%creator.approved%' LOOP
    EXECUTE format('ALTER TABLE events DROP CONSTRAINT %I', c.conname);
  END LOOP;
END $$;
ALTER TABLE events ADD CONSTRAINT events_type_known CHECK (type IN ('creator.approved','link.clicked','registration.created','attendance.recorded',
  'attendance.no_show','sale.created','commission.created','commission.reversed','commission.available','payout.requested','payout.paid',
  'inbound.received','workshop.rescheduled','workshop.cancelled','contact.tag_changed','message.replied','app.installed','app.uninstalled'));

-- Inbound webhooks (spec 4.2): GHL workflows, Zapier or any tool start a workflow here.
CREATE TABLE IF NOT EXISTS inbound_hooks (
  id bigserial PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
  key text NOT NULL UNIQUE CHECK (key ~ '^[\w-]{24,64}$'),
  secret_enc text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','paused','deleted')),
  last_ok_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS inbound_hook_seen (
  signature text PRIMARY KEY CHECK (signature ~ '^[a-f0-9]{64}$'),
  received_at timestamptz NOT NULL DEFAULT now()
);
