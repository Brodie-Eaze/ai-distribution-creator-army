// Page data for Creators, the creator profile, Workshops, Links, Payouts and the Content gallery. Read only, behind the admin session.
const { rows, first, fail, groupedMetrics, emptyMetrics } = require('./store');
const metrics = require('./metrics');
const hub = require('./hub');
const payouts = require('./payouts');
const portal = require('./portal');
const { HOLD } = require('./rules');
const d = require('./console-data');
const { DAY, dayKeys, bucket, num, creatorsById, photoOf, contactName, registrationName, sales, nextWorkshop } = d;

const STAGES = ['Applied', 'Interview', 'Approved', 'Onboarding', 'Posting', 'Sign-ups', 'Partner'];
const subOf = a => [a?.niche, (a?.platforms || []).map(p => p.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ');

// Everyone on the Creators page: applicants waiting on a decision, then creators by how far they have got.
async function creatorsPage(s) {
  const [{ list }, apps, last, posts, reqs] = await Promise.all([creatorsById(s), s.store.applications(), hub.lastActivity(s.pool),
    rows(s.pool, 'SELECT creator_id,count(*)::int n FROM creator_posts GROUP BY creator_id'), rows(s.pool, "SELECT creator_id,amount_cents FROM payout_requests WHERE status='requested'")]);
  const byApp = new Map(apps.map(a => [String(a.id), a])), postN = new Map(posts.map(r => [String(r.creator_id), r.n])), asked = new Map(reqs.map(r => [String(r.creator_id), num(r.amount_cents)]));
  const onb = new Map((await require('./onboarding').board(s.pool, "c.status='active'")).map(o => [o.id, o.label]));
  const people = [];
  for (const a of apps.filter(x => x.status === 'pending')) {
    const name = [a.data.first_name, a.data.last_name].filter(Boolean).join(' ') || 'Applicant', iv = a.interview_status;
    people.push({ kind: 'application', id: String(a.id), href: `/admin/applications/${a.id}`, name, sub: subOf(a.data), stage: iv ? 'Interview' : 'Applied', photo: '', dot: iv === 'done' || !iv ? 'pk' : 'am', flag: ({ done: 'Needs a decision', booked: 'Interview booked', link_sent: 'Link sent', no_show: 'Missed interview' })[iv] || 'New', last: a.interview_updated_at || a.created_at,
      next: iv === 'done' ? 'Interviewed. Approve them or decline.' : iv === 'booked' ? 'Interview booked.' : iv === 'link_sent' ? 'Interview link sent. Mark it booked once they pick a time.' : iv === 'no_show' ? 'Missed the interview.' : 'New application. Read it and book an interview.' });
  }
  for (const c of list) {
    const m = c.metrics, a = byApp.get(String(c.application_id))?.data, earned = num(m.money.aud?.earned), n = postN.get(String(c.id)) || 0;
    const onboarded = c.agreement_accepted_at && c.password_hash;
    const stage = m.partners || earned ? 'Partner' : m.registrations ? 'Sign-ups' : n || m.clicks ? 'Posting' : onboarded ? 'Onboarding' : 'Approved';
    const ask = asked.get(String(c.id));
    const dot = ask ? 'pk' : c.status !== 'active' ? 'gy' : !c.agreement_accepted_at || !c.password_hash ? 'am' : '';
    people.push({ kind: 'creator', id: String(c.id), onb: onb.get(String(c.id)) || '', href: `/admin/creators/${c.id}`, name: c.display_name, sub: subOf(a), stage, paused: c.status !== 'active', photo: photoOf(c), dot, last: last[c.id] || null,
      flag: ask ? 'Asked to be paid' : c.status !== 'active' ? 'Paused' : !c.agreement_accepted_at ? 'Not signed' : !c.password_hash ? 'No password' : '',
      clicks: m.clicks, signups: m.registrations, partners: m.partners, earned,
      next: ask ? `Asked to be paid. Record it once you send it.` : c.status !== 'active' ? 'Paused. Their links do not credit them.' : !c.agreement_accepted_at ? 'Has not signed the agreement.' : !c.password_hash ? 'Has not set a password.' : stage === 'Partner' ? 'Partner.' : stage === 'Sign-ups' ? 'Sending sign-ups. No partner yet.' : stage === 'Posting' ? 'Posting. No sign-ups yet.' : 'Ready to post.' });
  }
  return { people, stages: STAGES, applications: people.filter(p => p.kind === 'application').length };
}

// ---- Creator profile
const evText = (e, by) => ({ click: 'Link click', registration: 'Workshop sign-up', attended: 'Attended the workshop', partner: 'Joined as a partner', commission: 'Commission earned', reversal: 'Commission reversed', paid: 'Commission paid' })[e.kind] || e.kind;
async function creatorProfile(s, id) {
  const c = await hub.creatorById(s.store, id);
  const win = metrics.window(30), at = [win.since, win.until], keys = dayKeys(30);
  const [rep, earn, clicks, regs, postN, latest, bonus, acts] = await Promise.all([portal.report(s.pool, c.id, new URLSearchParams('range=30')), payouts.earnings(s.pool, c),
    rows(s.pool, `SELECT ${bucket('ts')} AS d,count(*)::int n FROM counted_clicks WHERE creator_id=$1 AND ts>=$2 AND ts<$3 GROUP BY 1`, [c.id, ...at]),
    rows(s.pool, `SELECT ${bucket('ts')} AS d,count(*)::int n FROM counted_registrations WHERE creator_id=$1 AND ts>=$2 AND ts<$3 GROUP BY 1`, [c.id, ...at]),
    first(s.pool, 'SELECT count(*)::int n FROM creator_posts WHERE creator_id=$1', [c.id]),
    first(s.pool, `SELECT p.posted_at,p.platform,i.id,i.title FROM creator_posts p LEFT JOIN hub_items i ON i.id=p.item_id WHERE p.creator_id=$1 ORDER BY p.posted_at DESC,p.id DESC LIMIT 1`, [c.id]),
    first(s.pool, `SELECT (SELECT count(*)::int FROM payout_requests WHERE creator_id=$1 AND status='paid') paid`, [c.id]),
    d.activity(s, 30, c.id)]);
  // Lifetime sign-ups and partners come from the same function as every other screen, so this line cannot drift from the table.
  const life = (await groupedMetrics(s.pool, c.id, new Date(0)))[c.id] || emptyMetrics();
  bonus.registrations = life.registrations; bonus.partners = life.partners;
  const clickBy = Object.fromEntries(clicks.map(r => [r.d, r.n])), regBy = Object.fromEntries(regs.map(r => [r.d, r.n]));
  let latestClicks = null;
  if (latest?.id) latestClicks = num((await first(s.pool, "SELECT count(*)::int n FROM counted_clicks WHERE creator_id=$1 AND utm->>'utm_content'=$2 AND ts>=$3", [c.id, 'k' + latest.id, latest.posted_at])).n);
  const lastSeen = (await hub.lastActivity(s.pool))[c.id] || null;
  const app = (await s.store.applications()).find(a => String(a.id) === String(c.application_id));
  return { creator: c, report: rep, earn, life: bonus, posts: num(postN.n), latestPost: latest ? { ...latest, clicks: latestClicks } : null, lastSeen, note: hub.readNote(s.store, c), niche: subOf(app?.data), onboarding: await require('./onboarding').state(s, c.id),
    series: { keys, clicks: keys.map(k => clickBy[k] || 0), signups: keys.map(k => regBy[k] || 0) }, activity: acts };
}

// ---- Workshops: the guest list comes from sign-ups; sessions come from Zoom when there are any.
async function workshopsPage(s, sessionId) {
  const [ws, zoom, ended, dated] = await Promise.all([nextWorkshop(s), require('./workshops').open(s),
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
  for (const x of sessions) x.count = x.kind === 'zoom' ? zc.get(x.id) || 0
    : (await first(s.pool, 'SELECT count(*)::int n FROM registrations WHERE ts<=$1 AND ($2::timestamptz IS NULL OR ts>$2)', [x.startsAt, x.from])).n;
  const all = sessionId === 'all', pick = all ? null : sessions.find(x => x.id === sessionId) || sessions.find(x => x.next) || null;
  let guests;
  if (pick?.kind === 'zoom') {
    guests = (await rows(s.pool, `SELECT r.id,r.created_at,r.status,r.outcome,r.last_creator_id,k.profile_enc,k.forgotten_at,(SELECT count(*) FROM payments p WHERE p.contact_id=r.contact_id AND p.status='seat')::int AS bought
      FROM workshop_registrants r JOIN contacts k ON k.id=r.contact_id WHERE r.workshop_id=$1 AND r.status IN ('registered','pending') ORDER BY r.created_at DESC LIMIT 500`, [pick.id]))
      .map(r => ({ id: String(r.id), name: contactName(s, r.profile_enc, r.forgotten_at) || 'Guest', creatorId: r.last_creator_id ? String(r.last_creator_id) : '', at: r.created_at, attended: r.outcome === 'attended', noShow: r.outcome === 'no_show', joined: r.bought > 0 }));
  } else {
    guests = (await rows(s.pool, `SELECT r.id,r.ts,r.attended_at,r.creator_id,r.payload_enc,r.email_hmac,EXISTS(SELECT 1 FROM payments p WHERE p.email_hmac=r.email_hmac AND p.status='seat') AS bought
      FROM registrations r WHERE ($1::timestamptz IS NULL OR r.ts<=$1) AND ($2::timestamptz IS NULL OR r.ts>$2) ORDER BY r.ts DESC,r.id DESC LIMIT 500`, [pick ? pick.startsAt : null, pick ? pick.from : null]))
      .map(r => ({ id: String(r.id), name: registrationName(s, r.payload_enc) || 'Guest', creatorId: r.creator_id ? String(r.creator_id) : '', at: r.ts, attended: !!r.attended_at, noShow: false, joined: r.bought }));
  }
  const total = all ? guests.length : (await first(s.pool, 'SELECT count(*)::int n FROM registrations')).n;
  const by = new Map(); for (const g of guests) by.set(g.creatorId, (by.get(g.creatorId) || 0) + 1);
  // The hero counts the next session's own sign-ups, the same number its tile shows.
  const nextCount = sessions.find(x => x.next)?.count ?? null;
  return { next: ws, nextCount, total, all, dates: (await require('./workshop-settings').load(s.pool)).dates, sessions, pick, guests, by: [...by].sort((a, b) => b[1] - a[1]), people: (await creatorsById(s)).by };
}

// ---- Links: one row per creator link with clicks, sign-ups and a sparkline. range: '1' (hours), '7', '30' or 'all' (90 days).
const RANGES = { 1: 1, 7: 7, 30: 30, all: 90 };
async function linksPage(s, range, who) {
  const days = RANGES[range] || 30, hourly = days === 1, since = hourly ? new Date(Date.now() - DAY) : metrics.window(days).since; // the 24 hour view is a rolling day, as its label says
  const cut = hourly ? `to_char(ts AT TIME ZONE '${metrics.TZ}','HH24')` : bucket('ts');
  const keys = hourly ? Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0')) : dayKeys(days);
  const [clicks, regs, links, cr, devices, sources] = await Promise.all([
    rows(s.pool, `SELECT creator_id,COALESCE(utm->>'utm_campaign','') AS campaign,${cut} AS k,count(*)::int n FROM counted_clicks WHERE ts>=$1 GROUP BY 1,2,3`, [since]),
    rows(s.pool, `SELECT r.creator_id,COALESCE((SELECT k.utm->>'utm_campaign' FROM counted_clicks k WHERE k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id AND k.ts<=r.ts ORDER BY k.ts DESC LIMIT 1),'') AS campaign,${cut.replace(/\bts\b/g, 'r.ts')} AS k,count(*)::int n
      FROM counted_registrations r WHERE r.creator_id IS NOT NULL AND r.ts>=$1 GROUP BY 1,2,3`, [since]),
    rows(s.pool, 'SELECT creator_id,label,source,campaign FROM creator_links'), creatorsById(s),
    rows(s.pool, `SELECT creator_id,COALESCE(utm->>'utm_campaign','') AS campaign,CASE WHEN ua ILIKE '%iPhone%' OR ua ILIKE '%iPad%' THEN 'iPhone and iPad' WHEN ua ILIKE '%Android%' THEN 'Android' WHEN ua='' THEN 'Unknown' ELSE 'Desktop' END AS device,count(*)::int n FROM counted_clicks WHERE ts>=$1 GROUP BY 1,2,3`, [since]),
    rows(s.pool, `SELECT creator_id,COALESCE(utm->>'utm_campaign','') AS campaign,COALESCE(NULLIF(utm->>'utm_source',''),'Direct or copied link') AS source,count(*)::int n FROM counted_clicks WHERE ts>=$1 GROUP BY 1,2,3`, [since])]);
  const label = new Map(links.map(l => [`${l.creator_id}:${l.campaign}`, l]));
  const out = new Map();
  const row = (cid, camp) => { const k = `${cid}:${camp}`; if (!out.has(k)) { const c = cr.by.get(String(cid)), l = label.get(k); out.set(k, { key: k, creatorId: String(cid), campaign: camp, path: camp ? `/c/${c?.code || ''}?utm_campaign=${camp}` : `/c/${c?.code || ''}`, title: camp ? (l?.label || camp) : 'Main link', platform: l?.source || '', clicks: 0, signups: 0, series: keys.map(() => 0), devices: {}, sources: {} }); } return out.get(k); };
  for (const r of clicks) { const x = row(r.creator_id, r.campaign), i = keys.indexOf(r.k); x.clicks += r.n; if (i >= 0) x.series[i] += r.n; }
  for (const r of regs) row(r.creator_id, r.campaign).signups += r.n;
  for (const r of devices) row(r.creator_id, r.campaign).devices[r.device] = r.n;
  for (const r of sources) row(r.creator_id, r.campaign).sources[r.source] = r.n;
  const list = [...out.values()].sort((a, b) => b.clicks - a.clicks);
  const total = list.reduce((a, x) => ({ clicks: a.clicks + x.clicks, signups: a.signups + x.signups }), { clicks: 0, signups: 0 });
  return { range: range in RANGES ? String(range) : '30', keys, hourly, links: list, total, people: cr.by, chain: await creditChain(s, who, cr.by) };
}
// Who gets credit: the last creator link a new partner clicked before buying, read from the sale's own touch.
async function creditChain(s, who, by) {
  const q = String(who || '').trim().toLowerCase().slice(0, 120);
  const recent = await rows(s.pool, `SELECT p.id,p.ts,p.gross,p.currency,p.touch_method,p.contact_id,k.profile_enc,k.forgotten_at,c.creator_id,c.amount-c.reversed_amount AS commission,c.status,c.payout_request_id,t.url,t.ts AS touch_ts,p.email_hmac
    FROM payments p LEFT JOIN contacts k ON k.id=p.contact_id LEFT JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed' LEFT JOIN touches t ON t.id=p.last_touch_id
    WHERE p.status='seat' ORDER BY p.ts DESC,p.id DESC LIMIT 60`);
  const named = recent.map(r => ({ ...r, buyer: contactName(s, r.profile_enc, r.forgotten_at) }));
  const mail = q.includes('@') ? s.privacy.email(q) : null;
  const hit = q ? named.find(r => (mail && r.email_hmac === mail) || r.buyer.toLowerCase().includes(q)) : named[0];
  if (!hit) return { q, found: false, recent: named.slice(0, 5).map(r => r.buyer).filter(Boolean) };
  const c = hit.creator_id ? by.get(String(hit.creator_id)) : null;
  return { q, found: true, buyer: hit.buyer || 'A new partner', paymentId: String(hit.id), at: hit.ts, gross: num(hit.gross), currency: hit.currency, method: hit.touch_method, url: hit.url || '', touchAt: hit.touch_ts,
    creator: c ? { id: String(c.id), name: c.display_name, photo: photoOf(c) } : null, commission: num(hit.commission), status: hit.status, requested: !!hit.payout_request_id,
    available: hit.creator_id ? new Date(+new Date(hit.ts) + HOLD) : null, days: hit.touch_ts ? Math.max(0, Math.round((+new Date(hit.ts) - +new Date(hit.touch_ts)) / DAY)) : null };
}

// ---- Payouts: what to pay now (requests, then payable), what is on hold, and what has been paid.
async function payoutsPage(s) {
  const [{ by }, reqs, groups, hold, paidLines] = await Promise.all([creatorsById(s), payouts.requests(s.store), hub.pendingPayouts(s.store),
    rows(s.pool, `SELECT c.id,c.creator_id,c.amount-c.reversed_amount AS amount,p.ts AS payment_ts,p.contact_id,k.profile_enc,k.forgotten_at FROM commissions c JOIN payments p ON p.id=c.payment_id LEFT JOIN contacts k ON k.id=p.contact_id
      WHERE c.status='pending' AND c.payout_request_id IS NULL AND p.status='seat' AND p.currency='aud' ORDER BY p.ts,c.id`),
    rows(s.pool, `SELECT c.id,c.payout_request_id,p.ts AS payment_ts,k.profile_enc,k.forgotten_at FROM commissions c JOIN payments p ON p.id=c.payment_id LEFT JOIN contacts k ON k.id=p.contact_id WHERE c.payout_request_id IS NOT NULL ORDER BY c.id`)]);
  const forSale = new Map(); for (const l of paidLines) if (!forSale.has(String(l.payout_request_id))) forSale.set(String(l.payout_request_id), { buyer: contactName(s, l.profile_enc, l.forgotten_at), on: l.payment_ts });
  const open = reqs.filter(r => r.status === 'requested'), asked = new Set(open.map(r => String(r.creator_id)));
  const pay = [
    ...open.map(r => ({ type: 'request', id: String(r.id), creatorId: String(r.creator_id), name: r.display_name, amount: num(r.amount_cents), currency: r.currency, at: r.requested_at, sale: forSale.get(String(r.id)), bank: !!r.details_hash })),
    ...groups.filter(g => g.payable > 0 && !asked.has(String(g.creator_id)) && g.currency === 'aud').map(g => ({ type: 'payable', id: String(g.creator_id), creatorId: String(g.creator_id), name: by.get(String(g.creator_id))?.display_name || 'Creator', amount: g.payable, currency: g.currency, at: null, bank: !!by.get(String(g.creator_id))?.payout_details_enc }))];
  const held = hold.filter(l => +new Date(l.payment_ts) + HOLD > Date.now()).map(l => ({ creatorId: String(l.creator_id), name: by.get(String(l.creator_id))?.display_name || 'Creator', amount: num(l.amount), on: new Date(+new Date(l.payment_ts) + HOLD), buyer: contactName(s, l.profile_enc, l.forgotten_at), soldAt: l.payment_ts }));
  const done = reqs.filter(r => r.status === 'paid').map(r => ({ id: String(r.id), creatorId: String(r.creator_id), name: r.display_name, amount: num(r.amount_cents), currency: r.currency, paidAt: r.paid_at, reference: r.reference, sale: forSale.get(String(r.id)) }));
  return { pay, hold: held, paid: done, people: by };
}

// ---- Sales: every new partner sale, newest first, with the creator it is credited to and where the commission stands.
async function salesPage(s) {
  const [{ by }, list] = await Promise.all([creatorsById(s), rows(s.pool, `SELECT p.id,p.ts,p.gross,p.currency,p.refunded_amount,k.profile_enc,k.forgotten_at,
      c.creator_id,c.amount-c.reversed_amount AS commission,c.status AS cstatus,c.payout_request_id,
      (SELECT w.starts_at FROM workshop_registrants r JOIN workshops w ON w.id=r.workshop_id WHERE p.contact_id IS NOT NULL AND r.contact_id=p.contact_id AND w.starts_at<=p.ts ORDER BY w.starts_at DESC LIMIT 1) AS workshop_at
    FROM payments p LEFT JOIN contacts k ON k.id=p.contact_id LEFT JOIN commissions c ON c.payment_id=p.id AND c.status IN ('pending','paid','reversed')
    WHERE p.status='seat' ORDER BY p.ts DESC,p.id DESC LIMIT 500`)]);
  const state = r => !r.creator_id ? 'none' : r.cstatus === 'reversed' ? 'reversed' : r.cstatus === 'paid' ? 'paid' : r.payout_request_id ? 'requested' : +new Date(r.ts) + HOLD > Date.now() ? 'hold' : 'payable';
  return { people: by, sales: list.map(r => ({ id: String(r.id), at: r.ts, amount: num(r.gross) - num(r.refunded_amount), currency: r.currency, buyer: contactName(s, r.profile_enc, r.forgotten_at),
    creatorId: r.creator_id ? String(r.creator_id) : '', commission: num(r.commission), state: state(r), payableOn: new Date(+new Date(r.ts) + HOLD), workshopAt: r.workshop_at })) };
}

// Sales export for the owner's books. No buyer names or emails leave in the file; the payment id ties a row back to Stripe.
const CSV_STATE = { none: 'No creator', hold: 'On hold', payable: 'Payable', requested: 'Requested', paid: 'Paid', reversed: 'Reversed' };
function salesCsv({ sales: list, people }) {
  const cell = v => { const t = String(v ?? ''); return /^[=+\-@\t\r]/.test(t) ? `"'${t.replace(/"/g, '""')}"` : /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const head = ['sale_id', 'date', 'creator', 'commission_cents', 'commission_status', 'amount_cents', 'currency'];
  return [head, ...list.map(x => [x.id, new Date(x.at).toISOString().slice(0, 10), x.creatorId ? people.get(x.creatorId)?.display_name || 'Creator' : '', x.creatorId ? x.commission : '', CSV_STATE[x.state], x.amount, x.currency])]
    .map(r => r.map(cell).join(',')).join('\n') + '\n';
}

// ---- Content gallery: every kit item, hidden ones too, with who posted it and what it brought in.
async function kitPage(s) {
  const [list, usage, perf, posted, joined, { by }] = await Promise.all([hub.items(s.pool, 'content', true), hub.contentUsage(s.pool),
    rows(s.pool, `SELECT substr(utm->>'utm_content',2)::bigint AS id,count(*)::int clicks FROM counted_clicks WHERE utm->>'utm_content' ~ '^k[0-9]{1,18}$' GROUP BY 1`),
    rows(s.pool, 'SELECT item_id::text AS id,creator_id::text AS cid FROM creator_posts GROUP BY 1,2 ORDER BY max(posted_at) DESC'),
    // A sign-up belongs to the creator's latest tagged click on that browser before it, the same rule the creator app uses.
    rows(s.pool, `SELECT substr(tag,2) AS id,count(*)::int n FROM (SELECT DISTINCT ON (r.id) r.id,k.utm->>'utm_content' AS tag FROM counted_registrations r JOIN counted_clicks k
      ON k.cookie_id=r.cookie_id AND k.creator_id=r.creator_id AND k.ts<=r.ts AND k.utm->>'utm_content' ~ '^k[0-9]{1,18}$' ORDER BY r.id,k.ts DESC) x GROUP BY 1`),
    creatorsById(s)]);
  const clicks = new Map(perf.map(r => [String(r.id), r.clicks])), signups = new Map(joined.map(r => [r.id, r.n])), faces = new Map();
  for (const r of posted) { const c = by.get(r.cid), f = faces.get(r.id) || []; if (c && photoOf(c) && f.length < 3) faces.set(r.id, [...f, { name: c.display_name, photo: photoOf(c) || '' }]); }
  return list.map(i => ({ id: String(i.id), title: i.title, caption: i.body, type: i.item_type, platform: i.platform, visible: i.published, banner: i.banner && i.published, media: i.media_url, kind: i.media_kind, image: i.image_url,
    creators: num(usage[i.id]?.creators), posts: num(usage[i.id]?.n), clicks: clicks.get(String(i.id)) || 0, signups: signups.get(String(i.id)) || 0, faces: faces.get(String(i.id)) || [], createdAt: i.created_at }));
}

module.exports = { STAGES, creatorsPage, creatorProfile, workshopsPage, linksPage, payoutsPage, salesPage, salesCsv, kitPage, evText, subOf };
