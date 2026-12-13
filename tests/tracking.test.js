// Packet 3 tracking: touches, session source, first and last attribution, sale attribution order, timeline.
// Standalone: own Postgres schema, same setup as platform.test.js (TEST_DATABASE_URL or local initdb).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const { handleStripe } = require('../backend/lib/payments');
const unattributed = require('../backend/lib/unattributed');
const platform = require('../backend/lib/platform');
const tracking = require('../backend/lib/tracking');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const PUB = 'https://app.example.test';
const ss = t => tracking.sessionSource(t);

test('session source follows GHL order with our creator link rule first', () => {
  assert.equal(ss({ kind: 'link', utm_source: 'instagram' }), 'Social Media');
  assert.equal(ss({ kind: 'link', utm_source: 'email' }), 'Others');
  assert.equal(ss({ kind: 'link', utm_source: 'other' }), 'Others', 'other falls through to GHL rules');
  assert.equal(ss({ kind: 'link', utm_source: 'other', referrer: 'https://blog.example.org/' }), 'Referrals');
  assert.equal(ss({ kind: 'funnel', utm_source: 'instagram' }), 'Others', 'creator rule applies to link touches only');
  assert.equal(ss({ kind: 'funnel', utm_source: 'my_adwords' }), 'Paid Search');
  for (const k of ['gclid', 'wbraid', 'gbraid', 'msclkid']) assert.equal(ss({ kind: 'funnel', [k]: 'x' }), 'Paid Search', k);
  assert.equal(ss({ kind: 'funnel', utm_medium: 'cpc', referrer: 'https://www.google.com.au/' }), 'Paid Search');
  assert.equal(ss({ kind: 'funnel', utm_source: 'fb_ad' }), 'Paid Social');
  assert.equal(ss({ kind: 'funnel', ctwa_clid: 'x' }), 'Paid Social');
  assert.equal(ss({ kind: 'funnel', referrer: 'https://l.instagram.com/' }), 'Social Media');
  assert.equal(ss({ kind: 'funnel', referrer: 'https://duckduckgo.com/' }), 'Organic Search');
  assert.equal(ss({ kind: 'funnel', referrer: 'https://www.google.com/' }), 'Organic Search');
  assert.equal(ss({ kind: 'funnel', referrer: 'https://blog.example.org/post' }), 'Referrals');
  assert.equal(ss({ kind: 'funnel' }), 'Direct Traffic');
  assert.equal(ss({ kind: 'funnel', utm_source: 'newsletter' }), 'Others');
  // Precedence
  assert.equal(ss({ kind: 'funnel', gclid: 'x', referrer: 'https://facebook.com/' }), 'Paid Search');
  assert.equal(ss({ kind: 'funnel', utm_source: 'fb_ad', referrer: 'https://facebook.com/' }), 'Paid Social');
  assert.equal(ss({ kind: 'funnel', utm_source: 'FB_AD' }), 'Others', 'case sensitive like GHL');
  assert.equal(ss({ kind: 'ghl', session_source: 'Third-Party', gclid: 'x' }), 'Third-Party');
  assert.equal(ss({ kind: 'ghl', session_source: 'bogus', gclid: 'x' }), 'Paid Search');
  assert.equal(ss({ kind: 'manual' }), 'CRM UI');
});

