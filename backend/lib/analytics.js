// The Analytics page: what each creator and each of their links brought in. The events come from read.js (R-90); this groups them.
// It follows the rules the rest of the app uses, so its totals match Links, Creators and Payouts:
//   clicks: counted clicks (bots and repeats are filtered when they arrive). visitors: distinct browsers behind them.
//   registrations: one per person per session (store.register drops a repeat delivery). people: distinct people behind them.
//   attended: registrations whose person joined, by the time they joined.
//   purchases: sales still standing after refunds. buyers: people whose first standing purchase is in the range.
//   cash: charged, less refunds and open disputes, per currency. Currencies are never added together.
// A link is named only when a stored click ties the event to it. Anything else goes on its own line, never on the main link.
const { rows } = require('./store');
const L = require('./links');
const metrics = require('./metrics');
const read = require('../engine/attribution/read');
const { rate } = require('./portal');

const RANGES = [7, 30, 90, 365];
const num = v => Number(v) || 0;
const blank = () => ({ clicks: 0, visitors: 0, registrations: 0, people: new Set(), attended: 0, came: 0, missed: 0, waiting: 0, unrecorded: 0, purchases: 0, buyers: 0, cash: {}, back: {} });
// How many of a group's registrations turned up: a number, or why there is none. A zero is only a zero once somebody's attendance was recorded.
function attendance(m) {
  if (m.attended || !m.registrations || m.missed) return { n: m.attended };
  return { n: null, why: m.unrecorded ? 'Not recorded' : 'Not held yet' };
}
const shown = m => { const a = attendance(m), known = m.came + m.missed;
  return { ...m, people: m.people.size, attended: a.n, why: a.why, regRate: rate({ clicks: m.clicks, registrations: m.registrations }), showRate: known ? m.came / known * 100 : null }; };

