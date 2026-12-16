-- The interview link is emailed from the console. The application points at the last email, so the page can say whether it went out.
ALTER TABLE applications ADD COLUMN IF NOT EXISTS interview_sends integer NOT NULL DEFAULT 0;
ALTER TABLE applications ADD COLUMN IF NOT EXISTS interview_message_id bigint REFERENCES messages(id) ON DELETE SET NULL;
