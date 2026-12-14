-- 064 stamps reversed_at from now on; commissions reversed before it get the settle time, else the commission time.
UPDATE commissions SET reversed_at = COALESCE(settled_at, ts) WHERE reversed_amount > 0 AND reversed_at IS NULL;
