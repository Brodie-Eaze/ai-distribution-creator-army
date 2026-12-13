import { kitChip, kitImage, layout } from '../src/components/kit';
import type { KitItem } from '../src/lib/types';

const k = (id: string, o: Partial<KitItem> = {}) => ({ id, platform: 'instagram', type: 'reel', title: id, body: '', image_url: null, copy_text: '', char_count: 0, char_limit: 0, over_limit: false, posted_count: 0, ...o }) as KitItem;

test('layout follows the server order, two to a row, banners full width', () => {
  const cells = layout([k('1', { banner: true }), k('2'), k('3'), k('4', { banner: true }), k('5'), k('6'), k('7')], true);
  expect(cells.map((c) => (c.kind === 'banner' ? 'B' + c.item.id : c.items.map((i) => i.id).join('')))).toEqual(['B1', '23', 'B4', '56', '7']);
});
test('a lone tile before a banner keeps its own row', () => {
  const cells = layout([k('1'), k('2', { banner: true }), k('3')], true);
  expect(cells.map((c) => c.kind)).toEqual(['row', 'banner', 'row']);
});
test('banners become plain tiles on a platform filter', () => {
  const cells = layout([k('1', { banner: true }), k('2')], false);
  expect(cells).toHaveLength(1);
  expect(cells[0].kind).toBe('row');
});
test('picture is the file for images and the poster for video', () => {
  expect(kitImage({ media_kind: 'image', media_url: 'a.jpg', image_url: 'p.jpg' })).toBe('a.jpg');
  expect(kitImage({ media_kind: 'video', media_url: 'a.mp4', image_url: 'p.jpg' })).toBe('p.jpg');
  expect(kitImage({ media_kind: 'video', media_url: 'a.mp4', image_url: null })).toBeNull();
});
test('chip words come from the piece', () => {
  expect(kitChip({ type: 'reel', platform: 'tiktok' })).toBe('Reel · TikTok');
  expect(kitChip({ type: 'story', platform: 'any' })).toBe('Story');
  expect(kitChip({ type: 'reel', platform: 'tiktok' }, false)).toBe('Reel');
});
