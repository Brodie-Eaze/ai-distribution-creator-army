// The words on an uploaded page, so the owner can change them, or put the session's day, date, time or title in them, without opening the HTML.
// Only text between tags is ever touched: tags, links, pictures, scripts, styles and form fields stay byte for byte as uploaded.
const pages = require('./html-pages');
const cv = require('./custom-values');

const TOKENS = [['Day', 'next_session_weekday'], ['Date', 'next_session_date_long'], ['Time', 'next_session_times'], ['Title', 'next_session_title']].map(([label, key]) => ({ label, key, token: `[Session ${label.toLowerCase()}]` }));
const EMPTY = 'To be confirmed'; // what a date reads as when no session is taking sign-ups
const KEYS = new Map(TOKENS.map(t => [t.key, t]));
const PIECE = /<!--[\s\S]*?-->|<!(?:"[^"]*"|[^">])*>|<(\/?)([a-zA-Z][\w:-]*)(?:"[^"]*"|'[^']*'|[^'">])*>/g;
const SKIP = new Set(['script', 'style', 'textarea', 'option', 'select', 'noscript', 'template', 'svg', 'iframe']);
const DATED = /\b(?:mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?\b|\b(?:jan(?:uary)?|feb(?:ruary)?|march|april|june|july|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\b|\bmay\s+\d|\d\s*may\b|\b\d{1,2}(?:[:.]\d\d)?\s*[ap]\.?m\b|\b\d{1,2}:\d\d\b|\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/i;

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', middot: '·', bull: '•', times: '×', copy: '©', reg: '®', trade: '™' };
const decode = s => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));/gi, (raw, d, h, n) => { if (n) return NAMED[n] ?? raw; const c = d ? +d : parseInt(h, 16); return c > 31 && c <= 0x10ffff && !(c >= 0xd800 && c <= 0xdfff) ? String.fromCodePoint(c) : raw; });
// An entity the list above does not know is shown as written, so it has to survive the way back too.
const encode = s => s.replace(/&(?![a-z]+\d*;|#\d+;|#x[\da-f]+;)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const tagsIn = raw => cv.parse(raw).filter(t => t.ns === 'custom_values' && !t.type && KEYS.has(t.key));
const show = raw => { let s = raw; for (const t of tagsIn(raw)) s = s.replace(t.raw, () => KEYS.get(t.key).token); return decode(s).replace(/\s+/g, ' ').trim(); };

// Every piece of text, in page order: { i, start, end, text, where, dated, session }. Offsets are into html.
function words(html) {
  const masked = pages.mask(html), out = [], open = [];
  let at = 0, head = /<body\b/i.test(masked);
  const add = (from, to) => {
    const raw = html.slice(from, to), lead = raw.length - raw.trimStart().length, body = raw.trim();
    if (!body || raw.trim() !== masked.slice(from, to).trim() || open.some(t => SKIP.has(t)) || (head && open.at(-1) !== 'title')) return;
    const text = show(body), session = tagsIn(body).length > 0;
    if (!/[\p{L}\p{N}]/u.test(text.replace(/\{\{[^}]*\}\}/g, ''))) return; // a custom value on its own has its own box
    out.push({ i: out.length, start: from + lead, end: from + lead + body.length, text, session, dated: !session && DATED.test(text),
      where: open.includes('title') ? 'Browser tab' : open.some(t => t === 'button') ? 'Button' : open.includes('a') ? 'Link' : open.some(t => /^h[1-6]$/.test(t)) ? 'Heading' : '' });
  };
  for (const m of masked.matchAll(PIECE)) {
    add(at, m.index); at = m.index + m[0].length;
    const name = m[2]?.toLowerCase(); if (!name) continue;
    if (name === 'body') head = false;
    if (m[1]) { const k = open.lastIndexOf(name); if (k >= 0) open.length = k; }
    else if (!/\/>$/.test(m[0]) && !/^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/.test(name)) open.push(name);
  }
  add(at, html.length);
  return out;
}
// edits: Map of i to new text. Pieces left alone keep their exact bytes. A date keeps the wording it already falls back to.
function rewrite(html, edits) {
  let out = html;
  for (const w of words(html).reverse()) {
    const text = edits.get(w.i); if (text == null || text.replace(/\s+/g, ' ').trim() === w.text) continue;
    const was = new Map(tagsIn(html.slice(w.start, w.end)).map(t => [t.key, t.fallback]));
    let next = encode(text.replace(/\s+/g, ' ').trim());
    for (const t of TOKENS) next = next.replace(new RegExp(`\\[session ${t.label}\\]`, 'gi'), () => `{{custom_values.${t.key} | "${was.get(t.key) ?? (t.key === 'next_session_title' ? '' : EMPTY)}"}}`);
    out = out.slice(0, w.start) + next + out.slice(w.end);
  }
  return out;
}
module.exports = { TOKENS, words, rewrite };
