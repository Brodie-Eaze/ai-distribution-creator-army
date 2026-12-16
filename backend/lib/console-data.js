// Read side of the owner console pages (Home, Creators, Workshops, Links, Payouts, Tasks, Content).
// Everything here is a SELECT over data that already exists, behind the admin session. Nothing moves money and nothing is invented:
// when a figure has no source it is simply not returned, and the view shows an honest empty state.
const { rows, first, emptyMetrics } = require('./store');
const hub = require('./hub');
const payouts = require('./payouts');
const { HOLD } = require('./rules');

const metrics = require('./metrics');
const screens = require('../engine/attribution/screens');
const { DAY, TZ, dayKey, dayKeys } = metrics;
const bucket = col => metrics.dayOf(col);
const num = v => Number(v) || 0;

// Everyone who is or was a creator, with the lifetime figures store.creators already works out.
async function creatorsById(s) {
  const list = await s.store.creators();
  return { list, by: new Map(list.map(c => [String(c.id), c])) };
}
const photoOf = c => c?.photo_url || '';

// A buyer or guest name for the owner only. Never logged; a forgotten contact has no name.
function contactName(s, enc, forgotten) {
  if (!enc || forgotten) return '';
  try { const p = JSON.parse(s.privacy.decrypt(enc, 'contacts.profile_enc')); return [p.first_name, p.last_name].filter(Boolean).join(' ').trim(); } catch { return ''; }
}
function registrationName(s, enc) {
  try { const p = JSON.parse(s.privacy.decrypt(enc, 'registrations.payload_enc')); return [p.first_name, p.last_name].filter(Boolean).join(' ').trim(); } catch { return ''; }
}

// New partner sales credited to a creator, oldest first. One row per payment still standing after refunds.
async function sales(s, since, until = null) {
  const list = await rows(s.pool, `SELECT p.id,p.ts,p.gross,p.net,p.currency,p.contact_id,p.fee_pending,p.status AS payment_status,c.creator_id,c.amount-c.reversed_amount AS commission,c.status,c.payout_request_id,k.profile_enc,k.forgotten_at
    FROM payments p JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed' LEFT JOIN contacts k ON k.id=p.contact_id
    WHERE p.status='seat' AND p.gross>p.refunded_amount+p.disputed_amount AND p.ts>=$1 AND ($2::timestamptz IS NULL OR p.ts<$2) ORDER BY p.ts,p.id`, [since, until]);
  return list.map(r => ({ id: String(r.id), ts: r.ts, day: dayKey(r.ts), gross: num(r.gross), currency: r.currency, creatorId: String(r.creator_id), commission: num(r.commission), status: r.status,
    paymentTs: r.ts, feePending: r.fee_pending, requestId: r.payout_request_id, buyer: contactName(s, r.profile_enc, r.forgotten_at) }));
}
// Payments with no creator on them, for the Tasks "assign" item and the Sales line. No buyer identity beyond a name for the owner.
async function unassigned(s) { return require('./unattributed').queue(s.store); }

