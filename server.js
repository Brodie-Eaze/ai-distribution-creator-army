// Creator Army: Node HTTP, PostgreSQL storage and static files.
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { Pool } = require('pg');
const { privacy, token, tokenHash, secretEqual, signSession, readSession, verifyStripe } = require('./lib/security');
const { cleanApplication, cleanRegistration, validApplication, validRegistration, validEmail, str, utm, rateLimiter, submissionGuard, readBody, parseBody } = require('./lib/input');
const { migrate } = require('./lib/db');
const { Store, metrics, fail } = require('./lib/store');
const { handleStripe } = require('./lib/payments');
const { relay } = require('./lib/relay');
const views = require('./lib/views');
const ROOT = __dirname;
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.webp': 'image/webp' };
const PUBLIC = /^\/(index\.html|base\.css|base\.js|apps\.css|apps\.js|system\.css|system\.js|img\/[\w\/.-]+|vid\/[\w\/.-]+)?$/;
function cookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    try { result[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1)); } catch { /* Ignore malformed browser cookies. */ }
  }
  return result;
}
function send(res, status, body = '', type = 'text/html; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow', 'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; connect-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'" });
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
  const p = privacy(env);
  if (!env.ADMIN_PASSWORD || !env.PUBLIC_URL) throw new Error('ADMIN_PASSWORD and PUBLIC_URL are required');
  const publicUrl = new URL(env.PUBLIC_URL);
  if (!['http:', 'https:'].includes(publicUrl.protocol) || publicUrl.username || publicUrl.password || publicUrl.search || publicUrl.hash || publicUrl.pathname !== '/') throw new Error('PUBLIC_URL must be an HTTP(S) origin');
  env = { ...env, PUBLIC_URL: publicUrl.origin };
  await migrate(pool);
  const store = new Store(pool, p), limited = rateLimiter();
  const cookie = (name, value, seconds) => `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${publicUrl.protocol === 'https:' ? '; Secure' : ''}`;
  const sessionCookie = (c, res) => {
    const signed = signSession({ role: 'creator', id: c.id, binding: c.dashboard_token_hash }, env.HMAC_KEY);
    res.setHeader('Set-Cookie', cookie('ca_creator', signed, 43200)); return signed;
  };
  const adminSession = c => {
    const session = readSession(c.ca_admin, env.HMAC_KEY);
    return session?.role === 'admin' && session.binding === tokenHash(env.ADMIN_PASSWORD) ? session : null;
  };
  const csrf = value => p.hmac(`csrf:${value}`);
  const checkCsrf = (body, signed) => { if (!signed || !secretEqual(body.csrf, csrf(signed))) fail(403); };
  const issue = async result => {
    const payload = { email: result.data.email, first_name: result.data.first_name, link: `${env.PUBLIC_URL}/c/${result.creator.code}`,
      dashboard_url: `${env.PUBLIC_URL}/me/${result.dashboard}`, onboarding_url: `${env.PUBLIC_URL}/start/${result.onboarding}` };
    await relay(env, 'GHL_APPROVED_HOOK', payload, 'approve', log); return payload;
  };
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    try {
      const u = new URL(req.url, 'http://internal'), c = cookies(req);
      const ip = p.ip(String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim());
      if (req.method === 'POST') {
        if (!u.pathname.startsWith('/hooks/') && req.headers.origin && req.headers.origin !== publicUrl.origin) fail(403);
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
            await store.apply(a, ip); await relay(env, 'GHL_HOOK', a, 'apply', log);
            return send(res, 200, '{}', 'application/json');
          }
          const a = cleanRegistration(b); if (!validRegistration(a)) fail(400);
          const creator = await store.register(a, c, ip);
          await relay(env, 'GHL_WORKSHOP_HOOK', { ...a, creator_code: creator?.code || '', creator_name: creator?.display_name || '' }, 'register', log);
          return req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? send(res, 200, views.thanks()) : send(res, 200, '{}', 'application/json');
        }
        if (u.pathname === '/hooks/ghl/attended') {
          if (!secretEqual(req.headers['x-ghl-secret'], env.GHL_INBOUND_SECRET)) fail(401);
          if (typeof b.email !== 'string' || !validEmail(b.email.trim())) fail(400);
          await store.attend(b.email); return send(res, 200, '{}', 'application/json');
        }
        if (u.pathname === '/admin/login') {
          if (limited(`login:${ip}`)) fail(429);
          if (!secretEqual(b.password, env.ADMIN_PASSWORD)) return send(res, 401, views.login('Please check your password.'));
          const signed = signSession({ role: 'admin', binding: tokenHash(env.ADMIN_PASSWORD), nonce: token() }, env.HMAC_KEY);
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
          m = /^\/admin\/creators\/(\d+)\/reissue$/.exec(u.pathname);
          if (m) return send(res, 200, views.issued(await issue(await store.reissue(m[1]))));
        }
        if (u.pathname === '/start/' || u.pathname === '/start') {
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
          if (!creator) fail(404); checkCsrf(b, c.ca_creator);
          await store.onboarding(creator, b, views.agreement().version, ip); return redirect(res, '/start/');
        }
        fail(404);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method not allowed');
      let m = /^\/c\/([^/]+)$/.exec(u.pathname);
      if (m) {
        const creator = await store.creator(m[1]);
        if (!creator) return redirect(res, '/w/', 302);
        if (req.method === 'HEAD') return redirect(res, `/w/${creator.code}`, 302);
        const cid = /^[\w-]{43}$/.test(c.ca_cid || '') ? c.ca_cid : token();
        const params = utm(Object.fromEntries(u.searchParams));
        await store.click(creator, cid, ip, str(req.headers['user-agent'], 500), params);
        res.setHeader('Set-Cookie', [cookie('ca_ref', creator.code, 7776000), cookie('ca_cid', cid, 7776000)]);
        const query = new URLSearchParams(params).toString();
        return redirect(res, `/w/${creator.code}${query ? '?' + query : ''}`, 302);
      }
      m = /^\/w(?:\/([a-z0-9-]*))?\/?$/.exec(u.pathname);
      if (m) return send(res, 200, views.workshop(m[1] ? await store.creator(m[1]) : null, env));
      if (u.pathname === '/admin') {
        if (!adminSession(c)) return send(res, 200, views.login());
        return send(res, 200, views.admin(await store.applications(), await store.creators(), csrf(c.ca_admin)));
      }
      m = /^\/(start|me)(?:\/([\w-]+))?\/?$/.exec(u.pathname);
      if (m) {
        const creator = m[2] ? await store.byToken(m[2], m[1] === 'me' ? 'dashboard' : 'onboarding') : await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
        if (!creator) fail(404);
        const existing = readSession(c.ca_creator, env.HMAC_KEY);
        const signed = existing?.role === 'creator' && existing.id === creator.id && existing.binding === creator.dashboard_token_hash ? c.ca_creator : sessionCookie(creator, res);
        return send(res, 200, m[1] === 'start' ? views.onboarding(creator, env, csrf(signed)) : views.dashboard(creator, env, await metrics(pool, creator.id)));
      }
      if (/^\/(me|start)\//.test(u.pathname)) fail(404);
      return await staticFile(req, res, u);
    } catch (error) {
      const status = error.status || 500;
      if (status >= 500) log('request: failed');
      if (!res.headersSent) send(res, status, views.page('Please try again', `<h1>${status === 404 ? 'Link not found.' : status === 429 ? 'Please try again later.' : 'We could not complete that request.'}</h1><p>${status === 409 ? 'The record or agreement changed. Reload the page and try again.' : status === 404 ? 'Ask the owner for a current link.' : 'Please return to the page and try again.'}</p>`));
      else res.destroy();
    }
  });
  server.requestTimeout = 15000;
  return server;
}
async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is required');
  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  pool.on('error', () => console.error('database: connection failed'));
  try {
    const server = await createServer({ pool });
    server.listen(process.env.PORT || 3000, () => console.log('creator army ready'));
    for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close(() => pool.end()));
  } catch (error) { await pool.end(); throw error; }
}
if (require.main === module) main().catch(() => { console.error('startup: failed; check database and required configuration'); process.exitCode = 1; });
module.exports = { createServer };
