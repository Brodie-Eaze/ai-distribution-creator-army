// Content rewards: payout maths, budget, ledger, submission rules, IDOR, snapshots and review (build spec section 8, tests 1 to 20).
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const content = require('../backend/lib/content');
const connectors = require('../backend/lib/connectors');
const accounts = require('../backend/lib/accounts');
const payouts = require('../backend/lib/payouts');
const hub = require('../backend/lib/hub');
const rules = require('../backend/lib/rules');
const { HOLD } = rules;
const fixtures = require('./content-fixtures');
const creatorSession = require('./creator-session');

module.exports = async function contentTests(t, { pool, env, base, request, cookies, csrf, applicant, stripe, charge, adminLogin }) {
  const f = fixtures(pool, env, applicant, 'cr'), { store, DAY, campaign, ready, url, submit } = f;
  const row = async (sql, v) => (await pool.query(sql, v)).rows[0];
  const all = async (sql, v) => (await pool.query(sql, v)).rows;
  const refuse = (p, status) => assert.rejects(p, e => e.status === status);
  const approve = id => content.postAction(pool, id, 'approve');
  const views = (id, n) => content.ownerViews(pool, id, { views: String(n) });
  const earned = async id => Number((await row("SELECT COALESCE(sum(amount-reversed_amount),0) n FROM content_earnings WHERE submission_id=$1 AND status<>'clawback_owed'", [id])).n);
  const camp = id => row('SELECT * FROM content_campaigns WHERE id=$1', [id]);
  const age = (id, days = 15) => pool.query(`UPDATE content_earnings SET ts=ts-$2*interval '1 day' WHERE submission_id=$1`, [id, days]);
  const invariant = async id => {
    const r = await row(`SELECT k.spent_cents,k.budget_cents,(SELECT COALESCE(sum(amount-reversed_amount),0) FROM content_earnings WHERE campaign_id=k.id AND status<>'clawback_owed')
      +(SELECT COALESCE(sum(amount),0) FROM content_earnings WHERE campaign_id=k.id AND status='clawback_owed' AND settled_at IS NOT NULL) AS calc FROM content_campaigns k WHERE k.id=$1`, [id]);
    assert.equal(Number(r.spent_cents), Number(r.calc)); assert.ok(Number(r.spent_cents) <= Number(r.budget_cents));
  };
  const session = async c => { const cookie = await creatorSession(pool, env, c.dashboard); return { cookie, key: csrf(await (await request('/hub', undefined, { Cookie: cookie })).text()) }; };
  // Bodies are always read so keep-alive sockets are freed.
  const call = async (...a) => { const r = await request(...a); await r.text(); return r; };
  const page = async (route, cookie) => { const r = await request(route, undefined, { Cookie: cookie }), text = await r.text(); return { status: r.status, headers: r.headers, text: async () => text }; };
  await content.approveTerms(pool, true);
  await connectors.seed(pool);

  await t.test('content 1: cpmEarned floors, honours both minimums, caps at the max and is BigInt safe', () => {
    assert.equal(rules.cpmEarned(1999, 100, 0, 0, 100000), 199);
    assert.equal(rules.cpmEarned(999, 100, 1000, 0, 100000), 0);
    assert.equal(rules.cpmEarned(1000, 100, 0, 200, 100000), 0);
    assert.equal(rules.cpmEarned(2000, 100, 0, 200, 100000), 200);
    assert.equal(rules.cpmEarned(10 ** 9, 100, 0, 0, 5000), 5000);
    assert.equal(rules.cpmEarned(Number.MAX_SAFE_INTEGER, 999999999, 0, 0, 100000000000), 100000000000);
    assert.equal(rules.cpmEarned(Number.MAX_SAFE_INTEGER, 7, 0, 0, Number.MAX_SAFE_INTEGER), Number(BigInt(Number.MAX_SAFE_INTEGER) * 7n / 1000n));
    assert.equal(rules.VIEW_JUMP_MULTIPLE, null);
  });

  await t.test('content 2: per post pays once on approval, or waits for a verified count that reaches the minimum', async () => {
    const a = await campaign({ payout_type: 'per_post', rate: '10', min_payout: '', max_payout: '' });
    const c = await ready(a), s1 = await submit(c, a);
    await approve(s1); assert.equal(await earned(s1), 1000);
    await views(s1, 5000); assert.equal(await earned(s1), 1000);
    const b = await campaign({ payout_type: 'per_post', rate: '10', min_payout: '', max_payout: '', min_views: '500' });
    const d = await ready(b), s2 = await submit(d, b);
    await approve(s2); assert.equal(await earned(s2), 0);
    await views(s2, 400); assert.equal(await earned(s2), 0);
    await views(s2, 600); assert.equal(await earned(s2), 1000);
    await views(s2, 900); assert.equal(await earned(s2), 1000);
    assert.equal((await all('SELECT id FROM content_earnings WHERE submission_id=$1', [s2])).length, 1);
    await invariant(a); await invariant(b);
  });

  await t.test('content 3: terms are copied at submit, so a later rate change does not touch that post', async () => {
    const a = await campaign({ rate: '2' }), c = await ready(a), s = await submit(c, a);
    await content.saveCampaign(pool, a, { ...f.T, rate: '9', ends_at: new Date(Date.now() + 30 * DAY).toISOString() });
    assert.equal(Number((await camp(a)).rate_cents), 900);
    await approve(s); await views(s, 10000);
    assert.equal(await earned(s), 2000);
    assert.equal(Number((await row('SELECT rate_cents FROM content_submissions WHERE id=$1', [s])).rate_cents), 200);
  });

  let tight, tightPosts;
  await t.test('content 4: parallel approvals and counts never take the budget past its limit', async () => {
    tight = await campaign({ budget: '10', rate: '1', max_payout: '5' });
    tightPosts = [];
    for (let i = 0; i < 5; i++) { const c = await ready(tight); const s = await submit(c, tight); await approve(s); tightPosts.push(s); }
    await Promise.all(tightPosts.map(s => views(s, 10000)));
    const k = await camp(tight);
    assert.equal(Number(k.spent_cents), 1000); assert.ok(Number(k.spent_cents) <= Number(k.budget_cents));
    assert.equal(Number((await row('SELECT sum(amount) n FROM content_earnings WHERE campaign_id=$1', [tight])).n), 1000);
    await invariant(tight);
  });

  await t.test('content 5: spent budget pauses the campaign, resume is refused at zero, top up pays oldest first', async () => {
    const k = await camp(tight);
    assert.equal(k.status, 'paused'); assert.equal(k.pause_reason, 'budget_exhausted');
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='campaign paused budget_exhausted' AND target=$1", [String(tight)]));
    await refuse(content.campaignAction(pool, tight, 'resume'), 409);
    const before = [];
    for (const s of tightPosts) before.push(await earned(s));
    await content.campaignAction(pool, tight, 'top-up', { amount: '6' });
    let left = 600;
    for (const [i, s] of tightPosts.entries()) {
      const give = Math.min(500 - before[i], left); left -= give;
      assert.equal(await earned(s), before[i] + give, `post ${i} in approval order`);
    }
    assert.equal((await camp(tight)).status, 'paused');
    await content.campaignAction(pool, tight, 'top-up', { amount: '20' });
    assert.equal(Number((await camp(tight)).spent_cents), 2500);
    await content.campaignAction(pool, tight, 'resume');
    assert.equal((await camp(tight)).status, 'live');
    await invariant(tight);
  });

  await t.test('content 6: a post far past the max earns exactly the max, marked capped', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a);
    await approve(s); await views(s, 10 ** 9);
    assert.equal(await earned(s), 5000);
    assert.equal((await row('SELECT capped FROM content_earnings WHERE submission_id=$1', [s])).capped, 'max_payout');
  });

  await t.test('content 8, 7: rejection after approval reverses unpaid lines into the budget; paid lines become one clawback', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a);
    await approve(s); await views(s, 1000);
    assert.equal(Number((await camp(a)).spent_cents), 200);
    await content.postAction(pool, s, 'reject', { code: 'requirements_not_met' });
    assert.deepEqual((await all('SELECT status,reversed_amount FROM content_earnings WHERE submission_id=$1', [s])).map(r => [r.status, Number(r.reversed_amount)]), [['reversed', 200]]);
    assert.equal(Number((await camp(a)).spent_cents), 0);
    await invariant(a);
    const d = await ready(a), s2 = await submit(d, a);
    await approve(s2); await views(s2, 2000); await age(s2);
    await payouts.saveDetails(store, d.cr, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); await payouts.payAll(pool, d.cr.id, 'TX-content-1');
    assert.equal((await row('SELECT status FROM content_earnings WHERE submission_id=$1', [s2])).status, 'paid');
    const spent = Number((await camp(a)).spent_cents);
    await content.postAction(pool, s2, 'reject', { code: 'fake_or_manipulated_proof' });
    const claw = await all("SELECT amount,settled_at FROM content_earnings WHERE submission_id=$1 AND status='clawback_owed'", [s2]);
    assert.equal(claw.length, 1); assert.equal(Number(claw[0].amount), -400);
    assert.equal(Number((await camp(a)).spent_cents), spent);
    await invariant(a);
    await payouts.settleClawbacks(pool, d.cr.id);
    assert.equal(Number((await camp(a)).spent_cents), spent - 400);
    await invariant(a);
  });

  await t.test('content 9: rejecting a post whose lines sit on an open payout request fails with 409', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a);
    await approve(s); await views(s, 1000); await age(s);
    await payouts.saveDetails(store, c.cr, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' });
    await payouts.requestPayout(pool, c.cr.id);
    await refuse(content.postAction(pool, s, 'reject', { code: 'requirements_not_met' }), 409);
    assert.equal((await row('SELECT status FROM content_submissions WHERE id=$1', [s])).status, 'approved');
  });

  await t.test('content 10: lines are pending for 14 days, then available; a flag holds them and unflag restores', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a);
    await approve(s); await views(s, 1000);
    const now = Date.now(), r = (await payouts.contentRows(pool, c.cr.id))[0];
    assert.equal(payouts.contentState(r, now), 'pending');
    assert.equal(payouts.contentState(r, +new Date(r.ts) + HOLD + 1000), 'available');
    await age(s);
    assert.equal((await payouts.earnings(pool, c.cr)).totals.available, 200);
    await content.postAction(pool, s, 'flag', { note: 'Checking the views' });
    assert.equal((await payouts.earnings(pool, c.cr)).totals.available, 0);
    await content.postAction(pool, s, 'unflag');
    assert.equal((await payouts.earnings(pool, c.cr)).totals.available, 200);
  });

  await t.test('content 11, 12: seat commission and content lines share one AUD request; cancel, pay, payAll and clawback netting agree', async () => {
    const a = await campaign(), c = await ready(a), cid = c.cr.id;
    // A seat sale credited through a recorded click, 20 days old.
    const email = 'cr-buyer@example.test', p = store.privacy;
    await pool.query("INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac,ts) VALUES($1,'cr-click','ip','','{}',$2,$3)", [cid, p.email(email), new Date(Date.now() - 21 * DAY)]);
    assert.equal((await stripe('evt_cr_1', 'charge.succeeded', { ...charge, id: 'ch_cr_1', created: Math.floor((Date.now() - 20 * DAY) / 1000), billing_details: { email } })).status, 200);
    const seat = Number((await row("SELECT amount FROM commissions WHERE creator_id=$1 AND status='pending'", [cid])).amount);
    const s = await submit(c, a); await approve(s); await views(s, 1000); await age(s);
    await payouts.saveDetails(store, c.cr, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' });
    let req = await payouts.requestPayout(pool, cid);
    assert.equal(Number(req.amount_cents), seat + 200);
    assert.ok(await row('SELECT 1 FROM content_earnings WHERE submission_id=$1 AND payout_request_id=$2', [s, req.id]));
    await payouts.cancel(pool, req.id, 'Testing cancel');
    assert.equal((await row('SELECT count(*)::int n FROM content_earnings WHERE payout_request_id IS NOT NULL AND submission_id=$1', [s])).n, 0);
    assert.equal((await row('SELECT count(*)::int n FROM commissions WHERE payout_request_id IS NOT NULL AND creator_id=$1', [cid])).n, 0);
    req = await payouts.requestPayout(pool, cid);
    await payouts.markPaid(pool, req.id, 'TX-both');
    assert.equal((await row('SELECT status FROM content_earnings WHERE submission_id=$1', [s])).status, 'paid');
    assert.equal((await row("SELECT count(*)::int n FROM commissions WHERE creator_id=$1 AND status='paid'", [cid])).n, 1);
    // Clawback netting: reject the paid post, then a new line nets against it.
    await content.postAction(pool, s, 'reject', { code: 'requirements_not_met' });
    const spent = Number((await camp(a)).spent_cents);
    const s2 = await submit(c, a); await approve(s2); await views(s2, 3000); await age(s2);
    const pending = (await hub.pendingPayouts(store)).find(r => String(r.creator_id) === String(cid));
    assert.equal(pending.payable, 600 - 200); assert.equal(pending.owed, 200);
    await payouts.payAll(pool, cid, 'TX-net');
    const paid = await row("SELECT amount_cents FROM payout_requests WHERE reference='TX-net'");
    assert.equal(Number(paid.amount_cents), pending.payable);
    assert.ok((await row("SELECT settled_at FROM content_earnings WHERE submission_id=$1 AND status='clawback_owed'", [s])).settled_at);
    assert.equal(Number((await camp(a)).spent_cents), spent + 600 - 200);
    await invariant(a);
    const html = await (await page('/hub/payouts', (await session(c.r)).cookie)).text();
    assert.match(html, /Test campaign/);
    assert.match(await (await page('/me/ledger.csv?range=365', (await session(c.r)).cookie)).text(), /Campaign: Test campaign/);
  });

  await t.test('content 13: one post, one submission ever, across URL variants, campaigns, creators and parallel submits', async () => {
    assert.equal(content.postKey('https://www.youtube.com/watch?v=abcdefg&t=3'), 'youtube:abcdefg');
    assert.equal(content.postKey('https://youtu.be/abcdefg'), 'youtube:abcdefg');
    assert.equal(content.postKey('https://m.youtube.com/watch?v=abcdefg'), 'youtube:abcdefg');
    assert.equal(content.postKey('https://www.tiktok.com/@me/video/123456789/?lang=en'), content.postKey('https://tiktok.com/@me/video/123456789'));
    assert.equal(content.postKey('https://www.instagram.com/reel/abcdef/'), content.postKey('https://instagram.com/p/abcdef'));
    const a = await campaign(), b = await campaign();
    const c = await ready(a, 'youtube'); await content.join(store, c.cr, b, false);
    const d = await ready(a, 'youtube'); await content.join(store, d.cr, b, false);
    const u = 'https://www.youtube.com/watch?v=dupvid1';
    const s = await submit(c, a, u);
    for (const [who, k, link] of [[c, a, 'https://youtu.be/dupvid1'], [c, b, u], [d, a, u + '&feature=share'], [d, b, 'https://m.youtube.com/watch?v=dupvid1']]) await refuse(submit(who, k, link), 409);
    await content.postAction(pool, s, 'reject', { code: 'requirements_not_met' });
    await refuse(submit(d, b, u), 409);
    const r = await Promise.allSettled([submit(c, b, 'https://youtu.be/racevid1'), submit(d, b, 'https://youtu.be/racevid1')]);
    assert.equal(r.filter(x => x.status === 'fulfilled').length, 1); assert.equal(r.find(x => x.status === 'rejected').reason.status, 409);
    assert.equal((await row("SELECT count(*)::int n FROM content_submissions WHERE post_key='youtube:racevid1'")).n, 1);
  });

  await t.test('content 14: post age, unsupported links, handle mismatch, post cap and closed campaigns are refused', async () => {
    const a = await campaign({ max_posts: '1' }), c = await ready(a);
    await refuse(submit(c, a, undefined, { posted_at: new Date(Date.now() - 49 * 3600000).toISOString() }), 400);
    await refuse(submit(c, a, undefined, { posted_at: new Date(Date.now() + 3600000).toISOString() }), 400);
    for (const bad of ['https://vm.tiktok.com/ZMabc/', 'https://example.com/@x/video/1234567', 'http://www.tiktok.com/@' + c.handle + '/video/1234567', 'https://www.tiktok.com/@someone_else/video/1234567'])
      await refuse(submit(c, a, bad), 400);
    const x = await ready(a, 'x');
    await refuse(submit(x, a, 'https://x.com/not_me/status/1234567'), 400);
    await submit(c, a);
    await refuse(submit(c, a), 409);
    const paused = await campaign(), p = await ready(paused);
    await content.campaignAction(pool, paused, 'pause'); await refuse(submit(p, paused), 409);
    const ended = await campaign(), e = await ready(ended);
    await content.campaignAction(pool, ended, 'end'); await refuse(submit(e, ended), 409);
    const later = await campaign({ starts_at: new Date(Date.now() + 2 * DAY).toISOString() }), l = await ready(null);
    await refuse(content.join(store, l.cr, later, false), 409);
    const draft = await campaign({}, false);
    await refuse(content.join(store, l.cr, draft, false), 404);
    await refuse(submit(l, draft), 404);
  });

  await t.test('content 15: a live campaign past its end refuses joins and posts, and is written as ended on the next write', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a), late = await ready(null);
    await pool.query("UPDATE content_campaigns SET starts_at=now()-interval '3 days',ends_at=now()-interval '1 minute' WHERE id=$1", [a]);
    await refuse(content.join(store, late.cr, a, false), 409);
    await refuse(submit(c, a), 409);
    assert.equal(content.effectiveStatus(await camp(a)), 'ended');
    await views(s, 10);
    const k = await camp(a);
    assert.equal(k.status, 'ended'); assert.ok(k.ended_at);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='campaign ended' AND target=$1", [String(a)]));
  });

  await t.test('content 16: creators cannot reach each other\'s posts, accounts or drafts; admin and CSRF guards hold', async () => {
    const a = await campaign(), A = await ready(a), B = await ready(a), s = await submit(A, a);
    const as = await session(A.r), bs = await session(B.r);
    assert.equal((await page(`/hub/campaign-posts/${s}`, as.cookie)).status, 200);
    assert.equal((await page(`/hub/campaign-posts/${s}`, bs.cookie)).status, 404);
    assert.equal((await call(`/hub/campaign-posts/${s}/views`, { csrf: bs.key, views: '10', proof_url: 'https://example.com/a.png' }, { Cookie: bs.cookie })).status, 404);
    assert.equal((await call(`/hub/campaigns/${a}/submit`, { csrf: bs.key, account_id: String(A.acct.id), url: url('tiktok', A.handle), posted_at: new Date().toISOString(), confirm: 'on' }, { Cookie: bs.cookie })).status, 400);
    assert.equal((await call(`/hub/accounts/${A.acct.id}/remove`, { csrf: bs.key }, { Cookie: bs.cookie })).status, 404);
    const draft = await campaign({}, false);
    assert.equal((await page(`/hub/campaigns/${draft}`, bs.cookie)).status, 404);
    assert.equal((await page(`/hub/campaigns/${a}`, bs.cookie)).status, 200);
    assert.equal((await page('/admin/campaigns', bs.cookie)).status, 302);
    assert.equal((await call('/admin/campaigns/save', { title: 'x' }, { Cookie: bs.cookie })).status, 401);
    assert.equal((await call(`/hub/campaigns/${a}/leave`, {}, { Cookie: bs.cookie })).status, 403);
    assert.equal((await call('/hub/accounts', { platform: 'tiktok', handle: 'nocsrf' }, { Cookie: bs.cookie })).status, 403);
    const admin = await adminLogin();
    assert.equal((await call('/admin/campaigns/save', { title: 'x' }, { Cookie: admin.cookie })).status, 403);
    for (const route of ['/admin/campaigns', `/admin/campaigns/${a}`, '/admin/campaigns/new', '/admin/campaign-review', `/admin/campaign-posts/${s}`, '/admin/accounts', `/admin/accounts/${A.acct.id}`, '/admin/connectors/integrations', '/admin/campaign-settings', '/hub/campaigns', '/hub/campaign-posts', '/hub/accounts']) {
      const res = await page(route, route.startsWith('/admin') ? admin.cookie : as.cookie);
      assert.equal(res.status, 200, route);
      const html = await res.text();
      assert.doesNotMatch(html, /style="|[–—]/, route);
      assert.doesNotMatch(html, /class="(tile|tiles)"/, route);
    }
  });

  await t.test('content 17: accounts that are not active block approval; activation needs the owner confirmation', async () => {
    const a = await campaign(), c = await ready(a, 'tiktok', false), s = await submit(c, a);
    await assert.rejects(approve(s), e => e.status === 409 && /Activate the account first/.test(e.publicMessage));
    await refuse(accounts.setStatus(pool, [c.acct.id], 'active'), 400);
    await accounts.setStatus(pool, [c.acct.id], 'active', { confirmed: true });
    await approve(s); await views(s, 1000);
    assert.ok((await connectors.work(pool, ['tiktok'], 100000)).some(w => String(w.submission_id) === String(s)));
    // Unpaid approved earnings block suspend; once paid out, suspend works.
    await assert.rejects(accounts.setStatus(pool, [c.acct.id], 'suspended'), e => e.status === 409 && /unpaid earnings/.test(e.publicMessage));
    await age(s); await payouts.saveDetails(store, c.cr, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); await payouts.payAll(pool, c.cr.id, 'TX-17');
    await accounts.setStatus(pool, [c.acct.id], 'suspended');
    const s2 = await submit(c, a).catch(e => e);
    assert.equal(s2.status, 400);
    // A suspended account earns nothing more: connectors stop reading it and no count accrues.
    const before = await earned(s), spent = Number((await camp(a)).spent_cents);
    assert.ok(!(await connectors.work(pool, ['tiktok'], 100000)).some(w => String(w.submission_id) === String(s)));
    const r = await content.recordSnapshot(pool, { submissionId: s, sourceKind: 'connector', connectorId: 'claude-mcp', externalId: 'c17-after-suspend', views: 5000, observedAt: new Date(), autoVerify: true });
    assert.deepEqual([r.result, r.reason], ['refused', 'account_not_active']);
    await views(s, 5000);
    assert.equal(await earned(s), before); assert.equal(Number((await camp(a)).spent_cents), spent);
    await invariant(a);
  });

  await t.test('content 18: creator snapshots need proof, one at a time, inside the window; uploads are typed, sized and private', async () => {
    await connectors.toggle(store, 'manual', true);
    const a = await campaign(), c = await ready(a), s = await submit(c, a), other = await ready(a);
    await refuse(content.reportViews(pool, c.cr, s, { views: '100' }), 400);
    await refuse(content.reportViews(pool, c.cr, s, { views: '100', proof_url: 'http://insecure.example/a.png' }), 400);
    await content.reportViews(pool, c.cr, s, { views: '100', proof_url: 'https://example.com/shot-1.png' });
    await refuse(content.reportViews(pool, c.cr, s, { views: '120', proof_url: 'https://example.com/shot-2.png' }), 409);
    const old = await submit(other, a);
    await pool.query("UPDATE content_submissions SET submitted_at=now()-interval '31 days' WHERE id=$1", [old]);
    await refuse(content.reportViews(pool, other.cr, old, { views: '100', proof_url: 'https://example.com/shot-3.png' }), 409);
    // Upload through HTTP: a real PNG header is stored, served only to its creator and the owner, with nosniff.
    env.UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-uploads-'));
    const u = await ready(a), us = await session(u.r), s3 = await submit(u, a);
    const form = (file, type = 'image/png') => { const fd = new FormData(); fd.set('csrf', us.key); fd.set('views', '250'); fd.set('screenshot', new Blob([file], { type }), 'shot.png'); return fd; };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from('test image body')]);
    const post = async body => { const r = await fetch(`${base}/hub/campaign-posts/${s3}/views`, { method: 'POST', body, redirect: 'manual', headers: { Cookie: us.cookie } }); await r.text(); return r; };
    assert.equal((await post(form(Buffer.from('not an image')))).status, 400);
    assert.equal((await post(form(Buffer.alloc(5 * 1024 * 1024 + 10, 1)))).status, 413);
    assert.equal((await post(form(png))).status, 303);
    const snap = await row("SELECT proof_url,reported_views FROM content_view_snapshots WHERE submission_id=$1 AND source_kind='creator'", [s3]);
    assert.match(snap.proof_url, /^\/uploads\/[a-f0-9]{40}\.png$/); assert.equal(Number(snap.reported_views), 250);
    const mine = await page(snap.proof_url, us.cookie);
    assert.equal(mine.status, 200); assert.equal(mine.headers.get('content-type'), 'image/png'); assert.equal(mine.headers.get('x-content-type-options'), 'nosniff');
    assert.equal((await page(snap.proof_url, (await session(other.r)).cookie)).status, 404);
    assert.equal((await page(snap.proof_url, (await adminLogin()).cookie)).status, 200);
  });

  await t.test('content 19: counted views use the highest verified count; drops, reused proof and jumps are flagged', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a);
    await approve(s); await views(s, 2000); assert.equal(await earned(s), 400);
    await views(s, 1500);
    assert.equal(await content.counted(pool, s), 2000); assert.equal(await earned(s), 400);
    const k = await row('SELECT flag_cause FROM content_submissions WHERE id=$1', [s]); assert.equal(k.flag_cause, 'view_drop');
    assert.equal((await row('SELECT heuristic FROM content_view_snapshots WHERE submission_id=$1 ORDER BY id DESC LIMIT 1', [s])).heuristic, 'view_drop');
    // Reused proof: the same screenshot link on another post.
    const d = await ready(a), s2 = await submit(d, a);
    await content.reportViews(pool, d.cr, s2, { views: '50', proof_url: 'https://example.com/shot-1.png' });
    assert.equal((await row('SELECT heuristic FROM content_view_snapshots WHERE submission_id=$1', [s2])).heuristic, 'proof_reused');
    // View jump: off while the multiple is unset, flags once it is set.
    const e = await ready(a), s3 = await submit(e, a);
    await approve(s3); await views(s3, 100); await views(s3, 100000);
    assert.equal((await row('SELECT flagged_at FROM content_submissions WHERE id=$1', [s3])).flagged_at, null);
    await content.saveSettings(pool, { view_jump_multiple: '3' });
    await views(s3, 400001);
    assert.equal((await row('SELECT flag_cause FROM content_submissions WHERE id=$1', [s3])).flag_cause, 'view_jump');
    await content.saveSettings(pool, {});
  });

  await t.test('content 20: reject needs a valid code and a note for other; ban clears pending posts in one campaign; flags block approval; all audited', async () => {
    const a = await campaign(), b = await campaign(), c = await ready(a);
    await content.join(store, c.cr, b, false);
    const p1 = await submit(c, a), p2 = await submit(c, a), p3 = await submit(c, b);
    await refuse(content.postAction(pool, p1, 'reject', { code: 'nope' }), 400);
    await refuse(content.postAction(pool, p1, 'reject', { code: 'other' }), 400);
    await content.postAction(pool, p1, 'ban', { code: 'policy_or_safety_issue', details: 'Test ban' });
    assert.deepEqual((await all('SELECT status FROM content_submissions WHERE id=ANY($1) ORDER BY id', [[p1, p2, p3]])).map(r => r.status), ['rejected', 'rejected', 'approved']);
    assert.equal((await row('SELECT status FROM content_campaign_members WHERE campaign_id=$1 AND creator_id=$2', [a, c.cr.id])).status, 'banned');
    await refuse(submit(c, a), 409);
    const d = await ready(b), s = await submit(d, b);
    await content.postAction(pool, s, 'flag', { note: 'Looks odd' });
    assert.ok((await row('SELECT flagged_at FROM content_submissions WHERE id=$1', [s])).flagged_at);
    for (const action of ['campaign post ban policy_or_safety_issue', 'campaign post flag']) assert.ok(await row('SELECT 1 FROM admin_audit WHERE action=$1', [action]), action);
    await content.postAction(pool, s, 'reject', { code: 'other', details: 'Not on brief' });
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='campaign post reject other' AND target=$1", [`post:${s}`]));
  });

  await t.test('content 21: found posts, removal, bans, YouTube handles, start times and anonymous uploads', async () => {
    // A post a connector found on one creator's account cannot be submitted by another (no handle in the link).
    const k = await campaign(), A = await ready(k, 'youtube'), B = await ready(k, 'youtube'), u = url('youtube');
    await accounts.record(store, 'claude-mcp', { account_id: A.acct.id, posts: [{ external_id: 'c21-found', post_url: u, views: 10, observed_at: new Date().toISOString() }] });
    await assert.rejects(submit(B, k, u), e => e.status === 409 && /found on another account/.test(e.publicMessage));
    const sa = await submit(A, k, u);
    // An account a post uses cannot be removed, and the Remove button is gone.
    await assert.rejects(content.removeAccount(pool, A.cr, A.acct.id), e => e.status === 409);
    assert.equal((await row('SELECT removed_at FROM content_accounts WHERE id=$1', [A.acct.id])).removed_at, null);
    assert.doesNotMatch(await (await page('/hub/settings', (await session(A.r)).cookie)).text(), new RegExp(`/hub/accounts/${A.acct.id}/remove`));
    assert.ok(sa);
    // YouTube handles may hold hyphens; other platforms keep the narrower rule.
    const y = await f.make();
    await content.declareAccount(store, y.creator, { platform: 'youtube', handle: '@maya-reid' });
    await refuse(content.declareAccount(store, y.creator, { platform: 'tiktok', handle: 'maya-reid' }), 400);
    // An account-wide ban is lifted by unban: the creator stamp clears and every membership it touched comes back.
    await content.saveSettings(pool, { ban_scope: 'all' });
    const a1 = await campaign(), a2 = await campaign(), c = await ready(a1);
    await content.join(store, c.cr, a2, false);
    const p1 = await submit(c, a1);
    await content.postAction(pool, p1, 'ban', { code: 'policy_or_safety_issue', details: 'Test ban' });
    assert.ok((await row('SELECT content_banned_at FROM creators WHERE id=$1', [c.cr.id])).content_banned_at);
    const m = await row('SELECT id FROM content_campaign_members WHERE campaign_id=$1 AND creator_id=$2', [a1, c.cr.id]);
    await content.memberAction(pool, a1, m.id, 'unban');
    assert.equal((await row('SELECT content_banned_at FROM creators WHERE id=$1', [c.cr.id])).content_banned_at, null);
    assert.deepEqual((await all('SELECT status FROM content_campaign_members WHERE creator_id=$1 AND campaign_id=ANY($2) ORDER BY campaign_id', [c.cr.id, [a1, a2]])).map(r => r.status), ['joined', 'joined']);
    assert.ok(await submit(c, a2));
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='creator content ban lifted' AND target=$1", [`creator:${c.cr.id}`]));
    await content.saveSettings(pool, {});
    // A member of a campaign whose start moved into the future cannot submit to it.
    const later = await campaign(), l = await ready(later);
    await pool.query("UPDATE content_campaigns SET starts_at=now()+interval '1 day' WHERE id=$1", [later]);
    await refuse(submit(l, later), 409);
    // An anonymous multipart post is cut off at the normal 20,000-byte limit.
    const big = new FormData(); big.set('views', '1'); big.set('screenshot', new Blob([Buffer.alloc(30000, 1)], { type: 'image/png' }), 's.png');
    const res = await fetch(`${base}/hub/campaign-posts/${sa}/views`, { method: 'POST', body: big, redirect: 'manual' }); await res.text();
    assert.equal(res.status, 413);
  });

  await t.test('content 22: a content clawback nets through requestPayout and markPaid, and settles back into the budget', async () => {
    const a = await campaign(), c = await ready(a), cid = c.cr.id;
    await payouts.saveDetails(store, c.cr, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' });
    const s = await submit(c, a); await approve(s); await views(s, 1000); await age(s);
    await payouts.payAll(pool, cid, 'TX-22a');
    await content.postAction(pool, s, 'reject', { code: 'requirements_not_met' });
    const s2 = await submit(c, a); await approve(s2); await views(s2, 3000); await age(s2);
    const spent = Number((await camp(a)).spent_cents);
    const req = await payouts.requestPayout(pool, cid);
    assert.equal(Number(req.amount_cents), 600 - 200);
    const claw = await row("SELECT id,payout_request_id FROM content_earnings WHERE submission_id=$1 AND status='clawback_owed'", [s]);
    assert.equal(String(claw.payout_request_id), String(req.id));
    await payouts.markPaid(pool, req.id, 'TX-22b');
    assert.ok((await row('SELECT settled_at FROM content_earnings WHERE id=$1', [claw.id])).settled_at);
    assert.equal((await row('SELECT status FROM content_earnings WHERE submission_id=$1', [s2])).status, 'paid');
    assert.equal(Number((await camp(a)).spent_cents), spent - 200);
    await invariant(a);
  });

  await t.test('content 23: voiding a wrong verified count trims unpaid lines, then claws back paid excess', async () => {
    const a = await campaign(), c = await ready(a), s = await submit(c, a);
    await approve(s); await views(s, 1000);
    await views(s, 10000); assert.equal(await earned(s), 2000);
    const wrong = await row('SELECT id FROM content_view_snapshots WHERE submission_id=$1 AND verified_views=10000', [s]);
    await refuse(content.snapshotAction(pool, wrong.id, 'void', {}), 400);
    await content.snapshotAction(pool, wrong.id, 'void', { note: 'Typed one zero too many' });
    assert.equal(await content.counted(pool, s), 1000); assert.equal(await earned(s), 200);
    assert.equal(Number((await camp(a)).spent_cents), 200);
    assert.ok(await row("SELECT 1 FROM admin_audit WHERE action='snapshot void' AND target=$1", [`snapshot:${wrong.id} post:${s}`]));
    await invariant(a);
    // Paid, then voided: the paid excess is owed back.
    await views(s, 3000); await age(s); await payouts.saveDetails(store, c.cr, { account_name: 'Test Name', bsb: '062000', account_number: '12345678' }); await payouts.payAll(pool, c.cr.id, 'TX-23');
    const paidSnap = await row('SELECT id FROM content_view_snapshots WHERE submission_id=$1 AND verified_views=3000', [s]);
    await content.snapshotAction(pool, paidSnap.id, 'void', { note: 'Counted the wrong post' });
    assert.equal(Number((await row("SELECT amount FROM content_earnings WHERE submission_id=$1 AND status='clawback_owed'", [s])).amount), -400);
    await invariant(a);
    await refuse(content.snapshotAction(pool, paidSnap.id, 'void', { note: 'again' }), 409);
  });

  await t.test('content terms stay locked until the owner approves them, and the console builder needs every number to launch', async () => {
    await content.approveTerms(pool, false);
    const a = await campaign(), c = await f.make();
    await refuse(content.acceptTerms(pool, c.creator, content.terms().version), 409);
    await content.approveTerms(pool, true);
    await content.acceptTerms(pool, c.creator, content.terms().version);
    const draft = await campaign({ budget: '', rate: '' }, false);
    await assert.rejects(content.campaignAction(pool, draft, 'launch'), e => e.status === 400 && /Budget, Rate/.test(e.publicMessage));
    const admin = await adminLogin();
    const html = await (await page(`/admin/campaigns/${draft}`, admin.cookie)).text();
    assert.match(html, /Missing<\/p><ul class="plain"><li>Budget<\/li><li>Rate<\/li>/); assert.match(html, /name="budget" inputmode="decimal" value=""/);
    assert.ok(a);
    // A ban from the console needs the confirm box ticked, on both ban routes; nothing changes without it.
    assert.equal((await call(`/admin/campaign-posts/999999/ban`, { csrf: admin.key, code: 'policy_or_safety_issue' }, { Cookie: admin.cookie })).status, 400);
    assert.equal((await call(`/admin/campaigns/${a}/members/999999/ban`, { csrf: admin.key }, { Cookie: admin.cookie })).status, 400);
  });
};
