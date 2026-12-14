// Routes for creator onboarding and the agreement (affiliate spec sections 2, 3, 5), kept out of server.js.
// server.js has already checked the session and the CSRF token before it calls anything here. Every query is scoped to the session creator.
const onboarding = require('./onboarding');
const agreement = require('./agreement');
const payouts = require('./payouts');
const hub = require('./hub');
const mail = require('./mail');
const uploads = require('./uploads');
const T = require('./mail-templates');
const team = require('./team');
const V = require('../../apps/admin-portal/backend/affiliate-b-views');
const { first, fail } = require('./store');

// Starts with the message a person can read. Anything else is shown as the generic failure by the caller.
const say = e => e?.publicMessage || (e?.status >= 400 && e.status < 500 ? 'That could not be saved. Check the details and try again.' : null);
const back = (base, step, err) => `${base}/hub/start?step=${step}${err ? '&err=' + encodeURIComponent(String(err).slice(0, 200)) : ''}`;

// ---- Creator POSTs. Returns { location } or { json }, or null when the path is not ours. ----
async function creatorPost(system, u, b, cr, { ip, ua, form, limited }) {
  const p = u.pathname;
  const run = async (step, work, done = '/hub/start') => { try { await work(); return { location: done }; } catch (e) { const m = say(e); if (!m) throw e; return { location: back('', step, m) }; } };
  if (p === '/hub/agreement') {
    try {
      await agreement.accept(system, cr, { version: b.version, typedName: b.typed_name, consents: b, ip, ua, surface: 'portal' });
      await onboarding.refresh(system, cr.id);
      return { location: '/hub/start' };
    } catch (e) { const m = say(e); if (!m) throw e; return { location: `/hub/agreement?err=${encodeURIComponent(m.slice(0, 300))}` }; }
  }
  if (p === '/hub/profile') return run('profile', async () => {
    const file = form?.files?.photo;
    let photo = null;
    if (file?.length) {
      const media = await uploads.saveMedia(system.env, file);
      if (media.kind !== 'image' || !/^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(media.url)) fail(400, 'Use a PNG, JPEG or WebP photo.');
      photo = media.url;
    }
    await onboarding.saveProfile(system, cr, b, photo);
    // The step needs a photo: what was typed is kept, and the step says what is missing instead of closing with nothing done.
    if (!photo && !cr.photo_url) fail(400, 'Saved. Add a photo to finish this step.');
  });
  if (p === '/hub/tax') return run('payout', () => onboarding.saveTax(system, cr, b));
  if (p === '/hub/start/password') return run('password', async () => { await hub.setPassword(system.pool, cr, b); await onboarding.refresh(system, cr.id); });
  if (p === '/hub/start/payout') return run('payout', async () => {
    if (limited(`payout-details:${cr.id}`)) fail(429, 'Too many tries. Wait a few minutes.');
    await payouts.saveDetails(system.store, cr, b); await onboarding.refresh(system, cr.id);
  });
  if (p === '/hub/start/copied') { await onboarding.copiedLink(system, cr); return { json: { ok: true } }; }
  return null;
}

// ---- Admin ----
const ownerEmail = async (system, who) => {
  if (who?.staffId) { const me = await team.me(system, who.staffId); if (me?.email) return me.email; }
  return (await first(system.pool, "SELECT value FROM platform_settings WHERE key='owner_notify_email'"))?.value || '';
};
const settingLine = async (db, key, value) => value === ''
  ? db.query('DELETE FROM platform_settings WHERE key=$1', [key])
  : db.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=$2,updated_at=now()', [key, value]);
const int = (v, lo, hi, what) => { const s = String(v ?? '').trim(); if (s === '') return ''; if (!/^\d{1,5}$/.test(s) || +s < lo || +s > hi) fail(400, `${what} must be a whole number from ${lo} to ${hi}.`); return s; };