// Latest things that happened, newest first. Used by Home, the bell and the creator Activity tab.
// read: sign-ups come from the engine (read.adminSessionSignups, counted ones only) instead of counted_registrations.
async function activity(s, limit = 7, creatorId = null, read = false) {
  const cid = creatorId ? String(creatorId) : null;
  const engineSignups = read ? (await require('../engine/attribution/read').adminSessionSignups(s.pool, null, 500)).filter(r => r.creator_id && (!cid || r.creator_id === cid)).slice(0, limit) : [];
  const list = await rows(s.pool, `SELECT * FROM (
      SELECT 'sale' AS kind,p.ts,c.creator_id,p.gross AS amount,p.currency,p.contact_id,NULL::text AS payload FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status<>'clawback_owed' AND p.status='seat'
      UNION ALL SELECT 'signup',r.ts,r.creator_id,NULL,NULL,NULL,r.payload_enc FROM counted_registrations r WHERE r.creator_id IS NOT NULL AND NOT $3
      UNION ALL SELECT 'signup',e.ts,e.creator_id,NULL,NULL,e.contact_id,NULL FROM unnest($4::timestamptz[],$5::bigint[],$6::bigint[]) e(ts,creator_id,contact_id)
      UNION ALL SELECT 'request',q.requested_at,q.creator_id,q.amount_cents,q.currency,NULL,NULL FROM payout_requests q
      UNION ALL SELECT 'paid',q.paid_at,q.creator_id,q.amount_cents,q.currency,NULL,NULL FROM payout_requests q WHERE q.status='paid' AND q.paid_at IS NOT NULL) x
    WHERE ($1::bigint IS NULL OR creator_id=$1) ORDER BY ts DESC LIMIT $2`, [cid, limit, read, engineSignups.map(r => r.signed_up_at), engineSignups.map(r => r.creator_id), engineSignups.map(r => r.contact_id)]);
  const contacts = new Map((await rows(s.pool, 'SELECT id,profile_enc,forgotten_at FROM contacts WHERE id=ANY($1::bigint[])', [list.filter(r => r.contact_id).map(r => String(r.contact_id))])).map(r => [String(r.id), r]));
  return list.map(r => ({ kind: r.kind, ts: r.ts, creatorId: r.creator_id ? String(r.creator_id) : '', amount: r.amount == null ? null : num(r.amount), currency: r.currency || 'aud',
    guest: r.kind === 'signup' ? (r.payload ? registrationName(s, r.payload) : contactName(s, contacts.get(String(r.contact_id))?.profile_enc, contacts.get(String(r.contact_id))?.forgotten_at)) : r.kind === 'sale' ? contactName(s, contacts.get(String(r.contact_id))?.profile_enc, contacts.get(String(r.contact_id))?.forgotten_at) : '' }));
}

// Upcoming workshops: the open Zoom sessions when there are any, otherwise the dates the owner set in Workshops (workshop_dates,
// else NEXT_WORKSHOP). Home, the nav, /w/ and /hub/workshops all read this one list.
async function upcomingWorkshops(s) {
  const zoom = (await require('./workshops').open(s)).filter(w => +new Date(w.starts_at) > Date.now());
  if (zoom.length) return zoom.map(z => ({ id: String(z.id), title: z.title, startsAt: new Date(z.starts_at), zoom: true }));
  const dates = await rows(s.pool, 'SELECT starts_at,title FROM workshop_dates WHERE starts_at > now() ORDER BY starts_at');
  if (dates.length) return dates.map(d => ({ id: '', title: d.title || 'Free live workshop', startsAt: new Date(d.starts_at), zoom: false }));
  const [iso, ...label] = String(s.env.NEXT_WORKSHOP || '').split('|'), at = new Date((iso || '').trim());
  return Number.isNaN(+at) || +at <= Date.now() ? [] : [{ id: '', title: label.join('|').trim() || 'Free live workshop', startsAt: at, zoom: false }];
}
const nextWorkshop = async s => (await upcomingWorkshops(s))[0] || null;

