import { ruleCards, summarise } from '../src/lib/agreement';

test('summarise splits intro and bullets and strips markdown', () => {
  const s = summarise('# Creator agreement\n\nHow you work with us.\n\n- You are **18** or older.\n- You disclose every paid post.');
  expect(s.intro).toEqual(['How you work with us.']);
  expect(s.bullets).toEqual(['You are 18 or older.', 'You disclose every paid post.']);
});
test('rule cards lead with the intro line', () => {
  expect(ruleCards('## Disclosure rules\n\nPut **#ad** first.\n\n- Say it out loud.\n- Never hide it.').map((c) => c.title)).toEqual(['Put #ad first.', 'Say it out loud.', 'Never hide it.']);
});
test('text with no bullets still gives an intro', () => {
  expect(summarise('Just one paragraph.').bullets).toEqual([]);
});
