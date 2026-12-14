-- Creator copy (journey audit 14 Dec 2026, items 13, 14 and 18). The seeds only insert into an empty table, so live databases keep the old
-- seeded text. This rewrites only those exact seeded strings: an owner's own edit around them is kept, and a second run changes nothing.

-- Kit captions: no "seat" and no "sale" in creator copy.
UPDATE hub_items SET body = replace(body, E'Save a free seat here:', E'Save your free spot here:') WHERE kind = 'content' AND body LIKE '%Save a free seat here:%';
UPDATE hub_items SET body = replace(body, E'Seat link:', E'Save your spot:') WHERE kind = 'content' AND body LIKE '%Seat link:%';
UPDATE hub_items SET body = replace(body, E'Save your seat:', E'Save your spot:') WHERE kind = 'content' AND body LIKE '%Save your seat:%';
UPDATE hub_items SET body = replace(body, E'Save a free seat:', E'Save your free spot:') WHERE kind = 'content' AND body LIKE '%Save a free seat:%';
UPDATE hub_items SET body = replace(body, E'The partner talks to the business and makes the sale.', E'The partner talks to the business and closes the deal.')
  WHERE kind IN ('content', 'drop') AND body LIKE '%The partner talks to the business and makes the sale.%';
UPDATE hub_items SET body = replace(body, E'talk to the business and make the sale.', E'talk to the business and close the deal.') WHERE kind = 'drop' AND body LIKE '%talk to the business and make the sale.%';
-- Hooks: the seed's body is the title. Each column moves only while it still holds the exact seeded text, so an owner's edit is kept.
UPDATE hub_items SET body = E'I watched a team of AI agents book calls. Here is what that looked like'
  WHERE kind = 'content' AND body = E'I watched a team of AI agents book sales calls. Here is what that looked like';
UPDATE hub_items SET title = E'I watched a team of AI agents book calls. Here is what that looked like'
  WHERE kind = 'content' AND title = E'I watched a team of AI agents book sales calls. Here is what that looked like';
UPDATE hub_items SET body = E'The skill I use closing every day, I am now curious to use for myself'
  WHERE kind = 'content' AND body = E'The skill from my sales job I am now curious to use for myself';
UPDATE hub_items SET title = E'The skill I use closing every day, I am now curious to use for myself'
  WHERE kind = 'content' AND title = E'The skill from my sales job I am now curious to use for myself';

-- The seeded persona is a niche creators pick, so creators already on it move with it.
UPDATE hub_items SET section = E'Men 25 to 35 who close for a living' WHERE section = E'Men 25 to 35 in high-ticket sales';
UPDATE creators SET audience = E'Men 25 to 35 who close for a living' WHERE audience = E'Men 25 to 35 in high-ticket sales';

-- Lessons: the window comes from the terms in force (filled when shown), and the steps name the real pages.
UPDATE hub_items SET body = replace(replace(body,
    E'## The 90 days\n\nWhen someone clicks your link, sign-ups and payments from that person are credited to you for 90 days.',
    E'## The {{terms.window_days}} days\n\nWhen someone clicks your link, sign-ups and payments from that person are credited to you for {{terms.window_days}} days.'),
    E'In **Results** you can make a separate link for each platform or post.',
    E'In **Results**, choose **Make a tracking link** to make a separate link for each platform or post.')
  WHERE kind = 'lesson' AND (body LIKE E'%## The 90 days\n\nWhen someone clicks your link%' OR body LIKE '%In **Results** you can make a separate link%');
UPDATE hub_items SET body = replace(body,
    E'1. Open **Results**.\n2. Under Tracking links, add a label such as "TikTok bio" or "Reel 3 December" and choose the platform.\n3. Copy that link into the post.\n\nAfter a few days, the per-link table shows',
    E'1. Open **Results** and choose **Make a tracking link**.\n2. Add a label such as "TikTok bio" or "Reel 3 December" and choose the platform.\n3. Copy that link into the post.\n\nAfter a few days, the Tracking links list in **Results** shows')
  WHERE kind = 'lesson' AND body LIKE E'%1. Open **Results**.\n2. Under Tracking links%';
UPDATE hub_items SET body = replace(body, E'recorded in **Payouts**, where you can see', E'recorded in **Earnings**, where you can see')
  WHERE kind = 'lesson' AND body LIKE '%recorded in **Payouts**, where you can see%';

-- App inbox rows already written with the old commission line.
UPDATE mobile_notifications SET body = E'Someone you referred joined as a partner.' WHERE key = 'sale' AND body = E'A sale was credited to your link.';

-- A saved agreement draft still stating the window as a number: it now follows the terms like the rate and hold.
UPDATE agreement_drafts SET body = replace(replace(body,
    E'pays within 90 days of that click or entry. If more than one creator is involved, the last valid click within the 90 days wins.',
    E'pays within {{terms.window_days}} days of that click or entry. If more than one creator is involved, the last valid click within those {{terms.window_days}} days wins.'),
    E'enters your code and pays within 90 days.\n', E'enters your code and pays within {{terms.window_days}} days.\n')
  WHERE body LIKE '%within 90 days%';
