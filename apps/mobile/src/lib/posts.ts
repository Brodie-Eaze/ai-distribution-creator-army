import type { PlanItem } from './types';

/** What the creator has to act on comes first, then what is with the team, then what is finished. Newest first inside each. */
const ORDER: Record<string, number> = { changes: 0, declined: 0, approved: 1, make: 2, review: 3, posted: 4, closed: 5 };
export const GROUPS = { all: 'All', todo: 'Needs you', review: 'In review', approved: 'Approved', posted: 'Posted' } as const;
export type Group = keyof typeof GROUPS;
const IN: Record<Group, (s: string) => boolean> = {
  all: () => true, todo: (s) => ['changes', 'declined', 'make'].includes(s), review: (s) => s === 'review', approved: (s) => s === 'approved', posted: (s) => s === 'posted',
};
export const inGroup = (items: PlanItem[], g: Group) =>
  items.filter((i) => IN[g](i.state)).sort((a, b) => (ORDER[a.state] ?? 6) - (ORDER[b.state] ?? 6) || Number(b.id) - Number(a.id));
/** Only the groups with something in them, each with how many. */
export const groups = (items: PlanItem[]) =>
  (Object.keys(GROUPS) as Group[]).map((key) => ({ key, n: inGroup(items, key).length })).filter((g) => g.n).map((g) => ({ key: g.key, label: `${GROUPS[g.key]} ${g.n}` }));