test('sanitising, visitor cookie and GHL keys', () => {
  const c = tracking.cleanUrl('https://x.test/w/a?email=a@b.c&token=zz&utm_source=x&utm_keyword=k#frag');
  assert.equal(c.url, 'https://x.test/w/a?utm_source=x&utm_keyword=k');
  assert.deepEqual(c.params, { utm_source: 'x', utm_keyword: 'k' });
  assert.equal(tracking.cleanUrl('javascript:alert(1)'), null);
  assert.equal(tracking.cleanUrl('https://u:p@x.test/'), null);
  assert.equal(tracking.cleanReferrer('https://ref.test/p?q=a@b.c#x', PUB), 'https://ref.test/p');
  assert.equal(tracking.cleanReferrer(PUB + '/f/step2', PUB), null, 'own host is not a referrer');
  const forged = tracking.visitor('short;evil'), good = 'a'.repeat(43);
  assert.equal(forged.fresh, true); assert.match(forged.id, /^[\w-]{43}$/);
  assert.deepEqual(tracking.visitor(good), { id: good, fresh: false });
  const keys = ['url', 'campaign', 'utmSource', 'utmMedium', 'utmContent', 'utmKeyword', 'utmMatchType', 'utmCampaign', 'referrer', 'campaignId', 'adGroupId', 'adId',
    'fbclid', 'gclid', 'msclikid', 'dclid', 'sessionSource', 'medium', 'mediumId', 'clickId'];
  const g = tracking.ghl({ url: 'u', utm_term: 'k', msclkid: 'm', ip_hmac: 'h', ua: 'agent', session_source: 'Others' });
  assert.deepEqual(Object.keys(g), keys);
  assert.equal(g.utmKeyword, 'k'); assert.equal(g.msclikid, 'm');
  assert.ok(!('ip' in g) && !('userAgent' in g) && !JSON.stringify(g).includes('agent'));
  // GHL merge fields expose clickId and utmCampaign; our two key lists agree.
  assert.deepEqual(new Set(tracking.GHL_KEYS.filter(k => k !== 'clickId' && k !== 'utmCampaign').concat(['clickId', 'utmCampaign'])), new Set(keys));
  for (const k of tracking.GHL_KEYS) assert.ok(platform.contacts.GHL_KEYS.includes(k), k);
  const paid = tracking.ghl({ url: 'u', utm_campaign: 'spring', gclid: 'G1', fbclid: 'F1' });
  assert.equal(paid.utmCampaign, 'spring'); assert.equal(paid.campaign, 'spring'); assert.equal(paid.clickId, 'G1');
  assert.equal(tracking.ghl({ kind: 'manual', url: null }).url, 'CRM UI', 'GHL needs a url on every attribution');
});

