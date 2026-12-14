const assert = require('node:assert/strict');
const { Store } = require('../backend/lib/store');
const { privacy } = require('../backend/lib/security');
const { cleanApplication } = require('../backend/lib/input');
const hub = require('../backend/lib/hub');
const creatorSession = require('./creator-session');

// Creator and visitor web journeys, server side: public link to workshop, sign-in, onboarding, the portal pages on one shell,
// brand-new creator empty states, and the wording rule that no creator-facing page shows the sale price.
module.exports = async function journeysPortalTests(t, { pool, env, server, request, cookies, csrf, applicant }) {
  const p = privacy(env), store = new Store(pool, p);
  const make = async email => store.approve((await store.apply(cleanApplication({ ...applicant, email }), 'test-ip')).id);
  const fresh = await make('jp-fresh@example.test'), other = await make('jp-other@example.test');
  const session = async c => { const cookie = await creatorSession(pool, env, c.dashboard); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  const get = async (route, s) => (await request(route, undefined, { Cookie: s.cookie })).text();
  const fs = await session(fresh), os = await session(other);
  const visible = html => html.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const PRICE = /\$\s?6,?997|699700|\bseats?\b|\bbought\b/i;

  await t.test('journey public: landing, workshop invite and sign-in carry no price or seat wording', async () => {
    for (const route of ['/', '/w/', `/w/${fresh.creator.code}`, '/login', '/start/' + fresh.onboarding]) {
      const res = await request(route, undefined, route.startsWith('/start') ? { Cookie: fs.cookie } : {}); assert.equal(res.status, 200, route);
      assert.doesNotMatch(visible(await res.text()), PRICE, route);
    }
  });

  await t.test('journey public: a creator link sets the 90 day cookies, then the invite shows the creator without an initial', async () => {
    const res = await request(`/c/${fresh.creator.code}?utm_source=instagram`);
    assert.equal(res.status, 302); assert.match(res.headers.get('location'), /^\/w\/[a-z0-9-]+\?utm_source=instagram&creator=[a-z0-9-]+&cid=[\w-]{43}$/);
    const set = res.headers.getSetCookie().join('\n'); assert.match(set, /ca_ref=[^;]+;(?=.*HttpOnly)(?=.*Max-Age=7776000)/i); assert.match(set, /ca_cid=[^;]+;(?=.*HttpOnly)(?=.*Max-Age=7776000)/i);
    const page = await (await request(`/w/${fresh.creator.code}`)).text();
    assert.match(page, /Shared by /); assert.match(page, /class="init"[^>]*><svg/); assert.doesNotMatch(page, /class="init"[^>]*>[A-Z]</);
    assert.match(page, /Save my free spot/);
  });

  await t.test('owner 14 Dec: the creator sign-in page is the admin sign-in door, with the link form behind "Forgot password?"', async () => {
    const creator = await (await request('/login')).text(), admin = await (await request('/admin')).text();
    const shell = h => h.replace(/<form[\s\S]*<\/form>(<\/details>)?/, '').replace(/<title>[^<]*<\/title>|<p class="si-(sub|gnote|or|foot)"[^>]*>[^<]*(<span>[^<]*<\/span>)?<\/p>|<(a|button) class="si-btn si-g"[\s\S]*?<\/(a|button)>/g, '').replace(/\n+/g, '\n');
    assert.equal(shell(creator), shell(admin), 'same head, brand, heading and dot wall');
    assert.match(creator, /<body class="si">/); assert.match(creator, /href="\/signin.css\?v=[0-9a-f]{10}"/);
    assert.doesNotMatch(creator, /\sstyle=|<style|<script/i, 'no inline styles or scripts (CSP)');
    assert.doesNotMatch(creator, /Set a password in Settings|login-box/);
    assert.match(creator, /<form action="\/login" method="post">[\s\S]*name="email"[\s\S]*name="password"[\s\S]*class="si-btn si-p"/);
    assert.match(creator, /<details class="si-alt"><summary>Forgot password\?<\/summary><form action="\/login\/link"/, 'the link form is folded away, not stacked');
  });

  await t.test('journey public: invalid or unknown links never error and never set attribution', async () => {
    const unknown = await request('/c/not-a-real-code'); assert.equal(unknown.status, 302); assert.equal(unknown.headers.get('location'), '/w/'); assert.equal(unknown.headers.getSetCookie().length, 0);
    assert.equal((await request('/w/not-a-real-code')).status, 200);
    assert.equal((await request('/c/')).status, 302);
  });

  await t.test('journey sign-in: wrong password, unknown email and a paused creator all get the same plain answer', async () => {
    const paused = await make('jp-paused@example.test'); await pool.query("UPDATE creators SET status='inactive' WHERE id=$1", [paused.creator.id]);
    // Sign-in is limited to 5 tries per address, so the three identities are checked at the lookup and one try goes over HTTP.
    for (const email of ['jp-fresh@example.test', 'nobody@example.test', 'jp-paused@example.test']) assert.equal(await hub.login(store, email, 'definitely-not-it-1'), null, email);
    const page = await request('/login'), res = await request('/login', { csrf: csrf(await page.text()), email: 'nobody@example.test', password: 'definitely-not-it-1' }, { Cookie: cookies(page) });
    assert.ok([401, 429].includes(res.status)); if (res.status === 401) assert.match(await res.text(), /That email and password do not match\./);
    assert.equal((await request('/login', { email: 'a@example.test', password: 'x' })).status, 403, 'CSRF is required');
    // creator-lifecycle 20: a self-serve sign-in link, same reply for a creator and a stranger; only the creator gets a new link.
    const lost = await make('jp-lost@example.test'), hash = async () => (await pool.query('SELECT onboarding_token_hash h FROM creators WHERE id=$1', [lost.creator.id])).rows[0].h, before = await hash();
    const ask = async email => { const pg = await request('/login'), token_ = csrf(await pg.text());
      return Promise.race([request('/login/link', { csrf: token_, email }, { Cookie: cookies(pg), 'x-real-ip': '192.0.2.' + (email.length) }),
        new Promise((_, no) => setTimeout(() => no(new Error(`reply for ${email} waited on the send`)), 3000))]); };
    const body = async r => (await r.text()).replace(/name="csrf" value="[^"]*"/g, '');
    const mail = require('../backend/lib/mail'), realApproved = mail.approved, realSignin = mail.signin; let sends = 0, welcomes = 0;
    mail.approved = async () => { welcomes++; return null; };
    mail.signin = () => { sends++; return new Promise(() => {}); };
    try {
      // No email provider: say so plainly, the same words for everyone, and make no link nobody will get.
      const none = [];
      for (const email of ['jp-lost@example.test', 'stranger@example.test']) { const r = await ask(email); assert.equal(r.status, 200); none.push(await body(r)); }
      assert.match(none[0], /Email sign-in is not set up yet\. Ask the team for a new link\./); assert.doesNotMatch(none[0], /on its way/);
      assert.equal(none[0], none[1], 'the same body with no provider'); assert.equal(await hash(), before, 'no new link when nothing can send it');
      // Email connected: the same reply either way; only the creator gets the sign-in email, never the welcome email.
      const platform = require('../backend/lib/platform'), sys = server.system, realFetch = sys.fetch;
      sys.fetch = async () => new Response(JSON.stringify({ MessageID: 'pm-1', ErrorCode: 0 }), { status: 200 });
      await platform.integrations.save(sys, 'postmark', { server_token: 'pm-test', from_address: 'hello@example.test', transactional_stream: 'outbound', marketing_stream: 'broadcast', webhook_token: 'pm-hook' });
      await platform.integrations.toggle(sys, 'postmark', true);
      try {
        const bodies = [];
        for (const email of ['jp-lost@example.test', 'stranger@example.test']) { const r = await ask(email); assert.equal(r.status, 200, email); bodies.push(await body(r)); }
        assert.match(bodies[0], /If that email belongs to a creator, a sign-in link is on its way\./);
        assert.equal(bodies[0], bodies[1], 'the same body for a creator and a stranger');
        for (let i = 0; i < 50 && !sends; i++) await new Promise(r => setTimeout(r, 20));
        assert.equal(sends, 1, 'only the creator gets a send, after the reply'); assert.equal(welcomes, 0, 'never the welcome email');
      } finally { await platform.integrations.toggle(sys, 'postmark', false); sys.fetch = realFetch; }
    } finally { mail.approved = realApproved; mail.signin = realSignin; }
    assert.equal(await hash(), before, 'the welcome link is never replaced by a sign-in request');
    assert.ok((await pool.query('SELECT signin_token_hash h FROM creators WHERE id=$1', [lost.creator.id])).rows[0].h, 'a sign-in link was made');
    // The sign-in email: its own words and a link that opens the hub for a set-up creator.
    const T = require('../backend/lib/mail-templates'), out = T.compose('creator.signin', T.sample(), { business: {}, origin: 'https://app.example.com' });
    assert.equal(out.subject, 'Your sign-in link'); assert.doesNotMatch(out.text, /You're in|how to start/);
    const done = await make('jp-done@example.test'); await pool.query('UPDATE creators SET onboarding_completed_at=now() WHERE id=$1', [done.creator.id]);
    const hop = await request(`/start/${done.onboarding}?next=hub`);
    assert.equal(hop.status, 302); assert.equal(hop.headers.get('location'), '/hub', 'a set-up creator lands on the hub, not setup');
    assert.equal((await request('/login/link', { email: 'jp-fresh@example.test' })).status, 403, 'CSRF is required');
  });

  await t.test('journey sign-in: signed out visitors go to sign in, and sign out is a POST that ends the session', async () => {
    for (const route of ['/hub', '/hub/settings', '/hub/payouts', '/hub/content/1', '/hub/campaigns/1']) {
      const res = await request(route); assert.equal(res.status, 302, route); assert.equal(res.headers.get('location'), '/login', route);
    }
    assert.equal((await request('/me/ledger.csv')).status, 404);
    assert.equal((await request('/me/signout', undefined, { Cookie: fs.cookie })).status, 404, 'GET does not sign out');
    const mine = await session(await make('jp-signout@example.test'));
    assert.equal((await request('/me/signout', { csrf: mine.key }, { Cookie: mine.cookie })).status, 303);
  });

  await t.test('journey onboarding: the setup page is on the portal shell, the checklist saves, and agreement acceptance needs its own page', async () => {
    const page = await (await request(`/start/${fresh.onboarding}`, undefined, { Cookie: fs.cookie })).text();
    assert.match(page, /class="cx cxp"/); assert.match(page, /\d of 4 required|Setup complete|all set/); assert.doesNotMatch(page, /Open console/);
    const key = csrf(page);
    assert.equal((await request('/start/', { link_copied: 'on' }, { Cookie: fs.cookie })).status, 403, 'CSRF is required');
    assert.equal((await request('/start/', { csrf: key, agreement: 'on', agreement_version: 'x' }, { Cookie: fs.cookie })).status, 400);
    const res = await request('/start/', { csrf: key, link_copied: 'on', disclosure: 'on' }, { Cookie: fs.cookie });
    assert.equal(res.status, 303); assert.equal(res.headers.get('location'), '/hub/start');
    const row = (await pool.query('SELECT checklist,agreement_accepted_at FROM creators WHERE id=$1', [fresh.creator.id])).rows[0];
    assert.equal(row.checklist.link_copied, true); assert.equal(row.agreement_accepted_at, null, 'ticking boxes never signs the agreement');
    assert.equal((await pool.query('SELECT agreement_accepted_at FROM creators WHERE id=$1', [other.creator.id])).rows[0].agreement_accepted_at, null, 'nobody else is signed');
    assert.equal((await request('/start/' + 'x'.repeat(43), undefined, {})).status, 404, 'a bad onboarding link is a 404');
  });

  await t.test('journey portal: every page sits on the one portal shell, the older ones included', async () => {
    for (const route of ['/hub', '/hub/content', '/hub/results', '/hub/links', '/hub/training', '/hub/leaderboard', '/hub/payouts']) {
      const html = await get(route, fs); assert.match(html, /<body class="cx cxp"/, route); assert.match(html, /console\.css/, route); assert.match(html, /<nav class="rail"/, route); assert.doesNotMatch(html, /class="sb-wrap"/, route);
    }
    // Rules check, Weekly drop, Hooks, Know the offer and Workshops are rebuilt in console markup and no longer load the legacy sheet.
    for (const route of ['/hub/rules', '/hub/workshops', '/hub/drop', '/hub/hooks', '/hub/offer']) {
      const html = await get(route, fs); assert.match(html, /<body class="cx cxp"/, route); assert.match(html, /<section class="screen" id="s-/, route);
      assert.doesNotMatch(html, /<div class="lg">|portal-legacy\.css|class="(card|panel|num|ptile|empty-state)"/, route); assert.doesNotMatch(visible(html), PRICE, route);
    }
    for (const route of ['/hub/settings', '/hub/campaigns', '/hub/campaign-posts', '/hub/accounts']) {
      const html = await get(route, fs); assert.match(html, /<body class="cx cxp"/, route); assert.match(html, route === '/hub/settings' ? /id="s-settings"/ : /<div class="lg">/, route); assert.match(html, /portal-legacy\.css/, route);
      assert.doesNotMatch(html, /class="sb-wrap"|class="avatar"/, route); assert.doesNotMatch(visible(html), PRICE, route);
    }
    const css = await request('/portal-legacy.css'); assert.equal(css.status, 200); assert.match(css.headers.get('content-type'), /text\/css/);
    const text = await css.text(); assert.match(text, /^\/\* Generated/); assert.doesNotMatch(text, /(^|\n)(body|html|\.app)\s*\{/);
  });

  await t.test('journey portal: a brand-new creator sees plain empty states, not blanks or errors', async () => {
    assert.match(await get('/hub', os), /This week your link got 0 clicks, 0 workshop sign-ups and 0 new partners\./);
    const earn = await get('/hub/payouts', fs); assert.match(earn, /Nothing pending\./); assert.match(earn, />Add payout details<\/a>/);
    assert.doesNotMatch(earn, /How commission works|Nothing pending right now|Paid payouts show here/, 'Stripe Express: no explainer block, empty states are one short line'); assert.doesNotMatch(earn.replace(/<(style|script)\b[^>]*>[\s\S]*?<\/\1>/g, '').replace(/<[^>]*>/g, ' '), /\d\s?%/, 'the commission rate never shows');
    assert.match(await get('/hub/results', fs), /<h1>Results<\/h1>/);
    const none = await request('/hub/payouts/request', { csrf: fs.key }, { Cookie: fs.cookie });
    assert.ok(none.status >= 400 && none.status < 500, 'a payout with nothing ready or no details is refused, not a 500');
    assert.equal((await pool.query('SELECT count(*)::int n FROM payout_requests WHERE creator_id=$1', [fresh.creator.id])).rows[0].n, 0);
  });

  await t.test('journey portal: one creator never sees or changes another creator\'s data', async () => {
    const before = (await pool.query('SELECT display_name FROM creators WHERE id=$1', [other.creator.id])).rows[0].display_name;
    assert.equal((await request('/me/settings', { csrf: fs.key, display_name: 'Takeover', creator_id: other.creator.id }, { Cookie: fs.cookie })).status, 303);
    assert.equal((await pool.query('SELECT display_name FROM creators WHERE id=$1', [other.creator.id])).rows[0].display_name, before);
    assert.doesNotMatch(await get('/hub/settings', os), /Takeover/);
    assert.doesNotMatch(await get('/hub/leaderboard', fs), /jp-other@example\.test/);
    const ledger = await request('/me/ledger.csv', undefined, { Cookie: fs.cookie }); assert.equal(ledger.status, 200);
    assert.doesNotMatch(await ledger.text(), /6,?997|699700/);
  });
};
