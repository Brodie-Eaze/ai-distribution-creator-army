-- Creators see commission amounts, never the rate or how it is worked out (Brodie, 12 Dec 2026).
UPDATE hub_items SET body = replace(body,
  'You earn 5% of the cash AI Distribution collects, after payment fees, from people you referred who become partners.',
  'You earn commission when someone you referred becomes a partner.')
WHERE kind = 'lesson' AND body LIKE '%You earn 5% of the cash AI Distribution collects, after payment fees%';
