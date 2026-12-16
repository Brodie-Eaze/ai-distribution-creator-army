// Admin console journeys, server side: sign-in and out, applications (interview, decline, approve), Home task buttons, the command palette data,
// Workshops dates, bulk creator actions, the apply form questions and the commission to payout money path. Docs: docs/journeys/admin.md.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const payouts = require('../backend/lib/payouts');
const owed = async (id, st) => { const g = (await require('../backend/lib/hub').pendingPayouts(st)).find(r => String(r.creator_id) === String(id) && r.currency === 'aud'); return { amount: String(g?.payable ?? 0), currency: 'aud', lines: g?.lines ?? require('../backend/lib/payouts').lineKey([]) }; };
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('admin journeys', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'jadmin_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(r => server.close(r));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
      try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* never started */ }
      fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-jadmin-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'jadmin-key-'.repeat(4), ADMIN_PASSWORD: 'journey-password',
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT (key) DO UPDATE SET value='0'"); // these money tests use amounts under the A$50 default minimum
  const base = `http://127.0.0.1:${server.address().port}`;
  const store = new Store(pool, privacy(env));
  const get = (route, cookie = '') => fetch(base + route, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} });
  const form = (route, body, cookie = '') => fetch(base + route, { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  const cookieOf = res => res.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const apply = async (first, email) => (await store.apply(cleanApplication({ first_name: first, last_name: 'Journey', email, phone: '0400111222', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${first.toLowerCase()}`, audience: '1k to 10k' }], niche: 'Business' }), 'ip')).id;

  // Sign in with the owner password. The login page hands out a signed cookie and a CSRF token.
  const first = await get('/admin');
  const loginCookie = cookieOf(first), loginCsrf = /name="csrf" value="([a-f0-9]+)"/.exec(await first.text())[1];
  let cookie, key;
  await t.test('sign in: wrong password says so, right password lands on Home, no session redirects, logout clears it', async () => {
    const bad = await form('/admin/login', { password: 'nope', csrf: loginCsrf }, loginCookie);
    assert.equal(bad.status, 401);
    assert.match(await bad.text(), /Please check your password/);
    assert.equal((await form('/admin/login', { password: 'journey-password' }, loginCookie)).status, 403, 'no CSRF token');
    const ok = await form('/admin/login', { password: 'journey-password', csrf: loginCsrf }, loginCookie);
    assert.equal(ok.status, 303); cookie = cookieOf(ok);
    const home = await (await get('/admin', cookie)).text();
    assert.match(home, /id="s-home"/); key = /data-csrf="([a-f0-9]+)"/.exec(home)[1];
    assert.equal((await get('/admin/creators')).status, 302, 'anonymous is sent to sign in');
    assert.equal((await form('/admin/tasks/1/done', { csrf: key })).status, 401);
    assert.equal((await form('/admin/creators/bulk', { ids: '1', action: 'pause' }, cookie)).status, 403, 'no CSRF on a POST');
    const out = await fetch(base + '/admin/logout', { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: key }) });
    assert.equal(out.status, 303); assert.match(out.headers.getSetCookie().join(' '), /ca_admin=;/);
  });
  await t.test('sign in: Google sign-in answers plainly when it is not set up', async () => {
    const r = await get('/auth/google/start');
    assert.equal(r.status, 503); assert.match(await r.text(), /Google sign-in is not set up yet/);
    assert.equal((await get('/auth/google/callback?code=x&state=y')).status, 400, 'no sign-in in progress');
  });
  const post = (route, body = {}) => form(route, { csrf: key, ...body }, cookie);
  const page = async route => (await get(route, cookie)).text();

  await t.test('palette: every page entry is [group, title, href] so Enter opens the page', async () => {
    const data = JSON.parse(/id="cx-pages"[^>]*>([^<]*)</.exec(await page('/admin'))[1].replace(/\\u003c/g, '<'));
    assert.deepEqual(data[0].slice(0, 1), ['Pages']);
    for (const [group, title, href] of data) { assert.equal(group, 'Pages'); assert.ok(title); assert.match(href, /^\/admin/); }
    assert.ok(data.some(d => d[2] === '/admin/payouts'));
  });

  await t.test('applications: new console list, detail, interview steps, notes and the legacy questions tab', async () => {
    const id = await apply('Ivy', 'ivy@example.com');
    const list = await page('/admin/applications');
    assert.match(list, /id="s-applications"/); assert.match(list, /Ivy Journey/);
    assert.match(await page('/admin/applications?show=all'), /Ivy Journey/);
    const detail = await page(`/admin/applications/${id}`);
    assert.match(detail, /id="s-application"/); assert.equal(detail.split('>Add booking link<').length, 2, 'asked for once');
    const acts = h => [.../<div class="v-ap-next">.*?<div class="v-acts">(.*?)<\/div>/s.exec(h)[1].matchAll(/<(?:button|a) class="kb (kb-\w)[^>]*>([^<]*)</g)].map(m => [m[2], m[1]]);
    assert.deepEqual(acts(detail), [['Approve Ivy', 'kb-p'], ['Decline', 'kb-g']], 'no booking link yet, so no invite button');
    assert.equal((await get('/admin/applications/999999', cookie)).status, 404);
    assert.equal((await get('/admin/applications?tab=questions', cookie)).headers.get('location'), '/admin/settings#apply');
    assert.equal((await post('/admin/settings/interview-url', { url: 'http://insecure.test' })).status, 400, 'https only');
    assert.equal((await post('/admin/settings/interview-url', { url: 'https://cal.example.com/me', back: `/admin/applications/${id}` })).status, 303);
    const ready = await page(`/admin/applications/${id}`);
    assert.match(ready, /mailto:ivy@example\.com/); assert.doesNotMatch(ready, /sh-link/, 'once saved it is changed in Settings');
    assert.equal(acts(ready).filter(([, look]) => look === 'kb-p').length, 1, 'one white button');
    for (const [status, label] of [['link_sent', 'Mark booked'], ['booked', 'Mark interviewed'], ['done', 'Approve Ivy']]) {
      assert.equal((await post(`/admin/applications/${id}/interview`, { status })).status, 303);
      assert.match(await page(`/admin/applications/${id}`), new RegExp(label));
    }
    assert.equal((await post(`/admin/applications/${id}/interview`, { notes: 'Clear on camera' })).status, 303);
    assert.match(await page(`/admin/applications/${id}`), /Clear on camera/);
    assert.equal((await post(`/admin/applications/${id}/interview`, { status: 'weird' })).status, 400);
    const said = (await post(`/admin/applications/${id}/interview`, { status: 'booked' })).headers.getSetCookie().join(' ');
    assert.match(decodeURIComponent(said), /Marked as booked/, 'the next page says what happened');
  });

  await t.test('applications: one press sends the interview invitation, once, and the page says what really happened', async () => {
    const sys = server.system, id = await apply('Iris', 'iris@example.com'), url = `/admin/applications/${id}`, link = 'https://cal.example.com/me?a=1&b=2';
    await post('/admin/settings/interview-url', { url: link });
    const app = () => row('SELECT status,interview_status s,interview_sends n,interview_message_id m FROM applications WHERE id=$1', [id]), msg = async () => row('SELECT * FROM messages WHERE id=$1', [(await app()).m]);
    const send = sends => post(url + '/interview-email', { sends: String(sends), message: 'Not ours <b>x</b>' });
    const said = r => decodeURIComponent(r.headers.getSetCookie().join(' ')), total = async () => (await row("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE $1", [`creator.interview:app:${id}:%`])).n;
    // Not connected: no send button, nothing is claimed, and a direct request is refused.
    let html = await page(url); assert.doesNotMatch(html, /interview-email/); assert.match(html, /Email is not connected, so send it from your own mail app\./); assert.match(html, /Mark link sent/);
    assert.equal((await send(0)).status, 409); assert.deepEqual(await app(), { status: 'pending', s: null, n: 0, m: null });
    const sent = []; let act = async m => { sent.push(m); return {}; }; sys.mailSenders = { email: { send: m => act(m) } };
    try {
      env.DEMO_MODE = '1'; assert.equal((await send(0)).status, 409, 'the demo never sends'); delete env.DEMO_MODE; assert.equal(sent.length, 0);
      html = await page(url); assert.match(html, /interview-email" method="post">.{0,200}name="sends" value="0"><button class="kb kb-p" type="submit" data-busy="Sending">Send interview invitation</); assert.doesNotMatch(html, /sh-invite|name="message"/); assert.match(html, /iris@example\.com/);
      assert.equal((await form(url + '/interview-email', { sends: '0' }, cookie)).status, 403, 'CSRF');
      assert.equal((await post('/admin/applications/999999/interview-email', { sends: '0' })).status, 404); assert.equal(sent.length, 0);
      // Two presses at once are one email.
      const two = await Promise.all([send(0), send(0)]); assert.deepEqual(two.map(r => r.status), [303, 303]); assert.equal(sent.length, 1); assert.equal(await total(), 1);
      assert.deepEqual(two.map(said).map(s => /Interview invitation sent/.test(s) ? 'sent' : /already sent/.test(s) ? 'already' : s).sort(), ['already', 'sent']);
      assert.equal(sent[0].to, 'iris@example.com'); assert.equal(sent[0].subject, 'Book your Creator Army interview'); assert.ok(sent[0].body.includes(link)); assert.match(sent[0].html, /href="https:\/\/cal\.example\.com\/me\?a=1&amp;b=2"/);
      assert.doesNotMatch(sent[0].html, /Not ours|\{\{/); assert.equal(sent[0].marketing, false); assert.equal((await app()).s, 'link_sent'); assert.match(await page(url), /Invitation sent/);
      // Sent again on purpose: a new email. A provider that is down: it waits, and the page does not say sent.
      act = async () => { throw Object.assign(new Error('down'), { retryable: true, safe: 'The provider is not answering' }); };
      assert.match(said(await send(1)), /has not gone out yet/); assert.equal((await msg()).status, 'queued'); html = await page(url); assert.match(html, /has not gone out yet/); assert.doesNotMatch(html, /Invitation sent/);
      // It goes on a later pass, with the same key.
      act = async m => { sent.push(m); return {}; }; await pool.query('UPDATE messages SET send_after=now() WHERE id=$1', [(await app()).m]);
      await require('../backend/lib/platform').outbox.drain(sys, sys.mailSenders, new Date(), (await app()).m); assert.equal(sent.length, 2); assert.match(await page(url), /Invitation sent/);
      // A refusal says so everywhere the stage shows, and can be sent again.
      act = async () => { throw Object.assign(new Error('no'), { safe: 'The provider refused the message (400)' }); };
      assert.match(said(await send(2)), /did not send\. The provider refused the message/); html = await page(url); assert.match(html, /did not send\. The provider refused the message/); assert.match(html, /Send again/); assert.match(html, /Email not sent/);
      assert.match(await page('/admin/tasks'), /The interview email to Iris Journey did not send/); assert.match(await page('/admin/applications'), /Email not sent/);
      // Booked while an email waits: it is stopped, and no later send can undo the booking.
      act = async () => { throw Object.assign(new Error('down'), { retryable: true }); }; await send(3); const waiting = (await app()).m;
      assert.equal((await post(url + '/interview', { status: 'booked' })).status, 303); assert.equal((await row('SELECT status FROM messages WHERE id=$1', [waiting])).status, 'cancelled');
      assert.equal((await send(4)).status, 409); assert.equal((await app()).s, 'booked');
      // Declined and approved applications take no more email, and one that was waiting is stopped.
      await post(url + '/interview', { status: 'no_show' }); assert.match(await page(url), />Invite again</); await send(4); const last = (await app()).m;
      assert.equal((await post(url + '/decline', { reason: 'Not now' })).status, 303); assert.equal((await row('SELECT status FROM messages WHERE id=$1', [last])).status, 'cancelled'); assert.equal((await send(5)).status, 409);
      const other = await apply('Ines', 'ines@example.com'); await post(`/admin/applications/${other}/interview-email`, { sends: '0' });
      const om = (await row('SELECT interview_message_id m FROM applications WHERE id=$1', [other])).m; assert.equal((await row('SELECT status FROM messages WHERE id=$1', [om])).status, 'queued');
      assert.equal((await post(`/admin/applications/${other}/approve`)).status, 200); assert.equal((await row('SELECT status FROM messages WHERE id=$1', [om])).status, 'cancelled');
      assert.equal(sent.length, 2, 'two emails in all');
    } finally { delete sys.mailSenders; delete env.DEMO_MODE; }
  });

  await t.test('applications: deleting an old invitation email only clears the link to it; every application and creator stays', async () => {
    const made = [await apply('LinkA', 'link-a@example.test'), await apply('LinkB', 'link-b@example.test')];
    const creator = await store.approve(made[1]), msg = (await pool.query("INSERT INTO messages(idempotency_key,channel,audience,to_hmac,payload_enc,marketing,source,status) VALUES('link-test','email','applicant','x','x',false,'owner','sent') RETURNING id")).rows[0].id;
    await pool.query("UPDATE applications SET interview_message_id=$2,interview_status='link_sent' WHERE id=$1", [made[0], msg]);
    const n = async () => (await pool.query('SELECT (SELECT count(*)::int FROM applications) a,(SELECT count(*)::int FROM creators) c')).rows[0], before = await n();
    await pool.query('DELETE FROM messages WHERE id=$1', [msg]);
    assert.deepEqual(await n(), before); assert.ok((await pool.query('SELECT 1 FROM creators WHERE id=$1', [creator.creator.id])).rowCount);
    assert.deepEqual((await pool.query('SELECT interview_message_id m,interview_status s FROM applications WHERE id=$1', [made[0]])).rows[0], { m: null, s: 'link_sent' });
    await assert.rejects(pool.query('UPDATE applications SET interview_message_id=999999999 WHERE id=$1', [made[0]]), /foreign key/, 'the link can never point at nothing');
  });
  await t.test('applications: decline needs a reason and sends nothing; approve shows private links once and a second approve is refused', async () => {
    const no = await apply('Nora', 'nora@example.com'), yes = await apply('Yara', 'yara@example.com');
    assert.equal((await post(`/admin/applications/${no}/decline`, { reason: '  ' })).status, 400);
    assert.equal((await post(`/admin/applications/${no}/decline`, { reason: 'Audience outside our region' })).status, 303);
    assert.equal((await row('SELECT status FROM applications WHERE id=$1', [no])).status, 'declined');
    assert.equal((await row("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.declined:%'")).n, 0, 'the applicant is not emailed');
    assert.equal((await post(`/admin/applications/${no}/approve`)).status, 409, 'a declined application cannot be approved');
    assert.match(await page(`/admin/applications/${no}`), /Declined: Audience outside our region\. They were not emailed/);
    const ok = await post(`/admin/applications/${yes}/approve`);
    assert.equal(ok.status, 200); const html = await ok.text();
    assert.match(html, /id="s-issued"/); assert.match(html, /data-copy="[^"]*\/start\/[^"]+"/); assert.match(html, /nothing was sent/);
    // Standard: no subtitle, no in-page crumb, no raw underlined URL; the token is masked on screen and only Copy carries it.
    assert.doesNotMatch(html, /shown once|<div class="crumb">|class="m v-mono v-ln"/); assert.match(html, /<small class="v-mono">[^<]*\/start\/••••/);
    assert.equal((await post(`/admin/applications/${yes}/approve`)).status, 409);
    assert.equal((await post(`/admin/applications/${yes}/approve`, {})).status, 409);
    assert.equal((await row('SELECT count(*)::int n FROM creators WHERE status=\'active\'')).n >= 1, true);
  });

  await t.test('creators: add by the team, bulk pause and resume, reminders, photo needs a file, and a wrong tenant id is not found', async () => {
    const added = await post('/admin/creators/add', { first_name: 'Quinn', last_name: 'Added', email: 'quinn@example.com', phone: '0400999888', platform: 'Instagram', link: 'https://instagram.com/quinn' });
    assert.equal(added.status, 200); assert.match(await added.text(), /Creator approved/);
    // creator-lifecycle.md 4: the same email again is refused before anything is saved.
    const apps = async () => (await row('SELECT count(*)::int n FROM applications')).n, before = await apps();
    assert.equal((await post('/admin/creators/add', { first_name: 'Quinn', last_name: 'Again', email: 'quinn@example.com', phone: '0400999888', platform: 'Instagram', link: 'https://instagram.com/quinn2' })).status, 409);
    assert.equal(await apps(), before, 'no stray application');
    assert.equal((await post('/admin/creators/add', { first_name: 'No', last_name: 'Link', email: 'nolink@example.com', phone: '1', platform: 'Instagram', link: 'javascript:alert(1)' })).status, 400);
    const c = await row("SELECT id FROM creators ORDER BY id DESC LIMIT 1");
    assert.equal((await post('/admin/creators/bulk', { ids: '', action: 'pause' })).status, 400);
    assert.equal((await post('/admin/creators/bulk', { ids: String(c.id), action: 'delete' })).status, 400);
    assert.equal((await post('/admin/creators/bulk', { ids: String(c.id), action: 'pause' })).status, 303);
    assert.equal((await row('SELECT status FROM creators WHERE id=$1', [c.id])).status, 'inactive');
    assert.equal((await post('/admin/creators/bulk', { ids: String(c.id), action: 'resume' })).status, 303);
    assert.equal((await row('SELECT status FROM creators WHERE id=$1', [c.id])).status, 'active');
    assert.equal((await post('/admin/creators/bulk', { ids: String(c.id), action: 'remind', back: '/admin/tasks' })).headers.get('location'), '/admin/tasks');
    assert.equal((await post(`/admin/creators/${c.id}/photo`)).status, 400);
    assert.equal((await get('/admin/creators/987654', cookie)).status, 404);
    assert.match(await page(`/admin/creators/${c.id}`), /data-open="sh-photo"/);
  });

  await t.test('Home: a task button returns to where it was pressed, only to our own pages, and says what happened', async () => {
    const r = await post('/admin/tasks/987654/read-alert', { back: '/admin' });
    assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/admin');
    assert.match(decodeURIComponent(r.headers.getSetCookie().join(' ')), /Alert marked read/);
    assert.equal((await post('/admin/tasks/987654/read-alert', { back: 'https://evil.test' })).headers.get('location'), '/admin/tasks');
    assert.equal((await post('/admin/tasks/987654/read-alert')).headers.get('location'), '/admin/tasks');
  });

  await t.test('workshops: dates must be in the future, show under Upcoming dates and can be removed', async () => {
    assert.equal((await post('/admin/workshops/dates', { date: '2020-01-01', time: '19:00' })).status, 400);
    assert.equal((await post('/admin/workshops/dates', { date: 'tomorrow', time: '19:00' })).status, 400);
    const day = new Date(Date.now() + 20 * 864e5).toISOString().slice(0, 10);
    assert.equal((await post('/admin/workshops/dates', { date: day, time: '19:30', title: 'Journey session' })).status, 303);
    const html = await page('/admin/workshops');
    assert.match(html, /Upcoming dates/); assert.match(html, /Journey session/); assert.match(html, /min="\d{4}-\d{2}-\d{2}"/);
    const d = await row("SELECT id FROM workshop_dates WHERE title='Journey session'");
    assert.equal((await post(`/admin/workshops/dates/${d.id}/delete`)).status, 303);
    assert.doesNotMatch(await page('/admin/workshops'), /Journey session/);
  });

  await t.test('settings: apply form questions save and the public form reads them; blank ones are refused', async () => {
    assert.equal((await post('/admin/settings/save', { questions: JSON.stringify([{ id: '', label: '   ', required: false }]) })).status, 400, 'a blank question is refused');
    const r = await (await post('/admin/settings/save', { questions: JSON.stringify([{ id: '', label: 'Which city do you post from?', required: true }]) })).json();
    assert.equal(r.ok, true); assert.equal(r.questions.length, 1);
    const pub = await (await get('/api/questions')).json();
    assert.deepEqual(pub.map(q => [q.label, q.required]), [['Which city do you post from?', true]]);
    assert.equal((await post('/admin/settings/save', { questions: JSON.stringify([]) })).status, 200);
    assert.deepEqual(await (await get('/api/questions')).json(), []);
  });

  await t.test('money: 5% of cash collected net of Stripe fees, 14 day hold, payable after, recorded paid with a reference, never twice', async () => {
    const creator = (await store.approve(await apply('Mona', 'mona@example.com'))).creator;
    const click = await get(`/c/${creator.code}`); assert.equal(click.status, 302);
    const reg = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookieOf(click) }, body: JSON.stringify({ first_name: 'Buyer', last_name: 'One', email: 'buyer@example.com', phone: '0400222333', consent: true }) });
    assert.equal(reg.status, 200);
    await store.attend('buyer@example.com'); // the credit needs the guest to have attended
    const raw = JSON.stringify({ id: 'evt_j1', type: 'charge.succeeded', data: { object: { id: 'ch_j1', created: Math.ceil(Date.now() / 1000) + 1, amount: 10000, amount_refunded: 0, currency: 'aud',
      billing_details: { email: 'BUYER@example.com' }, metadata: { product_id: 'prod_seat' }, balance_transaction: { fee: 300, net: 9700 } } } }), ts = Math.floor(Date.now() / 1000);
    const sig = crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${ts}.${raw}`).digest('hex');
    const hook = () => fetch(base + '/hooks/stripe', { method: 'POST', headers: { 'Stripe-Signature': `t=${ts},v1=${sig}` }, body: raw });
    assert.equal((await hook()).status, 200); assert.equal((await hook()).status, 200, 'a retried webhook changes nothing');
    const c = await row('SELECT * FROM commissions WHERE creator_id=$1', [creator.id]);
    assert.equal(Number(c.amount), 485, '5% of 9700 net cents'); assert.equal(c.status, 'pending');
    assert.equal((await row('SELECT count(*)::int n FROM commissions WHERE creator_id=$1', [creator.id])).n, 1);
    await pool.query("UPDATE creators SET payout_details_enc='v2:test',payout_method='bank',payout_last3='123' WHERE id=$1", [creator.id]);
    // Nothing proves the click came before the payment, so the owner is asked first, and it cannot be paid until they answer.
    assert.equal(c.review_status, 'held'); assert.match(await page('/admin/commissions'), new RegExp(`/admin/commissions/${c.id}/review`));
    await pool.query("UPDATE payments SET ts=now() - interval '15 days' WHERE id=$1", [c.payment_id]);
    await payouts.payAll(pool, creator.id, 'REF-HELD'); assert.equal((await row('SELECT status FROM commissions WHERE creator_id=$1', [creator.id])).status, 'pending', 'past the date and still held');
    await pool.query('UPDATE payments SET ts=$2 WHERE id=$1', [c.payment_id, c.ts]);
    assert.equal((await post(`/admin/commissions/${c.id}/review`, { decision: 'approve', reason: 'Asked the buyer' })).status, 409, 'an answer that does not say which records it read is refused');
    const seen = (await page('/admin/commissions')).match(new RegExp(`/admin/commissions/${c.id}/review[\\s\\S]*?name="seen" value="(\\d+)"`))[1];
    assert.equal((await post(`/admin/commissions/${c.id}/review`, { decision: 'approve', reason: 'Asked the buyer', seen })).status, 303);
    await payouts.payAll(pool, creator.id, 'REF-EARLY');
    assert.equal((await row('SELECT status FROM commissions WHERE creator_id=$1', [creator.id])).status, 'pending', 'still inside the hold');
    assert.match(await page('/admin/payouts?tab=hold'), /Held 14 days/);
    await pool.query("UPDATE payments SET ts=now() - interval '15 days' WHERE id=$1", [c.payment_id]);
    assert.match(await page('/admin/payouts'), /Mona Journey/);
    assert.equal((await post(`/admin/creators/${creator.id}/pay`, { reference: ' ' })).status, 400, 'a reference is required');
    assert.equal((await post(`/admin/creators/${creator.id}/pay`, { reference: 'BANK-776' })).status, 400, 'the confirmed amount must be posted');
    assert.equal((await post(`/admin/creators/${creator.id}/pay`, { reference: 'BANK-776', ...await owed(creator.id, store), amount: '1' })).status, 409, 'an amount other than what is due is refused');
    assert.equal((await post(`/admin/creators/${creator.id}/pay`, { reference: 'BANK-777', ...await owed(creator.id, store) })).status, 303);
    const paid = await row('SELECT status,reference,amount_cents FROM payout_requests WHERE creator_id=$1', [creator.id]);
    assert.deepEqual([paid.status, paid.reference, Number(paid.amount_cents)], ['paid', 'BANK-777', 485]);
    assert.equal((await row('SELECT status FROM commissions WHERE creator_id=$1', [creator.id])).status, 'paid');
    await post(`/admin/creators/${creator.id}/pay`, { reference: 'BANK-778', ...await owed(creator.id, store) });
    assert.equal((await row('SELECT count(*)::int n FROM payout_requests WHERE creator_id=$1', [creator.id])).n, 1, 'nothing left to pay, so no second record');
    assert.match(await page('/admin/payouts?tab=paid'), /BANK-777/);
    assert.equal((await row("SELECT count(*)::int n FROM admin_audit WHERE action='pay all recorded'")).n, 1);
  });

  await t.test('email connected: Postmark on and no webhook sender counts as connected for approve, remind and app sign-in', async () => {
    const platform = require('../backend/lib/platform'), sys = server.system, sent = [];
    sys.fetch = async (url, opts) => { sent.push(String(url)); return new Response(JSON.stringify({ MessageID: 'pm-1', ErrorCode: 0 }), { status: 200 }); };
    await platform.integrations.save(sys, 'postmark', { server_token: 'pm-test', from_address: 'hello@example.test', transactional_stream: 'outbound', marketing_stream: 'broadcast', webhook_token: 'pm-hook' });
    await platform.integrations.toggle(sys, 'postmark', true);
    try {
      assert.ok(!(await require('../backend/lib/engine-delivery').adapters(sys)).email, 'no signed webhook sender');
      const ok = await post(`/admin/applications/${await apply('Pia', 'pia@example.com')}/approve`);
      assert.equal(ok.status, 200);
      const html = await ok.text();
      assert.match(html, /welcome email with their portal invite is queued/); assert.doesNotMatch(html, /not connected/);
      const creator = await row("SELECT c.id FROM creators c ORDER BY c.id DESC LIMIT 1");
      const remind = await post('/admin/creators/bulk', { one: 'remind:' + creator.id });
      assert.equal(remind.status, 303); assert.doesNotMatch(decodeURIComponent(remind.headers.getSetCookie().join(';')), /not connected/, 'remind reports the email as sent');
      const magic = await fetch(base + '/api/m/v1/auth/magic-link', { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-real-ip': '192.0.2.77' }, body: JSON.stringify({ email: 'pia@example.com' }) });
      assert.equal(magic.status, 202, 'app email sign-in works with Postmark');
      for (let i = 0; i < 50 && !sent.length; i++) await new Promise(r => setTimeout(r, 20));
      assert.ok(sent.every(u => u.startsWith('https://api.postmarkapp.com/')), 'only the fake Postmark was called');
    } finally { await platform.integrations.toggle(sys, 'postmark', false); delete sys.fetch; }
  });
});
