// Public staff routes: the invite page, Google sign-in (start and callback) and the join profile step.
// server.js hands each request here first and carries on when this returns false. Nothing here trusts a request body for who someone is:
// the invite token proves the invite, Google proves the person, and the signed cookies prove the rest.
const { fail } = require('./store');
const { signSession, readSession } = require('./security');
const team = require('./team');
const googleAuth = require('./google-auth');
const uploads = require('./uploads');
const V = require('../../apps/admin-portal/backend/console-team');
const { ASSET } = require('../../apps/admin-portal/backend/console-shell');

const TOKEN = /^[\w.-]{20,200}$/;
const WHY = { used: 'This invite was already used.', replaced: 'A newer invite replaced this link.', expired: 'This invite has expired.', closed: 'This invite is no longer open.' };
const assets = { css: ASSET.css, js: ASSET.admin };

// ctx: { system, req, res, u, c, b, form, who, ip, cookie, send, redirect, limited, csrfOk }. Returns true when it answered.
async function handle(ctx) {
  const { system, req, res, u, c, b, form, who, ip, cookie, send, redirect, limited, csrfOk } = ctx, p = u.pathname, { pool, env } = system, get = req.method === 'GET';
  if (!/^\/(?:join|auth\/google)(?:\/|$)/.test(p)) return false;
  const page = (html, status = 200) => send(res, status, html);
  const gone = why => page(V.joinGone(why, assets), 410);
  const ready = async () => !!(await googleAuth.credentials(system)) && !!(await team.domain(pool));
  const begin = async invite => {
    const [creds, domain] = [await googleAuth.credentials(system), await team.domain(pool)];
    if (!creds || !domain) fail(503, 'Google sign-in is not set up yet.');
    const { url, session } = googleAuth.begin(system, creds, { domain, invite });
    res.setHeader('Set-Cookie', cookie('ca_oauth', signSession(session, env.HMAC_KEY), 600));
    return redirect(res, url, 302);
  };
  const staffOnly = () => who?.kind === 'staff' ? who : fail(401);

  let m;
  if (get && (m = /^\/join\/([\w.-]+)$/.exec(p)) && !['profile', 'done'].includes(m[1])) {
    if (limited(`join:${ip}`)) fail(429);
    const found = TOKEN.test(m[1]) ? await team.lookup(system, m[1]) : null;
    if (!found) return gone('This invite link is not valid.'), true;
    if (found.state !== 'open') return gone(WHY[found.state]), true;
    page(V.joinInvite({ program: await team.programName(pool), email: found.email, role: found.role, domain: await team.domain(pool), google: await ready(), token: m[1] }, assets));
    return true;
  }
  if (get && (m = /^\/join\/([\w.-]+)\/google$/.exec(p))) {
    if (limited(`oauth:${ip}`)) fail(429);
    const found = TOKEN.test(m[1]) ? await team.lookup(system, m[1]) : null;
    if (found?.state !== 'open') return gone(found ? WHY[found.state] : 'This invite link is not valid.'), true;
    await begin(m[1]); return true;
  }
  if (get && p === '/auth/google/start') {
    if (limited(`oauth:${ip}`)) fail(429);
    await begin(''); return true;
  }
  if (get && p === '/auth/google/callback') {
    if (limited(`oauth:${ip}`)) fail(429);
    const sess = readSession(c.ca_oauth, env.HMAC_KEY);
    res.setHeader('Set-Cookie', cookie('ca_oauth', '', 0));
    const claims = await googleAuth.complete(system, sess, u.searchParams, await team.domain(pool));
    const deny = () => fail(403, 'That Google account cannot sign in here. Use the link in your invite.');
    let staffId;
    if (sess.invite) {
      const found = await team.lookup(system, sess.invite);
      if (found?.state !== 'open') return gone(found ? WHY[found.state] : 'This invite link is not valid.'), true;
      if (found.email.toLowerCase() !== claims.email) deny();
      staffId = await team.accept(system, found.staff.invite_id, found.staff.id);
    } else {
      const row = await team.findByEmail(system, claims.email);
      if (!row || row.status !== 'active') deny();
      staffId = String(row.id);
    }
    await team.signedIn(system, staffId);
    res.setHeader('Set-Cookie', [cookie('ca_oauth', '', 0), cookie('ca_staff', team.sessionCookie(system, staffId), 43200)]);
    return redirect(res, sess.invite ? '/join/profile' : '/admin', 303), true;
  }
  if (p === '/join/profile') {
    const me = staffOnly();
    if (get) { page(V.joinProfile(await team.me(system, me.staffId), csrfOk.token(me.cookie), assets)); return true; }
    csrfOk.check(b, me.cookie);
    let photo = null;
    const file = form?.files?.photo;
    if (file?.length) {
      const media = await uploads.saveMedia(env, file);
      if (media.kind !== 'image' || !/^\/media\/[a-f0-9]{40}\.(png|jpg|webp)$/.test(media.url)) fail(400, 'Use a PNG, JPEG or WebP photo.');
      photo = media.url;
    }
    await team.saveProfile(system, me.staffId, b, photo);
    return redirect(res, '/join/done', 303), true;
  }
  if (get && p === '/join/done') {
    const me = staffOnly();
    page(V.joinDone((await team.me(system, me.staffId)).profile.first_name || '', assets)); return true;
  }
  return false;
}
module.exports = { handle };
