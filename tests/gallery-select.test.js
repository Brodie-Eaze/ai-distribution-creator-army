// Creators gallery in a real browser: ticking tiles must not change their size, must show, and a bulk action must touch only the ticked creators.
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

const chrome = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'google-chrome', 'chromium'].find(c => c.startsWith('/') ? fs.existsSync(c) : spawnSync(c, ['--version']).status === 0);
const skip = !process.env.TEST_DATABASE_URL ? 'Set TEST_DATABASE_URL' : !chrome ? 'Needs Chrome' : false;

test('gallery selection: size, look and scope', { skip }, async t => {
  const schema = 'gallery_' + crypto.randomBytes(8).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-gallery-'));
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
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'gallery-key-'.repeat(4), ADMIN_PASSWORD: 'gallery-password', PUBLIC_URL: 'http://localhost' };
  server = await createServer({ pool, env, log: () => {} });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`, store = new Store(pool, privacy(env));
  const ids = [];
  for (const first of ['Ana', 'Ben', 'Cleo', 'Dev']) {
    const a = await store.apply(cleanApplication({ first_name: first, last_name: 'Synthetic', email: `${first}@example.test`, phone: '0400111222', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/x', audience: '1k to 10k' }], niche: 'Business' }), 'ip');
    ids.push(String((await store.approve(a.id)).creator.id));
  }
  const cookies = r => r.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const login = await fetch(base + '/admin', { redirect: 'manual' });
  const ok = await fetch(base + '/admin/login', { method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/json', Cookie: cookies(login) }, body: JSON.stringify({ password: 'gallery-password', csrf: /name="csrf" value="([a-f0-9]+)"/.exec(await login.text())[1] }) });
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
  const open = async () => { await run('window.old=1'); await send('Page.navigate', { url: base + '/admin/creators?v=gallery' }); await until("!window.old&&document.readyState==='complete'&&document.querySelectorAll('.v-tile [data-cs]').length===4", 'gallery'); };
  // Real mouse clicks, so something lying over the tick would fail the test too.
  const click = async sel => {
    const p = await run(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});e.scrollIntoView({block:'center'});const r=e.getBoundingClientRect();return{x:r.x+r.width/2,y:r.y+r.height/2}})()`);
    for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) await send('Input.dispatchMouseEvent', { type, ...p, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 });
  };
  const tick = i => click(`.v-tile [data-cs="${ids[i]}"]`);
  const state = async () => { await new Promise(r => setTimeout(r, 300)); return run(`Object.fromEntries([...document.querySelectorAll('.v-tile')].filter(t=>t.querySelector('[data-cs]')).map(t=>{const b=t.querySelector('[data-cs]'),s=getComputedStyle(b),r=t.getBoundingClientRect();return[b.dataset.cs,{w:Math.round(r.width),h:Math.round(r.height),cell:Math.round(parseFloat(getComputedStyle(t.parentElement).gridTemplateColumns)),pressed:b.getAttribute('aria-pressed'),shown:s.opacity==='1'&&s.color!=='rgba(0, 0, 0, 0)'&&s.backgroundColor!==s.color}]}))`); };
  const chosen = () => run("document.querySelector('#vbarIds').value.split(',').filter(Boolean).sort().join()");
  const key = list => list.map(i => ids[i]).sort().join();

  for (const [width, height] of [[390, 844], [1440, 900]]) {
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    await open();
    const before = await state();
    const check = async (list, what) => {
      const now = await state();
      assert.equal(await chosen(), key(list), what);
      ids.forEach((id, i) => {
        assert.deepEqual([now[id].w, now[id].h], [before[id].w, before[id].h], `${width}: ${what}: tile ${i} kept its size`);
        assert.equal(now[id].w, now[id].cell, `${width}: tile ${i} fills its grid cell`);
        assert.equal(now[id].pressed, String(list.includes(i)), `${width}: ${what}: tile ${i} state`);
        if (list.includes(i)) assert.equal(now[id].shown, true, `${width}: ${what}: tile ${i} shows its tick`);
      });
      assert.equal(await run("document.querySelector('#vbar').classList.contains('on')"), list.length > 0);
    };
    await check([], 'nothing ticked');
    await tick(0); await tick(1); await tick(3); await check([0, 1, 3], 'three ticked');
    await tick(1); await check([0, 3], 'one taken off');
    await click('#vbarX'); await check([], 'cleared');
    await tick(0); await tick(2); await tick(0); await tick(3); await check([2, 3], 'picked again');
  }
  const statuses = async () => Object.fromEntries((await pool.query('SELECT id::text,status FROM creators')).rows.map(r => [r.id, r.status]));
  const paused = list => Object.fromEntries(ids.map((id, i) => [id, list.includes(i) ? 'inactive' : 'active']));
  assert.deepEqual(await statuses(), paused([]), 'ticking alone changes nobody');
  await run('window.old=1'); await click('#vbar [value=pause]'); await until("!window.old&&document.readyState==='complete'", 'pause');
  assert.deepEqual(await statuses(), paused([2, 3]), 'only the ticked creators are paused');
});
