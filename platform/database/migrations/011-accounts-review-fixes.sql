-- Accounts hub review fixes.
-- An agent token can activate an account, so activated_by records 'mcp' as well.
ALTER TABLE content_accounts DROP CONSTRAINT IF EXISTS content_accounts_verified_by_check;
ALTER TABLE content_accounts DROP CONSTRAINT IF EXISTS content_accounts_activated_by_check;
ALTER TABLE content_accounts ADD CONSTRAINT content_accounts_activated_by_check CHECK (activated_by IN ('owner','connector','mcp'));

-- Who a found post belongs to. Links with a handle (TikTok, X) are confirmed by the handle. Links without one
-- (Instagram, YouTube, Facebook) stay unconfirmed until the connector names the author or the owner confirms it.
-- disputed_at: another account claimed the same post while it was unconfirmed.
ALTER TABLE content_account_posts ADD COLUMN owner_confirmed_at timestamptz;
ALTER TABLE content_account_posts ADD COLUMN disputed_at timestamptz;
UPDATE content_account_posts SET owner_confirmed_at = first_seen_at WHERE post_key LIKE 'tiktok:%' OR post_key LIKE 'x:%';

-- A voided count can lower what a post earned after it was paid, so a post may owe back more than once.
-- At most one open clawback per post; settled ones stay for the record.
DROP INDEX IF EXISTS content_earnings_one_clawback;
CREATE UNIQUE INDEX IF NOT EXISTS content_earnings_one_open_clawback ON content_earnings(submission_id) WHERE status = 'clawback_owed' AND settled_at IS NULL;
