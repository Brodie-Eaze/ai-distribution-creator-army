-- Console redesign. The content kit becomes an ordered gallery with banners, and creators can have a profile photo.
-- visible to creators is the existing hub_items.published, so only the order and the banner flag are new.
-- kit_position stays NULL on items nobody has placed yet; those keep the old section order, after the placed ones.
ALTER TABLE hub_items ADD COLUMN IF NOT EXISTS banner boolean NOT NULL DEFAULT false;
ALTER TABLE hub_items ADD COLUMN IF NOT EXISTS kit_position int;
CREATE INDEX IF NOT EXISTS hub_items_kit_order ON hub_items(kit_position, id) WHERE kind = 'content' AND deleted_at IS NULL;
-- Owner uploaded photo, a content-hash path under /media. Only creators have photos; guests and new partners never do.
ALTER TABLE creators ADD COLUMN IF NOT EXISTS photo_url text NOT NULL DEFAULT '';
ALTER TABLE creators DROP CONSTRAINT IF EXISTS creators_photo_url_check;
ALTER TABLE creators ADD CONSTRAINT creators_photo_url_check CHECK (photo_url = '' OR photo_url ~ '^/media/[a-f0-9]{40}\.(png|jpg|webp)$');
