// HTML landing pages, public side.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { token, signSession, readSession } = require('../backend/lib/security');
const pages = require('../backend/lib/html-pages');
const serve = require('../backend/lib/html-serve');
const funnels = require('../backend/lib/funnels');
const customValues = require('../backend/lib/custom-values');
const tracking = require('../backend/lib/tracking');
const { skip, setup, zip } = require('./html-fixtures');

const CSP = 'sandbox allow-scripts allow-forms allow-popups';
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9]);

test('html helpers (pure)', async t => {
  await t.test('headers: exact sandbox CSP; allow-same-origin only with a pages host and yes', () => {
    const h = serve.HEADERS({});
    assert.equal(h['Content-Security-Policy'], CSP);
    assert.equal(h['X-Content-Type-Options'], 'nosniff'); assert.equal(h['Cache-Control'], 'no-store');
    assert.equal(h['Referrer-Policy'], 'strict-origin-when-cross-origin'); assert.equal(h['X-Robots-Tag'], undefined);
    assert.equal(serve.HEADERS({ pages_same_origin: 'yes' })['Content-Security-Policy'], CSP);
    assert.equal(serve.HEADERS({ pages_host: 'https://p.test', pages_same_origin: 'no' })['Content-Security-Policy'], CSP);
    assert.equal(serve.HEADERS({ pages_host: 'https://p.test', pages_same_origin: 'yes' })['Content-Security-Policy'], CSP + ' allow-same-origin');
    assert.equal(serve.HEADERS({}, { preview: true })['X-Robots-Tag'], 'noindex');
    assert.match(serve.ASSET_HEADERS['Content-Security-Policy'], /default-src 'none'.*sandbox/);
  });
  await t.test('26: pages host routing', () => {
    const s = { pages_host: 'https://pages.example.net' };
    assert.equal(serve.hostRoute({}, {}, 'app.test', '/p/x'), null);
    assert.deepEqual(serve.hostRoute(s, {}, 'app.test', '/p/x/y', '?a=1'), { status: 301, location: 'https://pages.example.net/p/x/y?a=1' });
    assert.equal(serve.hostRoute(s, {}, 'app.test', '/admin'), null);
    assert.deepEqual(serve.hostRoute(s, {}, 'pages.example.net', '/admin'), { status: 404 });
    assert.equal(serve.hostRoute(s, {}, 'pages.example.net', '/p/_register'), null);
  });
  await t.test('23: rewritePaths changes only relative references to files of the version', () => {
    const files = ['img/a.png', 'css/s.css', 'img/my pic.png'];
    const html = `<img src="img/a.png?v=1"><img src='./img/a.png'><img src="img/my%20pic.png"><a href="#top">t</a><a href="https://x.test/img/a.png">x</a>
<img src="data:image/png;base64,AA"><a href="mailto:a@b.test">m</a><a href="tel:1">t</a><img src="/img/a.png"><img src="img/none.png">
<img srcset="img/a.png 1x, img/none.png 2x"><div style="background:url('img/a.png')"></div><style>.x{background:url(img/a.png)}</style>
<script>var src = "img/a.png"; el.innerHTML='<img src="img/a.png">'</script><!-- <img src="img/a.png"> --><link href="css/s.css" rel="stylesheet">`;
    const out = serve.rewritePaths(html, files, '/p/_a/K/');
    assert.equal((out.match(/\/p\/_a\/K\/img\/a\.png/g) || []).length, 5);
    assert.ok(out.includes('<img src="/p/_a/K/img/a.png?v=1">'));
    assert.ok(out.includes('/p/_a/K/img/my%20pic.png'));
    assert.ok(out.includes('/p/_a/K/css/s.css'));
    for (const keep of ['href="#top"', 'href="https://x.test/img/a.png"', 'src="data:image/png;base64,AA"', 'href="mailto:a@b.test"', 'href="tel:1"', 'src="/img/a.png"',
      'src="img/none.png"', 'img/none.png 2x', 'var src = "img/a.png"', `innerHTML='<img src="img/a.png">'`, '<!-- <img src="img/a.png"> -->']) assert.ok(out.includes(keep), keep);
  });
  await t.test('29: form hookup by mode; scripts, comments and unmarked forms untouched', () => {
    const html = `<form id="search" action="/s"><input name="q"></form><!-- <form data-register> --><script>var f='<form data-register>'</script>
<form data-register action="https://outside.test/x" method="get" enctype="multipart/form-data" class="signup"><input name="email"></form>`;
    const out = serve.hookForms(html, 'marked', 'TOK"<', 'consent');
    assert.ok(out.includes('<form id="search" action="/s">'));
    assert.ok(out.includes(`<!-- <form data-register> --><script>var f='<form data-register>'</script>`));
    assert.match(out, /<form data-register class="signup" action="\/p\/_register" method="post" enctype="application\/x-www-form-urlencoded"><input type="hidden" name="ca_v" value="TOK&quot;&lt;">/);
    assert.ok(!out.includes('outside.test') && !out.includes('multipart'));
    assert.match(out, /name="ca_hp" tabindex="-1" autocomplete="off"/);
    assert.match(out, /<p role="alert" data-ca-error>Please tick the consent box to continue.<\/p><input name="email">/);
    assert.equal(serve.hookForms(html, 'off', 'T'), html);
    const plain = '<form action="/a"><input name="email"></form><form><input name="x"></form>';
    assert.equal((serve.hookForms(plain, 'first', 'T').match(/ca_v/g) || []).length, 1);
    assert.ok(serve.hookForms(plain, 'first', 'T').startsWith('<form action="/p/_register"'));
    assert.equal(serve.hookForms(plain, 'marked', 'T'), plain);
    assert.ok(!serve.hookForms(plain, 'first', 'T', 'nope').includes('data-ca-error'), 'unknown error codes show nothing');
  });
  await t.test('30: field mapping', () => {
    assert.deepEqual(serve.fieldsOf({ name: 'Mary Jane Smith', email: 'a@b.test', mobile: '0400', consent: 'on', company: 'x' }),
      { first_name: 'Mary Jane', last_name: 'Smith', email: 'a@b.test', phone: '0400', consent: true });
    assert.deepEqual(serve.fieldsOf({ full_name: 'Cher' }), { error: 'name' });
    assert.equal(serve.fieldsOf({ first_name: 'A', last_name: 'B', tel: '1' }).phone, '1');
    assert.equal(serve.fieldsOf({ first_name: 'A', last_name: 'B' }).consent, false);
  });
  await t.test('snippet: config cannot close the script; no element text or input values are read', () => {
    const s = serve.snippet({ page: 'a/b', variant: '</script><script>alert(1)</script>', creator: null, base: '/p/_a/K/', t: 'x', v: 'y' });
    assert.equal((s.match(/<\/script>/g) || []).length, 1);
    assert.ok(!/\.value\b(?!=)|innerText|textContent/.test(s.replace(/i\.value=c\.v/, '')));
  });
  await t.test('split: at total 100 each bucket maps to its variant; paused skipped and the rest scaled', () => {
    const vs = [{ id: 1, weight: 50, published_version_id: 1 }, { id: 2, weight: 30, published_version_id: 1 }, { id: 3, weight: 20, published_version_id: 1 }];
    const ids = Array.from({ length: 400 }, () => token());
    for (const c of ids) { const b = funnels.bucket(c, 7); assert.equal(funnels.choose(vs, c, 7).id, b < 50 ? 1 : b < 80 ? 2 : 3); }
    const paused = vs.map(v => v.id === 2 ? { ...v, paused_at: new Date() } : v), n = { 1: 0, 3: 0 };
    for (const c of ids) n[funnels.choose(paused, c, 7).id]++;
    assert.equal(n[1] + n[3], 400);
    assert.ok(n[1] / 400 > 0.6 && n[1] / 400 < 0.82, `A gets about 50/70 of traffic, got ${n[1]}`);
  });
});

