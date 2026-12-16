// The whole chain over HTTP: the team presses New link once, a visitor opens it, lands on the workshop page (each kind it can be),
// signs up and buys. The click, its UTM, the sign-up, the sale and every screen must name that one link and that one creator,
// whether or not the visitor's browser keeps cookies. Synthetic people only.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { signSession, adminBinding } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const links = require('../backend/lib/links');
const funnels = require('../backend/lib/funnels');
const pages = require('../backend/lib/html-pages');
const cv = require('../backend/lib/custom-values');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const CHROME = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

test('link journey', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'lj_' + crypto.randomBytes(8).toString('hex');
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-lj-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'journey-key-'.repeat(4), ADMIN_PASSWORD: 'owner-' + crypto.randomBytes(6).toString('hex'),
    STRIPE_WEBHOOK_SECRET: 'whsec_test', STRIPE_SEAT_PRODUCT_IDS: 'prod_seat', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, s = server.system, p = s.privacy;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0], count = async (table, where = 'true', v) => (await row(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, v)).n;
  const approve = async name => (await s.store.approve((await s.store.apply(cleanApplication({ first_name: name, last_name: 'Creator', email: `${name.toLowerCase()}@example.test`, phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: `https://instagram.com/${name.toLowerCase()}`, audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const ann = await approve('Ann'), bo = await approve('Bo'), slug = await links.liveSlug(pool, ann.id);
  const admin = signSession({ role: 'admin', binding: adminBinding(env) }, env.HMAC_KEY), owner = { Cookie: 'ca_admin=' + encodeURIComponent(admin) };
  const staff = async role => { const id = (await row("INSERT INTO staff(email_hmac,email_enc,role,status) VALUES($1,$2,$3,'active') RETURNING id", [p.email(role + '@example.test'), p.encrypt(role + '@example.test', 'staff.email'), role])).id;
    const v = signSession({ role: 'staff', id: String(id) }, env.HMAC_KEY); return { v, Cookie: 'ca_staff=' + encodeURIComponent(v) }; };
  const press = (creator, { who = owner, session = admin, csrf = p.csrf(session), json = '1' } = {}) => fetch(base + '/admin/links/new', { method: 'POST', redirect: 'manual',
    headers: { ...who, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf, creator_id: String(creator), ...(json ? { json } : {}) }) });
  const make = async creator => { const r = await press(creator); assert.equal(r.status, 200); return r.json(); };
  const old = () => pool.query("UPDATE creator_links SET created_at=created_at-interval '1 minute' WHERE created_by='owner'"); // past the double press guard
  const consolePage = async route => (await fetch(base + route, { headers: owner })).text();
  let ipN = 0; const ip = () => `10.0.${ipN >> 8}.${ipN++ & 255}`;
  const local = u => { const x = new URL(u, base); return base + x.pathname + x.search; };

  // A browser: follows redirects, keeps cookies only when asked to, and posts the form it was shown with every hidden field in it.
  const visit = async (url, { keep = true, jar = {}, ua = CHROME, from = ip() } = {}) => {
    let at = local(url), res;
    for (let i = 0; i < 8; i++) {
      res = await fetch(at, { redirect: 'manual', headers: { 'user-agent': ua, 'x-real-ip': from, Cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; ') } });
      if (keep) for (const c of res.headers.getSetCookie()) { const [kv] = c.split(';'), n = kv.indexOf('='); jar[kv.slice(0, n)] = kv.slice(n + 1); }
      if (res.status !== 302 && res.status !== 303) break;
      at = local(new URL(res.headers.get('location'), at).href);
    }
    return { status: res.status, at, html: await res.text(), jar, from };
  };
  const signUp = async (v, email, more = {}) => {
    const form = /<form[^>]*(?:id="registration"|class="fn-form"|id="form"|data-register|_register)[\s\S]*?<\/form>/.exec(v.html)?.[0]; assert.ok(form, 'the page has a sign-up form: ' + v.at);
    const fields = Object.fromEntries([...form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)].map(m => [/name="([^"]*)"/.exec(m[0])[1], (/value="([^"]*)"/.exec(m[0])?.[1] || '')]));
    const pick = /type="radio"[^>]*name="(workshop_id|session_id)"[^>]*value="(\d+)"/.exec(form); if (pick) fields[pick[1]] = pick[2];
    const r = await fetch(new URL(/action="([^"]*)"/.exec(form)[1].replaceAll('&amp;', '&'), v.at), { method: 'POST', redirect: 'manual', headers: { 'user-agent': CHROME, 'x-real-ip': v.from, 'Content-Type': 'application/x-www-form-urlencoded', Cookie: Object.entries(v.jar).map(([k, x]) => `${k}=${x}`).join('; ') },
      body: new URLSearchParams({ ...fields, first_name: 'Kim', last_name: 'Visitor', email, phone: '0400654321', mobile: '0400654321', consent: 'on', email_consent: 'on', ...more }) });
    assert.ok([200, 303].includes(r.status), `sign-up answered ${r.status}: ${(await r.clone().text()).slice(0, 200)}`);
    return row('SELECT r.*,' + links.regLinkSql('r') + ' AS link FROM registrations r WHERE email_hmac=$1 ORDER BY id DESC LIMIT 1', [p.email(email)]);
  };
  const buy = async (id, email) => {
    const raw = JSON.stringify({ id: 'evt_' + id, type: 'charge.succeeded', data: { object: { id: 'ch_' + id, created: Math.floor(Date.now() / 1000) + 1, amount: 100000, amount_refunded: 0, currency: 'aud', billing_details: { email }, metadata: { product_id: 'prod_seat' }, balance_transaction: { fee: 3000, net: 97000 } } } }), ts = Math.floor(Date.now() / 1000);
    assert.equal((await fetch(base + '/hooks/stripe', { method: 'POST', headers: { 'Stripe-Signature': `t=${ts},v1=${crypto.createHmac('sha256', env.STRIPE_WEBHOOK_SECRET).update(`${ts}.${raw}`).digest('hex')}` }, body: raw })).status, 200);
    return row("SELECT c.creator_id,c.amount FROM payments p LEFT JOIN commissions c ON c.payment_id=p.id WHERE p.stripe_charge_id=$1", ['ch_' + id]);
  };

  await t.test('one press makes a live link for that creator, shows it at once, and is recorded', async () => {
    const before = await count('creator_links'), made = await make(ann.id), l = await row("SELECT * FROM creator_links WHERE created_by='owner'");
    assert.equal(await count('creator_links'), before + 1); assert.equal(String(l.creator_id), String(ann.id)); assert.equal(l.status, 'active');
    assert.equal(made.url, `http://localhost/c/${slug}/${l.campaign}`); assert.match(made.label, /^Link \d{1,2} \w{3,4}$/);
    assert.match(await consolePage('/admin/links'), new RegExp(`<b class="fw5">${made.label}</b>[\\s\\S]*data-copy="${made.url}"|data-copy="${made.url}"`), 'on the Links page before anyone clicks it');
    assert.match(await consolePage(`/admin/creators/${ann.id}`), new RegExp(`data-copy="${made.url}"`), 'on the creator page, ready to copy');
    const ch = await row("SELECT actor FROM config_changes WHERE entity='creator_link' AND entity_id=$1", [l.id]); assert.equal(ch.actor, 'owner');
    const step = async () => (await require('../backend/lib/onboarding').state(s, ann.id)).items.find(i => i.key === 'links').done;
    assert.equal(await step(), false, 'the team making a link does not tick the creator\'s own step');
  });

  await t.test('two presses together make one link; a later press makes the next one', async () => {
    const before = await count('creator_links'), [a, b] = await Promise.all([make(bo.id), make(bo.id)]);
    assert.equal(a.url, b.url); assert.equal(await count('creator_links'), before + 1);
    await old(); const c = await make(bo.id);
    assert.notEqual(c.url, a.url); assert.equal(c.label, a.label + ' 2'); assert.equal(await count('creator_links'), before + 2);
    await old();
  });

  await t.test('who may press it, and when it is refused: nothing is made', async () => {
    const before = await count('creator_links'), reader = await staff('read_only'), member = await staff('member');
    assert.ok([302, 401, 403].includes((await press(ann.id, { who: {} })).status), 'signed out');
    assert.equal((await press(ann.id, { csrf: 'no' })).status, 403, 'no token');
    assert.equal((await press(ann.id, { who: reader, session: reader.v })).status, 403, 'read only');
    assert.doesNotMatch(await (await fetch(base + '/admin/links', { headers: reader })).text(), /data-newlink/, 'and is not offered the button');
    assert.equal((await press('999999')).status, 404); assert.equal((await press('x')).status, 400);
    await pool.query('UPDATE creators SET paused_at=now() WHERE id=$1', [bo.id]);
    const paused = await press(bo.id); assert.equal(paused.status, 409); assert.match((await paused.json()).error, /paused/);
    await pool.query('UPDATE creators SET paused_at=NULL WHERE id=$1', [bo.id]);
    const max = (await links.settings(pool, 0)).max_active_links, have = await count('creator_links', "creator_id=$1 AND NOT is_default AND status<>'archived'", [bo.id]);
    await pool.query("INSERT INTO creator_links(creator_id,label,source,campaign) SELECT $1,'Fill','other','fill-'||n FROM generate_series(1,$2::int) n", [bo.id, max - have]);
    const full = await press(bo.id); assert.equal(full.status, 409); assert.match((await full.json()).error, /already has \d+ active links/);
    await pool.query("DELETE FROM creator_links WHERE label='Fill'");
    assert.equal(await count('creator_links'), before);
    assert.equal((await press(ann.id, { who: member, session: member.v })).status, 200, 'a team member with Links access can');
    await old();
  });

  // Each kind of page that can be the workshop page.
  const sid = (await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id,registration_open) VALUES('Free live workshop','meeting',now()+interval '3 days','Australia/Brisbane',60,false,'scheduled','55501',true) RETURNING id`)).id;
  const blocks = await funnels.create(pool, { name: 'Master', slug: 'master' }); await funnels.addStep(pool, blocks.id, { slug: 'start', kind: 'page' });
  const bv = (await funnels.get(pool, blocks.id)).steps[0].variants[0];
  await funnels.saveDraft(pool, blocks.id, bv.id, { seo: { title: 'Free workshop', description: 'Free' }, blocks: [{ id: 'h', type: 'hero', heading: 'Master page', subheading: '{{creator_name}} sent you here.', button_label: 'Go', button_target: 'form' }, { id: 'f', type: 'form', button_label: 'Save my spot', show_sessions: true, success: 'next_step' }] });
  await funnels.publish(pool, blocks.id);
  const type = await cv.workshopTypes.save(pool, { name: 'Intro', slug: 'intro' });
  await pool.query(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id,registration_open,workshop_type_id) VALUES('Intro','meeting',now()+interval '4 days','Australia/Brisbane',60,false,'scheduled','55502',true,$1)`, [type.id]);
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('pages_html_max_bytes','200000') ON CONFLICT(key) DO UPDATE SET value=excluded.value");
  const html = await pages.createPage(pool, { name: 'Own page', slug: 'own-page', workshopTypeId: type.id });
  const ver = await pages.saveVersion(pool, { stepId: html.step.id, variantId: html.variant.id, source: 'paste', actor: 'owner', env, consentText: 'Yes, contact me.',
    html: '<!doctype html><h1>Own page</h1><p>{{partner.name | "a friend"}}</p><form data-register><input name="first_name"><input name="last_name"><input name="email"><input name="phone"><input type="checkbox" name="consent"> Yes, contact me.<button>Go</button></form>' });
  await pages.publish(pool, html.step.id, html.variant.id, ver.version_id);
  // The creator's own page: built from the workshop type's block template, at /j/<creator>/<type>.
  const own = await funnels.create(pool, { name: 'Creator page', slug: 'creator-page' }); await funnels.addStep(pool, own.id, { slug: 'start', kind: 'page' });
  const club = await cv.workshopTypes.save(pool, { name: 'Club', slug: 'club' });
  await pool.query(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id,registration_open,workshop_type_id) VALUES('Club','meeting',now()+interval '4 days','Australia/Brisbane',60,false,'scheduled','55503',true,$1)`, [club.id]);
  await funnels.update(pool, own.id, { workshop_type_id: String(club.id) }); const ov = (await funnels.get(pool, own.id)).steps[0].variants[0];
  await funnels.saveDraft(pool, own.id, ov.id, { seo: { title: 'Free workshop', description: 'Free' }, blocks: [{ id: 'h', type: 'hero', heading: 'Creator page', subheading: '{{creator.display_name}} invites you.', button_label: 'Go', button_target: 'form' }, { id: 'f', type: 'form', button_label: 'Save my spot', show_sessions: true, success: 'next_step' }] });
  const KINDS = { 'built in page': null, 'block page': blocks.id, 'own HTML page': html.funnel.id, "creator's own page": own.id };
  await t.test('an own HTML page with a workshop type never becomes a blank creator page', async () => {
    await funnels.setDefault(pool, null); const cy = await approve('Cy');
    assert.equal(await count('creator_pages', 'creator_id=$1', [cy.id]), 0);
    await pool.query('INSERT INTO creator_pages(creator_id,workshop_type_id,template_funnel_id) VALUES($1,$2,$3)', [cy.id, type.id, html.funnel.id]); // one made by an earlier release
    const v = await visit('/c/' + await links.liveSlug(pool, cy.id)); assert.equal(v.status, 200); assert.match(v.html, /Are you our next/);
    assert.equal((await visit('/j/' + await links.liveSlug(pool, cy.id))).status, 404);
  });
  let n = 0;
  for (const [kind, master] of Object.entries(KINDS)) for (const keep of [true, false]) {
    await t.test(`${kind}, ${keep ? 'cookies kept' : 'no cookies'}: link, UTM, sign-up and sale all land on the pressed link`, async () => {
      if (master === own.id && keep) await funnels.publish(pool, own.id); // its type's template, so from here every creator has a page
      await funnels.setDefault(pool, master); await old();
      const made = await make(ann.id), l = await row('SELECT * FROM creator_links WHERE campaign=$1 AND creator_id=$2', [made.url.split('/').pop(), ann.id]), email = `buyer${++n}@example.test`;
      const v = await visit(made.url + '?utm_source=newsletter&utm_content=hero&utm_campaign=someone-elses-name', { keep });
      assert.equal(v.status, 200, v.at); assert.match(v.html, kind === 'built in page' ? /Are you our next/ : kind === 'block page' ? /Master page/ : kind === 'own HTML page' ? /Own page/ : /Creator page/);
      if (kind !== 'built in page') assert.match(v.html, kind === "creator's own page" ? /Ann invites you/ : /Ann Creator/, 'the page names the creator');
      const k = await row('SELECT * FROM clicks ORDER BY id DESC LIMIT 1');
      assert.equal(String(k.link_id), String(l.id)); assert.equal(k.counted, true);
      assert.deepEqual([k.utm.utm_source, k.utm.utm_content, k.utm.utm_campaign], ['newsletter', 'hero', 'someone-elses-name'], 'what the visitor brought is kept');
      if (master) { const w = await row('SELECT creator_id,link_id,cookie_id FROM funnel_views ORDER BY id DESC LIMIT 1'); assert.deepEqual([String(w.creator_id), String(w.link_id)], [String(ann.id), String(l.id)], 'the page view is on the same link');
        // The address can be forwarded, so without a cookie it credits the click but never says the viewer is the person who clicked.
        assert.equal(w.cookie_id === k.cookie_id, keep, 'and is the same visitor only when a cookie says so'); }
      const r = await signUp(v, email);
      assert.equal(String(r.creator_id), String(ann.id), 'the sign-up is credited, not left for review'); assert.equal(r.needs_review, false); assert.equal(String(r.link), String(l.id)); assert.equal(r.cookie_id, k.cookie_id);
      assert.ok(await row('SELECT 1 FROM workshop_registrants WHERE registration_id=$1', [r.id]), 'and booked into the session');
      const sale = await buy('j' + n, email); assert.equal(String(sale.creator_id), String(ann.id)); assert.equal(Number(sale.amount), 4850, '5% of 97000 net');
      const d = (await require('../backend/lib/console-pages').linksPage(s, '30', null, false)).links.find(x => x.title === l.label);
      assert.deepEqual([d.clicks, d.signups, d.path], [1, 1, `/c/${slug}/${l.campaign}`], 'Links page');
      const rep = (await require('../backend/lib/portal').report(pool, ann.id, new URLSearchParams(), { read: false })).links.find(x => String(x.id) === String(l.id));
      assert.deepEqual([rep.clicks, rep.registrations], [1, 1], 'what the creator sees');
    });
  }

  await t.test('with no UTM on the address the link fills in its own name', async () => {
    await funnels.setDefault(pool, blocks.id); await old(); const made = await make(ann.id); await visit(made.url);
    assert.equal((await row('SELECT utm FROM clicks ORDER BY id DESC LIMIT 1')).utm.utm_campaign, made.url.split('/').pop());
  });

  await t.test('no credit where none is due: no link, a bot, a paused link, a made up visitor id, and another creator named in the address', async () => {
    for (const keep of [true, false]) {
      const plain = await signUp(await visit('/w?utm_source=newsletter', { keep }), `plain${keep}@example.test`); assert.equal(plain.creator_id, null);
      assert.equal((await buy('plain' + keep, `plain${keep}@example.test`)).creator_id, null);
    }
    await old(); const made = await make(ann.id), l = await row('SELECT id FROM creator_links WHERE campaign=$1 AND creator_id=$2', [made.url.split('/').pop(), ann.id]);
    const counted = await count('counted_clicks'); await visit(made.url, { ua: 'Googlebot/2.1 (+http://www.google.com/bot.html)' }); assert.equal(await count('counted_clicks'), counted);
    await pool.query("UPDATE creator_links SET status='paused',status_reason='Test' WHERE id=$1", [l.id]);
    for (const keep of [true, false]) assert.equal((await signUp(await visit(made.url, { keep }), `paused${keep}@example.test`)).creator_id, null, 'paused link');
    for (const master of Object.values(KINDS)) {
      await funnels.setDefault(pool, master); const tag = String(master);
      const fake = await signUp(await visit(`/w?creator=${slug}&cid=${crypto.randomBytes(32).toString('base64url')}`, { keep: false }), `fake${tag}@example.test`); assert.equal(fake.creator_id, null, 'a made up visitor id');
      await pool.query("UPDATE creator_links SET status='active',status_reason=NULL WHERE id=$1", [l.id]);
      const cid = new URL((await visit(made.url, { keep: false })).at).searchParams.get('cid'); assert.match(cid, /^[\w-]{43}$/);
      const swapped = await signUp(await visit(`/w?creator=${await links.liveSlug(pool, bo.id)}&cid=${cid}`, { keep: false }), `swap${tag}@example.test`); assert.equal(swapped.creator_id, null, 'Ann\'s click with Bo\'s name credits neither');
    }
  });

  await t.test('the read-only reconcile finds nothing wrong in all of the above', async () => {
    const r = await require('../scripts/tracking-reconcile').reconcile(pool);
    assert.deepEqual(r.mismatches, []); assert.equal(r.commissionsChecked, 8); assert.equal(r.creators, 3);
  });
});
