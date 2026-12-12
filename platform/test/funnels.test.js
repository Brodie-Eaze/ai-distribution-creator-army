// Funnels engine (spec Packet 2): security, IDOR, split and analytics, versions, money unchanged.
// Standalone: own Postgres schema, same setup as platform.test.js (TEST_DATABASE_URL or local initdb).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy, token, signSession } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const { handleStripe } = require('../backend/lib/payments');
const funnels = require('../backend/lib/funnels');
const { validate, render } = require('../backend/lib/funnel-render');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

const XSS = ['<script>alert(1)</script>', '"><img src=x onerror=alert(1)>', "javascript:alert('x')", '{{ constructor }} {{creator_name}'];
const page = (blocks, title = 'Join the workshop') => ({ seo: { title, description: 'Free workshop' }, blocks });
const formBlock = { id: 'f', type: 'form', button_label: 'Save my seat', show_sessions: false, success: 'next_step' };

test('funnels engine', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-fun-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  // Migrations up to and including this packet's, so a later packet's in-progress file cannot break this test.
  const mig = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-fun-mig-')), src = path.join(__dirname, '../database/migrations');
  for (const file of fs.readdirSync(src).filter(x => x.endsWith('.sql') && x <= '014-funnels.sql')) fs.copyFileSync(path.join(src, file), path.join(mig, file));
  t.after(() => fs.rmSync(mig, { recursive: true, force: true }));
  await migrate(pool, mig); await migrate(pool, mig);
  const env = { DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'funnel-test-key-'.repeat(3), PUBLIC_URL: 'http://localhost', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), store = new Store(pool, p), system = { pool, privacy: p, env, store };
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const lastAudit = async () => row('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 1');
  const approve = async (email, handle, first = 'Pat') => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email,
    phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: `https://instagram.com/${handle}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const ca = await approve('fun-a@example.test', 'funa', '<b>Ann</b>'), cb = await approve('fun-b@example.test', 'funb', 'Bo');
  const click = async (creator, cid, campaign = 'spring', ts = new Date()) =>
    pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,'ip','',$3,$4)", [creator.id, cid, { utm_campaign: campaign }, ts]);
  const person = (email, extra = {}) => ({ first_name: 'Sam', last_name: 'Lee', email, phone: '0400111222', consent: 'on', ...extra });

  // Two-step funnel: landing (with form) and thank you (with join link).
  const f = await funnels.create(pool, { name: 'Workshop', slug: 'workshop' });
  assert.equal((await lastAudit()).action, 'funnel created');
  const landing = await funnels.addStep(pool, f.id, { slug: 'start', kind: 'page' });
  const thanks = await funnels.addStep(pool, f.id, { slug: 'thanks', kind: 'thank_you' });
  const vA = (await funnels.get(pool, f.id)).steps[0].variants[0];
  const vT = (await funnels.get(pool, f.id)).steps[1].variants[0];
  let vB2;
  const heroA = { id: 'h', type: 'hero', heading: 'Learn to sell with AI.', subheading: '{{creator_name}} sent you here. Seats are free.', button_label: 'Register', button_target: 'form' };
  await funnels.saveDraft(pool, f.id, vA.id, page([heroA, formBlock, { id: 'ft', type: 'footer' }]));
  await funnels.saveDraft(pool, f.id, vT.id, page([{ id: 'j', type: 'join_link', heading: 'You are in' }], 'Thanks'));

  await t.test('security: every text field escapes; bad src, video ids and over-limit content refused at save', async () => {
    for (const x of XSS) {
      const content = page([
        { id: 'a', type: 'hero', eyebrow: x, heading: x, subheading: x, button_label: x, button_target: 'form', media: 'image', src: 'https://img.test/a.png', alt: x, width: 10, height: 10 },
        { id: 'b', type: 'text', heading: x, body: `${x}\n\n${x}` }, { id: 'c', type: 'list', heading: x, items: [x] },
        { id: 'd', type: 'faq', items: [{ q: x, a: x }] }, { id: 'e', type: 'quote', text: x, source: x },
        { id: 'g', type: 'image', src: 'https://img.test/b.png', alt: x, width: 1, height: 1 }, { ...formBlock, id: 'f', button_label: x.slice(0, 40) }
      ], x.slice(0, 70));
      content.seo.description = x;
      assert.deepEqual(validate(content), []);
      const html = render(content, { funnel: { slug: 'workshop' }, step: { slug: 'start', kind: 'page' }, variantId: 1, creatorName: x, settings: { business_name: x } });
      assert.doesNotMatch(html, /<script>|<img src=x|onerror=alert\(1\)>|href="javascript:/i);
      assert.doesNotMatch(html, /style=|<style/i);
      assert.equal((html.match(/<script/g) || []).length, (html.match(/<script src="\/funnel\.js" defer><\/script>/g) || []).length);
    }
    const bad = [
      [{ id: 'i', type: 'image', src: 'javascript:alert(1)', alt: 'a', width: 1, height: 1 }, 'src'],
      [{ id: 'i', type: 'image', src: 'http://img.test/a.png', alt: 'a', width: 1, height: 1 }, 'src'],
      [{ id: 'v', type: 'video', provider: 'youtube', video_id: '"><x' }, 'video_id'],
      [{ id: 'v', type: 'video', provider: 'loom', video_id: 'abc123' }, 'video_id'],
      [{ id: 'v', type: 'video', provider: 'evil', video_id: 'abc123' }, 'provider'],
      [{ id: 'x', type: 'marquee' }, 'type'],
      [{ id: 'x', type: 'text', body: 'ok', onclick: 'x' }, 'onclick'],
      [{ id: 'x', type: 'text', body: 'ok', tone: 'red' }, 'tone'],
      [{ id: 'j', type: 'join_link', heading: 'Hi' }, 'type']
    ];
    for (const [b, fieldName] of bad) {
      const e = await funnels.saveDraft(pool, f.id, vA.id, page([b])).catch(e => e);
      assert.equal(e.status, 400, fieldName);
      assert.ok(e.errors.some(x => x.block === b.id && x.field === fieldName), `${fieldName}: ${JSON.stringify(e.errors)}`);
    }
    const many = page(Array.from({ length: 41 }, (_, i) => ({ id: `t${i}`, type: 'text', body: 'x' })));
    assert.equal((await funnels.saveDraft(pool, f.id, vA.id, many).catch(e => e)).status, 400);
    assert.deepEqual(validate(page([{ id: 'j', type: 'join_link', heading: 'Hi' }]), { kind: 'thank_you' }), []);
    assert.equal((await funnels.publish(pool, f.id)).versions.length, 2, 'refused saves left the good drafts in place');
  });

  await t.test('serving: 404 for draft, archived, deleted steps and unpublished variants; cookie and view recorded', async () => {
    let r = await funnels.page(system, { slug: 'workshop' });
    assert.equal(r.status, 200); assert.equal(r.setCookie, true); assert.match(r.cookieId, /^[\w-]{43}$/);
    assert.match(r.html, /<form class="fn-form" id="form" method="post" action="\/f\/workshop\/start\/register">/);
    assert.doesNotMatch(r.html, /sent you here/, 'merge sentence dropped without a creator');
    assert.match(r.html, /Seats are free\./);
    assert.equal(Number((await row('SELECT count(*) AS n FROM funnel_views')).n), 1);
    assert.equal((await funnels.page(system, { slug: 'workshop', record: false })).status, 200);
    assert.equal(Number((await row('SELECT count(*) AS n FROM funnel_views')).n), 1, 'HEAD records nothing');
    assert.equal((await funnels.page(system, { slug: 'nope' })).status, 404);
    assert.equal((await funnels.page(system, { slug: 'workshop', step: 'nope' })).status, 404);
    assert.equal((await funnels.page(system, { slug: '../x' })).status, 404);

    const g = await funnels.create(pool, { name: 'Draft only', slug: 'draft-only' });
    await funnels.addStep(pool, g.id, { slug: 'start', kind: 'page' });
    assert.equal((await funnels.page(system, { slug: 'draft-only' })).status, 404, 'draft funnel');
    const v2 = (await funnels.get(pool, g.id)).steps[0].variants[0];
    await funnels.saveDraft(pool, g.id, v2.id, page([formBlock]));
    await funnels.publish(pool, g.id);
    assert.equal((await funnels.page(system, { slug: 'draft-only' })).status, 200);
    await funnels.setStatus(pool, g.id, 'archived');
    assert.equal((await funnels.page(system, { slug: 'draft-only' })).status, 404, 'archived funnel');
    assert.equal((await lastAudit()).action, 'funnel archived');

    const extra = await funnels.addStep(pool, f.id, { slug: 'extra', kind: 'page' });
    assert.equal((await funnels.page(system, { slug: 'workshop', step: 'extra' })).status, 404, 'unpublished variant');
    await funnels.deleteStep(pool, f.id, extra.id);
    assert.equal((await funnels.page(system, { slug: 'workshop', step: 'extra' })).status, 404, 'deleted step');
    await funnels.addStep(pool, f.id, { slug: 'extra', kind: 'page' }).then(s => funnels.deleteStep(pool, f.id, s.id)); // slug freed by delete
    await assert.rejects(funnels.addStep(pool, f.id, { slug: 'thanks', kind: 'page' }), e => e.status === 409);
    await assert.rejects(funnels.saveDraft(pool, g.id, vA.id, page([])), e => e.status === 404, 'variant scoped to its funnel');
  });

  await t.test('publish: untitled refused, idempotent, versions kept, restore to draft, steps reorder', async () => {
    await funnels.saveDraft(pool, f.id, vA.id, page([heroA, formBlock], ''));
    assert.ok((await funnels.publish(pool, f.id).catch(e => e)).errors.some(e => e.field === 'seo.title'));
    await funnels.saveDraft(pool, f.id, vA.id, page([heroA, formBlock, { id: 'ft', type: 'footer' }]));
    assert.deepEqual((await funnels.publish(pool, f.id)).versions, [], 'unchanged drafts make no version');
    await funnels.saveDraft(pool, f.id, vA.id, page([{ ...heroA, heading: 'Version two.' }, formBlock]));
    assert.equal((await funnels.publish(pool, f.id)).versions.length, 1);
    const list = await funnels.versions(pool, f.id, vA.id);
    assert.equal(list.length, 2); assert.equal(list[0].live, true);
    assert.match((await funnels.page(system, { slug: 'workshop', record: false })).html, /Version two\./);
    await funnels.restore(pool, f.id, vA.id, list[1].id);
    assert.equal((await lastAudit()).action, 'funnel version restored to draft');
    assert.match((await funnels.page(system, { slug: 'workshop', record: false })).html, /Version two\./, 'restore touches the draft only');
    await funnels.publish(pool, f.id);
    assert.match((await funnels.page(system, { slug: 'workshop', record: false })).html, /Learn to sell with AI\./);
    await assert.rejects(funnels.restore(pool, f.id, vT.id, list[1].id), e => e.status === 404, 'version from another variant');
    await funnels.moveStep(pool, f.id, thanks.id, 'up');
    assert.deepEqual((await funnels.get(pool, f.id)).steps.map(s => s.slug), ['thanks', 'start']);
    await funnels.moveStep(pool, f.id, thanks.id, 'down');
    assert.deepEqual((await funnels.get(pool, f.id)).steps.map(s => s.slug), ['start', 'thanks']);
  });

  await t.test('split: deterministic bucketing, follows weights, weights must total 100, declare winner', async () => {
    const vB = await funnels.addVariant(pool, f.id, landing.id, { name: 'B', from: vA.id });
    await funnels.saveDraft(pool, f.id, vB.id, page([{ ...heroA, heading: 'Variant B.' }, formBlock]));
    await funnels.setWeight(pool, f.id, vB.id, 30);
    const e = await funnels.publish(pool, f.id).catch(e => e);
    assert.equal(e.status, 400); assert.ok(e.errors.some(x => x.field === 'weight'));
    await funnels.setWeight(pool, f.id, vA.id, 70);
    await funnels.publish(pool, f.id);
    const variants = (await funnels.get(pool, f.id)).steps[0].variants;
    const counts = {};
    for (let i = 0; i < 4000; i++) {
      const cid = crypto.createHash('sha256').update(String(i)).digest('base64url').slice(0, 43);
      const v = funnels.choose(variants, cid, landing.id);
      assert.equal(funnels.choose(variants, cid, landing.id).id, v.id);
      counts[v.name] = (counts[v.name] || 0) + 1;
    }
    assert.ok(Math.abs(counts.A / 4000 - 0.7) < 0.03 && Math.abs(counts.B / 4000 - 0.3) < 0.03, JSON.stringify(counts));
    const cid = token(), a = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cid } }), b = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cid } });
    assert.equal(a.variantId, b.variantId); assert.equal(a.setCookie, false);
    await assert.rejects(funnels.setWeight(pool, f.id, vB.id, 101), e => e.status === 400);
    vB2 = vB;
  });

  await t.test('creator_name and tracked links: verified click only; creators limited to own links and linkable funnels', async () => {
    const bare = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: token(), ca_ref: ca.code }, record: false });
    assert.doesNotMatch(bare.html, /Ann|sent you here/, 'bare ca_ref shows no name');
    const cid = token();
    await click(cb, cid);
    const wrong = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cid, ca_ref: ca.code }, record: false });
    assert.doesNotMatch(wrong.html, /sent you here/, 'ca_ref must match the clicking creator');
    const cidA = token();
    await click(ca, cidA, 'spring', new Date(Date.now() - 1000));
    const ok = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cidA, ca_ref: ca.code }, record: false });
    assert.match(ok.html, /&lt;b&gt;Ann&lt;\/b&gt; Creator sent you here\./);
    const old = token();
    await click(ca, old, 'spring', new Date(Date.now() - 91 * 86400000));
    assert.doesNotMatch((await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: old, ca_ref: ca.code }, record: false })).html, /sent you here/, 'outside the window');

    const link = await row("INSERT INTO creator_links(creator_id,label,source,campaign) VALUES($1,'Spring','instagram','spring') RETURNING id", [ca.id]);
    await assert.rejects(funnels.setLinkFunnel(pool, ca.id, link.id, f.id), e => e.status === 400, 'not creators_can_link');
    const draft = await funnels.create(pool, { name: 'Hidden', slug: 'hidden' });
    await funnels.update(pool, draft.id, { creators_can_link: true });
    await assert.rejects(funnels.setLinkFunnel(pool, ca.id, link.id, draft.id), e => e.status === 400, 'unpublished');
    await funnels.update(pool, f.id, { creators_can_link: true });
    await assert.rejects(funnels.setLinkFunnel(pool, cb.id, link.id, f.id), e => e.status === 404, 'another creator\'s link');
    assert.equal(await funnels.destination(pool, ca.id, 'spring'), null);
    await funnels.setLinkFunnel(pool, ca.id, link.id, f.id);
    assert.equal(await funnels.destination(pool, ca.id, 'spring'), '/f/workshop');
    assert.deepEqual((await funnels.linkTargets(pool)).map(x => x.slug), ['workshop']);
    assert.equal(await funnels.destination(pool, cb.id, 'other'), null);
    await funnels.setDefault(pool, f.id);
    assert.equal(await funnels.destination(pool, cb.id, 'other'), '/f/workshop');
    await assert.rejects(funnels.setDefault(pool, draft.id), e => e.status === 400);
    const v = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cidA, ca_ref: ca.code } });
    const view = await row('SELECT * FROM funnel_views WHERE cookie_id=$1', [cidA]);
    assert.equal(view.creator_id, ca.id); assert.equal(view.link_id, link.id); assert.equal(Number(view.variant_id), v.variantId);
  });

  await t.test('registration: validated, variant written, join cookie bound and short lived', async () => {
    const cid = token();
    await click(ca, cid);
    const served = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cid, ca_ref: ca.code } });
    const cookies = { ca_cid: cid, ca_ref: ca.code };
    await assert.rejects(funnels.register(system, { slug: 'workshop', step: 'start', body: person('bad'), cookies, ip: 'ip' }), e => e.status === 400, 'no variant');
    await assert.rejects(funnels.register(system, { slug: 'workshop', step: 'start', body: { ...person('x@example.test'), variant_id: served.variantId, consent: '' }, cookies, ip: 'ip' }), e => e.status === 400);
    await assert.rejects(funnels.register(system, { slug: 'workshop', step: 'start', body: { ...person('x@example.test'), variant_id: vT.id }, cookies, ip: 'ip' }), e => e.status === 400, 'variant from another step');
    await assert.rejects(funnels.register(system, { slug: 'workshop', step: 'thanks', body: { ...person('x@example.test'), variant_id: vT.id }, cookies, ip: 'ip' }), e => e.status === 400, 'step without a form');
    const r = await funnels.register(system, { slug: 'workshop', step: 'start', body: { ...person('reg@example.test'), variant_id: served.variantId }, cookies, ip: 'ip' });
    assert.equal(r.creator.id, ca.id); assert.equal(r.next, '/f/workshop/thanks');
    const reg = await row('SELECT * FROM registrations WHERE id=$1', [r.id]);
    assert.equal(Number(reg.funnel_variant_id), served.variantId); assert.equal(reg.creator_id, ca.id);
    assert.equal((await lastAudit()).action, 'funnel registration');
    assert.doesNotMatch(JSON.stringify(await lastAudit()), /reg@example/);

    assert.equal(funnels.readJoin(env, r.joinCookie, cookies), r.id);
    assert.equal(funnels.readJoin(env, r.joinCookie, { ca_cid: token() }), null, 'another browser');
    assert.equal(funnels.readJoin(env, r.joinCookie, cookies, Date.now() + funnels.JOIN_MS + 1000), null, 'expired');
    assert.equal(funnels.readJoin(env, r.joinCookie.replace(/.$/, c => c === 'A' ? 'B' : 'A'), cookies), null, 'tampered');
    assert.equal(funnels.readJoin(env, signSession({ role: 'creator', registrant: String(r.id) }, env.HMAC_KEY), cookies), null, 'wrong role');
    assert.equal(funnels.readJoin({ HMAC_KEY: 'another-key-'.repeat(4) }, r.joinCookie, cookies), null, 'forged key');
    const joinHtml = (await funnels.page(system, { slug: 'workshop', step: 'thanks', cookies, record: false, extra: { join: { url: 'https://zoom.us/w/1?tk=x' } } })).html;
    assert.match(joinHtml, /href="https:\/\/zoom\.us\/w\/1\?tk=x"/); assert.match(joinHtml, /name="robots" content="noindex"/);
    assert.match((await funnels.page(system, { slug: 'workshop', step: 'thanks', cookies, record: false })).html, /on its way by email/);

    // Sessions: the form requires a workshop and passes it to the packet 1 function.
    await funnels.saveDraft(pool, f.id, vA.id, page([heroA, { ...formBlock, show_sessions: true }]));
    await funnels.saveDraft(pool, f.id, vB2.id, page([heroA, { ...formBlock, show_sessions: true }]));
    await funnels.publish(pool, f.id);
    let seen;
    const registerFn = async (a, c, ip, opts) => { seen = opts; return store.register(a, c, ip); };
    await assert.rejects(funnels.register(system, { slug: 'workshop', step: 'start', body: { ...person('s@example.test'), variant_id: vA.id }, cookies, ip: 'ip', registerFn }), e => e.status === 400);
    await funnels.register(system, { slug: 'workshop', step: 'start', body: { ...person('s@example.test'), variant_id: vA.id, workshop_id: '7' }, cookies, ip: 'ip', registerFn });
    assert.deepEqual(seen, { workshopId: 7 });
    assert.match((await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: token() }, record: false })).html, /No sessions are open right now/);
  });

  await t.test('analytics: counts match hand-counted rows per variant and per creator', async () => {
    const g = await funnels.create(pool, { name: 'Stats', slug: 'stats' });
    const s = await funnels.addStep(pool, g.id, { slug: 'start', kind: 'page' });
    const v1 = (await funnels.get(pool, g.id)).steps[0].variants[0];
    await funnels.saveDraft(pool, g.id, v1.id, page([formBlock]));
    await funnels.publish(pool, g.id);
    const c1 = token(), c2 = token(), c3 = token();
    await click(ca, c1); await click(cb, c3);
    for (const [cid, ref] of [[c1, ca.code], [c1, ca.code], [c2, null], [c3, cb.code]]) await funnels.page(system, { slug: 'stats', cookies: { ca_cid: cid, ca_ref: ref } });
    const reg = async (cid, ref, email) => funnels.register(system, { slug: 'stats', step: 'start', body: { ...person(email), variant_id: v1.id }, cookies: { ca_cid: cid, ca_ref: ref }, ip: 'ip' });
    const r1 = await reg(c1, ca.code, 'st1@example.test'); await reg(c2, null, 'st2@example.test');
    await pool.query('UPDATE registrations SET attended_at=now() WHERE id=$1', [r1.id]);
    // Seat by st1 after registering: counts for the variant and creator A. A needs_review payment does not count.
    for (const [id, status] of [['ch_st1', 'seat'], ['ch_st1b', 'needs_review']])
      await pool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES($1,$2,10000,300,9700,'aud',now(),$3)", [id, p.email('st1@example.test'), status]);
    const st = await funnels.stats(pool, g.id, '30', new Date(Date.now() + 1000));
    assert.deepEqual(st.variants.map(({ variant_id, views, uniques, registrations, attended, seats, rate }) => ({ variant_id, views, uniques, registrations, attended, seats, rate })),
      [{ variant_id: Number(v1.id), views: 4, uniques: 3, registrations: 2, attended: 1, seats: 1, rate: 2 / 3 }]);
    const by = Object.fromEntries(st.creators.map(c => [c.creator_id, c]));
    assert.deepEqual([by[ca.id].views, by[ca.id].uniques, by[ca.id].registrations, by[ca.id].seats], [2, 1, 1, 1]);
    assert.deepEqual([by[cb.id].views, by[cb.id].registrations], [1, 0]);
    assert.deepEqual([by[null].views, by[null].registrations, by[null].seats], [1, 1, 0]);
    const listed = (await funnels.list(pool)).find(x => x.slug === 'stats');
    assert.deepEqual([listed.steps, listed.views_30, listed.registrations_30], [1, 4, 2]);
    assert.equal(s.position, 0);
  });

  await t.test('money: a funnel registration then a Stripe sale credits the same creator and commission as the plain path', async () => {
    const charge = { created: Math.ceil(Date.now() / 1000) + 2, amount: 10000, amount_refunded: 0, currency: 'aud', metadata: { product_id: 'prod_seat' }, balance_transaction: { fee: 300, net: 9700 } };
    const sale = async (id, email) => {
      await handleStripe(pool, { id: 'evt_' + id, type: 'charge.succeeded', data: { object: { ...charge, id, billing_details: { email } } } }, env, p, () => {});
      return row("SELECT c.creator_id,c.amount,c.status,p.gross,p.net FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1 AND c.status<>'clawback_owed'", [id]);
    };
    const cid1 = token(), cid2 = token();
    await click(ca, cid1); await click(ca, cid2);
    await store.register(cleanRegistration(person('plain@example.test')), { ca_cid: cid1, ca_ref: ca.code }, 'ip');
    const served = await funnels.page(system, { slug: 'workshop', cookies: { ca_cid: cid2, ca_ref: ca.code } });
    await funnels.register(system, { slug: 'workshop', step: 'start', body: { ...person('funnel@example.test'), variant_id: served.variantId, workshop_id: '1' }, cookies: { ca_cid: cid2, ca_ref: ca.code }, ip: 'ip' });
    const plain = await sale('ch_plain', 'plain@example.test'), viaFunnel = await sale('ch_funnel', 'funnel@example.test');
    assert.ok(plain && viaFunnel);
    assert.deepEqual(viaFunnel, plain);
    assert.equal(viaFunnel.creator_id, ca.id);
    assert.ok(Number.isSafeInteger(Number(viaFunnel.amount)));
    const cols = (await pool.query("SELECT table_name FROM information_schema.columns WHERE column_name LIKE 'funnel%' AND table_schema=$1", [schema])).rows.map(r => r.table_name);
    assert.ok(!cols.includes('payments') && !cols.includes('commissions'), 'funnel ids never touch money tables');
  });

  await t.test('declare winner archives the rest; preview renders a draft as a creator with an audit row', async () => {
    await funnels.declareWinner(pool, f.id, vB2.id);
    const vs = (await funnels.get(pool, f.id)).steps[0].variants;
    assert.deepEqual(vs.map(v => [v.name, v.weight, !!v.archived_at]), [['A', 0, true], ['B', 100, false]]);
    await assert.rejects(funnels.declareWinner(pool, f.id, vA.id), e => e.status === 409);
    await funnels.saveDraft(pool, f.id, vB2.id, page([heroA, formBlock]));
    const html = await funnels.preview(system, { funnelId: f.id, variantId: vB2.id, creatorId: cb.id });
    assert.match(html, /Bo Creator sent you here\./); assert.match(html, /noindex/);
    assert.equal((await lastAudit()).action, 'funnel preview as creator');
    await assert.rejects(funnels.preview(system, { funnelId: 999999, variantId: vB2.id }), e => e.status === 404);
  });
});