test('tracking with a database', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* Startup may have failed. */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-trk-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: PUB, STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), system = { pool, privacy: p, env, log: () => {} }, store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const makeCreator = async (handle, email) => (await store.approve((await store.apply(cleanApplication({ first_name: 'Pat', last_name: 'Creator', email,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/${handle}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const creator = await makeCreator('trkpat', 'trk-creator@example.test'), other = await makeCreator('trkother', 'trk-other@example.test');
  await pool.query("INSERT INTO creator_links(creator_id,label,source,campaign) VALUES($1,'Bio','instagram','bio')", [creator.id]);
  const cid = () => crypto.randomBytes(32).toString('base64url');
  const day = 86400000;
  // Click as /c/:code does today, plus the link touch in the same transaction.
  const click = async (c, cookie, utm, at = new Date()) => {
    await store.click(c, cookie, 'ip-' + cookie.slice(0, 12), 'UA test', utm);
    const k = await row('SELECT id FROM clicks WHERE cookie_id=$1 ORDER BY id DESC LIMIT 1', [cookie]);
    await pool.query('UPDATE clicks SET ts=$1 WHERE id=$2', [at, k.id]);
    const q = new URLSearchParams(utm).toString();
    return transaction(pool, db => tracking.record(db, system, { kind: 'link', cookieId: cookie, creatorId: c.id, clickId: k.id,
      url: `${PUB}/c/${c.code}?${q}`, referrer: 'https://l.instagram.com/x?u=1', ip: '1.2.3.4', ua: 'UA test', at }));
  };
  const register = async (email, cookie, code, at = new Date(), pageUrl = `${PUB}/w/${code || ''}`, referrer) => {
    const a = cleanRegistration({ first_name: 'Sam', last_name: 'Buyer', email, phone: '0400222333', consent: true, creator_code: code });
    const r = await store.register(a, cookie ? { ca_cid: cookie, ca_ref: code } : {}, 'ip');
    return transaction(pool, async db => {
      const c = await platform.contacts.upsert(db, system, { ...a, at });
      const att = await tracking.attachRegistration(db, system, { registrationId: r.id, contactId: c.id, cookieId: cookie, pageUrl, referrer, at });
      return { registration: r, contactId: c.id, ...att };
    });
  };
  const chargeN = { n: 0 };
  const charge = async (email, { refunded = 0, chargeId, offset = -60, cookie } = {}) => {
    const id = chargeId || `ch_trk${++chargeN.n}`;
    await handleStripe(pool, { id: `evt_${id}_${refunded}`, type: refunded ? 'charge.refunded' : 'charge.succeeded', data: { object: {
      id, amount: 99700, amount_refunded: refunded, created: Math.floor(Date.now() / 1000) + offset, currency: 'aud', receipt_email: email,
      metadata: { product_id: 'prod_seat', ...(cookie ? { ca_cid: cookie } : {}) }, balance_transaction: { id: `txn_${id}`, fee: 2000, net: 97700, currency: 'aud' } } } }, env, p, () => {});
    return row('SELECT * FROM payments WHERE stripe_charge_id=$1', [id]);
  };

  await t.test('link touch: link id, session source, contact-free, replay is idempotent, one link.clicked event', async () => {
    const cookie = cid(), touch = await click(creator, cookie, { utm_source: 'instagram', utm_campaign: 'bio' });
    assert.equal(touch.kind, 'link'); assert.equal(touch.session_source, 'Social Media');
    assert.equal(Number(touch.link_id), Number((await row("SELECT id FROM creator_links WHERE campaign='bio'")).id));
    assert.equal(touch.referrer, 'https://l.instagram.com/x');
    assert.notEqual(touch.ip_hmac, '1.2.3.4'); assert.match(touch.ip_hmac, /^[a-f\d]{64}$/);
    const again = await transaction(pool, db => tracking.record(db, system, { kind: 'link', cookieId: cookie, creatorId: creator.id, clickId: touch.click_id, url: touch.url }));
    assert.equal(again.id, touch.id);
    assert.equal(await count('SELECT count(*) n FROM touches WHERE click_id=$1', [touch.click_id]), 1);
    assert.equal(await count("SELECT count(*) n FROM events WHERE dedupe_key=$1", [`click:${touch.click_id}`]), 1);
  });

  await t.test('stored url keeps only tracked keys; forged cookie gives no cookie touch', async () => {
    const tch = await transaction(pool, db => tracking.record(db, system, { kind: 'funnel', cookieId: cid(), url: `${PUB}/f/x?email=a@b.c&utm_source=x` }));
    assert.equal(tch.url, `${PUB}/f/x?utm_source=x`); assert.ok(!JSON.stringify(tch).includes('a@b.c'));
    assert.equal(await transaction(pool, db => tracking.record(db, system, { kind: 'funnel', cookieId: 'bad', url: `${PUB}/f/x?utm_source=x` })), null);
    assert.equal(await transaction(pool, db => tracking.record(db, system, { kind: 'funnel', cookieId: cid(), url: `${PUB}/f/x/2`, referrer: `${PUB}/f/x` })), null, 'internal step view');
    const ext = await transaction(pool, db => tracking.record(db, system, { kind: 'funnel', cookieId: cid(), url: `${PUB}/f/x`, referrer: 'https://www.bing.com/search?q=me' }));
    assert.equal(ext.session_source, 'Organic Search'); assert.equal(ext.referrer, 'https://www.bing.com/search');
    await assert.rejects(transaction(pool, db => tracking.record(db, system, { kind: 'nope', cookieId: cid(), url: PUB })), e => e.status === 400);
  });

  let buyer;
  await t.test('GHL first attribution is the converting visit, set once; latest moves on every submit; registrations keep the click model', async () => {
    const cookie = cid(), t0 = new Date(Date.now() - 10 * day);
    const first = await click(creator, cookie, { utm_source: 'instagram', utm_campaign: 'bio' }, t0);
    const r1 = await register('buyer@example.test', cookie, creator.code, new Date(Date.now() - 9 * day),
      `${PUB}/w/${creator.code}?utm_source=instagram&utm_campaign=bio`, 'https://l.instagram.com/x');
    const f1 = await row('SELECT * FROM touches WHERE id=$1', [r1.first]);
    assert.equal(f1.kind, 'form'); assert.equal(r1.last, r1.first, 'the submit is first and latest');
    assert.equal(r1.registrationFirst, Number(first.id)); assert.equal(r1.registrationLast, Number(first.id));
    const c1 = await row('SELECT * FROM contacts WHERE id=$1', [r1.contactId]);
    assert.equal(Number(c1.first_touch_id), r1.first);
    assert.deepEqual(c1.attribution_source, tracking.ghl(f1));
    assert.equal(c1.attribution_source.sessionSource, 'Social Media'); assert.equal(c1.attribution_source.medium, 'form');
    assert.equal(c1.attribution_source.url, `${PUB}/w/${creator.code}?utm_source=instagram&utm_campaign=bio`);
    assert.equal(Number((await row('SELECT contact_id FROM touches WHERE id=$1', [first.id])).contact_id), r1.contactId);
    const later = await click(other, cookie, { utm_source: 'tiktok' }, new Date(Date.now() - 5 * day));
    assert.equal(Number(later.contact_id), r1.contactId, 'known cookie maps to the contact');
    const r2 = await register('buyer@example.test', cookie, other.code, new Date(Date.now() - 4 * day), `${PUB}/w/${other.code}?utm_source=tiktok`);
    const c2 = await row('SELECT * FROM contacts WHERE id=$1', [r1.contactId]);
    assert.equal(Number(c2.first_touch_id), r1.first); assert.equal(Number(c2.last_touch_id), r2.last);
    assert.deepEqual(c2.attribution_source, c1.attribution_source, 'First Attribution never changes');
    assert.equal(c2.last_attribution_source.utmSource, 'tiktok'); assert.equal(c2.last_attribution_source.medium, 'form');
    assert.equal(r2.registrationFirst, Number(first.id)); assert.equal(r2.registrationLast, Number(later.id));
    const reg1 = await row('SELECT * FROM registrations WHERE id=$1', [r1.registration.id]);
    assert.equal(Number(reg1.last_touch_id), Number(first.id), 'an old registration keeps its own touches');
    assert.ok(await count("SELECT count(*) n FROM admin_audit WHERE action='contact attribution' AND target=$1", [String(r1.contactId)]) >= 2);
    buyer = r1.contactId;
  });

  await t.test('GHL: an older creator click is not First Attribution; a Direct Traffic submit still moves Latest', async () => {
    const cookie = cid();
    await click(creator, cookie, { utm_source: 'instagram', utm_campaign: 'bio' }, new Date(Date.now() - 30 * day));
    const r = await register('adbuyer@example.test', cookie, '', new Date(), `${PUB}/w/?gclid=abc&utm_source=google&utm_keyword=kw&utm_term=term`);
    const c = await row('SELECT * FROM contacts WHERE id=$1', [r.contactId]);
    assert.equal(c.attribution_source.sessionSource, 'Paid Search', 'the session that converted, not the earlier page view');
    assert.equal(c.attribution_source.utmKeyword, 'kw', 'utm_keyword wins over utm_term');
    assert.equal(c.attribution_source.clickId, 'abc');
    const again = await register('adbuyer@example.test', cid(), '', new Date(), `${PUB}/w/`);
    const c2 = await row('SELECT * FROM contacts WHERE id=$1', [r.contactId]);
    assert.equal(c2.attribution_source.sessionSource, 'Paid Search');
    assert.equal(c2.last_attribution_source.sessionSource, 'Direct Traffic'); assert.equal(Number(c2.last_touch_id), again.last);
  });

  await t.test('GHL: the registration path stores the full session object, page url from the payload, and ?source= as Contact Source', async () => {
    const tracked = new Store(pool, p, env);
    const a = { ...cleanRegistration({ first_name: 'Hook', last_name: 'Lead', email: 'hook@example.test', phone: '0400222444', consent: true, utm: { utm_source: 'ig' } }),
      page_url: `${PUB}/w/?utm_source=ig&utm_campaign=hookcamp&source=Poster&email=hook@example.test` };
    await tracked.register(a, {}, 'ip');
    const c = await row('SELECT * FROM contacts WHERE email_hmac=$1', [p.email('hook@example.test')]);
    const f = await row('SELECT * FROM touches WHERE id=$1', [c.first_touch_id]);
    assert.equal(f.kind, 'form'); assert.equal(f.url, `${PUB}/w/?utm_source=ig&utm_campaign=hookcamp`);
    assert.deepEqual(c.attribution_source, tracking.ghl(f), 'the provisional UTM-only upsert value is replaced');
    for (const k of ['url', 'sessionSource', 'medium']) assert.ok(c.attribution_source[k], k);
    assert.equal(c.source, 'Poster'); assert.ok(!JSON.stringify(c.attribution_source).includes('Poster'), 'source stays out of attribution');
  });

  await t.test('GHL sync: attributionSource and lastAttributionSource become ghl touches with GHL medium, mediumId and a Trigger Link url', async () => {
    const c = await transaction(pool, db => platform.contacts.upsert(db, system, { first_name: 'Gee', last_name: 'Hl', email: 'ghl-trk@example.test', phone: '0400999111' }));
    const res = await transaction(pool, db => tracking.attachGhl(db, system, { contactId: c.id, at: new Date(Date.now() - day),
      attributionSource: { url: 'Trigger Link', utmSource: 'fb_ad', sessionSource: 'Paid Social', medium: 'survey', mediumId: 'sv1' },
      lastAttributionSource: { url: `${PUB}/cal?utm_source=g&gclid=G2`, medium: 'calendar', mediumId: 'cal9', sessionSource: 'Paid Search' } }));
    const [f, l] = [await row('SELECT * FROM touches WHERE id=$1', [res.first]), await row('SELECT * FROM touches WHERE id=$1', [res.last])];
    assert.equal(f.kind, 'ghl'); assert.equal(f.url, 'Trigger Link'); assert.equal(f.medium, 'survey'); assert.equal(f.medium_id, 'sv1');
    assert.equal(l.medium, 'calendar'); assert.equal(l.medium_id, 'cal9'); assert.equal(l.session_source, 'Paid Search');
    const stored = await row('SELECT * FROM contacts WHERE id=$1', [c.id]);
    assert.deepEqual(stored.attribution_source, tracking.ghl(f)); assert.deepEqual(stored.last_attribution_source, tracking.ghl(l));
    const tl = await tracking.timeline(system, c.id, { role: 'owner' });
    assert.equal(tl.first_attribution.medium, 'survey'); assert.equal(tl.latest_attribution.mediumId, 'cal9');
    assert.equal(await transaction(pool, db => tracking.record(db, system, { kind: 'ghl', contactId: c.id, url: 'mailto:x@y.z' })), null, 'only plain words pass as a literal url');
  });

  await t.test('trigger link filter: a template link click carries link_template_id on the touch and on link.clicked', async () => {
    const type = await row("INSERT INTO workshop_types(slug,name) VALUES('trk-type','Trk') RETURNING id");
    const tpl = await row("INSERT INTO link_templates(slug,name,workshop_type_id,destination) VALUES('trk-tpl','Trk',$1,'app') RETURNING id", [type.id]);
    const cookie = cid();
    await store.click(creator, cookie, 'ip-' + cookie.slice(0, 12), 'UA test', {});
    const k = await row('SELECT id FROM clicks WHERE cookie_id=$1', [cookie]);
    const tch = await transaction(pool, db => tracking.record(db, system, { kind: 'link', cookieId: cookie, creatorId: creator.id, clickId: k.id, linkTemplateId: tpl.id, url: `${PUB}/w/trk-tpl/${creator.code}` }));
    assert.equal(Number(tch.link_template_id), Number(tpl.id));
    assert.equal((await row('SELECT data FROM events WHERE dedupe_key=$1', [`click:${k.id}`])).data.link_template_id, Number(tpl.id));
  });

  await t.test('registration with no tracked visit gets a form touch', async () => {
    const r = await register('walkin@example.test', cid(), '', new Date(), `${PUB}/w/?utm_source=poster&email=x@y.z`);
    const tch = await row('SELECT * FROM touches WHERE id=$1', [r.first]);
    assert.equal(tch.kind, 'form'); assert.equal(tch.medium, 'form', 'GHL medium value for a capture'); assert.equal(tch.url, `${PUB}/w/?utm_source=poster`);
    assert.equal(tch.session_source, 'Others');
    const noCookie = await register('nocookie@example.test', null, '', new Date());
    assert.ok(noCookie.first, 'every contact gets a first touch');
    assert.equal((await row('SELECT session_source FROM touches WHERE id=$1', [noCookie.first])).session_source, 'Direct Traffic');
  });

  await t.test('sale: email match; touches fixed at payment time; set once; commissions untouched', async () => {
    const before = (await pool.query('SELECT * FROM commissions ORDER BY id')).rows;
    const pay = await charge('buyer@example.test');
    const commissionsAfterCharge = (await pool.query('SELECT * FROM commissions ORDER BY id')).rows;
    const res = await transaction(pool, db => tracking.attributeSale(db, system, pay.id));
    assert.equal(res.method, 'email');
    const c = await row('SELECT * FROM contacts WHERE id=$1', [buyer]);
    assert.equal(res.first, Number(c.first_touch_id)); assert.equal(res.last, Number(c.last_touch_id));
    assert.deepEqual((await pool.query('SELECT * FROM commissions ORDER BY id')).rows, commissionsAfterCharge, 'attribution never writes commissions');
    assert.ok(commissionsAfterCharge.length > before.length, 'the sale itself was credited by syncCommission as before');
    // A later touch and a refund do not move the sale's touches.
    const cookie = (await row('SELECT cookie_id FROM touches WHERE id=$1', [c.first_touch_id])).cookie_id;
    await click(creator, cookie, { utm_source: 'youtube' });
    await charge('buyer@example.test', { refunded: 1000, chargeId: pay.stripe_charge_id });
    const again = await transaction(pool, db => tracking.attributeSale(db, system, pay.id));
    assert.deepEqual(again, res);
    const stored = await row('SELECT * FROM payments WHERE id=$1', [pay.id]);
    assert.equal(Number(stored.last_touch_id), res.last); assert.equal(Number(stored.contact_id), buyer);
    assert.equal(await count("SELECT count(*) n FROM admin_audit WHERE action='sale attribution' AND target=$1", [String(pay.id)]), 1);
  });

  await t.test('sale: link data wins over email; manual credit is the last resort', async () => {
    const cookie = cid(), linkTouch = await click(other, cookie, { utm_source: 'x' }, new Date(Date.now() - 2 * day));
    const pay = await charge('buyer@example.test', { cookie }); // handleStripe attributes the charge from its ca_cid metadata
    const res = await transaction(pool, db => tracking.attributeSale(db, system, pay.id, { cookieId: cookie }));
    assert.equal(res.method, 'link'); assert.equal(res.last, Number(linkTouch.id));
    const after = await row('SELECT * FROM contacts WHERE id=$1', [buyer]);
    assert.equal(Number(after.last_touch_id), Number(linkTouch.id), 'a sale is a recorded interaction: Latest Attribution moves to its newer touch');
    assert.equal(after.last_attribution_source.utmSource, 'x');
    assert.equal(res.first, Number((await row('SELECT first_touch_id FROM contacts WHERE id=$1', [buyer])).first_touch_id), 'first touch is the contact first touch');
    // No contact, no touches: owner credit becomes a CRM UI touch, once.
    const stranger = await charge('stranger@example.test');
    assert.equal(await transaction(pool, db => tracking.attributeSale(db, system, stranger.id)), null);
    assert.equal((await row('SELECT touch_method FROM payments WHERE id=$1', [stranger.id])).touch_method, null);
    await unattributed.credit(store, stranger.id, { creator_id: creator.id, touched_on: new Date(Date.now() - day).toISOString().slice(0, 10), reason: 'Bank transfer note' });
    const m = await transaction(pool, db => tracking.attributeSale(db, system, stranger.id));
    assert.equal(m.method, 'manual'); assert.equal(m.first, m.last);
    const mt = await row('SELECT * FROM touches WHERE id=$1', [m.first]);
    assert.equal(mt.session_source, 'CRM UI'); assert.equal(Number(mt.creator_id), Number(creator.id)); assert.equal(mt.url, null);
    assert.equal(tracking.ghl(mt).url, 'CRM UI');
    assert.deepEqual(await transaction(pool, db => tracking.attributeSale(db, system, stranger.id)), m);
    assert.equal(await count("SELECT count(*) n FROM touches WHERE kind='manual' AND payment_id=$1", [stranger.id]), 1);
  });

  await t.test('money regression: commissions are identical with and without touches', async () => {
    const flow = async (email, track) => {
      const cookie = cid();
      // Clicks a second back: store.register compares a JS millisecond clock with Postgres microseconds.
      const at = new Date(Date.now() - 1000);
      if (track) await click(creator, cookie, { utm_source: 'instagram', utm_campaign: 'bio' }, at);
      else {
        await store.click(creator, cookie, 'ip-' + cookie.slice(0, 12), 'UA test', { utm_source: 'instagram', utm_campaign: 'bio' });
        await pool.query('UPDATE clicks SET ts=$1 WHERE cookie_id=$2', [at, cookie]);
      }
      if (track) await register(email, cookie, creator.code);
      else await store.register(cleanRegistration({ first_name: 'Sam', last_name: 'Buyer', email, phone: '0400222333', consent: true, creator_code: creator.code }),
        { ca_cid: cookie, ca_ref: creator.code }, 'ip');
      const pay = await charge(email, { offset: 5 });
      if (track) await transaction(pool, db => tracking.attributeSale(db, system, pay.id));
      await charge(email, { refunded: 30000, chargeId: pay.stripe_charge_id, offset: 5 });
      if (track) await transaction(pool, db => tracking.attributeSale(db, system, pay.id));
      return row('SELECT creator_id,amount,reversed_amount,status,rate_bp FROM commissions WHERE payment_id=$1', [pay.id]);
    };
    const withTouches = await flow('money-a@example.test', true), without = await flow('money-b@example.test', false);
    assert.ok(withTouches && Number(withTouches.amount) > 0);
    assert.deepEqual(withTouches, without);
  });

  await t.test('timeline: owner only, audited, no message bodies or personal data', async () => {
    await assert.rejects(tracking.timeline(system, buyer, { role: 'creator', id: creator.id }), e => e.status === 404);
    await assert.rejects(tracking.timeline(system, buyer, null), e => e.status === 404);
    await assert.rejects(tracking.timeline(system, '1 OR 1=1', { role: 'owner' }), e => e.status === 404);
    await transaction(pool, db => platform.outbox.queue(db, system, { channel: 'email', audience: 'contact', contactId: buyer, to: 'buyer@example.test',
      subject: 'Hi', body: 'SECRET BODY', marketing: false, idempotencyKey: 'trk-msg-1', source: 'owner' }));
    const n = await count("SELECT count(*) n FROM admin_audit WHERE action='contact view'");
    const tl = await tracking.timeline(system, buyer, { role: 'owner' });
    assert.equal(await count("SELECT count(*) n FROM admin_audit WHERE action='contact view'"), n + 1);
    const types = new Set(tl.items.map(i => i.type));
    for (const k of ['touch', 'registration', 'payment', 'commission', 'message', 'event']) assert.ok(types.has(k), k);
    for (let i = 1; i < tl.items.length; i++) assert.ok(tl.items[i - 1].at >= tl.items[i].at, 'newest first');
    assert.equal(tl.first_attribution.sessionSource, 'Social Media');
    assert.deepEqual(tl.first_attribution, (await row('SELECT attribution_source FROM contacts WHERE id=$1', [buyer])).attribution_source, 'timeline and stored First Attribution agree');
    assert.deepEqual(Object.keys(tl.latest_attribution), tracking.GHL_KEYS);
    const json = JSON.stringify(tl);
    assert.ok(!json.includes('SECRET BODY') && !json.includes('buyer@example.test') && !json.includes('Sam') && !json.includes('ip_hmac'));
    assert.ok(tl.items.filter(i => i.type === 'payment').every(i => Number.isSafeInteger(i.gross)));
  });

  await t.test('creator sources cover own registrations only; forget clears device traces', async () => {
    const mine = await tracking.creatorSources(pool, creator.id), theirs = await tracking.creatorSources(pool, other.id);
    const ownIds = (await pool.query('SELECT id FROM registrations WHERE creator_id=$1', [creator.id])).rows.map(r => Number(r.id));
    assert.ok(Object.keys(mine).length > 0);
    for (const id of Object.keys(mine)) assert.ok(ownIds.includes(Number(id)));
    for (const id of Object.keys(theirs)) assert.ok(!ownIds.includes(Number(id)));
    await tracking.forget(system, buyer);
    assert.equal(await count('SELECT count(*) n FROM touches WHERE contact_id=$1 AND (ip_hmac IS NOT NULL OR ua IS NOT NULL)', [buyer]), 0);
    assert.equal((await row('SELECT action FROM admin_audit ORDER BY id DESC LIMIT 1')).action, 'touches forgotten');
  });
});
