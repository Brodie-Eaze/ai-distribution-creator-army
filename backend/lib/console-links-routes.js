// Routes for Links control (spec 9). Wired from console-routes.js; the area check ('links') already ran in team.authorize.
const { fail, rows } = require('./store');
const { transaction } = require('./db');
const cl = require('./console-links');
const links = require('./links');
const V = require('../../apps/admin-portal/backend/links-control-views');
const payments = require('./payments');
// display_name is stored encrypted; the list and detail queries return it as stored.
const plain = (s, v) => v && s.privacy.decrypt(v, 'creators.display_name');
const named = (s, d) => ({ ...d, rows: d.rows.map(r => ({ ...r, display_name: plain(s, r.display_name) })) });
const namedDetail = (s, d) => ({ ...d, link: { ...d.link, display_name: plain(s, d.link.display_name) } });

const ID = /^[1-9]\d{0,17}$/, BASE = '/admin/links/control', REVIEW_PAGE = 100;
const templates = pool => rows(pool, "SELECT id,name FROM link_templates WHERE status='active' ORDER BY name LIMIT 200");
const actorOf = who => String(who?.by || 'owner');
const ids = v => String(v || '').split(',').map(x => x.trim()).filter(x => ID.test(x));
const filterOf = b => ({ creators: ids(b.creators), links: ids(b.links), template: b.template || '' });

// said: the console's shared result line (ca_said), shown at the top of whichever page the action lands on.
async function get(s, u, csrf, page, said = '') {
  const p = u.pathname, q = Object.fromEntries(u.searchParams), msg = said;
  const at = (title, body) => page(s, csrf, 0, { title, active: 'links', crumbs: [['Links', '/admin/links'], [title]], body });
  if (p === BASE) return at('Links control', V.controlPage(named(s, await cl.list(s.pool, q)), q, csrf, msg, await templates(s.pool), { bulk: ID.test(q.bulk || '') ? q.bulk : '' }));
  if (p === BASE + '/settings') return at('Links settings', V.settingsPage(await links.settings(s.pool, 0), csrf, msg, await templates(s.pool)));
  if (p === BASE + '/preview') return at('Bulk preview', V.bulkPreviewPage(await cl.bulkPreview(s.pool, filterOf(q), q), filterOf(q), q, csrf, BASE, msg));
  if (p === '/admin/commissions') {
    const page0 = Math.max(0, Math.min(1e6, Number.parseInt(q.page, 10) || 0)), skip = page0 * REVIEW_PAGE;
    // Decided sales with new records first: some are already paid.
    const all = await rows(s.pool, `SELECT c.id,c.amount,c.flags,c.ts,c.status,c.review_status,c.payable_at,cr.display_name,${payments.EVIDENCE_ID} AS seen,(SELECT a.detail FROM admin_audit a WHERE a.id=${payments.EVIDENCE_ID}) AS evidence,
      (SELECT slug FROM creator_slugs g WHERE g.creator_id=c.creator_id AND g.retired_at IS NULL) AS slug,count(*) OVER()::int AS total
      FROM commissions c JOIN creators cr ON cr.id=c.creator_id WHERE c.status<>'clawback_owed' AND (c.review_status='held' OR ${payments.UNANSWERED}) ORDER BY c.review_status='held',c.id DESC LIMIT ${REVIEW_PAGE} OFFSET ${skip}`);
    const held = all.filter(c => c.review_status === 'held'), late = all.filter(c => c.review_status !== 'held');
    const pays = await rows(s.pool, `SELECT p.id,p.ts,p.gross,p.currency,k.profile_enc,k.forgotten_at,count(*) OVER()::int AS total FROM payments p LEFT JOIN contacts k ON k.id=p.contact_id WHERE p.status='needs_review' ORDER BY p.ts DESC,p.id DESC LIMIT ${REVIEW_PAGE} OFFSET ${skip}`);
    const { contactName } = require('./console-data');
    return page(s, csrf, 0, { title: 'Review sales', active: 'payouts', crumbs: [['Payouts', '/admin/payouts'], ['Review sales']], body: V.heldPage(held.map(h => ({ ...h, display_name: s.privacy.decrypt(h.display_name, 'creators.display_name') })), csrf, msg,
      pays.map(p => ({ ...p, buyer: contactName(s, p.profile_enc, p.forgotten_at) })), late.map(h => ({ ...h, display_name: s.privacy.decrypt(h.display_name, 'creators.display_name') })), { at: page0, more: Math.max(all[0]?.total || 0, pays[0]?.total || 0) > skip + REVIEW_PAGE, held: all[0]?.total || 0 }) });
  }
  const m = /^\/admin\/links\/control\/(\d{1,18})$/.exec(p);
  if (m) return at('Link', V.linkPage(namedDetail(s, await cl.detail(s.pool, m[1])), csrf, msg, s.env));
  return null;
}