// ---- Tasks: one list for the Tasks page, the Home "Needs you" block and the sidebar badge.
// Each task carries the real action that finishes it: a link, or a POST the page renders as a form with the CSRF token.
// quiet: a count for the sidebar badge, so it writes no audit rows. It is the same list Home and Tasks show.
// read: flag read_api_tasks. "Sale has no creator" items are seat sales with no live engine sale action (read.adminUnplaced).
// money: false leaves amounts out, for someone without Payouts.
async function tasks(s, { quiet = false, read, money = true } = {}) {
  read = await screens.on(s.pool, 'tasks', read);
  const out = [];
  const { by } = await creatorsById(s);
  const who = id => { const c = by.get(String(id)); return c ? { id: String(c.id), name: c.display_name, photo: photoOf(c) } : null; };
  const apps = (await s.store.applications()).filter(a => a.status === 'pending');
  for (const a of apps) {
    const name = [a.data.first_name, a.data.last_name].filter(Boolean).join(' ') || 'Applicant', iv = a.interview_status, href = `/admin/applications/${a.id}`;
    const sub = [a.data.niche, (a.data.platforms || []).map(p => p.name).filter(Boolean).join(', ')].filter(Boolean).join(' · ');
    if (iv === 'done') out.push({ id: 'app-' + a.id, group: 'Decide', title: `${name} was interviewed. Approve or decline.`, state: 'Decide', dot: 'pk', ts: a.interview_updated_at || a.created_at, name, body: `${name} had an interview. ${sub ? sub + '. ' : ''}${a.interview_notes ? 'Your notes are on the application.' : 'Add notes on the application if you have them.'}`, href,
      act: { label: 'Open application', href } });
    else if (iv === 'booked') out.push({ id: 'app-' + a.id, group: 'Decide', title: `${name} has an interview booked`, state: 'Booked', dot: 'am', ts: a.interview_updated_at || a.created_at, name, body: `${name} is booked in for an interview. Approve or decline after the call.`, href, act: { label: 'Open application', href } });
    else if (iv === 'link_sent') out.push({ id: 'app-' + a.id, group: 'Decide', title: `${name} was sent the interview link`, state: 'Link sent', dot: 'am', ts: a.interview_updated_at || a.created_at, name, body: 'Mark it booked once they pick a time.', href, act: { label: 'Open application', href } });
    else if (iv === 'not_sent') out.push({ id: 'app-' + a.id, group: 'Decide', title: `The interview email to ${name} did not send`, state: 'Not sent', dot: 'pk', ts: a.interview_updated_at || a.created_at, name, body: 'Open the application to see why and send it again.', href, act: { label: 'Open application', href } });
    else out.push({ id: 'app-' + a.id, group: 'Decide', title: `${name} applied`, state: iv === 'no_show' ? 'No show' : 'Review', dot: 'pk', ts: a.created_at, name, body: iv === 'no_show' ? `${name} missed the interview. Send the link again or decline.` : `New application${sub ? ': ' + sub : ''}. Read it and book an interview.`, href, act: { label: 'Review application', href } });
  }
  const un = read ? (await require('../engine/attribution/read').adminUnplaced(s.pool)).map(r => ({ ...r, gross: num(r.gross) })) : await unassigned(s);
  for (const p of un.filter(x => !x.fee_pending).slice(0, 20)) out.push({ id: 'sale-' + p.id, group: 'Decide', title: money ? `${require('./portal-views').money(p.gross, p.currency)} new sale has no creator` : 'A new sale has no creator', state: 'Assign', dot: 'pk', ts: p.ts, name: '',
    body: 'No creator link was clicked inside the window before this sale. Assign a creator or leave it as a direct sale.', href: '/admin/unattributed', act: { label: 'Assign creator', href: '/admin/unattributed' } });
  for (const x of await require('./plans').waiting(s.pool)) { const c = who(x.creator_id); out.push({ id: 'draft-' + x.id, group: 'Decide', title: `${c?.name || 'A creator'} sent a draft: ${x.title}`.slice(0, 140), state: require('./plans').overdue(x.created_at) ? 'Overdue' : 'Review', dot: 'pk', ts: x.created_at, name: c?.name || '', creator: c,
    body: x.version > 1 ? `Version ${x.version}. Approve it, or say what still needs to change.` : 'Approve it, or say what needs to change.', href: `/admin/drafts/${x.id}`, act: { label: 'Review draft', href: `/admin/drafts/${x.id}` } }); }
  if (un.total > 20) out.push({ id: 'sales-more', group: 'Decide', title: `${un.total - 20} more sales have no creator`, state: 'Assign', dot: 'pk', ts: un.at(-1).ts, name: '', body: 'Older sales no creator link could claim.', href: '/admin/unattributed', act: { label: 'Open sales', href: '/admin/unattributed' } });
  const reqs = (await payouts.requests(s.store)).filter(r => r.status === 'requested');
  for (const r of reqs) { const c = who(r.creator_id); out.push({ id: 'pay-' + r.id, group: 'Pay', title: `${r.display_name} asked to be paid${money ? ' ' + require('./portal-views').money(Number(r.amount_cents), r.currency) : ''}`, state: 'Pay', dot: 'pk', ts: r.requested_at, name: r.display_name, creator: c,
    body: 'Send the transfer from your bank, then record it here. This app never moves money.', href: '/admin/payouts', act: { label: 'Record as paid', href: '/admin/payouts#pay-request-' + r.id } }); }
  // Review (spec 7.5): a held commission is never payable and a payment Stripe could not match to the seat has no commission, until the owner decides.
  const rv = await first(s.pool, `SELECT h.held,h.held_ts,(SELECT count(*)::int FROM payments WHERE status='needs_review') pays,(SELECT min(ts) FROM payments WHERE status='needs_review') pays_ts
    FROM (SELECT count(*)::int held,min(c.ts) held_ts FROM commissions c WHERE c.status<>'clawback_owed' AND (c.review_status='held' AND c.status='pending' OR ${require('./payments').UNANSWERED})) h`);
  if (rv.pays) out.push({ id: 'review-payments', group: 'Decide', title: `${rv.pays === 1 ? 'A payment needs' : rv.pays + ' payments need'} checking before anyone earns commission`, state: 'Review', dot: 'pk', ts: rv.pays_ts, name: '',
    body: 'Stripe did not match these to the partner seat product. Count each one as a seat, or leave it.', href: '/admin/commissions', act: { label: 'Review payments', href: '/admin/commissions' } });
  for (const [href, title, act] of (await require('./content').attention(s.pool)).filter(a => !a[0].startsWith('/admin/connectors')))
    out.push({ id: 'content-' + href, group: 'Decide', title, state: 'Content', dot: 'am', ts: new Date(), name: '', body: act + '.', href, act: { label: 'Open', href } });
  if (rv.held) out.push({ id: 'review-held', group: 'Decide', title: `${rv.held === 1 ? 'A commission needs' : rv.held + ' commissions need'} your review`, state: 'Review', dot: 'pk', ts: rv.held_ts, name: '',
    body: 'Held commissions are never paid until you approve or void them. A decided one is listed when a new record arrives.', href: '/admin/commissions', act: { label: 'Review held sales', href: '/admin/commissions' } });
  const stuck = await hub.attention(s.store);
  for (const c of stuck) {
    const why = c.why.includes('agreement not accepted') ? 'has not signed the agreement' : c.why.includes('no password set') ? 'has no password' : null;
    if (!why) continue;
    out.push({ id: 'fix-' + c.id, group: 'Fix', title: `${c.display_name} ${why}`, state: `Waiting on ${String(c.display_name).split(' ')[0]}`, dot: 'am', ts: c.created_at, name: c.display_name, creator: who(c.id),
      body: `${c.display_name} cannot see their earnings until this is done. A fresh invite goes out with new links, and the old ones stop working.`, href: `/admin/creators/${c.id}`,
      act: { label: 'Resend invite', post: '/admin/creators/bulk', fields: { one: `remind:${c.id}`, back: '/admin/tasks' } } });
  }
  // Setup (spec 3.4): approved more than 10 days ago with the agreement or rules check still open, and money waiting with no payout details.
  const att = await require('./onboarding').needsAttention(s.pool);
  for (const o of att.stuck) { const c = who(o.id); if (c) out.push({ id: 'setup-' + o.id, group: 'Fix', title: `${c.name} is stuck in setup`, state: o.label, dot: 'am', ts: o.created_at, name: c.name, creator: c,
    body: `${c.name} was approved more than 10 days ago and has not finished the agreement or the rules check.`, href: `/admin/creators/${o.id}`, act: { label: 'Open creator', href: `/admin/creators/${o.id}` } }); }
  for (const id of att.no_payout) { const c = who(id); if (c) out.push({ id: 'nopayout-' + id, group: 'Fix', title: `${c.name} has commission but no payout details`, state: `Waiting on ${String(c.name).split(' ')[0]}`, dot: 'am', ts: new Date(), name: c.name, creator: c,
    body: 'They cannot be paid until they add payout and tax details.', href: `/admin/creators/${id}`, act: { label: 'Open creator', href: `/admin/creators/${id}` } }); }
  for (const t of await require('./workflows').taskList(s, { quiet })) out.push({ id: 'wf-' + t.id, group: 'Decide', title: String(t.title).split('\n')[0].slice(0, 140), state: t.kind === 'approval' ? 'Approval' : 'Task', dot: 'pk', ts: t.due_at, name: '', creator: t.creator_id ? who(t.creator_id) : null,
    body: `From the workflow ${t.workflow_name}.`, href: `/admin/workflows/${t.workflow_id}`,
    act: t.kind === 'approval' ? { label: 'Approve', post: `/admin/tasks/${t.id}/approve` } : { label: 'Done', post: `/admin/tasks/${t.id}/done` }, alt: t.kind === 'approval' ? { label: 'Reject', post: `/admin/tasks/${t.id}/reject` } : null });
  // A workflow alert about someone who already has a task here says the same thing twice, so it is left out of this list.
  const named = out.map(t => t.name || t.creator?.name).filter(Boolean);
  for (const al of (await require('./workflows').ownerAttention(s, { quiet })).alerts) if (!named.some(n => String(al.text).startsWith(n))) out.push({ id: 'al-' + al.id, group: 'Fix', title: String(al.text).split('\n')[0].slice(0, 140).replace(/\.$/, ''), state: 'Alert', dot: 'am', ts: al.created_at, name: '',
    body: String(al.text).slice(0, 600), href: al.run_id ? `/admin/workflows` : '', act: { label: 'Mark read', post: `/admin/tasks/${al.id}/read-alert` } });
  // Someone is invited but Google sign-in is off, so nobody can join. Shown only then, so a fresh install stays quiet.
  if ((await first(s.pool, "SELECT count(*)::int n FROM staff WHERE status='invited'")).n && !(await require('./google-auth').credentials(s)))
    out.push({ id: 'google-signin', group: 'Fix', title: 'Connect Google sign-in so your team can join', state: 'Connect', dot: 'am', ts: new Date(), name: '', body: 'Invites are out, but no one can accept them until Google sign-in is connected.',
      href: '/admin/connectors/integrations', act: { label: 'Connect Google sign-in', href: '/admin/connectors/integrations' } });
  const order = { Decide: 0, Pay: 1, Fix: 2 };
  return out.sort((a, b) => order[a.group] - order[b.group] || +new Date(a.ts || 0) - +new Date(b.ts || 0));
}

