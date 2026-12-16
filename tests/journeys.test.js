// Journey test: walks every console page, opens every link and submits every form with sensible values.
// A button fails its journey if it errors, or (with JOURNEY_STRICT) lands without a result line saying what happened.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const { Pool } = require('pg');
const { createServer } = require('../backend/server');

const attrs = tag => Object.fromEntries([...tag.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].slice(1).map(m => [m[1], m[2] ?? '']));
const unescape = s => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');
// Every POST form on a page, with the body a person would plausibly send.
function forms(html) {
  return [...html.matchAll(/<form\b([^>]*)>([\s\S]*?)<\/form>/g)].map(([, head, inner]) => {
    const f = attrs('<form ' + head), body = new URLSearchParams(), files = {};
    for (const [tag] of inner.matchAll(/<input\b[^>]*>/g)) {
      const a = attrs(tag); if (!a.name) continue;
      const t = (a.type || 'text').toLowerCase(), v = unescape(a.value ?? '');
      if (t === 'checkbox' || t === 'radio') { if ('checked' in a || 'required' in a || t === 'checkbox' && ['confirm', 'approved'].includes(a.name)) body.set(a.name, a.value ?? 'on'); continue; }
      if (t === 'file') { if (/html/.test(a.accept || '')) files[a.name] = 'html'; continue; }
      if (t === 'hidden') { body.set(a.name, v); continue; }
      body.set(a.name, v || guess(a, t));
    }
    for (const [, head2, opts] of inner.matchAll(/<select\b([^>]*)>([\s\S]*?)<\/select>/g)) {
      const a = attrs('<select ' + head2); if (!a.name) continue;
      const all = [...opts.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map(([, h, txt]) => ({ ...attrs('<option ' + h), txt }));
      // Quiet hours must leave sending inside 8am to 9pm, so the first hour of each list is not a valid pair.
      const want = { quiet_start_hour: '21', quiet_end_hour: '8' }[a.name];
      const pick = all.find(o => want && o.value === want) || all.find(o => 'selected' in o) || all.find(o => (o.value ?? o.txt) !== '') || all[0];
      if (pick) body.set(a.name, unescape(pick.value ?? pick.txt));
    }
    for (const [, head2, txt] of inner.matchAll(/<textarea\b([^>]*)>([\s\S]*?)<\/textarea>/g)) { const a = attrs('<textarea ' + head2); if (a.name) body.set(a.name, unescape(txt) || 'Journey test'); }
    const buttons = [...inner.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)].map(([, h, txt]) => ({ ...attrs('<button ' + h), label: txt.replace(/<[^>]+>/g, '').trim() })).filter(b => (b.type || 'submit') === 'submit');
    return { action: unescape(f.action || ''), method: (f.method || 'get').toLowerCase(), multipart: /multipart/.test(f.enctype || ''), body, files, buttons };
  }).filter(f => f.method === 'post' && f.action.startsWith('/admin') && f.action !== '/admin/logout');
}
// What a person would type: the field's own example first, then by its name, then by its type.
function guess(a, t) {
  const n = a.name.toLowerCase(), ph = a.placeholder && !/^https?:\/\/$/.test(a.placeholder) ? unescape(a.placeholder) : '';
  if (/timezone|time_zone|\btz\b/.test(n)) return 'Australia/Brisbane';
  if (/locale/.test(n)) return 'en-AU';
  if (/abn/.test(n)) return '51824753556'; // passes the ABN check digit test
  if (/email/.test(n)) return 'journey@example.com';
  if (/host/.test(n)) return 'https://pages.example.com';
  if (/slack/.test(n)) return '';
  if (t === 'datetime-local' || t === 'date') return /end|until|close|finish/.test(n) ? '2030-02-15' + (t === 'date' ? '' : 'T18:30') : /sold|sale|paid|received|import|since/.test(n) ? '2026-12-01' + (t === 'date' ? '' : 'T10:00') : '2030-01-15' + (t === 'date' ? '' : 'T18:30');
  if (/slug/.test(n)) return 'journey-' + crypto.randomBytes(3).toString('hex');
  if (/query_key|\bkey\b/.test(n) && t === 'text') return 'journey_' + crypto.randomBytes(3).toString('hex');
  if (/video|youtube/.test(n)) return 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';
  if (/url|link|webhook|endpoint/.test(n) || t === 'url') return 'https://example.com/journey';
  if (/budget|amount|price|fee|multiple|minutes|interval|limit|bytes|max|rate|count|days|hours/.test(n) || a.inputmode === 'decimal' || a.inputmode === 'numeric' || t === 'number') return /^[\d.]+$/.test(ph) ? ph : '2';
  if (t === 'date') return /sold|sale|paid|received|import|since/.test(n) ? '2026-12-01' : '2030-01-15';
  return { email: 'journey@example.com', tel: '0400000000', time: '18:30', 'datetime-local': '2030-01-15T18:30', password: 'journey-pass-123', color: '#ffffff' }[t] || ph || 'Journey test';
}
const key = a => a.split('?')[0].replace(/\/\d+(?=\/|$)/g, '/#');
// Run destructive and one-way actions last, so the rest still have something to act on.
const early = a => /approve/.test(a);
const late = a => /delete|remove|archive|withdraw|decline|deactivate|cancel|reset|reissue|disconnect/.test(a);

