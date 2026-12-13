const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy, signSession, tokenHash } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');

module.exports = async function portalTests(t, { pool, config, env, request, cookies, csrf, applicant, stripe, charge }) {
  const portal = require('../backend/lib/portal'), p = privacy(env), store = new Store(pool, p);
  const makeCreator = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const owner = await makeCreator('portal-owner@example.test'), other = await makeCreator('portal-other@example.test');
  // Links unlock after the rules check; the link forms live on /hub/links.
  await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [owner.creator.id]);
  const opened = await request(`/me/${owner.dashboard}`), cookie = cookies(opened), html = await (await request('/hub/links', undefined, { Cookie: cookie })).text(), key = csrf(html);
  const post = (route, body = {}, session = cookie) => request(route, { csrf: key, ...body }, { Cookie: session });
  const row = async (sql, values) => (await pool.query(sql, values)).rows[0];
  let link;

  await t.test('portal ranges parse strictly and compare equal periods', () => {
    const now = new Date('2026-12-12T12:00:00Z');
    for (const range of ['7', '30', '90', 'all']) assert.equal(portal.period(range, now).range, range);
    for (const range of [undefined, '', '07', '31', 'ALL', '7 OR 1=1']) assert.equal(portal.period(range, now).range, '30');
    const r = portal.period('7', now); assert.equal(+r.until - +r.since, 7 * 86400000);
    assert.equal(+r.since - +r.previous, 7 * 86400000); assert.equal(portal.period('all', now).previous, null);
  });
  await t.test('portal links validate, trim, suffix collisions and preserve UTM on redirects', async () => {
    assert.ok(key); assert.match(html, /hub.css/); assert.match(html, /Main link/);
    for (const body of [{ label: '', source: 'instagram' }, { label: '  ', source: 'email' }, { label: 'x'.repeat(61), source: 'x' }, { label: 'Valid', source: 'bad' }])
      assert.equal((await post('/me/links', body)).status, 400);
    assert.equal((await post('/me/links', { label: '  First post  ', source: 'instagram', creator_id: other.creator.id })).status, 303);
    link = await row('SELECT * FROM creator_links WHERE creator_id=$1', [owner.creator.id]);
    assert.equal(link.label, 'First post'); assert.equal(link.campaign, 'first-post');
    await post('/me/links', { label: 'First post', source: 'tiktok' });
    assert.equal((await row('SELECT campaign FROM creator_links WHERE creator_id=$1 ORDER BY id DESC', [owner.creator.id])).campaign, 'first-post-2');
    await post('/me/links', { label: 'x'.repeat(60), source: 'email' });
    await post('/me/links', { label: 'x'.repeat(60), source: 'email' });
    assert.equal((await row('SELECT length(campaign) AS n FROM creator_links WHERE creator_id=$1 ORDER BY id DESC', [owner.creator.id])).n, 40);
    const click = await request(`/c/${owner.creator.code}?utm_source=instagram&utm_campaign=first-post`);
    assert.match(click.headers.get('location'), /utm_source=instagram&utm_campaign=first-post/);
    assert.deepEqual((await row('SELECT utm FROM clicks WHERE creator_id=$1 ORDER BY id DESC', [owner.creator.id])).utm, { utm_source: 'instagram', utm_campaign: 'first-post' });
  });
  await t.test('every creator POST requires its own session and CSRF, and link ids are scoped', async () => {
    const otherSession = signSession({ role: 'creator', id: other.creator.id, binding: other.creator.dashboard_token_hash }, env.HMAC_KEY);
    const routes = ['/me/links', `/me/links/${link.id}/archive`, `/me/links/${link.id}/restore`, '/me/settings', '/me/signout', '/start/'];
    for (const route of routes) {
      assert.equal((await request(route, {})).status, 404, route);
      assert.equal((await request(route, {}, { Cookie: cookie })).status, 403, route);
      assert.equal((await post(route, {}, `ca_creator=${otherSession}`)).status, 403, route);
    }
    assert.equal((await request(`/me/links/${link.id}/archive`, { csrf: p.csrf(otherSession) }, { Cookie: `ca_creator=${otherSession}` })).status, 404);
    assert.equal((await request(`/me/links/${link.id}/restore`, { csrf: p.csrf(otherSession) }, { Cookie: `ca_creator=${otherSession}` })).status, 404);
    assert.equal((await post('/me/links/9999999999999999999999999/archive')).status, 404);
    for (const route of ['/me/', '/me/ledger.csv', '/start/']) assert.equal((await request(route)).status, 404);
  });
  await t.test('archive and restore preserve redirects, campaigns and the 50 active link limit', async () => {
    assert.equal((await post(`/me/links/${link.id}/archive`)).status, 303);
    assert.ok((await row('SELECT archived_at FROM creator_links WHERE id=$1', [link.id])).archived_at);
    assert.equal((await request(`/c/${owner.creator.code}?utm_campaign=first-post`)).status, 302);
    assert.match(await (await request('/hub/links', undefined, { Cookie: cookie })).text(), /<summary>Archived/);
    assert.equal((await post(`/me/links/${link.id}/restore`)).status, 303);
    await pool.query(`INSERT INTO creator_links(creator_id,label,source,campaign) SELECT $1,'Extra '||n,'other','extra-'||n FROM generate_series(1,46) n`, [owner.creator.id]);
    const over = await post('/me/links', { label: 'Too many', source: 'other' }); assert.equal(over.status, 409); assert.match(await over.text(), /50 active links/);
    await post(`/me/links/${link.id}/archive`);
    const simultaneous = await Promise.all(['Last slot a', 'Last slot b'].map(label => post('/me/links', { label, source: 'other' })));
    assert.deepEqual(simultaneous.map(r => r.status).sort(), [303, 409]);
    assert.equal((await post(`/me/links/${link.id}/restore`)).status, 409);
    await pool.query("DELETE FROM creator_links WHERE creator_id=$1 AND campaign LIKE 'last-slot-%'", [owner.creator.id]);
    assert.equal((await post(`/me/links/${link.id}/restore`)).status, 303);
  });
  await t.test('click, registration, attendance and payment attribution agree across reports without PII', async () => {
    const now = Date.now(), at = days => new Date(now - days * 86400000);
    const addClick = async (cid, days, campaign, source) => pool.query('INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,\'ip\',\'\',$3,$4)', [owner.creator.id, cid, { utm_campaign: campaign, utm_source: source }, at(days)]);
    await addClick('portal-browser', 5, 'first-post-2', 'tiktok');
    await addClick('portal-browser', 4, 'first-post', 'instagram');
    await addClick('portal-browser', 1, 'first-post-2', 'tiktok');
    const email = 'private-customer@example.test';
    await pool.query('INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,ts,attributed_at,attended_at) VALUES($1,$2,$3,\'ip\',\'portal-browser\',$4,$5,$6)', [owner.creator.id, p.email(email), p.encrypt('{}', 'registrations.payload_enc'), at(3), at(4), at(2)]);
    await stripe('evt_portal', 'charge.succeeded', { ...charge, id: 'ch_portal_private', created: Math.floor(+at(2) / 1000), billing_details: { email } });
    // A later registration must not change an earlier payment's link.
    await pool.query('INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,ts) VALUES($1,$2,$3,\'ip\',\'portal-browser\',$4)', [owner.creator.id, p.email(email), p.encrypt('{}', 'registrations.payload_enc'), at(1)]);
    const pay = await row("SELECT id FROM payments WHERE stripe_charge_id='ch_portal_private'");
    await pool.query('INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts) VALUES(\'ch_portal_main\',$1,20000,600,19400,\'aud\',$2)', [p.email('main@example.test'), at(1)]);
    const main = await row("SELECT id FROM payments WHERE stripe_charge_id='ch_portal_main'");
    await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,970,$3)', [main.id, owner.creator.id, at(1)]);
    await addClick('main-browser', 2, '', '');
    await pool.query('INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,ts) VALUES($1,$2,$3,\'ip\',\'main-browser\',$4)', [owner.creator.id, p.email('main@example.test'), p.encrypt('{}', 'registrations.payload_enc'), at(1)]);
    await addClick('previous-period', 10, 'first-post', 'instagram');
    await post(`/me/links/${link.id}/archive`);
    const data = await portal.report(pool, owner.creator.id, new URLSearchParams('range=7&sort=registrations&dir=desc'));
    const tracked = data.links.find(x => x.campaign === 'first-post'), untagged = data.links.find(x => x.campaign === '');
    assert.equal(tracked.registrations, 1); assert.equal(tracked.attended, 1); assert.equal(tracked.partners, 1); assert.equal(tracked.money.aud, 485);
    assert.equal(untagged.registrations, 1); assert.equal(untagged.partners, 1); assert.equal(untagged.money.aud, 970);
    assert.equal(data.platforms.find(x => x.source === 'instagram').money.aud, 485);
    assert.equal(data.current.registrations, 3); assert.equal(data.previous.clicks, 1);
    assert.equal(data.daily.reduce((n, day) => n + day.registrations, 0), 3);
    assert.ok(data.events.some(x => x.kind === 'attended'));
    assert.equal(data.links[0].campaign, '');
    const consolePage = await request('/hub/results?range=7&sort=earned&dir=desc', undefined, { Cookie: cookie });
    const consoleHtml = await consolePage.text();
    assert.match(consoleHtml, /<svg/); assert.match(consoleHtml, /Daily activity as a table/); assert.match(consoleHtml, /nonce=/);
    const ids = [...consoleHtml.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]); assert.equal(new Set(ids).size, ids.length);
    const nonce = /<script nonce="([^"]+)"/.exec(consoleHtml)[1]; assert.ok(consolePage.headers.get('content-security-policy').includes(`'nonce-${nonce}'`));
    assert.doesNotMatch(consoleHtml, /private-customer|main@example|portal-other|ch_portal_private|[\u2013\u2014]/);
    const foreign = await row("INSERT INTO payments(stripe_charge_id,gross,fee,net,currency,ts) VALUES('ch_portal_foreign',33333,0,33333,'aud',now()) RETURNING id");
    await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,1667,now())', [foreign.id, other.creator.id]);
    const csv = await request('/me/ledger.csv?range=7', undefined, { Cookie: cookie }); assert.equal(csv.status, 200); assert.match(csv.headers.get('content-type'), /text\/csv/);
    const text = await csv.text(); assert.match(text, new RegExp('Partner ' + tokenHash(String(pay.id)).slice(0, 6)));
    assert.equal(text.split('\r\n')[0], '"Date","Partner reference","Commission","Status"');
    assert.doesNotMatch(text, /@|ch_portal|Kim|Visitor|portal-owner/); assert.equal(text.trim().split('\r\n').length, 4);
    assert.ok(!text.includes('Partner ' + tokenHash(String(foreign.id)).slice(0, 6))); assert.ok(!text.includes('333.33'));
    const pending = await request('/me/ledger.csv?range=7&status=paid', undefined, { Cookie: cookie }); assert.doesNotMatch(await pending.text(), /Partner [a-f0-9]{6}/);
    assert.equal((await portal.report(pool, owner.creator.id, new URLSearchParams('range=all'))).daily.length, 365);
    const allHtml = await (await request('/hub/results?range=all', undefined, { Cookie: cookie })).text(); assert.doesNotMatch(allHtml, /vs previous/);
    assert.equal((await portal.report(pool, owner.creator.id, new URLSearchParams('range=invalid'))).range.range, '30');
    for (const sort of ['label', 'clicks', 'registrations', 'attended', 'partners', 'earned', 'conversion']) {
      const asc = await portal.report(pool, owner.creator.id, new URLSearchParams(`range=7&sort=${sort}&dir=asc`));
      const desc = await portal.report(pool, owner.creator.id, new URLSearchParams(`range=7&sort=${sort}&dir=desc`));
      assert.equal(asc.sort, sort); assert.equal(desc.dir, 'desc');
      const value = r => sort === 'earned' ? r.money.aud || 0 : r[sort];
      const values = asc.links.slice(1).map(value); assert.ok(values.every((v, i) => !i || v >= values[i - 1]));
    }
  });
  await t.test('status filters, currency totals and the newest 30 events stay within the period', async () => {
    await pool.query("UPDATE commissions SET status='paid',paid_at=now()-interval '1 second' WHERE creator_id=$1", [owner.creator.id]);
    const payment = await row("INSERT INTO payments(stripe_charge_id,gross,fee,net,currency,ts) VALUES('ch_portal_usd',10000,300,9700,'usd',now()) RETURNING id");
    await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,485,now())', [payment.id, owner.creator.id]);
    const paid = await portal.report(pool, owner.creator.id, new URLSearchParams('range=7&status=paid'));
    assert.equal(paid.ledger.length, 2); assert.ok(paid.events.some(e => e.kind === 'paid'));
    const pending = await portal.report(pool, owner.creator.id, new URLSearchParams('range=7&status=pending'));
    assert.equal(pending.ledger.length, 1); assert.equal(pending.ledger[0].currency, 'usd');
    const all = await portal.ledger(pool, owner.creator.id, portal.period('7'));
    assert.deepEqual(portal.ledgerTotals(all), { usd: { gross: 10000, net: 9700, amount: 485 }, aud: { gross: 30000, net: 29100, amount: 1455 } });
    const base = await row("SELECT * FROM commissions WHERE creator_id=$1 AND status='paid' ORDER BY id LIMIT 1", [owner.creator.id]);
    await pool.query("INSERT INTO commissions(payment_id,creator_id,amount,status,ts) VALUES($1,$2,-100,'clawback_owed',now()-interval '1 second')", [base.payment_id, owner.creator.id]);
    const claw = await portal.ledger(pool, owner.creator.id, portal.period('7'), 'clawback_owed'); assert.equal(claw.length, 1); assert.equal(claw[0].amount, -100);
    assert.deepEqual(portal.ledgerTotals(await portal.ledger(pool, owner.creator.id, portal.period('7'))).aud, { gross: 30000, net: 29100, amount: 1355 });
    await pool.query(`INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) SELECT $1,'feed-'||n,'ip','','{}',now()-n*interval '1 second' FROM generate_series(1,40) n`, [owner.creator.id]);
    const report = await portal.report(pool, owner.creator.id, new URLSearchParams('range=7'));
    assert.equal(report.events.length, 30); assert.ok(report.events.every((event, i) => !i || +event.ts <= +report.events[i - 1].ts));
  });
  await t.test('copy buttons use the clipboard and select the input when clipboard access fails', async () => {
    const html = await (await request('/hub/results', undefined, { Cookie: cookie })).text();
    const script = /<script nonce="[^"]+">([\s\S]*?)<\/script>/.exec(html)[1];
    for (const denied of [false, true]) {
      let click, copied, focused = false, selected = false;
      const status = {}, input = { value: 'https://example.test/c/test', focus() { focused = true; }, select() { selected = true; } };
      const button = { dataset: { copy: 'link-main' }, addEventListener(event, handler) { assert.equal(event, 'click'); click = handler; }, closest() { return { nextElementSibling: status }; } };
      require('node:vm').runInNewContext(script, { document: { querySelectorAll() { return [button]; }, getElementById() { return input; } }, navigator: { clipboard: { async writeText(value) { if (denied) throw new Error('denied'); copied = value; } } } });
      await click();
      if (denied) { assert.equal(focused, true); assert.equal(selected, true); assert.equal(status.textContent, 'Select the text and copy it.'); }
      else { assert.equal(copied, input.value); assert.equal(status.textContent, 'Copied.'); }
    }
  });
  await t.test('settings encrypt a trimmed display name and sign out clears only the device cookie', async () => {
    for (const name of ['', ' ', 'x'.repeat(61)]) assert.equal((await post('/me/settings', { display_name: name })).status, 400);
    assert.equal((await post('/me/settings', { display_name: '  New creator  ', creator_id: other.creator.id })).status, 303);
    const saved = await row('SELECT display_name FROM creators WHERE id=$1', [owner.creator.id]); assert.ok(!saved.display_name.includes('New creator')); assert.equal(p.decrypt(saved.display_name, 'creators.display_name'), 'New creator');
    assert.equal((await store.creator(other.creator.code)).display_name, other.creator.display_name);
    const signedOut = await post('/me/signout'); assert.equal(signedOut.status, 303); assert.match(signedOut.headers.get('set-cookie'), /ca_creator=;.*Max-Age=0/);
    assert.equal((await request(`/me/${owner.dashboard}`)).status, 302);
  });
  await t.test('migration 003 upgrades a database already at 002 without changing existing rows', async () => {
    // Later migrations reference creator_links, so the upgrade runs on its own schema held at 002 rather than dropping the live table.
    const schema = 'up002_' + require('node:crypto').randomBytes(8).toString('hex');
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-002-'));
    await pool.query(`CREATE SCHEMA ${schema}`);
    const db = new Pool({ ...config, options: `-c search_path=${schema}` });
    try {
      for (const file of ['001-system.sql', '002-review.sql']) fs.copyFileSync(path.join(__dirname, '../database/migrations', file), path.join(folder, file));
      await migrate(db, folder);
      assert.equal((await db.query("SELECT to_regclass('creator_links') AS name")).rows[0].name, null);
      await db.query("INSERT INTO applications(email_hmac,payload_enc,ip_hmac,status) VALUES('e','p','i','approved')");
      await db.query("INSERT INTO creators(application_id,code,display_name,dashboard_token_hash,onboarding_token_hash) SELECT id,'old002','Old','d','o' FROM applications");
      const saved = (await db.query("SELECT id,code,display_name,status FROM creators")).rows;
      const before = (await db.query('SELECT count(*)::int AS n FROM creators')).rows[0];
      await migrate(db); await migrate(db);
      assert.deepEqual((await db.query('SELECT count(*)::int AS n FROM creators')).rows[0], before);
      assert.deepEqual((await db.query("SELECT id,code,display_name,status FROM creators")).rows, saved);
      assert.ok((await db.query("SELECT to_regclass('creator_links') AS name")).rows[0].name);
    } finally { await db.end(); await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); fs.rmSync(folder, { recursive: true, force: true }); }
    assert.equal(fs.readFileSync(path.join(__dirname, '../database/migrations/003-portal.sql'), 'utf8').includes('creator_links'), true);
  });
  await t.test('node server.js boots and migrates both fresh and 002 databases', async t => {
    for (const upgrade of [false, true]) {
      const schema = 'boot_' + require('node:crypto').randomBytes(8).toString('hex');
      const db = new Pool({ ...config, options: `-c search_path=${schema}` }); let child, output = '';
      const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-portal-migrations-'));
      t.after(async () => {
        if (child && child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await new Promise(resolve => child.once('exit', resolve)); }
        await db.end(); await pool.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); fs.rmSync(folder, { recursive: true, force: true });
      });
      await pool.query(`CREATE SCHEMA ${schema}`);
      if (upgrade) {
        for (const file of ['001-system.sql', '002-review.sql']) fs.copyFileSync(path.join(__dirname, '../database/migrations', file), path.join(folder, file));
        await migrate(db, folder);
        assert.equal((await db.query('SELECT count(*)::int AS n FROM schema_migrations')).rows[0].n, 2);
      }
      const connection = new URL(config.connectionString || 'postgresql://localhost/postgres');
      if (!config.connectionString) { connection.username = config.user; connection.pathname = '/' + config.database; connection.searchParams.set('host', config.host); }
      connection.searchParams.set('options', `-c search_path=${schema}`);
      child = spawn(process.execPath, ['backend/server.js'], { cwd: path.join(__dirname, '..'), env: { PATH: process.env.PATH, LC_ALL: 'C', ...env, DATABASE_URL: connection.toString(), PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', chunk => { output += chunk; }); child.stderr.on('data', chunk => { output += chunk; });
      let ready = false;
      for (let n = 0; n < 50 && !ready; n++) {
        await new Promise(resolve => setTimeout(resolve, 50));
        const exists = (await db.query("SELECT to_regclass('creator_links') AS name")).rows[0].name;
        ready = !!exists && output.includes('creator army ready');
        if (child.exitCode !== null) break;
      }
      assert.equal(ready, true, output); assert.doesNotMatch(output, /startup:|system disabled/);
      assert.equal((await db.query("SELECT count(*)::int AS n FROM schema_migrations WHERE name='003-portal.sql'")).rows[0].n, 1);
    }
  });
};
