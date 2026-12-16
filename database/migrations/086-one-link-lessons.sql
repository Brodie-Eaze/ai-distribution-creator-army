-- Creators have one link, chosen by the team. Two starter lessons told them to make more. Only the exact starter wording changes.
UPDATE hub_items SET body = replace(body,
    E'## Tracking links\n\nIn **Results**, choose **Make a tracking link** to make a separate link for each platform or post. Use one per post so you can see which posts bring people in.',
    E'## One link\n\nYou have one link. Use it everywhere. **Results** shows its clicks and sign-ups.')
  WHERE kind = 'lesson' AND body LIKE '%choose **Make a tracking link** to make a separate link%';
UPDATE hub_items SET title = 'Seeing what works',
    body = E'## After you post\n\n1. Use your one link in every post and in your bio.\n2. Wait a few days.\n3. Open **Results** to see the clicks and sign-ups for each day.\n\nLook at what you posted on your best days. Do more of that.'
  WHERE kind = 'lesson' AND title = 'Using tracking links per post'
    AND body = E'## Set it up\n\n1. Open **Results** and choose **Make a tracking link**.\n2. Add a label such as "TikTok bio" or "Reel 3 December" and choose the platform.\n3. Copy that link into the post.\n\nAfter a few days, the Tracking links list in **Results** shows which posts bring in clicks and sign-ups. Do more of what works.';
