// Page data for Creators, the creator profile, Workshops, Links, Payouts and the Content gallery. Read only, behind the admin session.
const { rows, first, emptyMetrics } = require('./store');
const metrics = require('./metrics');
const hub = require('./hub');
const payouts = require('./payouts');
const portal = require('./portal');
const d = require('./console-data');
const screens = require('../engine/attribution/screens');
const attrRead = require('../engine/attribution/read');
const L = require('./links');
const { DAY, dayKeys, bucket, num, creatorsById, photoOf, contactName, registrationName, sales, nextWorkshop } = d;

const STAGES = ['Applied', 'Interview', 'Approved', 'Onboarding', 'Posting', 'Sign-ups', 'Partner'];
const subOf = a => [a?.niche, (a?.platforms || []).map(p => p.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ');

// Everyone on the Creators page: applicants waiting on a decision, then creators by how far they have got.
// read: flag read_api_creators. Lifetime clicks, sign-ups, partners and earned come from read.js.
async function creatorsPage(s, read, money = true) {
  read = await screens.on(s.pool, 'creators', read);
  const [{ list }, apps, last, posts, reqs] = await Promise.all([creatorsById(s), s.store.applications(), hub.lastActivity(s.pool),
    rows(s.pool, 'SELECT creator_id,count(*)::int n FROM creator_posts GROUP BY creator_id'), rows(s.pool, "SELECT creator_id,amount_cents FROM payout_requests WHERE status='requested'")]);
  if (read) screens.apply(list, await screens.grouped(s.pool, 'creators', null, new Date(0), null, true));
  const byApp = new Map(apps.map(a => [String(a.id), a])), postN = new Map(posts.map(r => [String(r.creator_id), r.n])), asked = new Map(reqs.map(r => [String(r.creator_id), num(r.amount_cents)]));
  const onb = new Map((await require('./onboarding').board(s.pool, "c.status='active'")).map(o => [o.id, o.label]));
  const dels = new Map((await rows(s.pool, 'SELECT creator_id,completed_at FROM deletion_requests')).map(r => [String(r.creator_id), r]));
  const people = [];
  for (const a of apps.filter(x => x.status === 'pending')) {
    const name = [a.data.first_name, a.data.last_name].filter(Boolean).join(' ') || 'Applicant', iv = a.interview_status;
    people.push({ kind: 'application', id: String(a.id), href: `/admin/applications/${a.id}`, name, sub: subOf(a.data), stage: iv ? 'Interview' : 'Applied', photo: '', dot: ['done', 'not_sent'].includes(iv) || !iv ? 'pk' : 'am', flag: ({ done: 'Needs a decision', booked: 'Interview booked', link_sent: 'Link sent', not_sent: 'Email not sent', no_show: 'Missed interview' })[iv] || 'New', last: a.interview_updated_at || a.created_at,
      next: iv === 'done' ? 'Interviewed. Approve them or decline.' : iv === 'booked' ? 'Interview booked.' : iv === 'link_sent' ? 'Interview link sent. Mark it booked once they pick a time.' : iv === 'not_sent' ? 'The interview email did not send. Open the application to send it again.' : iv === 'no_show' ? 'Missed the interview.' : 'New application. Read it and book an interview.' });
  }
  for (const c of list) {
    const m = c.metrics, a = byApp.get(String(c.application_id))?.data, earned = num(m.money.aud?.earned), n = postN.get(String(c.id)) || 0;
    const onboarded = c.agreement_accepted_at && c.password_hash;
    const stage = m.partners || earned ? 'Partner' : m.registrations ? 'Sign-ups' : n || m.clicks ? 'Posting' : onboarded ? 'Onboarding' : 'Approved';
    const ask = asked.get(String(c.id));
    const dot = ask ? 'pk' : c.status !== 'active' ? 'gy' : !c.agreement_accepted_at || !c.password_hash ? 'am' : '';
    people.push({ kind: 'creator', id: String(c.id), onb: onb.get(String(c.id)) || '', href: `/admin/creators/${c.id}`, name: c.display_name, sub: subOf(a), stage, paused: c.status !== 'active', photo: photoOf(c), dot, last: last[c.id] || null,
      flag: dels.has(String(c.id)) ? (dels.get(String(c.id)).completed_at ? 'Erased' : 'Asked to delete') : ask ? 'Asked to be paid' : c.status !== 'active' ? 'Paused' : !c.agreement_accepted_at ? 'Not signed' : !c.password_hash ? 'No password' : '',
      clicks: m.clicks, signups: m.registrations, partners: m.partners, earned: money ? earned : null,
      next: dels.has(String(c.id)) ? (dels.get(String(c.id)).completed_at ? 'Their details were erased at their request.' : 'Asked to delete their account. Erase their data from their profile.') : ask ? `Asked to be paid. Record it once you send it.` : c.status !== 'active' ? 'Paused. Their links do not credit them.' : !c.agreement_accepted_at ? 'Has not signed the agreement.' : !c.password_hash ? 'Has not set a password.' : stage === 'Partner' ? 'Partner.' : stage === 'Sign-ups' ? 'Sending sign-ups. No partner yet.' : stage === 'Posting' ? 'Posting. No sign-ups yet.' : 'Ready to post.' });
  }
  return { money, people, stages: STAGES, applications: people.filter(p => p.kind === 'application').length };
}

// ---- Creator profile
const evText = (e, by) => ({ click: 'Link click', registration: 'Workshop sign-up', attended: 'Attended the workshop', partner: 'Joined as a partner', commission: 'Commission earned', reversal: 'Commission reversed', paid: 'Commission paid' })[e.kind] || e.kind;
// money: false (no View on Payouts) leaves earnings, sales and bank details out of what the page is given.
const NO_EARN = { open: null, totals: { available: 0, owed: 0, pending: 0, next: null }, lines: [] };
async function creatorProfile(s, id, read, money = true) {
  const c = await hub.creatorById(s.store, id);
  read = await screens.on(s.pool, 'creators', read);
  const win = metrics.window(30), at = [win.since, win.until], keys = dayKeys(30);
  const engineDaily = read ? await attrRead.creatorDaily(s.pool, c.id, win) : [];
  const [rep, earn, clicks, regs, postN, latest, bonus, acts] = await Promise.all([portal.report(s.pool, c.id, new URLSearchParams('range=30'), { key: 'creators', read }), payouts.earnings(s.pool, c),
    read ? engineDaily.map(r => ({ d: r.day, n: r.clicks })) : rows(s.pool, `SELECT ${bucket('ts')} AS d,count(*)::int n FROM counted_clicks WHERE creator_id=$1 AND ts>=$2 AND ts<$3 GROUP BY 1`, [c.id, ...at]),
    read ? engineDaily.map(r => ({ d: r.day, n: r.signups })) : rows(s.pool, `SELECT ${bucket('ts')} AS d,count(*)::int n FROM counted_registrations WHERE creator_id=$1 AND ts>=$2 AND ts<$3 GROUP BY 1`, [c.id, ...at]),
    first(s.pool, 'SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1', [c.id]),
    first(s.pool, `SELECT p.posted_at,p.platform,i.id,i.title FROM creator_posts p LEFT JOIN hub_items i ON i.id=p.item_id WHERE p.creator_id=$1 ORDER BY p.posted_at DESC,p.id DESC LIMIT 1`, [c.id]),
    first(s.pool, `SELECT (SELECT count(*)::int FROM payout_requests WHERE creator_id=$1 AND status='paid') paid`, [c.id]),
    d.activity(s, 30, c.id, read)]);
  // Lifetime sign-ups and partners come from the same function as every other screen, so this line cannot drift from the table.
  const life = (await screens.grouped(s.pool, 'creators', c.id, new Date(0), null, read))[c.id] || emptyMetrics();
  bonus.registrations = life.registrations; bonus.partners = life.partners;
  const clickBy = Object.fromEntries(clicks.map(r => [r.d, r.n])), regBy = Object.fromEntries(regs.map(r => [r.d, r.n]));
  let latestClicks = null;
  if (latest?.id) latestClicks = num((await first(s.pool, "SELECT count(*)::int n FROM counted_clicks WHERE creator_id=$1 AND utm->>'utm_content'=$2 AND ts>=$3", [c.id, 'k' + latest.id, latest.posted_at])).n);
  const lastSeen = (await hub.lastActivity(s.pool))[c.id] || null;
  const app = (await s.store.applications()).find(a => String(a.id) === String(c.application_id));
  const deletion = await first(s.pool, 'SELECT requested_at,completed_at,EXISTS(SELECT 1 FROM draft_cleanup f WHERE f.creator_id=r.creator_id) AS files_left FROM deletion_requests r WHERE creator_id=$1', [c.id]);
  // This creator's own rate overrides, newest first, and the standard rate from the terms live now (Settings, Commission).
  const rates = { standard: (await require('../engine/attribution/terms').at(s.pool)).bp, changes: await rows(s.pool, 'SELECT rate_bp,changed_at FROM creator_rate_changes WHERE creator_id=$1 ORDER BY changed_at DESC,id DESC LIMIT 20', [c.id]) };
  return { money, creator: money ? c : { ...c, payout_details_enc: null, payout_last3: null }, deletion, rates, report: money ? rep : { current: { ...rep.current, money: {} }, links: rep.links.map(l => ({ ...l, money: {} })) }, earn: money ? earn : NO_EARN, life: bonus, posts: num(postN.n), latestPost: latest ? { ...latest, clicks: latestClicks } : null, lastSeen, note: hub.readNote(s.store, c), niche: subOf(app?.data), application: app || null, onboarding: await require('./onboarding').state(s, c.id),
    series: { keys, clicks: keys.map(k => clickBy[k] || 0), signups: keys.map(k => regBy[k] || 0) }, activity: money ? acts : acts.map(a => ({ ...a, amount: null })),
    code: await L.publicSlug(s.pool, c), mainLink: await L.mainUrl(s.pool, s.env, c), page: await require('./landing-pages').pageOf(s.pool, c.id), pages: await require('./landing-pages').pickPages(s) };
}

// ---- Workshops: the guest list comes from sign-ups; sessions come from Zoom when there are any.
// The engine's session key for a console session: Zoom sessions are w:<id>, scheduled dates d:<id>; the env date has none of its own.
const sessionKey = x => x.kind === 'zoom' ? 'w:' + x.id : /^d\d+$/.test(x.id) ? 'd:' + x.id.slice(1) : 'none';
// read: flag read_api_workshops. Session counts, the guest list and the by-creator split come from the engine's sign-ups (read.js).
async function workshopsPage(s, sessionId, read) {
  read = await screens.on(s.pool, 'workshops', read);
  // Every scheduled session (full, closed or started included) and the recent ended ones, not only those open for sign-up (workshops-links B2).
  const [ws, zoom, ended, dated] = await Promise.all([nextWorkshop(s), rows(s.pool, "SELECT id,title,starts_at FROM workshops WHERE status='scheduled' AND starts_at IS NOT NULL ORDER BY starts_at"),
    rows(s.pool, "SELECT id,title,starts_at FROM workshops WHERE status='ended' ORDER BY starts_at DESC LIMIT 12"),
    rows(s.pool, "SELECT id,title,starts_at FROM workshop_dates WHERE starts_at > now() - interval '120 days' ORDER BY starts_at")]);
  // Every session we know of: Zoom sessions keep their own registrant list; scheduled dates (and the env date) take sign-ups by time.
  const at = x => +new Date(x), sessions = [...zoom, ...ended].map(w => ({ id: String(w.id), kind: 'zoom', title: w.title, startsAt: new Date(w.starts_at) }));
  const taken = t => sessions.some(x => Math.abs(+x.startsAt - t) < 60000);
  for (const w of dated) if (!taken(at(w.starts_at))) sessions.push({ id: 'd' + w.id, kind: 'date', title: w.title || 'Free live workshop', startsAt: new Date(w.starts_at) });
  if (ws && !ws.zoom && !taken(+ws.startsAt)) sessions.push({ id: 'next', kind: 'date', title: ws.title, startsAt: ws.startsAt });
  sessions.sort((a, b) => a.startsAt - b.startsAt);
  // A sign-up outside Zoom belongs to the first session that starts after it: the one it was signing up for.
  sessions.forEach((x, k) => { x.from = k ? sessions[k - 1].startsAt : null; x.next = !!ws && Math.abs(+x.startsAt - +ws.startsAt) < 60000; });
  const zIds = sessions.filter(x => x.kind === 'zoom').map(x => x.id);
  const zc = zIds.length ? new Map((await rows(s.pool, "SELECT workshop_id::text id,count(*)::int n FROM workshop_registrants WHERE workshop_id=ANY($1::bigint[]) AND status IN ('registered','pending') GROUP BY 1", [zIds])).map(r => [r.id, r.n])) : new Map();
  const ec = read ? await attrRead.adminSessionCounts(s.pool, sessions.map(sessionKey)) : {};
  for (const x of sessions) x.count = read ? ec[sessionKey(x)] || 0 : x.kind === 'zoom' ? zc.get(x.id) || 0
    : (await first(s.pool, 'SELECT count(*)::int n FROM registrations WHERE ts<=$1 AND ($2::timestamptz IS NULL OR ts>$2)', [x.startsAt, x.from])).n;
  const all = sessionId === 'all', pick = all ? null : sessions.find(x => x.id === sessionId) || sessions.find(x => x.next) || null;
  let guests;
  if (read) {
    const list = await attrRead.adminSessionSignups(s.pool, pick ? sessionKey(pick) : null, 500);
    const k = new Map((await rows(s.pool, 'SELECT id,profile_enc,forgotten_at FROM contacts WHERE id=ANY($1::bigint[])', [list.map(r => r.contact_id)])).map(r => [String(r.id), r]));
    guests = list.map(r => ({ id: 's' + r.id, contact: r.contact_id, name: contactName(s, k.get(r.contact_id)?.profile_enc, k.get(r.contact_id)?.forgotten_at) || 'Guest', creatorId: r.creator_id || '', at: r.signed_up_at, attended: r.outcome === 'attended', noShow: r.outcome === 'no_show', joined: r.bought }));
  } else if (pick?.kind === 'zoom') {
    guests = (await rows(s.pool, `SELECT r.id,r.contact_id,r.created_at,r.status,r.outcome,r.last_creator_id,k.profile_enc,k.forgotten_at,(SELECT count(*) FROM payments p WHERE p.contact_id=r.contact_id AND p.status='seat')::int AS bought
      FROM workshop_registrants r JOIN contacts k ON k.id=r.contact_id WHERE r.workshop_id=$1 AND r.status IN ('registered','pending') ORDER BY r.created_at DESC LIMIT 500`, [pick.id]))
      .map(r => ({ id: String(r.id), contact: r.contact_id, name: contactName(s, r.profile_enc, r.forgotten_at) || 'Guest', creatorId: r.last_creator_id ? String(r.last_creator_id) : '', at: r.created_at, attended: r.outcome === 'attended', noShow: r.outcome === 'no_show', joined: r.bought > 0 }));
  } else {
    guests = (await rows(s.pool, `SELECT r.id,r.ts,r.attended_at,r.creator_id,r.payload_enc,r.email_hmac,EXISTS(SELECT 1 FROM payments p WHERE p.email_hmac=r.email_hmac AND p.status='seat') AS bought
      FROM registrations r WHERE ($1::timestamptz IS NULL OR r.ts<=$1) AND ($2::timestamptz IS NULL OR r.ts>$2) ORDER BY r.ts DESC,r.id DESC LIMIT 500`, [pick ? pick.startsAt : null, pick ? pick.from : null]))
      .map(r => ({ id: String(r.id), reg: r.id, name: registrationName(s, r.payload_enc) || 'Guest', creatorId: r.creator_id ? String(r.creator_id) : '', at: r.ts, attended: !!r.attended_at, noShow: false, joined: r.bought }));
  }
  await require('./workshop-page').addAnswers(s, guests);
  const total = all ? guests.length : read ? (await attrRead.adminSessions(s.pool, { since: new Date(0), until: new Date(8.64e15) })).reduce((n, r) => n + r.signups, 0) : (await first(s.pool, 'SELECT count(*)::int n FROM registrations')).n;
  const by = new Map(); for (const g of guests) by.set(g.creatorId, (by.get(g.creatorId) || 0) + 1);
  // The hero counts the next session's own sign-ups, the same number its tile shows.
  const nextCount = sessions.find(x => x.next)?.count ?? null;
  return { next: ws, nextCount, total, all, dates: (await require('./workshop-settings').load(s.pool)).dates, sessions, pick, guests, by: [...by].sort((a, b) => b[1] - a[1]), people: (await creatorsById(s)).by };
}

// ---- Links: one row per creator link with clicks, sign-ups and a sparkline. range: '1' (hours), '7', '30' or 'all' (90 days).
const RANGES = { 1: 1, 7: 7, 30: 30, all: 90 };
// read: flag read_api_links. Each row's clicks and sign-ups come from read.creatorLinks; the sparkline, devices and sources stay raw click facts.
// now: one clock read for the window and its buckets, so they cannot disagree when the hour (or day) turns mid-call.
async function linksPage(s, range, who, read, now = Date.now(), money = true) {
  read = await screens.on(s.pool, 'links', read);
  const days = RANGES[range] || 30, hourly = days === 1, win = metrics.window(days, new Date(now));
  // 24 hour view: 23 whole hours and this one so far, so no bucket holds yesterday's same hour. It ends with the current hour,
  // so a click from the next hour cannot wrap round into the oldest bucket (both use the same HH24 key).
  const hour = Math.floor(now / 3600000) * 3600000, since = hourly ? new Date(hour - 23 * 3600000) : win.since, until = hourly ? new Date(hour + 3600000) : win.until;
  const cut = hourly ? `to_char(ts AT TIME ZONE '${metrics.TZ}','HH24')` : bucket('ts');
  // The 24 hour view runs oldest hour first and ends on the current Brisbane hour, so its last point is now (and partial).
  const hNow = +new Date(now).toLocaleString('en-AU', { timeZone: metrics.TZ, hour: '2-digit', hourCycle: 'h23' });
  const keys = hourly ? Array.from({ length: 24 }, (_, i) => String((hNow + 1 + i) % 24).padStart(2, '0')) : dayKeys(days, new Date(now));
  // Each click's row is its template (a template link click) or its creator link (links.clickLinkSql); a sign-up takes the row of the
  // click that credited it, else the creator's main link.
  const rowOf = k => `CASE WHEN ${k}.link_id IS NULL AND ${k}.link_template_id IS NOT NULL THEN 't'||${k}.link_template_id ELSE 'l'||COALESCE((${L.clickLinkSql(k)})::text,'') END`;
  const [clicks, regs, links, templates, cr, devices, sources] = await Promise.all([
    rows(s.pool, `SELECT creator_id,${rowOf('k')} AS row,${cut} AS k,count(*)::int n FROM counted_clicks k WHERE ts>=$1 AND ts<$2 GROUP BY 1,2,3`, [since, until]),
    rows(s.pool, `SELECT r.creator_id,COALESCE((SELECT ${rowOf('k')} FROM credit_clicks k WHERE k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id AND k.ts<=r.ts ORDER BY k.ts DESC,k.id DESC LIMIT 1),
        'l'||COALESCE((SELECT x.id FROM creator_links x WHERE x.creator_id=r.creator_id AND x.is_default)::text,'')) AS row,${cut.replace(/\bts\b/g, 'r.ts')} AS k,count(*)::int n
      FROM counted_registrations r WHERE r.creator_id IS NOT NULL AND r.ts>=$1 AND r.ts<$2 GROUP BY 1,2,3`, [since, until]),
    rows(s.pool, 'SELECT id,creator_id,label,source,campaign,is_default,created_by,created_at,status FROM creator_links'), rows(s.pool, 'SELECT id,slug,name FROM link_templates'), creatorsById(s),
    rows(s.pool, `SELECT creator_id,${rowOf('k')} AS row,CASE WHEN ua ILIKE '%iPhone%' OR ua ILIKE '%iPad%' THEN 'iPhone and iPad' WHEN ua ILIKE '%Android%' THEN 'Android' WHEN ua='' THEN 'Unknown' ELSE 'Desktop' END AS device,count(*)::int n FROM counted_clicks k WHERE ts>=$1 AND ts<$2 GROUP BY 1,2,3`, [since, until]),
    rows(s.pool, `SELECT creator_id,${rowOf('k')} AS row,COALESCE(NULLIF(utm->>'utm_source',''),'Direct or copied link') AS source,count(*)::int n FROM counted_clicks k WHERE ts>=$1 AND ts<$2 GROUP BY 1,2,3`, [since, until])]);
  const byLink = new Map(links.map(l => [String(l.id), l])), byTemplate = new Map(templates.map(t => [String(t.id), t])), mainOf = new Map(links.filter(l => l.is_default).map(l => [String(l.creator_id), 'l' + l.id]));
  const out = new Map();
  // Named by what the creator called the link, the template's name for a template link, else Main link.
  const row = (cid, key) => {
    const k = `${cid}:${key}`;
    if (!out.has(k)) {
      const c = cr.by.get(String(cid)), slug = c?.slug || c?.code || '', t = key[0] === 't' && byTemplate.get(key.slice(1)), l = !t && byLink.get(key.slice(1));
      out.set(k, { key: k, id: l ? String(l.id) : null, creatorId: String(cid), path: t ? `/w/${t.slug}/${slug}` : L.linkPath(slug, l), title: t ? t.name : l && !l.is_default ? l.label : 'Main link',
        platform: l?.source || '', clicks: 0, signups: 0, series: keys.map(() => 0), devices: {}, sources: {} });
    }
    return out.get(k);
  };
  for (const r of clicks) { const x = row(r.creator_id, r.row), i = keys.indexOf(r.k); x.clicks += r.n; if (i >= 0) x.series[i] += r.n; }
  for (const r of regs) row(r.creator_id, r.row).signups += r.n;
  for (const r of devices) row(r.creator_id, r.row).devices[r.device] = r.n;
  for (const r of sources) row(r.creator_id, r.row).sources[r.source] = r.n;
  if (read) {
    for (const x of out.values()) { x.clicks = 0; x.signups = 0; }
    const at = { since, until };
    for (const c of cr.list) for (const r of await attrRead.creatorLinks(s.pool, c.id, at)) { const x = row(c.id, r.link_id ? 'l' + r.link_id : mainOf.get(String(c.id)) || 'l'); x.clicks += r.clicks; x.signups += r.signups; }
    for (const [k, x] of out) if (!x.clicks && !x.signups && !x.series.some(Boolean)) out.delete(k);
  }
  // A link the team just made shows before its first click, so it can be found and copied again.
  for (const l of links) if (l.created_by === 'owner' && l.status === 'active' && l.created_at >= since) row(l.creator_id, 'l' + l.id);
  const list = [...out.values()].sort((a, b) => b.clicks - a.clicks);
  const total = list.reduce((a, x) => ({ clicks: a.clicks + x.clicks, signups: a.signups + x.signups }), { clicks: 0, signups: 0 });
  return { range: range in RANGES ? String(range) : '30', keys, hourly, links: list, total, people: cr.by, pages: await require('./landing-pages').linkable(s.pool), chain: await creditChain(s, who, cr.by, money), windowDays: (await require('../engine/attribution/terms').at(s.pool)).windowMs / DAY };
}
// Who gets credit, and the last link of that creator this partner's browser clicked. Another creator's later click is on Review sales, not here.
async function creditChain(s, who, by, money) {
  const q = String(who || '').trim().toLowerCase().slice(0, 120);
  const recent = await rows(s.pool, `SELECT p.id,p.ts,p.gross,p.currency,p.touch_method,p.contact_id,k.profile_enc,k.forgotten_at,c.creator_id,c.amount-c.reversed_amount AS commission,c.status,c.payout_request_id,c.payable_at,t.url,t.ts AS touch_ts,p.email_hmac
    FROM payments p LEFT JOIN contacts k ON k.id=p.contact_id LEFT JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed' LEFT JOIN touches t ON t.id=CASE WHEN c.creator_id IS NULL THEN p.last_touch_id
      ELSE (SELECT x.id FROM touches x WHERE x.contact_id=p.contact_id AND x.creator_id=c.creator_id AND x.ts<=p.ts ORDER BY x.ts DESC,x.id DESC LIMIT 1) END
    WHERE p.status='seat' ORDER BY p.ts DESC,p.id DESC LIMIT 60`);
  const named = recent.map(r => ({ ...r, buyer: contactName(s, r.profile_enc, r.forgotten_at) }));
  const mail = q.includes('@') ? s.privacy.email(q) : null;
  const hit = q ? named.find(r => (mail && r.email_hmac === mail) || r.buyer.toLowerCase().includes(q)) : named[0];
  if (!hit) return { q, found: false, recent: named.slice(0, 5).map(r => r.buyer).filter(Boolean) };
  const c = hit.creator_id ? by.get(String(hit.creator_id)) : null;
  return { q, found: true, buyer: hit.buyer || 'A new partner', paymentId: String(hit.id), at: hit.ts, gross: money ? num(hit.gross) : null, currency: hit.currency, method: hit.touch_method, url: hit.url || '', touchAt: hit.touch_ts,
    creator: c ? { id: String(c.id), name: c.display_name, photo: photoOf(c) } : null, commission: money ? num(hit.commission) : null, status: hit.status, requested: !!hit.payout_request_id,
    available: hit.creator_id ? payouts.availableOn({ payable_at: hit.payable_at, payment_ts: hit.ts }) : null, days: hit.touch_ts ? Math.max(0, Math.round((+new Date(hit.ts) - +new Date(hit.touch_ts)) / DAY)) : null };
}

// ---- Payouts: what to pay now (requests, then payable), what is on hold, and what has been paid.
// read: flag read_api_sales moves the "on hold" list to the engine's actions, payable from lock_at. What to pay stays on payouts (phase H).
async function payoutsPage(s, read) {
  read = await screens.on(s.pool, 'sales', read);
  const [{ by }, reqs, q, hold, paidLines] = await Promise.all([creatorsById(s), payouts.requests(s.store), d.toPay(s),
    rows(s.pool, `SELECT c.id,c.creator_id,c.amount-c.reversed_amount AS amount,c.review_status,c.payable_at,p.fee_pending,p.status AS payment_status,p.ts AS payment_ts,p.contact_id,k.profile_enc,k.forgotten_at FROM commissions c JOIN payments p ON p.id=c.payment_id LEFT JOIN contacts k ON k.id=p.contact_id
      WHERE c.status='pending' AND c.payout_request_id IS NULL AND p.status='seat' AND p.currency='aud' ORDER BY p.ts,c.id`),
    rows(s.pool, `SELECT c.id,c.payout_request_id,p.ts AS payment_ts,k.profile_enc,k.forgotten_at FROM commissions c JOIN payments p ON p.id=c.payment_id LEFT JOIN contacts k ON k.id=p.contact_id WHERE c.payout_request_id IS NOT NULL ORDER BY c.id`)]);
  const forSale = new Map(); for (const l of paidLines) if (!forSale.has(String(l.payout_request_id))) forSale.set(String(l.payout_request_id), { buyer: contactName(s, l.profile_enc, l.forgotten_at), on: l.payment_ts });
  // A payable row names the first sale it pays and how many more: the commissions past their hold, not held and not waiting on fees.
  const saleOf = cid => { const due = hold.filter(l => String(l.creator_id) === String(cid) && l.review_status !== 'held' && !l.fee_pending && +payouts.availableOn(l) <= Date.now());
    return due.length ? { buyer: contactName(s, due[0].profile_enc, due[0].forgotten_at), on: due[0].payment_ts, more: due.length - 1 } : null; };
  const open = reqs.filter(r => r.status === 'requested');
  const pay = [
    ...open.map(r => ({ type: 'request', id: String(r.id), creatorId: String(r.creator_id), name: r.display_name, amount: num(r.amount_cents), currency: r.currency, at: r.requested_at, sale: forSale.get(String(r.id)), bank: !!r.details_hash })),
    ...q.payable.map(g => ({ type: 'payable', id: String(g.creator_id), creatorId: String(g.creator_id), name: by.get(String(g.creator_id))?.display_name || 'Creator', amount: g.payable, currency: g.currency, lines: g.lines, at: null, sale: saleOf(g.creator_id), bank: !!by.get(String(g.creator_id))?.payout_details_enc }))];
  // On hold: the date hold (engine lock_at with read_api_sales on), plus lines held for review or waiting on Stripe fees, which are on hold whatever the date.
  const now = Date.now(), base = l => ({ creatorId: String(l.creator_id), name: by.get(String(l.creator_id))?.display_name || 'Creator', amount: num(l.amount), buyer: contactName(s, l.profile_enc, l.forgotten_at), soldAt: l.payment_ts });
  const blocked = hold.filter(l => l.review_status === 'held' || l.fee_pending).map(l => ({ ...base(l), on: null, why: l.review_status === 'held' ? 'review' : 'fees' }));
  const dated = read ? await engineHeld(s, by) : hold.filter(l => l.review_status !== 'held' && !l.fee_pending && +payouts.availableOn(l) > now).map(l => ({ ...base(l), on: payouts.availableOn(l), why: 'date' }));
  const held = [...blocked, ...dated];
  const owedBack = q.groups.filter(g => g.currency === 'aud' && g.payable < 0).map(g => ({ creatorId: String(g.creator_id), name: by.get(String(g.creator_id))?.display_name || 'Creator', amount: -g.payable }));
  const done = reqs.filter(r => r.status === 'paid').map(r => ({ id: String(r.id), creatorId: String(r.creator_id), name: r.display_name, amount: num(r.amount_cents), currency: r.currency, paidAt: r.paid_at, reference: r.reference, sale: forSale.get(String(r.id)) }));
  const below = q.below.map(g => ({ creatorId: String(g.creator_id), name: by.get(String(g.creator_id))?.display_name || 'Creator', amount: g.payable, currency: g.currency, minimum: g.minimum }));
  return { pay, below, hold: held, owedBack, paid: done, people: by };
}

// Pending AUD sale actions whose lock_at is still ahead, soonest first: the engine's "on hold" list.
async function engineHeld(s, by) {
  const now = Date.now(), list = (await attrRead.adminSales(s.pool)).filter(a => a.state === 'PENDING' && a.lock_at && +new Date(a.lock_at) > now && !a.payout_request_id);
  const pay = new Map((await rows(s.pool, `SELECT p.id::text,p.ts,p.currency,k.profile_enc,k.forgotten_at FROM payments p LEFT JOIN contacts k ON k.id=p.contact_id WHERE p.id=ANY($1::bigint[])`, [list.map(a => a.payment_id)])).map(r => [r.id, r]));
  return list.filter(a => pay.get(a.payment_id)?.currency === 'aud').sort((a, b) => +new Date(a.lock_at) - +new Date(b.lock_at)).map(a => { const p = pay.get(a.payment_id);
    return { creatorId: a.creator_id, name: by.get(a.creator_id)?.display_name || 'Creator', amount: num(a.current_amount_cents), on: new Date(a.lock_at), buyer: contactName(s, p.profile_enc, p.forgotten_at), soldAt: p.ts, why: 'date' }; });
}

// ---- Sales: every new partner sale, newest first, with the creator it is credited to and where the commission stands.
// read: flag read_api_sales. Creator, commission and state come from the engine's sale action; on hold until lock_at, not payment time plus hold.
const ENGINE_STATE = (a, now) => !a?.creator_id ? 'none' : a.state === 'REVERSED' ? 'reversed' : a.cleared_at ? 'paid' : a.payout_request_id ? 'requested' : a.lock_at && +new Date(a.lock_at) > now ? 'hold' : 'payable';
async function salesPage(s, read) {
  read = await screens.on(s.pool, 'sales', read);
  const [{ by }, list] = await Promise.all([creatorsById(s), rows(s.pool, `SELECT p.id,p.ts,p.gross,p.currency,p.refunded_amount,k.profile_enc,k.forgotten_at,
      c.creator_id,c.amount-c.reversed_amount AS commission,c.status AS cstatus,c.payout_request_id,c.review_status,c.payable_at,
      (SELECT w.starts_at FROM workshop_registrants r JOIN workshops w ON w.id=r.workshop_id WHERE p.contact_id IS NOT NULL AND r.contact_id=p.contact_id AND w.starts_at<=p.ts ORDER BY w.starts_at DESC LIMIT 1) AS workshop_at
    FROM payments p LEFT JOIN contacts k ON k.id=p.contact_id LEFT JOIN commissions c ON c.payment_id=p.id AND c.status IN ('pending','paid','reversed')
    WHERE p.status='seat' ORDER BY p.ts DESC,p.id DESC LIMIT 500`)]);
  // Payable on the commission's own date (fixed from the hold in force at the sale), as Payouts and the calendar read it.
  const due = r => payouts.availableOn({ payable_at: r.payable_at, payment_ts: r.ts });
  const state = r => !r.creator_id ? 'none' : r.cstatus === 'reversed' ? 'reversed' : r.cstatus === 'paid' ? 'paid' : r.payout_request_id ? 'requested' : +due(r) > Date.now() ? 'hold' : 'payable';
  // A commission held for review is never payable, whichever side the figures come from (payouts.commissionState).
  const reviewed = (r, st) => r.cstatus === 'pending' && r.review_status === 'held' && ['hold', 'payable'].includes(st) ? 'review' : st;
  const act = read ? new Map((await attrRead.adminSales(s.pool)).map(a => [a.payment_id, a])) : null, now = Date.now();
  return { people: by, sales: list.map(r => { const a = act?.get(String(r.id)), base = { id: String(r.id), at: r.ts, amount: num(r.gross) - num(r.refunded_amount), currency: r.currency, buyer: contactName(s, r.profile_enc, r.forgotten_at), workshopAt: r.workshop_at };
    return read ? { ...base, creatorId: a?.creator_id || '', commission: num(a?.current_amount_cents), state: reviewed(r, ENGINE_STATE(a, now)), payableOn: a?.lock_at ? new Date(a.lock_at) : due(r) }
      : { ...base, creatorId: r.creator_id ? String(r.creator_id) : '', commission: num(r.commission), state: reviewed(r, state(r)), payableOn: due(r) }; }) };
}

// CSV dates are the business day in Brisbane, not the UTC day, so an early-morning sale or payout lands on the right day in the books.
const bizDay = t => t ? new Date(t).toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' }) : '';
// Sales export for the owner's books. No buyer names or emails leave in the file; the payment id ties a row back to Stripe.
const CSV_STATE = { none: 'No creator', review: 'Held for review', hold: 'On hold', payable: 'Payable', requested: 'Requested', paid: 'Paid', reversed: 'Reversed' };
function salesCsv({ sales: list, people }) {
  const cell = v => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['sale_id', 'date', 'creator', 'commission_cents', 'commission_status', 'amount_cents', 'currency'];
  return [head, ...list.map(x => [x.id, bizDay(x.at), x.creatorId ? people.get(x.creatorId)?.display_name || 'Creator' : '', x.creatorId ? x.commission : '', CSV_STATE[x.state], x.amount, x.currency])]
    .map(r => r.map(cell).join(',')).join('\n') + '\n';
}

// Payouts tab export. No buyer names leave in the file.
function payoutsCsv(d, tab) {
  const cell = v => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const iso = bizDay;
  const out = tab === 'paid' ? [['payout_id', 'creator', 'paid_on', 'reference', 'amount_cents', 'currency'], ...d.paid.map(p => [p.id, p.name, iso(p.paidAt), p.reference, p.amount, p.currency])]
    : [['creator', 'sold_on', 'payable_from', 'status', 'amount_cents'], ...d.hold.map(h => [h.name, iso(h.soldAt), iso(h.on), { review: 'Held for review', fees: 'Waiting on Stripe fees', date: 'On hold' }[h.why], h.amount])];
  return out.map(r => r.map(cell).join(',')).join('\n') + '\n';
}

// ---- Content gallery: every kit item, hidden ones too, with who posted it and what it brought in.
// read: flag read_api_kit. Clicks and sign-ups per piece come from read.adminCreatives (all time).
async function kitPage(s, read) {
  read = await screens.on(s.pool, 'kit', read);
  const eng = read ? await attrRead.adminCreatives(s.pool, { since: new Date(0), until: new Date(8.64e15) }) : null;
  const [list, usage, perf, posted, joined, { by }] = await Promise.all([hub.items(s.pool, 'content', true), hub.contentUsage(s.pool),
    rows(s.pool, `SELECT substr(utm->>'utm_content',2)::bigint AS id,count(*)::int clicks FROM counted_clicks WHERE utm->>'utm_content' ~ '^k[0-9]{1,18}$' GROUP BY 1`),
    rows(s.pool, 'SELECT item_id::text AS id,creator_id::text AS cid FROM creator_posts GROUP BY 1,2 ORDER BY max(posted_at) DESC'),
    // A sign-up belongs to the creator's latest tagged click on that browser before it, the same rule the creator app uses.
    rows(s.pool, `SELECT substr(tag,2) AS id,count(*)::int n FROM (SELECT DISTINCT ON (r.id) r.id,k.utm->>'utm_content' AS tag FROM counted_registrations r JOIN credit_clicks k
      ON k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id AND k.ts<=r.ts AND k.utm->>'utm_content' ~ '^k[0-9]{1,18}$' ORDER BY r.id,k.ts DESC) x GROUP BY 1`),
    creatorsById(s)]);
  const clicks = new Map(eng ? eng.map(r => [String(r.item_id), r.clicks]) : perf.map(r => [String(r.id), r.clicks])), signups = new Map(eng ? eng.map(r => [String(r.item_id), r.signups]) : joined.map(r => [r.id, r.n])), faces = new Map();
  for (const r of posted) { const c = by.get(r.cid), f = faces.get(r.id) || []; if (c && photoOf(c) && f.length < 3) faces.set(r.id, [...f, { name: c.display_name, photo: photoOf(c) || '' }]); }
  return list.map(i => ({ id: String(i.id), title: i.title, caption: i.body, type: i.item_type, platform: i.platform, visible: i.published, banner: i.banner && i.published, media: i.media_url, kind: i.media_kind, image: i.image_url,
    creators: num(usage[i.id]?.creators), posts: num(usage[i.id]?.n), clicks: clicks.get(String(i.id)) || 0, signups: signups.get(String(i.id)) || 0, faces: faces.get(String(i.id)) || [], createdAt: i.created_at }));
}

// ---- Phase E side by side: each screen's headline figures computed both ways by the same functions the screen calls.
// Read only. tasks is asked quietly so this page writes no audit rows.
async function screensParity(s) {
  const on = await screens.flags(s.pool), sum = (list, k) => list.reduce((n, x) => n + (Number(x[k]) || 0), 0), both = async f => [await f(false), await f(true)];
  const totals = g => { const v = Object.values(g); return { clicks: sum(v, 'clicks'), signups: sum(v, 'registrations'), attended: sum(v, 'attended'), partners: sum(v, 'partners') }; };
  const pair = (label, [a, b], k, cents = false) => ({ label, old: Number(a[k]) || 0, new: Number(b[k]) || 0, cents });
  const counts = async (key, days, keys = ['clicks', 'signups', 'attended', 'partners']) => {
    const w = days ? metrics.window(days) : { since: new Date(0), until: null }, t = await both(r => screens.grouped(s.pool, key, null, w.since, w.until, r).then(totals));
    return keys.map(k => pair({ clicks: 'Clicks', signups: 'Sign-ups', attended: 'Attended', partners: 'New partners' }[k], t, k));
  };
  const out = {};
  out.home = { window: 'Last 30 days', rows: await counts('home', 30) };
  const cr = await both(async r => { const p = (await creatorsPage(s, r)).people.filter(x => x.kind === 'creator'); return { clicks: sum(p, 'clicks'), signups: sum(p, 'signups'), partners: sum(p, 'partners'), earned: sum(p, 'earned') }; });
  out.creators = { window: 'All time, every creator', rows: [pair('Clicks', cr, 'clicks'), pair('Sign-ups', cr, 'signups'), pair('New partners', cr, 'partners'), pair('Commission earned', cr, 'earned', true)] };
  const ws = await both(async r => { const w = await workshopsPage(s, null, r); return { next: w.nextCount || 0, tiles: sum(w.sessions, 'count'), total: w.total, guests: w.guests.length, attended: w.guests.filter(g => g.attended).length, credited: w.guests.filter(g => g.creatorId).length }; });
  out.workshops = { window: 'Sessions on the page', rows: [pair('Next session sign-ups', ws, 'next'), pair('Sign-ups on all session tiles', ws, 'tiles'), pair('All sign-ups', ws, 'total'),
    pair('Guests listed for the open session', ws, 'guests'), pair('Of those, attended', ws, 'attended'), pair('Of those, credited to a creator', ws, 'credited')] };
  const lk = await both(async r => (await linksPage(s, '30', null, r)).total);
  out.links = { window: 'Last 30 days', rows: [pair('Clicks', lk, 'clicks'), pair('Sign-ups', lk, 'signups')] };
  const sl = await both(async r => { const x = (await salesPage(s, r)).sales; const cr = x.filter(y => y.creatorId), aud = cr.filter(y => y.currency === 'aud');
    return { credited: cr.length, none: x.length - cr.length, hold: cr.filter(y => y.state === 'hold').length, payable: cr.filter(y => y.state === 'payable').length, commission: sum(aud.filter(y => y.state !== 'reversed'), 'commission') }; });
  out.sales = { window: 'Every seat sale', rows: [pair('Credited to a creator', sl, 'credited'), pair('No creator', sl, 'none'), pair('On hold', sl, 'hold'), pair('Payable', sl, 'payable'), pair('Commission, AUD', sl, 'commission', true)] };
  const kt = await both(async r => { const k = await kitPage(s, r); return { clicks: sum(k, 'clicks'), signups: sum(k, 'signups') }; });
  out.kit = { window: 'All time, every piece', rows: [pair('Clicks', kt, 'clicks'), pair('Sign-ups', kt, 'signups')] };
  const tk = await both(async r => { const t = await d.tasks(s, { quiet: true, read: r }); return { all: t.length, sales: t.filter(x => x.id.startsWith('sale-')).length }; });
  out.tasks = { window: 'Open now', rows: [pair('Tasks badge', tk, 'all'), pair('Sales with no creator', tk, 'sales')] };
  out.portal_home = { window: 'Last 7 days, all creators added up', rows: await counts('portal_home', 7, ['clicks', 'signups', 'partners']) };
  out.portal_results = { window: 'Last 30 days, all creators added up', rows: await counts('portal_results', 30, ['clicks', 'signups', 'partners']) };
  out.portal_leaderboard = { window: 'Last 30 days, every ranked creator', rows: await counts('portal_leaderboard', 30, ['clicks', 'signups', 'partners']) };
  const team = await both(async r => ({ n: Object.values(await require('./mobile-data').teamStats(s.pool, r)).reduce((a, b) => a + b, 0) }));
  out.mobile = { window: 'Last 30 days, all creators added up', rows: [...await counts('mobile', 30, ['clicks', 'signups', 'partners']), pair('Team sign-ups by creative, 7 days', team, 'n')] };
  out.partner = { window: 'All time, every creator', rows: await counts('partner', 0) };
  return screens.SCREENS.map(x => ({ ...x, on: on.has(x.key), ...out[x.key] }));
}

module.exports = { STAGES, screensParity, creatorsPage, creatorProfile, workshopsPage, linksPage, payoutsPage, payoutsCsv, salesPage, salesCsv, kitPage, evText, subOf };
