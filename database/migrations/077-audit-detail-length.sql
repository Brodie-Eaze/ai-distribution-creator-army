-- An entry names every line a payout covered and every record a sale was judged by, so it has no fixed length. At 500 characters a payout of about 60 lines,
-- or a Stripe charge for a buyer with about 8 records, could not be saved at all. Text a person types is still cut to 500 where it is written.
ALTER TABLE admin_audit DROP CONSTRAINT IF EXISTS admin_audit_detail_check;
