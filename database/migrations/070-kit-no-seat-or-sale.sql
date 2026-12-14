-- Kit pieces and lessons written in the console before the wording rule still said "seat" or "sale" (found on live and demo, 14 Dec 2026).
-- Each phrase is replaced where it stands as whole words (\m and \M), so "free seating" and "the sales team" are left alone and the rest
-- of the owner's text is kept; a second run changes nothing. title and body are NOT NULL.
UPDATE hub_items SET title = regexp_replace(title, '\msave your seat\M', 'save your spot', 'g'), body = regexp_replace(body, '\msave your seat\M', 'save your spot', 'g') WHERE title ~ '\msave your seat\M' OR body ~ '\msave your seat\M';
UPDATE hub_items SET title = regexp_replace(title, '\mSave your seat\M', 'Save your spot', 'g'), body = regexp_replace(body, '\mSave your seat\M', 'Save your spot', 'g') WHERE title ~ '\mSave your seat\M' OR body ~ '\mSave your seat\M';
UPDATE hub_items SET title = regexp_replace(title, '\msave a seat\M', 'save a spot', 'g'), body = regexp_replace(body, '\msave a seat\M', 'save a spot', 'g') WHERE title ~ '\msave a seat\M' OR body ~ '\msave a seat\M';
UPDATE hub_items SET title = regexp_replace(title, '\mSave a seat\M', 'Save a spot', 'g'), body = regexp_replace(body, '\mSave a seat\M', 'Save a spot', 'g') WHERE title ~ '\mSave a seat\M' OR body ~ '\mSave a seat\M';
UPDATE hub_items SET title = regexp_replace(title, '\mthe free seat\M', 'the free spot', 'g'), body = regexp_replace(body, '\mthe free seat\M', 'the free spot', 'g') WHERE title ~ '\mthe free seat\M' OR body ~ '\mthe free seat\M';
UPDATE hub_items SET title = regexp_replace(title, '\ma free seat\M', 'a free spot', 'g'), body = regexp_replace(body, '\ma free seat\M', 'a free spot', 'g') WHERE title ~ '\ma free seat\M' OR body ~ '\ma free seat\M';
UPDATE hub_items SET body = regexp_replace(body, '\mdays after the sale\M', 'days after they join', 'g') WHERE body ~ '\mdays after the sale\M';
