const { rows, fail, groupedMetrics, emptyMetrics } = require('./store');
const { tokenHash } = require('./security');
const metrics = require('./metrics');
const { clickLinkSql } = require('./links');
const DAY = 86400000;
const platforms = ['instagram', 'tiktok', 'youtube', 'facebook', 'linkedin', 'x', 'email', 'other'];
const platformNames = { instagram: 'Instagram', tiktok: 'TikTok', youtube: 'YouTube', facebook: 'Facebook', linkedin: 'LinkedIn', x: 'X', email: 'Email', other: 'Other' };
const statuses = ['pending', 'paid', 'reversed', 'clawback_owed'];
const eventTypes = ['click', 'registration', 'attended', 'partner', 'commission', 'reversal', 'paid'];
const columns = ['label', 'clicks', 'registrations', 'attended', 'partners', 'earned', 'conversion'];
// Every range is whole Brisbane days ending today (see metrics.window), so the portal, console and app give one answer for one creator and range.
function period(value, now = new Date()) {
  const range = ['7', '30', '90', 'all'].includes(value) ? value : '30', all = range === 'all', w = metrics.window(all ? 1 : Number(range), now);
  return { range, since: all ? new Date(0) : w.since, until: w.until, previous: all ? null : w.previous };
}
function name(value, message) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text || [...text].length > 60 || /[\u0000-\u001f\u007f]/.test(text)) fail(400, message);
  return text;
}
// Link rules (slug, limit, sub-ID, archive) live in links.js so the portal, the app and the console share one set.
const createLink = (pool, creatorId, body) => require('./links').createLink(pool, creatorId, body);
const archiveLink = (pool, creatorId, id, restore) => require('./links').archiveLink(pool, creatorId, id, restore);
async function settings(store, creatorId, body) {
  const display = name(body.display_name, 'Enter a display name with 1 to 60 characters.');
  await rows(store.pool, 'UPDATE creators SET display_name=$1 WHERE id=$2', [store.privacy.encrypt(display, 'creators.display_name'), creatorId]);
}

