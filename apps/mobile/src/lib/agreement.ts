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

export type Consent = { agree: boolean; ad: boolean; link: boolean };

// Which honest statement backs which server checklist key. The server still wants every key.
//   agree: "I agree to the creator agreement" covers the agreement, the disclosure rules on the same screen, and posting in your own voice.
//   ad:    "I will show #ad on every paid post" covers the disclosure pledge and the first post that carries it.
//   link:  only set after the creator's link has actually opened in the in-app browser.
const GROUP: Record<string, keyof Consent> = {
  agreement: 'agree', disclosure: 'agree', post_voice: 'agree',
  post_disclosure: 'ad', first_post: 'ad',
  link_copied: 'link',
};

/** Checklist for the server. A key we do not know is true only when every statement is confirmed. */
export function buildChecklist(keys: string[], c: Consent) {
  const all = c.agree && c.ad && c.link;
  return Object.fromEntries(keys.map((k) => [k, GROUP[k] ? c[GROUP[k]] : all]));
}

/** The button unlocks once both ticks are on and the link has been tested. With no link yet there is nothing to test. */
export const canAccept = (c: Consent, hasLink: boolean) => c.agree && c.ad && (c.link || !hasLink);