async function post(s, u, b, who) {
  const p = u.pathname, pool = s.pool, actor = actorOf(who);
  const review = /^\/admin\/commissions\/(\d{1,18})\/review$/.exec(p);
  if (review) { await payments.reviewCommission(pool, review[1], b.decision, b.reason, actor, b.seen || 0); return { location: '/admin/commissions' }; }
  const seat = /^\/admin\/commissions\/payments\/(\d{1,18})\/approve$/.exec(p);
  if (seat) { await payments.approvePayment(pool, seat[1]); return { location: '/admin/commissions' }; }
  if (p === '/admin/links/new') {
    const l = await links.teamLink(pool, b.creator_id, actor, b.page), url = links.urlFor(s.env, await links.settings(pool), await links.liveSlug(pool, l.creator_id), l);
    return b.json ? { json: { ok: true, url, label: l.label } } : { location: `/admin/links?creator=${l.creator_id}`, line: `New link: ${url}` };
  }
  // The page one creator's link opens, changed from their profile.
  if (p === '/admin/links/page') {
    const LP = require('./landing-pages');
    if (!ID.test(b.creator_id || '')) fail(400, 'Choose a creator.');
    await transaction(pool, async db => LP.setPage(db, b.creator_id, await LP.choose(db, b.page), actor));
    return { location: `/admin/creators/${b.creator_id}` };
  }
  if (!p.startsWith(BASE)) return null;
  // Whether a sale waits for review is a money decision: it needs the right that approving one needs.
  if (p === BASE + '/settings' && b.unproven_order !== undefined && !who?.perms?.rec && b.unproven_order !== (await links.settings(pool, 0)).unproven_order) fail(403, 'Your role does not allow that.');
  if (p === BASE + '/settings') { await links.saveSettings(pool, actor, b); return { location: BASE + '/settings' }; }
  if (p === BASE + '/bulk/preview') {
    await cl.bulkPreview(pool, filterOf(b), b);
    const keep = new URLSearchParams(Object.entries({ action: b.action, reason: b.reason, destination_url: b.destination_url, template: b.template, creators: b.creators, links: b.links }).filter(([, v]) => v).map(([k, v]) => [k, String(v).slice(0, 600)]));
    return { location: `${BASE}/preview?${keep}` };
  }
  const bu = /^\/admin\/links\/control\/bulk\/(\d{1,18})\/undo$/.exec(p);
  if (bu) { const r = await cl.bulkUndo(pool, actor, bu[1]); return { location: BASE, line: `${r.restored} ${r.restored === 1 ? 'link' : 'links'} put back.${r.skipped ? ` ${r.skipped} changed since and were left alone.` : ''}` }; }
  if (p === BASE + '/bulk/apply') { const r = await cl.bulkApply(pool, actor, filterOf(b), b); return { location: `${BASE}?bulk=${r.id}` }; }
  const m = /^\/admin\/links\/control\/(\d{1,18})\/(status|destination|rotate|undo)$/.exec(p);
  if (!m) return null;
  const id = m[1];
  if (m[2] === 'status') await cl.update(pool, actor, id, { status: b.status, reason: b.reason });
  else if (m[2] === 'destination') await cl.update(pool, actor, id, { destination_url: b.destination_url ?? '', expires_at: b.expires_at ?? '', expired_url: b.expired_url ?? '' });
  else if (m[2] === 'rotate') await cl.rotate(pool, actor, id);
  else { if (!ID.test(b.change || '')) fail(400, 'Choose a change to undo.'); await cl.undo(pool, actor, b.change); }
  return { location: `${BASE}/${id}` };
}

// Creator level controls sit under /admin/creators, next to the creator.
async function postCreator(s, u, b, who) {
  const m = /^\/admin\/creators\/(\d{1,18})\/(pause|resume|slug)$/.exec(u.pathname);
  if (!m) return null;
  const actor = actorOf(who);
  if (m[2] === 'slug') await cl.setSlug(s.pool, actor, m[1], b.slug);
  else await cl.pauseCreator(s.pool, actor, m[1], b.reason, m[2] === 'resume');
  return { location: `/admin/creators/${m[1]}?tab=settings` };
}

module.exports = { get, post, postCreator };
