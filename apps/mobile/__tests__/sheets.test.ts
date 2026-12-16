import { needsClose } from '../src/lib/sheets';

const stack = (...names: string[]) => names.map((name) => ({ name, key: name }));
const last = (...names: string[]) => needsClose(stack(...names), names[names.length - 1]);

test('a page over the inbox or an unfinished send gets Close', () => {
  expect(last('(tabs)', 'notifications', 'plan/[id]')).toBe(true);
  expect(last('(tabs)', 'send', 'for-you', 'plan/[id]')).toBe(true);
});

test('a page with a normal Back button, and a sheet itself, do not', () => {
  expect(last('(tabs)', 'for-you', 'plan/[id]')).toBe(false);
  expect(last('(tabs)', 'notifications', 'payouts/[id]')).toBe(false);
  expect(needsClose(stack('(tabs)', 'plan/[id]', 'send'), 'plan/[id]')).toBe(false);
});

test('every sheet in the layout is on the list, and the layout uses it', () => {
  const layout: string = jest.requireActual('fs').readFileSync('src/app/_layout.tsx', 'utf8');
  const sheets = layout.split('\n').filter((l) => l.includes('<Stack.Screen name=') && /presentation:|\bsheet\b/.test(l)).map((l) => l.match(/name="([^"]+)"/)![1]);
  expect(sheets.length).toBeGreaterThan(0);
  for (const name of sheets) expect(needsClose(stack('(tabs)', name, 'plan/[id]'), 'plan/[id]')).toBe(true);
  expect(layout).toMatch(/needsClose\(navigation\.getState\(\)\.routes, route\.key\)/);
});