async function load(s, { days = 30, creator = '', now = new Date() } = {}) {
  const w = metrics.window(days, now), at = [w.since, w.until], keys = metrics.dayKeys(days, now);
  const [ev, links, templates, review, everPaid] = await Promise.all([
    read.adminEvents(s.pool, w, now), rows(s.pool, 'SELECT id,creator_id,label,source,campaign,is_default,status FROM creator_links'), rows(s.pool, 'SELECT id,slug,name FROM link_templates'),
    rows(s.pool, "SELECT count(*)::int n FROM payments WHERE status='needs_review' AND ts>=$1 AND ts<$2", at), rows(s.pool, 'SELECT 1 AS x FROM payments LIMIT 1')]);
  const { clicks, visitors, signups: regs, sales: pays, filtered, sessions } = ev;
  const people = new Map((await s.store.creators()).map(c => [String(c.id), c]));
  const want = creator && people.has(String(creator)) ? String(creator) : '', mine = id => !want || String(id) === want;
  const total = blank(), loose = blank(), by = { creator: new Map(), link: new Map(), source: new Map() }, daily = new Map(keys.map(k => [k, blank()]));
  const get = (m, k) => { if (!m.has(k)) m.set(k, blank()); return m.get(k); };
  // Every figure lands on the total, its creator, its link (or "no link recorded"), its source and its day. With no creator it lands on `loose` only.
  const each = (r, at_, f) => {
    if (!r.creator_id) return want ? undefined : f(loose);
    if (!mine(r.creator_id)) return;
    const id = String(r.creator_id);
    for (const g of [total, get(by.creator, id), get(by.link, `${id}:${r.row ?? 'none'}`), get(by.source, r.row == null ? 'none' : r.source || 'direct'), daily.get(typeof at_ === 'string' ? at_ : metrics.dayKey(at_))]) if (g) f(g);
  };
  const inside = t => t && t >= w.since && t < w.until;
  for (const c of clicks) each(c, c.day, g => { g.clicks += c.n; });
  for (const v of visitors) {
    if (v.creator_id == null) { if (!want) (v.source == null ? total : get(by.source, v.source || 'direct')).visitors = v.n; continue; }
    if (!mine(v.creator_id)) continue;
    const id = String(v.creator_id);
    if (v.row != null) get(by.link, `${id}:${v.row}`).visitors = v.n;
    else if (v.source != null) { if (want) get(by.source, v.source || 'direct').visitors = v.n; }
    else { get(by.creator, id).visitors = v.n; if (want) total.visitors = v.n; }
  }
  for (const r of regs) {
    if (inside(r.ts)) each(r, r.ts, g => { g.registrations++; g.people.add(r.email_hmac); g[r.attended_at ? 'came' : r.missed ? 'missed' : r.ahead ? 'waiting' : 'unrecorded']++; });
    if (inside(r.attended_at)) each(r, r.attended_at, g => { g.attended++; });
  }
  let byHand = 0, unlinked = 0;
  for (const p of pays) {
    if (p.creator_id && mine(p.creator_id) && p.row == null && p.standing) p.byhand ? byHand++ : unlinked++;
    each(p, p.ts, g => { if (p.standing) g.purchases++; if (p.newbuyer) g.buyers++;
      g.cash[p.currency] = (g.cash[p.currency] || 0) + num(p.gross) - num(p.back); if (num(p.back)) g.back[p.currency] = (g.back[p.currency] || 0) + num(p.back); });
  }
  // Every live creator has a line, so a creator who brought nothing shows as zero instead of missing.
  for (const c of people.values()) if (mine(c.id) && c.status === 'active') get(by.creator, String(c.id));
  if (want) for (const l of links) if (mine(l.creator_id) && l.status !== 'archived') get(by.link, `${want}:l${l.id}`);
  const linkOf = new Map(links.map(l => [String(l.id), l])), tplOf = new Map(templates.map(t => [String(t.id), t]));
  const linkList = [...by.link].map(([k, m]) => {
    const [id, row] = k.split(':'), c = people.get(id), slug = c?.slug || c?.code || '', t = row[0] === 't' && tplOf.get(row.slice(1)), l = row[0] === 'l' && linkOf.get(row.slice(1));
    return { key: k, creatorId: id, creator: c?.display_name || 'Creator', known: row !== 'none', id: l ? String(l.id) : '', platform: l?.source || '', path: row === 'none' ? '' : t ? `/w/${t.slug}/${slug}` : L.linkPath(slug, l || undefined),
      name: row === 'none' ? 'No link recorded' : t ? t.name : l && !l.is_default ? l.label : 'Main link', ...shown(m) };
  });
  const perSession = new Map();
  for (const x of sessions) if (x.creator_id && mine(x.creator_id)) { const k = String(x.id), o = perSession.get(k) || { id: k, title: x.title, startsAt: x.starts_at, registrations: 0, came: 0, missed: 0 }; for (const f of ['registrations', 'came', 'missed']) o[f] += x[f]; perSession.set(k, o); }
  const filteredN = filtered.reduce((a, f) => a + (mine(f.creator_id) && (f.creator_id || !want) ? f.n : 0), 0);
  return { days, range: w, keys, creator: want ? people.get(want) : null, people, total: shown(total), loose: shown(loose),
    creators: [...by.creator].map(([id, m]) => ({ creatorId: id, creator: people.get(id)?.display_name || 'Creator', person: people.get(id), ...shown(m) })), links: linkList,
    sources: [...by.source].map(([k, m]) => ({ key: k, ...shown(m) })), daily: keys.map(k => ({ day: k, ...shown(daily.get(k)) })),
    sessions: [...perSession.values()].sort((a, b) => +b.startsAt - +a.startsAt).map(x => ({ ...x, held: x.startsAt <= now, recorded: x.came + x.missed > 0 })),
    gaps: { filtered: filteredN, unrecorded: total.unrecorded, waiting: total.waiting, byHand, unlinked, review: want ? null : review[0].n },
    // Sales come from Stripe or are entered by the team. With neither there is nothing to count, which is not the same as none.
    sales: !!(everPaid.length || s.env.STRIPE_WEBHOOK_SECRET || s.env.STRIPE_SECRET_KEY) };
}
module.exports = { RANGES, load, attendance };
