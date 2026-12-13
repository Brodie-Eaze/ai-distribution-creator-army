-- One registrant leaves one session (workflow step remove_from_workshop): the registration.cancelled event and the
-- job that cancels the registrant in Zoom.
ALTER TABLE events DROP CONSTRAINT IF EXISTS events_type_known;
ALTER TABLE events ADD CONSTRAINT events_type_known CHECK (type IN ('creator.approved','link.clicked','registration.created','attendance.recorded',
  'attendance.no_show','sale.created','commission.created','commission.reversed','commission.available','payout.requested','payout.paid',
  'inbound.received','workshop.rescheduled','workshop.cancelled','contact.tag_changed','message.replied','app.installed','app.uninstalled',
  'registration.cancelled'));
ALTER TABLE jobs DROP CONSTRAINT IF EXISTS jobs_kind_check;
ALTER TABLE jobs ADD CONSTRAINT jobs_kind_check CHECK (kind IN ('zoom_register','zoom_report','ghl_sync','zoom_cancel_registrant'));
