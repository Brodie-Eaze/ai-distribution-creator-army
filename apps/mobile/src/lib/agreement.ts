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
