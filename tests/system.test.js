const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { cleanApplication } = require('../backend/lib/input');
const dueNow = async (id, st) => { const g = (await require('../backend/lib/hub').pendingPayouts(st)).find(r => String(r.creator_id) === String(id) && r.currency === 'aud'); return { amount: String(g?.payable ?? 0), currency: 'aud', lines: g?.lines ?? require('../backend/lib/payouts').lineKey([]) }; };
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('PostgreSQL and HTTP creator journey', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(resolve => server.close(resolve));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* Startup may have failed before Postgres was running. */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-test-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password',
    GHL_INBOUND_SECRET: 'ghl-test', STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  const logs = [];
  server = await createServer({ pool, env, log: line => logs.push(line) });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (route, body, headers = {}) => fetch(base + route, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
    headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const row = async (sql, values) => (await pool.query(sql, values)).rows[0];
  const csrf = html => /name="csrf" value="([a-f0-9]+)"/.exec(html)?.[1];
  const cookies = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const applicant = { first_name: 'Pat', last_name: 'Creator', email: 'creator@example.com', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/pat', audience: '1k to 10k' }] };
  const registrant = { first_name: 'Kim', last_name: 'Visitor', email: 'kim@example.com', phone: '0400654321', consent: true };
  let loginCookie, loginCsrf, adminCookie, adminCsrf, creator, links, referralCookie, startCookie, startCsrf;
  const stripe = async (id, type, object) => {
    const raw = JSON.stringify({ id, type, data: { object } }), ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${ts}.${raw}`).digest('hex');
    return fetch(base + '/hooks/stripe', { method: 'POST', headers: { 'Stripe-Signature': `t=${ts},v1=${sig}` }, body: raw });
  };
  const charge = { id: 'ch_one', created: Math.floor(Date.now() / 1000), amount: 10000, amount_refunded: 0, currency: 'aud',
    billing_details: { email: 'KIM@EXAMPLE.COM' }, metadata: { product_id: 'prod_seat' }, balance_transaction: { fee: 300, net: 9700 } };

  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT (key) DO UPDATE SET value='0'"); // these money tests use amounts under the A$50 default minimum
  await t.test('migrations rerun safely, static files remain available and private paths stay private', async () => {
    const { migrate } = require('../backend/lib/db'); await migrate(pool);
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
    // Ciphertext is random base64 and can spell "Pat" by chance, so drop v2: values before looking for plaintext.
    const plain = JSON.stringify(a).replace(/v2:[A-Za-z0-9+/=]+/g, '');
    assert.ok(!plain.includes('creator@example.com'));
    assert.ok(!plain.includes('Pat'));
    assert.ok(!plain.includes('0400123456'));
    // The GHL relay runs after the reply (no timing tell on repeat emails), so give it a moment.
    for (let i = 0; i < 40 && !logs.includes('apply: GHL_HOOK not set'); i++) await new Promise(r => setTimeout(r, 50));
    assert.ok(logs.includes('apply: GHL_HOOK not set'));
    assert.equal((await request('/api/register', registrant, { Origin: 'https://alternate.up.railway.app' })).status, 200);
    const malformed = await fetch(base + '/api/register', { method: 'POST', body: 'null' }); assert.equal(malformed.status, 400);
  });
  await t.test('admin password, signed session, CSRF and approval create hashed links', async () => {
    const form = await request('/admin'); loginCookie = cookies(form); const loginHtml = await form.text(); loginCsrf = csrf(loginHtml);
    assert.match(loginHtml, /Admin sign in/);
    assert.equal((await request('/admin/login', { password: env.ADMIN_PASSWORD })).status, 403);
    assert.equal((await request('/admin/login', { password: 'wrong', csrf: loginCsrf }, { Cookie: loginCookie })).status, 401);
    const login = await request('/admin/login', { password: env.ADMIN_PASSWORD, csrf: loginCsrf }, { Cookie: loginCookie, Origin: 'https://same-service.up.railway.app' }); assert.equal(login.status, 303); adminCookie = cookies(login);
    let page = await (await request('/admin', undefined, { Cookie: adminCookie })).text(); adminCsrf = csrf(page);
    // Portfolio: a file uploads on its own, the application carries its name, only an admin can open it.
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64');
    const fd = new FormData(); fd.append('media', new Blob([png]), 'a.png');
    const up = await fetch(base + '/api/apply/media', { method: 'POST', body: fd }); assert.equal(up.status, 200);
    const { name } = await up.json(); assert.match(name, /^[a-f0-9]{40}\.png$/);
    assert.equal((await request('/api/apply', { ...applicant, email: 'folio@example.com', portfolio: [name, '../server.js'] })).status, 200);
    const folio = await row('SELECT id FROM applications ORDER BY id DESC LIMIT 1');
    const review = await (await request(`/admin/applications/${folio.id}`, undefined, { Cookie: adminCookie })).text();
    assert.ok(review.includes(`/admin/portfolio/${name}`)); assert.ok(!review.includes('server.js'));
    assert.equal((await request(`/admin/portfolio/${name}`)).status, 302);
    assert.equal((await request(`/admin/portfolio/${name}`, undefined, { Cookie: adminCookie })).status, 200);
    await pool.query('DELETE FROM applications WHERE id=$1', [folio.id]);
    const a = await row('SELECT id FROM applications');
    assert.equal((await request(`/admin/applications/${a.id}/approve`, {}, { Cookie: adminCookie })).status, 403);
    const approved = await request(`/admin/applications/${a.id}/approve`, { csrf: adminCsrf }, { Cookie: adminCookie });
    assert.equal(approved.status, 200); page = await approved.text();
    links = { onboarding: /data-copy="([^\"]*\/start\/[^\"]+)"/.exec(page)?.[1] };
    assert.ok(links.onboarding); assert.doesNotMatch(page, /\/me\/[\w-]{43}/, 'no bookmark sign-in link');
    creator = await row('SELECT * FROM creators');
    assert.match(creator.code, /^[a-z0-9-]+-[a-z0-9]{3}$/);
    assert.match(creator.code, /^pat-[a-z0-9]{3}$/);
    assert.equal(creator.dashboard_token_hash.length, 64);
    assert.ok(!JSON.stringify(creator).includes(links.onboarding.split('/').at(-1)));
    assert.ok(!JSON.stringify(creator).replace(/v2:[A-Za-z0-9+/=]+/g, '').includes('Pat'));
    const again = await request(`/admin/applications/${a.id}/approve`, { csrf: adminCsrf }, { Cookie: adminCookie });
    assert.equal(again.status, 409);
    assert.equal((await row('SELECT count(*)::int AS n FROM creators')).n, 1);
    // Add creator reuses this approval path; it needs CSRF and every field before it writes anything.
    assert.equal((await request('/admin/creators/add', { first_name: 'Sam' }, { Cookie: adminCookie })).status, 403);
    assert.equal((await request('/admin/creators/add', { csrf: adminCsrf, first_name: 'Sam', last_name: 'Lee', email: 'sam@example.test', phone: '1', platform: 'TikTok', link: 'not a link' }, { Cookie: adminCookie })).status, 400);
    // Home nudge emails for real (and rotates links), so it refuses without the confirm tick.
    assert.equal((await request('/admin/creators/nudge/agreement', { csrf: adminCsrf }, { Cookie: adminCookie })).status, 400);
    // Workshop link set in the console sends the workshop route (where creator links land) there at once; cleared, the hosted page shows.
    assert.equal((await request('/admin/workshops/link', { csrf: adminCsrf, url: 'http://not-https.test' }, { Cookie: adminCookie })).status, 400);
    assert.equal((await request('/admin/workshops/link', { csrf: adminCsrf, url: 'https://workshop.example.test/join' }, { Cookie: adminCookie })).status, 303);
    assert.match((await fetch(`${base}/w/${creator.code}`, { redirect: 'manual' })).headers.get('location'), /^https:\/\/workshop\.example\.test\/join\?.*creator=/);
    await request('/admin/workshops/link', { csrf: adminCsrf, url: '' }, { Cookie: adminCookie });
    assert.equal((await fetch(`${base}/w/${creator.code}`, { redirect: 'manual' })).status, 200);
    // A date added in the console is the next workshop the public page shows; removed, it is gone.
    assert.equal((await request('/admin/workshops/dates', { csrf: adminCsrf, date: '2020-01-01', time: '10:00' }, { Cookie: adminCookie })).status, 400);
    const soon = new Date(Date.now() + 3 * 86400000 + 10 * 3600000).toISOString().slice(0, 10);
    assert.equal((await request('/admin/workshops/dates', { csrf: adminCsrf, date: soon, time: '18:30', title: 'Test intro night' }, { Cookie: adminCookie })).status, 303);
    assert.match(await (await fetch(`${base}/w/`)).text(), /Test intro night/);
    const wid = (await row('SELECT id FROM workshop_dates')).id;
    await request(`/admin/workshops/dates/${wid}/delete`, { csrf: adminCsrf }, { Cookie: adminCookie });
    assert.doesNotMatch(await (await fetch(`${base}/w/`)).text(), /Test intro night/);
    assert.equal((await row('SELECT count(*)::int AS n FROM applications')).n, 1);
  });
  await t.test('creator links set private 90-day cookies and preserve UTM while unknown links fall back', async () => {
    const clicks = async () => (await row('SELECT count(*)::int AS n FROM clicks')).n, before = await clicks();
    const head = await fetch(`${base}/c/${creator.code}`, { method: 'HEAD', redirect: 'manual' });
    assert.equal(head.status, 302); assert.equal(await clicks(), before, 'HEAD is not a click');
    const click = await request(`/c/${creator.code}?utm_source=instagram&email=private@example.com`);
    assert.equal(click.status, 302); assert.match(click.headers.get('location'), /^\/w\/pat-creator\?utm_source=instagram&creator=pat-creator&cid=[\w-]{43}$/);
    assert.match(click.headers.get('set-cookie'), /HttpOnly/); assert.match(click.headers.get('set-cookie'), /SameSite=Lax/);
    assert.match(click.headers.get('set-cookie'), /Max-Age=7776000/); referralCookie = cookies(click);
    assert.equal((await request('/c/missing')).headers.get('location'), '/w/');
    assert.equal((await request('/c/NOT_A_CODE')).headers.get('location'), '/w/');
    assert.equal(await clicks(), before + 1, 'one click for the link, none for names nobody has');
    const html = await (await request(click.headers.get('location'), undefined, { Cookie: referralCookie })).text();
    assert.equal(await clicks(), before + 1, 'arriving on the page after the link is the same click, not a second one');
    assert.equal((await request(`/w/${creator.code}`)).status, 200); assert.equal(await clicks(), before + 2, 'R-18: the page opened directly is a click too');
    assert.match(html, /Shared by Pat Creator/); assert.match(html, /free live workshop/i);
    assert.doesNotMatch(html, /[\u2013\u2014]/);
    assert.equal((await row('SELECT count(*)::int AS n FROM counted_clicks')).n, 1, 'all inside the hour from one browser and network: one counted click');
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
    // The fixture puts collection after registration in the next second; let that time arrive before reporting.
    if (charge.created * 1000 > Date.now()) await new Promise(resolve => setTimeout(resolve, charge.created * 1000 - Date.now()));
    const html = await (await request('/hub/results', undefined, { Cookie: cookies(await request(new URL(links.onboarding).pathname)) })).text();
    assert.match(html, /New partners/); assert.match(html, /\b1 new partner\b/);
    const { metrics } = require('../backend/lib/store'); const m = await metrics(pool, creator.id);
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
  await t.test('onboarding opens on the portal shell, saves the checklist, and refuses a bare agreement tick', async () => {
    const start = await request(new URL(links.onboarding).pathname); startCookie = cookies(start); let html = await start.text(); startCsrf = csrf(html);
    const dashboardTab = await request('/me/', undefined, { Cookie: startCookie });
    assert.equal(dashboardTab.headers.get('set-cookie'), null);
    assert.match(html, /0 of 4 required/); assert.match(html, /Not available yet/); assert.doesNotMatch(html, /Join the Discord/);
    assert.equal((await request('/start/', { csrf: startCsrf, agreement: true, agreement_version: 'old' }, { Cookie: startCookie })).status, 400, 'acceptance has its own page and typed name');
    assert.equal((await request('/start/', { csrf: startCsrf, link_copied: true, disclosure: true, first_post: true }, { Cookie: startCookie })).status, 303);
    // The accept flow itself is covered in onboarding-b.test.js. Later tests here need a signed creator, so record the older mirror columns.
    await pool.query("UPDATE creators SET agreement_accepted_at=now(),agreement_version='test',agreement_ip_hmac=$1", ['0'.repeat(64)]);
    const c = await row('SELECT * FROM creators'); assert.ok(c.agreement_accepted_at); assert.equal(c.checklist.first_post, true);
    html = await (await request('/hub', undefined, { Cookie: startCookie })).text(); assert.match(html, /id="bellPop"/); assert.doesNotMatch(html.replace(/<div class="tpop" id="bellPop"[\s\S]*?<\/div><\/div>/, ''), /From the team|Welcome in\./, 'announcements live in the bell, not on Home');
  });
  await t.test('late expanded fees correct provisional commissions without duplicate payments', async () => {
    await stripe('evt_fee_correction', 'charge.succeeded', { ...charge, id: 'ch_two' });
    const p = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_two'");
    assert.equal(p.fee_pending, false); assert.equal(Number(p.net), 9700);
    const c = await row('SELECT * FROM commissions WHERE payment_id=$1', [p.id]); assert.equal(Number(c.amount), 485);
  });
  await t.test('competing creators use the last click and retain the original click timestamp', async () => {
    const { Store } = require('../backend/lib/store'), { privacy } = require('../backend/lib/security'); const s = new Store(pool, privacy(env));
    const a = await s.apply(cleanApplication({ ...applicant, email: 'secondcreator@example.com' }), 'test-hmac');
    const second = (await s.approve(a.id)).creator;
    const one = await request(`/c/${creator.code}`), browserCookie = cookies(one);
    const two = await request(`/c/${second.code}`, undefined, { Cookie: browserCookie });
    const cid = /ca_cid=([\w-]{43})/.exec(browserCookie)[1];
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
  await t.test('a recent registration cannot renew an expired click and direct page codes require review', async () => {
    const click = await request(`/c/${creator.code}`), browserCookie = cookies(click), cid = /ca_cid=([\w-]{43})/.exec(browserCookie)[1];
    await pool.query("UPDATE clicks SET ts=now()-interval '89 days' WHERE cookie_id=$1", [cid]);
    assert.equal((await request('/api/register', { ...registrant, email: 'expired@example.com' }, { Cookie: browserCookie })).status, 200);
    const r = await row('SELECT * FROM registrations ORDER BY id DESC');
    assert.ok(+r.attributed_at < Date.now() - 88 * 86400000);
    await pool.query("UPDATE clicks SET ts=now()-interval '91 days' WHERE cookie_id=$1", [cid]);
    await pool.query("UPDATE registrations SET attributed_at=now()-interval '91 days' WHERE id=$1", [r.id]);
    await stripe('evt_expired', 'charge.succeeded', { ...charge, id: 'ch_expired', created: Math.ceil(Date.now() / 1000), billing_details: { email: 'expired@example.com' } });
    assert.equal((await row("SELECT count(*)::int AS n FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_expired'")).n, 0);
    assert.equal((await request('/api/register', { ...registrant, email: 'direct@example.com', creator_code: creator.code }, { 'x-forwarded-for': '192.0.2.20' })).status, 200);
    assert.equal((await row('SELECT creator_id FROM registrations ORDER BY id DESC')).creator_id, null);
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
    assert.equal((await request(`/admin/applications/${a.id}/decline`, { csrf: adminCsrf }, { Cookie: adminCookie })).status, 400);
    assert.equal((await request(`/admin/applications/${a.id}/decline`, { csrf: adminCsrf, reason: '  ' }, { Cookie: adminCookie })).status, 400);
    assert.equal((await request(`/admin/applications/${a.id}/decline`, { csrf: adminCsrf, reason: 'Audience outside our region' }, { Cookie: adminCookie })).status, 303);
    const declined = await row('SELECT status,decline_reason FROM applications WHERE id=$1', [a.id]); assert.equal(declined.status, 'declined');
    assert.doesNotMatch(declined.decline_reason, /Audience/); assert.equal(require('../backend/lib/security').privacy(env).decrypt(declined.decline_reason, 'applications.decline_reason'), 'Audience outside our region');
    assert.match(await (await request('/admin/applications?tab=decided', undefined, { Cookie: adminCookie })).text(), /Audience outside our region/);
    const responses = await Promise.all(['evt_parallel_one', 'evt_parallel_two'].map(id => stripe(id, 'charge.succeeded', { ...charge, id: 'ch_parallel' })));
    assert.ok(responses.every(r => r.status === 200));
    assert.equal((await row("SELECT count(*)::int AS n FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id='ch_parallel'")).n, 1);
  });
  await t.test('SQL migrations run once and failed files roll back fully', async t => {
    const { migrate } = require('../backend/lib/db');
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-migrations-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
    fs.writeFileSync(path.join(folder, 'review-once.sql'), 'CREATE TABLE once_only (id int); INSERT INTO once_only VALUES(1)');
    await migrate(pool, folder); await migrate(pool, folder);
    assert.equal((await row('SELECT count(*)::int AS n FROM once_only')).n, 1);
    fs.writeFileSync(path.join(folder, 'review-rollback.sql'), 'CREATE TABLE rolled_back (id int); SELECT missing_column FROM once_only');
    await assert.rejects(migrate(pool, folder));
    assert.equal((await row("SELECT to_regclass('rolled_back') AS name")).name, null);
    assert.equal((await row("SELECT count(*)::int AS n FROM schema_migrations WHERE name='review-rollback.sql'")).n, 0);
    fs.writeFileSync(path.join(folder, 'review-rollback.sql'), 'CREATE TABLE rolled_back (id int)'); await migrate(pool, folder);
    assert.equal((await row("SELECT count(*)::int AS n FROM schema_migrations WHERE name='review-rollback.sql'")).n, 1);
  });
  const adminPost = (route, body = {}) => request(route, { csrf: adminCsrf, ...body }, { Cookie: adminCookie });
  await t.test('legacy ciphertext and email matching upgrade atomically without losing saved data', async t => {
    const legacySchema = schema + '_legacy'; let legacyPool;
    t.after(async () => { if (legacyPool) await legacyPool.end(); await control.query(`DROP SCHEMA IF EXISTS ${legacySchema} CASCADE`); });
    await control.query(`CREATE SCHEMA ${legacySchema}`); legacyPool = new Pool({ ...config, options: `-c search_path=${legacySchema}` });
    await legacyPool.query(fs.readFileSync(path.join(__dirname, '../database/migrations/001-system.sql'), 'utf8'));
    const oldEncrypt = value => {
      const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(env.DATA_KEY, 'hex'), iv);
      const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), encrypted]).toString('base64');
    };
    const a = cleanApplication(applicant), oldHash = crypto.createHmac('sha256', env.HMAC_KEY).update(a.email).digest('hex');
    const app = (await legacyPool.query('INSERT INTO applications(email_hmac,payload_enc,ip_hmac) VALUES($1,$2,$3) RETURNING *', [oldHash, oldEncrypt(JSON.stringify(a)), 'old-ip-hash'])).rows[0];
    const c = (await legacyPool.query("INSERT INTO creators(application_id,code,display_name,dashboard_token_hash,onboarding_token_hash) VALUES($1,'legacy-abc',$2,'dashboard','onboarding') RETURNING *", [app.id, oldEncrypt('Legacy Creator')])).rows[0];
    await legacyPool.query('INSERT INTO clicks(creator_id,ip_hmac,ua,cookie_id,email_hmac) VALUES($1,$2,$3,$4,$5)', [c.id, 'old-ip-hash', '', 'legacy-cookie', oldHash]);
    const reg = (await legacyPool.query('INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at) VALUES($1,$2,$3,$4,now()) RETURNING id', [c.id, oldHash, oldEncrypt(JSON.stringify(a)), 'old-ip-hash'])).rows[0];
    await legacyPool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,product_unverified) VALUES('ch_legacy',$1,10000,300,9700,'aud',now(),true)", [oldHash]);
    const directHash = crypto.createHmac('sha256', env.HMAC_KEY).update('unverified@example.com').digest('hex');
    await legacyPool.query('INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,attributed_at) VALUES($1,$2,$3,$4,now())', [c.id, directHash, oldEncrypt(JSON.stringify({ ...a, email: 'unverified@example.com' })), 'old-ip-hash']);
    const pending = (await legacyPool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts) VALUES('ch_old_direct',$1,10000,300,9700,'aud',now()) RETURNING id", [directHash])).rows[0];
    await legacyPool.query("INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,485,now())", [pending.id, c.id]);
    const { migrate } = require('../backend/lib/db'), { upgradePrivacy } = require('../backend/lib/upgrade'), { privacy } = require('../backend/lib/security');
    await migrate(legacyPool);
    assert.equal((await legacyPool.query('SELECT count(*)::int AS n FROM commissions')).rows[0].n, 1);
    assert.equal((await legacyPool.query("SELECT status FROM payments WHERE stripe_charge_id='ch_old_direct'")).rows[0].status, 'needs_review');
    await assert.rejects(upgradePrivacy(legacyPool, privacy({ ...env, DATA_KEY: 'cd'.repeat(32) }), { ...env, DATA_KEY: 'cd'.repeat(32) }));
    assert.equal((await legacyPool.query('SELECT payload_enc FROM applications')).rows[0].payload_enc, app.payload_enc);
    const p = privacy(env); await upgradePrivacy(legacyPool, p, env); await upgradePrivacy(legacyPool, p, env);
    const saved = (await legacyPool.query('SELECT * FROM applications')).rows[0];
    assert.equal(p.decrypt(saved.payload_enc, 'applications.payload_enc'), JSON.stringify(a)); assert.equal(saved.email_hmac, p.email(a.email));
    const display = (await legacyPool.query('SELECT display_name FROM creators')).rows[0].display_name; assert.equal(p.decrypt(display, 'creators.display_name'), 'Legacy Creator');
    assert.equal((await legacyPool.query('SELECT email_hmac FROM clicks')).rows[0].email_hmac, p.email(a.email));
    const payment = (await legacyPool.query('SELECT * FROM payments')).rows[0]; assert.equal(payment.email_hmac, p.email(a.email)); assert.equal(payment.status, 'needs_review');
    const r = (await legacyPool.query('SELECT * FROM registrations WHERE id=$1', [reg.id])).rows[0]; assert.equal(r.creator_id, null); assert.equal(r.suggested_creator_id, c.id); assert.equal(r.needs_review, true);
    const { Store, metrics } = require('../backend/lib/store'), { approvePayment } = require('../backend/lib/payments'); const store = new Store(legacyPool, p);
    assert.equal((await metrics(legacyPool, c.id)).all.money.aud?.pending || 0, 0);
    await require('../backend/lib/payouts').payAll(legacyPool, c.id, 'legacy-ref'); assert.equal((await legacyPool.query('SELECT status FROM commissions')).rows[0].status, 'pending');
    await assert.rejects(approvePayment(legacyPool, pending.id), error => error.status === 409);
    const direct = (await legacyPool.query('SELECT id FROM registrations WHERE email_hmac=$1', [p.email('unverified@example.com')])).rows[0];
    await store.attribute(direct.id); await approvePayment(legacyPool, pending.id);
    assert.equal((await metrics(legacyPool, c.id)).all.money.aud.pending, 485);

  });
  await t.test('unverified registration never auto-credits and admin attribution requires CSRF', async () => {
    const r = await row("SELECT * FROM registrations WHERE creator_id IS NULL AND suggested_creator_id IS NOT NULL ORDER BY id DESC");
    assert.ok(r); assert.equal(r.suggested_creator_id, creator.id); assert.equal(r.needs_review, true);
    let html = await (await request('/admin/queues', undefined, { Cookie: adminCookie })).text();
    assert.match(html, /no verified creator/); assert.match(html, /Credit this creator/);
    assert.equal((await request(`/admin/registrations/${r.id}/attribute`, {}, { Cookie: adminCookie })).status, 403);
    assert.equal((await adminPost(`/admin/registrations/${r.id}/attribute`)).status, 303);
    const attributed = await row('SELECT * FROM registrations WHERE id=$1', [r.id]);
    assert.equal(attributed.creator_id, creator.id); assert.equal(attributed.needs_review, false);
    assert.equal((await adminPost(`/admin/registrations/${r.id}/attribute`)).status, 409);
    const { Store } = require('../backend/lib/store'), { privacy } = require('../backend/lib/security'); const s = new Store(pool, privacy(env));
    const forged = await s.register({ ...registrant, email: 'forged@example.com', creator_code: creator.code }, { ca_ref: creator.code, ca_cid: 'unrecorded' }, 'ip-hmac');
    assert.equal(forged.creator, null);
    const bad = await row('SELECT * FROM registrations ORDER BY id DESC'); assert.equal(bad.creator_id, null); assert.equal(bad.needs_review, true);
    const browser = 'expired_browser'; await s.click(creator, browser, 'ip-hmac', '', {}); await pool.query("UPDATE clicks SET ts=now()-interval '91 days' WHERE cookie_id=$1", [browser]);
    await s.register({ ...registrant, email: 'expiredref@example.com', creator_code: creator.code }, { ca_ref: creator.code, ca_cid: browser }, 'ip-hmac');
    assert.equal((await row('SELECT creator_id FROM registrations ORDER BY id DESC')).creator_id, null);
  });
  await t.test('admin resends unrelayed applications and registrations and tracks delivery', async t => {
    const http = require('node:http'), bodies = []; let success = false;
    const hook = http.createServer(async (req, res) => { const chunks = []; for await (const c of req) chunks.push(c); bodies.push(JSON.parse(Buffer.concat(chunks))); res.writeHead(success ? 200 : 502).end(); });
    t.after(() => new Promise(resolve => hook.close(resolve))); await new Promise(resolve => hook.listen(0, '127.0.0.1', resolve));
    env.GHL_HOOK = env.GHL_WORKSHOP_HOOK = `http://127.0.0.1:${hook.address().port}`;
    t.after(() => { delete env.GHL_HOOK; delete env.GHL_WORKSHOP_HOOK; });
    const html = await (await request('/admin/queues', undefined, { Cookie: adminCookie })).text(); assert.match(html, /Not sent to GHL/); assert.match(html, /Resend/);
    for (const table of ['applications', 'registrations']) {
      const r = await row(`SELECT * FROM ${table} WHERE relayed_at IS NULL AND relay_error IS NOT NULL ORDER BY id DESC LIMIT 1`); assert.ok(r.relay_error);
      assert.equal((await request(`/admin/${table}/${r.id}/resend`, {}, { Cookie: adminCookie })).status, 403);
      success = false; assert.equal((await adminPost(`/admin/${table}/${r.id}/resend`)).status, 303);
      assert.equal((await row(`SELECT relay_error FROM ${table} WHERE id=$1`, [r.id])).relay_error, 'HTTP 502');
      success = true; await adminPost(`/admin/${table}/${r.id}/resend`);
      const done = await row(`SELECT * FROM ${table} WHERE id=$1`, [r.id]); assert.ok(done.relayed_at); assert.equal(done.relay_error, null);
    }
    assert.equal(bodies.length, 4); assert.ok(bodies[0].email);
    assert.equal(bodies.at(-1).creator_code, creator.code);
    const original = server.system.store.apply;
    server.system.store.apply = async () => { throw Object.assign(new Error('private'), { code: 'ECONNRESET' }); };
    t.after(() => { server.system.store.apply = original; });
    const response = await request('/api/apply', applicant, { 'x-forwarded-for': '192.0.2.222', Origin: 'https://another.up.railway.app' });
    assert.equal(response.status, 200); assert.equal(bodies.length, 5); assert.equal(server.system.ready, false);
    await server.system.refresh();
  });
  await t.test('unknown products need review and approval creates one commission with CSRF', async () => {
    await stripe('evt_unknown_product', 'charge.succeeded', { ...charge, id: 'ch_unknown', metadata: {} });
    const p = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_unknown'"); assert.equal(p.status, 'needs_review');
    assert.equal((await row('SELECT count(*)::int AS n FROM commissions WHERE payment_id=$1', [p.id])).n, 0);
    const html = await (await request('/admin/queues', undefined, { Cookie: adminCookie })).text(); assert.match(html, /Approve as seat/);
    assert.equal((await request(`/admin/payments/${p.id}/approve`, {}, { Cookie: adminCookie })).status, 403);
    assert.equal((await adminPost(`/admin/payments/${p.id}/approve`)).status, 303);
    assert.equal((await adminPost(`/admin/payments/${p.id}/approve`)).status, 409);
    assert.equal((await row('SELECT count(*)::int AS n FROM commissions WHERE payment_id=$1', [p.id])).n, 1);
    const allowed = env.STRIPE_SEAT_PRODUCT_IDS; delete env.STRIPE_SEAT_PRODUCT_IDS;
    try {
      await stripe('evt_no_allowlist', 'charge.succeeded', { ...charge, id: 'ch_no_allowlist' });
      const unknown = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_no_allowlist'"); assert.equal(unknown.status, 'needs_review');
      assert.equal((await row('SELECT count(*)::int AS n FROM commissions WHERE payment_id=$1', [unknown.id])).n, 0);
    } finally { env.STRIPE_SEAT_PRODUCT_IDS = allowed; }
  });
  await t.test('Stripe API reads fees, PaymentIntent and Checkout line items; API errors remain provisional', async t => {
    const realFetch = global.fetch, urls = [];
    t.mock.method(global, 'fetch', async (url, options) => {
      if (!String(url).startsWith('https://api.stripe.com/')) return realFetch(url, options);
      urls.push(String(url)); assert.equal(options.method, 'GET'); assert.equal(options.headers.Authorization, 'Bearer rk_test_readonly');
      const u = new URL(url); let data;
      if (u.pathname === '/v1/balance_transactions/txn_live') data = { fee: 400, net: 9600 };
      else if (u.pathname === '/v1/payment_intents/pi_live') data = { id: 'pi_live', metadata: {} };
      else if (u.pathname === '/v1/checkout/sessions') { assert.equal(u.searchParams.get('payment_intent'), 'pi_live'); data = { data: [{ id: 'cs_live' }], has_more: false }; }
      else if (u.pathname === '/v1/checkout/sessions/cs_live/line_items') data = { data: [{ price: { product: 'prod_seat' } }], has_more: false };
      else return new Response('{}', { status: 503 });
      return Response.json(data);
    });
    env.STRIPE_SECRET_KEY = 'rk_test_readonly'; t.after(() => { delete env.STRIPE_SECRET_KEY; });
    await stripe('evt_api', 'charge.succeeded', { ...charge, id: 'ch_api', payment_intent: 'pi_live', balance_transaction: 'txn_live', metadata: {} });
    const p = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_api'");
    assert.equal(Number(p.fee), 400); assert.equal(Number(p.net), 9600); assert.equal(p.fee_pending, false); assert.equal(p.status, 'seat');
    assert.equal(Number((await row('SELECT amount FROM commissions WHERE payment_id=$1', [p.id])).amount), 480); assert.equal(urls.length, 4);
    await stripe('evt_api_fail', 'charge.succeeded', { ...charge, id: 'ch_api_fail', payment_intent: 'pi_fail', balance_transaction: 'txn_fail', metadata: {} });
    const failed = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_api_fail'"); assert.equal(failed.status, 'needs_review'); assert.equal(failed.fee_pending, true);
  });
  await t.test('15-minute fee reconciliation corrects pending commissions and never changes paid rows', async t => {
    const realFetch = global.fetch;
    t.mock.method(global, 'fetch', async (url, options) => {
      if (!String(url).startsWith('https://api.stripe.com/')) return realFetch(url, options);
      return Response.json({ fee: 600, net: 9400 });
    });
    await stripe('evt_job', 'charge.succeeded', { ...charge, id: 'ch_job', balance_transaction: 'txn_job' });
    env.STRIPE_SECRET_KEY = 'rk_test_readonly'; t.after(() => { delete env.STRIPE_SECRET_KEY; });
    assert.equal(server.system.feeInterval, 900000); await server.system.reconcileFees();
    const p = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_job'"); assert.equal(p.fee_pending, false);
    assert.equal(Number((await row('SELECT amount FROM commissions WHERE payment_id=$1', [p.id])).amount), 470);
    assert.equal((await request(`/admin/creators/${creator.id}/pay`, { reference: 'TX-1' }, { Cookie: adminCookie })).status, 403);
    assert.equal((await adminPost(`/admin/creators/${creator.id}/pay`)).status, 400);
    // money.md P2: a payout is only recorded to a creator with payout details on file.
    await pool.query("UPDATE creators SET payout_details_enc='v2:test',payout_method='bank',payout_last3='123' WHERE id=$1", [creator.id]);
    // Commission is payable 14 days after the sale: Pay all on the day of the sale records nothing for it.
    assert.equal((await adminPost(`/admin/creators/${creator.id}/pay`, { reference: 'TX-0', ...await dueNow(creator.id, new (require('../backend/lib/store').Store)(pool, require('../backend/lib/security').privacy(env))) })).status, 303);
    assert.equal((await row('SELECT status FROM commissions WHERE payment_id=$1', [p.id])).status, 'pending');
    await pool.query("UPDATE payments SET ts=ts-interval '15 days' WHERE id=$1", [p.id]);
    await adminPost(`/admin/creators/${creator.id}/pay`, { reference: 'TX-H', ...await dueNow(creator.id, new (require('../backend/lib/store').Store)(pool, require('../backend/lib/security').privacy(env))) });
    assert.equal((await row('SELECT status FROM commissions WHERE payment_id=$1', [p.id])).status, 'pending', 'past the date but still held, so it is not paid');
    await require('./approve-sale')(pool, 'ch_job');
    assert.equal((await adminPost(`/admin/creators/${creator.id}/pay`, { reference: 'TX-1', ...await dueNow(creator.id, new (require('../backend/lib/store').Store)(pool, require('../backend/lib/security').privacy(env))) })).status, 303);
    const paid = await row('SELECT * FROM commissions WHERE payment_id=$1', [p.id]); assert.equal(paid.status, 'paid'); assert.ok(paid.paid_at);
    await pool.query('UPDATE payments SET fee_pending=true WHERE id=$1', [p.id]);
    await server.system.reconcileFees();
    assert.deepEqual(await row('SELECT * FROM commissions WHERE id=$1', [paid.id]), paid);
    await stripe('evt_paid_refund', 'charge.refunded', { ...charge, id: 'ch_job', amount_refunded: 5000, balance_transaction: { fee: 600, net: 9400 } });
    await stripe('evt_paid_refund_duplicate', 'charge.refunded', { ...charge, id: 'ch_job', amount_refunded: 5000 });
    assert.deepEqual(await row('SELECT * FROM commissions WHERE id=$1', [paid.id]), paid);
    const claw = await row("SELECT * FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [p.id]); assert.equal(Number(claw.amount), -235);
    await stripe('evt_paid_refund_full', 'charge.refunded', { ...charge, id: 'ch_job', amount_refunded: 10000 });
    assert.equal(Number((await row("SELECT amount FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [p.id])).amount), -470);
        assert.match(await (await request('/admin/creators?view=classic', undefined, { Cookie: adminCookie })).text(), /owed back/i);
  });
  await t.test('refunds of historical paid payments create clawbacks even while product review is pending', async () => {
    await stripe('evt_paid_review', 'charge.succeeded', { ...charge, id: 'ch_paid_review' });
    await require('./approve-sale')(pool, 'ch_paid_review');
    const p = await row("SELECT * FROM payments WHERE stripe_charge_id='ch_paid_review'");
    await adminPost(`/admin/creators/${creator.id}/pay`, { reference: 'TX-2a', ...await dueNow(creator.id, new (require('../backend/lib/store').Store)(pool, require('../backend/lib/security').privacy(env))) });
    assert.equal((await row('SELECT status FROM commissions WHERE payment_id=$1', [p.id])).status, 'pending'); // still inside the 14 day hold
    await pool.query("UPDATE payments SET ts=ts-interval '15 days' WHERE id=$1", [p.id]);
    await adminPost(`/admin/creators/${creator.id}/pay`, { reference: 'TX-2', ...await dueNow(creator.id, new (require('../backend/lib/store').Store)(pool, require('../backend/lib/security').privacy(env))) });
    const paid = await row('SELECT * FROM commissions WHERE payment_id=$1', [p.id]); assert.equal(paid.status, 'paid');
    await pool.query("UPDATE payments SET status='needs_review',product_unverified=true WHERE id=$1", [p.id]);
    await stripe('evt_paid_review_refund', 'charge.refunded', { ...charge, id: 'ch_paid_review', metadata: {}, amount_refunded: 10000 });
    assert.deepEqual(await row('SELECT * FROM commissions WHERE id=$1', [paid.id]), paid);
    const owed = await row("SELECT * FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [p.id]); assert.equal(Number(owed?.amount), -485);
  });
  await t.test('fully refunded partners are excluded and creator metrics use grouped queries', async () => {
    const { Store, metrics } = require('../backend/lib/store'), { privacy } = require('../backend/lib/security');
    const p = privacy(env), s = new Store(pool, p), a = await s.apply(cleanApplication({ ...applicant, email: 'metricscreator@example.com' }), 'ip'); const c = (await s.approve(a.id)).creator;
    await s.register({ ...registrant, email: 'refundperson@example.com', creator_code: c.code }, {}, 'ip');
    const reg = await row('SELECT id FROM registrations ORDER BY id DESC'); await adminPost(`/admin/registrations/${reg.id}/attribute`);
    const obj = { ...charge, id: 'ch_partner_refund', created: Math.ceil(Date.now() / 1000), billing_details: { email: 'refundperson@example.com' } };
    await stripe('evt_partner_new', 'charge.succeeded', obj); assert.equal((await metrics(pool, c.id)).all.partners, 1);
    await stripe('evt_partner_full', 'charge.refunded', { ...obj, amount_refunded: obj.amount }); assert.equal((await metrics(pool, c.id)).all.partners, 0);
    await pool.query("UPDATE payments SET ts=now()-interval '40 days' WHERE stripe_charge_id='ch_partner_refund'");
    await stripe('evt_partner_again', 'charge.succeeded', { ...obj, id: 'ch_partner_again' });
    assert.equal((await metrics(pool, c.id)).month.partners, 1);

    let queries = 0; const counted = new Store({ query(...args) { queries++; return pool.query(...args); } }, p);
    const creators = await counted.creators(); assert.ok(queries <= 7, `queries=${queries}`); assert.equal(creators.find(x => x.id === c.id).metrics.partners, 1);
  });
  await t.test('with WORKSHOP_URL set, creator links go to the GHL page and GHL sign-ups are credited by click id', async () => {
    const ghl = await createServer({ pool, env: { ...env, WORKSHOP_URL: 'https://example.com/workshop?x=1' }, log: () => {} });
    await new Promise(resolve => ghl.listen(0, '127.0.0.1', resolve)); await ghl.system?.initial;
    const gbase = `http://127.0.0.1:${ghl.address().port}`;
    try {
      const click = await fetch(`${gbase}/c/${creator.code}?utm_source=tiktok`, { redirect: 'manual' });
      const to = new URL(click.headers.get('location'));
      assert.equal(to.origin + to.pathname, 'https://example.com/workshop'); assert.equal(to.searchParams.get('creator'), 'pat-creator', 'the redirect names the creator by link name');
      assert.equal(to.searchParams.get('utm_source'), 'tiktok'); assert.equal(to.searchParams.get('x'), '1');
      const cid = to.searchParams.get('cid'); assert.match(cid, /^[\w-]{43}$/);
      const directClicks = (await row('SELECT count(*)::int n FROM clicks WHERE creator_id=$1', [creator.id])).n;
      const direct = new URL((await fetch(`${gbase}/w/${creator.code}`, { redirect: 'manual' })).headers.get('location'));
      assert.equal(direct.searchParams.get('creator'), creator.code); assert.match(direct.searchParams.get('cid'), /^[\w-]{43}$/, 'R-18: a direct visit carries its click to the outside page');
      assert.equal((await row('SELECT count(*)::int n FROM clicks WHERE creator_id=$1', [creator.id])).n, directClicks + 1);
      const raw = (body, headers = {}) => fetch(`${gbase}/hooks/ghl/registered`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
      const post = (body, headers = {}) => raw(body, { 'x-ghl-secret': env.GHL_INBOUND_SECRET, ...headers });
      const lead = { first_name: 'Lee', last_name: 'Ghl', email: 'lee@example.com', phone: '0400111222', consent: 'on', creator: creator.code, cid };
      // money.md B6: a wrong secret is refused. With no header at all (the owner cannot add one in GHL), a post is taken only for a fresh
      // counted click that has not made a sign-up yet, and held for the owner in Queues; it is never credited by the hook itself.
      const regs = async () => (await row('SELECT count(*)::int n FROM registrations')).n;
      let n = await regs();
      assert.equal((await raw(lead, { 'x-ghl-secret': 'wrong' })).status, 401); assert.equal(await regs(), n, 'a wrong secret saves nothing');
      const held = await raw({ ...lead, email: 'held@example.com' });
      assert.equal(held.status, 200); assert.deepEqual(await held.json(), { creator: null, held: true });
      const h = await row('SELECT id,creator_id,suggested_creator_id,needs_review,attributed_at FROM registrations ORDER BY id DESC');
      assert.deepEqual([h.creator_id, String(h.suggested_creator_id), h.needs_review, h.attributed_at], [null, String(creator.id), true, null], 'held for review, not credited');
      assert.ok((await ghl.system.store.queues()).unverified.some(r => String(r.id) === String(h.id)), 'in the console review queue');
      assert.equal((await row("SELECT count(*)::int n FROM clicks WHERE cookie_id=$1 AND email_hmac IS NOT NULL", [cid])).n, 0, 'the click is not tied to the person, so no sale reaches the creator before review');
      n = await regs();
      assert.equal((await raw({ ...lead, email: 'again@example.com' })).status, 401, 'one click, one sign-up');
      assert.equal((await raw({ ...lead, email: 'unknown@example.com', cid: 'y'.repeat(43) })).status, 401, 'a click id with no counted click');
      const organic = await raw({ ...lead, email: 'nocid@example.com', cid: '' });
      assert.equal(organic.status, 200, 'no click id at all is an organic sign-up'); assert.deepEqual(await organic.json(), { creator: null, held: false });
      assert.equal(await regs(), n, 'none of the refused posts saved a sign-up');
      // Review 14 Dec, finding 9: good posts never use up the per-address limit; refused posts do.
      for (let i = 0; i < 65; i++) assert.equal((await post({ email: 'bad' }, { 'x-real-ip': '198.51.100.9' })).status, 400, `good secret ${i}`);
      // Review 15 Dec, finding 1: a launch burst of organic headerless posts (no cid) never uses up the limit a creator-linked post needs.
      for (let i = 0; i < 70; i++) assert.equal((await raw({ ...lead, email: `organic${i}@example.com`, cid: '' }, { 'x-real-ip': '198.51.100.11' })).status, 200, `organic ${i}`);
      const linked = (await fetch(`${gbase}/c/${creator.code}`, { redirect: 'manual', headers: { 'x-real-ip': '198.51.100.12', 'user-agent': 'burst-test' } })).headers.get('location');
      const burstHeld = await raw({ ...lead, email: 'burst@example.com', cid: new URL(linked).searchParams.get('cid') }, { 'x-real-ip': '198.51.100.11' });
      assert.equal(burstHeld.status, 200, 'a good held post after the burst still lands'); assert.deepEqual(await burstHeld.json(), { creator: null, held: true });
      assert.equal(await regs(), n + 1, 'organic posts saved nothing; the held one did');
      for (let i = 0; i < 60; i++) assert.equal((await raw(lead, { 'x-ghl-secret': 'wrong', 'x-real-ip': '198.51.100.10' })).status, 401);
      assert.equal((await post(lead, { 'x-real-ip': '198.51.100.10' })).status, 429, 'an address that keeps failing is stopped');
      await pool.query("INSERT INTO platform_settings(key,value) VALUES('ghl_registered_auth','open')");
      assert.equal((await raw({ ...lead, email: 'open@example.com' })).status, 200);
      await pool.query("DELETE FROM platform_settings WHERE key='ghl_registered_auth'"); await pool.query("DELETE FROM registrations WHERE email_hmac=$1", [require('../backend/lib/security').privacy(env).email('open@example.com')]);
      assert.deepEqual(await (await post(lead)).json(), { creator: null }, 'R-12: a page address that already signed someone else up credits nobody');
      const copied = await row('SELECT creator_id,suggested_creator_id,needs_review,flags FROM registrations ORDER BY id DESC');
      assert.deepEqual([copied.creator_id, String(copied.suggested_creator_id), copied.needs_review, copied.flags], [null, String(creator.id), true, ['shared_click']], 'it is held for the owner');
      const own = async name => { const at = new URL((await fetch(`${gbase}/c/${creator.code}`, { redirect: 'manual', headers: { 'user-agent': name } })).headers.get('location')); return { cid: at.searchParams.get('cid'), url: at.href }; };
      assert.deepEqual(await (await post({ ...lead, email: 'lee.own@example.com', cid: (await own('lee')).cid })).json(), { creator: creator.code });
      assert.equal((await row('SELECT creator_id FROM registrations ORDER BY id DESC')).creator_id, creator.id);
      assert.deepEqual(await (await post({ first_name: 'Ana', last_name: 'Url', email: 'ana@example.com', phone: '0400111333', page_url: (await own('ana')).url }, { 'x-ghl-secret': 'ghl-test' })).json(), { creator: creator.code });
      await post({ ...lead, email: 'nocid@example.com', cid: '' });
      await post({ ...lead, email: 'fake@example.com', cid: 'x'.repeat(43) });
      const r = await row('SELECT creator_id,needs_review FROM registrations ORDER BY id DESC'); assert.equal(r.creator_id, null); assert.equal(r.needs_review, true);
    } finally { await new Promise(resolve => ghl.close(resolve)); }
  });
  await t.test('admin deactivation and reactivation require CSRF and inactive links fall back', async () => {
    assert.equal((await request(`/admin/creators/${creator.id}/deactivate`, {}, { Cookie: adminCookie })).status, 403);
    assert.equal((await adminPost(`/admin/creators/${creator.id}/deactivate`)).status, 303);
    assert.equal((await request(`/c/${creator.code}`)).headers.get('location'), '/w/');
    assert.equal((await request(new URL(links.onboarding).pathname)).status, 404);
    assert.equal((await adminPost(`/admin/creators/${creator.id}/reactivate`)).status, 303);
    assert.match((await request(`/c/${creator.code}`)).headers.get('location'), /^\/w\/pat-creator\?creator=pat-creator&cid=[\w-]{43}$/);
  });
  await t.test('a dropped DB connection without an error code disables system routes with 503', async t => {
    const store = server.system.store, originalPool = store.pool;
    store.pool = { async query() { throw new Error('Connection terminated unexpectedly'); } };
    t.after(() => { store.pool = originalPool; });
    assert.equal((await request(`/w/${creator.code}`)).status, 503);
    assert.equal((await request('/')).status, 200);
    assert.equal((await request(`/c/${creator.code}`)).headers.get('location'), '/');
    store.pool = originalPool; await server.system.refresh(); assert.equal(server.system.ready, true);
  });
  await t.test('500 logs only error name and code', async t => {
    const s = server.system.store, original = s.applications;
    s.applications = async () => { throw Object.assign(new TypeError('private@example.com secret'), { code: 'TEST_ERROR' }); };
    t.after(() => { s.applications = original; });
    assert.equal((await request('/admin/applications', undefined, { Cookie: adminCookie })).status, 500);
    assert.ok(logs.includes('request: TypeError TEST_ERROR')); assert.ok(!logs.join('\n').includes('private@example.com'));
  });
  await require('./portal.test')(t, { pool, config, env, request, cookies, csrf, applicant, stripe, charge });
  await require('./hub.test')(t, { pool, env, request, cookies, csrf, applicant, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./console.test')(t, { pool, env, request, cookies, csrf, applicant, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./portal-redesign.test')(t, { pool, env, request, cookies, csrf, applicant, stripe, charge });
  await require('./journey-audit.test')(t, { pool, env, server, request, cookies, csrf, applicant, stripe, charge, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./journeys-portal.test')(t, { pool, env, server, request, cookies, csrf, applicant });
  await require('./onboarding-b.test')(t, { pool, env, server, request, cookies, csrf, applicant, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./team.test')(t, { pool, env, server, request, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./preview.test')(t, { pool, env, base, request, cookies, csrf, applicant, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT (key) DO UPDATE SET value='0'"); // the terms tests above reset it
  await require('./p0.test')(t, { pool, env, request, cookies, csrf, applicant, stripe, charge, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./content.test')(t, { pool, env, base, request, cookies, csrf, applicant, stripe, charge, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./connectors.test')(t, { pool, env, server, request, cookies, csrf, applicant, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./accounts.test')(t, { pool, env, server, request, cookies, csrf, applicant, adminLogin: async () => ({ cookie: adminCookie, key: adminCsrf }) });
  await require('./social.test')(t, { pool, env, server, request, cookies, csrf, applicant });
  await require('./engine-journey')(t, { server,pool,request,base,cookies,adminCookie,adminCsrf,adminPost,env,registrant,logs });
  await t.test('reissuing tokens invalidates old links and sessions', async () => {
    const res = await request(`/admin/creators/${creator.id}/reissue`, { csrf: adminCsrf }, { Cookie: adminCookie }); assert.equal(res.status, 200);
    assert.equal((await request(new URL(links.onboarding).pathname)).status, 404);
    assert.equal((await request('/me/', undefined, { Cookie: startCookie })).status, 404);
  });
  await t.test('logs contain no names, email addresses, phone numbers or tokens', () => {
    assert.doesNotMatch(logs.join('\n'), /Pat|Kim|@|0400|\/me\/|\/start\//);
  });
});
