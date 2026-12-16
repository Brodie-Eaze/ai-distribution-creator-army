const { readdirSync, readFileSync } = require('fs');
const { join } = require('path');

// A button inside a page goes deeper. Only the tab bar changes tab, so no page may send someone to a tab's own address.
const root = join(__dirname, '../src');
const files = readdirSync(root, { recursive: true }).filter((f) => /\.tsx?$/.test(f));
const JUMP = /router\.(push|navigate|dismissTo)\([^;\n]*?['"`]\/(home|post|upload|earnings|me)['"`]/;

test('no button in the app jumps to another tab', () => {
  const jumps = files.flatMap((f) => readFileSync(join(root, f), 'utf8').split('\n').flatMap((line, i) => (JUMP.test(line) ? [`${f}:${i + 1}`] : [])));
  expect(jumps).toEqual([]);
});

// The inbox opens things on top of where you are. A tab's own address is swapped for its stacked page.
test('an inbox link never changes tab', () => {
  const { routeFromUrl, stacked } = require('../src/lib/deeplinks');
  const open = (u) => stacked(routeFromUrl(u));
  for (const u of ['home', 'earnings', 'post', 'content/drop', 'plan', 'me', 'onboarding', 'campaigns', 'plan/7', 'earnings/results', 'me/payout']) expect(String(open("creatorarmy://" + u))).not.toMatch(/^\/(home|post|upload|earnings|me)$/);
  expect(open('creatorarmy://plan/7')).toBe('/plan/7');
  expect(open('creatorarmy://plan')).toBe('/plan');
  expect(stacked(null)).toBe(null);
});

// The small print lists what is banned as bare bullets. Summed up, they read as things to do.
test('the agreement screen sums up the short version, never the small print', () => {
  const src = readFileSync(join(root, 'app/onboarding/agreement.tsx'), 'utf8');
  expect(src).toContain('summarise(d.summary_markdown)');
  expect(src).not.toContain('summarise(d.text_markdown)');
});

// A page that slides up has no Back, so it must carry its own Close.
test('every slide-up page has a way out', () => {
  const stuck = readFileSync(join(root, 'app/_layout.tsx'), 'utf8').split('\n').filter((l) => /presentation: '(modal|formSheet)'/.test(l) && /Stack\.Screen name/.test(l) && !/\.\.\.(close|sheet)/.test(l));
  expect(stuck).toEqual([]);
});
