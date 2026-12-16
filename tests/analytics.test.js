// Analytics, 16 Dec: every figure joins to the creator and the link that earned it, unknown is never shown as 0, registrations and people are
// separate counts, currencies are never added together, and cash needs the Payouts permission. Real clicks, sign-ups and Stripe events through the
// app's own handlers, on an isolated schema with made-up people. Setup as link-attribution.test.js.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const creatorSession = require('./creator-session');
const { Store, groupedMetrics } = require('../backend/lib/store');
const { privacy, signSession, adminBinding } = require('../backend/lib/security');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const { handleStripe } = require('../backend/lib/payments');
const links = require('../backend/lib/links'), team = require('../backend/lib/team'), A = require('../backend/lib/analytics');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const SAFARI = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1', DAY = 864e5;

test('Analytics: creators, links, people, attendance, sales and roles', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'ana_' + crypto.randomBytes(8).toString('hex');
  t.after(async () => {
    try {
      if (server) await new Promise(r => server.close(r));
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch { /* not started */ }
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-ana-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'analytics-key-'.repeat(4), ADMIN_PASSWORD: 'analytics-password', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, s = server.system, p = privacy(env), store = new Store(pool, p, env);
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const ip = () => 'ip-' + crypto.randomBytes(6).toString('hex');
  const creator = async (name, handle) => {
    const a = await store.approve((await store.apply(cleanApplication({ first_name: name, last_name: 'Creator', email: handle + '@example.test', phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/' + handle, audience: '1k to 10k' }] }), 'ip')).id);
    await pool.query('UPDATE creators SET quiz_passed_at=now(),agreement_accepted_at=now() WHERE id=$1', [a.creator.id]);
    return { ...a, id: String(a.creator.id), slug: await links.publicSlug(pool, a.creator) };
  };
  const ann = await creator('Ann', 'ann'), ben = await creator('Ben', 'ben');
  const reel = await links.createLink(pool, ann.id, { label: 'Reel', source: 'instagram' }), bio = await links.createLink(pool, ann.id, { label: 'Bio', source: 'tiktok' });
  // Opens a creator's link in a new browser and gives back that browser's cookie.
  const click = async (c, link) => { const r = await fetch(base + `/c/${c.slug}${link ? '/' + link.campaign : ''}`, { redirect: 'manual', headers: { 'user-agent': SAFARI, 'x-real-ip': ip() } }); assert.equal(r.status, 302);
    return { ca_cid: new URL(r.headers.get('location'), base).searchParams.get('cid'), ca_ref: c.slug }; };
  const join = (email, cookies = {}, opts = {}, extra = {}) => store.register(cleanRegistration({ first_name: 'Sam', last_name: 'Guest', email, phone: '0400222333', consent: true, ...extra }), cookies, ip(), opts);
  const session = async at => String((await row("INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id) VALUES('Workshop','meeting',$1,'Australia/Sydney',60,false,'scheduled',$2) RETURNING id", [new Date(at), String(+new Date(at))])).id);
  const seat = async (workshop, reg) => pool.query('INSERT INTO workshop_registrants(workshop_id,registration_id,contact_id) SELECT $1,id,contact_id FROM registrations WHERE id=$2', [workshop, reg.id]);
  const outcome = async (reg, came) => { await pool.query('UPDATE workshop_registrants SET outcome=$2 WHERE registration_id=$1', [reg.id, came ? 'attended' : 'no_show']); if (came) await pool.query('UPDATE registrations SET attended_at=now() WHERE id=$1', [reg.id]); };
  let n = 0;
  const charge = (id, email, o = {}) => handleStripe(pool, { id: `evt_${++n}`, type: o.refunded ? 'charge.refunded' : 'charge.succeeded', data: { object: { id: 'ch_' + id, amount: o.gross ?? 100000, amount_refunded: o.refunded || 0, created: Math.floor(Date.now() / 1000) + 1,
    currency: o.currency || 'aud', receipt_email: email, metadata: { product_id: 'prod_seat' }, balance_transaction: { id: 'txn_' + id, fee: 1000, net: (o.gross ?? 100000) - 1000, currency: o.currency || 'aud' } } } }, env, p, () => {});
  // Half a minute ahead, so a sale made this second is inside the range.
  const load = (o = {}) => A.load(s, { now: new Date(Date.now() + 30000), ...o });
  const who = (d, c) => d.creators.find(x => x.creatorId === c.id), link = (d, name, c = ann) => d.links.find(x => x.creatorId === c.id && x.name === name);

  await t.test('nothing recorded: live creators show zero, and sales say Not connected', async () => {
    const d = await load();
    assert.deepEqual(d.creators.map(c => [c.creator, c.clicks, c.registrations, c.attended]).sort(), [['Ann Creator', 0, 0, 0], ['Ben Creator', 0, 0, 0]]);
    assert.equal(d.sales, false);
  });

  const past = await session(Date.now() - DAY), next = await session(Date.now() + 5 * DAY);
  const kim = await click(ann, reel), lee = await click(ann, bio), max = await click(ben);
  let kimPast, kimNext, leePast, maxPast;
  await t.test('clicks and registrations land on the link that was opened; a repeat delivery adds nothing; a second session is a second registration by one person', async () => {
    kimPast = await join('kim@example.test', kim, { workshopId: past }); await seat(past, kimPast);
    const again = await join('kim@example.test', kim, { workshopId: past });
    assert.equal(again.existing, true); assert.equal(String(again.id), String(kimPast.id));
    kimNext = await join('kim@example.test', kim, { workshopId: next }); await seat(next, kimNext);
    leePast = await join('lee@example.test', lee, { workshopId: past }); await seat(past, leePast);
    maxPast = await join('max@example.test', max); assert.equal((await join('max@example.test', max)).existing, true, 'no session: same email, same browser, same sign-up');
    const d = await load();
    const f = m => [m.clicks, m.visitors, m.registrations, m.people];
    assert.deepEqual(f(link(d, 'Reel')), [1, 1, 2, 1]); assert.deepEqual(f(link(d, 'Bio')), [1, 1, 1, 1]); assert.deepEqual(f(link(d, 'Main link', ben)), [1, 1, 1, 1]);
    assert.deepEqual(f(who(d, ann)), [2, 2, 3, 2]); assert.deepEqual(f(who(d, ben)), [1, 1, 1, 1]); assert.deepEqual(f(d.total), [3, 3, 4, 3]);
    assert.equal(link(d, 'Reel').path, `/c/${ann.slug}/${reel.campaign}`);
    assert.deepEqual(d.sources.map(x => [x.key, x.clicks, x.visitors, x.registrations]).sort(), [['direct', 1, 1, 1], ['instagram', 1, 1, 2], ['tiktok', 1, 1, 1]]);
  });

  await t.test('attendance: unknown has a reason, and becomes a number only once somebody is marked', async () => {
    let d = await load();
    assert.deepEqual([link(d, 'Bio').attended, link(d, 'Bio').why], [null, 'Not recorded'], 'held, no report');
    await pool.query('UPDATE workshop_registrants SET outcome=NULL'); await outcome(kimPast, true); await outcome(leePast, false);
    d = await load();
    assert.deepEqual([link(d, 'Reel').attended, link(d, 'Reel').showRate], [1, 100]); assert.deepEqual([link(d, 'Bio').attended, link(d, 'Bio').showRate], [0, 0], 'a recorded no-show is a real zero');
    assert.equal(who(d, ben).attended, null, 'Ben had no session, so nobody could be marked'); assert.equal(d.total.attended, 1);
    const byId = id => d.sessions.find(x => x.id === id);
    assert.deepEqual([byId(past).registrations, byId(past).came, byId(past).missed, byId(past).recorded], [2, 1, 1, true]); assert.deepEqual([byId(next).registrations, byId(next).held, byId(next).recorded], [1, false, false]);
    assert.deepEqual([d.gaps.waiting, d.gaps.unrecorded], [1, 1]);
    const only = A.attendance({ attended: 0, registrations: 2, missed: 0, unrecorded: 0 }); assert.deepEqual(only, { n: null, why: 'Not held yet' });
  });

  await t.test('sales land on the link behind the buyer; a duplicate webhook adds nothing; refunds, disputes and currencies are kept apart', async () => {
    await charge('kim', 'kim@example.test'); await charge('kim', 'kim@example.test');
    let d = await load();
    assert.deepEqual([link(d, 'Reel').purchases, link(d, 'Reel').buyers, link(d, 'Reel').cash], [1, 1, { aud: 100000 }]); assert.equal(link(d, 'Bio').purchases, 0); assert.equal(d.sales, true);
    await charge('kim2', 'kim@example.test', { gross: 50000 });
    d = await load(); assert.deepEqual([link(d, 'Reel').purchases, link(d, 'Reel').buyers, link(d, 'Reel').cash.aud], [2, 1, 150000], 'a second purchase is not a second buyer');
    await charge('kim2', 'kim@example.test', { gross: 50000, refunded: 20000 });
    d = await load(); assert.deepEqual([link(d, 'Reel').purchases, link(d, 'Reel').cash, link(d, 'Reel').back], [2, { aud: 130000 }, { aud: 20000 }], 'part refund');
    await charge('kim2', 'kim@example.test', { gross: 50000, refunded: 50000 });
    d = await load(); assert.deepEqual([link(d, 'Reel').purchases, link(d, 'Reel').cash, link(d, 'Reel').back], [1, { aud: 100000 }, { aud: 50000 }], 'full refund: no longer a purchase');
    await charge('lee', 'lee@example.test', { gross: 70000, currency: 'usd' });
    d = await load(); assert.deepEqual(link(d, 'Bio').cash, { usd: 70000 }); assert.deepEqual(who(d, ann).cash, { aud: 100000, usd: 70000 }, 'two currencies, two figures');
    const dispute = status => handleStripe(pool, { id: `evt_${++n}`, type: 'charge.dispute.updated', data: { object: { id: 'dp_lee', charge: 'ch_lee', amount: 70000, status } } }, env, p, () => {});
    await dispute('needs_response'); d = await load(); assert.deepEqual([link(d, 'Bio').purchases, link(d, 'Bio').cash.usd], [0, 0], 'an open dispute takes the money back');
    await dispute('won'); d = await load(); assert.deepEqual([link(d, 'Bio').purchases, link(d, 'Bio').cash.usd], [1, 70000]);
  });

  await t.test('no creator or no link: kept on its own line, never on a creator or on a main link', async () => {
    await join('nobody@example.test'); await charge('nobody', 'stranger@example.test', { gross: 90000 });
    let d = await load();
    assert.deepEqual([d.loose.registrations, d.loose.purchases, d.loose.cash], [1, 1, { aud: 90000 }]); assert.deepEqual([d.total.registrations, d.total.purchases], [4, 2]);
    // The team credits a sale by hand: Ben gets it, no link does.
    await require('../backend/lib/unattributed').credit(store, (await row("SELECT id FROM payments WHERE stripe_charge_id='ch_nobody'")).id, { creator_id: ben.id, touched_on: new Date(Date.now() - 2 * DAY).toISOString().slice(0, 10), reason: 'Told us on the phone' });
    // A typed code with no click behind it: Ben's sign-up, no link.
    await join('typed@example.test', {}, {}, { referral_code: ben.creator.code });
    d = await load();
    assert.deepEqual([who(d, ben).purchases, who(d, ben).registrations], [1, 2]); const none = link(d, 'No link recorded', ben);
    assert.deepEqual([none.known, none.path, none.purchases, none.registrations, none.clicks], [false, '', 1, 1, 0]); assert.deepEqual([link(d, 'Main link', ben).purchases, link(d, 'Main link', ben).registrations], [0, 1]);
    assert.deepEqual([d.loose.purchases, d.gaps.byHand, d.gaps.unlinked], [0, 1, 0]);
  });

  await t.test('the totals are the app\'s own totals, one creator is only that creator, and the range holds', async () => {
    const d = await load(), own = await groupedMetrics(pool, null, d.range.since, d.range.until);
    for (const c of [ann, ben]) { const x = who(d, c), o = own[c.id]; assert.deepEqual([x.clicks, x.visitors, x.registrations, x.came ? x.attended : 0, x.buyers], [o.clicks, o.visitors, o.registrations, o.attended, o.partners], x.creator); }
    for (const k of ['clicks', 'registrations', 'purchases', 'buyers']) for (const list of ['creators', 'links', 'sources', 'daily']) assert.equal(d[list].reduce((a, x) => a + x[k], 0), d.total[k], `${k} by ${list}`);
    const b = await load({ creator: ben.id });
    assert.deepEqual(new Set(b.links.map(l => l.creatorId)), new Set([ben.id])); assert.equal(b.total.clicks, 1); assert.equal(b.loose.registrations, 0); assert.equal(b.creator.display_name, 'Ben Creator'); assert.equal(b.sessions.length, 0);
    const later = await load({ days: 7, now: new Date(Date.now() + 20 * DAY) }); assert.deepEqual([later.total.clicks, later.total.registrations, later.total.purchases], [0, 0, 0]);
  });

  const staff = async (role, change) => { const id = (await row("INSERT INTO staff(email_hmac,email_enc,role,status,perms) VALUES($1,$2,$3,'active',$4) RETURNING id", [p.email(`${++n}@example.test`), p.encrypt(`${n}@example.test`, 'staff.email'), role, change ? (g => { change(g.areas); return g; })(structuredClone(team.preset(role))) : null])).id;
    return 'ca_staff=' + encodeURIComponent(signSession({ role: 'staff', id: String(id) }, env.HMAC_KEY)); };
  const get = async (route, cookie = '') => { const r = await fetch(base + route, { redirect: 'manual', headers: cookie ? { Cookie: cookie } : {} }); const html = await r.text(); return { status: r.status, html, part: /<section class="screen" id="s-analytics">[\s\S]*?<\/section>/.exec(html)?.[0] || '' }; };
  const owner = 'ca_admin=' + encodeURIComponent(signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY));

  await t.test('the page: its own menu item, both counts labelled, money per currency, gaps in words, bad choices ignored', async () => {
    const { status, html } = await get('/admin/analytics', owner);
    assert.equal(status, 200); assert.match(html, /href="\/admin\/analytics"[^>]*aria-current="page"/);
    for (const h of ['Clicks', 'Visitors', 'Registrations', 'People', 'Conversion', 'Attended', 'Show rate', 'Purchases', 'New buyers', 'Cash collected']) assert.match(html, new RegExp(`<th scope="col"[^>]*><a [^>]*>${h}</a></th>`), h);
    assert.match(html, /No link recorded/); assert.match(html, /Not recorded/); assert.match(html, /Not held yet/); assert.match(html, /credited by hand, so no link/); assert.match(html, /taken back/);
    assert.doesNotMatch(html, /kim@example|undefined|NaN|\[object/);
    for (const q of ['?range=9&creator=999999&show=x&sort=x', "?creator=1'--", `?creator=${ann.id}&range=365&show=cash&sort=cash`, '?show=attended&range=7']) { const r = await get('/admin/analytics' + q, owner); assert.equal(r.status, 200, q); assert.doesNotMatch(r.html, /undefined|NaN/, q); }
    const one = (await get(`/admin/analytics?creator=${ann.id}`, owner)).part; assert.match(one, /<h1>Ann Creator<\/h1>/); assert.match(one, /Day by day/); assert.doesNotMatch(one, /Ben Creator/);
  });

  await t.test('roles: Links access opens it, cash needs Payouts access, creators and signed-out visitors never see it', async () => {
    assert.match((await get('/admin/analytics', await staff('read_only'))).html, /Cash collected/);
    const noPay = await staff('read_only', a => { a.payouts = { v: false, e: false }; }), page = await get('/admin/analytics?show=cash&sort=cash', noPay);
    assert.equal(page.status, 200); assert.doesNotMatch(page.part, /Cash collected|taken back/); assert.doesNotMatch(page.html, /\$\d/, 'no amount anywhere on the page, the bell included'); assert.match(page.part, /Purchases/);
    const noLinks = await staff('read_only', a => { a.links = { v: false, e: false }; });
    assert.equal((await get('/admin/analytics', noLinks)).status, 403); assert.doesNotMatch((await get('/admin', noLinks)).html, /href="\/admin\/analytics"/);
    assert.equal((await get('/admin/analytics')).status, 302);
    const cookie = await creatorSession(pool, env, ann.dashboard), r = await get('/admin/analytics', cookie); assert.notEqual(r.status, 200); assert.doesNotMatch(r.html, /Ben Creator/);
  });

  await t.test('Home and Tasks: amounts need Payouts access, checked on the server; counts and names stay', async () => {
    const data = require('../backend/lib/console-data'), noPay = await staff('read_only', a => { a.payouts = { v: false, e: false }; }), payOnly = await staff('read_only');
    const full = (await get('/admin?range=30', payOnly)).html; assert.match(full, /Owed to creators/); assert.match(full, /\$\d/);
    for (const route of ['/admin?range=30', '/admin?range=7', '/admin/tasks', '/admin/workshops', '/admin/links', '/admin/content', '/admin/applications', '/admin/analytics', '/admin/creators', '/admin/creators?v=list', '/admin/creators?view=classic', '/admin/workshops?view=classic', '/admin/content?view=classic', '/admin/links/control', '/admin/search.json',
      ...['', '?tab=payouts', '?tab=activity', '?tab=links', '?tab=settings', '?view=classic', '?view=classic&tab=payouts'].map(x => `/admin/creators/${ann.id}${x}`)]) {
      const r = await get(route, noPay); assert.equal(r.status, 200, route); assert.doesNotMatch(r.html, /\$\d|AUD \d|USD \d/, route + ' shows an amount'); assert.doesNotMatch(r.html, /undefined|NaN/, route); }
    for (const as of [owner, noPay]) { const r = await get('/admin/links?view=classic', as); assert.equal(r.status, 404, 'the older Links page is gone for everyone'); assert.doesNotMatch(r.html, /\$\d/); }
    const home = (await get('/admin?range=30', noPay)).html; assert.doesNotMatch(home, /Owed to creators|href="\/admin\/(?:payouts|sales|commissions)/); assert.match(home, /Ann Creator/); assert.match(home, /new partner/);
    // The amounts are left out of the data itself, not only of the page.
    const bare = JSON.stringify(await (async d => ({ ...d, people: undefined, keys: undefined }))(await data.home(s, 30, undefined, false))); assert.doesNotMatch(bare, /"(?:gross|net|commission|earned|payable)":/); assert.doesNotMatch(bare, /"amount":\d/);
    assert.doesNotMatch(JSON.stringify((await data.shell(s, null, false)).feed), /"amount":\d/);
    for (const route of ['/admin/payouts', '/admin/sales', '/admin/commissions', '/admin/unattributed', '/admin/payouts.csv', '/admin/preview', '/admin/attribution/parity', `/admin/creators/${ann.id}/view/hub`, `/admin/creators/${ann.id}/view/hub/payouts`]) assert.equal((await get(route, noPay)).status, 403, route);
    // Sent with a valid form token, so the permission is what refuses it.
    const send = async (route, cookie) => { const r = await fetch(base + route, { method: 'POST', redirect: 'manual', headers: { Cookie: cookie, 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: p.csrf(decodeURIComponent(cookie.slice('ca_staff='.length))) }) }); return { status: r.status, html: await r.text() }; };
    const editor = await staff('member', a => { a.payouts = { v: false, e: false }; }), member = await staff('member');
    for (const route of ['/admin/payouts/1/paid', `/admin/creators/${ann.id}/payout-details`, `/admin/creators/${ann.id}/pay`, `/admin/creators/${ann.id}/clawbacks`]) { const r = await send(route, editor); assert.equal(r.status, 403, route); assert.match(r.html, /Your role does not allow that/, route); }
    assert.equal((await send(`/admin/creators/${ann.id}/payout-details`, member)).status, 200, 'a Member sees Payouts, so this still opens');
    assert.equal((await send(`/admin/creators/${ann.id}/pay`, member)).status, 403, 'recording a payment still needs its own switch');
    // Someone with Payouts keeps everything they had.
    assert.match((await get('/admin/creators?v=list', payOnly)).html, />Earned</); assert.match((await get(`/admin/creators/${ann.id}`, payOnly)).html, /Commission on hold/); assert.match((await get('/admin/links', payOnly)).html, /class="com">/);
    for (const route of ['/admin/preview', `/admin/creators/${ann.id}/view/hub/payouts`]) assert.equal((await get(route, payOnly)).status, 200, route);
  });
});