// What the owner has to pay now: every open request, then each creator without one whose payable lines (net of owed back) are above zero.
// Home "Pay" and the Payouts "To pay" list both come from here, so they always agree.
async function toPay(s, groups = null) {
  const [g, open] = await Promise.all([groups || hub.pendingPayouts(s.store), rows(s.pool, "SELECT * FROM payout_requests WHERE status='requested' ORDER BY requested_at,id")]);
  const asked = new Set(open.map(r => String(r.creator_id)));
  const due = g.filter(x => x.payable > 0 && x.currency === 'aud' && !asked.has(String(x.creator_id)));
  return { groups: g, open, payable: due.filter(x => !x.below), below: due.filter(x => x.below) };
}
// Money owed to creators: ready (exactly Payouts "To pay"), on hold (date, Stripe fees or review), and money creators owe back.
async function owed(s) {
  const q = await toPay(s), aud = q.groups.filter(g => g.currency === 'aud');
  const ready = q.open.filter(r => r.currency === 'aud').reduce((n, r) => n + num(r.amount_cents), 0) + q.payable.reduce((n, g) => n + g.payable, 0);
  const hold = aud.reduce((n, g) => n + g.held + g.waiting + g.review, 0), review = aud.reduce((n, g) => n + g.review, 0), waiting = aud.reduce((n, g) => n + g.waiting, 0);
  const back = aud.reduce((n, g) => n + Math.max(0, g.owed - Math.max(0, g.payable + g.owed)), 0);
  const lines = await rows(s.pool, `SELECT c.id,c.creator_id,c.amount-c.reversed_amount AS amount,COALESCE(c.payable_at,p.ts+$1::interval) AS on FROM commissions c JOIN payments p ON p.id=c.payment_id
    WHERE c.status='pending' AND c.payout_request_id IS NULL AND p.status='seat' AND p.currency='aud' AND NOT p.fee_pending AND c.review_status IS DISTINCT FROM 'held' ORDER BY 4,c.id`, [`${HOLD / 1000} seconds`]);
  const next = lines.filter(l => +new Date(l.on) > Date.now()).slice(0, 3).map(l => ({ creatorId: String(l.creator_id), amount: num(l.amount), on: new Date(l.on) }));
  // Under the payout minimum: still owed, so it is held until it reaches the minimum, never "ready now".
  const below = q.below.reduce((n, g) => n + g.payable, 0);
  return { ready, hold: hold + below, review, waiting, below, owedBack: back, total: ready + hold + below, next, openRequests: q.open.length, groups: q.groups };
}

