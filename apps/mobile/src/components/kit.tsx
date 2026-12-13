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

export type Cell = { kind: 'banner'; item: KitItem } | { kind: 'row'; items: KitItem[] };

/**
 * Lays the server's list out in its own order. A banner takes a full row where it sits (only on All).
 * Everything else goes two to a row. A lone tile before a banner keeps its row.
 */
export function layout(items: KitItem[], banners: boolean): Cell[] {
  const out: Cell[] = [];
  let row: KitItem[] = [];
  const flush = () => { if (row.length) out.push({ kind: 'row', items: row }); row = []; };
  for (const item of items) {
    if (banners && item.banner) { flush(); out.push({ kind: 'banner', item }); continue; }
    row.push(item);
    if (row.length === 2) flush();
  }
  flush();
  return out;
}

