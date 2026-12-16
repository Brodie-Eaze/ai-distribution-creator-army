import { ago, readyLine, bareLink, shortLink } from '../src/lib/format';

test('readyLine', () => {
  expect(readyLine('Available')).toBe('Ready now');
  expect(readyLine('Pending until 26 Dec 2026')).toBe('Ready on 26 Dec');
  expect(readyLine('Pending')).toBe('On the way');
  expect(readyLine('On hold')).toBe('Being checked');
});
test('short link hides only the scheme and www, keeping the full tracking path', () => {
  expect(bareLink('https://www.creators.example.com/c/sam?src=post')).toBe('creators.example.com/c/sam?src=post');
  expect(bareLink('creator.example.com/c/sam')).toBe('creator.example.com/c/sam');
});
test('ago', () => {
  const now = Date.parse('2026-12-12T12:00:00Z');
  expect(ago('2026-12-12T11:48:00Z', now)).toBe('12m');
  expect(ago('2026-12-12T10:00:00Z', now)).toBe('2h');
  expect(ago('2026-12-10T12:00:00Z', now)).toBe('2d');
});

test('shortLink drops scheme, query and fragment and caps the length', () => {
  expect(shortLink('https://www.creators.example.com/c/maya-6a9?utm_source=ig&utm_campaign=very-long#x')).toBe('creators.example.com/c/maya-6a9');
  expect(shortLink('https://a.example.com/' + 'x'.repeat(60)).length).toBe(32);
  expect(shortLink('https://a.example.com/c/')).toBe('a.example.com/c');
});
