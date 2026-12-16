// Workshop link templates.
// The HTTP route GET /w/:t/:code, trackClick, HEAD and the money compare (27 cookies, 30, 34, 37) land with the server.js wiring.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const cv = require('../backend/lib/custom-values');
const lt = require('../backend/lib/link-templates');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

test('link templates', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-lt-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), PUBLIC_URL: 'https://army.test' };
  const base = env.PUBLIC_URL, p = privacy(env), store = new Store(pool, p);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const lastAudit = async () => row('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 1');
  const rejects = (promise, status, re) => assert.rejects(promise, e => e.status === status && (!re || re.test(e.publicMessage || '')));
  let n = 0;
  const approve = async (first = 'Pat') => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Partner', email: `lt${++n}@example.test`,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/ltp${n}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const go = async (template, creator, opts = {}) => lt.resolve(pool, await lt.get(pool, template.id), creator, { base, ...opts });
  const qs = url => Object.fromEntries(new URL(url).searchParams);
  // creator= is the link name, the same one /c sends.
  const name = c => require('../backend/lib/links').publicSlug(pool, c);
  const rev = async (sql, id) => (await row(sql.replace('$REV', cv.REV), [id])).rev;

  const typeA = await cv.workshopTypes.save(pool, { name: 'Partner Workshop', slug: 'partner' });
  const typeB = await cv.workshopTypes.save(pool, { name: 'Clinic Workshop', slug: 'clinic' });
  const when = await cv.save(pool, { name: 'When', value: 'Tuesday 7pm', workshop_type_id: typeA.id });
  await cv.save(pool, { name: 'When', value: 'Thursday 6pm', workshop_type_id: typeB.id });
  const camp = await cv.save(pool, { name: 'Campaign', value: 'dec-week-2' });
  const pat = await approve('Pat');

  await t.test('26 and 27 a template works for every partner at once; order is utm, template, override, then creator and cid', async () => {
    const tpl = await lt.save(pool, { name: 'Partner workshop', slug: 'pw', workshop_type_id: typeA.id, destination: 'url', destination_url: 'https://outside.test/workshop?x=1',
      params: [{ key: 'utm_source', value: 'partner' }, { key: 'utm_campaign', value: '{{custom_values.campaign}}' }, { key: 'when', value: '{{custom_values.when}}' },
        { key: 'ref', value: '{{partner.code}}' }, { key: 'blank', value: '{{custom_values.title | ""}}x' }] });
    assert.equal(tpl.affected_links, 1);
    const sam = await approve('Sam'); // approved after the template exists: link works with no generation step
    for (const c of [pat, sam]) {
      const r = await go(tpl, c, { incoming: { utm_source: 'tiktok', utm_content: 'reel', evil: 'x', creator: 'someone-else' }, clickId: 77 });
      const q = qs(r.url);
      assert.equal(new URL(r.url).origin + new URL(r.url).pathname, 'https://outside.test/workshop');
      assert.deepEqual({ x: q.x, utm_source: q.utm_source, utm_content: q.utm_content, utm_campaign: q.utm_campaign, when: q.when, ref: q.ref, creator: q.creator, cid: q.cid },
        { x: '1', utm_source: 'partner', utm_content: 'reel', utm_campaign: 'dec-week-2', when: 'Tuesday 7pm', ref: c.code, creator: await name(c), cid: '77' });
      assert.equal(q.evil, undefined);
      assert.deepEqual([...new URL(r.url).searchParams.keys()].slice(-2), ['creator', 'cid']);
    }
    await lt.override(pool, tpl.id, sam.id, { params: [{ key: 'utm_source', value: 'sam-special' }, { key: 'extra', value: 'yes' }] });
    const q = qs((await go(tpl, sam, { clickId: 1 })).url);
    assert.equal(q.utm_source, 'sam-special'); assert.equal(q.extra, 'yes'); assert.equal(q.creator, await name(sam));
    for (const key of ['creator', 'cid']) {
      await rejects(lt.save(pool, { name: 'Bad', slug: 'bad', workshop_type_id: typeA.id, destination: 'app', params: [{ key, value: 'x' }] }), 400);
      await rejects(lt.override(pool, tpl.id, sam.id, { params: [{ key, value: 'x' }] }), 400);
    }
    await rejects(lt.save(pool, { name: 'Bad', slug: 'bad', workshop_type_id: typeA.id, destination: 'app', params: [{ key: 'u', value: '{{custom_values.nope}}' }] }), 400, /nope/);
    await rejects(lt.save(pool, { name: 'Bad', slug: 'bad', workshop_type_id: typeA.id, destination: 'app', params: [{ key: 'k', value: 'sk_live_abcdefghijklmnop' }] }), 400);
    await rejects(lt.save(pool, { name: 'Bad', slug: 'bad', workshop_type_id: typeA.id, destination: 'url', destination_url: 'https://x.test/{{custom_values.when}}' }), 400);
    await rejects(lt.save(pool, { name: 'Bad', slug: 'pw', workshop_type_id: typeA.id, destination: 'app' }), 400, /taken/);
    assert.equal(await count('SELECT count(*) AS n FROM clicks'), 0, 'resolving never logs clicks; the route does');
  });

  await t.test('11 and 8 values are encoded once, missing values omit the param', async () => {
    const v = await cv.save(pool, { name: 'Tricky', value: 'a&b=c d' });
    const tpl = await lt.save(pool, { name: 'Tricky', slug: 'tricky', workshop_type_id: typeA.id, destination: 'app',
      params: [{ key: 'p', value: '{{custom_values.tricky}}' }, { key: 'gone', value: '{{custom_values.tricky}}' }] });
    let r = await go(tpl, pat);
    assert.deepEqual(new URL(r.url).searchParams.getAll('p'), ['a&b=c d']);
    assert.equal(new URL(r.url).pathname, '/w'); assert.equal(qs(r.url).type, 'partner');
    await cv.save(pool, { id: v.id, name: 'Tricky', value: '' }, { rev: await rev('SELECT $REV FROM custom_values WHERE id=$1', v.id) });
    r = await go(tpl, pat);
    assert.equal(qs(r.url).p, undefined); assert.deepEqual(r.omitted, ['p', 'gone']);
    await lt.archive(pool, tpl.id, { rev: await rev('SELECT $REV FROM link_templates WHERE id=$1', tpl.id) });
  });

  await t.test('28 editing a value changes every partner link on the next click, no link row touched', async () => {
    const tpl = await lt.get(pool, (await row("SELECT id FROM link_templates WHERE slug='pw'")).id);
    const tplRev = tpl.rev;
    const preview = await lt.preview(pool, { entity: 'custom_value', id: when.id, value: 'Wednesday 8pm' }, { base });
    assert.equal(preview.count, 2); assert.equal(preview.samples.length, 2);
    assert.match(preview.samples[0].after, /when=Wednesday\+8pm/); assert.match(preview.samples[0].before, /when=Tuesday\+7pm/);
    assert.ok(preview.usages.some(u => u.kind === 'link template' && u.name === 'Partner workshop'), 'preview lists what references the value');
    assert.deepEqual(preview.problems, [], 'the existing "no upcoming session" problem is not caused by this change');
    const saved = await cv.save(pool, { id: when.id, name: 'When', value: 'Wednesday 8pm' }, { rev: preview.rev });
    assert.equal(saved.affected_links, 2);
    assert.equal(qs((await go(tpl, pat)).url).when, 'Wednesday 8pm');
    assert.equal((await lt.get(pool, tpl.id)).rev, tplRev);
    await rejects(cv.save(pool, { id: when.id, name: 'When', value: 'again' }, { rev: preview.rev }), 409);
    await cv.save(pool, { id: camp.id, name: 'Campaign', value: 'dec-week-3' }, { rev: await rev('SELECT $REV FROM custom_values WHERE id=$1', camp.id) });
    assert.equal(qs((await go(tpl, pat)).url).utm_campaign, 'dec-week-3');
  });

  await t.test('29 reassign: preview count excludes disabled overrides, links follow the new type, path unchanged', async () => {
    const tpl = await lt.get(pool, (await row("SELECT id FROM link_templates WHERE slug='pw'")).id);
    const extra = await approve('Dee');
    await lt.override(pool, tpl.id, extra.id, { disabled: 'on' });
    const active = await count("SELECT count(*) AS n FROM creators WHERE status='active'");
    const preview = await lt.preview(pool, { entity: 'link_template', id: tpl.id, workshop_type_id: typeB.id }, { base });
    assert.equal(preview.count, active - 1);
    await rejects(lt.reassign(pool, tpl.id, typeB.id, 'stale'), 409);
    const r = await lt.reassign(pool, tpl.id, typeB.id, preview.rev);
    assert.equal(r.affected_links, active - 1);
    assert.equal(qs((await go(tpl, pat)).url).when, 'Thursday 6pm');
    assert.equal(lt.linkUrl(base, tpl.slug, pat.code), `https://army.test/w/pw/${pat.code}`);
    const ch = await row("SELECT * FROM config_changes WHERE entity='link_template' ORDER BY id DESC LIMIT 1");
    assert.equal(ch.before.workshop_type_id, String(typeA.id)); assert.equal(ch.after.workshop_type_id, String(typeB.id));
    assert.equal((await lastAudit()).action, 'link template reassign');
    await rejects(cv.workshopTypes.archive(pool, typeB.id, { rev: await rev('SELECT $REV FROM workshop_types WHERE id=$1', typeB.id) }), 409, /Reassign/);
  });

  await t.test('31 archived template and disabled override land on the type app page with credit params', async () => {
    const tpl = await lt.get(pool, (await row("SELECT id FROM link_templates WHERE slug='pw'")).id);
    const dee = await row("SELECT c.id, c.code FROM creators c JOIN link_overrides o ON o.creator_id=c.id WHERE o.disabled");
    const r = await go(tpl, dee, { clickId: 5 });
    assert.equal(r.off, true);
    assert.deepEqual(qs(r.url), { type: 'clinic', creator: await name(dee), cid: '5' });
    const archived = await lt.get(pool, (await row("SELECT id FROM link_templates WHERE slug='tricky'")).id);
    assert.equal(new URL((await go(archived, pat, { clickId: 6 })).url).pathname, '/w');
    assert.equal(await lt.bySlug(pool, 'NOT A SLUG'), null);
  });

  await t.test('32 over-length URL falls back to tracking only and regenerate reports it', async () => {
    await cv.save(pool, { name: 'Long copy', value: 'y'.repeat(480) });
    const params = Array.from({ length: 5 }, (_, i) => ({ key: `l${i}`, value: '{{custom_values.long_copy}}' }));
    const tpl = await lt.save(pool, { name: 'Long', slug: 'long', workshop_type_id: typeA.id, destination: 'app', params });
    const r = await go(tpl, pat, { incoming: { utm_source: 'tiktok' }, clickId: 9 });
    assert.equal(r.truncated, true);
    assert.deepEqual(qs(r.url), { type: 'partner', utm_source: 'tiktok', creator: await name(pat), cid: '9' });
    const problems = await lt.regenerate(pool, [tpl.id]);
    assert.ok(problems.some(x => x.template === 'long' && /over length/.test(x.problem)));
    await lt.archive(pool, tpl.id, { rev: await rev('SELECT $REV FROM link_templates WHERE id=$1', tpl.id) });
  });

  await t.test('33 regenerate logs no clicks and reports missing values, archived types, no session', async () => {
    const type = await cv.workshopTypes.save(pool, { name: 'Soon Gone', slug: 'soon-gone' });
    const v = await cv.save(pool, { name: 'Host', value: 'Kim', workshop_type_id: type.id });
    const tpl = await lt.save(pool, { name: 'Gone', slug: 'gone', workshop_type_id: type.id, destination: 'app', params: [{ key: 'host', value: '{{custom_values.host}}' }] });
    await cv.save(pool, { id: v.id, name: 'Host', value: '' }, { rev: await rev('SELECT $REV FROM custom_values WHERE id=$1', v.id) });
    await pool.query("UPDATE workshop_types SET status='archived' WHERE id=$1", [type.id]); // archive() refuses while templates point here; force it to test the report
    cv.invalidate(pool);
    const clicks = await count('SELECT count(*) AS n FROM clicks');
    const problems = await lt.regenerate(pool);
    assert.equal(await count('SELECT count(*) AS n FROM clicks'), clicks);
    const mine = problems.filter(x => x.template === 'gone').map(x => x.problem).sort();
    assert.deepEqual(mine, ['missing value', 'no upcoming session', 'workshop type archived']);
    assert.ok((await row('SELECT checked_at FROM link_templates WHERE id=$1', [tpl.id])).checked_at);
    assert.equal((await lastAudit()).action, 'link templates regenerate');
    await lt.archive(pool, tpl.id, { rev: await rev('SELECT $REV FROM link_templates WHERE id=$1', tpl.id) });
  });

  await t.test('35 partner hub rows: own links only, never params or overrides', async () => {
    const rows = await lt.partnerLinks(pool, pat.id, { base });
    assert.deepEqual(rows.map(r => r.template), ['Partner workshop']);
    assert.equal(rows[0].url, `https://army.test/w/pw/${await require('../backend/lib/links').publicSlug(pool, pat)}`, 'the link name, not the old code');
    assert.equal(rows[0].workshop_type, 'Clinic Workshop');
    assert.doesNotMatch(JSON.stringify(rows), /Thursday|sam-special|dec-week|params|override/);
    assert.deepEqual(await lt.partnerLinks(pool, 999999, { base }), []);
  });

  await t.test('36 CSV export is audited and guards formula cells', async () => {
    await approve('=HYPERLINK("x")');
    const csv = await lt.exportCsv(pool, p, null, { base });
    const lines = csv.trim().split('\n');
    assert.equal(lines[0], 'partner_code,partner_name,template,link');
    assert.equal(lines.length - 1, await count("SELECT count(*) AS n FROM creators WHERE status='active'"));
    assert.ok(lines.some(l => l.includes(`"'=HYPERLINK(""x"") Partner"`)));
    assert.equal((await lastAudit()).action, 'link templates export');
  });

  await t.test('list shows counts per template', async () => {
    const list = await lt.list(pool);
    const pw = list.find(x => x.slug === 'pw');
    assert.equal(pw.workshop_type, 'Clinic Workshop'); assert.equal(pw.param_count, 5); assert.equal(pw.clicks_30d, 0);
    assert.equal(list.find(x => x.slug === 'tricky').partner_links, 0);
  });
  await t.test('destination URLs with credentials are refused', async () => {
    await rejects(lt.save(pool, { name: 'Leak', slug: 'leak', workshop_type_id: typeA.id, destination: 'url', destination_url: 'https://zoom.test/j/1?access_token=eyJhbGciOiJI.eyJzdWIiOiIx.c2lnbmF0dXJl' }), 400);
    await rejects(lt.save(pool, { name: 'Leak', slug: 'leak', workshop_type_id: typeA.id, destination: 'url', destination_url: 'https://hooks.test/x?api_key=abc' }), 400);
    await rejects(lt.save(pool, { name: 'Leak', slug: 'leak', workshop_type_id: typeA.id, destination: 'url', destination_url: 'https://hooks.test/x?client_secret' }), 400, /client_secret/);
  });

  await t.test('mistyped merge tags are refused at save', () => {
    for (const value of ['{{custom_values.Workshop_Date}}', "{{custom_values.when | 'x'}}", '{{custom_values.my-key}}', '{{ custom_values.when }} and {{oops}}'])
      assert.throws(() => lt.cleanParams([{ key: 'p', value }]), e => e.status === 400 && /unrecognised merge tag/.test(e.publicMessage), value);
    assert.deepEqual(lt.cleanParams([{ key: 'p', value: '{{custom_values.when | "soon"}}' }]), [{ key: 'p', value: '{{custom_values.when | "soon"}}' }]);
  });

  await t.test('reassign checks per-partner override params against the new type', async () => {
    const venue = await cv.save(pool, { name: 'Venue', value: 'Hall', workshop_type_id: typeA.id });
    const tpl = await lt.save(pool, { name: 'Venue link', slug: 'venue-link', workshop_type_id: typeA.id, destination: 'app' });
    await lt.override(pool, tpl.id, pat.id, { params: [{ key: 'venue', value: '{{custom_values.venue}}' }] });
    const preview = await lt.preview(pool, { entity: 'link_template', id: tpl.id, workshop_type_id: typeB.id }, { base });
    await rejects(lt.reassign(pool, tpl.id, typeB.id, preview.rev), 400, new RegExp(`Partner ${pat.code} override: Unknown merge field custom_values\\.venue`));
    assert.equal((await lt.get(pool, tpl.id)).workshop_type_id, String(typeA.id));
    assert.ok(venue.id);
  });

  await t.test('session assignment and locale changes count affected partner links; archive needs a rev and logs its count', async () => {
    const type = await cv.workshopTypes.save(pool, { name: 'Dated', slug: 'dated' });
    const tpl = await lt.save(pool, { name: 'Dated link', slug: 'dated-link', workshop_type_id: type.id, destination: 'app', params: [{ key: 'date', value: '{{custom_values.next_session_date}}' }] });
    assert.equal(qs((await go(tpl, pat)).url).date, undefined);
    const w = await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id)
      VALUES('S','meeting',$1,'Australia/Brisbane',60,false,'scheduled','9001') RETURNING id`, [new Date(Date.now() + 864e5)]);
    const active = await count("SELECT count(*) AS n FROM creators WHERE status='active'");
    assert.equal((await cv.workshopTypes.assignSession(pool, w.id, type.id)).affected_links, active);
    assert.match(qs((await go(tpl, pat)).url).date, /^\d{4}-\d{2}-\d{2}$/);
    await cv.workshopTypes.save(pool, { id: type.id, name: 'Dated', display_locale: 'en-AU' }, { rev: await rev('SELECT $REV FROM workshop_types WHERE id=$1', type.id) });
    assert.equal((await row("SELECT affected_links FROM config_changes WHERE entity='workshop_type' ORDER BY id DESC LIMIT 1")).affected_links, active);
    await rejects(lt.archive(pool, tpl.id), 409);
    assert.equal((await lt.archive(pool, tpl.id, { rev: await rev('SELECT $REV FROM link_templates WHERE id=$1', tpl.id) })).affected_links, active);
    assert.equal((await row("SELECT affected_links FROM config_changes WHERE entity='link_template' ORDER BY id DESC LIMIT 1")).affected_links, active);
  });

  await t.test('reassign waits for a concurrent type archive and then refuses', async () => {
    const target = await cv.workshopTypes.save(pool, { name: 'Racing', slug: 'racing' });
    const tpl = await lt.save(pool, { name: 'Race link', slug: 'race-link', workshop_type_id: typeA.id, destination: 'app' });
    const c = await pool.connect();
    try {
      await c.query('BEGIN');
      await c.query('SELECT * FROM workshop_types WHERE id=$1 FOR UPDATE', [target.id]);
      const pending = lt.reassign(pool, tpl.id, target.id, (await lt.get(pool, tpl.id)).rev);
      await new Promise(r => setTimeout(r, 150)); // reassign is now blocked on the type row
      await c.query("UPDATE workshop_types SET status='archived' WHERE id=$1", [target.id]);
      await c.query('COMMIT');
      await rejects(pending, 400, /active workshop type/);
    } finally { c.release(); }
    assert.equal((await lt.get(pool, tpl.id)).workshop_type_id, String(typeA.id));
  });
});