test('html serving', { skip }, async t => {
  const { pool, env, system, store, row, setting, approve } = await setup(t);
  for (const [k, v] of Object.entries({ pages_html_max_bytes: 200000, pages_zip_max_bytes: 200000, pages_zip_max_files: 20, pages_zip_max_unzipped_bytes: 500000 })) await setting(k, v);
  const type = await customValues.workshopTypes.save(pool, { name: 'Sprint', slug: 'sprint' });
  const other = await customValues.workshopTypes.save(pool, { name: 'Other', slug: 'other' });
  await customValues.save(pool, { name: 'Host', value: `<script>alert(1)</script>"'&` });
  await customValues.save(pool, { name: 'Nested', value: '{{custom_values.host}}' });
  let zid = 1000;
  const session = async (typeId, days, open = true) => (await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,zoom_id,status,registration_open,workshop_type_id)
    VALUES('Session','meeting',now()+make_interval(days=>$1),'Australia/Sydney',60,false,$4,'scheduled',$3,$2) RETURNING id`, [days, typeId, open, String(zid++)])).id;
  const s1 = await session(type.id, 3), s2 = await session(type.id, 9), sOther = await session(other.id, 2), closed = await session(type.id, 4, false);
  customValues.invalidate(pool, 'all');
  const CONSENT = 'Yes, contact me about the workshop.';
  const HTML = `<!doctype html><html><head><link rel="stylesheet" href="css/s.css"></head><body>
<h1 title="{{custom_values.host}}">{{custom_values.host}}</h1><p id="n">{{custom_values.nested}}</p><p id="d">{{custom_values.next_session_date}}</p>
<p id="c">{{url.city | "your area"}}</p><p id="p">{{partner.name | "a friend"}}</p><img src="img/hero.png" alt="x"><a href="#top">top</a>
<form data-register><input name="name"><input name="email"><input name="phone"><input type="checkbox" name="consent"> ${CONSENT}<button>Go</button></form>
<script>try{document.cookie}catch(e){}</script></body></html>`;
  const { funnel, step, variant: vA } = await pages.createPage(pool, { name: 'Sprint', slug: 'sprint', workshopTypeId: type.id });
  const z = zip([{ name: 'index.html', data: HTML }, { name: 'css/s.css', data: 'h1{background:url(../img/hero.png)}' }, { name: 'img/hero.png', data: PNG, method: 0 }]);
  const saved = await pages.saveVersion(pool, { stepId: step.id, variantId: vA.id, zip: z, consentText: CONSENT, source: 'zip', actor: 'owner', env });
  await pages.publish(pool, step.id, vA.id, saved.version_id);
  const thanks = await pages.createPage(pool, { funnelId: funnel.id, stepSlug: 'thanks' });
  await pages.saveSettings(pool, thanks.step.id, { form_mode: 'off' });
  const tv = await pages.saveVersion(pool, { stepId: thanks.step.id, variantId: thanks.variant.id, html: '<!doctype html><p>Thanks</p>', source: 'paste', actor: 'owner', env });
  await pages.publish(pool, thanks.step.id, thanks.variant.id, tv.version_id);
  const key = (await row('SELECT public_key FROM html_versions WHERE id=$1', [saved.version_id])).public_key;
  const open = (input = {}) => serve.page(system, { slug: 'sprint', query: {}, cookies: {}, ip: 'iphash', ua: 'test', url: 'https://app.example.test/p/sprint', ...input });
  const views = async () => (await row('SELECT count(*)::int AS n FROM funnel_views')).n;
  const tokenOf = html => /name="ca_v" value="([^"]+)"/.exec(html)[1];

  await t.test('20: live page headers; ca_cid set only when absent', async () => {
    const r = await open();
    assert.equal(r.status, 200);
    assert.equal(r.headers['Content-Security-Policy'], CSP);
    assert.equal(r.headers['X-Content-Type-Options'], 'nosniff'); assert.equal(r.headers['Cache-Control'], 'no-store');
    assert.equal(r.setCookie, true); assert.match(r.cookieId, /^[\w-]{43}$/);
    const again = await open({ cookies: { ca_cid: r.cookieId, ca_admin: 'secret' } });
    assert.equal(again.setCookie, false); assert.equal(again.cookieId, r.cookieId);
    assert.equal((await open({ slug: 'nope' })).status, 404);
    assert.equal((await open({ step: 'missing' })).status, 404);
  });

  await t.test('21 and 22: merge escapes, never rescans, follows the next session, url params and verified creators', async () => {
    const r = await open({ query: { city: 'Perth<b>' } });
    assert.ok(r.html.includes('<h1 title="&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;">&lt;script&gt;alert(1)&lt;/script&gt;&quot;&#39;&amp;</h1>'));
    assert.ok(r.html.includes('<p id="n">{{custom_values.host}}</p>'), 'a value holding a tag renders literally');
    const next = await row('SELECT starts_at FROM workshops WHERE id=$1', [s1]);
    const local = new Intl.DateTimeFormat('en-CA', { timeZone: 'Australia/Sydney' }).format(next.starts_at);
    assert.ok(r.html.includes(`<p id="d">${local}</p>`), local);
    assert.ok(r.html.includes('<p id="c">Perth&lt;b&gt;</p>'));
    assert.ok((await open()).html.includes('<p id="c">your area</p>'));
    assert.ok(r.html.includes('<p id="p">a friend</p>'));
    const cr = await approve('pg-a@example.test', 'pga', 'Ann <b>'), cid = token();
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,'ip','',$3,now()-interval '1 second')", [cr.id, cid, { utm_campaign: 'x' }]);
    assert.ok((await open({ cookies: { ca_cid: cid, ca_ref: cr.code } })).html.includes('<p id="p">Ann &lt;b&gt; Creator</p>'));
    assert.ok((await open({ cookies: { ca_cid: cid, ca_ref: 'someone-else' } })).html.includes('<p id="p">a friend</p>'), 'an unverified ref shows nothing');
    const viaQuery = await open({ query: { creator: cr.code, cid } });
    assert.ok(viaQuery.html.includes('Ann &lt;b&gt;')); assert.notEqual(viaQuery.cookieId, cid, 'an id from the address never becomes the cookie'); assert.equal(viaQuery.setCookie, true);
    assert.ok((await open({ query: { creator: cr.code, cid: token() } })).html.includes('a friend'), 'a cid with no click verifies nothing');
  });

  await t.test('23 and 24: assets rewrite and serve with nosniff and sandbox; unknown key or path is 404', async () => {
    const r = await open();
    assert.ok(r.html.includes(`<img src="/p/_a/${key}/img/hero.png" alt="x">`));
    assert.ok(r.html.includes(`href="/p/_a/${key}/css/s.css"`) && r.html.includes('href="#top"'));
    const a = await serve.asset(pool, key, 'img/hero.png');
    assert.equal(a.status, 200); assert.deepEqual(a.body, PNG);
    assert.equal(a.headers['Content-Type'], 'image/png'); assert.equal(a.headers['X-Content-Type-Options'], 'nosniff');
    assert.match(a.headers['Content-Security-Policy'], /sandbox/); assert.match(a.headers['Cache-Control'], /immutable/);
    assert.equal((await serve.asset(pool, key, 'css/s.css')).headers['Content-Type'], 'text/css; charset=utf-8');
    assert.equal((await serve.asset(pool, token(), 'img/hero.png')).status, 404);
    assert.equal((await serve.asset(pool, key, 'img/none.png')).status, 404);
    assert.equal((await serve.asset(pool, key, '../index.html')).status, 404);
    assert.equal((await serve.asset(pool, 'short', 'img/hero.png')).status, 404);
  });

  await t.test('25: /f on an html step redirects to /p keeping the query; HEAD records no view', async () => {
    assert.equal(await serve.redirectFromF(pool, 'sprint', 'page', '?utm_source=x'), '/p/sprint?utm_source=x');
    assert.equal(await serve.redirectFromF(pool, 'sprint', 'thanks', ''), '/p/sprint/thanks');
    const n = await views();
    await open({ record: false });
    assert.equal(await views(), n);
  });

  await t.test('27: a view writes one funnel_views row and one touch; an internal view writes no touch', async () => {
    const touches = async () => (await row('SELECT count(*)::int AS n FROM touches')).n;
    const n = await views(), tn = await touches();
    const url = 'https://app.example.test/p/sprint?utm_source=google&utm_campaign=spring&gclid=G1&email=leak@x.test';
    const r = await open({ url, query: { utm_source: 'google' } });
    assert.equal(await views(), n + 1); assert.equal(await touches(), tn + 1);
    const touch = await row('SELECT * FROM touches ORDER BY id DESC LIMIT 1');
    assert.equal(touch.kind, 'funnel'); assert.equal(touch.utm_campaign, 'spring'); assert.equal(touch.gclid, 'G1');
    assert.equal(String(touch.funnel_view_id), String(r.viewId)); assert.equal(String(touch.medium_id), String(vA.id));
    assert.equal(touch.session_source, tracking.sessionSource({ kind: 'funnel', utm_source: 'google', utm_campaign: 'spring', gclid: 'G1' }));
    assert.ok(!touch.url.includes('leak'));
    await open({ url: 'https://app.example.test/p/sprint' });
    assert.equal(await touches(), tn + 1);
  });

  await t.test('28: beacons store each scroll depth once, cap clicks, ignore bad tokens, store no values', async () => {
    const r = await open(), t0 = tokenOf(r.html), ev = b => serve.event(system, JSON.stringify(b), 'ip', { limited: () => false });
    assert.match(r.html, /window\.caPage=/);
    for (const d of [25, 25, 50, 100, 33]) assert.equal((await ev({ t: t0, k: 'scroll', d })).status, 204);
    const scrolls = (await pool.query('SELECT depth FROM page_events WHERE view_id=$1 AND kind=$2 ORDER BY depth', [r.viewId, 'scroll'])).rows.map(x => x.depth);
    assert.deepEqual(scrolls, [25, 50, 100]);
    for (let i = 0; i < serve.EVENTS_PER_VIEW + 5; i++) await ev({ t: t0, k: 'click', x: 'cta' });
    assert.equal((await row("SELECT count(*)::int AS n FROM page_events WHERE view_id=$1 AND kind='click'", [r.viewId])).n, serve.EVENTS_PER_VIEW);
    const before = (await row('SELECT count(*)::int AS n FROM page_events')).n;
    assert.equal((await ev({ t: t0 + 'x', k: 'scroll', d: 75 })).status, 204);
    assert.equal((await ev({ t: signSession({ role: 'page_view', view: null }, env.HMAC_KEY), k: 'scroll', d: 75 })).status, 204);
    assert.equal((await serve.event(system, 'x'.repeat(3000), 'ip', { limited: () => false })).status, 204);
    assert.equal((await serve.event(system, '{bad', 'ip', { limited: () => false })).status, 204);
    assert.equal((await row('SELECT count(*)::int AS n FROM page_events')).n, before);
    const ev2 = await pages.events(pool, step.id, '30');
    assert.equal(ev2[0].top_clicks[0].target, 'cta');
  });

  await t.test('31 to 37: register from the signed token alone, consent text from the version, sessions, errors, next step', async () => {
    const cr = await approve('pg-b@example.test', 'pgb', 'Bo'), cid = token();
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,ts) VALUES($1,$2,'ip','',$3,now()-interval '1 second')", [cr.id, cid, { utm_campaign: 'x' }]);
    const page = await open({ cookies: { ca_cid: cid, ca_ref: cr.code } }), tok = tokenOf(page.html);
    const calls = [];
    const registerFn = (a, c, ip, o) => { calls.push({ a, c, o }); return store.register(a, c, ip); };
    const reg = (b, extra = {}) => serve.register(system, { body: { ca_v: tok, name: 'Sam Lee', email: 'sam@example.test', phone: '0400111222', consent: 'on', ...b }, ip: 'iphash', registerFn, limited: () => false, ...extra });
    assert.deepEqual(await reg({ consent: '' }), { status: 303, location: '/p/sprint?ca_error=consent', error: 'consent' });
    assert.equal((await reg({ name: 'Sam' })).location, '/p/sprint?ca_error=name');
    assert.equal((await reg({ email: 'bad' })).location, '/p/sprint?ca_error=details');
    assert.equal((await reg({ workshop_id: String(sOther) })).location, '/p/sprint?ca_error=closed');
    assert.equal((await reg({ workshop_id: String(closed) })).location, '/p/sprint?ca_error=closed');
    assert.equal((await reg({}, { limited: () => true })).location, '/p/sprint?ca_error=wait');
    const regs = async () => (await row('SELECT count(*)::int AS n FROM registrations')).n, n0 = await regs();
    assert.deepEqual(await reg({ ca_hp: 'bot' }), { status: 200, thanks: true });
    await assert.rejects(reg({ ca_v: 'forged.token' }), e => e.status === 400);
    const data = JSON.parse(Buffer.from(tok.split('.')[0], 'base64url'));
    const swapped = Buffer.from(JSON.stringify({ ...data, variant: '999' })).toString('base64url') + '.' + tok.split('.')[1];
    await assert.rejects(reg({ ca_v: swapped }), e => e.status === 400);
    await assert.rejects(reg({ ca_v: signSession({ ...data }, env.HMAC_KEY, Date.now() - 13 * 3600000) }), e => e.status === 400);
    assert.equal(await regs(), n0, 'no failed submit stored anything');
    assert.equal(calls.length, 0);

    const ok = await reg({ consent_text: 'I agree to anything', workshop_id: '' });
    assert.equal(ok.status, 303);
    assert.equal(calls[0].o.workshopId, Number(s1), 'absent workshop_id uses the type next session');
    assert.deepEqual(calls[0].c, { ca_cid: cid, ca_ref: cr.code }, 'Origin null and no cookies: who comes from the token');
    const r = await row('SELECT * FROM registrations WHERE id=$1', [ok.id]);
    assert.equal(String(r.funnel_variant_id), String(vA.id));
    assert.equal(String(r.creator_id), String(cr.id), 'credit follows the existing click rule');
    assert.equal(JSON.parse(system.privacy.decrypt(r.payload_enc, 'registrations.payload_enc')).consent_text, CONSENT);
    assert.equal((await row("SELECT count(*)::int AS n FROM admin_audit WHERE action='page registration' AND target=$1", [String(ok.id)])).n, 1);
    assert.ok(ok.location.startsWith('https://app.example.test/f/_join?t='));
    const hop = serve.joinHop(env, ok.joinToken);
    assert.equal(hop.location, '/p/sprint/thanks'); assert.equal(funnels.readJoin(env, hop.cookie, { ca_cid: cid }), ok.id);
    assert.equal(serve.joinHop(env, ok.joinToken, Date.now() + 31 * 60000), null);
    assert.equal(serve.joinHop(env, signSession({ role: 'join', registrant: '1', next: 'https://evil.test' }, env.HMAC_KEY)), null);
    await reg({ email: 'second@example.test', workshop_id: String(s2) });
    assert.equal(calls.at(-1).o.workshopId, Number(s2));
    assert.equal((await row('SELECT count(*)::int AS n FROM commissions')).n, 0, 'a page never writes money');

    // Last step of a funnel: plain thank-you page.
    const tPage = await open({ step: 'thanks' });
    assert.ok(!tPage.html.includes('ca_v" value'), 'form setting off hooks nothing');
    const solo = await pages.createPage(pool, { name: 'Solo', slug: 'solo' });
    const sv = await pages.saveVersion(pool, { stepId: solo.step.id, variantId: solo.variant.id, html: HTML.replace('{{custom_values.next_session_date}}', ''), consentText: CONSENT, source: 'paste', actor: 'owner', env });
    await pages.publish(pool, solo.step.id, solo.variant.id, sv.version_id);
    const sp = await open({ slug: 'solo' });
    const done = await serve.register(system, { body: { ca_v: tokenOf(sp.html), first_name: 'Al', last_name: 'Bo', email: 'al@example.test', tel: '0400999888', consent: 'on' }, ip: 'iphash', limited: () => false });
    assert.equal(done.thanks, true);
    assert.equal(String((await row('SELECT funnel_variant_id FROM registrations WHERE id=$1', [done.id])).funnel_variant_id), String(solo.variant.id));
  });

  await t.test('36: an error return shows the alert inside the form and records no view', async () => {
    const n = await views();
    const r = await open({ error: 'consent' });
    assert.match(r.html, /<p role="alert" data-ca-error>Please tick the consent box to continue.<\/p>/);
    assert.equal(await views(), n);
    assert.equal(readSession(tokenOf(r.html), env.HMAC_KEY).view, null);
  });

  await t.test('preview renders any version, records nothing, and its form answers preview only', async () => {
    const draft = await pages.saveVersion(pool, { stepId: step.id, variantId: vA.id, html: HTML.replace('<h1', '<h1 id="draft"'), consentText: CONSENT, source: 'paste', actor: 'owner', env });
    const n = await views(), t0 = pages.previewToken(env, draft.version_id);
    const p = await serve.preview(system, t0);
    assert.equal(p.status, 200); assert.ok(p.html.includes('id="draft"')); assert.equal(p.headers['X-Robots-Tag'], 'noindex');
    assert.equal(p.headers['Content-Security-Policy'], CSP);
    assert.equal(await views(), n);
    assert.deepEqual(await serve.register(system, { body: { ca_v: tokenOf(p.html) }, ip: 'x' }), { status: 200, preview: true });
    assert.ok(!(await open()).html.includes('id="draft"'), 'the live page still serves the published version');
    assert.equal((await serve.preview(system, t0, { now: Date.now() + 11 * 60000 })).status, 404);
  });

  await t.test('13 and 14: pause, proportional split, stickiness through weight changes, rebucket when paused', async () => {
    const vB = await pages.duplicate(pool, step.id, vA.id, {}), vC = await pages.duplicate(pool, step.id, vA.id, {});
    for (const v of [vB, vC]) await pages.publish(pool, step.id, v.id, v.html_version_id);
    await pages.setSplit(pool, step.id, { [vA.id]: 34, [vB.id]: 33, [vC.id]: 33 });
    const served = async cid => (await open({ cookies: { ca_cid: cid } })).variantId;
    let cid, first;
    for (let i = 0; i < 50 && first !== Number(vB.id); i++) { cid = token(); first = await served(cid); }
    assert.equal(first, Number(vB.id));
    await pages.setSplit(pool, step.id, { [vA.id]: 10, [vB.id]: 10, [vC.id]: 80 });
    assert.equal(await served(cid), Number(vB.id), 'sticky after the split changed');
    await pages.pause(pool, step.id, vB.id);
    assert.equal((await row('SELECT action FROM admin_audit ORDER BY id DESC LIMIT 1')).action, 'page variant paused');
    const moved = await served(cid);
    assert.ok([Number(vA.id), Number(vC.id)].includes(moved), 'a paused variation is rebucketed');
    for (let i = 0; i < 20; i++) assert.notEqual(await served(token()), Number(vB.id));
    await pages.resume(pool, step.id, vB.id);
    assert.equal(await served(cid), moved, 'still sticky on the variation it moved to');
    await pages.pause(pool, step.id, vA.id); await pages.pause(pool, step.id, vB.id); await pages.pause(pool, step.id, vC.id);
    assert.equal((await open()).status, 404, 'nothing live gives 404');
  });
});
