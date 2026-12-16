// Creator Army: Node HTTP, PostgreSQL storage and static files.
const { createHmac } = require('node:crypto');
const http = require('node:http'), fs = require('node:fs'), path = require('node:path');
const { adminBinding, token, secretEqual, signSession, readSession, verifyStripe } = require('./lib/security');
const { clientIp, cleanApplication, cleanRegistration, validApplication, validRegistration, validEmail, str, rateLimiter, submissionGuard, readBody, parseBody } = require('./lib/input');
const { runtime, errorLabel } = require('./lib/runtime');
const { fail, emptyMetrics } = require('./lib/store');
const portal = require('./lib/portal');
const ops = require('./lib/ops');
const tracking = require('./lib/tracking');
const metrics = require('./lib/metrics');
const attrScreens = require('./engine/attribution/screens'), attrRead = require('./engine/attribution/read');
const hub = require('./lib/hub');
const payouts = require('./lib/payouts');
const hubViews = require('../apps/creator-portal/backend/hub-views');
const adminViews = require('../apps/admin-portal/backend/admin-views');
const pathViews = require('../apps/creator-portal/backend/path-views');
const portalRender = require('../apps/creator-portal/backend/portal-render');
const { appError } = require('./lib/portal-views');
const { handleStripe, approvePayment } = require('./lib/payments');
const results = require('./lib/results');
const unattributed = require('./lib/unattributed');
const { relay } = require('./lib/relay');
const views = require('./lib/views');
const content = require('./lib/content');
const contentViews = require('./lib/content-views');
const connectors = require('./lib/connectors');
const mcp = require('./lib/mcp');
const accounts = require('./lib/accounts');
const accountsViews = require('../apps/admin-portal/backend/accounts-views');
const social = require('./lib/social');
const uploads = require('./lib/uploads');
const plans = require('./lib/plans');
const engines = require('./lib/engine-routes');
const workshopSettings = require('./lib/workshop-settings');
const consoleRoutes = require('./lib/console-routes');
const team = require('./lib/team');
const staffRoutes = require('./lib/staff-routes');
const googleAuth = require('./lib/google-auth');
const mobileApi = require('./lib/mobile-api');
const linkClick = require('./lib/link-click');
const links = require('./lib/links');
const workshopDates = require('./lib/workshop-dates');
const affB = require('./lib/affiliate-b-routes');
const mail = require('./lib/mail');
const onboarding = require('./lib/onboarding');
const agreement = require('./lib/agreement');
const preview = require('../apps/creator-portal/backend/creator-preview');
const { frontendRoots, appWeb: APP_ROOT } = require('./paths');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.jpg': 'image/jpeg', '.png': 'image/png', '.mp4': 'video/mp4', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.mp3': 'audio/mpeg', '.ico': 'image/x-icon', '.json': 'application/json', '.ttf': 'font/ttf', '.woff': 'font/woff', '.woff2': 'font/woff2' };
const PUBLIC = /^\/(index\.html|base\.css|base\.js|signin\.css|apps\.css|apps\.js|funnel\.(?:css|js)|system\.css|creator\.css|portal-legacy\.css|start\.(?:css|js)|hub\.css|system\.js|workshop\.(?:css|js)|ui\.js|portal\.js|console(?:-admin)?\.(?:css|js)|workflows\/builder\.(?:js|css)|brand\/[\w.-]+|img\/[\w\/.-]+|audio\/[\w\/.-]+|vid\/[\w\/.-]+)?$/;
function cookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('='); if (i < 0) continue;
    try { result[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1)); } catch { /* Ignore malformed browser cookies. */ }
  }
  return result;
}
function send(res, status, body = '', type = 'text/html; charset=utf-8', nonce = '', extra = {}) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer',
    'X-Robots-Tag': 'noindex, nofollow', 'Content-Security-Policy': `default-src 'none'; script-src 'self'${nonce ? ` 'nonce-${nonce}'` : ''}; style-src 'self' https://fonts.googleapis.com${extra.emailPreview ? " 'unsafe-inline'" : ''}; font-src https://fonts.gstatic.com; connect-src 'self'; img-src 'self' data: blob:${extra.images ? ' https:' : ''}; media-src 'self' blob:;${extra.frames ? ' frame-src https://www.youtube-nocookie.com https://www.loom.com https://player.vimeo.com;' : extra.consolePreview ? " frame-src 'self';" : ''} form-action 'self'; frame-ancestors '${res.creatorPreview || extra.emailPreview ? 'self' : 'none'}'; base-uri 'none'` });
  res.end(body);
}
// Every private link that is unknown, used or past its time gets the same page, so a link never tells whether its account exists.
const linkExpired = () => Object.assign(new Error('Link expired'), { status: 404, heading: 'This link has expired.', publicMessage: 'Sign in, or ask for a new link on the sign in page.', back: '/login', backLabel: 'Sign in' });
// After a console action, the next page says what happened: the line rides in a cookie that lives for one page view.
const redirect = (res, location, status = 303) => {
  const said = res.resultOf && (res.resultLine ?? results.line(res.resultOf.path, res.resultOf.body));
  if (said && location.startsWith('/admin')) res.setHeader('Set-Cookie', [].concat(res.getHeader('Set-Cookie') || [], `ca_said=${encodeURIComponent(said)}; Path=/admin; Max-Age=60; HttpOnly; SameSite=Lax${res.resultOf.secure ? '; Secure' : ''}`));
  res.writeHead(status, { Location: location, 'Cache-Control': 'no-store' }); res.end();
};
async function appFile(req, res, u) {
  if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method not allowed');
  if (u.pathname === '/app') return redirect(res, '/app/' + u.search, 302);
  let relative; try { relative = decodeURIComponent(u.pathname.slice(5)); } catch { return send(res, 400, 'Invalid path'); }
  if (relative.split('/').some(p => p === '..' || p.startsWith('.')) || relative.includes('\\') || relative.includes('\0')) return send(res, 404, 'Not found');
  let file = path.join(APP_ROOT, relative || 'index.html'), body;
  try { body = await fs.promises.readFile(file); }
  catch {
    if (path.extname(relative)) return send(res, 404, 'Not found');
    file = path.join(APP_ROOT, 'index.html'); body = await fs.promises.readFile(file);
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': body.length,
    'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow',
    // React Native Web generates style elements and attributes at runtime.
    'Content-Security-Policy': "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; connect-src 'self'; img-src 'self' data: https: blob:; media-src 'self' https: blob:; frame-src https://www.youtube-nocookie.com https://www.loom.com https://player.vimeo.com; frame-ancestors 'self'; base-uri 'self'; form-action 'none'" });
  res.end(req.method === 'HEAD' ? undefined : body);
}
async function staticFile(req, res, u) {
  if (!PUBLIC.test(u.pathname) || u.pathname.includes('..')) return redirect(res, '/', 302);
  let file, stat;
  for (const dir of frontendRoots) {
    const candidate = path.join(dir, u.pathname === '/' ? 'index.html' : u.pathname);
    try { const s = await fs.promises.stat(candidate); if (s.isFile()) { file = candidate; stat = s; break; } } catch { /* Not in this product's folder; try the next. */ }
  }
  if (!file) return redirect(res, '/', 302);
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
  const system = runtime(pool, env, log), limited = rateLimiter(), portfolioLimited = rateLimiter({ max: 30 }), staffLimited = rateLimiter({ max: 30 }), draftLimited = rateLimiter({ max: 10, window: 3600000 }), mediaLimited = rateLimiter({ max: 60, window: 3600000 }), fallbackIpKey = token();
  // Machine endpoints get their own per-token budgets: an MCP review session or an ingest batch makes many calls a minute.
  const mcpLimited = rateLimiter({ max: 120, window: 60000 }), ingestLimited = rateLimiter({ max: 60, window: 60000 }), heldLimited = rateLimiter({ max: 3, window: 600000 });
  const FREE_MCP = /^(notifications\/|initialize$|ping$|tools\/list$)/;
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
  const creatorSession = c => c.ca_preview !== undefined ? preview.creator(system.store, c.ca_preview, env.HMAC_KEY) : system.store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
  const mobile = mobileApi.handler(system, limited);
  const csrf = value => system.privacy.csrf(value);
  const checkCsrf = (body, signed) => { if (!signed || !secretEqual(body.csrf, csrf(signed))) fail(403); };
  // Workshop funnel F5 (ADR-0014): the owner turns the GHL relays off in settings once the funnel is live.
  // GHL relays post to GHL. The setting is read on every use; during a database outage the last value read is used,
  // so relays switched off stay off, and an instance that never read it sends nothing.
  let ghlLast = false;
  const ghlOn = async () => {
    if (system.ready) try { ghlLast = (await system.pool.query("SELECT value FROM platform_settings WHERE key='funnel_ghl_relays'")).rows[0]?.value !== 'off'; } catch { /* outage: keep the last value */ }
    return ghlLast;
  };
  // Only real static files skip the one-time result line: /admin/emails/creator.paid is a page, not a file.
  const STATIC_EXT = /\.(css|js|mjs|map|svg|png|jpe?g|webp|gif|ico|csv|json|txt|woff2?|ics|pdf)$/i;
  const ghlRelay = async (...args) => await ghlOn() ? relay(...args) : 'GHL relays are off';
  const issue = async result => {
    const payload = { email: result.data.email, first_name: result.data.first_name, link: await links.mainUrl(system.pool, env, result.creator),
      dashboard_url: `${env.PUBLIC_URL}/hub`, onboarding_url: `${env.PUBLIC_URL}/start/${result.onboarding}` };
    // The branded welcome email goes through the outbox, once per onboarding link. A failure to queue never blocks the approval.
    // sent: it really goes out, through connected email or the GHL hook (creator-lifecycle.md 11).
    const queued = await mail.approved(system, result).then(id => !!id, () => { log('mail: welcome email not queued'); return false; });
    const emailOn = queued && !!(await require('./engine/messaging/adapters').realEmail(system).catch(() => null));
    const err = await ghlRelay(env, 'GHL_APPROVED_HOOK', payload, 'approve', log); return { ...payload, sent: emailOn || !err, creatorId: result.creator.id };
  };
  // Reissue and the Home nudges. A creator who finished setup has no welcome link any more (store.reissue): they get a one-use sign-in link.
  const reach = async (id, opts) => {
    const store = system.store, r = await store.reissue(id, opts);
    if (r.onboarding) return issue(r);
    const s = await store.signinLink(r.creator.id), queued = await mail.signin(system, s).then(x => !!x, () => { log('mail: sign-in link not queued'); return false; });
    const sent = queued && !!(await require('./engine/messaging/adapters').realEmail(system).catch(() => null));
    return { signin_url: `${env.PUBLIC_URL}/start/${s.signin}?next=hub`, link: await links.mainUrl(system.pool, env, r.creator), sent, creatorId: r.creator.id };
  };
  // WORKSHOP_URL: the GHL workshop page (a copy of the AI Millionaire funnel). Set it and creator links send people there.
  // Read per request: the owner can change it in the console (workshop-settings copies it into env).
  const ghlPageOf = () => /^https:\/\/[^\s]+$/.test(env.WORKSHOP_URL || '') ? env.WORKSHOP_URL : '';
  const ghlLink = (code, cid, params) => { const t = new URL(ghlPageOf()); for (const [k, v] of Object.entries({ ...params, creator: code, cid })) if (v) t.searchParams.set(k, v); return t.toString(); };
  const renderHub = async (res, name, cr, token_, params, opts, extra = {}) => {
    const { store, pool } = system, nonce = token();
    const counts = (await pool.query(`SELECT (SELECT count(*)::int FROM submissions WHERE creator_id=$1 AND status='approved') approved,
      (SELECT count(*)::int FROM creator_links WHERE creator_id=$1 AND archived_at IS NULL) campaigns`, [cr.id])).rows[0];
    const [allTime, bell] = await Promise.all([attrScreens.grouped(pool, 'portal_home', cr.id, new Date(0)), hub.notifications(pool, cr.id)]);
    const all = allTime[cr.id] || emptyMetrics(), ms = hub.milestones(all);
    opts = { ...opts, csrf: token_, who: cr.display_name, bell, level: hub.level(ms), done: { start: !!cr.agreement_accepted_at, rules: !!cr.quiz_passed_at, links: !!cr.quiz_passed_at && counts.campaigns > 0, review: counts.approved >= 3 } };
    // Setup progress above Home, and the payout reminder above Home and Earnings (spec 3.2).
    if (['home', 'payouts'].includes(name) && !opts.readonly) {
      const st = await onboarding.refresh(system, cr.id), hasCommission = (await pool.query('SELECT 1 FROM commissions WHERE creator_id=$1 LIMIT 1', [cr.id])).rows.length > 0;
      opts = { ...opts, banner: (opts.banner || '') + require('../apps/creator-portal/backend/start-views').banner(st, hasCommission, opts.base || '', name === 'home') };
    }
    const out = (html, extra = {}) => send(res, 200, html, 'text/html; charset=utf-8', nonce, extra);
    if (portalRender.NAMES.includes(name)) return out(await portalRender.render(system, name, cr, params, opts, extra), name === 'content' || name === 'home' ? { images: true } : name === 'training' ? { frames: true } : {});
    opts = await portalRender.bridge(system, cr, opts);
    if (name === 'workshops') return out(await engines.hubPage(system,cr,token_,nonce,opts));
    if (name === 'rules') return out(pathViews.rules(cr, views.content('disclosure'), extra.result, token_, hub.quiz().sort(() => Math.random() - .5), nonce, opts));
    if (name === 'drop') return out(pathViews.drop(await hub.items(pool, 'drop'), nonce, opts));
    if (name === 'hooks') return out(pathViews.hooks((await hub.items(pool, 'content')).filter(i => i.item_type === 'hook'), nonce, opts));
    if (name === 'offer') return out(pathViews.offer(nonce, opts));
    if (name === 'campaigns') {
      if (extra.id) return out(contentViews.campaign(await content.campaignForCreator(store, cr, extra.id), token_, nonce, opts));
      return out(contentViews.board(await content.board(store, cr, params.get('sort')), params.get('sort'), nonce, opts));
    }
    if (name === 'campaign-posts') {
      if (extra.id) return out(contentViews.post(await content.postDetail(store, extra.id, cr.id), token_, nonce, opts));
      return out(contentViews.posts(await content.creatorPosts(pool, cr.id), params.get('tab'), nonce, opts));
    }
    const [accts, links, providers] = await Promise.all([content.accounts(store, cr.id), social.links(pool, cr.id), social.available(system)]);
    const notice = { platform: params.get('connect'), result: params.get('result') };
    return out(hubViews.settings({ ...cr, code: await require('./lib/links').publicSlug(pool, cr) }, token_, nonce, opts, accountsViews.creatorSection(accts, token_, { ...opts, links, providers, notice }), await hub.audiences(pool)));
  };
  // Machine endpoints: bearer tokens, no cookies, no CSRF. Every auth failure is 401 with an empty body.
  const machine = async (req, res, u) => {
    const json = (status, obj) => send(res, status, JSON.stringify(obj), 'application/json');
    const deny = status => { req.resume(); return send(res, status, ''); };
    const { pool } = system;
    if (u.pathname === '/api/kit/items') {
      // Weekly content batches: one image or reel per request, posted by scripts/kit-batch.js with an MCP key that has kit:write.
      if (req.method !== 'POST') return deny(405);
      const tok = await connectors.authenticate(pool, req.headers.authorization, 'mcp');
      if (!tok) return deny(401);
      if (!tok.scopes.includes('kit:write')) return deny(403);
      if (mcpLimited(String(tok.id))) return deny(429);
      if (!/^multipart\/form-data/i.test(req.headers['content-type'] || '')) return json(400, { error: 'multipart_required' });
      const form = uploads.multipart(await readBody(req, uploads.MEDIA_MAX + 200000), req.headers['content-type']);
      if (!form.files.media?.length) return json(400, { error: 'media_required' });
      try {
        const id = await hub.saveItem(pool, 'content', { ...form.fields, published: form.fields.published !== 'off' }, await uploads.saveMedia(env, form.files.media));
        await require('./lib/push').queueCreative(pool, id);
        await hub.audit(pool, 'items/content/save (batch key)', String(id));
        return json(200, { id });
      } catch (e) { if (e.status === 400 || e.status === 413) return json(e.status, { error: e.publicMessage || e.message }); throw e; }
    }
    if (u.pathname === '/mcp') {
      if (req.method !== 'POST') return deny(405);
      // DNS rebinding guard: a browser page on another origin cannot reach the owner's tools.
      if (req.headers.origin && req.headers.origin !== env.PUBLIC_URL) return deny(403);
      const tok = await connectors.authenticate(pool, req.headers.authorization, 'mcp');
      if (!tok) return deny(401);
      let msg; try { msg = JSON.parse(await readBody(req, 20000)); } catch (e) { if (e.status === 413) throw e; return json(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }); }
      // Handshake and notifications are not counted; tool calls are.
      if (!FREE_MCP.test(String(msg?.method || '')) && mcpLimited(String(tok.id))) return send(res, 429, '');
      const out = await mcp.handle(system, tok, msg);
      return out ? json(200, out) : send(res, 202, '');
    }
    const stamp = String(req.headers['x-ca-timestamp'] || '');
    const fresh = /^\d{1,12}$/.test(stamp) && Math.abs(Date.now() / 1000 - Number(stamp)) <= 300;
    const tok = fresh ? await connectors.authenticate(pool, req.headers.authorization, 'ingest') : null;
    if (!tok) return deny(401);
    if (ingestLimited(String(tok.id))) return deny(429);
    if (u.pathname === '/api/connectors/work') return req.method === 'GET' ? json(200, await connectors.workFor(pool, tok)) : deny(405);
    if (req.method !== 'POST') return deny(405);
    let body; try { body = JSON.parse(await readBody(req, 20000)); } catch (e) { if (e.status === 413) throw e; return json(400, { error: 'invalid_json' }); }
    try { return json(200, await connectors.ingest(system, tok, body)); } catch (e) { if (e.status === 400) return json(400, { error: 'invalid_request' }); throw e; }
  };
  let workshopAt = 0, draftsComing = new Set(), portfolioComing = new Set();
  // One draft file coming in, from the portal or the app. The size, the piece, the places and the limits are checked before any of it is read.
  const incoming = async (req, creator, item, use) => {
    const { pool } = system, refuse = e => { req.resume(); throw e; };
    if (Number(req.headers['content-length']) > uploads.MEDIA_MAX + 200000) refuse(Object.assign(new Error('Too large'), { status: 413, publicMessage: 'Files can be up to 100 MB.' }));
    await (item ? plans.canUpload(pool, creator, item) : plans.canHold(pool, creator)).catch(refuse);
    // One at a time each, three in all, so one creator cannot hold every place. A refusal here does not use up one of their ten an hour.
    const mine = String(creator.id);
    if (draftsComing.has(mine)) refuse(Object.assign(new Error('Already sending'), { status: 409, publicMessage: 'Your last upload is still coming in. Try again in a minute.' }));
    // shortcut: three at a time, per server process. RESERVE in uploads.js covers these and the six portfolio places, so raise them together.
    if (draftsComing.size >= 3) refuse(Object.assign(new Error('Busy'), { status: 503, publicMessage: 'Other uploads are coming in. Try again in a minute.' }));
    const [limit, key] = item ? [draftLimited, `draft:${mine}`] : [mediaLimited, `held:${mine}`];
    if (limit(key)) refuse(Object.assign(new Error('Too many'), { status: 429, retryAfter: limit.retryAfter(key), publicMessage: 'Too many uploads in the last hour. Try again later.' }));
    draftsComing.add(mine);
    let form;
    try { req.slow(); form = await uploads.receive(req, env, 'drafts'); return await use(form); }
    finally { draftsComing.delete(mine); await form?.drop().catch(() => log('drafts: unfinished upload not cleared')); }
  };
  const server = http.createServer((req, res) => adminViews.attention.run({ count: 0 }, async () => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    // A request body has 15 seconds to arrive. Only a signed in upload of a big file clears this (server.requestTimeout is the outer limit).
    const slow = setTimeout(() => { if (!req.complete) req.destroy(); }, 15000); slow.unref();
    res.on('close', () => clearTimeout(slow)); req.slow = () => clearTimeout(slow);
    if (system.ready && Date.now() - workshopAt > 60000) { workshopAt = Date.now(); await workshopSettings.apply(system.pool, env).catch(e => log('workshop settings: ' + errorLabel(e))); }
    res.setHeader('Referrer-Policy', 'no-referrer');
    let u;
    try {
      u = new URL(req.url, 'http://internal'); const c = cookies(req);
      if (u.pathname === '/healthz') { const h = await ops.health(system); res.setHeader('Cache-Control', 'no-store'); return send(res, h.ok ? 200 : 503, JSON.stringify(h), 'application/json'); }
      // The result line from the last console action: shown once on the next console page, then cleared.
      if (c.ca_said && req.method === 'GET' && u.pathname.startsWith('/admin') && !STATIC_EXT.test(u.pathname)) { adminViews.attention.getStore().said = String(c.ca_said).slice(0, 300); res.setHeader('Set-Cookie', 'ca_said=; Path=/admin; Max-Age=0; HttpOnly; SameSite=Lax'); }
      const { store, privacy: p, pool } = system;
      const ip = p ? p.ip(clientIp(req)) : createHmac('sha256', fallbackIpKey).update(clientIp(req)).digest('hex');
      if (/^\/(hub|me|start|login)(\/|$)/.test(u.pathname) && preview.read(c.ca_preview, env.HMAC_KEY)) res.creatorPreview = true;
      // Fail closed even for an expired preview cookie, before parsing uploads or using a real session.
      if (c.ca_preview !== undefined && /^\/(hub|me|start|login)(\/|$)/.test(u.pathname) && !['GET', 'HEAD'].includes(req.method)) {
        req.resume(); return send(res, 403, preview.MESSAGE, 'text/plain; charset=utf-8');
      }
      if (u.pathname === '/app' || u.pathname.startsWith('/app/')) {
        if (['GET', 'HEAD'].includes(req.method) && u.searchParams.has('preview')) {
          const signed = u.searchParams.get('preview');
          await preview.creator(store, signed, env.HMAC_KEY);
          const s = preview.read(signed, env.HMAC_KEY);
          res.setHeader('Set-Cookie', cookie('ca_preview', signed, Math.max(0, Math.floor((s.exp - Date.now()) / 1000))));
        }
        return await appFile(req, res, u);
      }
      if (u.pathname === '/get-app' && ['GET', 'HEAD'].includes(req.method)) {
        const r = require('../apps/creator-portal/backend/get-app').route(env, req.headers['user-agent'] || '');
        return r.redirect ? redirect(res, r.redirect, 302) : send(res, 200, r.html);
      }
      if (await engines.publicRoute(system,req,res,u,c,ip,{send,redirect,cookie,limited})) return;
      if (u.pathname === '/api/m/v1' || u.pathname.startsWith('/api/m/v1/')) return await mobile(req,res,u,ip,c.ca_preview,incoming);
      if (!system.ready && u.pathname !== '/api/apply' && /^\/(c|w|admin|start|me|hub|login|api\/register|api\/connectors|mcp|uploads|drafts|hooks)(?:\/|$)/.test(u.pathname)) {
        if (/^\/c\//.test(u.pathname)) return redirect(res, '/', 302);
        fail(503);
      }
      if (['/api/connectors/views', '/api/connectors/work', '/mcp', '/api/kit/items'].includes(u.pathname)) return await machine(req, res, u);
      if (req.method === 'POST') {
        // A draft can be 100 MB, so the session, the item and the limits are all checked before any of it is read.
        const sending = /^\/hub\/(?:plan\/(\d{1,18})\/draft|media)$/.exec(u.pathname);
        if (sending) {
          const refuse = e => { req.resume(); throw e; };
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY)) || refuse(Object.assign(new Error('Signed out'), { status: 401, publicMessage: 'Sign in again to send your draft.', back: '/login', backLabel: 'Sign in' }));
          if (!/^multipart\/form-data/i.test(req.headers['content-type'] || '')) refuse(Object.assign(new Error('Not a form'), { status: 400 }));
          const held = await incoming(req, creator, sending[1], async form => {
            checkCsrf(form.fields, c.ca_creator);
            if (sending[1]) plans.captionOf(form.fields.caption);
            const media = form.media; if (!media) fail(400, 'Choose a video or an image.');
            if (!sending[1]) return plans.hold(pool, creator, media);
            try { await plans.submit(pool, creator, sending[1], form.fields, media); }
            catch (e) { await plans.dropFiles(pool, env, [media.url.slice('/drafts/'.length)]).catch(() => log('drafts: unused file not removed')); throw e; }
          });
          if (held) return send(res, 200, JSON.stringify(held), 'application/json');
          return redirect(res, `/hub/plan/${sending[1]}`);
        }
        // Portfolio file from the application form. Stored privately; only an admin session can open it.
        // Anyone can send one, so the size, the places and the limit are checked before any of it is read. The form sends one at a time and waits its turn on a 503.
        if (u.pathname === '/api/apply/media') {
          const refuse = status => { req.resume(); fail(status); };
          if (Number(req.headers['content-length']) > uploads.MEDIA_MAX + 200000) refuse(413);
          if (portfolioComing.has(ip) || portfolioComing.size >= 6) refuse(503);
          if (portfolioLimited(ip)) { res.setHeader('Retry-After', portfolioLimited.retryAfter(ip)); refuse(429); }
          portfolioComing.add(ip);
          let form;
          try {
            clearTimeout(slow);
            form = await uploads.receive(req, env, 'portfolio');
            if (!form.media) fail(400);
            await form.media.keep();
            return send(res, 200, JSON.stringify({ name: form.media.url.split('/').pop(), kind: form.media.kind }), 'application/json');
          } finally { portfolioComing.delete(ip); await form?.drop().catch(() => log('portfolio: unfinished upload not cleared')); }
        }
        // Only signed creators and owners get the larger multipart upload limits.
        const upload = /^\/hub\/(?:campaign-posts\/\d{1,18}\/views|profile)$/.test(u.pathname) && /^multipart\/form-data/i.test(req.headers['content-type'] || '')
          && readSession(c.ca_creator, env.HMAC_KEY)?.role === 'creator';
        // One lookup per request: the owner password cookie or an active staff session.
        const who = /^\/(?:admin\/|join\/profile$)/.test(u.pathname) ? await team.principal(system, c) : null;
        const pageUpload = /^\/admin\/html-pages\/\d{1,18}\/(file|paste)$/.test(u.pathname) && who && /^multipart\/form-data/i.test(req.headers['content-type'] || '');
        const mediaUpload = (/^\/admin\/(?:items\/content\/save|kit\/new|kit\/\d{1,18}\/(?:media|cover)|creators\/\d{1,18}\/photo|team\/profile)$/.test(u.pathname) && who || u.pathname === '/join/profile' && who) && /^multipart\/form-data/i.test(req.headers['content-type'] || '');
        if (mediaUpload) clearTimeout(slow);
        const raw = await readBody(req,mediaUpload ? uploads.MEDIA_MAX + 200000 : pageUpload ? await engines.pageUploadLimit(system,u.pathname) : u.pathname === '/hooks/stripe' ? 1048576 : u.pathname === '/hub/send' ? 40000 : upload ? uploads.MAX + 20000 : 20000);
        if (u.pathname === '/hooks/stripe') {
          if (!verifyStripe(raw, req.headers['stripe-signature'], env.STRIPE_WEBHOOK_SECRET)) { if (ops.signatureAlert(env.STRIPE_WEBHOOK_SECRET, req.headers['stripe-signature'])) await ops.stripeProblem(system, 'signature'); fail(400); }
          try { await handleStripe(pool, parseBody(raw), env, p, log); } catch (e) { if (!(e.status < 500)) await ops.stripeProblem(system, 'failed'); throw e; }
          return send(res, 200, '{}', 'application/json');
        }
        const form = upload || pageUpload || mediaUpload ? uploads.multipart(raw, req.headers['content-type']) : null;
        const b = form ? form.fields : parseBody(raw, req.headers['content-type']);
        if (['/api/apply', '/api/register'].includes(u.pathname)) {
          const guard = submissionGuard(b, `${u.pathname}:${ip}`, limited);
          if (guard === 429) res.setHeader('Retry-After', limited.retryAfter(`${u.pathname}:${ip}`));
          if (guard) return send(res, guard, guard === 200 && req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? views.thanks() : '{}', 'text/html; charset=utf-8');
          if (u.pathname === '/api/apply') {
            const a = cleanApplication(b); if (!validApplication(a)) fail(400);
            // Every file the application names must be here before it is saved. The form sends any missing one again.
            const missing = await uploads.missing(env, a.portfolio).catch(e => { log(`portfolio: files could not be checked ${errorLabel(e)}`); fail(500); });
            if (missing.length) return send(res, 410, JSON.stringify({ error: 'files', missing }), 'application/json');
            if (system.ready) a.answers = await hub.answers(pool, b.answers);
            let saved, relayOnly = !system.ready;
            if (system.ready) try { saved = await store.apply(a, ip); } catch { system.disable(); relayOnly = true; }
            // A repeat email gets the same answer as a new one, so the form cannot tell anyone who has applied or has an account.
            if (saved?.duplicate) return send(res, 200, '{}', 'application/json');
            // An alert that fails to queue must never fail the application.
            if (saved) mail.applied(system, saved.id, a).catch(() => log('mail: application receipt not queued'));
            if (saved) team.notify(system, 'applications', String(saved.id)).catch(() => log('notify: applications alert not queued'));
            // Saved applications relay after the reply, so a new email answers as fast as a repeat one (no timing tell).
            if (saved) {
              ghlRelay(env, 'GHL_HOOK', a, 'apply', log).then(error => store.relayResult('applications', saved.id, error)).catch(() => system.disable());
              return send(res, 200, '{}', 'application/json');
            }
            const error = await ghlRelay(env, 'GHL_HOOK', a, 'apply', log);
            if (relayOnly && error) return send(res, ['GHL_HOOK not set', 'GHL relays are off'].includes(error) ? 503 : 502, '{}', 'application/json');
            return send(res, 200, '{}', 'application/json');
          }
          const a = cleanRegistration(b); if (!validRegistration(a)) fail(400);
          // A browser that blocks cookies still carries the click id in the form (spec 7.4 step 2).
          const jar = !c.ca_cid && /^[\w-]{43}$/.test(b.cid || '') ? { ...c, ca_cid: b.cid, ca_ref: a.creator_code, cid_source: 'form' } : c;
          const answers = system.ready ? await require('./lib/workshop-page').answers(pool, b) : {};
          const { id, creator } = await engines.register(system,a,jar,ip,{workshopId:b.workshop_id,answers});
          // A session on the workshop journey sends its own messages: its sign-ups never go to GHL (F4).
          const journey = system.ready && /^\d{1,18}$/.test(String(b.workshop_id ?? '')) && (await pool.query('SELECT journey FROM workshops WHERE id=$1', [b.workshop_id])).rows[0]?.journey;
          const error = journey ? 'Workshop funnel: not sent to GHL' : await ghlRelay(env, 'GHL_WORKSHOP_HOOK', { ...a, creator_code: creator?.code || '', creator_name: creator?.display_name || '' }, 'register', log);
          await store.relayResult('registrations', id, error);
          return req.headers['content-type']?.startsWith('application/x-www-form-urlencoded') ? send(res, 200, views.thanks(/^\d{1,18}$/.test(String(b.workshop_id ?? '')))) : send(res, 200, '{}', 'application/json');
        }
        if (u.pathname === '/hooks/ghl/registered') {
          // The workshop page lives in GHL; its workflow posts each sign-up back here so the creator is credited (we only read from GHL here).
          // A forged post could credit any buyer email. With the X-GHL-Secret header (or ghl_registered_auth=open) it is credited as before;
          // a wrong header is refused. Without the header (the owner cannot add one in GHL) it is taken only for a fresh counted click
          // that has not made a sign-up yet, and held for the owner in Queues, never credited (store.register opts.held).
          // Only refused posts count toward the per-address limit, so a launch burst of good posts from GHL's few IPs is never refused.
          if (ingestLimited.over(`ghlreg:${ip}`)) fail(429);
          const refuse = () => { ingestLimited(`ghlreg:${ip}`); fail(401); };
          const open = system.ready && (await pool.query("SELECT value FROM platform_settings WHERE key='ghl_registered_auth'")).rows[0]?.value === 'open';
          const header = req.headers['x-ghl-secret'];
          if (!open && header !== undefined && !secretEqual(header, env.GHL_INBOUND_SECRET)) refuse();
          const unsigned = !open && header === undefined;
          let q = {}; try { q = Object.fromEntries(new URL(str(b.page_url, 2000)).searchParams); } catch { /* no page URL sent */ }
          const a = cleanRegistration({ ...b, consent: b.consent || 'on', creator_code: b.creator || q.creator }); if (!validRegistration(a)) fail(400);
          const cid = [b.cid, q.cid].find(v => /^[\w-]{43}$/.test(v || '')) || '';
          // An organic sign-up (no click id) is not an attack sign: take no action and do not count it, so a launch burst of them
          // from GHL's shared IPs cannot use up the limit that creator-linked posts from the same IPs need (review 15 Dec, 1).
          if (unsigned && !cid) return send(res, 200, JSON.stringify({ creator: null, held: false }), 'application/json');
          if (unsigned && heldLimited(`ghlcid:${cid}`)) refuse();
          const { creator } = await store.register(a, unsigned ? {} : cid ? { ca_cid: cid, ca_ref: a.creator_code } : {}, ip, { source: 'ghl_hook', held: unsigned ? cid : null })
            .catch(e => { if (unsigned && e.status === 401) refuse(); throw e; });
          return send(res, 200, JSON.stringify(unsigned ? { creator: null, held: true } : { creator: creator?.code || null }), 'application/json');
        }
        if (u.pathname === '/hooks/ghl/attended') {
          if (!secretEqual(req.headers['x-ghl-secret'], env.GHL_INBOUND_SECRET)) fail(401);
          if (typeof b.email !== 'string' || !validEmail(b.email.trim())) fail(400);
          await store.attend(b.email); return send(res, 200, '{}', 'application/json');
        }
        if (/^\/(?:join|auth\/google)(?:\/|$)/.test(u.pathname) && await staffRoutes.handle({ system, req, res, u, c, b, form, who, ip, cookie, send, redirect, limited: staffLimited, csrfOk: { token: csrf, check: checkCsrf } })) return;
        if (u.pathname === '/admin/login') {
          if (readSession(c.ca_login, env.HMAC_KEY)?.role !== 'login') fail(403); checkCsrf(b, c.ca_login);
          if (limited(`login:${ip}`)) fail(429);
          if (!secretEqual(b.password, env.ADMIN_PASSWORD)) return send(res, 401, hubViews.adminLogin('Please check your password.', csrf(c.ca_login)));
          const signed = signSession({ role: 'admin', binding: adminBinding(env), nonce: token() }, env.HMAC_KEY);
          res.setHeader('Set-Cookie', cookie('ca_admin', signed, 43200)); return redirect(res, '/admin');
        }
        if (u.pathname.startsWith('/admin/')) {
          if (!who) fail(401); checkCsrf(b, who.cookie); team.authorize(who, 'POST', u.pathname);
          res.resultOf = { path: u.pathname, body: b, secure: !!env.PUBLIC_URL?.startsWith('https:') };
          adminViews.attention.getStore().count = await engines.workflows.attentionCount(pool);
          if (u.pathname === '/admin/logout') { res.setHeader('Set-Cookie', [cookie('ca_admin', '', 0), cookie('ca_staff', '', 0)]); return redirect(res, '/admin'); }
          await hub.audit(pool, u.pathname.replace(/\/\d+/g, '/#').slice(7), (u.pathname.match(/\d+/g) || []).join('/'), 'by ' + who.by);
          if (u.pathname === '/admin/team/invite' && staffLimited('invite:' + who.by)) fail(429, 'Too many invites. Try again later.');
          const abPost = await affB.adminPost(system, u, b, who);
          if (abPost) { res.resultLine = abPost.line; return redirect(res, abPost.location); }
          const consolePost = await consoleRoutes.post(system, u, b, form, who);
          if (consolePost) { if (consolePost.line) res.resultLine = consolePost.line; return consolePost.json ? send(res, 200, JSON.stringify(consolePost.json), 'application/json') : redirect(res, consolePost.location); }
          // Workshop link and dates, shown at the top of the Workshops page.
          if (u.pathname === '/admin/workshops/link') { await workshopSettings.saveUrl(pool, env, b.url); return redirect(res, '/admin/workshops?saved=link'); }
          if (u.pathname === '/admin/workshops/dates') { await workshopSettings.addDate(pool, env, b); return redirect(res, '/admin/workshops?saved=date'); }
          const wd = /^\/admin\/workshops\/dates\/(\d{1,18})\/delete$/.exec(u.pathname);
          if (wd) { await workshopSettings.removeDate(pool, env, wd[1]); return redirect(res, '/admin/workshops'); }
          const engine = await engines.admin(system,u,b.csrf,b,form?.files?.file,who.by);
          if (engine?.line) res.resultLine = engine.line;
          if (engine) return engine.json ? send(res,engine.status || 200,JSON.stringify(engine.json),'application/json') : engine.location ? redirect(res,engine.location) : send(res,200,engine.html);
          let x = /^\/admin\/campaigns\/(?:(save)|(\d{1,18})\/(save|launch|pause|resume|end|top-up|delete))$/.exec(u.pathname);
          if (x) {
            if (x[1]) return redirect(res, `/admin/campaigns/${await content.saveCampaign(pool, null, b)}`);
            if (x[3] === 'save') await content.saveCampaign(pool, x[2], b); else await content.campaignAction(pool, x[2], x[3], b);
            return redirect(res, x[3] === 'delete' ? '/admin/campaigns' : `/admin/campaigns/${x[2]}${x[3] === 'save' && b.from === 'settings' ? '?tab=settings' : ''}`);
          }
          x = /^\/admin\/campaigns\/(\d{1,18})\/members\/(\d{1,18})\/(approve|decline|ban|unban)$/.exec(u.pathname);
          if (x) { if (x[3] === 'ban' && b.confirm !== 'on') fail(400, 'Tick the box to confirm the ban.'); await content.memberAction(pool, x[1], x[2], x[3], b); return redirect(res, `/admin/campaigns/${x[1]}`); }
          x = /^\/admin\/campaign-posts\/(\d{1,18})\/(approve|reject|ban|flag|unflag|views)$/.exec(u.pathname);
          if (x) { if (x[2] === 'ban' && b.confirm !== 'on') fail(400, 'Tick the box to confirm the ban.'); if (x[2] === 'views') await content.ownerViews(pool, x[1], b); else await content.postAction(pool, x[1], x[2], b); return redirect(res, `/admin/campaign-posts/${x[1]}`); }
          x = /^\/admin\/view-snapshots\/(\d{1,18})\/(verify|reject|void)$/.exec(u.pathname);
          if (x) {
            await content.snapshotAction(pool, x[1], x[2], b);
            const v = (await pool.query('SELECT submission_id FROM content_view_snapshots WHERE id=$1', [x[1]])).rows[0];
            return redirect(res, `/admin/campaign-posts/${v.submission_id}`);
          }
          x = /^\/admin\/accounts\/(?:(bulk)|(\d{1,18})\/(activate|suspend))$/.exec(u.pathname);
          if (x) {
            const action = x[3] || b.action, ids = x[2] ? [x[2]] : Object.keys(b).filter(k => /^id_\d{1,18}$/.test(k) && b[k] === 'on').map(k => k.slice(3));
            if (!['activate', 'suspend'].includes(action)) fail(400, 'Choose activate or suspend.');
            await accounts.setStatus(pool, ids, action === 'activate' ? 'active' : 'suspended', { confirmed: b.confirm === 'on' });
            return redirect(res, x[2] ? `/admin/accounts/${x[2]}` : '/admin/accounts');
          }
          x = /^\/admin\/account-posts\/(\d{1,18})\/(attach|ignore|confirm)$/.exec(u.pathname);
          if (x) {
            if (x[2] === 'attach') return redirect(res, `/admin/campaign-posts/${await accounts.attach(store, x[1], b.campaign_id)}`);
            if (x[2] === 'confirm') { if (b.confirm !== 'on') fail(400, 'Tick the box to confirm the post is from this account.'); await accounts.confirmOwner(pool, x[1]); }
            else await accounts.ignore(pool, x[1]);
            const p = (await pool.query('SELECT account_id FROM content_account_posts WHERE id=$1', [x[1]])).rows[0];
            return redirect(res, `/admin/accounts/${p.account_id}`);
          }
          x = /^\/admin\/connectors\/([a-z][a-z0-9-]{1,39})\/(save|enable|disable|disconnect|test|fetch|tokens\/issue)$/.exec(u.pathname);
          if (x) {
            let shown = null, note = null;
            if (x[2] === 'save') await connectors.save(store, x[1], b);
            else if (x[2] === 'disconnect') await connectors.disconnect(store, x[1]);
            else if (x[2] === 'enable' || x[2] === 'disable') await connectors.toggle(store, x[1], x[2] === 'enable');
            else if (x[2] === 'tokens/issue') shown = await connectors.issue(pool, { purpose: 'ingest', connectorId: x[1], label: b.label });
            else note = connectors.describe(await (x[2] === 'test' ? connectors.test(system, x[1]) : connectors.fetchNow(system, x[1])), x[2]);
            if (!shown && !note) return redirect(res, '/admin/connectors/integrations');
            return send(res, 200, await consoleRoutes.connected(system, csrf(who.cookie), who, shown, note));
          }
          x = /^\/admin\/(?:connector-tokens\/(\d{1,18})\/(rotate|revoke)|mcp-tokens\/(issue))$/.exec(u.pathname);
          if (x) {
            let shown = null;
            if (x[3]) shown = await connectors.issue(pool, { purpose: 'mcp', label: b.label, scopes: connectors.SCOPES.filter(s => b['scope_' + s.replace(':', '_')] === 'on') });
            else if (x[2] === 'rotate') shown = await connectors.rotate(pool, x[1]);
            else await connectors.revoke(pool, x[1]);
            if (!shown) return redirect(res, '/admin/connectors/integrations');
            return send(res, 200, await consoleRoutes.connected(system, csrf(who.cookie), who, shown, null));
          }
          if (u.pathname === '/admin/campaign-settings/save') { await content.saveSettings(pool, b); return redirect(res, '/admin/campaign-settings'); }
          x = /^\/admin\/campaign-settings\/terms\/(approve|withdraw)$/.exec(u.pathname);
          if (x) { if (b.confirm !== 'on') fail(400, 'Tick the box to confirm.'); await content.approveTerms(pool, x[1] === 'approve'); return redirect(res, '/admin/campaign-settings'); }
          x = /^\/admin\/creators\/(\d{1,18})\/(name|note|reset-password)$/.exec(u.pathname);
          if (x) {
            if (x[2] === 'name') await hub.rename(store, x[1], b.display_name);
            else if (x[2] === 'note') await hub.note(store, x[1], b.note);
            else await hub.resetPassword(pool, x[1]);
            return redirect(res, `/admin/creators/${x[1]}${x[2] === 'reset-password' ? '' : '?tab=settings'}`);
          }
          x = /^\/admin\/creators\/(\d{1,18})\/links\/(\d{1,18})\/(archive|restore)$/.exec(u.pathname);
          if (x) { await portal.archiveLink(pool, (await hub.creatorById(store, x[1])).id, x[2], x[3] === 'restore'); return redirect(res, `/admin/creators/${x[1]}?tab=links`); }
          x = /^\/admin\/items\/(content|lesson|announcement)\/(?:(save)|(\d{1,18})\/delete)$/.exec(u.pathname);
          if (x) {
            if (x[2]) {
              const id = await hub.saveItem(pool, x[1], b, form?.files?.media?.length ? await uploads.saveMedia(env, form.files.media) : null);
              if (x[1] === 'content') await require('./lib/push').queueCreative(pool, id);
            } else await hub.deleteItem(pool, x[1], x[3]);
            return redirect(res, adminViews.kindPath[x[1]]);
          }
          x = /^\/admin\/payouts\/(\d{1,18})\/(paid|cancel)$/.exec(u.pathname);
          if (x) { if (x[2] === 'paid') await payouts.markPaid(pool, x[1], b.reference); else await payouts.cancel(pool, x[1], b.reason); return redirect(res, '/admin/payouts'); }
          x = /^\/admin\/creators\/(\d{1,18})\/(rate|payout-details)$/.exec(u.pathname);
          if (x) {
            const cr = await hub.creatorById(store, x[1]);
            if (x[2] === 'rate') { await hub.setRate(pool, cr.id, b.rate); return redirect(res, `/admin/creators/${cr.id}?tab=settings`); }
            // Viewing full payout details is a POST so it needs CSRF and lands in the audit log above.
            adminViews.attention.getStore().frame = { data: await consoleRoutes.shellData(system), who };
            return send(res, 200, adminViews.payoutDetails(cr, payouts.readDetails(store, cr), csrf(who.cookie)));
          }
          // The team adds a creator directly: the same application and approval path, so links, sign-in and the welcome hook all match.
          if (u.pathname === '/admin/creators/add') {
            const a = cleanApplication({ ...b, platforms: [{ name: b.platform, link: b.link, audience: '' }] });
            if (!(a.first_name && a.last_name && validEmail(a.email) && a.phone && a.platforms.length)) fail(400, 'Fill in name, email, phone and a profile link starting with https://');
            a.source = 'Added by the team';
            // One creator per email, checked before anything is saved, so a refused invite leaves no stray application (creator-lifecycle.md 4).
            const dup = (await pool.query('SELECT id FROM creators WHERE email_hmac=$1 LIMIT 1', [system.privacy.email(a.email)])).rows[0];
            if (dup) fail(409, 'This email already belongs to a creator. Open Creators to find them.');
            const saved = await store.apply(a, 'admin');
            if (saved.duplicate) fail(409, 'This email already has an open application. Approve it in Applications.');
            return send(res, 200, await consoleRoutes.issued(system, csrf(who.cookie), await issue(await store.approve(saved.id)), who));
          }
          if (u.pathname === '/admin/settings/interview-url') {
            const url = String(b.url || '').trim();
            if (url && !/^https:\/\/[^\s<>"]{4,490}$/.test(url)) fail(400, 'Use a full link starting with https://');
            if (url) await pool.query("INSERT INTO platform_settings(key,value) VALUES('interview_url',$1) ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()", [url]);
            else await pool.query("DELETE FROM platform_settings WHERE key='interview_url'");
            return redirect(res, /^\/admin\/applications\/\d{1,18}$/.test(b.back || '') ? b.back : '/admin/applications');
          }
          const iv = /^\/admin\/applications\/(\d{1,18})\/interview$/.exec(u.pathname);
          if (iv) { await store.interview(iv[1], b); return redirect(res, `/admin/applications/${iv[1]}#interview`); }
          const inv = /^\/admin\/applications\/(\d{1,18})\/interview-email$/.exec(u.pathname);
          if (inv) { res.resultLine = await mail.interview(system, inv[1], b); return redirect(res, `/admin/applications/${inv[1]}`); }
          let m = /^\/admin\/applications\/(\d+)\/(approve|decline)$/.exec(u.pathname);
          if (m) {
            if (m[2] === 'decline') { await store.decline(m[1], b.reason); return redirect(res, '/admin/applications'); } // the console promises the applicant is not emailed (creator-lifecycle.md 2)
            return send(res, 200, await consoleRoutes.issued(system, csrf(who.cookie), await issue(await store.approve(m[1])), who));
          }
          // Resend all: the same relay as one Resend, one row at a time, capped so a request stays inside the timeout.
          if (u.pathname === '/admin/queues/resend-all') {
            for (const r of (await store.queues()).unrelayed.slice(0, 25)) {
              const error = await ghlRelay(env, r.table === 'applications' ? 'GHL_HOOK' : 'GHL_WORKSHOP_HOOK', await store.relayPayload(r.table, r.id), 'resend', log);
              await store.relayResult(r.table, r.id, error);
            }
            return redirect(res, '/admin/queues');
          }
          m = /^\/admin\/(applications|registrations)\/(\d+)\/resend$/.exec(u.pathname);
          if (m) {
            const key = m[1] === 'applications' ? 'GHL_HOOK' : 'GHL_WORKSHOP_HOOK';
            const error = await ghlRelay(env, key, await store.relayPayload(m[1], m[2]), 'resend', log);
            await store.relayResult(m[1], m[2], error); return redirect(res, '/admin/queues');
          }
          m = /^\/admin\/registrations\/(\d+)\/attribute$/.exec(u.pathname);
          if (m) { await store.attribute(m[1]); return redirect(res, '/admin/queues'); }
          m = /^\/admin\/payments\/(\d+)\/approve$/.exec(u.pathname);
          if (m) { await approvePayment(pool, m[1]); return redirect(res, '/admin/queues'); }
          m = /^\/admin\/creators\/(\d+)\/(pay|clawbacks|deactivate|reactivate|erase)$/.exec(u.pathname);
          if (m) {
            if (m[2] === 'erase') { if (b.confirm !== 'on') fail(400, 'Tick the box to confirm.'); const done = await store.erase(m[1]); if (done.tokens?.length) require('./lib/social').revokeAll(system, done.tokens).catch(() => log('erase: platform revoke failed')); for (const f of done.drafts || []) await plans.dropFiles(pool, env, [f]).catch(() => log('erase: a draft file is left for the hourly clean up')); return redirect(res, `/admin/creators/${m[1]}`); }
            if (m[2] === 'pay') {
              // The amount the owner confirmed must still be what is due, or a line that cleared since page load would be recorded as paid unsent.
              if (!/^-?\d{1,15}$/.test(String(b.amount ?? '')) || !/^[a-z]{3}$/.test(String(b.currency ?? '')) || !/^[\w-]{22}$/.test(String(b.lines ?? ''))) fail(400, 'Reload Payouts and try again.');
              await payouts.payAll(pool, m[1], b.reference, Date.now(), { amount: Number(b.amount), currency: b.currency, lines: b.lines });
              return redirect(res, '/admin/payouts');
            }
            if (m[2] === 'clawbacks') { await payouts.settleClawbacks(pool, m[1]); return redirect(res, '/admin/payouts'); }
            await store.status(m[1], m[2] === 'deactivate' ? 'inactive' : 'active');
            return redirect(res, `/admin/creators/${m[1]}`);
          }
          // Home nudge: email each creator in the group a fresh welcome (same relay as Reissue), capped so the request stays fast.
          // Creators list: one row's action (one=action:id) or the ticked rows (action + ids). Reminders are capped like the Home nudge.
          if (u.pathname === '/admin/creators/bulk') {
            const [one, oneId] = String(b.one || '').split(':');
            const action = one || b.action, ids = (oneId ? [oneId] : [].concat(b.ids || []).flatMap(x => String(x).split(','))).filter(x => /^\d{1,18}$/.test(x)).slice(0, 100);
            if (!['remind', 'pause', 'resume'].includes(action) || !ids.length) fail(400, 'Pick at least one creator.');
            // A reminder is for creators still setting up; one who finished is skipped.
            if (action === 'remind') { let sent = 0; const live = new Set((await pool.query("SELECT id::text id FROM creators WHERE id=ANY($1::bigint[]) AND status='active' AND onboarding_completed_at IS NULL", [ids])).rows.map(r => r.id)); const todo = ids.filter(x => live.has(x)).slice(0, 25); for (const id of todo) sent += (await issue(await store.reissue(id))).sent ? 1 : 0; if (!todo.length) res.resultLine = 'They have all finished setup, so no invite was sent.'; else if (!sent) res.resultLine = 'New invite links made, but the welcome email is not connected, so nothing was sent. Open a creator and copy their link to send it yourself.'; }
            else {
              // A creator who asked to delete their account is never resumed; the rest go ahead and the line says who was skipped.
              const gone = action === 'resume' ? new Set((await pool.query('SELECT creator_id::text id FROM deletion_requests WHERE creator_id=ANY($1::bigint[])', [ids])).rows.map(r => r.id)) : new Set();
              for (const id of ids) if (!gone.has(id)) await store.status(id, action === 'pause' ? 'inactive' : 'active');
              if (gone.size) res.resultLine = `${gone.size === 1 ? 'One creator was' : gone.size + ' creators were'} not resumed because they asked to delete their account.`;
            }
            return redirect(res, ['/admin', '/admin/tasks'].includes(b.back) ? b.back : '/admin/creators' + (b.back && /^\?[\w=&%.-]*$/.test(b.back) ? b.back : ''));
          }
          m = /^\/admin\/creators\/nudge\/(agreement|nopassword)$/.exec(u.pathname);
          if (m) {
            if (b.confirm !== 'on') fail(400, 'Tick the box to confirm.');
            const why = m[1] === 'agreement' ? 'agreement not accepted' : 'no password set';
            const group = (await hub.attention(store)).filter(c => c.why.includes(why)).slice(0, 25);
            let sent = 0; for (const c of group) sent += (await reach(c.id)).sent ? 1 : 0; if (!sent) res.resultLine = 'New invite links made, but the welcome email is not connected, so nothing was sent.';
            return redirect(res, `/admin?nudged=${group.length}`);
          }
          m = /^\/admin\/creators\/(\d+)\/reissue$/.exec(u.pathname);
          if (m) return send(res, 200, await consoleRoutes.issued(system, csrf(who.cookie), await reach(m[1], { signOut: true }), who, true));
        }
        if (u.pathname === '/start/' || u.pathname === '/start') {
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
          if (!creator) fail(404); checkCsrf(b, c.ca_creator);
          if (b.agreement) fail(400, 'Accept the agreement on the agreement page.');
          await store.onboarding(creator, b, null, ip); await onboarding.refresh(system, creator.id); return redirect(res, '/hub/start');
        }
        if (u.pathname.startsWith('/me/')) {
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
          if (!creator) fail(404); checkCsrf(b, c.ca_creator);
          if (u.pathname === '/me/signout') { res.setHeader('Set-Cookie', cookie('ca_creator', '', 0)); return redirect(res, '/'); }
          if (u.pathname === '/me/settings') { await portal.settings(store, creator.id, b); return redirect(res, '/hub/settings'); }
          if (u.pathname === '/me/slug') await links.changeSlug(pool, { creatorId: creator.id, slug: b.slug, by: 'creator', actor: 'creator' });
          else if (u.pathname === '/me/links') await portal.createLink(pool, creator.id, b);
          else {
            const link = /^\/me\/links\/(\d+)\/(archive|restore)$/.exec(u.pathname);
            if (!link) fail(404);
            await portal.archiveLink(pool, creator.id, link[1], link[2] === 'restore');
          }
          return redirect(res, '/hub/links?range=' + portal.period(b.range).range);
        }
        if (u.pathname === '/login') {
          if (readSession(c.ca_clogin, env.HMAC_KEY)?.role !== 'clogin') fail(403); checkCsrf(b, c.ca_clogin);
          const email = typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 200) : '';
          if (limited(`clogin:${ip}`) || (email && limited(`clogin:${p.email(email)}`))) fail(429);
          const creator = await hub.login(store, email, b.password);
          if (!creator) return send(res, 401, hubViews.login(csrf(c.ca_clogin), 'That email and password do not match.'));
          sessionCookie(creator, res); return redirect(res, '/hub');
        }
        // Self-serve way back in (creator-lifecycle.md 20): a new setup link by email. Same reply either way, so it does not reveal who is a creator.
        if (u.pathname === '/login/link') {
          if (readSession(c.ca_clogin, env.HMAC_KEY)?.role !== 'clogin') fail(403); checkCsrf(b, c.ca_clogin);
          const email = typeof b.email === 'string' ? b.email.trim().toLowerCase().slice(0, 200) : '';
          if (limited(`clink:${ip}`) || (email && limited(`clink:${p.email(email)}`))) fail(429);
          const who = email && (await pool.query(`SELECT c.id FROM creators c WHERE c.email_hmac=$1 AND c.status='active'
            AND NOT EXISTS (SELECT 1 FROM deletion_requests d WHERE d.creator_id=c.id) LIMIT 1`, [p.email(email)])).rows[0];
          // With no email provider nothing could be sent, so say so (the same words for every address). Otherwise the sign-in email,
          // not the welcome email; not awaited, so a real creator's reply is no slower than a stranger's.
          if (!await require('./engine/messaging/adapters').realEmail(system).catch(() => null)) return send(res, 200, hubViews.login(csrf(c.ca_clogin), 'Email sign-in is not set up yet. Ask the team for a new link.'));
          if (who) store.signinLink(who.id).then(r => mail.signin(system, r)).catch(() => log('login link: not sent'));
          return send(res, 200, hubViews.login(csrf(c.ca_clogin), '', 'If that email belongs to a creator, a sign-in link is on its way.'));
        }
        // The button on the sign-in link page: spends the one-use token, then goes on without it in the address.
        const spend = /^\/start\/([\w-]{43})$/.exec(u.pathname);
        if (spend) {
          if (!c.ca_signin || !secretEqual(c.ca_signin, csrf(spend[1]))) fail(403);
          const once = await store.useSignin(spend[1]);
          if (!once) throw linkExpired();
          sessionCookie(once, res); return redirect(res, '/start?next=hub', 302);
        }
        if (u.pathname.startsWith('/hub/')) {
          const creator = await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
          if (!creator) fail(404); checkCsrf(b, c.ca_creator);
          const target = /^\/hub\/links\/(\d{1,18})\/funnel$/.exec(u.pathname);
          if (target) { if (!creator.quiz_passed_at) fail(403); await engines.funnels.setLinkFunnel(pool,creator.id,target[1],b.funnel_id); return redirect(res,'/hub/workshops'); }
          const app = /^\/hub\/apps\/(\d{1,18})\/(approve|revoke)$/.exec(u.pathname);
          if (app) { await engines.plugins.links.decide(system,creator.id,app[1],app[2] === 'approve' ? 'approved' : 'revoked'); return redirect(res,'/hub/workshops'); }
          const onb = await affB.creatorPost(system, u, b, creator, { ip, ua: String(req.headers['user-agent'] || ''), form, limited });
          if (onb) return onb.json ? send(res, 200, JSON.stringify(onb.json), 'application/json') : redirect(res, onb.location);
          if (u.pathname === '/hub/password') { await hub.setPassword(pool, creator, b); return redirect(res, '/hub/settings?saved=password'); }
          if (u.pathname === '/hub/niche') { await hub.setAudience(pool, creator.id, b.audience); return redirect(res, '/hub/settings?saved=1'); }
          if (u.pathname === '/hub/settings') { await hub.settings(store, creator, b); return redirect(res, '/hub/settings?saved=1'); }
          if (u.pathname === '/hub/payout-details') {
            if (limited(`payout-details:${creator.id}`)) fail(429);
            await payouts.saveDetails(store, creator, b); return redirect(res, '/hub/settings?saved=payout');
          }
          if (u.pathname === '/hub/payouts/request') { await payouts.requestPayout(pool, creator.id); team.notify(system, 'payouts', creator.id + ':' + new Date().toISOString().slice(0, 13)).catch(() => log('notify: payouts alert not queued')); return redirect(res, '/hub/payouts'); }
          const lm = /^\/hub\/lessons\/(\d{1,18})\/(complete|undo)$/.exec(u.pathname);
          if (lm) { await hub.complete(pool, creator.id, lm[1], lm[2] === 'undo'); return redirect(res, '/hub/training'); }
          if (u.pathname === '/hub/rules') return renderHub(res, 'rules', creator, b.csrf, new URLSearchParams(), {}, { result: await hub.gradeQuiz(pool, creator.id, b) }).then(async () => {});
          if (u.pathname === '/hub/content-terms') {
            if (b.confirm !== 'on') fail(400, 'Tick the box to accept the terms.');
            await content.acceptTerms(pool, creator, b.version);
            return redirect(res, /^\/hub\/campaigns\/\d{1,18}$/.test(b.back || '') ? b.back : '/hub/campaigns');
          }
          if (u.pathname === '/hub/media/remove') { await plans.letGo(pool, env, creator, b.name); return send(res, 200, '{"ok":true}', 'application/json'); }
          if (u.pathname === '/hub/send') return send(res, 200, JSON.stringify({ id: await plans.sendHeld(pool, env, creator, b) }), 'application/json');
          const live = /^\/hub\/plan\/(\d{1,18})\/posted$/.exec(u.pathname);
          if (live) { await plans.posted(pool, creator, live[1], b.url).catch(e => { throw Object.assign(e, { back: `/hub/plan/${live[1]}`, backLabel: 'Back to your plan' }); }); return redirect(res, `/hub/plan/${live[1]}`); }
          let cm = /^\/hub\/campaigns\/(\d{1,18})\/(join|apply|leave|submit)$/.exec(u.pathname);
          if (cm) {
            if (cm[2] === 'submit') {
              if (limited(`content-submit:${creator.id}`)) fail(429);
              return redirect(res, `/hub/campaign-posts/${await content.submit(store, creator, cm[1], b)}`);
            }
            if (cm[2] === 'leave') await content.leave(pool, creator, cm[1]); else await content.join(store, creator, cm[1], cm[2] === 'apply', b.pitch);
            return redirect(res, `/hub/campaigns/${cm[1]}`);
          }
          cm = /^\/hub\/campaign-posts\/(\d{1,18})\/views$/.exec(u.pathname);
          if (cm) {
            if (limited(`content-views:${creator.id}`)) fail(429);
            let proof = null;
            if (form?.files.screenshot?.length) {
              // Check the post is theirs and can take an update before anything is written to disk.
              await content.reportable(pool, creator.id, cm[1]);
              proof = await uploads.save(env, form.files.screenshot);
            }
            await content.reportViews(pool, creator, cm[1], b, proof);
            return redirect(res, `/hub/campaign-posts/${cm[1]}`);
          }
          if (u.pathname === '/hub/accounts') {
            if (limited(`content-account:${creator.id}`)) fail(429);
            await content.declareAccount(store, creator, b); return redirect(res, '/hub/settings#accounts');
          }
          cm = /^\/hub\/accounts\/(\d{1,18})\/disconnect$/.exec(u.pathname);
          if (cm) { await social.unlink(system, creator, cm[1]); return redirect(res, '/hub/settings#accounts'); }
          cm = /^\/hub\/accounts\/(\d{1,18})\/remove$/.exec(u.pathname);
          if (cm) { await content.removeAccount(pool, creator, cm[1], b.confirm === 'on'); return redirect(res, '/hub/settings#accounts'); }
          if (u.pathname === '/hub/posts' && /^\d{1,18}$/.test(String(b.item))) { await hub.logPost(pool, creator.id, b.item, b.platform); return redirect(res, b.back === 'home' ? '/hub' : /^\/hub\/content\/\d{1,18}$/.test(b.back) ? b.back : '/hub/content'); }
        }
        fail(404);
      }
      if (!['GET', 'HEAD'].includes(req.method)) return send(res, 405, 'Method not allowed');
      if (await linkClick.handle(system, req, res, u, c, ip, { redirect, send, cookie })) return;
      let m;
      m = /^\/w(?:\/([a-z0-9-]*))?\/?$/.exec(u.pathname);
      if (m && ghlPageOf() && await ghlOn()) return redirect(res, ghlLink(m[1] || '', '', {}), 302);
      if (m) {
        const named = m[1] ? await store.creator(m[1]) : null, ref = named || (c.ca_ref ? await store.creator(c.ca_ref) : null);
        // The form books the next open session (not full, registration open), so the guest becomes its registrant and gets the Zoom link.
        // With no open session the page takes the sign-up without promising a link.
        const [w] = await require('./lib/workshops').open(system), full = w && await pool.query('SELECT * FROM workshops WHERE id=$1', [w.id]).then(r => r.rows[0]);
        return send(res, 200, views.workshop(named, env, full?.id || null, { ...await require('./lib/workshop-page').forPage(pool), session: full && { ...workshopDates.values(full), title: full.title }, cid: u.searchParams.get('cid'), referral: ref ? await links.liveSlug(pool, ref.id) || ref.code : '' }));
      }
      if (/^\/(?:join|auth\/google)(?:\/|$)/.test(u.pathname) && await staffRoutes.handle({ system, req, res, u, c, ip, who: await team.principal(system, c), cookie, send, redirect, limited: staffLimited, csrfOk: { token: csrf, check: checkCsrf } })) return;
      if (u.pathname === '/admin') {
        const who = await team.principal(system, c);
        if (!who) {
          const signed = signSession({ role: 'login', nonce: token() }, env.HMAC_KEY);
          res.setHeader('Set-Cookie', cookie('ca_login', signed, 43200));
          return send(res, 200, hubViews.adminLogin('', csrf(signed), !!(await googleAuth.credentials(system)) && !!(await team.domain(pool))));
        }
        adminViews.attention.getStore().count = await engines.workflows.attentionCount(pool);
        team.authorize(who, 'GET', u.pathname);
        const home = await consoleRoutes.get(system, u, csrf(who.cookie), adminViews.attention.getStore().said, adminViews.attention.getStore().count, who);
        if (home) return send(res, 200, home.html);
        // The change log, from the Owner menu. Anything else asking for the old Home lands on the console Home.
        if (!u.searchParams.get('log')) return redirect(res, '/admin', 302);
        adminViews.attention.getStore().frame = { data: await consoleRoutes.shellData(system), who };
        const all = await store.creators();
        // Change log record names: handles and display names only, behind the admin session.
        const names = { campaigns: Object.fromEntries((await pool.query('SELECT id,title FROM content_campaigns')).rows.map(r => [String(r.id), r.title])),
          accounts: Object.fromEntries((await accounts.list(store)).map(r => [String(r.id), r.handle])), creators: Object.fromEntries(all.map(x => [String(x.id), x.display_name])) };
        return send(res, 200, adminViews.changeLog(await hub.auditLog(pool), csrf(who.cookie), names));
      }
      if (u.pathname.startsWith('/admin/')) {
        const who = await team.principal(system, c);
        if (!who) return redirect(res, '/admin', 302);
        team.authorize(who, req.method, u.pathname);
        adminViews.attention.getStore().count = await engines.workflows.attentionCount(pool);
        const t = csrf(who.cookie);
        if (u.pathname === '/admin/preview') {
          const list = (await store.creators()).filter(c => c.status === 'active').sort((a, b) => a.display_name.localeCompare(b.display_name));
          const id = u.searchParams.get('creator'), selected = id === null ? list[0] : list.find(c => c.id === id);
          if (id !== null && !selected) fail(404);
          const signed = selected ? preview.mint(selected.id, env.HMAC_KEY) : '';
          const url = selected ? new URL('/app/?preview=' + signed, env.PUBLIC_URL).href : '';
          if (selected) await hub.audit(pool, `Owner previewed creator ${selected.id}`, selected.id);
          return send(res, 200, (await consoleRoutes.framed(system, t, adminViews.attention.getStore().count, who, { title: 'Preview', active: 'creators', crumbs: [['Creators', '/admin/creators'], ['Preview']],
            body: require('../apps/admin-portal/backend/console-views-more').previewPage(list, selected, signed, url, selected ? preview.qrSvg(url) : '') })).html, 'text/html; charset=utf-8', '', { consolePreview: true });
        }
        const abGet = await affB.adminGet(system, u, t, adminViews.attention.getStore().said);
        if (abGet?.raw !== undefined) return send(res, 200, abGet.raw, 'text/html; charset=utf-8', '', { emailPreview: true });
        if (abGet) return send(res, 200, (await consoleRoutes.framed(system, t, adminViews.attention.getStore().count, who, { title: abGet.title, active: 'settings', crumbs: abGet.crumbs, body: abGet.body })).html, 'text/html; charset=utf-8', '', { consolePreview: true });
        const redesigned = await consoleRoutes.get(system, u, t, adminViews.attention.getStore().said, adminViews.attention.getStore().count, who);
        if (redesigned) return redesigned.location ? redirect(res, redesigned.location, 302) : send(res, 200, redesigned.html);
        // Every page below draws in the console frame: its rail needs the same data the console pages get.
        adminViews.attention.getStore().frame = { data: await consoleRoutes.shellData(system), who };
        const engine = await engines.admin(system,u,t);
        if (engine) return engine.json ? send(res,engine.status || 200,JSON.stringify(engine.json),'application/json') : send(res,200,engine.html);
        // Command palette data: names and handles only, read-only, behind the admin session.
        if (u.pathname === '/admin/search.json') {
          const [cr, ks, ac] = await Promise.all([store.creators(), content.performance(pool), accounts.list(store)]);
          return send(res, 200, JSON.stringify([...await Promise.all(cr.map(async x => ['Creators', x.display_name, `/admin/creators/${x.id}`, await links.publicSlug(pool, x)])), ...ks.map(k => ['Campaigns', k.title, `/admin/campaigns/${k.id}`, k.status]),
            ...ac.map(a => ['Accounts', '@' + a.handle, `/admin/accounts/${a.id}`, `${a.platform} · ${a.display_name}`])]), 'application/json');
        }
        if (u.pathname === '/admin/creators') {
          const q = str(u.searchParams.get('q') || '', 80).toLowerCase(), sort = u.searchParams.get('sort') || 'last', dir = u.searchParams.get('dir') === 'asc' ? 'asc' : 'desc';
          const last = await hub.lastActivity(pool), sum = (x, k) => Object.values(x.metrics.money).reduce((n, v) => n + v[k], 0);
          const val = x => ({ display_name: x.display_name.toLowerCase(), status: x.status, stage: (x.status !== 'active' ? '3' : !x.agreement_accepted_at ? '1' : !x.password_hash ? '2' : '0'), clicks: x.metrics.clicks, registrations: x.metrics.registrations, partners: x.metrics.partners, earned: sum(x, 'earned'), pending: sum(x, 'pending'), owed: sum(x, 'clawback_owed'), last: +(x.last || 0) })[sort] ?? +(x.last || 0);
          const crs = await store.creators();
          if (await attrScreens.on(pool, 'creators')) attrScreens.apply(crs, await attrScreens.grouped(pool, 'creators', null, new Date(0), null, true));
          const list = crs.map(x => ({ ...x, last: last[x.id] })).filter(x => !q || x.display_name.toLowerCase().includes(q) || x.code.includes(q) || x.slug?.includes(q))
            .sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * (dir === 'asc' ? 1 : -1));
          const waiting = (await pool.query("SELECT count(*)::int n FROM applications WHERE status='pending'")).rows[0].n;
          return send(res, 200, adminViews.creators(list, q, sort, dir, t, u.searchParams, await engines.deletionQueue(system), waiting));
        }
        let a = /^\/admin\/creators\/(\d{1,18})$/.exec(u.pathname);
        if (a) {
          const cr = await hub.creatorById(store, a[1]);
          // Lifetime counts place the creator on the journey bar.
          const earn = await payouts.earnings(pool, cr);
          earn.life = (await pool.query(`SELECT (SELECT count(*)::int FROM registrations WHERE creator_id=$1) registrations,
            (SELECT count(*)::int FROM commissions WHERE creator_id=$1 AND status<>'clawback_owed') partners,
            (SELECT count(*)::int FROM payout_requests WHERE creator_id=$1 AND status='paid') paid`, [cr.id])).rows[0];
          if (await attrScreens.on(pool, 'creators')) { const lm = (await attrScreens.grouped(pool, 'creators', cr.id, new Date(0), null, true))[cr.id]; earn.life = { ...earn.life, registrations: lm.registrations, partners: lm.partners }; }
          return send(res, 200, adminViews.creator({ ...cr, code: await links.publicSlug(pool, cr) }, hub.readNote(store, cr), await portal.report(pool, cr.id, new URLSearchParams('range=30')), t, env, await hub.postStats(pool, cr.id), earn, u.searchParams));
        }
        // Setup and the agreement are the creator's own forms; the owner sees the same steps on the profile (creator-lifecycle.md 17).
        a = /^\/admin\/creators\/(\d{1,18})\/view\/hub\/(?:start|agreement)$/.exec(u.pathname);
        if (a) return redirect(res, `/admin/creators/${a[1]}`);
        a = /^\/admin\/creators\/(\d{1,18})\/view\/hub(?:\/(content|training|leaderboard|results|payouts|settings|rules|links|drop|hooks|offer|campaigns|campaign-posts|accounts|workshops|plan|kit)(?:\/(\d{1,18}))?)?$/.exec(u.pathname);
        if (a) {
          const cr = await hub.creatorById(store, a[1]);
          return await renderHub(res, a[2] || 'home', cr, '', u.searchParams, { base: `/admin/creators/${cr.id}/view`, readonly: true, banner: `<p class="viewbanner">You are viewing ${views.escape(cr.display_name)}'s hub. Read only.</p>` }, { id: a[3] });
        }
        const kinds = { '/admin/content': 'content', '/admin/training': 'lesson', '/admin/announcements': 'announcement' };
        if (kinds[u.pathname]) {
          const kind = kinds[u.pathname], edit = /^\d{1,18}$/.test(u.searchParams.get('edit') || '') ? await hub.item(pool, kind, u.searchParams.get('edit')) : null;
          return send(res, 200, adminViews.itemsPage(kind, await hub.items(pool, kind, true), edit, t, kind === 'content' ? await hub.contentUsage(pool) : null, u.searchParams));
        }
        if (u.pathname === '/admin/campaigns') return send(res, 200, contentViews.campaigns(await content.performance(pool), t));
        if (u.pathname === '/admin/campaigns/new') return send(res, 200, contentViews.builder(null, t));
        a = /^\/admin\/campaigns\/(\d{1,18})$/.exec(u.pathname);
        if (a) {
          const [k] = await content.performance(pool, a[1]);
          if (!k) fail(404);
          return send(res, 200, contentViews.builder(k, t, k.status === 'draft' ? {} : { tab: u.searchParams.get('tab'), perf: k, platforms: await content.platformBreakdown(pool, k.id), members: await content.members(store, k.id) }));
        }
        if (u.pathname === '/admin/campaign-review') return send(res, 200, contentViews.review(await content.reviewQueue(store, { overdue: u.searchParams.get('overdue') === '1', flagged: u.searchParams.get('flagged') === '1' ? true : null }), t, { overdue: u.searchParams.get('overdue') === '1', flagged: u.searchParams.get('flagged') === '1' }));
        a = /^\/admin\/campaign-posts\/(\d{1,18})$/.exec(u.pathname);
        if (a) return send(res, 200, contentViews.postAdmin(await content.postDetail(store, a[1]), t));
        if (u.pathname === '/admin/content-accounts') return redirect(res, '/admin/accounts', 302);
        if (u.pathname === '/admin/accounts') {
          const f = { platform: u.searchParams.get('platform') || '', status: u.searchParams.get('status') || '', creator: u.searchParams.get('creator') || '', q: str(u.searchParams.get('q') || '', 80) };
          if (!content.PLATFORMS.includes(f.platform)) f.platform = '';
          if (!accounts.STATUSES.includes(f.status)) f.status = '';
          if (!/^\d{1,18}$/.test(f.creator)) f.creator = '';
          return send(res, 200, accountsViews.list(await accounts.list(store, f), await accounts.list(store), f, t));
        }
        a = /^\/admin\/accounts\/(\d{1,18})$/.exec(u.pathname);
        if (a) return send(res, 200, accountsViews.detail(await accounts.detail(store, a[1], [7, 90, 365].includes(+u.searchParams.get('range')) ? +u.searchParams.get('range') : 30), t));
        if (u.pathname === '/admin/connectors') return redirect(res, '/admin/connectors/integrations');
        if (u.pathname === '/admin/campaign-settings') return send(res, 200, contentViews.settingsPage(await content.settings(pool), content.terms(), t));
        if (u.pathname === '/admin/payouts') return send(res, 200, adminViews.payouts(await hub.pendingPayouts(store), t, await payouts.requests(store), u.searchParams));
        if (u.pathname === '/admin/payouts.csv') {
          // The Payouts tab the owner is on: on hold and paid export their own rows; anything else is the classic pending export.
          const tab = u.searchParams.get('tab'), cp = require('./lib/console-pages');
          if (tab === 'hold' || tab === 'paid') { res.setHeader('Content-Disposition', `attachment; filename="payouts-${tab}.csv"`); return send(res, 200, cp.payoutsCsv(await cp.payoutsPage(system), tab), 'text/csv; charset=utf-8'); }
          res.setHeader('Content-Disposition', 'attachment; filename="pending-payouts.csv"'); return send(res, 200, adminViews.payoutsCsv((await hub.pendingPayouts(store)).filter(r => !r.below)), 'text/csv; charset=utf-8');
        }
        if (u.pathname === '/admin/sales.csv') { res.setHeader('Content-Disposition', 'attachment; filename="sales.csv"'); return send(res, 200, require('./lib/console-pages').salesCsv(await require('./lib/console-pages').salesPage(system)), 'text/csv; charset=utf-8'); }
        if (u.pathname === '/admin/queues') return send(res, 200, adminViews.queues(await store.queues(), t));
        m = /^\/admin\/portfolio\/([a-f0-9]{40}\.(png|jpg|webp|mp4|mov))$/.exec(u.pathname);
        if (m) { if (await uploads.serveMedia(env, req, res, m[1], m[2], 'portfolio')) return; fail(404); }
        fail(404);
      }
      m = uploads.MEDIA_NAME.exec(u.pathname);
      if (m && ['GET', 'HEAD'].includes(req.method)) { if (await uploads.serveMedia(env, req, res, m[1], m[2])) return; fail(404); }
      // A creator's draft: staff who can see Content, and the creator who sent it.
      m = /^\/drafts\/([a-f0-9]{40}\.(png|jpg|webp|mp4|mov))$/.exec(u.pathname);
      if (m) {
        const who = await team.principal(system, c), staff = who && team.can(who.perms, 'content', 'v'), cr = staff ? null : await creatorSession(c);
        if ((staff || cr) && await plans.ownsFile(pool, staff ? null : cr.id, m[1])) if (await uploads.serveMedia(env, req, res, m[1], m[2], 'drafts')) return;
        fail(404);
      }
      m = uploads.NAME.exec(u.pathname);
      if (m) {
        // Only the owner and the creator whose snapshot uses it can open a screenshot.
        const who = await team.principal(system, c);
        let ok = !!who && team.can(who.perms, 'content', 'v');
        if (!ok) {
          const cr = await creatorSession(c);
          ok = !!cr && (await pool.query('SELECT 1 FROM content_view_snapshots v JOIN content_submissions s ON s.id=v.submission_id WHERE v.proof_url=$1 AND s.creator_id=$2 LIMIT 1', [u.pathname, cr.id])).rows.length > 0;
        }
        const file = ok ? await uploads.read(env, m[1]) : null;
        if (!file) fail(404);
        res.writeHead(200, { 'Content-Type': uploads.TYPES[m[2]], 'Content-Length': file.length, 'Cache-Control': 'private, no-store', 'Content-Disposition': 'inline', 'Content-Security-Policy': "default-src 'none'; sandbox" });
        return res.end(req.method === 'HEAD' ? undefined : file);
      }
      if (u.pathname === '/api/questions') return send(res, 200, JSON.stringify(system.ready ? await hub.questions(pool) : []), 'application/json');
      if (u.pathname === '/login') {
        if (c.ca_preview !== undefined) { await creatorSession(c); return redirect(res, '/hub', 302); }
        const signed = signSession({ role: 'clogin', nonce: token() }, env.HMAC_KEY);
        res.setHeader('Set-Cookie', cookie('ca_clogin', signed, 43200));
        return send(res, 200, hubViews.login(csrf(signed)));
      }
      if (u.pathname === '/hub/_preview') {
        await preview.creator(store, u.searchParams.get('t'), env.HMAC_KEY);
        const signed = u.searchParams.get('t'), s = preview.read(signed, env.HMAC_KEY);
        res.creatorPreview = true;
        res.setHeader('Content-Security-Policy', "frame-ancestors 'self'");
        res.setHeader('Set-Cookie', cookie('ca_preview', signed, Math.max(0, Math.floor((s.exp - Date.now()) / 1000))));
        return redirect(res, '/hub');
      }
      if (u.pathname === '/hub/search.json') {
        const cr = await creatorSession(c);
        if (!cr) fail(404);
        const [ks, ac] = await Promise.all([content.board(store, cr), content.accounts(store, cr.id)]);
        return send(res, 200, JSON.stringify([...ks.map(k => ['Campaigns', k.title, `/hub/campaigns/${k.id}`, k.status]), ...ac.map(a => ['Accounts', '@' + a.handle, '/hub/settings#accounts', a.platform])]), 'application/json');
      }
      // Instagram and TikTok login. A plain link starts it (the form-action policy would block a form redirecting off site); the state binds it to this creator.
      const sc = /^\/hub\/connect\/(instagram|tiktok)(\/callback)?$/.exec(u.pathname);
      if (sc) {
        const cr = c.ca_preview === undefined ? await store.bySession(readSession(c.ca_creator, env.HMAC_KEY)) : null;
        if (!cr) return redirect(res, '/login', 302);
        if (!sc[2]) { if (limited(`social-connect:${cr.id}`)) fail(429); return redirect(res, await social.start(system, cr, sc[1]), 302); }
        return redirect(res, `/hub/settings?connect=${sc[1]}&result=${await social.complete(system, cr, sc[1], u.searchParams)}#accounts`, 302);
      }
      let hm = /^\/hub(?:\/(content|training|leaderboard|results|payouts|settings|rules|links|drop|hooks|offer|campaigns|campaign-posts|accounts|workshops|start|agreement|plan|kit)(?:\/(\d{1,18}))?)?\/?$/.exec(u.pathname);
      // The app's Terms link: the published creator agreement, read only, for anyone (GAPS app-me).
      if (u.pathname === '/terms' && ['GET', 'HEAD'].includes(req.method)) {
        const std = await agreement.standing(pool, 0);
        const sv = require('../apps/creator-portal/backend/start-views');
        return send(res, 200, std.current ? sv.printPage(null, std.current, '') : sv.termsPending(), 'text/html; charset=utf-8');
      }
      if (u.pathname === '/hub/agreement/print') {
        const cr = await creatorSession(c);
        if (!cr) return redirect(res, '/login', 302);
        const std = await agreement.standing(pool, cr.id), want = u.searchParams.get('version');
        const mine = want && (await pool.query('SELECT 1 FROM agreement_acceptances WHERE creator_id=$1 AND version=$2', [cr.id, want])).rows.length;
        const v = mine ? await agreement.bySha(pool, want) : std.current;
        if (!v) fail(404);
        return send(res, 200, require('../apps/creator-portal/backend/start-views').printPage(std, v, cr.display_name), 'text/html; charset=utf-8');
      }
      if (hm && (!hm[2] || ['campaigns', 'campaign-posts', 'content', 'plan'].includes(hm[1]))) {
        const cr = await creatorSession(c);
        if (!cr) return redirect(res, '/login', 302);
        return await renderHub(res, hm[1] || 'home', cr, csrf(cr.preview ? c.ca_preview : c.ca_creator), u.searchParams, cr.preview ? { banner: `<p class="viewbanner">Preview of ${views.escape(cr.display_name)}. Read only.</p>` } : {}, { id: hm[2] });
      }
      if (u.pathname === '/me/ledger.csv') {
        const creator = await creatorSession(c);
        if (!creator) fail(404);
        res.setHeader('Content-Disposition', 'attachment; filename="commission-ledger.csv"');
        return send(res, 200, portal.csv(await portal.ledger(pool, creator.id, portal.period(u.searchParams.get('range')), u.searchParams.get('status'))), 'text/csv; charset=utf-8');
      }
      m = /^\/(start|me)(?:\/([\w-]+))?\/?$/.exec(u.pathname);
      if (m) {
        if (c.ca_preview !== undefined) { await creatorSession(c); return redirect(res, '/hub', 302); }
        // /me/<token> was a sign-in that never expired; it is retired. A creator signs in with their password or a one-use email link.
        const creator = m[2] ? m[1] === 'start' && await store.byToken(m[2]) : await store.bySession(readSession(c.ca_creator, env.HMAC_KEY));
        // A login page sign-in link works once: it signs in, then goes on without the token (setup for a creator not yet set up).
        if (!creator && m[2]) {
          if (m[1] === 'me' || !await store.signinValid(m[2])) throw linkExpired();
          // Only a browser that opened this page can press its button: a page elsewhere cannot sign someone into the wrong account.
          res.setHeader('Set-Cookie', `ca_signin=${csrf(m[2])}; Path=/start; HttpOnly; SameSite=Strict; Max-Age=1800${env.PUBLIC_URL?.startsWith('https:') ? '; Secure' : ''}`);
          return send(res, 200, hubViews.signinLinkPage(m[2]));
        }
        if (!creator) fail(404);
        const existing = readSession(c.ca_creator, env.HMAC_KEY);
        const signed = existing?.role === 'creator' && existing.id === creator.id && existing.binding === creator.dashboard_token_hash ? c.ca_creator : sessionCookie(creator, res);
        if (m[1] === 'start' && !(u.searchParams.get('next') === 'hub' && creator.onboarding_completed_at)) return await renderHub(res, 'start', creator, csrf(signed), u.searchParams, {});
        return redirect(res, '/hub', 302);
      }
      if (/^\/(me|start)\//.test(u.pathname)) fail(404);
      return await staticFile(req, res, u);
    } catch (error) {
      let status = error.status || 500;
      // Only a lost connection takes the app offline. A failing query (SQLSTATE outside 08/57P/53) is one 500, not an outage.
      const code = String(error.code || '');
      if (error.database && /^[0-9A-Z]{5}$/.test(code) && !/^(08|57P|53)/.test(code)) status = 500;
      else if (error.database || /^(08|57P)|ECONN|ETIMEDOUT/.test(code)) { system.disable(); status = 503; }
      if (status === 500) log(`request: ${errorLabel(error)}`);
      const heading = error.heading || (status === 404 ? 'Link not found.' : status === 429 ? 'Please try again later.' : 'We could not complete that request.');
      const message = error.heading ? error.publicMessage || '' : error.publicMessage || (status === 409 ? 'The record or agreement changed. Reload the page and try again.' : status === 404 ? 'Ask the owner for a current link.' : 'Please return to the page and try again.');
      const inApp = /^\/(admin|hub|me|start|login)(\/|$)/.test(u?.pathname || '');
      if (!res.headersSent && error.retryAfter) res.setHeader('Retry-After', error.retryAfter);
      if (!res.headersSent && /^\/(?:admin\/|hub\/plan\/\d+\/draft$|hub\/media|hub\/send$|api\/register$)/.test(u?.pathname || '') && /application\/json/.test(req.headers.accept || '')) send(res, status, JSON.stringify({ ok: false, error: error.publicMessage || message, files: error.files }), 'application/json');
      else if (!res.headersSent) send(res, status, inApp ? appError(heading, message, error.back || (u.pathname.startsWith('/admin') ? '/admin' : '/hub'), error.backLabel) : views.page('Please try again', `<h1>${heading}</h1><p>${views.escape(message)}</p>`));
      else res.destroy();
    }
  }));
  server.system = system;
  server.on('close', () => system.close());
  server.headersTimeout = 15000;
  server.requestTimeout = 900000; // 100 MB from a phone takes minutes; every other body is cut off at 15 seconds above.
  return server;
}
async function main() {
  const demo = require('./lib/demo');
  if (demo.on()) demo.lock(process.env);
  // One JSON object per line on stderr, so Railway log search can filter on level and msg. Lines never carry request bodies.
  // shortcut: callers pass plain lines, so the level is read from the words in them; pass a level when it matters.
  const log = (msg, level = /fail|error|unavailable|not set|invalid|missing|unhandled|refused|denied/i.test(String(msg)) ? 'error' : 'info') => console.error(JSON.stringify({ ts: new Date().toISOString(), level, msg: String(msg).slice(0, 500), service: process.env.RAILWAY_SERVICE_NAME || 'creator-army' }));
  process.on('unhandledRejection', e => log(`unhandledRejection: ${errorLabel(e || {})}`));
  const server = await createServer({ log });
  server.listen(process.env.PORT || 3000, () => log('creator army ready'));
  // Demo instance only: fill an empty database with sample data once the schema is ready. A failure is logged and the app keeps serving.
  if (demo.on()) server.system.initial.then(() => require('../scripts/demo-seed').seed(server.system)).catch(e => console.error('demo-seed failed', e?.message));
  for (const signal of ['SIGTERM', 'SIGINT']) process.once(signal, () => server.close());
}
if (require.main === module) main().catch(() => { console.error('startup: failed; check database and required configuration'); process.exitCode = 1; });
module.exports = { createServer };