async function saveBusiness(system, b) {
  const t = k => String(b[k] ?? '').trim();
  const name = t('legal_entity_name'), abn = t('business_abn').replace(/\s/g, ''), address = t('business_address'), email = t('business_contact_email');
  if (name.length > 200 || address.length > 400) fail(400, 'The name or address is too long.');
  if (abn && !onboarding.validAbn(abn)) fail(400, 'That ABN does not pass the check digit test.');
  if (email && !/^[^\s@]{1,100}@[^\s@]{1,150}\.[^\s@]{2,40}$/.test(email)) fail(400, 'Enter a valid contact email.');
  const dollars = t('payout_minimum');
  if (dollars && !/^\d{1,5}(\.\d{1,2})?$/.test(dollars)) fail(400, 'The payout minimum is a dollar amount such as 50 or 50.00.');
  const schedule = t('payout_schedule');
  if (schedule.length > 200 || /[–—]/.test(schedule)) fail(400, 'Keep the payout schedule under 200 characters, with no dashes.');
  if (b.gst_treatment && !['inclusive', 'exclusive'].includes(b.gst_treatment)) fail(400, 'Pick inclusive or exclusive.');
  const notice = int(b.change_notice_days, 30, 365, 'Notice days');
  const rows = { legal_entity_name: name, business_abn: abn, business_address: address, business_contact_email: email,
    payout_minimum_cents: dollars ? String(Math.round(parseFloat(dollars) * 100)) : '', payout_schedule: schedule, clawback_days: int(b.clawback_days, 0, 9999, 'Clawback days'),
    change_notice_days: notice, gst_treatment: String(b.gst_treatment || ''), review_days: int(b.review_days, 1, 60, 'Review days') };
  for (const [k, v] of Object.entries(rows)) await settingLine(system.pool, k, v);
  await system.pool.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', ['business details saved', '', Object.keys(rows).filter(k => rows[k]).join(',').slice(0, 480)]);
}

// GET. Returns { title, crumbs, body } for the console frame, { raw } for the email preview document, or null.
async function adminGet(system, u, csrf, said) {
  const p = u.pathname, q = u.searchParams;
  if (p === '/admin/emails') return { title: 'Emails', crumbs: [['Settings', '/admin/settings'], ['Emails']], body: V.emailsPage({ templates: T.TEMPLATES, history: await mail.history(system.pool), csrf, said, tab: q.get('tab') }) };
  let m = /^\/admin\/emails\/([a-z0-9_.]+)\/preview\.html$/.exec(p);
  if (m) return { raw: await previewHtml(system, m[1]) };
  m = /^\/admin\/emails\/([a-z0-9_.]+)$/.exec(p);
  if (m) {
    const t = T.BY_KEY[m[1]] || fail(404), ctx = await mail.context(system), out = T.compose(t.key, T.sample(ctx.origin), { business: ctx.business, origin: ctx.origin });
    return { title: t.name, crumbs: [['Settings', '/admin/settings'], ['Emails', '/admin/emails'], [t.name]], body: V.emailPage({ t, out, csrf, said, businessSet: !!ctx.business.name, demo: require('./demo').on(system.env) }) };
  }
  if (p === '/admin/agreement') {
    const s = await agreement.settingsOf(system.pool), d = await agreement.draft(system.pool), f = agreement.fill(d.body, s), versions = await agreement.versions(system.pool);
    for (const v of versions) v.accepted = await agreement.acceptanceCount(system.pool, v.version);
    return { title: 'Creator agreement', crumbs: [['Settings', '/admin/settings'], ['Creator agreement']], body: V.agreementPage({ settings: s, draft: d, filled: f, versions, terms: agreement.terms(s), missing: agreement.missingBusiness(s), csrf, said }) };
  }
  return null;
}
async function previewHtml(system, key) {
  if (!T.BY_KEY[key]) fail(404);
  const ctx = await mail.context(system);
  return T.compose(key, T.sample(ctx.origin), { business: ctx.business, origin: ctx.origin }).html.replace('{{unsubscribe_url}}', '#');
}

// POST. Returns { location } (the flash line is set by the caller through res.resultLine) or null.
async function adminPost(system, u, b, who) {
  const p = u.pathname, by = who?.by || 'owner';
  let m = /^\/admin\/emails\/([a-z0-9_.]+)\/test$/.exec(p);
  if (m) {
    const r = await mail.sendTest(system, await ownerEmail(system, who), m[1]);
    return { location: `/admin/emails/${m[1]}`, line: r.message };
  }
  if (p === '/admin/agreement/business') { await saveBusiness(system, b); return { location: '/admin/agreement', line: 'Business details saved.' }; }
  if (p === '/admin/agreement/save') { await agreement.saveDraft(system.pool, b.body, by); return { location: '/admin/agreement', line: 'Draft saved. Creators do not see it until you publish.' }; }
  if (p === '/admin/agreement/publish') {
    // A refused publish lands back on the page with the reason in the result line, not on an error page. Anything else still throws.
    try {
      if (b.approved !== 'on') fail(400, 'Tick the box to confirm this text is approved for creators.');
      const effective = b.effective_at ? new Date(`${String(b.effective_at).slice(0, 10)}T00:00:00+10:00`) : null;
      const r = await agreement.publish(system, { by, summary: b.change_summary, material: b.material === 'on', effectiveAt: effective });
      return { location: '/admin/agreement', line: `Published version ${r.version}.` };
    } catch (err) {
      if (err.status >= 400 && err.status < 500 && err.publicMessage) return { location: '/admin/agreement', line: err.publicMessage };
      throw err;
    }
  }
  return null;
}

module.exports = { creatorPost, adminGet, adminPost, previewHtml, ownerEmail, saveBusiness };
