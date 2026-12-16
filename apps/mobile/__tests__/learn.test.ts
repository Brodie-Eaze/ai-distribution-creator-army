import { bySection, lessonParts, point } from '../src/lib/learn';

test('a lesson splits at its headings and keeps its lists', () => {
  expect(lessonParts('Hi\nthere\n\n## One\n\nIt covers:\n\n1. First\n2. Second\n\n## Two\n- a\n- b\nEnd')).toEqual([
    { title: '', blocks: [{ kind: 'text', text: 'Hi there' }] },
    { title: 'One', blocks: [{ kind: 'text', text: 'It covers:' }, { kind: 'list', ordered: true, items: ['First', 'Second'] }] },
    { title: 'Two', blocks: [{ kind: 'list', ordered: false, items: ['a', 'b'] }, { kind: 'text', text: 'End' }] },
  ]);
  expect(lessonParts('')).toEqual([]);
});

test('the first sentence is the point, and nothing is lost', () => {
  expect(point("Disclose it. Use #ad. See it clearly.")).toEqual({ title: 'Disclose it', body: 'Use #ad. See it clearly.' });
  expect(point('Only one.')).toEqual({ title: 'Only one', body: '' });
});

test('lessons stay in order under their section', () => {
  expect(bySection([{ section: 'A', id: 1 }, { section: 'B', id: 2 }, { section: 'A', id: 3 }]).map((g) => [g.section, g.items.map((x) => x.id)])).toEqual([['A', [1, 3]], ['B', [2]]]);
});
