const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const team = require('../backend/lib/team');
const googleAuth = require('../backend/lib/google-auth');

// Staff: invites, roles enforced on the server, the Owner rules, Google sign-in checks, and the Settings area pages.
module.exports = async function teamTests(t, { pool, env, server, request, adminLogin }) {
  const system = server.system, owner = { kind: 'owner', role: 'owner', staffId: null, perms: team.preset('owner'), by: 'owner' };
  const { cookie, key } = await adminLogin();
  const one = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const asOwner = (route, body = {}) => request(route, { csrf: key, ...body }, { Cookie: cookie, Accept: 'application/json' });
  const page = (route, as = cookie) => request(route, undefined, { Cookie: as });
  const staffCookie = id => { const signed = team.sessionCookie(system, id); return { cookie: 'ca_staff=' + encodeURIComponent(signed), key: system.privacy.csrf(signed) }; };
  const asStaff = (s, route, body = {}) => request(route, { csrf: s.key, ...body }, { Cookie: s.cookie, Accept: 'application/json' });
  const activate = async email => { const r = await one("UPDATE staff SET status='active' WHERE email_hmac=$1 RETURNING id", [system.privacy.email(email)]); return String(r.id); };
  const hash = v => crypto.createHash('sha256').update(v).digest('hex');
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = claims => `${b64({ alg: 'RS256' })}.${b64(claims)}.sig`;

  await t.test('team 1: inviting needs a work domain, and only that domain can be invited', async () => {
    assert.equal((await asOwner('/admin/team/invite', { emails: ['a@example.test'], role: 'member' })).status, 400);
    assert.equal((await asOwner('/admin/team/domain', { domain: 'not a domain' })).status, 400);
    assert.equal((await asOwner('/admin/team/domain', { domain: '@Example.Test' })).status, 200);
    const j = await (await asOwner('/admin/team/invite', { emails: ['member1@example.test', 'outsider@elsewhere.com', 'MEMBER1@example.test'], role: 'member' })).json();
    assert.equal(j.invited, 1); assert.equal(j.skipped.length, 1); assert.match(j.skipped[0].why, /Only example\.test/);
    const again = await (await asOwner('/admin/team/invite', { emails: ['member1@example.test'], role: 'member' })).json();
    assert.equal(again.invited, 0, 'a retry does not invite twice');
    assert.equal((await asOwner('/admin/team/invite', { emails: Array.from({ length: 26 }, (_, i) => `p${i}@example.test`), role: 'member' })).status, 400);
    assert.equal((await asOwner('/admin/team/invite', { emails: ['x@example.test'], role: 'god' })).status, 400);
  });

  let link;
  await t.test('team 2: invite tokens are stored hashed, work once, and expire', async () => {
    const id = (await one('SELECT id FROM staff WHERE email_hmac=$1', [system.privacy.email('member1@example.test')])).id;
    link = (await (await asOwner(`/admin/team/${id}/copy-link`)).json()).url;
    const token = link.split('/join/')[1];
    const stored = await one('SELECT token_hash,used_at FROM staff_invites WHERE revoked_at IS NULL AND staff_id=$1', [id]);
    assert.equal(stored.token_hash, hash(token)); assert.equal(stored.used_at, null);
    assert.ok(!JSON.stringify(await pool.query('SELECT * FROM staff_invites')).includes(token), 'the raw token is never stored');
    const open = await page(`/join/${token}`, '');
    assert.equal(open.status, 200); const html = await open.text();
    assert.match(html, /You're invited/); assert.match(html, /Google sign-in is not set up yet/); assert.doesNotMatch(html, /member1@example\.test.*<a class="kb kb-p jn-go"/s);
    assert.equal((await page(`/join/${token}x`, '')).status, 410, 'a tampered token is refused');
    assert.equal((await page('/join/short', '')).status, 410);
    // A newer link replaces the old one.
    const fresh = (await (await asOwner(`/admin/team/${id}/copy-link`)).json()).url;
    assert.match(await (await page(`/join/${token}`, '')).text(), /newer invite replaced/);
    // Expiry.
    await pool.query("UPDATE staff_invites SET expires_at=now() - interval '1 minute' WHERE staff_id=$1 AND used_at IS NULL AND revoked_at IS NULL", [id]);
    assert.match(await (await page(fresh.replace(env.PUBLIC_URL, ''), '')).text(), /expired/);
    // A resend after expiry works again.
    link = (await (await asOwner(`/admin/team/${id}/copy-link`)).json()).url;
    assert.equal((await page(link.replace(env.PUBLIC_URL, ''), '')).status, 200);
  });

  const claims = (over = {}, nonce = 'n') => ({ iss: 'https://accounts.google.com', aud: 'test-client', exp: Math.floor(Date.now() / 1000) + 600, email: 'member1@example.test', email_verified: true, hd: 'example.test', nonce, sub: '1', ...over });
  await t.test('team 3: the ID token checks reject every wrong claim', () => {
    const ctx = { clientId: 'test-client', nonce: 'n', domain: 'example.test' };
    assert.equal(googleAuth.verifyIdToken(jwt(claims()), ctx).email, 'member1@example.test');
    for (const over of [{ iss: 'https://evil.test' }, { aud: 'other' }, { exp: 1 }, { email_verified: false }, { email_verified: 'true' }, { nonce: 'x' }, { hd: 'other.test' }, { hd: undefined }, { email: 'a@other.test' }])
      assert.throws(() => googleAuth.verifyIdToken(jwt(claims(over)), ctx), { status: 403 }, JSON.stringify(over));
    assert.throws(() => googleAuth.verifyIdToken('not.a', ctx), { status: 403 });
    assert.throws(() => googleAuth.verifyIdToken(jwt(claims()), { ...ctx, domain: '' }), { status: 403 });
  });

  await t.test('team 4: Google callback rejects a wrong state, a wrong domain, unverified or uninvited emails, then signs the invited person in once', async () => {
    const original = { id: system.env.GOOGLE_CLIENT_ID, secret: system.env.GOOGLE_CLIENT_SECRET };
    system.env.GOOGLE_CLIENT_ID = 'test-client'; system.env.GOOGLE_CLIENT_SECRET = 'test-secret';
    t.after(() => { system.env.GOOGLE_CLIENT_ID = original.id; system.env.GOOGLE_CLIENT_SECRET = original.secret; delete system.googleExchange; });
    const token = link.split('/join/')[1];
    assert.match(await (await page(`/join/${token}`, '')).text(), /Continue with Google/);
    const begin = async () => {
      const r = await page(`/join/${token}/google`, '');
      assert.equal(r.status, 302);
      const url = new URL(r.headers.get('location'));
      assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
      for (const [k, v] of [['response_type', 'code'], ['code_challenge_method', 'S256'], ['hd', 'example.test'], ['client_id', 'test-client']]) assert.equal(url.searchParams.get(k), v);
      assert.ok(url.searchParams.get('state') && url.searchParams.get('nonce') && url.searchParams.get('code_challenge'));
      assert.ok(!r.headers.get('location').includes('test-secret'));
      return { url, cookie: r.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('ca_oauth=')) };
    };
    const callback = (b, over = {}, query = {}) => {
      system.googleExchange = async () => ({ id_token: jwt(claims(over, b.url.searchParams.get('nonce'))) });
      const q = new URLSearchParams({ code: 'abc', state: b.url.searchParams.get('state'), ...query });
      return request(`/auth/google/callback?${q}`, undefined, { Cookie: b.cookie });
    };
    let b = await begin();
    assert.equal((await callback(b, {}, { state: 'wrong' })).status, 400, 'state mismatch');
    b = await begin(); assert.equal((await request('/auth/google/callback?code=abc&state=' + b.url.searchParams.get('state'), undefined)).status, 400, 'no cookie');
    for (const over of [{ hd: 'other.test' }, { email_verified: false }, { email: 'stranger@example.test' }, { nonce: 'replayed' }]) {
      b = await begin(); const r = await callback(b, over);
      assert.equal(r.status, 403, JSON.stringify(over));
    }
    assert.equal((await one("SELECT status FROM staff WHERE email_hmac=$1", [system.privacy.email('member1@example.test')])).status, 'invited', 'nothing changed');
    assert.equal(await one("SELECT 1 FROM staff WHERE email_hmac=$1", [system.privacy.email('stranger@example.test')]), undefined, 'an uninvited email creates nothing');
    b = await begin(); const ok = await callback(b);
    assert.equal(ok.status, 303); assert.equal(ok.headers.get('location'), '/join/profile');
    const session = ok.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('ca_staff='));
    assert.ok(session);
    assert.equal((await one("SELECT status FROM staff WHERE email_hmac=$1", [system.privacy.email('member1@example.test')])).status, 'active');
    assert.match((await one("SELECT detail FROM admin_audit WHERE action='staff joined' ORDER BY id DESC LIMIT 1")).detail, /by staff/);
    // Single use: the link is dead, and a fresh start from it is refused.
    assert.match(await (await page(`/join/${token}`, '')).text(), /already used/);
    assert.equal((await page(`/join/${token}/google`, '')).status, 410);
    // Profile step.
    const val = decodeURIComponent(session.split('=').slice(1).join('='));
    const me = { cookie: 'ca_staff=' + encodeURIComponent(val), key: system.privacy.csrf(val) };
    const joinP = await page('/join/profile', me.cookie); assert.equal(joinP.status, 200);
    assert.doesNotMatch(await joinP.text(), /Step \d of 3|class="v-k|This is how the team sees you|From your Google account/, 'the join step has no eyebrow or explainer');
    assert.equal((await request('/join/profile', { first_name: 'Mia' }, { Cookie: me.cookie })).status, 403, 'no CSRF token');
    const saved = await request('/join/profile', { csrf: me.key, first_name: 'Mia', last_name: 'Stone', phone: '0400 000 000', tz: 'Australia/Sydney', notify_applications: 'on' }, { Cookie: me.cookie });
    assert.equal(saved.status, 303); assert.equal(saved.headers.get('location'), '/join/done');
    assert.ok(!(await one('SELECT profile_enc FROM staff WHERE email_hmac=$1', [system.privacy.email('member1@example.test')])).profile_enc.includes('Mia'), 'the profile is stored encrypted');
    const done = await (await page('/join/done', me.cookie)).text();
    assert.match(done, /You're in/); assert.doesNotMatch(done, /Step \d of 3|class="v-k|Your profile is set up/, 'the last join page is the heading and one button');
    assert.equal((await page('/join/profile', '')).status, 401);
  });

  await t.test('team 5: Google sign-in for a returning person needs an active row on the domain', async () => {
    system.googleExchange = async () => ({ id_token: jwt(claims({}, 'N')) });
    const start = await page('/auth/google/start', '');
    const url = new URL(start.headers.get('location')), ck = start.headers.getSetCookie().map(c => c.split(';')[0]).find(c => c.startsWith('ca_oauth='));
    system.googleExchange = async () => ({ id_token: jwt(claims({}, url.searchParams.get('nonce'))) });
    const r = await request(`/auth/google/callback?code=a&state=${url.searchParams.get('state')}`, undefined, { Cookie: ck });
    assert.equal(r.status, 303); assert.equal(r.headers.get('location'), '/admin');
    assert.match(r.headers.getSetCookie().join(';'), /ca_staff=/);
    const login = await (await page('/admin', '')).text();
    assert.match(login, /Continue with Google/);
  });

  const roles = {}, item = await require('../backend/lib/hub').saveItem(pool, 'content', { title: 'Team test item', body: 'x', platform: 'any', published: 'on' });
  await t.test('team 6: roles are enforced on the server for every admin route', async () => {
    for (const [role, email] of [['read_only', 'viewer@example.test'], ['member', 'worker@example.test'], ['admin', 'boss@example.test']]) {
      await asOwner('/admin/team/invite', { emails: [email], role }); roles[role] = staffCookie(await activate(email));
    }
    // Read only: views everything but settings, changes nothing.
    assert.equal((await page('/admin/payouts', roles.read_only.cookie)).status, 200);
    assert.equal((await page('/admin/settings', roles.read_only.cookie)).status, 403);
    assert.equal((await page('/admin/team', roles.read_only.cookie)).status, 403);
    assert.equal((await asStaff(roles.read_only, '/admin/kit/reorder', { ids: '1' })).status, 403);
    assert.equal((await asStaff(roles.read_only, '/admin/payouts/1/paid', {})).status, 403);
    assert.equal((await asStaff(roles.read_only, '/admin/team/invite', { emails: ['z@example.test'], role: 'member' })).status, 403);
    // Member: edits content, sees payouts, cannot record them or touch settings.
    assert.equal((await asStaff(roles.member, '/admin/kit/reorder', { ids: String(item) })).status, 200);
    assert.equal((await page('/admin/payouts', roles.member.cookie)).status, 200);
    assert.equal((await asStaff(roles.member, '/admin/payouts/1/paid', {})).status, 403);
    assert.equal((await asStaff(roles.member, '/admin/creators/1/pay', {})).status, 403);
    assert.equal((await asStaff(roles.member, '/admin/settings/save', { business_name: 'x' })).status, 403);
    assert.equal((await asStaff(roles.member, '/admin/connectors/integrations/google/save', { client_id: 'x' })).status, 403);
    // Unknown routes are closed by default.
    assert.equal((await asStaff(roles.member, '/admin/something-new', {})).status, 403);
    // Admin may pass the payout gate (the route itself then answers for a missing payout), but not settings.
    assert.notEqual((await asStaff(roles.admin, '/admin/payouts/999999/paid', {})).status, 403);
    assert.equal((await asStaff(roles.admin, '/admin/settings/save', { business_name: 'x' })).status, 403);
    // CSRF is checked for staff too.
    assert.equal((await request('/admin/kit/reorder', { ids: String(item) }, { Cookie: roles.member.cookie })).status, 403);
    assert.equal((await request('/admin/kit/reorder', { ids: String(item), csrf: key }, { Cookie: roles.member.cookie })).status, 403, 'the owner token does not work on a staff session');
    // The rail only lists what they can open.
    const html = await (await page('/admin', roles.member.cookie)).text();
    assert.doesNotMatch(html, /href="\/admin\/settings"/); assert.match(html, /href="\/admin\/payouts"/);
    assert.match((await one("SELECT detail FROM admin_audit WHERE action='kit/reorder' ORDER BY id DESC LIMIT 1")).detail, /by staff \d+/);
  });

  await t.test('team 7: permissions grid unit checks', () => {
    const p = r => ({ perms: team.preset(r) });
    assert.doesNotThrow(() => team.authorize(p('owner'), 'POST', '/admin/payouts/3/paid'));
    assert.doesNotThrow(() => team.authorize(p('admin'), 'POST', '/admin/payouts/3/paid'));
    for (const r of ['member', 'read_only']) assert.throws(() => team.authorize(p(r), 'POST', '/admin/payouts/3/paid'), { status: 403 });
    // Payouts edit without Record payouts: approving a payment as a seat is refused on both routes (classic Queues and Commissions).
    const noRec = { perms: team.normalize({ areas: { payouts: { e: true } }, rec: false }) };
    for (const path of ['/admin/payments/3/approve', '/admin/commissions/payments/3/approve']) assert.throws(() => team.authorize(noRec, 'POST', path), { status: 403 }, path);
    assert.doesNotThrow(() => team.authorize({ perms: team.normalize({ areas: { payouts: { e: true } }, rec: true }) }, 'POST', '/admin/payments/3/approve'));
    assert.doesNotThrow(() => team.authorize(p('admin'), 'GET', '/admin/team'), 'Admin can view settings');
    assert.throws(() => team.authorize(p('admin'), 'POST', '/admin/team/domain'), { status: 403 });
    assert.doesNotThrow(() => team.authorize(p('read_only'), 'POST', '/admin/profile'), 'everyone manages their own profile');
    // Moving pinned links to the workshop page rewrites creator links, so it needs Links edit, not Workshops.
    const workshopsOnly = { perms: team.normalize({ areas: { workshops: { e: true } } }) }, linksOnly = { perms: team.normalize({ areas: { links: { e: true } } }) };
    assert.throws(() => team.authorize(workshopsOnly, 'POST', '/admin/funnels/3/unpin'), { status: 403 });
    assert.doesNotThrow(() => team.authorize(linksOnly, 'POST', '/admin/funnels/3/unpin'));
    assert.doesNotThrow(() => team.authorize(workshopsOnly, 'POST', '/admin/funnels/3/rollback'), 'the rest of Funnels stays with Workshops');
    assert.equal(team.roleOf(team.preset('member')), 'member');
    const custom = team.normalize({ areas: { payouts: { e: true } }, rec: true });
    assert.equal(team.roleOf(custom), 'custom'); assert.ok(custom.areas.payouts.v && custom.rec);
    const rec = team.normalize({ areas: { payouts: { v: false } }, rec: true });
    assert.ok(rec.rec && rec.areas.payouts.v, 'recording implies viewing Payouts');
    assert.equal(team.normalize({ areas: { payouts: { e: true } }, rec: false }).areas.payouts.v, true, 'edit implies view');
  });

  await t.test('team 8: the last Owner cannot be removed, and only an Owner can make one', async () => {
    const inviteOwner = async email => { const j = await (await asOwner('/admin/team/invite', { emails: [email], role: 'owner' })).json(); assert.equal(j.invited, 1); return activate(email); };
    const a = await inviteOwner('owner-a@example.test');
    assert.equal((await asOwner(`/admin/team/${a}/deactivate`)).status, 409, 'cannot deactivate the only Owner');
    assert.equal((await asOwner(`/admin/team/${a}/role`, { role: 'member' })).status, 409, 'cannot demote the only Owner');
    // Staff Admin cannot invite or change an Owner.
    await assert.rejects(team.invite(system, { ...roles.adminWho || { role: 'admin', perms: team.preset('admin'), by: 'staff 0', staffId: '0' } }, { emails: ['o@example.test'], role: 'owner' }), { status: 403 });
    const b = await inviteOwner('owner-b@example.test');
    assert.equal((await asOwner(`/admin/team/${a}/role`, { role: 'member' })).status, 200, 'with a second Owner the first can step down');
    assert.equal((await asOwner(`/admin/team/${b}/deactivate`)).status, 409, 'now B is the last');
    assert.equal((await asOwner(`/admin/team/${b}/role`, { role: 'owner' })).status, 200, 'setting the same role again is a no-op');
    // An Owner cannot change their own access or deactivate themselves.
    const self = staffCookie(b);
    assert.equal((await asStaff(self, `/admin/team/${b}/role`, { role: 'member' })).status, 403);
    assert.equal((await asStaff(self, `/admin/team/${b}/deactivate`)).status, 403);
    // Granting more than you hold is refused.
    await assert.rejects(team.setAccess(system, { role: 'admin', perms: team.preset('admin'), staffId: '0', by: 'staff 0' }, a, { role: 'owner' }), { status: 403 });
    // Deactivating ends a session on the next request and Reactivate brings it back.
    const m = await activate('worker@example.test');
    assert.equal((await asOwner(`/admin/team/${m}/deactivate`)).status, 200);
    assert.equal((await asStaff(roles.member, '/admin/kit/reorder', { ids: String(item) })).status, 401);
    assert.equal((await asOwner(`/admin/team/${m}/reactivate`)).status, 200);
    assert.equal((await asStaff(roles.member, '/admin/kit/reorder', { ids: String(item) })).status, 200);
    assert.equal((await one("SELECT count(*)::int n FROM admin_audit WHERE action IN ('staff invited','staff deactivated','staff reactivated','staff role changed')")).n >= 6, true, 'every change is audited');
  });

  await t.test('team 9: edit access with a custom grid saves as Custom and Undo restores', async () => {
    const id = (await one('SELECT id FROM staff WHERE email_hmac=$1', [system.privacy.email('viewer@example.test')])).id;
    const perms = team.normalize({ areas: { creators: { e: true }, payouts: { v: true } }, rec: false });
    const j = await (await asOwner(`/admin/team/${id}/role`, { role: 'custom', perms })).json();
    assert.equal(j.role, 'custom'); assert.match(j.row, /Custom/);
    assert.equal((await asStaff(roles.read_only, '/admin/creators/bulk', {})).status !== 403, true, 'now allowed to edit creators');
    assert.equal((await asOwner(`/admin/team/${id}/role`, { role: 'read_only' })).status, 200);
    assert.equal((await asStaff(roles.read_only, '/admin/creators/bulk', {})).status, 403);
  });

  await t.test('team 10: connection keys are never echoed, Disconnect removes them, and the Google tile follows the sign-in rules', async () => {
    const secret = 'GOOGLE-SECRET-VALUE-123';
    assert.equal((await asOwner('/admin/connectors/integrations/google/save', { client_id: 'cid.apps.example', client_secret: secret })).status < 400, true);
    let html = await (await page('/admin/connectors/integrations')).text();
    assert.ok(!html.includes(secret)); assert.match(html, /Set\. Leave blank to keep it/); assert.match(html, /Key set/);
    assert.ok(!JSON.stringify(await pool.query('SELECT * FROM admin_audit')).includes(secret));
    assert.ok(!(await one("SELECT config_enc FROM integrations WHERE id='google'")).config_enc.includes(secret));
    await asOwner('/admin/connectors/integrations/google/save', { client_id: 'cid.apps.example', client_secret: '' });
    assert.equal((await system.integrations?.list?.(system) ?? await require('../backend/lib/platform').integrations.list(system)).find(i => i.id === 'google').fields.find(f => f.key === 'client_secret').set, true, 'blank keeps the key');
    assert.equal((await asOwner('/admin/connectors/integrations/google/disconnect')).status < 400, true);
    assert.equal((await asOwner('/admin/connectors/integrations/google/disconnect')).status < 400, true, 'a retry changes nothing');
    assert.equal((await require('../backend/lib/platform').integrations.list(system)).find(i => i.id === 'google').fields.find(f => f.key === 'client_secret').set, false);
    assert.equal((await asOwner('/admin/connectors/integrations/ghl/disconnect')).status, 404, 'GoHighLevel keeps its own flow');
    html = await (await page('/admin/connectors/integrations')).text();
    assert.match(html, /Optional copy/);
    assert.match(html, /Workshops and messages/); assert.match(html, /View counts/);
  });

  await t.test('team 11: settings save, retry without duplicates, reject oversized input, and stay audited', async () => {
    const qs = [{ id: '', label: 'Why do you want to join?', required: true }, { id: '', label: 'How often do you post?', required: false }];
    const first = await (await asOwner('/admin/settings/save', { business_name: 'Test Co', program_name: 'Army', timezone: 'Australia/Sydney', owner_notify_email: 'owner@example.test', notify_payouts: 'off', questions: qs })).json();
    assert.equal(first.questions.length, 2);
    const again = await (await asOwner('/admin/settings/save', { business_name: 'Test Co', questions: first.questions })).json();
    assert.deepEqual(again.questions.map(q => q.id), first.questions.map(q => q.id));
    const retry = await (await asOwner('/admin/settings/save', { questions: qs })).json();
    assert.equal(retry.questions.length, 2, 'the same new questions sent twice do not duplicate');
    assert.equal((await asOwner('/admin/settings/save', { business_name: 'x'.repeat(500) })).status, 400);
    assert.equal((await asOwner('/admin/settings/save', { timezone: 'Mars/Base' })).status, 400);
    assert.equal((await asOwner('/admin/settings/save', { owner_notify_email: 'nope' })).status, 400);
    assert.equal((await asOwner('/admin/settings/save', { interview_url: 'javascript:alert(1)' })).status, 400);
    assert.equal((await asOwner('/admin/settings/save', { questions: [{ id: '999999', label: 'x' }] })).status, 409);
    assert.equal((await asOwner('/admin/settings/save', { questions: [{ id: '', label: '' }] })).status, 400);
    const html = await (await page('/admin/settings')).text();
    assert.match(html, /Test Co/); assert.match(html, /<b>Rate<\/b><\/span><span class="st-q">5% of net/); assert.match(html, /Change commission/);
    assert.match((await one("SELECT detail FROM admin_audit WHERE action='settings saved' ORDER BY id DESC LIMIT 1")).detail, /by owner/);
    const gone = await (await asOwner('/admin/settings/save', { questions: [qs[0]] })).json();
    assert.equal(gone.questions.length, 1, 'a question left out is removed');
    assert.equal((await (await asOwner('/admin/settings/save', { questions: [] })).json()).questions.length, 0, 'the apply form can be emptied');
  });

  await t.test('team 12: money rules are fixed, and a new workflow starts off, publishes on request and pauses', async () => {
    const lock = await (await page('/admin/workflows')).text();
    assert.match(lock, /Money rule, fixed/); assert.match(lock, /disabled title="Money rules are fixed"/);
    const rule = await (await page('/admin/workflows/rule-sale')).text();
    assert.match(rule, /Money rules are fixed\. The system never moves money\./);
    assert.ok((await asOwner('/admin/workflows/rule-sale/toggle', { on: 'off' })).status >= 400, 'no route turns a money rule off');
    const made = await (await asOwner('/admin/workflows/new', { template: '2' })).json();
    assert.equal(made.ok, true);
    assert.equal((await one('SELECT status FROM workflows WHERE id=$1', [made.id])).status, 'draft');
    assert.equal((await page(`/admin/workflows/${made.id}`)).status, 200);
    assert.equal((await asOwner('/admin/workflows/new', { template: '99' })).status, 400);
    const on = await (await asOwner(`/admin/workflows/${made.id}/toggle`, { on: 'on' })).json();
    assert.equal(on.ok, true, JSON.stringify(on));
    assert.equal((await one('SELECT status FROM workflows WHERE id=$1', [made.id])).status, 'published');
    assert.equal((await (await asOwner(`/admin/workflows/${made.id}/toggle`, { on: 'off' })).json()).status, 'paused');
    assert.equal((await (await asOwner(`/admin/workflows/${made.id}/toggle`, { on: 'off' })).json()).status, 'paused', 'a retry is harmless');
    const tpl = await (await asOwner('/admin/workflows/new', { template: '3' })).json();
    const sendsOnNoMessage = await (await asOwner(`/admin/workflows/${tpl.id}/toggle`, { on: 'on' })).json();
    assert.equal(sendsOnNoMessage.ok, false, 'a workflow with an unfinished step cannot go live');
    const saved = await (await asOwner(`/admin/workflows/${made.id}/save`, { def: { trigger: { type: 'sale_made', filters: {} }, settings: {}, start: 'a', steps: { a: { id: 'a', type: 'notify_owner', config: { text: 'Sale for {{first_name}}', email: false }, next: null } } } })).json();
    assert.deepEqual(saved.errors, []);
    // console-controls.md 2: a paused workflow with a saved draft shows Publish changes on load, and publishing from paused runs the newest draft.
    assert.match(await (await page(`/admin/workflows/${made.id}`)).text(), /"unpublished":true/);
    const v0 = (await one('SELECT version FROM workflows WHERE id=$1', [made.id])).version;
    assert.equal((await (await asOwner(`/admin/workflows/${made.id}/toggle`, { on: 'on', publish: 'on', confirm: 'on' })).json()).status, 'published');
    assert.equal((await one('SELECT version FROM workflows WHERE id=$1', [made.id])).version, v0 + 1, 'Publish changes from paused publishes the draft');
    assert.match(await (await page(`/admin/workflows/${made.id}`)).text(), /"unpublished":false/);
    const bad = await (await asOwner(`/admin/workflows/${made.id}/save`, { def: { trigger: { type: 'sale_made', filters: {} }, settings: {}, start: 'a', steps: { a: { id: 'a', type: 'notify_owner', config: { text: 'Hi {{not_a_field}}', email: false }, next: null } } } })).json();
    assert.ok(bad.errors.length, 'unknown merge fields are flagged');
    assert.equal((await asStaff(roles.member, `/admin/workflows/${made.id}/toggle`, { on: 'on' })).status, 403, 'staff without Settings access cannot touch workflows');
    // The builder panel writes the email a step sends: create, edit, refuse bad merge fields and locked system messages.
    const msg = await (await asOwner('/admin/workflows/message', { channel: 'email', name: 'Builder test', subject: 'Hi {{first_name}}', body: 'See you at {{workshop_start}}.' })).json();
    assert.equal(msg.ok, true, JSON.stringify(msg));
    assert.equal((await (await asOwner('/admin/workflows/message', { id: msg.id, channel: 'email', name: 'Builder test', subject: 'Changed', body: 'New body' })).json()).ok, true);
    assert.deepEqual(await one('SELECT subject,body FROM message_templates WHERE id=$1', [msg.id]), { subject: 'Changed', body: 'New body' });
    assert.equal((await asOwner('/admin/workflows/message', { channel: 'email', name: 'x', subject: 'Hi', body: '{{not_a_field}}' })).status, 400);
    assert.equal((await asOwner('/admin/workflows/message', { channel: 'email', name: 'x', subject: '', body: 'No subject' })).status, 400);
    await pool.query('UPDATE message_templates SET locked=true WHERE id=$1', [msg.id]);
    assert.equal((await asOwner('/admin/workflows/message', { id: msg.id, channel: 'email', name: 'x', subject: 'Hi', body: 'Overwrite' })).status, 400, 'a locked message is not edited here');
    assert.equal((await asStaff(roles.member, '/admin/workflows/message', { channel: 'sms', name: 'x', body: 'y' })).status, 403);
    assert.match(await (await page(`/admin/workflows/${made.id}`)).text(), /href="\/admin\/workflows">Workflows<\/a>/, 'the breadcrumb leads back to the list');
  });

  await t.test('team 13: every page in the Settings area renders for the owner, with no inline style and no long dashes', async () => {
    for (const route of ['/admin/settings', '/admin/team', '/admin/profile', '/admin/team/preview', '/admin/connectors/integrations', '/admin/workflows', '/admin/workflows/rule-hold']) {
      const res = await page(route); assert.equal(res.status, 200, route);
      const html = await res.text();
      assert.doesNotMatch(html, /style="|[–—]/, route);
    }
    // The standard: no eyebrows, subtitles or helper lines, notices as one plain line, status as neutral text, each connection's real logo.
    const banned = {
      '/admin/settings': /<p class="v-said" role="status"><span>(Google sign-in|GoHighLevel sign-ups)|Alerts do not send until/,
      '/admin/team': /Press Enter or paste a list|Paste a list to add many|<b>[^<]*<\/b><small>[^<]*<\/small><\/span><\/label>|class="tm-st [a-z]+"><i>|<i class="pd">|No password to set/,
      '/admin/profile': /From your Google account|so there is no profile to edit/,
      '/admin/team/preview': /Step \d of 3|class="v-k"|This is a preview|accounts can join/,
      '/admin/connectors/integrations': /class="cx-lg"|cx-dot|<b>(HL|PO|A|S|ST|ZO)<\/b>|Connections · |Partner apps, webhooks/,
      '/admin/workflows': /class="wf-c|<p class="v-k">Workflows/,
      '/admin/workflows/rule-hold': /<p class="v-k">Fixed/
    };
    for (const [route, bad] of Object.entries(banned)) assert.doesNotMatch(await (await page(route)).text(), bad, route);
    const marks = [...(await (await page('/admin/connectors/integrations')).text()).matchAll(/<img class="cx-lo" src="([^"]+)"/g)].map(m => m[1]);
    assert.ok(marks.includes('/img/logos/zoom.svg') && marks.includes('/img/logos/postmark.png'));
    for (const src of new Set(marks)) assert.match((await page(src)).headers.get('content-type') || '', /^image\//, `${src} is served`);
    assert.match(await (await page('/admin/workflows')).text(), /<div class="wf-nt"><b>[^<]+<\/b><small>When /, 'a workflow is a plain row: name, then its sentence');
    const teamHtml = await (await page('/admin/team')).text();
    assert.match(teamHtml, /role="switch"|tm-row/); assert.match(teamHtml, /member1@example\.test/);
    assert.equal((await page('/admin/team', roles.member.cookie)).status, 403, 'staff emails are only for people with Settings access');
    assert.equal((await page('/admin/profile', roles.member.cookie)).status, 200);
    assert.equal((await page('/admin/settings', '')).status, 302, 'without a session the console sends you to sign in');
  });

  await t.test('team 14: invite and sign-in endpoints are rate limited', async () => {
    let last = 0;
    for (let i = 0; i < 40 && last !== 429; i++) last = (await page('/join/' + 'a'.repeat(30), '')).status;
    assert.equal(last, 429);
  });
};
