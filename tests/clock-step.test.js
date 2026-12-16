// A click already saved can be stamped later than a sign-up's "now" when the database's clock steps back. That must not quietly lose the creator's credit,
// and must not award it either. The step is made in this schema only, by shadowing clock_timestamp(): neither the system clock nor the product is touched.
const { test } = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto'), { Pool } = require('pg');
const { migrate } = require('../backend/lib/db'), { privacy } = require('../backend/lib/security'), { Store } = require('../backend/lib/store'), { cleanApplication } = require('../backend/lib/input');
const url = process.env.TEST_DATABASE_URL;
test('a sign-up whose clock stepped back behind its click', { skip: !url }, async t => {
  const schema = 'step_' + crypto.randomBytes(6).toString('hex'), root = new Pool({ connectionString: url, max: 1 }); await root.query(`CREATE SCHEMA ${schema}`);
  const plain = new Pool({ connectionString: url, options: `-c search_path=${schema}` }), pool = new Pool({ connectionString: url, options: `-c search_path=${schema},pg_catalog` });
  t.after(async () => { await plain.end(); await pool.end(); await root.query(`DROP SCHEMA ${schema} CASCADE`); await root.end(); });
  await migrate(plain); await plain.query('CREATE TABLE step(ms numeric NOT NULL)'); await plain.query('INSERT INTO step VALUES(0)');
  await plain.query(`CREATE FUNCTION ${schema}.clock_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE AS $$ SELECT pg_catalog.clock_timestamp()+(SELECT ms FROM ${schema}.step)*interval '1 millisecond' $$`);
  const env = { DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'master-page-key-'.repeat(3), PUBLIC_URL: 'http://localhost' }, p = privacy(env), store = new Store(pool, p, env), row = async (q, v) => (await pool.query(q, v)).rows[0];
  const creator = async k => (await store.approve((await store.apply(cleanApplication({ first_name: k, last_name: 'Creator', email: `${k}@example.test`, phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/${k}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const ann = await creator('ann'), bo = await creator('bo'), names = { [ann.id]: 'Ann', [bo.id]: 'Bo' }; let n = 0;
  // clicks: whose links that browser opened, oldest first. names: the creator its cookie (or page) names. Returns who got it, whether the owner is asked, and the times the product read.
  const go = async ({ clicks = [bo], named = bo, ms = 0, move = null, page = false, wait = 0 }) => {
    const cid = crypto.randomBytes(32).toString('base64url'), email = `s${++n}@example.test`; for (const c of clicks) await store.click({ id: c.id }, cid, 'ip' + cid + c.id, 'Chrome', {});
    if (move) await pool.query('UPDATE clicks SET ts=ts+$2::interval WHERE cookie_id=$1', [cid, move]); if (wait) await new Promise(r => setTimeout(r, wait));
    const asked = []; const spy = new Store({ query: (...a) => pool.query(...a), connect: async () => { const c = await pool.connect(); return { query: async (q, v) => { const r = await c.query(q, v); if (/clock_timestamp\(\) t/.test(q)) asked.push(r.rows[0].cutoff); return r; }, release: e => c.release(e) }; } }, p, env);
    await pool.query('UPDATE step SET ms=$1', [ms]); const r = await spy.register({ first_name: 'S', last_name: 'B', email, phone: '0400000000', consent: true }, page ? { form_cid: cid, form_ref: named.code } : { ca_cid: cid, ca_ref: named.code }, 'ip' + cid); await pool.query('UPDATE step SET ms=0');
    const g = await row('SELECT * FROM registrations WHERE id=$1', [r.id]), late = (await row('SELECT max(ts)>$2::timestamptz AS v FROM clicks WHERE cookie_id=$1', [cid, asked[0]])).v;
    return { id: r.id, late, said: `${names[g.creator_id] || 'nobody'}${g.needs_review ? `, ask about ${names[g.suggested_creator_id]}` : ''}`, flags: g.flags, audit: (await row("SELECT detail FROM admin_audit WHERE action='sign-up clicks disagree' AND target=$1", [String(r.id)]))?.detail, read: asked.length };
  };
  const ASK = 'nobody, ask about Bo';
  for (const [what, o, said, late, flags] of [
    ['no step, cookie and click agree', {}, 'Bo', false, []],
    ['no step, the page names the click', { page: true }, 'Bo', false, []],
    ['no step, the cookie names another creator', { named: ann }, ASK, false, ['click_unclear']],
    ['no step, two creators clicked, the cookie names the last', { clicks: [ann, bo] }, 'Bo', false, []],
    ['a step back, cookie and click agree', { ms: -2000 }, ASK, true, ['click_unclear']],
    ['a step back, the page names the click', { ms: -2000, page: true }, ASK, true, ['click_unclear']],
    ['a step back, the cookie names another creator', { ms: -2000, named: ann }, ASK, true, ['click_unclear']],
    ['a step back, two creators clicked', { ms: -2000, clicks: [ann, bo] }, ASK, true, ['click_unclear']],
    ['a step back shorter than the time since the click', { ms: -5, wait: 60 }, 'Bo', false, []],
    ['a step forward', { ms: 2000 }, 'Bo', false, []],
    ['a click stamped a day ahead', { move: '1 day' }, ASK, true, ['click_unclear']],
    ['a click past the window', { move: '-400 days' }, 'nobody', false, []],
    ['no click at all', { clicks: [] }, 'nobody', null, []] ])
    await t.test(`${what}: ${said}`, async () => { const r = await go(o); assert.equal(r.read, 1, 'the sign-up read the clock once, through the shadow'); assert.equal(r.late, late, 'the click is stamped after that time, or not'); assert.equal(r.said, said); assert.deepEqual(r.flags, flags); if (late) assert.match(r.audit, /stamped after the sign-up itself/); });
  await t.test('the owner finds it, gives it to the creator, and both steps are in the audit log', async () => {
    const r = await go({ ms: -2000 }); assert.equal((await row('SELECT count(*)::int AS n FROM registrations WHERE id=$1 AND needs_review AND creator_id IS NULL', [r.id])).n, 1);
    await store.attribute(r.id); const g = await row('SELECT creator_id,needs_review FROM registrations WHERE id=$1', [r.id]); assert.deepEqual([names[g.creator_id], g.needs_review], ['Bo', false]);
    assert.deepEqual((await pool.query('SELECT action FROM admin_audit WHERE target=$1 ORDER BY id', [String(r.id)])).rows.map(x => x.action).filter(a => /sign-up/.test(a)), ['sign-up clicks disagree', 'sign-up credited']);
  });
});
