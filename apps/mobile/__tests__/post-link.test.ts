import { postLink } from '../src/components/post-link';

it.each([
  'https://www.instagram.com/reel/MOCK/', 'https://www.tiktok.com/@demo/video/123',
  'https://youtu.be/video', 'https://www.youtube.com/watch?v=test',
  'https://www.linkedin.com/feed/update/urn:li:activity:123/', 'https://x.com/demo/status/123',
  'https://www.facebook.com/demo/posts/123',
])('accepts a post permalink %s', url => expect(postLink(url)).toBe(url));

it.each(['', 'https://instagram.com/demo', 'https://tiktok.com/', 'http://youtu.be/test',
  'https://instagram.com.example.org/p/123', 'https://demo:code@instagram.com/p/123'])(
  'rejects a non-post link %s', url => expect(postLink(url)).toBeNull(),
);

import { routeFromUrl } from '../src/lib/deeplinks';
test('workshop and payout request links open their screens', () => {
  expect(routeFromUrl('creatorarmy://workshop')).toBe('/workshop');
  expect(routeFromUrl('creatorarmy://earnings/request')).toBe('/payout-request');
});
