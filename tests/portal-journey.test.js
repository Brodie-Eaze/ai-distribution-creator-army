// Both portals in a real browser: every link pressed inside a page opens deeper in the same menu section, on the click, on Reload and on the way back.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const creatorSession = require('./creator-session');

const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'google-chrome', 'chromium'].find(c => c.startsWith('/') ? fs.existsSync(c) : spawnSync(c, ['--version']).status === 0);
const skip = !process.env.TEST_DATABASE_URL ? 'Set TEST_DATABASE_URL' : !chrome ? 'Needs Chrome' : false;

test('portal journeys: a link in a page never changes the menu section', { skip }, async t => {
  const schema = 'journey_' + crypto.randomBytes(8).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-journey-'));
  const control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  let pool, server, browser, ws;
  t.after(async () => {
    ws?.close();
    if (browser && browser.exitCode === null) { const gone = new Promise(r => browser.once('exit', r)); browser.kill(); await gone; }
    if (server) { server.closeAllConnections(); await new Promise(r => server.close(r)); }
    await pool?.end();
    await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'journey-key-'.repeat(4), ADMIN_PASSWORD: 'journey-password', PUBLIC_URL: 'http://localhost', UPLOAD_DIR: path.join(dir, 'up') };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, store = new Store(pool, privacy(env));
  const a = await store.apply(cleanApplication({ first_name: 'Ana', last_name: 'Synthetic', email: 'ana@example.test', phone: '0400111222', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/x', audience: '1k to 10k' }], niche: 'Business' }), 'ip');
  const approved = await store.approve(a.id);
  await pool.query('UPDATE creators SET quiz_passed_at=now(),agreement_accepted_at=now() WHERE id=$1', [approved.creator.id]);
  await hub.saveItem(pool, 'content', { title: 'Journey post', body: 'Caption', platform: 'any', published: 'on' });
  const cookies = r => r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const login = await fetch(base + '/admin', { redirect: 'manual' });
  const ok = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Cookie: cookies(login) }, body: JSON.stringify({ password: 'journey-password', csrf: /name="csrf" value="([a-f0-9]+)"/.exec(await login.text())[1] }) });
  assert.equal(ok.status, 303);

  // A throwaway profile that can reach this server and nothing else.
  browser = spawn(chrome, ['--headless=new', '--no-first-run', '--disable-gpu', ...(process.env.CI ? ['--no-sandbox'] : []), '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const port = await new Promise((res, rej) => { let s = ''; browser.stderr.on('data', d => { const m = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(s += d); if (m) res(m[1]); }); browser.once('exit', () => rej(new Error('Chrome stopped: ' + s))); browser.once('error', rej); });
  const page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => x.type === 'page');
  ws = new WebSocket(page.webSocketDebuggerUrl); await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const waiting = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { const [r, j] = waiting.get(m.id); waiting.delete(m.id); m.error ? j(new Error(m.error.message)) : r(m.result); } };
  const send = (method, params = {}) => new Promise((r, j) => { waiting.set(++n, [r, j]); ws.send(JSON.stringify({ id: n, method, params })); });
  const run = async js => { const r = await send('Runtime.evaluate', { expression: js, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  const until = async (js, what) => { for (let i = 0; i < 100; i++) { if (await run(js).catch(() => false)) return; await new Promise(r => setTimeout(r, 50)); } assert.fail('Timed out: ' + what); };
  for (const c of cookies(ok).split('; ')) { const i = c.indexOf('='); await send('Network.setCookie', { name: c.slice(0, i), value: c.slice(i + 1), url: base }); }
  for (const c of (await creatorSession(pool, env, approved.dashboard)).split('; ')) { const i = c.indexOf('='); await send('Network.setCookie', { name: c.slice(0, i), value: c.slice(i + 1), url: base }); }
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  // Does something that loads a page, or opens a kit post over this one, then says which menu item is lit.
  const load = async (js, what) => { await run('window.old=1'); await run(`setTimeout(()=>{${js}})`); await until("!!document.querySelector('dialog.px[open]')||!window.old&&document.readyState==='complete'&&!!document.querySelector('.side .ri')", what); return lit(); };
  const lit = () => run("document.querySelector('.side .ri[aria-current] .tip')?.textContent||'nothing'");
  const press = sel => `document.querySelector(${JSON.stringify(sel)}).click()`;
  const links = root => run(`[...new Set([...document.querySelectorAll('main a[href^="${root}"]')].filter(a=>a.offsetParent&&!a.target&&!a.hasAttribute('download')&&!a.closest('.crumb')&&a.dataset.gf===undefined&&!a.getAttribute('href').includes('#')&&!/export|[.]csv|print/.test(a.href)&&a.href!==location.href).map(a=>a.getAttribute('href')))]`);

  for (const root of ['/admin', '/hub']) {
    await send('Page.navigate', { url: base + root }); await until(`document.readyState==='complete'&&location.pathname===${JSON.stringify(root)}&&!!document.querySelector('.side .ri')`, root);
    const menu = await run("[...document.querySelectorAll('.side .ri')].map(a=>[a.querySelector('.tip').textContent,a.getAttribute('href')])");
    assert.ok(menu.length >= 8, `${root} menu`);
    let pressed = 0;
    for (const [name, href] of menu) {
      const start = () => load(press(`.side .ri[href="${href}"]`), name);
      assert.equal(await start(), name);
      for (const first of await links(root)) {
        await start(); if (!await run(`!!document.querySelector('main a[href="${first}"]')`)) continue;
        assert.equal(await load(press(`main a[href="${first}"]`), first), name, `${name} > ${first}`); pressed++;
        if (await run("!!document.querySelector('dialog.px[open]')")) { await run("document.querySelector('dialog.px [data-close]').click()"); await until('!history.state?.peek', 'closed'); continue; }
        if (await run("!!document.querySelector('.crumb .cb')")) { assert.equal(await load(press('.crumb .cb'), 'Back'), name, `Back from ${first} stays in ${name}`); await start(); await load(press(`main a[href="${first}"]`), first); }
        else assert.ok(await run(`location.pathname===${JSON.stringify(href.split('?')[0])}`), `${name} > ${first} has no Back`);
        const next = (await links(root)).find(x => x !== first && x !== href);
        if (next) { assert.equal(await load(press(`main a[href="${next}"]`), next), name, `${name} > ${first} > ${next}`); const at = await run('location.href'), over = await run("!!document.querySelector('dialog.px[open]')"); await run('setTimeout(()=>history.back())'); await until(`(${over}?!document.querySelector('dialog.px[open]'):location.href!==${JSON.stringify(at)})&&document.readyState==='complete'&&!!document.querySelector('.side .ri')`, 'back'); assert.equal(await lit(), name, `back from ${next} to ${first}`); }
        assert.equal(await load('location.reload()', 'reload'), name, `${name} > ${first}, reloaded`);
      }
    }
    assert.ok(pressed >= 5, `${root}: only ${pressed} links were there to press`);
  }
  // Opened from an email or a bookmark, every creator page still lights one item.
  for (const p of ['/hub/start', '/hub/agreement', '/hub/workshops', '/hub/links', '/hub/rules', '/hub/kit']) { await send('Page.navigate', { url: base + p }); await until(`document.readyState==='complete'&&location.pathname===${JSON.stringify(p)}&&!!document.querySelector('.side')`, p); assert.notEqual(await lit(), 'nothing', p); }

  // Whole journeys: each is walked by pressing what is on screen, and each ends back where it began.
  const open = async p => { await send('Page.navigate', { url: base + p }); await until(`document.readyState==='complete'&&location.pathname===${JSON.stringify(p)}&&!!document.querySelector('.side .ri')`, p); };
  const at = () => run('location.pathname');
  const named = (text, within = 'body') => `[...document.querySelectorAll(${JSON.stringify(within + ' a,' + within + ' button')})].find(x=>x.textContent.trim().startsWith(${JSON.stringify(text)})&&x.offsetParent).click()`;
  const go = async (text, within) => { await load(named(text, within), text); return at(); };
  const type = (sel, v) => run(`{const f=document.querySelector(${JSON.stringify(sel)});f.value=${JSON.stringify(v)};f.dispatchEvent(new Event('input',{bubbles:true}))}`);

  await t.test('a piece: brief, upload, approved, told, posted, back to the plan', async () => {
    const item = (await pool.query("INSERT INTO plan_items(creator_id,title,brief,platform,sent_at) VALUES($1,'Journey piece','Say hello','tiktok',now()) RETURNING id", [approved.creator.id])).rows[0].id;
    const photo = path.join(dir, 'clip.png'); fs.writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'));
    await open('/hub/plan'); await load(press(`main a[href="/hub/plan/${item}"]`), 'the piece');
    await run(named('Upload for approval', 'main')); await until("!!document.querySelector('#send[open]')", 'the upload sheet');
    const { root: doc } = await send('DOM.getDocument', {}), { nodeId } = await send('DOM.querySelector', { nodeId: doc.nodeId, selector: '#send input[type=file]' });
    await send('DOM.setFileInputFiles', { nodeId, files: [photo] }); await until("!document.querySelector('#send .sx-view').hidden", 'the picture');
    await type('#send [name=caption]', 'My caption'); await run(named('Send for approval', '#send')); await until("!document.querySelector('#send .sx-done').hidden", 'sent for approval');
    assert.equal(await go('See where it is up to', '#send'), `/hub/plan/${item}`); assert.equal(await lit(), 'Your plan');
    const draft = (await pool.query('SELECT id FROM plan_drafts WHERE plan_item_id=$1', [item])).rows[0].id;
    await open('/admin/drafts'); assert.equal(await go('Start reviewing', 'main'), `/admin/drafts/${draft}`); assert.equal(await go('Approve', 'main'), '/admin/drafts', 'the queue is done, so it ends on the list');
    await open('/hub'); await run("document.querySelector('#bellBtn').click()"); assert.equal(await go('Journey piece is approved', '#bellPop'), `/hub/plan/${item}`, 'the bell opens the piece');
    await type('main input[name=url]', 'https://www.tiktok.com/@x/video/7000000000000000001'); assert.equal(await go('Mark as posted', 'main'), `/hub/plan/${item}`);
    assert.equal(await go('Back to your plan', 'main'), '/hub/plan'); assert.equal(await lit(), 'Your plan');
  });

  await t.test('payout details are added on Earnings and end on Earnings', async () => {
    await open('/hub/payouts'); await run(named('Add payout details', 'main')); await until("!!document.querySelector('#detsheet[open]')", 'the form');
    await type('#detsheet [name=account_name]', 'Ana Synthetic'); await type('#detsheet [name=bsb]', '123-456'); await type('#detsheet [name=account_number]', '12345678');
    assert.equal(await go('Save payout details', '#detsheet'), '/hub/payouts'); assert.match(await run("document.querySelector('.v-pdr').textContent"), /ending 678/);
  });

  await t.test('an open kit piece closes on Back and leaves the kit under it', async () => {
    await open('/hub'); await load(press('.side .ri[href="/hub/content"]'), 'kit');
    const shut = "!document.querySelector('dialog.px')?.open&&location.pathname==='/hub/content'", up = async () => { await run("document.querySelector('.kgrid a[href^=\"/hub/content/\"]').click()"); await until("!!document.querySelector('dialog.px[open]')", 'the piece'); };
    await up(); await run('history.back()'); await until(shut, 'Back closes it'); assert.equal(await lit(), 'Content kit');
    await up(); await run("document.querySelector('dialog.px [data-close]').click()"); await until(shut + '&&!history.state?.peek', 'Close closes it'); await run('setTimeout(()=>history.back())'); await until("location.pathname==='/hub'", 'one Back is enough, so nothing extra was left behind');
  });

  await t.test('a note from the team opens where you are', async () => {
    await hub.saveItem(pool, 'announcement', { title: 'Journey note', body: 'Read me', published: 'on' });
    await open('/hub/results'); await run("document.querySelector('#bellBtn').click()"); await run(named('Journey note', '#bellPop')); await until("/Read me/.test(document.querySelector('dialog.v-sheet[open]')?.textContent)", 'the note'); assert.equal(await at(), '/hub/results');
  });
});
