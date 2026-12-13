// Shared fixtures for the content rewards tests. Every number here is test-only; the app has no defaults.
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const content = require('../backend/lib/content');
const accounts = require('../backend/lib/accounts');

process.env.CAMPAIGNS = 'on'; // the campaign engine is off in the app; its tests run it on
module.exports = function fixtures(pool, env, applicant, prefix) {
  const store = new Store(pool, privacy(env)), DAY = 86400000;
  let n = 0, pid = { conn: 8000000, acct: 9000000 }[prefix] || 7000000;
  const T = { title: 'Test campaign', brief: '## Requirements\n\n1. Say #ad\n2. Show the workshop link\n3. Keep it under a minute\n4. Tag the page',
    platform_tiktok: 'on', platform_instagram: 'on', platform_youtube: 'on', platform_x: 'on', platform_facebook: 'on', access: 'open', payout_type: 'cpm',
    budget: '1000', rate: '2', min_payout: '0', max_payout: '50', min_views: '0', tracking_window_days: '30', review_deadline_days: '3', submit_window_hours: '48' };
  const campaign = async (over = {}, launch = true) => {
    const id = await content.saveCampaign(pool, null, { ...T, starts_at: new Date(Date.now() - 3600000).toISOString(), ends_at: new Date(Date.now() + 30 * DAY).toISOString(), ...over });
    if (launch) await content.campaignAction(pool, id, 'launch');
    return id;
  };
  const make = async () => { n++; return store.approve((await store.apply(cleanApplication({ ...applicant, email: `${prefix}-${n}@example.test` }), 'test-ip')).id); };
  // A creator who accepted the terms, joined, and has a verified account on the platform.
  const ready = async (cid, platform = 'tiktok', verify = true) => {
    const r = await make(), cr = r.creator, handle = `${prefix}_h${n}`;
    await content.acceptTerms(pool, cr, content.terms().version);
    if (cid) await content.join(store, cr, cid, false);
    await content.declareAccount(store, cr, { platform, handle });
    const acct = (await content.accounts(store, cr.id)).find(a => a.platform === platform);
    if (verify) await accounts.setStatus(pool, [acct.id], 'active', { confirmed: true });
    return { r, cr, acct, handle, platform };
  };
  const url = (platform, handle) => { pid++; return { tiktok: `https://www.tiktok.com/@${handle}/video/${pid}`, youtube: `https://www.youtube.com/watch?v=vid${pid}`,
    instagram: `https://www.instagram.com/reel/code${pid}/`, x: `https://x.com/${handle}/status/${pid}`, facebook: `https://www.facebook.com/reel/${pid}` }[platform]; };
  const submit = (c, cid, u = url(c.platform, c.handle), extra = {}) => content.submit(store, c.cr, cid, { account_id: String(c.acct.id), url: u, posted_at: new Date().toISOString(), confirm: true, ...extra });
  return { store, DAY, T, campaign, make, ready, url, submit };
};
