-- Kit pieces and lessons written in the console before the wording rule still said "seat" or "sale" (found on live and demo, 14 Dec 2026).
-- Each phrase is replaced where it stands, so the rest of the owner's text is kept; a second run changes nothing.
UPDATE hub_items SET title = replace(title, 'save your seat', 'save your spot'), body = replace(body, 'save your seat', 'save your spot') WHERE (title || body) LIKE '%save your seat%';
UPDATE hub_items SET title = replace(title, 'Save your seat', 'Save your spot'), body = replace(body, 'Save your seat', 'Save your spot') WHERE (title || body) LIKE '%Save your seat%';
UPDATE hub_items SET title = replace(title, 'save a seat', 'save a spot'), body = replace(body, 'save a seat', 'save a spot') WHERE (title || body) LIKE '%save a seat%';
UPDATE hub_items SET title = replace(title, 'Save a seat', 'Save a spot'), body = replace(body, 'Save a seat', 'Save a spot') WHERE (title || body) LIKE '%Save a seat%';
UPDATE hub_items SET title = replace(title, 'the free seat', 'the free spot'), body = replace(body, 'the free seat', 'the free spot') WHERE (title || body) LIKE '%the free seat%';
UPDATE hub_items SET title = replace(title, 'a free seat', 'a free spot'), body = replace(body, 'a free seat', 'a free spot') WHERE (title || body) LIKE '%a free seat%';
UPDATE hub_items SET body = replace(body, ' days after the sale', ' days after they join') WHERE body LIKE '% days after the sale%';
