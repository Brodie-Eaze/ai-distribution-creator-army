// Creator Army: Node HTTP, PostgreSQL storage and static files.
const { createHmac } = require('node:crypto');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { adminBinding, token, secretEqual, signSession, readSession, verifyStripe } = require('./lib/security');
const { clientIp, cleanApplication, cleanRegistration, validApplication, validRegistration, validEmail, str, utm, rateLimiter, submissionGuard, readBody, parseBody } = require('./lib/input');
const { runtime, errorLabel } = require('./lib/runtime');
const { fail } = require('./lib/store');
const portal = require('./lib/portal');
const { handleStripe, approvePayment } = require('./lib/payments');
const { relay } = require('./lib/relay');
const views = require('./lib/views');
const ROOT = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const PUBLIC = /^\/(index\.html|base\.css|base\.js|apps\.css|apps\.js|system\.css|portal\.css|system\.js|img\/[\w\/.-]+|vid\/[\w\/.-]+)?$/;
function cookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    try { result[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1)); } catch { /* Ignore malformed browser cookies. */ }
  }
  return result;
}
function send(res, status, body = '', type = 'text/html; charset=utf-8', nonce = '') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow', 'Content-Security-Policy': `default-src 'none'; script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ''}; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data:; media-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'` });
  res.end(body);
}
const redirect = (res, location, status = 303) => { res.writeHead(status, { Location: location, 'Cache-Control': 'no-store' }); res.end(); };
async function staticFile(req, res, u) {
  if (!PUBLIC.test(u.pathname) || u.pathname.includes('..')) return redirect(res, '/', 302);
  const file = path.join(ROOT, u.pathname === '/' ? 'index.html' : u.pathname);
  let stat; try { stat = await fs.promises.stat(file); } catch { return redirect(res, '/', 302); }
  if (!stat.isFile()) return redirect(res, '/', 302);
  const ext = path.extname(file), headers = { 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes',
    'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=86400', 'Referrer-Policy': 'strict-origin-when-cross-origin' };
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  let start = 0, end = stat.size - 1, code = 200;
  // iPhone Safari needs byte ranges for video playback.
  if (range && (range[1] || range[2])) {
    start = range[1] ? +range[1] : Math.max(0, stat.size - +range[2]);
    end = range[1] && range[2] ? Math.min(+range[2], end) : end;
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start > end) {
      res.writeHead(416, { 'Content-Range': `bytes */${stat.size}` }); return res.end();
    }
    code = 206; headers['Content-Range'] = `bytes ${start}-${end}/${stat.size}`;
  }
  headers['Content-Length'] = Math.max(0, end - start + 1);
  res.writeHead(code, headers);
  if (req.method === 'HEAD' || stat.size === 0) return res.end();
  const stream = fs.createReadStream(file, { start, end });
  stream.on('error', () => res.destroy()); res.on('close', () => stream.destroy()); stream.pipe(res);
}
async function createServer({ pool, env = process.env, log = line => console.error(line) }) {
  const system = runtime(pool, env, log), limited = rateLimiter(), fallbackIpKey = token();
  if (!env.STRIPE_WEBHOOK_SECRET) log('stripe: STRIPE_WEBHOOK_SECRET not set');
  const cookie = (name, value, seconds) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${env.PUBLIC_URL?.startsWith('https:') ? '; Secure' : ''}`;
  const sessionCookie = (c, res) => {
    const signed = signSession({ role: 'creator', id: c.id, binding: c.dashboard_token_hash }, env.HMAC_KEY);
    res.setHeader('Set-Cookie', cookie('ca_creator', signed, 43200)); return signed;
  };
  const adminSession = c => {
    const session = readSession(c.ca_admin, env.HMAC_KEY);
    return session?.role === 'admin' && secretEqual(session.binding, adminBinding(env)) ? session : null;
  };
  const csrf = value => system.privacy.csrf(value);
  const checkCsrf = (body, signed) => { if (!signed || !secretEqual(body.csrf, csrf(signed))) fail(403); };
  const issue = async result => {
    const payload = { email: result.data.email, first_name: result.data.first_name, link: `${env.PUBLIC_URL}/c/${result.creator.code}`,
      dashboard_url: `${env.PUBLIC_URL}/me/${result.dashboard}`, onboarding_url: `${env.PUBLIC_URL}/start/${result.onboarding}` };
    await relay(env, 'GHL_APPROVED_HOOK', payload, 'approve', log); return payload;
  };
  // WORKSHOP_URL: the GHL workshop page (a copy of the AI Millionaire funnel). Set it and creator links send people there.
  const ghlPage = /^https:\/\/[^\s]+$/.test(env.WORKSHOP_URL || '') ? env.WORKSHOP_URL : '';
  const ghlLink = (code, cid, params) => { const t = new URL(ghlPage); for (const [k, v] of Object.entries({ ...params, creator: code, cid })) if (v) t.searchParams.set(k, v); return t.toString(); };
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const u = new URL(req.url, 'http://internal'), c = cookies(req);
      const { store, privacy: p, pool } = system;
      const ip = p ? p.ip(clientIp(req)) : createHmac('sha256', fallbackIpKey).update(clientIp(req)).digest('hex');
      if (!system.ready && u.pathname !== '/api/apply' && /^\/(c|w|admin|start|me|api\/register|hooks)(?:\/|$)/.test(u.pathname)) {
        if (/^\/c\/[^/]+$/.test(u.pathname)) return redirect(res, '/', 302);
        fail(503);
      }
      if (req.method === 'POST') {
        const raw = await readBody(req, u.pathname === '/hooks/stripe' ? 1048576 : 20000);
        if (u.pathname === '/hooks/stripe') {
          if (!verifyStripe(raw, req.headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET)) fail(400);
          await handleStripe(pool, parseBody(raw), env, p, log); return send(res, 200, '{}', 'application/json');
        }
        const b = parseBody(raw, req.headers['content-type']);
        if (['/api/apply', '/api/register'].includes(u.pathname)) {
          const guard = submissionGuard(b, `${u.pathname}:${ip}`, limited);
          if (guard) return send(res, guard, guard === 200 && req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? views.thanks() : '{}', 'text/html; charset=utf-8');
          if (u.pathname === '/api/apply') {
            const a = cleanApplication(b); if (!validApplication(a)) fail(400);
            let saved, relayOnly = !system.ready;
            if (system.ready) try { saved = await store.apply(a, ip); } catch { system.disable(); relayOnly = true; }
            const error = await relay(env, 'GHL_HOOK', a, 'apply', log);
            if (saved) try { await store.relayResult('applications', saved.id, error); } catch { system.disable(); }
            if (relayOnly && error) return send(res, error === 'GHL_HOOK not set' ? 503 : 502, '{}', 'application/json');
            return send(res, 200, '{}', 'application/json');
          }
          const a = cleanRegistration(b); if (!validRegistration(a)) fail(400);
          const { id, creator } = await store.register(a, c, ip);
          const error = await relay(env, 'GHL_WORKSHOP_HOOK', { ...a, creator_code: creator?.code || '', creator_name: creator?.display_name || '' }, 'register', log);
          await store.relayResult('registrations', id, error);
          return req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? send(res, 200, views.thanks()) : send(res, 200, '{}', 'application/json');
        }
        if (u.pathname === '/hooks/ghl/registered') {
          // the workshop page lives in GHL; its workflow posts each sign-up back here so the creator is credited
          // no shared secret: credit needs a real 43-char click id from that creator's link, so a forged post only lands in admin review
          let q = {}; try { q = Object.fromEntries(new URL(str(b.page_url, 2000)).searchParams); } catch { /* no page URL sent */ }
          const a = cleanRegistration({ ...b, consent: b.consent || 'on', creator_code: b.creator || q.creator }); if (!validRegistration(a)) fail(400);
          const cid = [b.cid, q.cid].find(v => /^[\w-]{43}$/.test(v || '')) || '';
          const { creator } = await store.register(a, cid ? { ca_cid: cid, ca_ref: a.creator_code } : {}, ip);
          return send(res, 200, JSON.stringify({ creator: creator?.code || null }), 'application/json');
        }
        if (u.pathname === '/hooks/ghl/attended') {
          if (!secretEqual(req.headers['x-ghl-secret'], env.GHL_INBOUND_SECRET)) fail(401);
          if (typeof b.email !== 'string' || !validEmail(b.email.trim())) fail(400);
          await store.attend(b.email); return send(res, 200, '{}', 'application/json');
        }
        if (u.pathname === '/admin/login') {
          if (readSession(c.ca_login, env.HMAC_KEY)?.role !== 'login') fail(403); checkCsrf(b, c.ca_login);
          if (limited(`login:${ip}`)) fail(429);
          if (!secretEqual(b.password, env.ADMIN_PASSWORD)) return send(res, 401, views.login('Please check your password.', csrf(c.ca_login)));
          const signed = signSession({ role: 'admin', binding: adminBinding(env), nonce: token() }, env.HMAC_KEY);
          res.setHeader('Set-Cookie', cookie('ca_admin', signed, 43200)); return redirect(res, '/admin');
        }
        if (u.pathname.startsWith('/admin/')) {
          if (!adminSession(c)) fail(401); checkCsrf(b, c.ca_admin);
          if (u.pathname === '/admin/logout') { res.setHeader('Set-Cookie', cookie('ca_admin', '', 0)); return redirect(res, '/admin'); }
          let m = /^\/admin\/applications\/(\d+)\/(approve|decline)$/.exec(u.pathname);
          if (m) {
            if (m[2] === 'decline') { await store.decline(m[1]); return redirect(res, '/admin'); }
            return send(res, 200, views.issued(await issue(await store.approve(m[1]))));
          }
          m = /^\/admin\/(applications|registrations)\/(\d+)\/resend$/.exec(u.pathname);
          if (m) {
            const key = m[1] === 'applications' ? 'GHL_HOOK' : 'GHL_WORKSHOP_HOOK';
            const error = await relay(env, key, await store.relayPayload(m[1], m[2]), 'resend', log);
            await store.relayResult(m[1], m[2], error); return redirect(res, '/admin');
          }
          m = /^\/admin\/registrations\/(\d+)\/attribute$/.exec(u.pathname);
          if (m) { await store.attribute(m[1]); return redirect(res, '/admin'); }
          m = /^\/admin\/payments\/(\d+)\/approve$/.exec(u.pathname);
          if (m) { await approvePayment(pool, m[1]); return redirect(res, '/admin'); }
          m = /^\/admin\/creators\/(\d+)\/(pay|deactivate|reactivate)$/.exec(u.pathname);
          if (m) {
            if (m[2] === 'pay') await store.pay(m[1]);
            else await store.status(m[1], m[2] === 'deactivate' ? 'inactive' : 'active');
            return redirect(res, '/admin');
          }
          m = /^\/admin\/creators\/(\d+)\/reissue$/.exec(u.pathname);
          if (m) return send(res, 200, views.issued(await issue(await store.reissue(m[1]))));
        }
        if (u.pathname === '/start/' || u.pathname === '/start') {
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
          if (!creator) fail(404); checkCsrf(b, c.ca_creator);
          await store.onboarding(creator, b, views.agreement().version, ip); return redirect(res, '/start/');
        }
        if (u.pathname.startsWith('/me/')) {
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
          if (!creator) fail(404); checkCsrf(b, c.ca_creator);
          if (u.pathname === '/me/signout') { res.setHeader('Set-Cookie', cookie('ca_creator', '', 0)); return redirect(res, '/'); }
          if (u.pathname === '/me/settings') { await portal.settings(store, creator.id, b); return redirect(res, '/me/#settings'); }
          if (u.pathname === '/me/links') await portal.createLink(pool, creator.id, b);
          else {
            const link = /^\/me\/links\/(\d+)\/(archive|restore)$/.exec(u.pathname);
            if (!link) fail(404);
            await portal.archiveLink(pool, creator.id, link[1], link[2] === 'restore');
          }
          return redirect(res, '/me/?range=' + portal.period(b.range).range);
        }
        fail(404);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method not allowed');
      let m = /^\/c\/([^/]+)$/.exec(u.pathname);
      if (m) {
        let creator;
        try { creator = await store.creator(m[1]); } catch { system.disable(); return redirect(res, '/', 302); }
        if (!creator) return redirect(res, '/w/', 302);
        if (req.method === 'HEAD') return redirect(res, `/w/${creator.code}`, 302);
        const cid = /^[\w-]{43}$/.test(c.ca_cid || '') ? c.ca_cid : token();
        const params = utm(Object.fromEntries(u.searchParams));
        try { await store.click(creator, cid, ip, str(req.headers['user-agent'], 500), params); } catch { system.disable(); return redirect(res, '/', 302); }
        res.setHeader('Set-Cookie', [cookie('ca_ref', creator.code, 7776000), cookie('ca_cid', cid, 7776000)]);
        const query = new URLSearchParams(params).toString();
        if (ghlPage) return redirect(res, ghlLink(creator.code, cid, params), 302);
        return redirect(res, `/w/${creator.code}${query ? '?' + query : ''}`, 302);
      }
      m = /^\/w(?:\/([a-z0-9-]*))?\/?$/.exec(u.pathname);
      if (m && ghlPage) return redirect(res, ghlLink(m[1] || '', '', {}), 302);
      if (m) return send(res, 200, views.workshop(m[1] ? await store.creator(m[1]) : null, env));
      if (u.pathname === '/admin') {
        if (!adminSession(c)) {
          const signed = signSession({ role: 'login', nonce: token() }, env.HMAC_KEY);
          res.setHeader('Set-Cookie', cookie('ca_login', signed, 43200));
          return send(res, 200, views.login('', csrf(signed)));
        }
        return send(res, 200, views.admin(await store.applications(), await store.creators(), csrf(c.ca_admin), await store.queues()));
      }
      if (u.pathname === '/me/ledger.csv') {
        const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
        if (!creator) fail(404);
        res.setHeader('Content-Disposition', 'attachment; filename="commission-ledger.csv"');
        return send(res, 200, portal.csv(await portal.ledger(pool, creator.id, portal.period(u.searchParams.get('range')), u.searchParams.get('status'))), 'text/csv; charset=utf-8');
      }
      m = /^\/(start|me)(?:\/([\w-]+))?\/?$/.exec(u.pathname);
      if (m) {
        const creator = m[2] ? await store.byToken(m[2], m[1] === 'me' ? 'dashboard' : 'onboarding') : await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
        if (!creator) fail(404);
        const existing = readSession(c.ca_creator, env.HMAC_KEY);
        const signed = existing?.role === 'creator' && existing.id === creator.id && existing.binding === creator.dashboard_token_hash ? c.ca_creator : sessionCookie(creator, res);
        if (m[1] === 'start') return send(res, 200, views.onboarding(creator, env, csrf(signed)));
        const nonce = token();
        return send(res, 200, views.dashboard(creator, env, await portal.report(pool, creator.id, u.searchParams), csrf(signed), nonce), 'text/html; charset=utf-8', nonce);
      }
      if (/^\/(me|start)\//.test(u.pathname)) fail(404);
      return await staticFile(req, res, u);
    } catch (error) {
      let status = error.status || 500;
      if (error.database || /^(08|57P)|ECONN|ETIMEDOUT/.test(error.code || '')) { system.disable(); status = 503; }
      if (status === 500) log(`request: ${errorLabel(error)}`);
      if (!res.headersSent) send(res, status, views.page('Please try again', `<h1>${status === 404 ? 'Link not found.' : status === 429 ? 'Please try again later.' : 'We could not complete that request.'}</h1><p>${views.escape(error.publicMessage || (status === 409 ? 'The record or agreement changed. Reload the page and try again.' : status === 404 ? 'Ask the owner for a current link.' : 'Please return to the page and try again.'))}</p>`));
      else res.destroy();
    }
  });
  server.system = system;
  server.on('close', () => system.close());
  server.requestTimeout = 15000;
  return server;
}
async function main() {
  const server = await createServer({});
  server.listen(process.env.PORT || 3000, () => console.log('creator army ready'));
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
}
if (require.main === module) main().catch(() => { console.error('startup: failed; check database and required configuration'); process.exitCode = 1; });
module.exports = { createServer };
