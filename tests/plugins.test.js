// Packet 6: partner apps, scoped keys, signed webhooks and the read-only GHL sync. HTTP is mocked throughout.
// Standalone: own Postgres schema, same setup as system.test.js (TEST_DATABASE_URL or local initdb).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate, transaction } = require('../backend/lib/db');
const { privacy, token, tokenHash } = require('../backend/lib/security');
const { Store, groupedMetrics } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const platform = require('../backend/lib/platform');
const plugins = require('../backend/lib/plugins');
const ghl = require('../backend/lib/ghl-sync');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('plugins and ghl sync', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, pool2;
  const schema = 'test_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (pool2) await pool2.end();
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-plug-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  pool2 = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool); await migrate(pool);
  const logs = [];
  const env = { DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'plug-key-'.repeat(4), PUBLIC_URL: 'https://army.test' };
  const p = privacy(env), system = { pool, privacy: p, env, log: l => logs.push(l) }, system2 = { ...system, pool: pool2 };
  const store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const makeCreator = async (email, handle) => (await store.approve((await store.apply(cleanApplication({ first_name: 'Pat', last_name: 'Creator', email,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/${handle}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const alice = await makeCreator('alice@example.test', 'alice'), bob = await makeCreator('bob@example.test', 'bob');
  await pool.query("INSERT INTO creator_links(creator_id,label,source,campaign) VALUES($1,'Bio','instagram','bio')", [alice.id]);
  let aliceSlug = await require('../backend/lib/links').publicSlug(pool, alice); // the link name alice's own links show
  const person = { email: 'buyer@example.test', first_name: 'Bea', last_name: 'Buyer', phone: '0411222333' };
  const contact = await transaction(pool, db => platform.contacts.upsert(db, system, { ...person, consent: true, attribution: { utm_source: 'ig' } }));
  let seq = 0;
  const emit = (type, creatorId, data = {}, contactId = contact.id) => transaction(pool, db => platform.events.emit(db, { type, dedupeKey: `t:${++seq}`, creatorId, contactId, data }));
  const bearer = v => `Bearer ${v}`;
  const sent = [];
  const sender = (status = 200) => async req => { sent.push(req); return { status: typeof status === 'function' ? status(req) : status }; };
  const due = () => pool.query("UPDATE webhook_deliveries SET next_attempt_at=now() - interval '1 second' WHERE status='queued'");

  const appA = (await plugins.apps.create(system, { name: 'Platform A' })).id, appB = (await plugins.apps.create(system, { name: 'Platform B' })).id;
  const keyA = await plugins.keys.issue(system, appA, plugins.SCOPES, 'all');
  const keyB = await plugins.keys.issue(system, appB, plugins.SCOPES, 'all');
  const tokA = await plugins.authenticate(pool, bearer(keyA.token)), tokB = await plugins.authenticate(pool, bearer(keyB.token));

  await t.test('keys: hashed at rest, shown once, auth refuses wrong, revoked, suspended and other purposes', async () => {
    assert.match(keyA.token, /^cak_partner_[\w-]{43}$/);
    assert.equal((await row('SELECT token_hash FROM connector_tokens WHERE id=$1', [keyA.id])).token_hash, tokenHash(keyA.token));
    assert.equal(await count("SELECT count(*) AS n FROM connector_tokens WHERE token_hash=$1", [keyA.token]), 0);
    assert.deepEqual(tokA.scopes, plugins.SCOPES);
    for (const h of [undefined, '', 'Bearer x', bearer('cak_partner_' + token()), bearer(keyA.token.replace('partner', 'mcp'))]) assert.equal(await plugins.authenticate(pool, h), null);
    const mcp = 'cak_mcp_' + token();
    await pool.query("INSERT INTO connector_tokens(purpose,label,token_hash,scopes) VALUES('mcp','m',$1,ARRAY['campaigns:read'])", [tokenHash(mcp)]);
    assert.equal(await plugins.authenticate(pool, bearer(mcp)), null);
    const k2 = await plugins.keys.issue(system, appA, ['events:read']);
    const rotated = await plugins.keys.rotate(system, appA, k2.id);
    assert.equal(await plugins.authenticate(pool, bearer(k2.token)), null, 'old key stops at once');
    assert.deepEqual((await plugins.authenticate(pool, bearer(rotated.token))).scopes, ['events:read']);
    await plugins.keys.revoke(system, appA, rotated.id);
    assert.equal(await plugins.authenticate(pool, bearer(rotated.token)), null);
    await assert.rejects(plugins.keys.revoke(system, appB, keyA.id), e => e.status === 404, 'another app cannot revoke');
    await plugins.apps.setSuspended(system, appB, true);
    assert.equal(await plugins.authenticate(pool, bearer(keyB.token)), null);
    await plugins.apps.setSuspended(system, appB, false);
    assert.ok(await plugins.authenticate(pool, bearer(keyB.token)));
    await assert.rejects(plugins.keys.issue(system, appA, ['views:write']), e => e.status === 400);
    assert.equal(await count("SELECT count(*) AS n FROM admin_audit WHERE action LIKE 'partner key%'"), 6);
  });

  await t.test('scope checks at the database', async () => {
    await assert.rejects(pool.query("INSERT INTO connector_tokens(purpose,partner_app_id,token_hash,scopes) VALUES('partner',$1,'h1',ARRAY['views:write'])", [appA]));
    await assert.rejects(pool.query("INSERT INTO connector_tokens(purpose,token_hash,scopes) VALUES('mcp','h2',ARRAY['events:read'])"));
    await assert.rejects(pool.query("INSERT INTO connector_tokens(purpose,token_hash,scopes) VALUES('partner','h3',ARRAY['events:read'])"));
  });

  await t.test('missing scope is 403 with no data; rate limit is per token', async () => {
    const k = await plugins.keys.issue(system, appA, ['creators:read']), tok = await plugins.authenticate(pool, bearer(k.token));
    await assert.rejects(plugins.api.events(system, tok), e => e.status === 403);
    await assert.rejects(plugins.api.stats(system, tok, alice.code, 30), e => e.status === 403);
    await assert.rejects(plugins.api.webhooks.create(system, { name: 'x', url: 'https://hooks.example.com', event_types: ['link.clicked'] }, tok), e => e.status === 403);
    let over = false;
    for (let i = 0; i < 121; i++) over = plugins.rateLimit(`t${tok.id}`, 1000 + i);
    assert.equal(over, true);
    assert.equal(plugins.rateLimit(`t${tokA.id}`, 1200), false);
  });

  await t.test('link requests do not reveal codes; unapproved creators are 404 everywhere', async () => {
    await plugins.links.request(system, tokA, alice.code);
    await plugins.links.request(system, tokA, 'no-such-code');
    await plugins.links.request(system, tokA, alice.code);
    assert.equal(await count('SELECT count(*) AS n FROM partner_app_creators'), 1);
    assert.deepEqual(await plugins.api.creators(system, tokA), []);
    await assert.rejects(plugins.api.stats(system, tokA, alice.code, 30), e => e.status === 404);
    await assert.rejects(plugins.links.decide(system, bob.id, appA, 'approved'), e => e.status === 404, 'bob never had a request');
    await plugins.links.decide(system, alice.id, appA, 'approved');
    const list = await plugins.api.creators(system, tokA);
    assert.equal(list.length, 1);
    assert.notEqual(aliceSlug, alice.code, 'the fixture tells the link name from the old code');
    assert.equal(list[0].code, aliceSlug, 'partners get the link name the creator sees');
    assert.equal(list[0].creator_id, String(alice.id), 'and an id that does not change');
    assert.equal(list[0].display_name, 'Pat Creator');
    assert.equal(list[0].links.find(l => l.campaign === 'bio').url, `https://army.test/c/${aliceSlug}/bio`, 'the same address the creator copies');
    assert.equal(list[0].links[0].url, `https://army.test/c/${aliceSlug}`, 'the main link first');
    assert.doesNotMatch(JSON.stringify(list), new RegExp(`utm_|${alice.code}`), 'no ?utm_ addresses and no old code');
    assert.equal((await plugins.api.stats(system, tokA, alice.code, 30)).code, aliceSlug, 'the old code still finds the creator and answers with the link name');
    assert.equal((await plugins.api.stats(system, tokA, aliceSlug, 30)).code, aliceSlug);
    // A rename changes code everywhere, and creator_id stays, so a partner keyed on it still finds the same creator.
    const links = require('../backend/lib/links');
    await links.changeSlug(pool, { creatorId: alice.id, slug: 'pat-renamed', by: 'owner', actor: 'owner' });
    const renamed = (await plugins.api.creators(system, tokA))[0];
    assert.deepEqual([renamed.creator_id, renamed.code], [String(alice.id), 'pat-renamed']);
    assert.deepEqual(await plugins.api.stats(system, tokA, aliceSlug, 30).then(r => [r.creator_id, r.code]), [String(alice.id), 'pat-renamed'], 'the retired name still finds them, by the same id');
    aliceSlug = 'pat-renamed'; // the link name from here on
    await assert.rejects(plugins.api.stats(system, tokB, alice.code, 30), e => e.status === 404, 'app B was never approved');
    await assert.rejects(plugins.api.stats(system, tokA, bob.code, 30), e => e.status === 404);
  });

  await t.test('stats money equals groupedMetrics; partner sees no gross', async () => {
    const pay = await row(`INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts) VALUES('ch_1',$1,699700,20000,679700,'aud',now()) RETURNING id`, [p.email(person.email)]);
    await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts) VALUES($1,$2,34985,now())', [pay.id, alice.id]);
    const s = await plugins.api.stats(system, tokA, alice.code, 30);
    const m = (await groupedMetrics(pool, alice.id, new Date(Date.now() - 30 * 86400000)))[alice.id];
    assert.equal(s.money.aud.earned, Number(m.money.aud.earned));
    assert.equal(s.money.aud.pending, 34985);
    assert.equal(JSON.stringify(s).includes('699700'), false);
    assert.equal(JSON.stringify(s).includes('679700'), false);
    const k = await plugins.keys.issue(system, appA, ['registrations:read']), tok = await plugins.authenticate(pool, bearer(k.token));
    assert.equal((await plugins.api.stats(system, tok, alice.code, 'all')).money, undefined);
    await assert.rejects(plugins.api.stats(system, tokA, alice.code, 12), e => e.status === 400);
  });

  let epA, epOwner;
  await t.test('endpoints: https only, own app only, no PII for partners', async () => {
    for (const url of ['http://hooks.example.com', 'https://127.0.0.1/x', 'https://[::1]/x', 'https://169.254.169.254/latest', 'https://u:p@hooks.example.com', 'nope'])
      await assert.rejects(plugins.api.webhooks.create(system, { name: 'x', url, event_types: ['sale.created'] }, tokA), e => e.status === 400, url);
    await assert.rejects(plugins.api.webhooks.create(system, { name: 'x', url: 'https://hooks.example.com', event_types: ['sale.created'], include_pii: true }, tokA), e => e.status === 400);
    await assert.rejects(plugins.api.webhooks.create(system, { name: 'x', url: 'https://hooks.example.com', event_types: ['creator.approved'] }, tokA), e => e.status === 400);
    epA = await plugins.api.webhooks.create(system, { name: 'A hook', url: 'https://hooks.example.com/a', event_types: ['registration.created', 'sale.created', 'link.clicked'] }, tokA);
    assert.match(epA.secret, /^whsec_/);
    assert.equal(JSON.stringify(await row('SELECT * FROM webhook_endpoints WHERE id=$1', [epA.id])).includes(epA.secret), false);
    epOwner = await plugins.endpoints.create(system, { name: 'Owner', url: 'https://owner.example.com/h', event_types: ['registration.created'], include_pii: 'on' });
    await assert.rejects(pool.query('UPDATE webhook_endpoints SET include_pii=true WHERE id=$1', [epA.id]), 'database CHECK blocks partner PII');
    assert.deepEqual((await plugins.api.webhooks.list(system, tokB)), []);
    assert.equal((await plugins.api.webhooks.list(system, tokA)).length, 1);
    await assert.rejects(plugins.api.webhooks.rotate(system, epA.id, tokB), e => e.status === 404);
    await assert.rejects(plugins.api.webhooks.remove(system, epA.id, tokB), e => e.status === 404);
    await assert.rejects(plugins.api.webhooks.rotate(system, epOwner.id, tokA), e => e.status === 404);
  });

  await t.test('fan-out: approved creators only, once per endpoint, partner bodies carry no PII', async () => {
    const reg = await emit('registration.created', alice.id, { workshop_id: 7, link_campaign: 'bio' });
    await emit('registration.created', bob.id, { workshop_id: 7 });
    await emit('sale.created', alice.id, { commission_amount: 34985, currency: 'aud', estimated: false, available_on: '2027-01-01', gross_amount: 699700 });
    await emit('creator.approved', alice.id, {}, null);
    const [f1, f2] = await Promise.all([plugins.fanout(system), plugins.fanout(system2)]);
    assert.equal(f1.deliveries + f2.deliveries, 4, 'A gets alice reg and sale; owner gets both regs');
    assert.equal(await count('SELECT count(*) AS n FROM events WHERE hooks_done_at IS NULL'), 0);
    assert.equal((await plugins.fanout(system)).deliveries, 0);
    const bodies = [];
    for (const d of await plugins.deliveries.list(pool, epA.id)) bodies.push(await plugins.deliveries.body(system, d.id));
    const text = JSON.stringify(bodies);
    for (const bad of [person.email, 'Bea', 'Buyer', '0411222333', '699700', 'gross']) assert.equal(text.includes(bad), false, bad);
    const regBody = bodies.find(b => b.id === `evt_${reg}`);
    assert.deepEqual(Object.keys(regBody), ['id', 'type', 'api_version', 'occurred_at', 'data']);
    assert.equal(regBody.data.creator_code, aliceSlug);
    assert.equal(regBody.data.creator_id, String(alice.id));
    assert.equal(regBody.data.workshop_id, 7);
    assert.deepEqual(regBody.data.attribution_source, { utmSource: 'ig' });
    assert.equal(bodies.find(b => b.type === 'sale.created').data.commission_amount, 34985);
    const owner = await plugins.deliveries.body(system, (await plugins.deliveries.list(pool, epOwner.id))[0].id);
    assert.equal(owner.data.email, person.email, 'owner endpoint with include_pii gets the person');
    assert.notEqual(owner.data.contact_ref, regBody.data.contact_ref);
    assert.ok(await count("SELECT count(*) AS n FROM admin_audit WHERE action='webhook delivery view'") >= 3);
  });

  await t.test('contact_ref differs between apps; /events follows scopes and approval', async () => {
    await plugins.links.request(system, tokB, alice.code);
    await plugins.links.decide(system, alice.id, appB, 'approved');
    const a = await plugins.api.events(system, tokA), b = await plugins.api.events(system, tokB);
    const ra = a.find(e => e.type === 'registration.created').data.contact_ref, rb = b.find(e => e.type === 'registration.created').data.contact_ref;
    assert.match(ra, /^[a-f\d]{32}$/);
    assert.notEqual(ra, rb);
    assert.ok(a.every(e => e.data.creator_code === aliceSlug));
    assert.ok(a.every(e => e.data.creator_id === String(alice.id)));
    const k = await plugins.keys.issue(system, appA, ['events:read']), tok = await plugins.authenticate(pool, bearer(k.token));
    assert.deepEqual(await plugins.api.events(system, tok), [], 'events:read alone does not cover registrations or sales');
    assert.equal((await plugins.api.events(system, tokA, { after: a[0].id.slice(4), limit: 1 })).length, 1);
    await assert.rejects(plugins.api.events(system, tokA, { limit: 101 }), e => e.status === 400);
  });

  await t.test('delivery: signed, verifiable, old secret fails after rotation, once across parallel passes', async () => {
    sent.length = 0;
    const [d1, d2] = await Promise.all([plugins.deliver(system, { send: sender(200) }), plugins.deliver(system2, { send: sender(200) })]);
    assert.equal(d1.delivered + d2.delivered, 4);
    assert.equal(sent.length, 4);
    const r = sent.find(s => s.url === 'https://hooks.example.com/a');
    assert.equal(plugins.verify(r.body, r.headers['X-CA-Signature'], epA.secret), true);
    assert.match(r.headers['Idempotency-Key'], /^evt:\d+:\d+$/);
    assert.equal(plugins.verify(r.body, r.headers['X-CA-Signature'], epA.secret, Date.now() + 301000), false, 'stale t rejected');
    const { secret } = await plugins.api.webhooks.rotate(system, epA.id, tokA);
    await emit('link.clicked', alice.id, { link_campaign: 'bio', utm_source: 'ig' }, null);
    await plugins.fanout(system); sent.length = 0;
    await plugins.deliver(system, { send: sender(200) });
    const s = sent.find(x => x.url === 'https://hooks.example.com/a');
    assert.equal(plugins.verify(s.body, s.headers['X-CA-Signature'], epA.secret), false);
    assert.equal(plugins.verify(s.body, s.headers['X-CA-Signature'], secret), true);
    assert.equal((await plugins.deliver(system, { send: sender(200) })).delivered, 0);
  });

  await t.test('revoke stops events and queued deliveries at once', async () => {
    await emit('link.clicked', alice.id, {}, null);
    await plugins.fanout(system);
    await plugins.links.decide(system, alice.id, appA, 'revoked');
    sent.length = 0;
    const out = await plugins.deliver(system, { send: sender(200) });
    assert.equal(sent.length, 0);
    assert.equal(out.failed, 1);
    assert.deepEqual(await plugins.api.events(system, tokA), []);
    await assert.rejects(plugins.api.stats(system, tokA, alice.code, 30), e => e.status === 404);
    await emit('link.clicked', alice.id, {}, null);
    assert.equal((await plugins.fanout(system)).deliveries, 0);
    await plugins.links.decide(system, alice.id, appA, 'approved');
  });

  await t.test('endpoints created after an event never get it', async () => {
    const e = await emit('link.clicked', alice.id, {}, null);
    const late = await plugins.api.webhooks.create(system, { name: 'late', url: 'https://late.example.com', event_types: ['link.clicked'] }, tokA);
    await pool.query("UPDATE webhook_endpoints SET created_at=now() + interval '1 second' WHERE id=$1", [late.id]);
    await plugins.fanout(system);
    assert.equal(await count('SELECT count(*) AS n FROM webhook_deliveries WHERE endpoint_id=$1 AND event_id=$2', [late.id, e]), 0);
    await plugins.api.webhooks.remove(system, late.id, tokA);
    await plugins.deliver(system, { send: sender(200) });
  });

  await t.test('retries back off, max attempts fail, 20 failures pause and notify the owner, retry failed re-queues', async () => {
    await platform.settings.save(pool, { owner_notify_email: 'owner@example.test' });
    const ep = await plugins.endpoints.create(system, { name: 'Flaky', url: 'https://flaky.example.com', event_types: ['link.clicked'] });
    for (let i = 0; i < 4; i++) await emit('link.clicked', bob.id, {}, null);
    await plugins.fanout(system);
    const fail500 = sender(req => req.url === 'https://flaky.example.com' ? 500 : 200);
    await plugins.deliver(system, { send: fail500 });
    const d = await row('SELECT * FROM webhook_deliveries WHERE endpoint_id=$1 ORDER BY id LIMIT 1', [ep.id]);
    assert.equal(d.status, 'queued');
    assert.equal(d.response_code, 500);
    assert.ok(new Date(d.next_attempt_at) - Date.now() > 50000, 'first backoff is a minute');
    for (let i = 0; i < 5; i++) { await due(); await plugins.deliver(system, { send: fail500 }); }
    const e = await row('SELECT * FROM webhook_endpoints WHERE id=$1', [ep.id]);
    assert.equal(e.status, 'paused', '4 deliveries x up to 6 attempts passes 20');
    assert.equal(await count("SELECT count(*) AS n FROM messages WHERE audience='owner' AND source='notification'"), 1);
    assert.equal(await count("SELECT count(*) AS n FROM admin_audit WHERE action='webhook endpoint paused'"), 1);
    assert.ok(await count("SELECT count(*) AS n FROM webhook_deliveries WHERE endpoint_id=$1 AND status='queued'", [ep.id]) >= 1, 'paused endpoint keeps its queue');
    await plugins.endpoints.setPaused(system, ep.id, false);
    for (let i = 0; i < 6; i++) { await due(); await plugins.deliver(system, { send: fail500 }); }
    await plugins.endpoints.setPaused(system, ep.id, false);
    const failed = await count("SELECT count(*) AS n FROM webhook_deliveries WHERE endpoint_id=$1 AND status='failed'", [ep.id]);
    assert.ok(failed >= 1);
    assert.equal(await plugins.deliveries.retry(system, { endpointId: ep.id }), failed);
    await due();
    await plugins.deliver(system, { send: sender(200) });
    await due();
    await plugins.deliver(system, { send: sender(200) });
    assert.equal(await count("SELECT count(*) AS n FROM webhook_deliveries WHERE endpoint_id=$1 AND status='delivered'", [ep.id]), 4);
    assert.equal((await row('SELECT consecutive_failures FROM webhook_endpoints WHERE id=$1', [ep.id])).consecutive_failures, 0);
  });

  await t.test('SSRF: real sender refuses private targets and never connects; non-2xx is not delivered', async () => {
    const lookupTo = address => (host, opts, cb) => cb(null, [{ address, family: net(address) }]);
    const net = a => require('node:net').isIP(a);
    for (const url of ['http://hooks.example.com', 'https://127.0.0.1', 'https://[::1]', 'https://169.254.169.254', 'https://[::ffff:10.0.0.1]'])
      await assert.rejects(plugins.send({ url, headers: {}, body: '{}' }), e => !!e.safe, url);
    for (const ip of ['10.0.0.5', '172.20.1.1', '192.168.1.1', '100.64.0.1', '169.254.169.254', '127.0.0.1', '::1', 'fd00::1', 'fe80::1', '0.0.0.0'])
      await assert.rejects(plugins.send({ url: 'https://evil.example.com', headers: {}, body: '{}' }, { lookup: lookupTo(ip) }), e => e.code === 'EBLOCKED', ip);
    assert.equal(plugins.blocked('93.184.216.34'), false);
    let picked;
    plugins.guardedLookup(lookupTo('93.184.216.34'))('x', { all: true }, (err, list) => { picked = list; });
    assert.deepEqual(picked, [{ address: '93.184.216.34', family: 4 }]);
    const ep = await plugins.endpoints.create(system, { name: 'Redirect', url: 'https://redirect.example.com', event_types: ['link.clicked'] });
    await emit('link.clicked', bob.id, {}, null);
    await plugins.fanout(system);
    await plugins.deliver(system, { send: sender(req => req.url === 'https://redirect.example.com' ? 302 : 200) });
    const d = await row('SELECT * FROM webhook_deliveries WHERE endpoint_id=$1', [ep.id]);
    assert.equal(d.status, 'queued');
    assert.equal(d.last_error, 'Endpoint answered 302');
  });

  // ---------- GHL ----------
  const GHL_TOKEN = 'pit-' + crypto.randomBytes(12).toString('hex');
  const calls = [];
  let submissions = [], opportunities = [], contactsById = {}, failNext = 0;
  const ghlFetch = async (url, init) => {
    calls.push({ url: String(url), method: init.method, auth: init.headers.Authorization });
    if (failNext) { failNext--; return { ok: false, status: 500, json: async () => ({ token: GHL_TOKEN }) }; }
    const u = new URL(url);
    if (u.pathname === '/forms/submissions') {
      const page = Number(u.searchParams.get('page') || 1), limit = Number(u.searchParams.get('limit'));
      return { ok: true, status: 200, json: async () => ({ submissions: submissions.filter(s => s.formId === u.searchParams.get('formId')).slice((page - 1) * limit, page * limit) }) };
    }
    if (u.pathname.startsWith('/contacts/')) return { ok: true, status: 200, json: async () => ({ contact: contactsById[u.pathname.split('/')[2]] || {} }) };
    if (u.pathname === '/opportunities/search') return { ok: true, status: 200, json: async () => ({ opportunities }) };
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const opts = { fetch: ghlFetch, sleep: async () => {} };

  await t.test('ghl client: GET only, allowlisted paths, only get() exported', async () => {
    const c = ghl.client({ token: GHL_TOKEN }, opts);
    assert.deepEqual(Object.keys(c), ['get']);
    assert.ok(Object.isFrozen(c));
    for (const bad of ['/contacts/', '/contacts/abc/notes', '/opportunities', '/forms/submit', '//evil.test/forms/submissions', '/contacts/../users'])
      await assert.rejects(c.get(bad), /not allowed/, bad);
    await c.get('/forms/submissions', { locationId: 'loc', limit: 1 });
    await c.get('/contacts/abc');
    assert.ok(calls.every(x => x.method === 'GET'));
    assert.ok(calls.every(x => x.url.startsWith('https://services.leadconnectorhq.com/')));
  });

  await t.test('ghl sync: refuses until on and dated, imports once, links existing registrations, credits only real clicks', async () => {
    await platform.integrations.save(system, 'ghl', { token: GHL_TOKEN, location_id: 'loc1', form_ids: 'formA', pipeline_id: 'pipe1' });
    await assert.rejects(ghl.sync(system, opts), e => e.status === 409);
    await platform.integrations.toggle(system, 'ghl', true);
    await assert.rejects(ghl.sync(system, opts), e => e.status === 400);
    await assert.rejects(ghl.setStartDate(system, '2026-13-01'), e => e.status === 400);
    await ghl.setStartDate(system, '2026-11-01');
    // existing app registration for this email
    await store.register({ first_name: 'Rae', last_name: 'Reg', email: 'rae@example.test', phone: '0400000001', creator_code: '', utm: {} }, {}, p.ip('x'));
    const cid = token();
    await store.click(alice, cid, p.ip('y'), 'ua', {});
    submissions = [
      { id: 's1', formId: 'formA', email: 'rae@example.test', name: 'Rae Reg', createdAt: '2026-11-02T00:00:00Z', contactId: 'c1' },
      { id: 's2', formId: 'formA', email: 'clicker@example.test', name: 'Cal Clicker', createdAt: '2026-11-03T00:00:00Z', contactId: 'c2',
        others: { phone: '0400000002', eventData: { page: { url: `https://ghl.example.com/workshop?creator=${alice.code}&cid=${cid}` } } } },
      { id: 's3', formId: 'formA', email: 'noclick@example.test', name: 'Nora Noclick', createdAt: '2026-11-04T00:00:00Z',
        others: { eventData: { page: { url: `https://ghl.example.com/workshop?creator=${alice.code}` } } } },
      { id: 's4', formId: 'formA', email: '', name: 'No Email', createdAt: '2026-11-04T00:00:00Z' }
    ];
    contactsById = { c2: { attributionSource: { utmSource: 'instagram', url: 'https://ghl.example.com/workshop?email=x@y.z' }, lastAttributionSource: { utmSource: 'email' } } };
    opportunities = [{ id: 'o1', pipelineId: 'pipe1', pipelineStageId: 'st', status: 'won', monetaryValue: 6997, contact: { email: 'clicker@example.test' }, updatedAt: '2026-11-05T00:00:00Z' }];
    const before = { pay: await count('SELECT count(*) AS n FROM payments'), com: await count('SELECT count(*) AS n FROM commissions'), ev: await count('SELECT count(*) AS n FROM events') };
    const r1 = await ghl.sync(system, opts);
    assert.deepEqual({ linked: r1.linked, credited: r1.credited, review: r1.review, no_email: r1.no_email, opportunities: r1.opportunities }, { linked: 1, credited: 1, review: 1, no_email: 1, opportunities: 1 });
    assert.equal(await count("SELECT count(*) AS n FROM registrations WHERE email_hmac=$1", [p.email('rae@example.test')]), 1, 'no second registration');
    const credited = await row("SELECT * FROM registrations WHERE email_hmac=$1", [p.email('clicker@example.test')]);
    assert.equal(credited.creator_id, alice.id);
    assert.equal(credited.source, 'ghl_sync');
    const review = await row("SELECT * FROM registrations WHERE email_hmac=$1", [p.email('noclick@example.test')]);
    assert.equal(review.creator_id, null);
    assert.equal(review.needs_review, true);
    const k = await row('SELECT * FROM contacts WHERE id=$1', [credited.contact_id]);
    // GHL attributionSource and lastAttributionSource arrive as ghl touches; the stored objects are those touches in GHL shape.
    const [ft, lt] = [await row('SELECT * FROM touches WHERE id=$1', [k.first_touch_id]), await row('SELECT * FROM touches WHERE id=$1', [k.last_touch_id])];
    assert.equal(ft.kind, 'ghl'); assert.equal(lt.kind, 'ghl'); assert.notEqual(ft.id, lt.id);
    assert.deepEqual(k.attribution_source, require('../backend/lib/tracking').ghl(ft));
    assert.equal(k.attribution_source.utmSource, 'instagram'); assert.equal(k.attribution_source.url, 'https://ghl.example.com/workshop');
    assert.equal(k.attribution_source.medium, 'form'); assert.equal(k.attribution_source.sessionSource, 'Others');
    assert.equal(k.last_attribution_source.utmSource, 'email');
    assert.equal(k.email_consent_at, null, 'GHL import assumes no consent');
    assert.equal(await count('SELECT count(*) AS n FROM events') - before.ev, 2, 'two new registrations, nothing for the opportunity');
    assert.equal(await count('SELECT count(*) AS n FROM payments'), before.pay, 'won opportunity creates no payment');
    assert.equal(await count('SELECT count(*) AS n FROM commissions'), before.com);
    const o = await row("SELECT * FROM ghl_opportunities WHERE id='o1'");
    assert.equal(o.monetary_value_cents, '699700');
    assert.equal(o.contact_id, credited.contact_id);
    const r2 = await ghl.sync(system, opts);
    assert.equal(r2.seen, 4);
    assert.equal(r2.credited + r2.review + r2.linked + r2.uncredited, 0, 're-run imports nothing twice');
    assert.equal(await count('SELECT count(*) AS n FROM ghl_submissions'), 4);
    assert.equal((await ghl.state(pool)).synced_on.toISOString().slice(0, 10) >= '2026-12-01', true);
    assert.ok(calls.every(x => x.method === 'GET'));
  });

  await t.test('ghl: one run at a time; errors and the token never leak; test and schedule', async () => {
    const [a, b] = await Promise.all([ghl.sync(system, opts), ghl.sync(system2, opts)]);
    assert.ok(a.skipped || b.skipped || (a.seen === 4 && b.seen === 4));
    failNext = 1;
    await assert.rejects(ghl.sync(system, opts), e => e.safe === 'GHL answered 500' && !String(e.message).includes(GHL_TOKEN));
    const integ = (await platform.integrations.list(system)).find(i => i.id === 'ghl');
    assert.equal(integ.status, 'error');
    assert.equal(integ.fields.find(f => f.key === 'token').value, undefined);
    const dbText = JSON.stringify((await pool.query("SELECT * FROM admin_audit")).rows) + JSON.stringify((await pool.query('SELECT * FROM ghl_sync_state')).rows) +
      JSON.stringify((await pool.query('SELECT * FROM integrations')).rows) + JSON.stringify((await pool.query('SELECT * FROM jobs')).rows);
    assert.equal(dbText.includes(GHL_TOKEN), false);
    assert.equal(JSON.stringify(logs).includes(GHL_TOKEN), false);
    assert.deepEqual(await ghl.test(system, opts), { ok: true });
    assert.equal(calls.at(-1).url.includes('limit=1'), true);
    assert.equal(await ghl.schedule(system), null, 'no interval set means Sync now only');
    await platform.integrations.save(system, 'ghl', { token: '', location_id: 'loc1', form_ids: 'formA', pipeline_id: 'pipe1', sync_minutes: '30' });
    const now = new Date();
    assert.ok(await ghl.schedule(system, now));
    assert.equal(await ghl.schedule(system, now), null, 'same slot queues once');
    const jobs = await platform.jobs.run(system, { ghl_sync: ghl.jobHandler(opts) });
    assert.equal(jobs.done, 1, JSON.stringify([jobs, (await pool.query('SELECT status,last_error,run_at,now() FROM jobs')).rows]));
  });
});
