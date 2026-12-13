import { reminderTimes } from '../src/lib/format';

test('reminder times are all in the future and roll tonight to tomorrow after 7 pm', () => {
  const morning = new Date(2026, 11, 14, 10, 0);
  const late = new Date(2026, 11, 14, 21, 30);
  for (const now of [morning, late]) for (const r of reminderTimes(now)) expect(r.at.getTime()).toBeGreaterThan(now.getTime());
  expect(reminderTimes(morning).map((r) => r.label)).toEqual(['In 1 hour', 'Tonight at 7 pm', 'Tomorrow at 9 am']);
  expect(reminderTimes(late)[1]).toEqual({ label: 'Tomorrow at 7 pm', at: new Date(2026, 11, 15, 19, 0) });
});
