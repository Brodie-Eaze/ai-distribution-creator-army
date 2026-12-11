const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../server');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('PostgreSQL and HTTP creator journey', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config;
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-test-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  const schema = 'test_' + crypto.randomBytes(8).toString('hex'), control = new Pool(config);
  let pool, server;
  t.after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    if (pool) await pool.end();
    await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end();
    if (dir) {
      execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' });
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key', ADMIN_PASSWORD: 'test-password',
    GHL_INBOUND_SECRET: 'ghl-test', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  const logs = [];
  server = await createServer({ pool, env, log: line => logs.push(line) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, body, headers = {}) => fetch(base + route, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const row = async (sql, values) => (await pool.query(sql, values)).rows[0];
  const csrf = html => /name="csrf" value="([a-f0-9]+)"/.exec(html)?.[1];
  const cookies = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const applicant = { first_name: 'Pat', last_name: 'Creator', email: 'creator@example.com', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/pat', audience: '1k to 10k' }] };
  const registrant = { first_name: 'Kim', last_name: 'Visitor', email: 'kim@example.com', phone: '0400654321', consent: true };
  let adminCookie, adminCsrf, creator, links, referralCookie, startCookie, startCsrf;
  const stripe = async (id, type, object) => {
    const raw = JSON.stringify({ id, type, data: { object } }), ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${ts}.${raw}`).digest('hex');
    return fetch(base + '/hooks/stripe', { method: 'POST', headers: { 'Stripe-Signature': `t=${ts},v1=${sig}` }, body: raw });
  };
  const charge = { id: 'ch_one', created: Math.floor(Date.now() / 1000), amount: 10000, amount_refunded: 0, currency: 'aud',
    billing_details: { email: 'KIM@EXAMPLE.COM' }, metadata: { product_id: 'prod_seat' }, balance_transaction: { fee: 300, net: 9700 } };

  await t.test('migrations rerun safely, static files remain available and private paths stay private', async () => {
    const { migrate } = require('../lib/db'); await migrate(pool);
    assert.equal((await request('/')).status, 200);
    assert.equal((await request('/server.js')).status, 302);
    assert.equal((await request('/db/migrations/001-system.sql')).status, 302);
    assert.equal((await request('/system.css')).status, 200);
  });
  await t.test('forms validate, honeypots disappear and missing relays succeed after encrypted persistence', async () => {
    assert.equal((await request('/api/apply', {})).status, 400);
    assert.equal((await request('/api/apply', { company: 'bot' })).status, 200);
    assert.equal((await request('/api/apply', applicant)).status, 200);
    assert.equal((await request('/api/register', { ...registrant, consent: false })).status, 400);
    const a = await row('SELECT * FROM applications');
    assert.equal(a.status, 'pending');
    assert.ok(!JSON.stringify(a).includes('creator@example.com'));
    assert.ok(!JSON.stringify(a).includes('Pat'));
    assert.ok(!JSON.stringify(a).includes('0400123456'));
    assert.ok(logs.includes('apply: GHL_HOOK not set'));
    assert.equal((await request('/api/register', registrant, { Origin: 'https://evil.example' })).status, 403);
    const malformed = await fetch(base + '/api/register', { method: 'POST', body: 'null' }); assert.equal(malformed.status, 400);
  });
  await t.test('admin password, signed session, CSRF and approval create hashed links', async () => {
    assert.match(await (await request('/admin')).text(), /Admin sign in/);
    assert.equal((await request('/admin/login', { password: 'wrong' })).status, 401);
    const login = await request('/admin/login', { password: env.ADMIN_PASSWORD }); assert.equal(login.status, 303); adminCookie = cookies(login);
    let page = await (await request('/admin', undefined, { Cookie: adminCookie })).text(); adminCsrf = csrf(page);
    const a = await row('SELECT id FROM applications');
    assert.equal((await request(`/admin/applications/${a.id}/approve`, {}, { Cookie: adminCookie })).status, 403);
    const approved = await request(`/admin/applications/${a.id}/approve`, { csrf: adminCsrf }, { Cookie: adminCookie });
    assert.equal(approved.status, 200); page = await approved.text();
    links = { dashboard: /href="([^\"]*\/me\/[^\"]+)"/.exec(page)?.[1], onboarding: /href="([^\"]*\/start\/[^\"]+)"/.exec(page)?.[1] };
    assert.ok(links.dashboard && links.onboarding);
    creator = await row('SELECT * FROM creators');
    assert.match(creator.code, /^[a-z0-9-]+-[a-z0-9]{3}$/);
    assert.match(creator.code, /^pat-[a-z0-9]{3}$/);
    assert.equal(creator.dashboard_token_hash.length, 64);
    assert.ok(!JSON.stringify(creator).includes(links.dashboard.split('/').at(-1)));
    assert.ok(!JSON.stringify(creator).includes('Pat'));
    const again = await request(`/admin/applications/${a.id}/approve`, { csrf: adminCsrf }, { Cookie: adminCookie });
    assert.equal(again.status, 409);
    assert.equal((await row('SELECT count(*)::int AS n FROM creators')).n, 1);
  });
  await t.test('creator links set private 90-day cookies and preserve UTM while unknown links fall back', async () => {
    const head = await fetch(`${base}/c/${creator.code}`, { method: 'HEAD', redirect: 'manual' });
    assert.equal(head.status, 302);
    const click = await request(`/c/${creator.code}?utm_source=instagram&email=private@example.com`);
    assert.equal(click.status, 302); assert.equal(click.headers.get('location'), `/w/${creator.code}?utm_source=instagram`);
    assert.match(click.headers.get('set-cookie'), /HttpOnly/); assert.match(click.headers.get('set-cookie'), /SameSite=Lax/);
    assert.match(click.headers.get('set-cookie'), /Max-Age=7776000/); referralCookie = cookies(click);
    assert.equal((await request('/c/missing')).headers.get('location'), '/w/');
    assert.equal((await request('/c/NOT_A_CODE')).headers.get('location'), '/w/');
    const html = await (await request(`/w/${creator.code}`)).text();
    assert.match(html, /Shared by Pat Creator/); assert.match(html, /free live workshop/i);
    assert.doesNotMatch(html, /[\u2013\u2014]/);
    assert.equal((await row('SELECT count(*)::int AS n FROM clicks')).n, 1);
  });
  await t.test('registration honors the recorded cookie over page code and GHL attendance is authenticated', async () => {
    const reg = await request('/api/register', { ...registrant, creator_code: 'missing' }, { Cookie: referralCookie }); assert.equal(reg.status, 200);
    const r = await row('SELECT * FROM registrations ORDER BY ts DESC');
    assert.equal(r.creator_id, creator.id); assert.ok(!JSON.stringify(r).includes('kim@example.com'));
    assert.equal((await request('/hooks/ghl/attended', { email: registrant.email })).status, 401);
    assert.equal((await request('/hooks/ghl/attended', { email: registrant.email }, { 'x-ghl-secret': 'ghl-test' })).status, 200);
    assert.ok((await row('SELECT attended_at FROM registrations ORDER BY ts DESC')).attended_at);
  });
  await t.test('Stripe rejects forged signatures and excludes known non-seat products', async () => {
    assert.equal((await request('/hooks/stripe', {})).status, 400);
    assert.equal((await stripe('evt_other', 'charge.succeeded', { ...charge, id: 'ch_other', metadata: { product_id: 'prod_other' } })).status, 200);
    assert.equal((await row('SELECT count(*)::int AS n FROM payments')).n, 0);
  });
  await t.test('charges are idempotent, instalments earn separately and partners count once', async () => {
    charge.created = Math.ceil(Date.now() / 1000);
    for (let i = 0; i < 2; i++) assert.equal((await stripe('evt_one', 'charge.succeeded', charge)).status, 200);
    assert.equal((await stripe('evt_same_charge', 'charge.succeeded', charge)).status, 200);
    assert.equal((await row('SELECT count(*)::int AS n FROM payments')).n, 1);
    assert.equal(Number((await row('SELECT amount FROM commissions')).amount), 485);
    assert.equal((await stripe('evt_two', 'charge.succeeded', { ...charge, id: 'ch_two', balance_transaction: 'txn_unexpanded' })).status, 200);
    assert.equal((await row("SELECT fee_pending FROM payments WHERE stripe_charge_id='ch_two'")).fee_pending, true);
    const html = await (await request(new URL(links.dashboard).pathname)).text();
    assert.match(html, /Partners started/); assert.match(html, /AUD/);
    const { metrics } = require('../lib/store'); const m = await metrics(pool, creator.id);
    assert.equal(m.all.partners, 1); assert.equal(m.all.clicks, 1); assert.equal(m.all.registrations, 1); assert.equal(m.all.attended, 1);
    assert.equal(m.all.money.aud.pending, 985);
    const other = await request('/me/' + 'x'.repeat(43)); assert.equal(other.status, 404);
  });
  await t.test('partial and full refunds reverse proportionally, including duplicate and out-of-order events', async () => {
    assert.equal((await stripe('evt_refund_half', 'charge.refunded', { ...charge, amount_refunded: 5000 })).status, 200);
    assert.equal(Number((await row('SELECT reversed_amount FROM commissions ORDER BY id')).reversed_amount), 243);
    assert.equal((await stripe('evt_refund_full', 'charge.refunded', { ...charge, amount_refunded: 10000 })).status, 200);
    await stripe('evt_refund_full', 'charge.refunded', { ...charge, amount_refunded: 10000 });
    await stripe('evt_old_refund', 'charge.refunded', { ...charge, amount_refunded: 5000 });
    assert.equal((await row('SELECT status FROM commissions ORDER BY id')).status, 'reversed');
    assert.equal(Number((await row('SELECT reversed_amount FROM commissions ORDER BY id')).reversed_amount), 485);
    await stripe('evt_refund_first', 'charge.refunded', { ...charge, id: 'ch_refund_first', amount_refunded: 10000 });
    await stripe('evt_success_later', 'charge.succeeded', { ...charge, id: 'ch_refund_first' });
    assert.equal(Number((await row("SELECT refunded_amount FROM payments WHERE stripe_charge_id='ch_refund_first'")).refunded_amount), 10000);
  });
  await t.test('onboarding saves agreement evidence and checklist without needing plaintext dashboard tokens', async () => {
    const start = await request(new URL(links.onboarding).pathname); startCookie = cookies(start); let html = await start.text(); startCsrf = csrf(html);
    const dashboardTab = await request('/me/', undefined, { Cookie: startCookie });
    assert.equal(dashboardTab.headers.get('set-cookie'), null);
    assert.match(html, /DRAFT, needs legal review/); assert.doesNotMatch(html, /Join the Discord/);
    const version = /name="agreement_version" value="([a-f0-9]+)"/.exec(html)[1];
    assert.equal((await request('/start/', { csrf: startCsrf, agreement: true, agreement_version: 'old' }, { Cookie: startCookie })).status, 409);
    assert.equal((await request('/start/', { csrf: startCsrf, agreement: true, agreement_version: version, link_copied: true, disclosure: true, first_post: true }, { Cookie: startCookie })).status, 303);
    const c = await row('SELECT * FROM creators'); assert.ok(c.agreement_accepted_at); assert.equal(c.agreement_version, version); assert.equal(c.agreement_ip_hmac.length, 64); assert.equal(c.checklist.first_post, true);
    html = await (await request('/me/', undefined, { Cookie: startCookie })).text(); assert.match(html, /Your creator dashboard/);
  });
  await t.test('late expanded fees correct provisional commissions without duplicate payments', async () => {
    await stripe('evt_fee_correction', 'charge.succeeded', { ...charge, id: 'ch_two' });
    const p = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_two'");
    assert.equal(p.fee_pending, false); assert.equal(Number(p.net), 9700);
    const c = await row('SELECT * FROM commissions WHERE payment_id=$1', [p.id]); assert.equal(Number(c.amount), 485);
  });
  await t.test('competing creators use the last click and retain the original click timestamp', async () => {
    const { Store } = require('../lib/store'), { privacy } = require('../lib/security'); const s = new Store(pool, privacy(env));
    const a = await s.apply({ ...applicant, email: 'secondcreator@example.com' }, 'test-hmac');
    const second = (await s.approve(a.id)).creator;
    const one = await request(`/c/${creator.code}`), browserCookie = cookies(one);
    const two = await request(`/c/${second.code}`, undefined, { Cookie: browserCookie });
    const cid = /ca_cid=([^;]+)/.exec(browserCookie)[1];
    await pool.query(`UPDATE clicks SET ts=date_trunc('second',now()-interval '1 day')+
      CASE WHEN creator_id=$2 THEN interval '100 microseconds' ELSE interval '200 microseconds' END WHERE cookie_id=$1`, [cid, creator.id]);
    assert.equal((await request('/api/register', { ...registrant, email: 'lastclick@example.com', creator_code: creator.code }, { Cookie: cookies(two) })).status, 200);
    const r = await row('SELECT * FROM registrations ORDER BY id DESC'); assert.equal(r.creator_id, second.id);
    assert.ok(+r.attributed_at < Date.now() - 23 * 3600000);
    await stripe('evt_lastclick', 'charge.succeeded', { ...charge, id: 'ch_lastclick', created: Math.ceil(Date.now() / 1000), billing_details: { email: 'lastclick@example.com' } });
    const paid = await row("SELECT c.creator_id FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_lastclick'");
    assert.equal(paid.creator_id, second.id);
    await pool.query("UPDATE creators SET status='inactive' WHERE id=$1", [second.id]);
    assert.equal((await request(`/c/${second.code}`)).headers.get('location'), '/w/');
  });
  await t.test('a recent registration cannot renew an expired click and direct page codes provide fallback', async () => {
    const click = await request(`/c/${creator.code}`), browserCookie = cookies(click), cid = /ca_cid=([^;]+)/.exec(browserCookie)[1];
    await pool.query("UPDATE clicks SET ts=now()-interval '89 days' WHERE cookie_id=$1", [cid]);
    assert.equal((await request('/api/register', { ...registrant, email: 'expired@example.com' }, { Cookie: browserCookie })).status, 200);
    const r = await row('SELECT * FROM registrations ORDER BY id DESC');
    assert.ok(+r.attributed_at < Date.now() - 88 * 86400000);
    await pool.query("UPDATE clicks SET ts=now()-interval '91 days' WHERE cookie_id=$1", [cid]);
    await pool.query("UPDATE registrations SET attributed_at=now()-interval '91 days' WHERE id=$1", [r.id]);
    await stripe('evt_expired', 'charge.succeeded', { ...charge, id: 'ch_expired', created: Math.ceil(Date.now() / 1000), billing_details: { email: 'expired@example.com' } });
    assert.equal((await row("SELECT count(*)::int AS n FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_expired'")).n, 0);
    assert.equal((await request('/api/register', { ...registrant, email: 'direct@example.com', creator_code: creator.code })).status, 200);
    assert.equal((await row('SELECT creator_id FROM registrations ORDER BY id DESC')).creator_id, creator.id);
  });
  await t.test('HTTP boundaries reject malformed attendance, oversized input and repeated submissions', async () => {
    assert.equal((await request('/hooks/ghl/attended', { email: 17 }, { 'x-ghl-secret': 'ghl-test' })).status, 400);
    const large = await request('/api/apply', { why: 'x'.repeat(21000) }); assert.equal(large.status, 413);
    for (let i = 0; i < 5; i++) assert.equal((await request('/api/register', {}, { 'x-forwarded-for': '192.0.2.19' })).status, 400);
    assert.equal((await request('/api/register', {}, { 'x-forwarded-for': '192.0.2.19' })).status, 429);
    assert.equal((await request('/api/register', { company: 'bot' }, { 'x-forwarded-for': '192.0.2.19' })).status, 200);
  });
  await t.test('admin decline saves status and concurrent Stripe deliveries produce one commission', async () => {
    assert.equal((await request('/api/apply', { ...applicant, email: 'decline@example.com' })).status, 200);
    const a = await row('SELECT id FROM applications ORDER BY id DESC');
    assert.equal((await request(`/admin/applications/${a.id}/decline`, { csrf: adminCsrf }, { Cookie: adminCookie })).status, 303);
    assert.equal((await row('SELECT status FROM applications WHERE id=$1', [a.id])).status, 'declined');
    const responses = await Promise.all(['evt_parallel_one', 'evt_parallel_two'].map(id => stripe(id, 'charge.succeeded', { ...charge, id: 'ch_parallel' })));
    assert.ok(responses.every(r => r.status === 200));
    assert.equal((await row("SELECT count(*)::int AS n FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_parallel'")).n, 1);
  });
  await t.test('reissuing tokens invalidates old links and sessions', async () => {
    const res = await request(`/admin/creators/${creator.id}/reissue`, { csrf: adminCsrf }, { Cookie: adminCookie }); assert.equal(res.status, 200);
    assert.equal((await request(new URL(links.dashboard).pathname)).status, 404);
    assert.equal((await request(new URL(links.onboarding).pathname)).status, 404);
    assert.equal((await request('/me/', undefined, { Cookie: startCookie })).status, 404);
  });
  await t.test('logs contain no names, email addresses, phone numbers or tokens', () => {
    assert.doesNotMatch(logs.join('\n'), /Pat|Kim|@|0400|\/me\/|\/start\//);
  });
});
