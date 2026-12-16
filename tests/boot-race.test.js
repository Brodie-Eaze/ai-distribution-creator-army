// Two servers on one database: a deploy starts the new one while the old one keeps refreshing every 30 seconds.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const url = process.env.TEST_DATABASE_URL, LOCK = 724196318;

test('two servers starting on one database', { skip: !url && 'needs TEST_DATABASE_URL' }, async t => {
  // Its own database: the lock is per database, so nothing else running here can take part.
  const name = 'boot_' + crypto.randomBytes(6).toString('hex'), root = new Pool({ connectionString: url, max: 1 }), at = new URL(url); at.pathname = '/' + name;
  await root.query(`CREATE DATABASE ${name}`); const open = [];
  t.after(async () => { for (const p of open) await p.end().catch(() => {}); await root.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`); await root.end(); });
  const { migrate, poolConfig, once } = require('../backend/lib/db'), { privacy } = require('../backend/lib/security'), { upgradePrivacy, upgradeReviewFixes } = require('../backend/lib/upgrade'), backfillContacts = require('../backend/lib/platform').contacts.backfill;
  const env = { DATABASE_URL: String(at), DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'k'.repeat(48), ADMIN_PASSWORD: 'x'.repeat(12), PUBLIC_URL: 'http://localhost' }, p = privacy(env);
  const server = () => { const x = new Pool(poolConfig(env)); x.on('error', () => {}); x.on('connect', c => c.on('error', () => {})); // both as runtime does, proved by the process test below. The database is dropped at the end while connections may still be closing.
    open.push(x); return x; }, steps = pool => ({ privacy: () => upgradePrivacy(pool, p, env), contacts: () => backfillContacts({ pool, privacy: p, env }) });
  const a = server(), b = server(); await migrate(a); await upgradePrivacy(a, p, env); await upgradeReviewFixes(a, p); await backfillContacts({ pool: a, privacy: p, env });
  const waiting = async () => { for (let i = 0; i < 200; i++) { if ((await a.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND pid<>pg_backend_pid() AND (wait_event='advisory' OR query LIKE '%pg_try_advisory_xact_lock%')")).rows.length) return; await new Promise(r => setTimeout(r, 10)); } };
  const building = async work => { const h = await a.connect(); try { await h.query('SELECT pg_advisory_lock($1)', [LOCK]); return await work(h); } finally { await h.query('SELECT pg_advisory_unlock($1)', [LOCK]); h.release(); } };
  const index = async h => { await h.query('CREATE INDEX CONCURRENTLY boot_race ON clicks(ts)'); await h.query('DROP INDEX boot_race'); };

  for (const [step, marker] of [['privacy', 'privacy-v2'], ['contacts', 'contacts-v1']]) {
    await t.test(`${step}: the old server's 30 second refresh neither waits for a migration nor deadlocks with it`, async () => {
      await building(async h => { const began = Date.now(); let error; const refresh = steps(b)[step]().catch(e => { error = e; }); await Promise.race([refresh, waiting()]); const made = await index(h).catch(e => e); await Promise.race([refresh, new Promise(r => setTimeout(r, 4000))]);
        assert.equal(made, undefined, 'the migration failed'); assert.equal(error, undefined, 'the running server failed'); assert.ok(Date.now() - began < 3000, 'the running server waited'); });
    });
    await t.test(`${step}: with its work still to do it waits its turn, then does it once`, async () => {
      await a.query('DELETE FROM schema_migrations WHERE name=$1', [marker]); let error, both;
      await building(async h => { both = [steps(b)[step](), steps(server())[step]()].map(x => x.catch(e => { error = e; })); await waiting(); const made = await index(h).catch(e => e); assert.equal(made, undefined, 'the migration failed'); assert.equal((await a.query('SELECT 1 FROM schema_migrations WHERE name=$1', [marker])).rows.length, 0, 'not while another holds the lock'); });
      await Promise.all(both); assert.equal(error, undefined, 'the waiting server failed'); assert.equal((await a.query('SELECT 1 FROM schema_migrations WHERE name=$1', [marker])).rows.length, 1);
    });
  }
  await t.test('a step that fails leaves no marker and no lock, and the other server then does it, once', async () => {
    const ran = []; await a.query('CREATE TABLE boot_step(n int)');
    const work = (who, fail) => async db => { ran.push(who); await db.query('INSERT INTO boot_step VALUES(1)'); await new Promise(r => setTimeout(r, 150)); if (fail) throw new Error('stopped halfway'); };
    const first = once(a, 'step-x', LOCK, work('a', true)); while (!ran.length) await new Promise(r => setTimeout(r, 5)); const second = once(b, 'step-x', LOCK, work('b')); await assert.rejects(first, /stopped halfway/); await second;
    await Promise.all([once(a, 'step-x', LOCK, work('a')), once(b, 'step-x', LOCK, work('b'))]); assert.deepEqual(ran, ['a', 'b']); assert.equal((await a.query('SELECT 1 FROM boot_step')).rows.length, 1);
    assert.equal((await a.query("SELECT 1 FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")).rows.length, 0);
  });
  await t.test('only an explicit yes is the lock: no row, no value or a wrong type stops with an error, no does nothing, yes does it once', async () => {
    // The real database answers; only its answer about the lock is replaced, so a lock it really gave must be given back too.
    const saying = result => ({ query: (...q) => b.query(...q), async connect() { const c = await b.connect(); return new Proxy(c, { get: (o, k) => k === 'query' ? async (...q) => { const r = await o.query(...q); return /pg_try_advisory/.test(String(q[0].text || q[0])) ? result : r; } : typeof o[k] === 'function' ? o[k].bind(o) : o[k] }); } });
    const held = async () => { for (let i = 0; i < 50; i++) { if (!(await a.query("SELECT 1 FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")).rows.length) return 0; await new Promise(r => setTimeout(r, 10)); } return 1; };
    const fs = require('node:fs'), folder = fs.mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'boot-')); t.after(() => fs.rmSync(folder, { recursive: true, force: true })); fs.writeFileSync(folder + '/900-probe.sql', 'CREATE TABLE boot_probe(n int);');
    let ran = 0; const marks = async () => [ran, (await a.query("SELECT 1 FROM schema_migrations WHERE name IN ('step-z','900-probe.sql')")).rows.length, (await a.query("SELECT to_regclass('boot_probe') IS NOT NULL AS ok")).rows[0].ok, await held()];
    for (const [label, result] of [['no row', { rows: [] }], ['no rows at all', {}], ['no value', { rows: [{}] }], ['null', { rows: [{ ok: null }] }], ['a string', { rows: [{ ok: 't' }] }], ['a number', { rows: [{ ok: 1 }] }]]) {
      await assert.rejects(once(saying(result), 'step-z', LOCK, async () => { ran++; }), e => e.code === 'BOOT_LOCK', label); await assert.rejects(migrate(saying(result), folder), e => e.code === 'BOOT_LOCK', label); assert.deepEqual(await marks(), [0, 0, false, 0], label);
    }
    await assert.rejects(once(saying({ rows: [{ ok: false }] }), 'step-z', LOCK, async () => { ran++; }, 250), e => e.code === 'BOOT_LOCK'); assert.deepEqual(await marks(), [0, 0, false, 0], 'refused');
    let now = 0, most = 0; const four = [a, b, server(), server()]; await Promise.all(four.map(x => once(x, 'step-z', LOCK, async () => { ran++; most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 120)); now--; }))); await Promise.all(four.map(x => migrate(x, folder))); assert.deepEqual([...await marks(), most], [1, 2, true, 0, 1], 'given');
  });
  await t.test('the wait is bounded, and a connection lost halfway leaves no work, no marker and no lock', async () => {
    const add = db => db.query('INSERT INTO boot_step VALUES(2)'), count = async () => (await a.query('SELECT 1 FROM boot_step WHERE n=2')).rows.length, marked = async () => (await a.query("SELECT 1 FROM schema_migrations WHERE name='step-y'")).rows.length;
    await building(async () => { const began = Date.now(); await assert.rejects(once(b, 'step-y', LOCK, add, 300), e => e.code === 'BOOT_LOCK'); assert.ok(Date.now() - began < 2000); }); assert.deepEqual([await count(), await marked()], [0, 0]);
    b.on('error', () => {}); await assert.rejects(once(b, 'step-y', LOCK, async db => { await add(db); const { pid } = (await db.query('SELECT pg_backend_pid() AS pid')).rows[0]; await a.query('SELECT pg_terminate_backend($1)', [pid]); await add(db); }));
    assert.deepEqual([await count(), await marked()], [0, 0]); await once(b, 'step-y', LOCK, add); await once(a, 'step-y', LOCK, add); assert.deepEqual([await count(), await marked()], [1, 1], 'the same pool recovers and does it once');
  });
  for (const when of ['between two queries', 'during a query']) await t.test(`a real server process whose connection is cut ${when}: it lives, the work rolls back, the client is thrown away, a retry does it, and it exits by itself`, async () => {
    const step = when.startsWith('during') ? 'lost-2' : 'lost-1'; await a.query('CREATE TABLE IF NOT EXISTS boot_lost(step text)');
    const child = require('node:child_process').spawn(process.execPath, ['-e', `
      const { createServer } = require('./backend/server'), { once, LOCK } = require('./backend/lib/db'), say = o => console.log(JSON.stringify(o));
      (async () => { const srv = await createServer({ log: l => say({ log: l }) }); await new Promise(r => srv.listen(0, '127.0.0.1', r)); await srv.system.initial; const pool = srv.system.pool, health = async () => (await fetch('http://127.0.0.1:' + srv.address().port + '/healthz')).status;
        const before = await health(); let broken; const work = cut => async db => { await db.query("INSERT INTO boot_lost VALUES('${step}')"); if (!cut) return; broken = db; say({ pid: (await db.query('SELECT pg_backend_pid() AS p')).rows[0].p }); ${step === 'lost-2' ? "await db.query('SELECT pg_sleep(4)')" : 'await new Promise(r => setTimeout(r, 400))'}; };
        const error = await once(pool, '${step}', LOCK, work(true)).then(() => null, e => e.code || e.message);
        const kept = pool._clients.includes(broken); await once(pool, '${step}', LOCK, work(false)); await srv.system.refresh();
        say({ before, error, kept, after: await health() }); await new Promise(r => srv.close(r)); await srv.system.close(); say({ closed: true, left: pool.totalCount }); })();`], { cwd: require('node:path').join(__dirname, '..'), env: { ...process.env, ...env } });
    let out = '', err = ''; const seen = []; child.stderr.on('data', d => { err += d; });
    child.stdout.on('data', d => { out += d; const lines = out.split('\n'); out = lines.pop(); for (const l of lines) { const o = JSON.parse(l); seen.push(o); if (o.pid) setTimeout(async () => { await a.query('SELECT pg_terminate_backend($1)', [o.pid]); seen.rows = (await a.query('SELECT 1 FROM boot_lost WHERE step=$1', [step])).rows.length; }, 100); } });
    const [code, signal] = await new Promise(r => { const limit = setTimeout(() => child.kill('SIGKILL'), 20000); child.on('close', (...x) => { clearTimeout(limit); r(x); }); });
    const result = seen.find(o => 'error' in o), end = seen.find(o => o.closed); assert.deepEqual([code, signal, err], [0, null, ''], JSON.stringify(seen)); assert.ok(result.error, 'the cut work must be reported as failed'); assert.deepEqual([result.before, result.kept, result.after, end.left], [200, false, 200, 0]);
    assert.equal(seen.rows, 0, 'nothing of the cut work was saved'); assert.equal((await a.query('SELECT 1 FROM boot_lost WHERE step=$1', [step])).rows.length, 1, 'the retry did it once'); assert.equal((await a.query('SELECT 1 FROM schema_migrations WHERE name=$1', [step])).rows.length, 1);
    assert.equal((await a.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND application_name='creator-army' AND pid=ANY($1)", [seen.filter(o => o.pid).map(o => o.pid)])).rows.length, 0); t.diagnostic(`${when}: ${JSON.stringify(result)}`);
  });
  await t.test('a real server with no database answers pages, recovers on its 30 second retry, and does the same after a migration that fails', async () => {
    const { createServer } = require('../backend/server'), gone = name + '_late', late = new URL(String(at)); late.pathname = '/' + gone; const timers = [], real = setInterval;
    global.setInterval = (fn, ms) => { timers.push({ fn, ms }); return { unref() {} }; }; let srv; const logs = []; t.after(() => root.query(`DROP DATABASE IF EXISTS ${gone} WITH (FORCE)`).catch(() => {}));
    try { srv = await createServer({ env: { ...env, DATABASE_URL: String(late) }, log: l => logs.push(l) }); } finally { global.setInterval = real; }
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${srv.address().port}`, get = async path => (await fetch(base + path)).status, retry = () => timers.find(x => x.ms === 30000).fn();
    try {
      await srv.system.initial; assert.equal(srv.system.ready, false); assert.deepEqual([await get('/'), await get('/admin'), await get('/healthz')], [200, 503, 503]); await retry(); assert.equal(srv.system.ready, false); const said = logs.filter(l => l.startsWith('system:')); assert.equal(said.length, 1, 'said once: ' + logs.join(' | ')); assert.match(said[0], /3D000/);
      // The database is there now, but something in it stops the first migration.
      await root.query(`CREATE DATABASE ${gone}`); const x = new Pool({ connectionString: String(late), max: 1 }); x.on('error', () => {}); await x.query('CREATE VIEW applications AS SELECT 1 AS n');
      await retry(); assert.equal(srv.system.ready, false); assert.equal(await get('/'), 200); assert.equal((await x.query('SELECT 1 FROM schema_migrations')).rows.length, 0, 'nothing half applied is marked'); assert.equal((await x.query("SELECT 1 FROM pg_locks WHERE locktype='advisory' AND database=(SELECT oid FROM pg_database WHERE datname=current_database())")).rows.length, 0);
      await x.query('DROP VIEW applications'); await x.end(); await retry(); assert.equal(srv.system.ready, true, logs.join(' | ')); assert.equal(await get('/admin'), 200); assert.ok(logs.every(l => !l.includes('ci:ci')));
      // The database can also go while a closing server's connections are still saying goodbye. That must not stop the process.
      const last = [...srv.system.pool._clients]; assert.ok(last.length); await srv.system.close(); for (const c of last) assert.doesNotThrow(() => c.emit('error', new Error('terminating connection')));
    } finally { await new Promise(r => srv.close(r)); await srv.system.close(); await root.query(`DROP DATABASE IF EXISTS ${gone} WITH (FORCE)`); }
  });
  await t.test('four real servers starting at once on an empty database all become ready', async () => {
    const { runtime } = require('../backend/lib/runtime'), logs = []; await a.query('DROP SCHEMA public CASCADE'); await a.query('CREATE SCHEMA public');
    const all = Array.from({ length: 4 }, () => runtime(server(), { ...env }, l => logs.push(l))); await Promise.all(all.map(r => r.initial)); const ready = all.map(r => r.ready);
    for (const r of all) await r.close?.(); assert.deepEqual([ready, logs.filter(l => /failed|missing/.test(l))], [[true, true, true, true], []]);
  });
});
