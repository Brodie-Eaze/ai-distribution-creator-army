ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('zoom_register','zoom_report','ghl_sync','zoom_cancel_registrant','push_creative','push_creator'));
