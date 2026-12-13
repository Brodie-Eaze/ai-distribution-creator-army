import { buildChecklist, canAccept } from '../src/lib/agreement';

const keys = ['link_copied', 'agreement', 'disclosure', 'post_voice', 'post_disclosure', 'first_post'];

test('link_copied stays false until the link was tested', () => {
  const c = buildChecklist(keys, { agree: true, ad: true, link: false });
  expect(c.link_copied).toBe(false);
  expect(c.agreement && c.disclosure && c.post_voice && c.post_disclosure && c.first_post).toBe(true);
});
test('each tick only covers its own keys', () => {
  const c = buildChecklist(keys, { agree: true, ad: false, link: true });
  expect(c).toMatchObject({ agreement: true, disclosure: true, post_voice: true, post_disclosure: false, first_post: false, link_copied: true });
});
test('unknown keys need everything confirmed', () => {
  expect(buildChecklist(['new_key'], { agree: true, ad: true, link: false }).new_key).toBe(false);
  expect(buildChecklist(['new_key'], { agree: true, ad: true, link: true }).new_key).toBe(true);
});
test('button unlock', () => {
  expect(canAccept({ agree: true, ad: true, link: false }, true)).toBe(false);
  expect(canAccept({ agree: true, ad: true, link: true }, true)).toBe(true);
  expect(canAccept({ agree: true, ad: true, link: false }, false)).toBe(true);
  expect(canAccept({ agree: true, ad: false, link: true }, true)).toBe(false);
});