test('every console button finishes its journey', { skip: !process.env.TEST_DATABASE_URL && spawnSync('initdb', ['--version']).status !== 0 ? 'needs PostgreSQL' : !process.env.TEST_DATABASE_URL ? 'set TEST_DATABASE_URL' : false }, async t => {
  const schema = 'journey_' + crypto.randomBytes(6).toString('hex'), control = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` });
  const env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'cd'.repeat(32), HMAC_KEY: 'journey-'.repeat(4), ADMIN_PASSWORD: 'journey-password', PUBLIC_URL: 'http://localhost' };
  const server = await createServer({ pool, env, log: () => {} });
  t.after(async () => { await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); });
  await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system?.initial;
  const base = `http://127.0.0.1:${server.address().port}`;
  const go = (route, opts = {}) => fetch(base + route, { redirect: 'manual', ...opts, headers: { ...(opts.headers || {}), ...(cookie ? { Cookie: cookie } : {}) } });
  let cookie = '';
  const first = await go('/admin'); cookie = first.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  const loginCsrf = /name="csrf" value="([a-f0-9]+)"/.exec(await first.text())[1];
  const login = await go('/admin/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ password: env.ADMIN_PASSWORD, csrf: loginCsrf }) });
  assert.equal(login.status, 303); cookie = login.headers.getSetCookie().map(c => c.split(';')[0]).join('; ');
  // Something for every page to act on: two applications, one approved into a creator.
  for (const email of ['journey.one@example.com', 'journey.two@example.com'])
    await fetch(base + '/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ first_name: 'Jo', last_name: 'Urney', email, phone: '0400111222', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/jo', audience: '1k to 10k' }] }) });

  // "Send test to me" sends to the owner notify email.
  await pool.query("INSERT INTO platform_settings(key,value) VALUES('owner_notify_email','journey@example.com') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value");

  const pages = new Map(), links = new Map(), todo = ['/admin'], dead = [], results = [];
  const crawl = async () => {
    while (todo.length && pages.size < 150) {
      const u = todo.shift(); if (pages.has(u)) continue;
      const r = await go(u); pages.set(u, r.status);
      if (r.status !== 200 || !(r.headers.get('content-type') || '').includes('html')) continue;
      const html = await r.text();
      for (const [, h] of html.matchAll(/<a\b[^>]*href="(\/admin[^"#]*)/g)) {
        const p = unescape(h); if (p.includes('logout') || /\.(csv|png|jpg|webp|mp4|mov)(\?|$)/.test(p)) continue;
        if (!links.has(p)) links.set(p, u);
        if (!pages.has(p) && p.split('?')[0].split('/').length <= 5) todo.push(p);
      }
      // A button outside any form must do something in the browser (open a dialog, copy, export, select).
      const outside = html.replace(/<form\b[\s\S]*?<\/form>/g, '');
      for (const [tag, txt] of outside.matchAll(/<button\b([^>]*)>([\s\S]*?)<\/button>/g)) {
        const a = attrs('<button ' + tag); if (Object.keys(a).some(k => k.startsWith('data-') || k === 'form' || k === 'popovertarget' || k === 'aria-controls')) continue;
        dead.push(`${key(u)}: button "${txt.replace(/<[^>]+>/g, '').trim()}" does nothing`);
      }
      pages.set(u, { status: 200, forms: forms(html) });
    }
  };
  await crawl();
  for (const [p, from] of links) { const s = pages.get(p); const code = typeof s === 'object' ? 200 : s; if (code !== undefined && ![200, 302, 303].includes(code)) dead.push(`${key(from)}: link ${p} answers ${code}`); }

  const tried = new Set(), all = [...pages].flatMap(([u, s]) => typeof s === 'object' ? s.forms.map(f => ({ ...f, page: u })) : []);
  all.sort((a, b) => (late(a.action) - early(a.action)) - (late(b.action) - early(b.action)));
  for (const f of all) {
    for (const b of f.buttons.length ? f.buttons : [{}]) {
      const id = `${key(f.action)} ${b.name ? b.name + '=' + b.value : ''}`; if (tried.has(id)) continue; tried.add(id);
      const body = new URLSearchParams(f.body); if (b.name) body.set(b.name, b.value ?? '');
      // Hidden selection fields the browser fills from ticked rows.
      for (const [field, table] of [['ids', 'creators'], ['links', 'creator_links']])
        if (body.has(field) && !body.get(field)) { const id = (await pool.query(`SELECT id FROM ${table} ORDER BY id LIMIT 1`)).rows[0]?.id; if (id) body.set(field, String(id)); }
      const r = f.multipart
        ? await go(f.action, { method: 'POST', body: (() => { const d = new FormData(); for (const [k, v] of body) d.append(k, v); for (const k of Object.keys(f.files)) d.append(k, new Blob(['<!doctype html><h1>Journey</h1>']), 'page.html'); return d; })() })
        : await go(f.action, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
      const where = r.headers.get('location'); let landed = '';
      const said = r.headers.getSetCookie().map(c => c.split(';')[0]).filter(c => c.startsWith('ca_said=')).join('; ');
      if (r.status === 303 || r.status === 302) landed = await (await fetch(base + where.replace(/^https?:\/\/[^/]+/, ''), { redirect: 'manual', headers: { Cookie: [cookie, said].filter(Boolean).join('; ') } })).text();
      else landed = await r.text();
      const told = /class="(said|v-said)"[^>]*role="status">(<span>)?[^<]{3,}/.test(landed) || /<h1>[^<]{3,}<\/h1>/.test(landed) && r.status === 200;
      results.push({ id, page: key(f.page), label: b.label || '', status: r.status, said: told, why: r.status >= 400 ? (landed.match(/<(?:p|h1)[^>]*>([^<]{4,160})<\/(?:p|h1)>/) || [])[1] || '' : '' });
    }
  }
  // 409 (it changed since you loaded it) and 502 (the other service said no) are fine when they say what to do next. Every
  // 400 is a broken journey: the filler above is valid input for every field (pre-live review 3, item 10).
  const broken = results.filter(x => x.status >= 400 && !([409, 502].includes(x.status) && x.why));
  const silent = results.filter(x => x.status < 400 && !x.said);
  const report = [`${pages.size} pages, ${links.size} links, ${results.length} buttons submitted`,
    ...dead, ...broken.map(x => `${x.page}: "${x.label}" -> ${x.status} ${x.why}`.trim()),
    `${silent.length} buttons finish without saying what happened:`, ...silent.map(x => `  ${x.page}: "${x.label}" (${x.id.trim()})`)].join('\n');
  t.diagnostic(report);
  if (process.env.JOURNEY_REPORT) require('node:fs').writeFileSync(process.env.JOURNEY_REPORT, report + '\n');
  assert.deepEqual([...dead, ...broken.map(x => x.id)], [], report);
  if (process.env.JOURNEY_STRICT) assert.deepEqual(silent.map(x => x.id), [], report);
});
