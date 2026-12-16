// The built-in workshop page (/w) is the AI Distribution workforce page: org chart, voice intros and the reveal, served from
// this app under its own CSP, with every call to action opening the workshop sign-up instead of a call booking.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { cleanApplication } = require('../backend/lib/input');
const hasPostgres = spawnSync('initdb', ['--version']).status === 0;
const AGENTS = ['executive', 'prospector', 'ig-setter', 'inbox-closer', 'sales-trainer', 'content-engine', 'social-media-manager', 'full-stack-media', 'bot-builder', 'mentor'];

test('workshop landing page', { skip: !process.env.TEST_DATABASE_URL && !hasPostgres ? 'Set TEST_DATABASE_URL or install local PostgreSQL binaries' : false }, async t => {
  let dir, config, control, pool, server;
  const schema = 'wland_' + crypto.randomBytes(8).toString('hex');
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
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-wland-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config);
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'landing-key-'.repeat(3), ADMIN_PASSWORD: 'owner-' + crypto.randomBytes(6).toString('hex'), PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`;
  const get = (route, headers = {}) => fetch(base + route, { redirect: 'manual', headers });
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const store = server.system.store;
  const creator = (await store.approve((await store.apply(cleanApplication({ first_name: 'Ann', last_name: 'Creator', email: 'ann@example.com', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/ann', audience: '1k to 10k' }] }), 'ip')).id)).creator;
  const session = await row(`INSERT INTO workshops(title,zoom_kind,starts_at,timezone,duration_minutes,zoom_sends_emails,status,zoom_id,registration_open)
    VALUES('Free live workshop','meeting',now()+interval '3 days','Australia/Brisbane',60,false,'scheduled','55501',true) RETURNING id`);
  const inputs = html => [...html.matchAll(/<input\b[^>]*>/g)].map(m => ({ name: /name="([^"]*)"/.exec(m[0])?.[1], value: /value="([^"]*)"/.exec(m[0])?.[1] ?? '', type: /type="([^"]*)"/.exec(m[0])?.[1] }));

  await t.test('/w is the workforce page: org chart, voice intros and reveal, with no call booking anywhere', async () => {
    const res = await get('/w');
    assert.equal(res.status, 200);
    const csp = res.headers.get('content-security-policy'), html = await res.text();
    for (const s of ['Are you our next', 'class="mill">millionaire?', 'A business like this needs ten people.', 'id="reveal"', 'Meet the workforce', 'id="org"', 'The org chart.', 'id="tierTop"', 'id="depts"', 'id="roster"', 'Nothing goes out without your yes.', 'This is happening<br>with or without you.', 'id="sheet"', 'id="dock"'])
      assert.ok(html.includes(s), s);
    assert.doesNotMatch(html, /leadconnectorhq|2hTFEMJp3moitZDknDOT|Book a demo call|Book my demo call/);
    // Every call to action scrolls to the sign-up form on this page.
    assert.equal([...html.matchAll(/<a class="btn solid[^"]*" href="#register">Save my (?:free )?spot<\/a>/g)].length, 3);
    // The page CSP stays as strict as before: no inline script, style element or style attribute, audio from this app only.
    assert.doesNotMatch(csp, /unsafe-inline/); assert.match(csp, /media-src 'self'/);
    assert.doesNotMatch(html, /<script(?![^>]*\bsrc=)[^>]*>|<style\b|\sstyle="/);
    const js = /<script src="(\/workshop\.js\?v=[0-9a-f]{10})" defer><\/script>/.exec(html)?.[1], css = /<link rel="stylesheet" href="(\/workshop\.css\?v=[0-9a-f]{10})">/.exec(html)?.[1];
    assert.ok(js && css, 'versioned page script and stylesheet');
    const code = await (await get(js)).text();
    assert.doesNotMatch(code, /leadconnectorhq/);
    assert.match(code, /'\/audio\/workforce\/' \+ k \+ '\.mp3/); assert.match(code, /'\/audio\/workforce\/reveal\.mp3/); assert.match(code, /'\/img\/workforce\/bot-' \+ k \+ '\.webp/);
    for (const k of AGENTS) assert.ok(code.includes(`k:'${k}'`), k);
    assert.match(await (await get(css)).text(), /\.stage\{/);
  });

  await t.test('assets are served by this app with their content types and the static cache headers', async () => {
    const check = async (route, type) => {
      const res = await get(route); assert.equal(res.status, 200, route); assert.equal(res.headers.get('content-type'), type, route);
      assert.equal(res.headers.get('cache-control'), 'public, max-age=86400', route); assert.ok((await res.arrayBuffer()).byteLength > 1000, route);
    };
    for (const k of AGENTS) { await check(`/img/workforce/bot-${k}.webp?v=3`, 'image/webp'); await check(`/audio/workforce/${k}.mp3?v=9`, 'audio/mpeg'); }
    await check('/audio/workforce/reveal.mp3?v=1', 'audio/mpeg'); await check('/workshop.css', 'text/css'); await check('/workshop.js', 'text/javascript');
    // iPhone Safari asks for byte ranges before it plays audio.
    const part = await get('/audio/workforce/executive.mp3', { Range: 'bytes=0-99' });
    assert.equal(part.status, 206); assert.equal((await part.arrayBuffer()).byteLength, 100);
  });

  await t.test('the sign-up form posts the same fields as before, with the next session and the creator line', async () => {
    const click = await get(`/c/${creator.code}?utm_source=instagram`);
    assert.equal(click.status, 302);
    const jar = click.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
    const html = await (await get(click.headers.get('location'), { Cookie: jar })).text();
    assert.match(html, /Shared by Ann Creator/); assert.match(html, /class="init"[^>]*><svg/);
    assert.match(html, /<p class="when"><span class="live" aria-hidden="true"><\/span>Free live workshop<br><time datetime="[^"]+">[^<]+<\/time>/);
    assert.match(html, /<form id="registration" action="\/api\/register" method="post">/);
    const fields = inputs(html.slice(html.indexOf('<form id="registration"'), html.indexOf('</form>')));
    assert.deepEqual(fields.map(f => f.name), ['creator_code', 'cid', 'workshop_id', 'first_name', 'last_name', 'email', 'phone', 'company', 'referral_code', 'consent']);
    const v = Object.fromEntries(fields.map(f => [f.name, f.value]));
    assert.equal(v.creator_code, creator.code); assert.match(v.cid, /^[\w-]{43}$/); assert.equal(v.workshop_id, String(session.id)); assert.ok(!v.referral_code, 'R-25, T-A5: the page never types the code for anyone');
    assert.equal(fields.find(f => f.name === 'consent').type, 'checkbox');
    assert.match(html, /<script src="\/system\.js" defer><\/script>/, 'the shared form script submits it');
    // What system.js sends: the form fields, the consent tick as a boolean and the page query as utm.
    const body = { ...v, company: '', first_name: 'Lee', last_name: 'Visitor', email: 'lee@example.com', phone: '0400777888', consent: true, utm: { utm_source: 'instagram' } };
    const res = await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: jar }, body: JSON.stringify(body) });
    assert.equal(res.status, 200);
    const r = await row('SELECT * FROM registrations ORDER BY id DESC LIMIT 1');
    assert.equal(String(r.creator_id), String(creator.id), 'credited to the referring creator');
    const saved = JSON.parse(server.system.privacy.decrypt(r.payload_enc, 'registrations.payload_enc'));
    assert.equal(saved.consent, true); assert.equal(saved.consent_text, 'I agree to AI Distribution contacting me about the workshop by email and text.'); assert.ok(saved.consent_at);
    assert.equal((await fetch(base + '/api/register', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, email: 'no@example.com', consent: false }) })).status, 400);
  });

  await t.test('with no open session the page still takes the sign-up and promises no link', async () => {
    await pool.query("UPDATE workshops SET registration_open=false WHERE id=$1", [session.id]);
    const html = await (await get('/w')).text();
    assert.match(html, /Free\. Live on Zoom\./); assert.match(html, /We email you when the next session is set\./);
    assert.doesNotMatch(html, /name="workshop_id"/); assert.match(html, /id="org"/);
  });
});
