import { kitChip, kitImage, kitLabel, cover, nextUp, shownAs } from '../src/components/kit';
import type { KitItem } from '../src/lib/types';

const k = (id: string, o: Partial<KitItem> = {}) => ({ id, platform: 'instagram', type: 'reel', title: id, body: '', image_url: null, copy_text: '', char_count: 0, char_limit: 0, over_limit: false, posted_count: 0, ...o }) as KitItem;

test('All, Reels and Images split the way the desktop kit does, in the team\'s order', () => {
  const list = [k('1', { media_kind: 'video', type: 'script' }), k('2', { type: 'story' }), k('3'), k('4', { media_kind: 'image', type: 'post' })];
  expect(shownAs(list, 'all').map((x) => x.id)).toEqual(['1', '2', '3', '4']);
  expect(shownAs(list, 'reel').map((x) => x.id)).toEqual(['1', '3']);
  expect(shownAs(list, 'image').map((x) => x.id)).toEqual(['2', '4']);
});
test('a picture always fills its frame, and a tall one keeps near the top', () => {
  const box = { width: 350, height: 230 };
  for (const pic of [{ width: 576, height: 1024 }, { width: 1536, height: 864 }, { width: 100, height: 100 }]) {
    const c = cover(pic, box)!;
    expect(c.width).toBeGreaterThanOrEqual(box.width - 0.01); expect(c.height).toBeGreaterThanOrEqual(box.height - 0.01);
    expect(c.left).toBeLessThanOrEqual(0.01); expect(c.left + c.width).toBeGreaterThanOrEqual(box.width - 0.01);
    expect(c.top).toBeLessThanOrEqual(0.01); expect(c.top + c.height).toBeGreaterThanOrEqual(box.height - 0.01);
  }
  const tall = cover({ width: 576, height: 1024 }, box)!; expect(-tall.top).toBeLessThan((tall.height - box.height) / 2);
  expect(cover({ width: 0, height: 0 }, box)).toBeNull();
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
test('a cover says its full title, what it is and whether it was posted', () => {
  expect(kitLabel(k('Why I stopped waiting for a promotion'))).toBe('Why I stopped waiting for a promotion. Reel \u00b7 Instagram');
  expect(kitLabel(k('A', { posted_count: 2, platform: 'any' }))).toBe('A. Reel. You posted it');
});
test('next up offers unposted pieces first, in whole rows, without banners or the pick', () => {
  const ids = (n: number, o: Partial<KitItem> = {}) => Array.from({ length: n }, (_, i) => k(String(i + 1), o));
  expect(nextUp([k('1', { posted_count: 1 }), k('2'), k('3', { banner: true }), k('4'), k('5')], '5').map((x) => x.id)).toEqual(['2', '4', '1']);
  expect([0, 1, 2, 3, 5, 6, 9].map((n) => nextUp(ids(n)).length)).toEqual([0, 1, 2, 3, 3, 6, 6]);
});
