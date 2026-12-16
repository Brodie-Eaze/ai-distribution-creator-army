import type { KitItem } from '../lib/types';

export const PLATFORMS = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x', 'email', 'other'];
export const platformLabel = (p: string) =>
  ({ instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X', email: 'Email', other: 'Other', any: 'Any platform' })[p] ?? p;

/** The picture for a piece: the file itself for images, the poster for video. Null when the server has none. */
export const kitImage = (k: Pick<KitItem, 'media_kind' | 'media_url' | 'image_url'>) =>
  (k.media_kind === 'image' ? k.media_url : k.image_url) || (k.media_kind === 'video' ? null : k.media_url) || null;

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** "Reel \u00b7 Instagram". Every word is the server's. No made-up durations. */
export const kitChip = (k: Pick<KitItem, 'type' | 'platform'>, withPlatform = true) =>
  [cap(k.type), withPlatform && k.platform !== 'any' ? platformLabel(k.platform) : ''].filter(Boolean).join(' \u00b7 ');

/** The same split the desktop Content kit uses: video is a reel, everything else is an image. */
export const isReel = (k: Pick<KitItem, 'type' | 'media_kind'>) => k.media_kind === 'video' || k.type === 'reel';
export const SHOW = { all: 'All', reel: 'Reels', image: 'Images' } as const;
export type Show = keyof typeof SHOW;
export const shownAs = (items: KitItem[], s: Show) => items.filter((k) => s === 'all' || isReel(k) === (s === 'reel'));

/** Where a picture sits in a frame of another shape. A taller picture keeps near its top, where faces are. A wider one stays centred. */
export function cover(pic: { width: number; height: number }, box: { width: number; height: number }) {
  if (!pic.width || !pic.height || !box.width || !box.height) return null;
  const k = Math.max(box.width / pic.width, box.height / pic.height), width = pic.width * k, height = pic.height * k;
  return { width, height, left: (box.width - width) / 2, top: (box.height - height) * 0.22 };
}

/** What a screen reader hears on a cover, since the picture itself says nothing. */
export const kitLabel = (k: Pick<KitItem, 'title' | 'type' | 'platform' | 'posted_count'>) => `${k.title}. ${kitChip(k)}${k.posted_count ? '. You posted it' : ''}`;
/** What to offer next: pieces not posted yet come first, otherwise the team's own order. Whole rows of three, unless there are fewer. */
export const nextUp = (items: KitItem[], skip?: string) => {
  const list = items.filter((k) => !k.banner && k.id !== skip), n = Math.min(6, list.length);
  return [...list.filter((k) => !k.posted_count), ...list.filter((k) => k.posted_count)].slice(0, n < 3 ? n : n - (n % 3));
};