// Registration time fixes a link's attribution; later clicks and registrations cannot move earlier payments.
// link_id is links.clickLinkSql of the crediting click (null: no click, the main link), the split every link screen uses.
const attribution = `WITH reg AS (
  SELECT r.id,r.email_hmac,r.ts,r.attended_at,k.link_id,COALESCE(k.utm->>'utm_source','') AS source
  FROM counted_registrations r LEFT JOIN LATERAL (
    SELECT c.utm,${clickLinkSql('c')} AS link_id FROM credit_clicks c WHERE c.creator_id=$1 AND c.cookie_id=r.cookie_id AND c.ts<=r.ts ORDER BY c.ts DESC,c.id DESC LIMIT 1
  ) k ON true
  WHERE r.creator_id=$1
), pay AS (
  SELECT p.*,r.link_id,COALESCE(r.source,'') AS attr_source
  FROM payments p LEFT JOIN LATERAL (
    SELECT link_id,source FROM reg WHERE email_hmac=p.email_hmac AND ts<=p.ts ORDER BY ts DESC,id DESC LIMIT 1
  ) r ON true WHERE EXISTS (SELECT 1 FROM commissions c WHERE c.payment_id=p.id AND c.creator_id=$1)
), partners AS (
  SELECT DISTINCT ON (COALESCE(email_hmac,'payment:'||id)) * FROM pay WHERE gross>refunded_amount+disputed_amount AND status='seat'
  ORDER BY COALESCE(email_hmac,'payment:'||id),ts,id
)`;
// Sign-ups per 100 clicks, or null when it says nothing: no clicks, or more sign-ups than clicks (a typed code or a copied link
// signs up with no click on that link).
const rate = r => r.clicks && r.registrations <= r.clicks ? r.registrations / r.clicks * 100 : null;
const blank = () => ({ clicks: 0, registrations: 0, attended: 0, partners: 0, money: {}, conversion: 0 });
function sorted(items, sort, dir) {
  return items.sort((a, b) => {
    let comparison;
    if (sort === 'label') comparison = a.label.localeCompare(b.label);
    else if (sort === 'earned') {
      // Compare like currencies in a stable order without adding different currencies together.
      for (const currency of [...new Set([...Object.keys(a.money), ...Object.keys(b.money)])].sort()) {
        comparison = (a.money[currency] || 0) - (b.money[currency] || 0); if (comparison) break;
      }
    } else comparison = a[sort] - b[sort];
    return (comparison || 0) * (dir === 'asc' ? 1 : -1) || a.label.localeCompare(b.label);
  });
}
async function ledger(pool, creatorId, range, status = '') {
  return (await rows(pool, `SELECT c.ts,c.status,c.amount,c.reversed_amount,p.id AS payment_id,p.gross,p.net,p.currency,p.fee_pending
    FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.creator_id=$1 AND p.ts>=$2 AND p.ts<$3
    AND ($4='' OR c.status=$4) ORDER BY c.ts DESC,c.id DESC`, [creatorId, range.since, range.until, statuses.includes(status) ? status : '']))
    .map(r => ({ date: r.ts.toISOString(), payment_id: r.payment_id, reference: 'Partner ' + tokenHash(String(r.payment_id)).slice(0, 6),
      gross: Number(r.gross), net: Number(r.net), amount: Number(r.amount) - Number(r.reversed_amount), status: r.status, currency: r.currency, fee_pending: r.fee_pending }))
    .concat((await rows(pool, `SELECT e.id,e.ts,e.status,e.amount,e.reversed_amount,k.title FROM content_earnings e JOIN content_campaigns k ON k.id=e.campaign_id
      WHERE e.creator_id=$1 AND e.ts>=$2 AND e.ts<$3 AND ($4='' OR e.status=$4) ORDER BY e.ts DESC,e.id DESC`, [creatorId, range.since, range.until, statuses.includes(status) ? status : '']))
      // Campaign lines carry no sale, so gross and net are zero and each line counts on its own in the totals.
      .map(r => ({ date: r.ts.toISOString(), payment_id: 'content-' + r.id, reference: 'Campaign: ' + r.title, gross: 0, net: 0, amount: Number(r.amount) - Number(r.reversed_amount), status: r.status, currency: 'aud', fee_pending: false })))
    .sort((a, b) => a.date < b.date ? 1 : -1);
}
function ledgerTotals(entries) {
  const totals = {}, payments = new Set();
  for (const r of entries) {
    const total = totals[r.currency] ||= { gross: 0, net: 0, amount: 0 };
    total.amount += r.amount;
    if (!payments.has(r.payment_id)) {
      total.gross += r.gross; total.net += r.net; payments.add(r.payment_id);
    }
  }
  return totals;
}
function csv(entries) {
  const quote = value => '"' + String(value).replace(/"/g, '""') + '"';
  const amount = (value, currency) => `${currency.toUpperCase()} ${(value / 100).toFixed(2)}`;
  // Creator download: commission only, never the cash, fees or net behind it.
  const values = entries.map(r => [r.date, r.reference, amount(r.amount, r.currency), r.status.replaceAll('_', ' ')]);
  for (const [currency, total] of Object.entries(ledgerTotals(entries))) values.push([`Total (${currency.toUpperCase()})`, '', amount(total.amount, currency), '']);
  return [['Date', 'Partner reference', 'Commission', 'Status'], ...values].map(r => r.map(quote).join(',')).join('\r\n') + '\r\n';
}
// opts.key: the screen asking (portal_results, creators, mobile), so each follows its own read_api flag; opts.read forces a side.
// On the read API a creator screen gets counts only: no amounts, no per-sale events and no daily partner series (R-92, R-95).
async function report(pool, creatorId, params, { key = 'portal_results', read } = {}) {
  const range = period(params.get('range')), sort = columns.includes(params.get('sort')) ? params.get('sort') : 'label', dir = params.get('dir') === 'desc' ? 'desc' : 'asc';
  const status = statuses.includes(params.get('status')) ? params.get('status') : '';
  // 'outcomes' is every kind but clicks, so a burst of clicks cannot push sign-ups and sales off the list.
  const type = eventTypes.includes(params.get('type')) || params.get('type') === 'outcomes' ? params.get('type') : '';
  const screens = require('../engine/attribution/screens');
  if (await screens.on(pool, key, read)) return readReport(pool, creatorId, { range, sort, dir, status, type, admin: screens.SCREENS.find(x => x.key === key).scope === 'admin' });
  const current = (await groupedMetrics(pool, creatorId, range.since, range.until))[creatorId] || emptyMetrics();
  const previous = range.previous ? (await groupedMetrics(pool, creatorId, range.previous, range.since))[creatorId] || emptyMetrics() : null;
  const links = (await rows(pool, 'SELECT id,label,source,campaign,sub_id,status,status_reason,archived_at FROM creator_links WHERE creator_id=$1 AND NOT is_default ORDER BY id', [creatorId])).map(l => ({ ...blank(), ...l }));
  const main = { ...blank(), label: 'Main link', campaign: '', source: '', archived_at: null };
  // Keyed by link id; the default link, no link and an unknown id are all the main link.
  const byId = new Map(links.map(l => [String(l.id), l])), bySource = new Map();
  const performance = await rows(pool, `${attribution}, activity AS (
    SELECT ${clickLinkSql('k')} AS link_id,COALESCE(k.utm->>'utm_source','') AS source,k.ts,1 AS clicks,0 AS registrations,0 AS attended,0 AS partners,'' AS currency,0::bigint AS earned
      FROM counted_clicks k WHERE k.creator_id=$1
    UNION ALL SELECT link_id,source,ts,0,1,0,0,'',0 FROM reg
    UNION ALL SELECT link_id,source,attended_at,0,0,1,0,'',0 FROM reg WHERE attended_at IS NOT NULL
    UNION ALL SELECT link_id,attr_source,ts,0,0,0,1,'',0 FROM partners
    UNION ALL SELECT p.link_id,p.attr_source,p.ts,0,0,0,0,p.currency,c.amount-c.reversed_amount FROM pay p JOIN commissions c ON c.payment_id=p.id
      WHERE c.creator_id=$1 AND (p.status='seat' OR c.status IN ('paid','clawback_owed'))
  ) SELECT link_id::text AS link_id,source,currency,sum(clicks)::int AS clicks,sum(registrations)::int AS registrations,sum(attended)::int AS attended,sum(partners)::int AS partners,sum(earned) AS earned
    FROM activity WHERE ts>=$2 AND ts<$3 GROUP BY link_id,source,currency`, [creatorId, range.since, range.until]);
  for (const r of performance) {
    if (!bySource.has(r.source)) bySource.set(r.source, { ...blank(), source: r.source, label: platformNames[r.source] || r.source || 'Direct' });
    for (const target of [byId.get(r.link_id) || main, bySource.get(r.source)]) {
      for (const key of ['clicks', 'registrations', 'attended', 'partners']) target[key] += r[key];
      if (r.currency) target.money[r.currency] = (target.money[r.currency] || 0) + Number(r.earned);
    }
  }
  for (const r of [main, ...links, ...bySource.values()]) r.conversion = rate(r);
  const chartSince = new Date(Math.max(+range.since, +metrics.startOfDay(new Date(+range.until - 1)) - 364 * DAY));
  const daily = await rows(pool, `WITH days AS (
    SELECT to_char(g::date,'YYYY-MM-DD') AS day FROM generate_series(($2::timestamptz AT TIME ZONE '${metrics.TZ}')::date,(($3::timestamptz-interval '1 millisecond') AT TIME ZONE '${metrics.TZ}')::date,interval '1 day') g
  ), events AS (
    SELECT ts,1 AS clicks,0 AS registrations FROM counted_clicks WHERE creator_id=$1 AND ts>=$2 AND ts<$3
    UNION ALL SELECT ts,0,1 FROM counted_registrations WHERE creator_id=$1 AND ts>=$2 AND ts<$3
  ) SELECT d.day,COALESCE(sum(e.clicks),0)::int AS clicks,COALESCE(sum(e.registrations),0)::int AS registrations
    FROM days d LEFT JOIN events e ON ${metrics.dayOf('e.ts')}=d.day GROUP BY d.day ORDER BY d.day`, [creatorId, chartSince, range.until]);
  // A refund after payout is its clawback row; a refund or void before payout is the reversed part of the commission, dated when it happened.
  const events = await rows(pool, `${attribution}, events AS (
    SELECT k.id,k.ts,'click' AS kind,COALESCE(NULLIF(k.utm->>'utm_source',''),'Direct') AS platform,CASE WHEN l.id IS NULL OR l.is_default THEN 'Main link' ELSE l.label END AS label,0::bigint AS amount,'' AS currency
      FROM counted_clicks k LEFT JOIN creator_links l ON l.id=${clickLinkSql('k')} WHERE k.creator_id=$1
    UNION ALL SELECT r.id,r.ts,'registration','',CASE WHEN l.id IS NULL OR l.is_default THEN 'Main link' ELSE l.label END,0,'' FROM reg r LEFT JOIN creator_links l ON l.id=r.link_id
    UNION ALL SELECT id,attended_at,'attended','','',0,'' FROM reg WHERE attended_at IS NOT NULL
    UNION ALL SELECT id,ts,'partner','','',0,'' FROM partners
    UNION ALL SELECT c.id,c.ts,CASE WHEN c.status='clawback_owed' AND c.amount<0 THEN 'reversal' ELSE 'commission' END,'','',c.amount,p.currency
      FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.creator_id=$1 AND (p.status='seat' OR c.status IN ('paid','clawback_owed'))
    UNION ALL SELECT c.id,COALESCE(c.reversed_at,c.ts),'reversal','','',-c.reversed_amount,p.currency FROM commissions c JOIN payments p ON p.id=c.payment_id
      WHERE c.creator_id=$1 AND c.status<>'clawback_owed' AND c.reversed_amount>0
    UNION ALL SELECT c.id,c.paid_at,'paid','','',c.amount-c.reversed_amount,p.currency FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.creator_id=$1 AND c.status='paid' AND c.paid_at IS NOT NULL
  ) SELECT ts,kind,platform,label,amount,currency FROM events WHERE ts>=$2 AND ts<$3 AND ($4='' OR kind=$4 OR ($4='outcomes' AND kind<>'click')) ORDER BY ts DESC,id DESC,kind LIMIT 30`, [creatorId, range.since, range.until, type]);
  const L = require('./links'), set = await L.settings(pool), slug = await L.liveSlug(pool, creatorId),
    share = { slug, host: set.link_host, max: set.max_active_links, canChangeSlug: await L.slugChangesLeft(pool, creatorId, set) > 0 };
  return { range, sort, dir, status, type, current, previous, share, links: [main, ...sorted(links, sort, dir)], platforms: sorted([...bySource.values()], sort, dir), daily, events, ledger: await ledger(pool, creatorId, range, status) };
}
async function readReport(pool, creatorId, o) {
  const R = require('../engine/attribution/read'), { range } = o, at = { since: range.since, until: range.until };
  const sum = async r => { const x = await R.creatorSummary(pool, creatorId, r); return { clicks: x.clicks, visitors: x.visitors, registrations: x.signups, attended: x.attended, partners: x.partners, money: {} }; };
  const current = await sum(at), previous = range.previous ? await sum({ since: range.previous, until: range.since }) : null;
  const all = await rows(pool, 'SELECT id,label,source,campaign,sub_id,status,status_reason,archived_at,is_default FROM creator_links WHERE creator_id=$1 ORDER BY id', [creatorId]);
  const main = { ...blank(), label: 'Main link', campaign: '', source: '', archived_at: null }, links = all.filter(l => !l.is_default).map(({ is_default, ...l }) => ({ ...blank(), ...l }));
  const byId = new Map([...links.map(l => [String(l.id), l]), ...all.filter(l => l.is_default).map(l => [String(l.id), main])]), bySource = new Map();
  for (const r of await R.creatorLinks(pool, creatorId, at)) {
    const l = byId.get(String(r.link_id)) || main, src = l.source || '';
    if (!bySource.has(src)) bySource.set(src, { ...blank(), source: src, label: platformNames[src] || src || 'Direct' });
    for (const t of [l, bySource.get(src)]) { t.clicks += r.clicks; t.registrations += r.signups; t.attended += r.attended; t.partners += r.partners; }
  }
  for (const r of [main, ...links, ...bySource.values()]) r.conversion = rate(r);
  const chartSince = new Date(Math.max(+range.since, +metrics.startOfDay(new Date(+range.until - 1)) - 364 * DAY)), by = new Map((await R.creatorDaily(pool, creatorId, { since: chartSince, until: range.until })).map(d => [d.day, d]));
  const daily = []; for (let t = +metrics.startOfDay(chartSince); t < +range.until; t += DAY) { const day = metrics.dayKey(t), d = by.get(day); daily.push({ day, clicks: d?.clicks || 0, registrations: d?.signups || 0 }); }
  const L = require('./links'), set = await L.settings(pool), slug = await L.liveSlug(pool, creatorId),
    share = { slug, host: set.link_host, max: set.max_active_links, canChangeSlug: await L.slugChangesLeft(pool, creatorId, set) > 0 };
  // Admin views keep the commission list (money is admin scope); creator screens get none.
  return { countsOnly: !o.admin, range, sort: o.sort, dir: o.dir, status: o.status, type: o.type, current, previous, share, links: [main, ...sorted(links, o.sort, o.dir)], platforms: sorted([...bySource.values()], o.sort, o.dir), daily,
    events: [], ledger: o.admin ? await ledger(pool, creatorId, range, o.status) : [] };
}
module.exports = { rate, platformNames, platforms, statuses, columns, period, createLink, archiveLink, settings, report, ledger, ledgerTotals, csv };
