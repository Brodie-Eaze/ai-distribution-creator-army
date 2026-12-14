import { acceptBody, canAccept, validName } from '../src/lib/agreement';

const items = [{ key: 'read', label: 'Read' }, { key: 'age', label: 'Age' }, { key: 'disclosure', label: 'Disclose' }, { key: 'claims', label: 'Claims' }];
const all = { read: true, age: true, disclosure: true, claims: true };

test('a full name is first and last', () => {
  expect(validName('Maya')).toBe(false);
  expect(validName('  Maya   Reid ')).toBe(true);
  expect(validName('M4ya Reid')).toBe(false);
});
test('button unlock needs the name, every box and a tested link', () => {
  expect(canAccept('Maya Reid', items, all, true, true)).toBe(true);
  expect(canAccept('Maya Reid', items, { ...all, claims: false }, true, true)).toBe(false);
  expect(canAccept('Maya', items, all, true, true)).toBe(false);
  expect(canAccept('Maya Reid', items, all, false, true)).toBe(false);
  expect(canAccept('Maya Reid', items, all, false, false)).toBe(true);
  expect(canAccept('Maya Reid', [], {}, true, true)).toBe(false);
});
test('the body has the version, the cleaned name and every consent key', () => {
  expect(acceptBody('2026-12-14', ' Maya  Reid ', items, all)).toEqual({ version: '2026-12-14', typed_name: 'Maya Reid', consents: all });
});
