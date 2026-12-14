// Splits the server's markdown into a short summary: intro paragraph plus the bullet points.
// The full text stays available to the screen. If the text has no bullets the summary is its first paragraphs.
const plain = (s: string) => s.replace(/\*\*([^*]+)\*\*/g, '$1').replace(/^#+\s*/, '').trim();

export function summarise(md: string) {
  const blocks = md.split(/\n{2,}/).map((b) => b.trim()).filter(Boolean);
  const paras = blocks.filter((b) => !/^#/.test(b));
  const bullets: string[] = [];
  const intro: string[] = [];
  for (const b of paras) {
    const lines = b.split('\n');
    if (lines.every((l) => /^[-*] /.test(l.trim()))) bullets.push(...lines.map((l) => plain(l.trim().slice(2))));
    else intro.push(plain(b));
  }
  return { intro, bullets };
}

/** Disclosure rules as cards: the opening paragraph first, then one card per bullet. */
export function ruleCards(md: string) {
  const { intro, bullets } = summarise(md);
  return [...intro.slice(0, 1), ...bullets].map((title) => ({ title }));
}

// The server (backend/lib/agreement.js accept) wants the typed full name and every consent key ticked.
export type ConsentItem = { key: string; label: string };

/** First and last name, letters only, as the server checks it. */
export const validName = (name: string) => {
  const n = name.trim().replace(/\s+/g, ' ');
  return /^[\p{L}][\p{L}\p{M}'.\- ]{1,98}$/u.test(n) && n.split(' ').length >= 2;
};

/** The button unlocks with a full name, every box ticked, and the link tested when there is one to test. */
export const canAccept = (name: string, items: ConsentItem[], ticked: Record<string, boolean>, linkTested: boolean, hasLink: boolean) =>
  validName(name) && items.length > 0 && items.every((i) => ticked[i.key]) && (linkTested || !hasLink);

/** The body POST /onboarding/agreement accepts. */
export const acceptBody = (version: string, name: string, items: ConsentItem[], ticked: Record<string, boolean>) => ({
  version,
  typed_name: name.trim().replace(/\s+/g, ' '),
  consents: Object.fromEntries(items.map((i) => [i.key, !!ticked[i.key]])),
});