// ---- Home
// read: flag read_api_home, or forced by the parity page. Counts, top creators and the sign-up feed come from read.js; money owed stays on payouts (phase H).
// Each stage is counted by its own event in the window, from the read API once the owner turns read_api_home on (parity page),
// as Workshops, Links and Sales do. ran is the latest session that started in the window, for the attended link.
// money: false (no View on Payouts) leaves every amount out: counts, names and dates stay.
async function home(s, days, read, money = true) {
  read = await screens.on(s.pool, 'home', read);
  const win = metrics.window(days), keys = dayKeys(days);
  const ran = await first(s.pool, `SELECT id FROM (SELECT id::text,starts_at FROM workshops WHERE status IN ('scheduled','ended') AND starts_at>=$1 AND starts_at<=now()
    UNION ALL SELECT 'd'||id,starts_at FROM workshop_dates d WHERE starts_at>=$1 AND starts_at<=now() AND NOT EXISTS (SELECT 1 FROM workshops w WHERE abs(extract(epoch FROM w.starts_at-d.starts_at))<60)) x ORDER BY starts_at DESC LIMIT 1`, [win.since]);
  const [cr, inRange, m, o, act, ws] = await Promise.all([creatorsById(s), sales(s, win.since, win.until), screens.grouped(s.pool, 'home', null, win.since, win.until, read), money ? owed(s) : null, activity(s, 7, null, read), nextWorkshop(s)]);
  if (read) screens.apply(cr.list, await screens.grouped(s.pool, 'home', null, new Date(0), null, true));
  const total = Object.values(m).reduce((a, x) => ({ clicks: a.clicks + x.clicks, signups: a.signups + x.registrations, attended: a.attended + x.attended, partners: a.partners + x.partners }), { clicks: 0, signups: 0, attended: 0, partners: 0 });
  const figure = {}; for (const x of inRange) figure[x.currency] = (figure[x.currency] || 0) + x.gross;
  const worth = c => money ? num(c.metrics.money.aud?.earned) : c.metrics.partners;
  const top = cr.list.filter(c => c.metrics.clicks || c.metrics.registrations || worth(c)).sort((a, b) => worth(b) - worth(a) || b.metrics.registrations - a.metrics.registrations || b.metrics.clicks - a.metrics.clicks).slice(0, 5);
  return { days, keys, ran, figure: money ? figure : null, funnel: total, sales: money ? inRange : inRange.map(({ ts, day, creatorId, buyer }) => ({ ts, day, creatorId, buyer })), people: cr.by, money: o, activity: money ? act : act.map(noAmount), workshop: ws,
    top: money ? top : top.map(c => ({ ...c, metrics: { ...c.metrics, money: null } })), tasks: await tasks(s, { quiet: true, money }), guests: ws ? await guestCount(s, ws) : 0 };
}
const noAmount = a => ({ ...a, amount: null });
async function guestCount(s, ws) {
  if (ws.zoom) return num((await first(s.pool, "SELECT count(*)::int n FROM workshop_registrants WHERE workshop_id=$1 AND status IN ('registered','pending')", [ws.id])).n);
  return 0;
}

