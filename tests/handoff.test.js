// Two different facts (DESIGN R-11, R-12): a click id in a page address says which creator's link was followed; only the signed cookie says which
// browser this is. So an app's browser handing the page to the phone's own credits the creator, and a copied address credits nobody by itself.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy, signSession, adminBinding } = require('../backend/lib/security');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');
const funnels = require('../backend/lib/funnels');
const links = require('../backend/lib/links');
const { handleStripe } = require('../backend/lib/payments');
const portal = require('../backend/lib/portal');
const { groupedMetrics } = require('../backend/lib/store');
const { reconcile } = require('../scripts/tracking-reconcile');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;

const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('link to sign-up across browsers', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'hnd_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(r => server.close(r));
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-hnd-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);

  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ef'.repeat(32), HMAC_KEY: 'master-page-key-'.repeat(3), ADMIN_PASSWORD: 'owner-' + crypto.randomBytes(6).toString('hex'), PUBLIC_URL: 'http://localhost', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' };
  const p = privacy(env), store = new Store(pool, p, env);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const approve = async (first, email) => (await store.approve((await store.apply(cleanApplication({ first_name: first, last_name: 'Creator', email, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${email.split('@')[0]}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const typeId = (await row("INSERT INTO workshop_types(slug,name) VALUES('intro','AI intro') RETURNING id")).id;
  const make = async (slug, typed) => {
    const f = await funnels.create(pool, { name: slug, slug });
    await funnels.addStep(pool, f.id, { slug: 'start', kind: 'page' });
    if (typed) await funnels.update(pool, f.id, { workshop_type_id: String(typeId) });
    const v = (await funnels.get(pool, f.id)).steps[0].variants[0];
    await funnels.saveDraft(pool, f.id, v.id, { seo: { title: 'Free workshop', description: 'Free workshop' }, blocks: [{ id: 'h', type: 'hero', heading: 'Live workshop', subheading: 'With {{creator_name}}', button_label: 'Go', button_target: 'form' },
      { id: 'f', type: 'form', button_label: 'Save my seat', show_sessions: false, success: 'next_step' }] });
    await funnels.publish(pool, f.id); return f;
  };
  const { createServer } = require('../backend/server');
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`;

  // One browser: its own user agent, network and cookie jar. open follows redirects; send posts the form the page really rendered.
  let ips = 0;
  const INSTAGRAM = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/22B83 Instagram 360.0.0.0';
  const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';
  const browser = (ua = SAFARI, ip = `203.0.113.${++ips}`) => {
    const b = { ua, ip, jar: {} };
    const ask = async (url, o = {}) => {
      const res = await fetch(base + url, { redirect: 'manual', ...o, headers: { 'user-agent': ua, 'x-real-ip': ip, Cookie: Object.entries(b.jar).map(([k, v]) => `${k}=${v}`).join('; '), ...o.headers } });
      for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'), at = kv.indexOf('='); b.jar[kv.slice(0, at)] = kv.slice(at + 1); }
      return res;
    };
    b.open = async url => {
      for (let i = 0; i < 8; i++) {
        const res = await ask(url);
        if (![302, 303].includes(res.status)) { assert.equal(res.status, 200, url); return { url, html: await res.text() }; }
        const to = new URL(res.headers.get('location'), env.PUBLIC_URL); url = to.pathname + to.search;
      }
      assert.fail('too many redirects');
    };
    b.send = async (page, email, extra = {}) => {
      const form = /<form[^>]*action="([^"]*register)"[^>]*>([\s\S]*?)<\/form>/.exec(page.html), fields = {};
      for (const [tag] of form[2].matchAll(/<input[^>]*>/g)) { const name = /name="([^"]+)"/.exec(tag)?.[1]; if (name && /type="(hidden|radio)"/.test(tag)) fields[name] = /value="([^"]*)"/.exec(tag)?.[1] || ''; }
      const res = await ask(form[1], { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ ...fields, first_name: 'Sam', last_name: 'Guest', email, phone: '0400222333', consent: 'on', email_consent: 'on', ...extra }).toString() });
      assert.ok([200, 303].includes(res.status), `${form[1]} answered ${res.status}`);
      return row(`SELECT id,creator_id::text AS creator,suggested_creator_id::text AS suggested,needs_review AS review,attribution_method AS method,flags,cookie_id,contact_id::text AS contact,attributed_at FROM registrations WHERE email_hmac=$1 ORDER BY id DESC LIMIT 1`, [p.email(email)]);
    };
    return b;
  };
  let n = 0; const mail = () => `guest${++n}@example.test`;
  const count = async (sql, v) => Number((await row(sql, v)).n);
  const signups = email => count('SELECT count(*) n FROM registrations WHERE email_hmac=$1', [p.email(email)]);
  const pay = (email, id) => handleStripe(pool, { id: 'evt_' + id, type: 'charge.succeeded', data: { object: { id, amount: 99700, amount_refunded: 0, created: Math.ceil(Date.now() / 1000) + 1, currency: 'aud', receipt_email: email,
    metadata: { product_id: 'prod_seat' }, balance_transaction: { id: 'txn_' + id, fee: 2000, net: 97700, currency: 'aud' } } } }, env, p, () => {});
  const earned = id => row('SELECT c.creator_id::text AS creator,c.review_status,c.flags FROM payments p LEFT JOIN commissions c ON c.payment_id=p.id WHERE p.stripe_charge_id=$1', [id]);
  // Every screen's own source for the same two numbers.
  const numbers = async c => {
    const w = { since: new Date(Date.now() - 86400000), until: new Date(Date.now() + 86400000) };
    const g = (await groupedMetrics(pool, c.id, w.since, w.until))[c.id], rep = (await portal.report(pool, c.id, new URLSearchParams({ range: '30' }))).current;
    const list = (await links.creatorLinks(pool, c, env, { days: 30 })), all = Array.isArray(list) ? list : list.links, sum = k => all.reduce((t, l) => t + Number(l[k] || 0), 0);
    return { grouped: [Number(g?.clicks || 0), Number(g?.registrations || 0)], report: [Number(rep.clicks), Number(rep.registrations)], links: [sum('clicks'), sum('registrations')] };
  };

  const { recheckOrder, reviewCommission } = require('../backend/lib/payments'), unattributed = require('../backend/lib/unattributed');
  const admin = 'ca_admin=' + encodeURIComponent(signSession({ role: 'admin', binding: adminBinding(env), nonce: 'stale' }, env.HMAC_KEY)), see = async url => { const res = await fetch(base + url, { headers: { Cookie: admin } }); assert.equal(res.status, 200, url); return res.text(); };
  const setting = async v => { await pool.query(v ? "INSERT INTO platform_settings(key,value) VALUES('links_unproven_order',$1) ON CONFLICT(key) DO UPDATE SET value=$1" : "DELETE FROM platform_settings WHERE key='links_unproven_order' OR $1::text IS NOT NULL", [v]); links.forget(); };
  const linked = v => count('SELECT count(*) n FROM clicks WHERE cookie_id=$1 AND email_hmac IS NOT NULL', [v.jar.ca_cid.slice(0, 43)]);
  const trail = async id => (await pool.query('SELECT action,detail FROM admin_audit WHERE target=$1 ORDER BY id', [String(id)])).rows;
  const waiting = async ch => { const pid = (await row('SELECT id FROM payments WHERE stripe_charge_id=$1', [ch])).id; for (let i = 0; ; i++) { const q = await unattributed.queue(store, i), x = q.find(z => String(z.id) === String(pid)); if (x || !q.more) return x; } };
  const commissionOf = ch => row("SELECT c.id::text,c.creator_id::text AS creator,c.review_status AS review,c.flags FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.stripe_charge_id=$1 AND c.status<>'clawback_owed'", [ch]);

  const modes = [['the built-in page', '/w/', async () => {}], ['creator pages', '/j/', () => make('intro-page', true)], ['the shared workshop page', '/f/', async () => { const f = await make('page-a', false); await funnels.setDefault(pool, f.id); }]];
  for (const [label, path, setUp] of modes) await t.test(label, async t => {
    await setUp();
    const key = path.replace(/\//g, ''), ann = await approve('Ann', `ann-${key}@example.test`), bo = await approve('Bo', `bo-${key}@example.test`), A = String(ann.id), B = String(bo.id);
    const a = `/c/${await links.liveSlug(pool, ann.id)}`, b = `/c/${await links.liveSlug(pool, bo.id)}`;
    const bio = await links.createLink(pool, ann.id, { source: 'instagram', label: 'Bio', campaign: 'bio' });
    const inApp = browser(INSTAGRAM), landed = await inApp.open(`${a}/bio`), cid = new URL(landed.url, base).searchParams.get('cid');
    const buyer = mail(), copier = mail();
    let first;

    await t.test('Instagram to Safari: no shared cookie, and the creator and the link are credited', async () => {
      assert.ok(landed.url.startsWith(path), landed.url); assert.match(cid, /^[\w-]{43}$/);
      const safari = browser(SAFARI), opened = await safari.open(landed.url);
      assert.notEqual(safari.jar.ca_cid?.slice(0, 43), cid, 'the address never becomes this browser\'s identity');
      first = await safari.send(opened, buyer);
      assert.deepEqual([first.creator, first.review, first.method, first.flags], [A, false, 'click_param', []]);
      const click = await row('SELECT id,ts,link_id::text AS link FROM clicks WHERE cookie_id=$1', [cid]);
      assert.equal(+first.attributed_at, +click.ts, 'credited at the click'); assert.equal(click.link, String(bio.id));
      const again = await safari.send(opened, buyer);
      assert.equal(String(again.id), String(first.id), 'sending it twice is one sign-up'); assert.equal(await signups(buyer), 1);
      const reloaded = await safari.open(landed.url); await safari.send(reloaded, buyer); assert.equal(await signups(buyer), 1, 'so is reloading the address and sending it again');
    });
    await t.test('the same address copied to someone else: no credit, held for the owner, two separate people', async () => {
      const before = await numbers(ann), other = browser('Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36');
      const r = await other.send(await other.open(landed.url), copier);
      assert.deepEqual([r.creator, r.suggested, r.review, r.method, r.flags], [null, A, true, null, ['shared_click']]);
      assert.notEqual(r.contact, first.contact);
      assert.equal(await count('SELECT count(*) n FROM touches WHERE contact_id=$1 AND cookie_id=$2', [r.contact, cid]), 0, 'the first person\'s click is not in their history');
      assert.equal(await count('SELECT count(*) n FROM clicks WHERE cookie_id=$1 AND email_hmac=$2', [cid, p.email(copier)]), 0);
      assert.deepEqual(await numbers(ann), before, 'no number moves');
    });
    await t.test('the copied id sent as a cookie, plain or with a made-up signature, proves nothing either', async () => {
      for (const value of [cid, `${cid}.${'A'.repeat(22)}`]) {
        const thief = browser(); thief.jar = { ca_cid: value, ca_ref: ann.code };
        const r = await thief.send(await thief.open(landed.url), mail());
        assert.deepEqual([r.creator, r.suggested, r.flags], [null, A, ['shared_click']], value.length > 43 ? 'tampered' : 'plain');
      }
    });
    await t.test('a changed id, or the right id with another creator\'s name: no credit', async () => {
      const bad = (cid[0] === 'A' ? 'B' : 'A') + cid.slice(1), fresh = new URL((await browser(INSTAGRAM).open(a)).url, base), boSlug = b.slice(3);
      for (const [why, url] of [['changed id', landed.url.replace(cid, bad)], ['another name', (fresh.pathname + fresh.search).replaceAll(a.slice(3), boSlug)]]) {
        const v = browser(), r = await v.send(await v.open(url), mail());
        assert.equal(r.creator, null, why); assert.equal(r.method, null, why);
      }
    });
    await t.test('two people sending one unused address at the same moment: exactly one is credited', async () => {
      const { url } = await browser(INSTAGRAM).open(a), x = browser(), y = browser(), [px, py] = [await x.open(url), await y.open(url)];
      const got = await Promise.all([x.send(px, mail()), y.send(py, mail())]);
      assert.deepEqual(got.map(r => r.creator).sort(), [A, null].sort()); assert.equal(got.filter(r => r.review && r.suggested === A).length, 1);
    });
    await t.test('last click wins across browsers, by the time of the click and not of the visit', async () => {
      const older = (await browser(INSTAGRAM).open(a)).url, mine = browser();
      await mine.open(b);
      assert.equal((await mine.send(await mine.open(older), mail())).creator, B, 'an older address opened later does not beat their own newer click');
      const own = browser(); await own.open(a);
      const newer = (await browser(INSTAGRAM).open(b)).url;
      assert.equal((await own.send(await own.open(newer), mail())).creator, B, 'a newer click in the app beats their older one');
      const used = browser(); await used.open(b);
      assert.equal((await used.send(await used.open(landed.url), mail())).creator, B, 'an address already used never displaces their own click');
    });
    await t.test('old unsigned cookies still credit the click they hold, and are replaced on the next link', async () => {
      const old = browser(), seen = new URL((await browser(INSTAGRAM).open(a)).url, base).searchParams.get('cid');
      old.jar = { ca_cid: seen, ca_ref: ann.code };
      const plain = path === '/j/' ? `/j/${a.slice(3)}` : path === '/w/' ? '/w' : '/f/page-a', opened = await old.open(plain);
      assert.equal((await old.send(opened, mail())).creator, A);
      await old.open(a); assert.match(old.jar.ca_cid, /^[\w-]{43}\.[\w-]{22}$/); assert.notEqual(old.jar.ca_cid.slice(0, 43), seen);
    });
    await t.test('a browser whose cookie names another creator than its last click: held, never credited, with both clicks shown', async () => {
      const POSSIBLE = /their browser named two creators: bo-\S+ [^(]+\(possible\), ann-\S+ [^(]+\(possible\)/;
      // Two tabs: the second link's click is saved, and the form in the first is sent before the browser has that answer.
      const stale = async (v = browser()) => { const opened = await v.open(a), had = { ...v.jar }; await v.open(b); v.jar = had; return { v, page: opened }; };
      for (const mode of ['hold', 'accept']) {
        const { v, page } = await stale(), who = mail(), r = await v.send(page, who); assert.deepEqual([r.creator, r.suggested, r.review, r.method, r.flags], [null, B, true, null, ['click_unclear']]);
        const html = await see('/admin/queues'), at = html.indexOf(`/admin/registrations/${r.id}/attribute`); assert.match(html.slice(Math.max(0, at - 900), at), /Not certain\. Their browser named ann-\S+\. Clicks saved for that browser, newest first: bo-[^<]*ann-/);
        const again = await v.send(page, who); assert.equal(again.id, r.id, 'sent twice, one sign-up'); assert.deepEqual([again.creator, again.flags], [null, ['click_unclear']]);
        assert.equal(await linked(v), 0, 'possible clicks are never marked as theirs'); await v.open(b); assert.equal(await linked(v), 0, 'nor is the next one');
        await setting(mode); const ch = `ch_stale_${key}_${mode}`;
        try {
          if (mode === 'accept') await require('../backend/lib/platform').contacts.forget({ pool, privacy: p, env, log: () => {} }, r.contact); // the person asked to be forgotten: the question stays
          await pay(who, ch); await pay(who, ch); assert.equal(await commissionOf(ch), undefined, `${mode}: possible clicks credit nobody`);
          const x = await waiting(ch); assert.match(x.records, /No creator record near the sale/); assert.match(x.records, POSSIBLE); assert.match((await see('/admin/unattributed')), /\(possible\)/);
          // The owner's answer: refused on a page read before the browser's next click, then taken once, and the log keeps what they were shown.
          await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm) VALUES($1,$2,'ip','','{}')", [A, v.jar.ca_cid.slice(0, 43)]);
          const b_ = { creator_id: B, touched_on: new Date(Date.now() - 1000).toISOString(), reason: 'Asked the buyer', outside: 'on' }; await assert.rejects(unattributed.credit(store, x.id, { ...b_, seen: x.seen }), e => e.status === 409, 'the page was old');
          const now = await waiting(ch); await unattributed.credit(store, now.id, { ...b_, seen: now.seen }); await assert.rejects(unattributed.credit(store, now.id, { ...b_, seen: now.seen }), e => e.status === 409, 'answered once');
          let k = await commissionOf(ch); assert.deepEqual([k.creator, k.review], [B, 'clear']); assert.match((await trail(k.id)).at(-1).detail, /\(possible\)/); assert.equal(await recheckOrder(pool), 0, 'what they were shown is not news');
          // Another click by that browser after the answer: held again, and the owner resolves it.
          await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm) VALUES($1,$2,'ip','','{}')", [A, v.jar.ca_cid.slice(0, 43)]); assert.equal(await recheckOrder(pool), 1); k = await commissionOf(ch); assert.equal(k.review, 'held');
          await reviewCommission(pool, k.id, 'approve', 'Asked again', 'owner'); assert.equal((await commissionOf(ch)).review, 'approved'); assert.deepEqual((await trail(k.id)).map(e => e.action).slice(-2), ['sale order unclear', 'commission approve']);
        } finally { await setting(null); }
        // The sign-up itself: nobody, or this creator. One answer, in the log.
        await store[mode === 'hold' ? 'dismiss' : 'attribute'](r.id); await assert.rejects(store.attribute(r.id)); assert.equal((await row('SELECT creator_id::text AS c FROM registrations WHERE id=$1', [r.id])).c, mode === 'hold' ? null : B);
        assert.deepEqual((await trail(r.id)).map(e => e.action).filter(x => x.startsWith('sign-up')), ['sign-up clicks disagree', mode === 'hold' ? 'sign-up not credited' : 'sign-up credited']); assert.equal(await linked(v), 0);
      }
      // A buyer with a certain sign-up too: credited to that creator but held, even when the owner accepts unproven order, until it is answered.
      const sure = browser(), both = mail(); assert.equal((await sure.send(await sure.open(a), both)).creator, A); const s3 = await stale(); await pool.query("UPDATE registrations SET ts=ts-interval '1 hour' WHERE email_hmac=$1", [p.email(both)]);
      assert.deepEqual((await s3.v.send(s3.page, both)).flags, ['click_unclear']); await setting('accept');
      try { await pay(both, `ch_both_${key}`); let k = await commissionOf(`ch_both_${key}`); assert.deepEqual([k.creator, k.review, k.flags], [A, 'held', ['click_unclear']]); await reviewCommission(pool, k.id, 'approve', 'Checked with them', 'owner'); assert.equal((await commissionOf(`ch_both_${key}`)).review, 'approved');
        // That browser then proves to be theirs: a possible click that becomes certain is asked about, though its time was on the page before.
        await pool.query("UPDATE registrations SET ts=ts-interval '1 hour' WHERE email_hmac=$1", [p.email(both)]); s3.v.jar.ca_ref = bo.code; const proved = await s3.v.send(await s3.v.open(b), both); assert.deepEqual([proved.creator, proved.flags], [B, []]);
        assert.equal(await recheckOrder(pool), 1); assert.equal((await commissionOf(`ch_both_${key}`)).review, 'held'); } finally { await setting(null); }
      // Not this case: the cookie the second click set, no name cookie, a made-up name, a made-up id.
      const real = browser(); await real.open(a); const second = await real.open(b), ok = await real.send(second, mail()); assert.deepEqual([ok.creator, ok.review, ok.flags], [B, false, []], 'an ordinary browser is credited as before');
      for (const [why, change, want] of [['no name cookie', j => { delete j.ca_ref; }, ['', A]], ['a name nobody has', j => { j.ca_ref = 'nobody-000'; }, ['', A]], ['a changed id', j => { j.ca_cid = (j.ca_cid[0] === 'A' ? 'B' : 'A') + j.ca_cid.slice(1); }, ['', A]], ['another creator\'s name', j => { j.ca_ref = bo.code; }, ['', A]]]) {
        const v = browser(), pg = await v.open(a); change(v.jar); const r = await v.send(pg, mail()); assert.ok(want.includes(r.creator || ''), `${why}: ${JSON.stringify(r)}`); assert.notEqual(r.creator, B); assert.notEqual(r.suggested, B, `${why}: a cookie anyone can edit never names who is suggested`);
      }
    });
    await t.test('one browser, two people: whoever clicks another creator after the sign-up, the sale waits for the owner, and nobody is credited from a click', async () => {
      const payouts = require('../backend/lib/payouts'), { forget } = require('../backend/lib/platform').contacts, tag = `${key}${++n}`;
      await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT(key) DO UPDATE SET value='0'"); // one sale here is under the usual minimum
      for (const c of [A, B]) await payouts.saveDetails(store, { id: c }, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' });
      const signed = async creator => { const v = browser(), who = mail(), r = await v.send(await v.open(creator), who); assert.equal(r.creator, creator === a ? A : B); return { v, who, r }; };
      const regOf = who => row('SELECT creator_id::text AS c,flags FROM registrations WHERE email_hmac=$1 ORDER BY id DESC LIMIT 1', [p.email(who)]);
      const sell = async (who, ch, mode) => { await setting(mode); try { await pay(who, ch); await pay(who, ch); } finally { await setting(null); } return commissionOf(ch); };
      const said = async k => (await trail(k.id)).filter(e => e.action.startsWith('sale order')).at(-1).detail;
      const due = async k => { await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day' WHERE id=$1", [k.id]); await payouts.payAll(pool, k.creator, 'TX').catch(e => { if (!e.status) throw e; }); return (await row('SELECT status FROM commissions WHERE id=$1', [k.id])).status; };
      for (const mode of ['hold', 'accept']) for (const who2 of ['another person', 'the same person']) {
        const x = await signed(a), ch = `ch_fam_${tag}_${mode}_${who2[0]}`; await x.v.open(b);
        assert.equal(await linked(x.v), 0, 'no click says who made it');
        if (who2 === 'another person') { // They buy with their own email and never sign up: their sale names nobody, and the first person's records are not shown on it.
          const guest2 = mail(), g = await sell(guest2, ch + 'g', mode); assert.equal(g, undefined); assert.match((await waiting(ch + 'g')).records, /No creator record near the sale\.$/);
        }
        // The two read the same in our records, so both are asked about. The sign-up's creator is the suggestion, under either setting, and it cannot be paid.
        const k = await sell(x.who, ch, mode); assert.equal(k?.creator, A, `SUGGESTED FROM A CLICK: ${mode}, ${who2}`); assert.equal(k.review, 'held', `NOT HELD: ${mode}, ${who2}`); assert.ok(k.flags.includes('click_unclear'));
        assert.match(await said(k), /bo-\S+ [^(]+\(same browser\).*ann-\S+ [^(]+\(sign-up\)/); assert.equal((await regOf(x.who)).c, A); assert.match(await see('/admin/commissions'), /who made that click is not certain/);
        assert.equal(await due(k), 'pending', 'a payout passes it by');
        // Both answers are the owner's to give (C1 is open): this creator, or the other one.
        if (mode === 'hold') { await reviewCommission(pool, k.id, 'approve', 'Asked the buyer', 'owner'); assert.equal(await due(k), 'paid'); }
        else { await reviewCommission(pool, k.id, 'void', 'The buyer came back through Bo', 'owner'); const w = await waiting(ch); assert.match(w.records, /same browser/);
          await unattributed.credit(store, w.id, { creator_id: B, touched_on: new Date(Date.now() - 1000).toISOString(), reason: 'The buyer said so', outside: 'on', seen: w.seen }); const z = await commissionOf(ch); assert.deepEqual([z.creator, z.review], [B, 'clear']); assert.equal(await due(z), 'paid'); }
        assert.equal((await trail(k.id)).filter(e => /^(commission (approve|void)|sale order)/.test(e.action)).length >= 2, true);
        // Paid is paid. The next click on that browser is brought back to the owner once, and changes no money.
        const before = await row('SELECT creator_id,amount,reversed_amount,status FROM commissions WHERE id=$1', [k.id]); await pool.query("UPDATE clicks SET ts=ts-interval '2 hours' WHERE cookie_id=$1", [x.v.jar.ca_cid.slice(0, 43)]); await recheckOrder(pool); await x.v.open(mode === 'hold' ? b : a);
        assert.equal(await recheckOrder(pool), 1); assert.equal(await recheckOrder(pool), 0); assert.deepEqual(await row('SELECT creator_id,amount,reversed_amount,status FROM commissions WHERE id=$1', [k.id]), before);
      }
      // A real revisit to the same creator is no conflict: held only because order is never proven, and clear where the owner accepts that.
      for (const mode of ['hold', 'accept']) { const x = await signed(a); await x.v.open(a); const k = await sell(x.who, `ch_back_${tag}_${mode}`, mode); assert.deepEqual([k.creator, k.review, k.flags], mode === 'hold' ? [A, 'held', ['unclear_order']] : [A, 'clear', []]); }
      // The second person signs up there too: each keeps their own creator, and the clicks before that sign-up are not held against it.
      const x = await signed(a), other = mail(), r2 = await x.v.send(await x.v.open(b), other); assert.deepEqual([r2.creator, r2.flags], [B, []]); assert.equal((await regOf(x.who)).c, A, 'nothing is taken from the first');
      const k2 = await sell(other, `ch_two_${tag}`, 'accept'); assert.deepEqual([k2.creator, k2.review], [B, 'clear']); const k1 = await sell(x.who, `ch_one_${tag}`, 'accept'); assert.deepEqual([k1.creator, k1.review], [A, 'held']);
      // Rows older code left: an email on another creator's click, with and without a sign-up. The first holds, the second credits nobody.
      const old = async who => pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac) VALUES($1,$2,'ip','','{}',$3)", [B, crypto.randomBytes(32).toString('base64url'), p.email(who)]);
      const y = await signed(a); await old(y.who); const ky = await sell(y.who, `ch_old_${tag}`, 'accept'); assert.deepEqual([ky.creator, ky.review, ky.flags], [A, 'held', ['click_unclear']]); assert.match(await said(ky), /only an email an older version put on the click: bo-\S+ [^(]+\(old match\)/); assert.doesNotMatch(await said(ky), /bo-[^(]+\(same browser\)/, 'OVERCLAIM');
      const lone = mail(); await old(lone); assert.equal(await sell(lone, `ch_lone_${tag}`, 'accept'), undefined, 'CREDITED FROM AN OLD CLICK'); assert.match((await waiting(`ch_lone_${tag}`)).records, /No creator record near the sale\. Not certain to be this buyer, or their browser, only an email an older version put on the click: bo-\S+ [^(]+\(old match\)/);
      // The owner can still credit it, with what they were shown kept. That browser then signing up as this buyer is surer than the email was, so it is asked again.
      const w0 = await waiting(`ch_lone_${tag}`); await unattributed.credit(store, w0.id, { creator_id: A, touched_on: new Date(Date.now() - 1000).toISOString(), reason: 'They told us', outside: 'on', seen: w0.seen });
      const kl = await commissionOf(`ch_lone_${tag}`); assert.match(await said(kl), /old match/); assert.equal(await recheckOrder(pool), 0); const oldCid = (await row('SELECT cookie_id FROM clicks WHERE email_hmac=$1', [p.email(lone)])).cookie_id;
      assert.equal((await store.register({ first_name: 'Sam', last_name: 'Guest', email: lone, phone: '0400222333', consent: true }, { ca_cid: oldCid, ca_ref: bo.code }, 'ip')).creator.id, B); assert.equal(await recheckOrder(pool), 1); assert.equal((await commissionOf(`ch_lone_${tag}`)).review, 'held'); assert.match(await said(kl), /sign-up/);
    });
    // No page is involved, so once is enough.
    if (label === modes[0][0]) await t.test('what older code credited from a click alone: unpaid money waits for the owner whatever Stripe sends next, refunds still come off, and paid or voided money is never rewritten', async () => {
      const payouts = require('../backend/lib/payouts'), { UNANSWERED } = require('../backend/lib/payments'), quiet = e => { if (!e.status) throw e; };
      await pool.query("INSERT INTO platform_settings(key,value) VALUES('payout_minimum_cents','0') ON CONFLICT(key) DO UPDATE SET value='0'"); 
      const creator = async () => { const c = String((await approve('Old', `old${++n}-${key}@example.test`)).id); await payouts.saveDetails(store, { id: c }, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); return c; };
      // Events in the order they reach us, some twice. part is 20 per cent, full is all of it. left: what stays refunded or disputed at the end, in cents of commission.
      const STEPS = { 'a pass': [[], 0], 'a payout': [['pay'], 0], 'nothing refunded': [['none', 'none'], 0], 'a part refund': [['part', 'part'], 977], 'part, then full': [['part', 'full', 'full'], 4885], 'full, then the older part late': [['full', 'part', 'part'], 4885],
        'a part refund, then the charge late': [['part', 'charge', 'charge'], 977], 'disputed, then won': [['lost', 'won', 'won'], 0], 'disputed, then lost': [['lost', 'lost'], 4885] };
      for (const mode of ['hold', 'accept']) for (const [state, review, flags] of [['pending', 'clear', []], ['pending', 'approved', []], ['pending', 'held', ['self_referral']], ['reversed', 'voided', []], ['paid', 'approved', []]]) for (const [named, [steps, left]] of Object.entries(STEPS)) {
        const A = await creator(), who = mail(), ch = `ch_was_${key}_${++n}`, label = `${mode}, ${review} ${state}, ${named}`;
        for (const [c, h] of [[A, 1], [B, 2]]) await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac,ts) VALUES($1,$2,'ip','','{}',$3,now()-$4*interval '1 hour')", [c, crypto.randomBytes(32).toString('base64url'), p.email(who), h]); // older code credited the newest
        const pid = (await row("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES($1,$2,99700,2000,97700,'aud',now(),'seat') RETURNING id", [ch, p.email(who)])).id;
        const cid = (await row("INSERT INTO commissions(payment_id,creator_id,amount,reversed_amount,status,ts,rate_bp,payable_at,review_status,flags) VALUES($1,$2,4885,$3,$4,now(),500,now()-interval '1 day',$5,$6) RETURNING id", [pid, A, state === 'reversed' ? 4885 : 0, state, review, flags])).id;
        const look = () => row('SELECT creator_id::text AS c,status,review_status AS review,amount::int AS amount,reversed_amount::int AS back FROM commissions WHERE id=$1', [cid]), was = await look();
        const owed = async () => (await pool.query("SELECT creator_id::text AS c,amount::int AS amount FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [pid])).rows;
        const charge = (type, refunded, o) => ({ id: `evt_${ch}_${o}`, type, data: { object: { id: ch, amount: 99700, amount_refunded: refunded, created: Math.floor(Date.now() / 1000), currency: 'aud', receipt_email: who, metadata: { product_id: 'prod_seat' }, balance_transaction: { id: 't' + ch, fee: 2000, net: 97700, currency: 'aud' } } } });
        const event = { none: charge('charge.refunded', 0, 'none'), part: charge('charge.refunded', 19940, 'part'), full: charge('charge.refunded', 99700, 'full'), charge: charge('charge.succeeded', 0, 'charge'),
          ...Object.fromEntries(['lost', 'won'].map(x => [x, { id: `evt_${ch}_${x}`, type: 'charge.dispute.closed', data: { object: { id: 'dp_' + ch, object: 'dispute', charge: ch, amount: 99700, currency: 'aud', status: x } } }])) };
        await setting(mode); try {
          for (const step of steps) { if (step === 'pay') await payouts.payAll(pool, A, 'TX').catch(quiet); else await handleStripe(pool, event[step], env, p, () => {});
            await recheckOrder(pool); if (state !== 'paid') await payouts.payAll(pool, A, 'TX').catch(quiet); assert.notEqual((await look()).status, state === 'paid' ? 'pending' : 'paid', `PAID UNREAD: ${label} after ${step}`); }
          await recheckOrder(pool); assert.equal(await recheckOrder(pool), 0, label); if (state !== 'paid') await payouts.payAll(pool, A, 'TX').catch(quiet);
        } finally { await setting(null); }
        assert.deepEqual(await look(), state === 'pending' ? { ...was, review: 'held', back: left, status: left === 4885 ? 'reversed' : 'pending' } : was, `OLD CREDIT: ${label}`);
        assert.deepEqual(await owed(), state === 'paid' && left ? [{ c: A, amount: -left }] : [], `OWED: ${label}`);
        const told = (await trail(cid)).filter(e => e.action.startsWith('sale order')); assert.equal(told.length, 1, label); assert.match(told[0].detail, /bo-[^(]+\(old match\)/); assert.match(told[0].detail, /old\d+-[^(]+\(old match\)/);
        assert.equal((await row(`SELECT COALESCE(${UNANSWERED},false) AS u FROM commissions c WHERE id=$1`, [cid])).u, true, label);
        // The owner's answer releases what is left, and only that.
        if (state !== 'pending') { await reviewCommission(pool, cid, 'keep', 'Seen', 'owner'); assert.deepEqual(await look(), was); continue; }
        await reviewCommission(pool, cid, 'approve', 'Checked with the buyer', 'owner'); await payouts.payAll(pool, A, 'TX').catch(quiet); assert.deepEqual(await look(), { ...was, review: 'approved', back: left, status: left === 4885 ? 'reversed' : 'paid' }, label); assert.equal((await owed()).length, 0);
      }
      // Paid, refunded, and the debt taken from the next payout: a rival's record, a pass, and every late or repeated event leave the paid line and the settled debt as they are.
      const C = await creator(), seller = { id: C }, slug = await links.liveSlug(pool, C), sold = async ch => { const v = browser(), who = mail(); await v.send(await v.open(`/c/${slug}`), who); await pay(who, ch); const k = await commissionOf(ch); assert.equal(k.creator, C);
        await reviewCommission(pool, k.id, 'approve', 'Asked', 'owner'); await pool.query("UPDATE commissions SET payable_at=now()-interval '1 day' WHERE id=$1", [k.id]); return { v, who, ch, id: k.id }; };
      const lines = async () => (await pool.query("SELECT c.status,c.amount::int AS amount,c.reversed_amount::int AS back,c.review_status AS review,c.settled_at IS NOT NULL AS settled FROM commissions c WHERE c.creator_id=$1 ORDER BY c.id", [seller.id])).rows;
      const one = await sold(`ch_settle_${key}_1`); await payouts.payAll(pool, C, 'TX1'); const refund = { id: `evt_settle_${key}`, type: 'charge.refunded', data: { object: { id: one.ch, amount: 99700, amount_refunded: 99700, created: Math.floor(Date.now() / 1000), currency: 'aud', receipt_email: one.who, metadata: { product_id: 'prod_seat' }, balance_transaction: { id: 't' + one.ch, fee: 2000, net: 97700, currency: 'aud' } } } };
      await handleStripe(pool, refund, env, p, () => {}); const two = await sold(`ch_settle_${key}_2`), three = await sold(`ch_settle_${key}_3`); await payouts.payAll(pool, C, 'TX2');
      const kept = await lines(); assert.deepEqual(kept, [{ status: 'paid', amount: 4885, back: 0, review: 'approved', settled: false }, { status: 'clawback_owed', amount: -4885, back: 0, review: kept[1].review, settled: true }, ...[two, three].map(() => ({ status: 'paid', amount: 4885, back: 0, review: 'approved', settled: false }))]);
      await one.v.open(b); assert.equal(await recheckOrder(pool), 1, 'asked about once'); await handleStripe(pool, refund, env, p, () => {}); await handleStripe(pool, { ...refund, id: refund.id + 'b' }, env, p, () => {});
      const lost = { id: `evt_settle_${key}_l`, type: 'charge.dispute.closed', data: { object: { id: 'dp_' + one.ch, object: 'dispute', charge: one.ch, amount: 99700, currency: 'aud', status: 'lost' } } }; await handleStripe(pool, lost, env, p, () => {}); await handleStripe(pool, lost, env, p, () => {});
      assert.equal(await recheckOrder(pool), 0); await payouts.payAll(pool, C, 'TX3').catch(quiet); assert.deepEqual(await lines(), kept); await reviewCommission(pool, one.id, 'keep', 'Seen', 'owner'); assert.deepEqual(await lines(), kept);
    });
    await t.test('a click older than the window, or a creator paused since: no credit', async () => {
      const expired = (await browser(INSTAGRAM).open(a)).url, late = browser(), page = await late.open(expired);
      await pool.query("UPDATE clicks SET ts=now()-interval '91 days' WHERE cookie_id=$1", [new URL(expired, base).searchParams.get('cid')]);
      assert.equal((await late.send(page, mail())).creator, null, '91 days');
      const url = (await browser(INSTAGRAM).open(b)).url, v = browser(), open = await v.open(url);
      await pool.query('UPDATE creators SET paused_at=now() WHERE id=$1', [B]);
      const res = path === '/j/' ? null : await v.send(open, mail());
      if (res) assert.equal(res.creator, null, 'paused'); await pool.query('UPDATE creators SET paused_at=NULL WHERE id=$1', [B]);
    });
    await t.test('one network and phone model: each person counts for their own sign-up, one click for the hour', async () => {
      const ip = `198.51.100.${++ips}`, one = browser(SAFARI, ip), two = browser(SAFARI, ip), before = await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [A]);
      const [p1, p2] = [await one.open(a), await two.open(a)];
      assert.notEqual(one.jar.ca_cid, two.jar.ca_cid);
      for (const r of [await two.send(p2, mail()), await one.send(p1, mail())]) assert.deepEqual([r.creator, r.method, r.flags], [A, 'cookie', []]);
      assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [A]), before + 1);
    });
    await t.test('a forwarded address never ties the sender\'s browser to the person who used it, in history or in money', async () => {
      const sender = browser(INSTAGRAM); await sender.open(b); const sent = await sender.open(a), id = sender.jar.ca_cid.slice(0, 43);
      const friend = mail(), theirs = browser(), r = await theirs.send(await theirs.open(sent.url), friend);
      assert.equal(r.creator, A, 'the click still credits its creator');
      await sender.open(b); // the sender, not the friend, later taps Bo's link again
      await pool.query("UPDATE clicks SET ts=ts-interval '2 hours' WHERE cookie_id=$1", [id]); await sender.open(b);
      assert.equal(await count('SELECT count(*) n FROM clicks WHERE cookie_id=$1 AND email_hmac IS NOT NULL', [id]), 0, 'no click of the sender carries the friend\'s email');
      assert.equal(await count('SELECT count(*) n FROM touches WHERE cookie_id=$1 AND contact_id IS NOT NULL', [id]), 0, 'nor is their history joined to the friend');
      await pay(friend, `ch_${key}_friend`); assert.equal((await earned(`ch_${key}_friend`)).creator, A, 'the friend\'s purchase pays the creator of their own sign-up');
      assert.equal(await count(`SELECT count(*) n FROM registrations r JOIN touches t ON t.id=r.first_touch_id WHERE r.id=$1 AND t.kind='link' AND t.creator_id=$2`, [r.id, A]), 1, 'the sign-up still records which link it came through');
    });
    // Was: the click took the sale by itself. Who gets it is owner decision C1, still open, so the owner is asked (R-41: a click never names the creator).
    await t.test('the same browser clicking another creator after its own sign-up: both are shown and the owner decides', async () => {
      const own = browser(), who = mail(); assert.equal((await own.send(await own.open(a), who)).creator, A);
      await own.open(b); await pay(who, `ch_${key}_own`); const got = await earned(`ch_${key}_own`); assert.deepEqual([got.creator, got.review_status, got.flags], [A, 'held', ['click_unclear', 'unclear_order']]);
    });
    await t.test('money: the credited sign-up pays its creator; the held one pays nobody until the owner credits it, then pays cleanly', async () => {
      await pay(buyer, `ch_${key}_1`); assert.equal((await earned(`ch_${key}_1`)).creator, A);
      await pay(copier, `ch_${key}_2`); assert.equal((await earned(`ch_${key}_2`)).creator, null);
      const held = await row('SELECT id FROM registrations WHERE email_hmac=$1', [p.email(copier)]);
      await store.attribute(held.id); await pay(copier, `ch_${key}_3`);
      // shared_click itself never holds the sale twice; what holds it is that no click is proven to precede a payment (sale-order.test.js).
      assert.deepEqual(await earned(`ch_${key}_3`), { creator: A, review_status: 'held', flags: ['unclear_order'] });
    });
    await t.test('the creator\'s report, link list and console totals agree', async () => {
      for (const c of [ann, bo]) { const x = await numbers(c); assert.deepEqual(x.report, x.grouped); assert.deepEqual(x.links, x.grouped); }
    });
  });
  await t.test('/w/<creator> opened directly is a recorded click, credits by it, and a typed-in page code alone does not', async () => {
    await pool.query('UPDATE funnels SET is_default=false'); await pool.query("UPDATE creator_pages SET enabled=false");
    const cy = await approve('Cy', 'cy@example.test'), C = String(cy.id), slug = await links.liveSlug(pool, cy.id), v = browser(), page = await v.open(`/w/${slug}`);
    assert.equal(await count('SELECT count(*) n FROM counted_clicks WHERE creator_id=$1', [C]), 1);
    assert.doesNotMatch(page.html, /name="referral_code"[^>]*value=/);
    const r = await v.send(page, mail()); assert.deepEqual([r.creator, r.method], [C, 'cookie']);
    // No click at all: the page only suggests its creator, and the owner decides.
    const bare = browser(), b2 = await bare.send({ html: page.html.replace(/<input[^>]*name="cid"[^>]*>/, '') }, mail());
    assert.deepEqual([b2.creator, b2.suggested, b2.review], [null, C, true]);
    // A code the person really types still credits (OWNER-DECISIONS C3 is open).
    const typed = browser(), b3 = await typed.send({ html: page.html.replace(/<input[^>]*name="cid"[^>]*>/, '') }, mail(), { referral_code: slug });
    assert.deepEqual([b3.creator, b3.method], [C, 'code']);
    await pool.query('UPDATE creators SET paused_at=now() WHERE id=$1', [C]);
    const p2 = await browser().open(`/w/${slug}`); assert.doesNotMatch(p2.html, /Shared by/); assert.doesNotMatch(p2.html, /name="creator_code" value="[^"]+"/);
  });
  await t.test('every number above is re-derived from the raw rows by the reconcile script', async () => {
    const out = await reconcile(pool), bad = out.mismatches || out.errors || out.problems; assert.ok(Array.isArray(bad), Object.keys(out).join()); assert.deepEqual(bad, []);
    // The same rows, one of them wrong at a time: what is let through for old clicks, voids and unclear orders must not hide it.
    assert.ok(out.notes.creditedFromOldClick > 0); const other = String((await approve('Nobody', 'nobody@example.test')).id);
    const pick = where => row(`SELECT c.id,c.payment_id,c.creator_id,c.amount,c.reversed_amount,c.status FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE c.status<>'clawback_owed' AND NOT EXISTS (SELECT 1 FROM payment_credits x WHERE x.payment_id=p.id) AND ${where} ORDER BY c.id LIMIT 1`);
    const OLD = "NOT EXISTS (SELECT 1 FROM registrations r WHERE r.email_hmac=p.email_hmac)";
    for (const [kind, where] of [['old click', `${OLD} AND c.review_status='approved'`], ['voided old click', `${OLD} AND c.review_status='voided'`], ['unclear order', "c.flags @> '{unclear_order}' AND c.review_status<>'voided' AND EXISTS (SELECT 1 FROM registrations r WHERE r.email_hmac=p.email_hmac AND r.creator_id=c.creator_id)"]]) {
      const c = await pick(where); assert.ok(c, `no ${kind} sale to check`);
      for (const [field, set, value] of [['commission.creator', 'creator_id', other], ['commission.amount', 'amount', Number(c.amount) + 1], ['commission.reversed', 'reversed_amount', Number(c.reversed_amount) ? Number(c.reversed_amount) - 1 : 1], ['commission.status', 'status', c.status === 'reversed' ? 'pending' : 'reversed']]) {
        await pool.query(`UPDATE commissions SET ${set}=$2 WHERE id=$1`, [c.id, value]); const now = (await reconcile(pool)).mismatches;
        await pool.query(`UPDATE commissions SET ${set}=$2 WHERE id=$1`, [c.id, c[set]]);
        const as = c.status === 'paid' && set === 'reversed_amount' ? 'commission.owed' : field; // on a paid line it is checked together with the lines beside it
        assert.ok(now.some(m => m.where === `payment ${c.payment_id}` && m.field === as), `HIDDEN: ${kind}, wrong ${set}`);
      }
    }
    assert.deepEqual((await reconcile(pool)).mismatches, []);
  });
});
