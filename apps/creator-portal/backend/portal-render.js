// Renders the redesigned creator pages for server.js. One shell context per request, then the page.
const { first } = require('../../../backend/lib/store');
const hub = require('../../../backend/lib/hub');
const portal = require('../../../backend/lib/portal');
const views = require('../../../backend/lib/views');
const data = require('./portal-data');
const pages = require('./portal-pages');
const { shell } = require('./portal-shell');

const NAMES = ['home', 'content', 'training', 'leaderboard', 'results', 'links', 'payouts', 'start', 'agreement', 'plan', 'kit'];
// Home, Content kit (and one piece), Training, Leaderboard, Results, Tracking links and Earnings. opts.csrf is the session token for the forms.
async function render(system, name, cr, params, opts, extra = {}) {
  const { pool, store } = system, csrf = opts.csrf;
  const items = await data.kit(system, cr, await hub.postStats(pool, cr.id)), x = await data.context(system, cr, items);
  if (name === 'start' || name === 'agreement') {
    const sv = require('./start-views'), ob = require('../../../backend/lib/onboarding'), ag = require('../../../backend/lib/agreement');
    const st = await ob.refresh(system, cr.id), fresh = await first(pool, 'SELECT * FROM creators WHERE id=$1', [cr.id]);
    const std = await ag.standing(pool, cr.id), cur = { ...fresh, display_name: system.privacy.decrypt(fresh.display_name, 'creators.display_name') };
    if (name === 'start') return sv.startPage(system, cur, st, std, csrf, opts, x, params);
    return sv.agreementPage(system, cur, std, await require('../../../backend/lib/store').rows(pool, 'SELECT version,accepted_at FROM agreement_acceptances WHERE creator_id=$1 ORDER BY accepted_at DESC', [cr.id]), csrf, opts, x, params);
  }
  if (name === 'home') {
    const d = await data.today(pool, cr, items);
    // The chart on Home is the Results report for 7 or 30 days. Announcements live in the bell, not on the page.
    const report = await portal.report(pool, cr.id, new URLSearchParams({ range: params.get('range') === '7' ? '7' : '30' }));
    // On the read API (read_api_portal_home) Home shows counts only, so the money block stays on Earnings (T-K5).
    const countsOnly = await require('../../../backend/engine/attribution/screens').on(pool, 'portal_home');
    return pages.home(cr, { ...d, report, countsOnly, more: items.filter(i => i.id !== d.pick?.id && !i.posted && !i.banner).slice(0, 4), celebration: await data.celebration(pool, cr) }, x, csrf, opts);
  }
  if (name === 'content' && extra.id) {
    const i = items.find(k => String(k.id) === String(extra.id));
    if (!i) throw Object.assign(new Error('kit piece removed'), { status: 404, heading: 'This piece was removed from the kit.', back: '/hub/content', backLabel: 'Back to the kit' });
    const today = await first(pool, `SELECT 1 AS yes FROM creator_posts WHERE creator_id=$1 AND item_id=$2 AND (posted_at AT TIME ZONE '${data.TZ}')::date=(now() AT TIME ZONE '${data.TZ}')::date LIMIT 1`, [cr.id, i.id]);
    return pages.item(cr, i, csrf, !!today, x, opts);
  }
  if (name === 'content') return pages.content(cr, items, { platform: hub.platforms.includes(params.get('platform')) ? params.get('platform') : '', type: hub.types.includes(params.get('type')) ? params.get('type') : '' }, views.content('disclosure'), x, opts);
  if (name === 'kit') return require('./kit-pages').page(x.mine, items, x, opts);
  if (name === 'plan') {
    const pp = require('./plan-pages'), plans = require('../../../backend/lib/plans');
    if (!extra.id) return pp.list(x.plan, x, opts);
    const i = await plans.item(pool, cr.id, extra.id);
    return pp.item(cr, i, i.state === 'approved' ? await plans.linkFor(system, cr, i) : '', csrf, x, opts);
  }
  if (name === 'training') return pages.training(await hub.lessons(pool, cr.id), csrf, x, opts);
  if (name === 'leaderboard') { const range = params.get('range') === 'all' ? 'all' : '30'; return pages.leaderboard(await hub.leaderboard(store, cr.id, range), range, x, opts); }
  if (name === 'results') return pages.results(cr, await portal.report(pool, cr.id, params), x, opts);
  if (name === 'links') return pages.links(cr, await portal.report(pool, cr.id, params), x, csrf, opts);
  return pages.earnings(cr, x.earnings, x, csrf, opts, params.get('show'));
}
// The older pages (settings, rules, links, workshops, campaigns...) build their own body and call page() in portal-views.
// opts.px hands that body to the new shell, so they look and behave like the rest of the portal.
const SHELF = { rules: 'training', drop: 'content', hooks: 'content', offer: 'content', workshops: 'home', 'campaign-posts': 'campaigns' };
// Pages already rebuilt in console markup skip the scoped legacy sheet. Settings keeps it for the Connected accounts section it embeds.
const MODERN = ['rules', 'drop', 'hooks', 'offer', 'workshops'];
async function bridge(system, cr, opts) {
  const x = await data.context(system, cr, await data.kit(system, cr, await hub.postStats(system.pool, cr.id)));
  return { ...opts, px: (title, body, active) => shell({ title, active: SHELF[active] || active, crumb: title, body, x, opts, legacy: !MODERN.includes(active), wrap: active !== 'settings' && !MODERN.includes(active) }) };
}
module.exports = { NAMES, render, bridge };