// ---- Sidebar and bell: counts and the latest five items. Cheap enough to run on every console page.
// The Tasks badge is the length of the same list Home and Tasks show ("See all N"), so every page agrees.
async function shell(s, taskList = null, money = true) {
  const [apps, reqs, ws, feed] = await Promise.all([first(s.pool, "SELECT count(*)::int n FROM applications WHERE status='pending'"), first(s.pool, "SELECT count(*)::int n FROM payout_requests WHERE status='requested'"),
    nextWorkshop(s), activity(s, 5)]);
  const names = new Map((await rows(s.pool, 'SELECT id,display_name FROM creators WHERE id=ANY($1::bigint[])', [feed.filter(f => f.creatorId).map(f => f.creatorId)])).map(r => [String(r.id), s.privacy.decrypt(r.display_name, 'creators.display_name')]));
  return { creators: apps.n, payouts: reqs.n, tasks: (taskList || await tasks(s, { quiet: true })).length, workshop: ws, feed: feed.map(f => ({ ...money ? f : noAmount(f), name: names.get(f.creatorId) || '' })) };
}

module.exports = { upcomingWorkshops, DAY, TZ, dayKey, dayKeys, bucket, num, creatorsById, photoOf, contactName, registrationName, sales, unassigned, activity, nextWorkshop, tasks, toPay, owed, home, shell, emptyMetrics };
