-- Phone pushes for new creatives: one job per published creative, one row per device it reached so a retry never repeats a push.
CREATE TABLE push_sends (
  job_key text NOT NULL, device_id bigint NOT NULL, sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (job_key, device_id)
);
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('zoom_register','zoom_report','ghl_sync','zoom_cancel_registrant','push_creative'));
