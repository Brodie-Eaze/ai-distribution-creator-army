const { test } = require('node:test'), assert = require('node:assert/strict'), crypto = require('node:crypto'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), { Pool } = require('pg');
const { createServer } = require('../backend/server'), { Store } = require('../backend/lib/store'), { cleanApplication } = require('../backend/lib/input');
const plans = require('../backend/lib/plans'), platform = require('../backend/lib/platform'), creatorSession = require('./creator-session');

// What the reviewer sees is what the creator copies, the decision email really goes or says it did not, and a held back applicant can retry safely.
// Made-up people and a fake email provider. Draft rows are written straight to the database, so nothing here uploads a file.
test('draft decisions and application retries', { skip: process.env.TEST_DATABASE_URL ? false : 'Set TEST_DATABASE_URL' }, async t => {
  const schema = 'decide_' + crypto.randomBytes(6).toString('hex'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'decide-')), control = new Pool({ connectionString: process.env.TEST_DATABASE_URL }); await control.query(`CREATE SCHEMA ${schema}`);
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL, options: `-c search_path=${schema}` }), env = { DATABASE_URL: 'postgresql://localhost/creator', DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-key-'.repeat(4), ADMIN_PASSWORD: 'test-password', PUBLIC_URL: 'http://localhost', UPLOADS_DIR: dir };
  const server = await createServer({ pool, env, log: () => {} }); await new Promise(r => server.listen(0, '127.0.0.1', r)); await server.system.initial;
  t.after(async () => { await new Promise(r => server.close(r)); await pool.end(); await control.query(`DROP SCHEMA ${schema} CASCADE`); await control.end(); fs.rmSync(dir, { recursive: true, force: true }); });
  const system = server.system, base = `http://127.0.0.1:${server.address().port}`, store = new Store(pool, system.privacy), one = async (q, v) => (await pool.query(q, v)).rows[0];
  const signed = c => decodeURIComponent(c.slice(c.indexOf('=') + 1)), text = h => h.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const get = async (u, who) => (await fetch(base + u, { headers: { Cookie: who.cookie } })).text(), post = (u, who, body = {}) => fetch(base + u, { method: 'POST', redirect: 'manual', headers: { Cookie: who.cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ csrf: who.key, ...body }) });
  const lc = (await fetch(base + '/admin')).headers.getSetCookie()[0].split(';')[0], inR = await post('/admin/login', { cookie: lc, key: system.privacy.csrf(signed(lc)) }, { password: 'test-password' }), ac = inR.headers.getSetCookie().find(c => c.startsWith('ca_admin=')).split(';')[0], owner = { cookie: ac, key: system.privacy.csrf(signed(ac)) };
  const person = name => ({ first_name: name, last_name: 'Creator', email: `${name}@example.test`, phone: '0400123456', consent: true, platforms: [{ name: 'Instagram', link: 'https://instagram.com/x', audience: '1k to 10k' }] });
  const r = await store.approve((await store.apply(cleanApplication(person('alpha')), 'test-ip')).id), id = r.creator.id; await pool.query('UPDATE creators SET agreement_accepted_at=now(),quiz_passed_at=now() WHERE id=$1', [id]);
  const ck = await creatorSession(pool, env, r.dashboard), a = { cookie: ck, key: system.privacy.csrf(signed(ck)) };
  const draft = async caption => { const i = (await one("INSERT INTO plan_items(creator_id,title,brief,platform,sent_at) VALUES($1,'Reel','Brief','tiktok',now()) RETURNING id", [id])).id; return { item: i, id: (await one("INSERT INTO plan_drafts(plan_item_id,creator_id,file,media_kind,caption,version) VALUES($1,$2,$3,'video',$4,1) RETURNING id", [i, id, crypto.randomBytes(20).toString('hex') + '.mp4', caption])).id }; };
  // Read from the page as sent, where a quote inside an attribute is escaped, then decoded the way a browser does.
  const pick = (h, re) => { const m = re.exec(h); return m ? text(m[1]) : undefined; }, shown = h => pick(h, /id="dr-final">([^<]*)<\/p>/), sent = h => pick(h, /id="dr-sent">([^<]*)<\/p>/), copied = h => pick(h, /data-copy="([^"]*)">Copy caption</);

  await t.test('review, approval and copy show one caption; the submitted words are kept', async () => {
    for (const [caption, added] of [['Four slides', true], ['Ends with it #ad', true], ['Line one\n\nLine <b>two</b> & "three"', true], ['#ad Already there', false], ['Paid partnership with AI Distribution. Hi', false], ['#AD shouting', false], ['#adventure time', true]]) {
      const d = await draft(caption), want = (added ? '#ad ' : '') + caption, waiting = await get('/admin/drafts/' + d.id, owner);
      assert.match(waiting, /Caption the creator gets if approved/); assert.ok(shown(waiting).startsWith(want + '\n\nhttp://localhost/c/'), caption); assert.equal(sent(waiting), added ? caption : undefined, 'their own words show whenever they differ');
      assert.equal(copied(await get('/hub/plan/' + d.item, a)), undefined, 'nothing to copy before a decision');
      assert.equal((await post(`/admin/drafts/${d.id}/approve`, owner)).status, 303);
      const after = await get('/admin/drafts/' + d.id, owner), theirs = await get('/hub/plan/' + d.item, a);
      assert.ok(copied(theirs).startsWith(want + '\n\nhttp://localhost/c/alpha-creator?utm_source=tiktok'), 'the copy button holds the full caption and link'); assert.equal(copied(theirs), shown(waiting), 'the creator copies exactly what was reviewed'); assert.equal(pick(theirs, /<h2>Caption<\/h2><p class="dr-tx">([^<]*)<\/p>/), want, 'and sees the same words'); assert.equal(shown(after), shown(waiting)); assert.match(after, /Caption the creator gets</);
      assert.equal((await one('SELECT caption FROM plan_drafts WHERE id=$1', [d.id])).caption, caption, 'saved words unchanged');
    }
    const c = await draft('Needs work'); await post(`/admin/drafts/${c.id}/changes`, owner, { reason: 'Brighter' }); const h = await get('/admin/drafts/' + c.id, owner); assert.equal(shown(h), undefined); assert.match(h, /<h2>Caption<\/h2><p class="dr-tx">Needs work/);
  });

  await t.test('approving several: only what was ticked, only with Content edit, and whatever could not be approved is named', async () => {
    const said = r => decodeURIComponent(/ca_said=([^;]+)/.exec(r.headers.get('set-cookie') || '')?.[1] || ''), state = async d => (await one('SELECT status FROM plan_drafts WHERE id=$1', [d.id])).status;
    const tick = (...d) => Object.fromEntries(d.map(x => ['id_' + (x.id || x), 'on'])), go = (who, body) => post('/admin/drafts/approve', who, body);
    const d = []; for (const n of ['one', 'two', 'three', 'four', 'five']) { const x = await draft('Bulk ' + n); await pool.query('UPDATE plan_items SET title=$2 WHERE id=$1', [x.item, 'Bulk ' + n]); d.push(x); }
    const all = async () => Promise.all(d.map(state)), waiting = d.map(() => 'pending');
    // Nothing ticked, too many, a tick that is not a draft number: refused, nothing changes.
    for (const body of [{}, { ids: d[0].id }, { ['id_' + d[0].id]: 'off' }, { 'id_1;drop': 'on' }, tick(...Array.from({ length: 25 }, (_, n) => 900000 + n), d[0])]) assert.equal((await go(owner, body)).status, 400);
    assert.deepEqual(await all(), waiting);
    // People: no Content, Content to look at only, a creator, nobody, and a form without its key.
    const team = require('../backend/lib/team'), staff = async (name, on) => { const perms = { areas: Object.fromEntries(team.AREAS.map(([k]) => [k, on[k] || { v: false, e: false }])), rec: false };
      const s = team.sessionCookie(system, (await one("INSERT INTO staff(email_enc,email_hmac,role,perms,status) SELECT $1,$2,'custom',$3,'active' RETURNING id", [system.privacy.encrypt(name, 'staff.email'), system.privacy.email(name), JSON.stringify(perms)])).id); return { cookie: 'ca_staff=' + encodeURIComponent(s), key: system.privacy.csrf(s) }; };
    const none = await staff('none@example.test', { creators: { v: true, e: true } }), look = await staff('look@example.test', { content: { v: true, e: false } }), edit = await staff('edit@example.test', { content: { v: true, e: true } });
    for (const who of [none, look]) assert.equal((await go(who, tick(d[0]))).status, 403);
    for (const who of [a, { cookie: '', key: 'x' }, { ...edit, key: 'wrong' }]) { const res = await go(who, tick(d[0])); assert.ok([303, 401, 403].includes(res.status), String(res.status)); assert.equal(said(res), ''); }
    assert.deepEqual(await all(), waiting, 'nobody without Content edit changed anything');
    assert.doesNotMatch(await get('/admin/drafts', look), /Approve selected/); assert.match(await get('/admin/drafts', edit), /Approve selected/);
    // The page was open a while: one was declined, one removed, one never existed. The rest still go, and the one not ticked waits.
    await post(`/admin/drafts/${d[1].id}/decline`, owner, { reason: 'Too dark' }); await pool.query('UPDATE plan_items SET removed_at=now() WHERE id=$1', [d[2].item]);
    const res = await go(edit, tick(d[0], d[1], d[2], d[3], 987654)), line = said(res);
    assert.equal(res.status, 303); assert.match(line, /^2 approved\. 3 not approved: /); for (const w of ['Bulk two was already decided', 'Bulk three was removed from the plan', 'One draft is gone']) assert.ok(line.includes(w), line);
    assert.deepEqual(await all(), ['approved', 'declined', 'pending', 'approved', 'pending']);
    assert.equal((await one('SELECT reviewed_by FROM plan_drafts WHERE id=$1', [d[0].id])).reviewed_by, (await one('SELECT reviewed_by FROM plan_drafts WHERE id=$1', [d[3].id])).reviewed_by);
    // Two reviewers press at once: one decision, and the other is told.
    const both = (await Promise.all([go(owner, tick(d[4])), go(edit, tick(d[4]))])).map(said).sort(); assert.match(both[0], /^0 approved\. 1 not approved: Bulk five was already decided/); assert.match(both[1], /^1 approved\.$/);
    // One at a time: the next waiting draft opens, and the list when there is none.
    const n1 = await draft('Next one'), n2 = await draft('Next two');
    assert.equal((await post(`/admin/drafts/${n1.id}/approve`, owner)).headers.get('location'), '/admin/drafts/' + n2.id);
    while (true) { const left = await one("SELECT d.id FROM plan_drafts d JOIN plan_items i ON i.id=d.plan_item_id WHERE d.status='pending' AND i.removed_at IS NULL AND d.id<>$1 LIMIT 1", [n2.id]); if (!left) break; await go(owner, tick(left)); }
    assert.equal((await post(`/admin/drafts/${n2.id}/approve`, owner)).headers.get('location'), '/admin/drafts');
  });

  await t.test('the decision email: sent once, retried, and a failure is shown to the team', async () => {
    await pool.query("UPDATE messages SET status='sent' WHERE status='queued'");
    const out = [], next = []; const fake = { email: { send: async m => { const e = next.shift(); if (e) throw Object.assign(new Error('fake provider'), e); out.push(m); return { ref: 'fake-' + out.length }; } } };
    const drain = () => platform.outbox.drain(system, fake), page = d => get('/admin/drafts/' + d.id, owner), decide = async (how, reason) => { const d = await draft('Words'); assert.equal((await post(`/admin/drafts/${d.id}/${how}`, owner, reason ? { reason } : {})).status, 303); return d; }, due = () => pool.query("UPDATE messages SET send_after=now() WHERE status='queued'");
    for (const [how, reason, subject] of [['approve', '', 'Your draft is approved'], ['changes', 'Brighter please', 'Your draft needs a change'], ['decline', 'Not for us', 'We are not going ahead with a draft']]) {
      const d = await decide(how, reason); assert.match(await page(d), /waiting to send/); await drain(); await drain();
      const m = out.splice(0); assert.equal(m.length, 1, 'one email'); assert.equal(m[0].to, 'alpha@example.test'); assert.equal(m[0].subject, subject); if (reason) assert.ok(m[0].body.includes(reason)); assert.ok(m[0].body.includes('/hub/plan/' + d.item)); assert.match(await page(d), /Email sent, delivery not confirmed/);
      assert.equal((await post(`/admin/drafts/${d.id}/approve`, owner)).status, 409, 'a second decision is refused'); await drain(); assert.equal(out.length, 0, 'and sends nothing');
    }
    const slow = await decide('approve'); next.push({ retryable: true }); await drain(); assert.equal(out.length, 0); assert.match(await page(slow), /waiting to send/); await drain(); assert.equal(out.length, 0, 'it waits its turn'); await due(); await drain(); assert.equal(out.splice(0).length, 1); assert.match(await page(slow), /Email sent, delivery not confirmed/);
    const down = await decide('approve'); for (let i = 0; i < 6; i++) { next.push({ retryable: true }); await due(); await drain(); } next.length = 0; assert.equal((await one('SELECT status FROM messages WHERE idempotency_key=$1', ['creator.draft_approved:' + down.id])).status, 'failed'); out.length = 0;
    const bad = await decide('approve'); next.push({ suppress: 'bounced' }); await drain(); const cut = await decide('approve'); next.push({}); await drain();
    for (const d of [down, bad, cut]) { assert.match(await page(d), /The email did not reach the creator/); assert.match(await get('/hub/plan/' + d.item, a), /Copy caption/, 'the decision still shows on the plan'); }
    const late = await decide('approve'); await drain(); out.length = 0; await pool.query("UPDATE messages SET provider_status='bounced' WHERE idempotency_key=$1", ['creator.draft_approved:' + late.id]); assert.match(await page(late), /did not reach/);
  });

  await t.test('an email is promised only while a provider is connected', async () => {
    const d = await draft('Waiting'), off = await get('/hub/plan/' + d.item, a); assert.match(off, /Their decision will show on your plan\./); assert.doesNotMatch(off, /send an email|email you/i);
    system.mailSenders = { email: { send: async () => ({ ref: 'fake' }) } }; const on = await get('/hub/plan/' + d.item, a); delete system.mailSenders; assert.equal(on.match(/Their decision will show on your plan\. We also send an email\./g).length, 2, 'on the plan and on the sent screen');
  });

  await t.test('the plan email: no provider, unsubscribed, bounced, failed; the plan shows the piece every time', async () => {
    const b = await store.approve((await store.apply(cleanApplication(person('bravo')), 'test-ip')).id), bid = b.creator.id, bck = await creatorSession(pool, env, b.dashboard), bravo = { cookie: bck, key: system.privacy.csrf(signed(bck)) };
    const EMPTY = /Nothing on your plan yet\. New pieces will show here\./, ALSO = /show here\. We also send an email\./, out = [], calls = [], next = [], fake = { email: { send: async m => { const e = next.shift(); if (e) throw Object.assign(new Error('fake provider'), e); out.push(m); return { ref: 'fake' }; } } };
    system.fetch = async (...x) => { calls.push(x); throw new Error('nothing may leave the machine'); };
    let h = await get('/hub/plan', bravo); assert.match(h, EMPTY); assert.doesNotMatch(h, /send an email|email you/i); h = await get('/hub/kit', bravo); assert.match(h, /It will show here when it is ready\./); assert.doesNotMatch(h, /send an email|email you/i);
    for (const u of ['/hub/agreement', '/hub/start?step=agreement']) { h = await get(u, bravo); assert.match(h, /not available yet/); assert.doesNotMatch(h, /send an email|email you/i, u); }
    system.mailSenders = fake; for (const [u, re] of [['/hub/plan', ALSO], ['/hub/kit', /when it is ready\. We also send an email\./], ['/hub/agreement', /when it is\. We also send an email\./], ['/hub/start?step=agreement', /when it is\. We also send an email\./]]) assert.match(await get(u, bravo), re, u); delete system.mailSenders;
    const give = async title => { assert.equal((await post(`/admin/creators/${bid}/plan/add`, owner, { title, brief: 'B', platform: 'tiktok' })).status, 303); assert.equal((await post(`/admin/creators/${bid}/plan/send`, owner)).status, 303); assert.match(await get('/hub/plan', bravo), new RegExp(title)); }, tab = () => get(`/admin/creators/${bid}?tab=plan`, owner), due = () => pool.query("UPDATE messages SET send_after=now() WHERE status='queued'");
    await pool.query("UPDATE messages SET status='sent' WHERE status='queued'");
    const real = () => require('../backend/engine/messaging/adapters').adapters(system), last = () => one("SELECT id,status,provider_status,idempotency_key k FROM messages WHERE creator_id=$1 AND idempotency_key LIKE 'creator.plan_ready:%' ORDER BY id DESC LIMIT 1", [bid]);
    // No provider: the scheduler's own sender is the log adapter. The email waits, and goes out once when a provider is connected.
    await give('Held'); const d = await draft('No provider'); await post(`/admin/drafts/${d.id}/approve`, owner); for (let i = 0; i < 3; i++) await platform.outbox.drain(system, await real());
    assert.equal((await last()).status, 'queued'); assert.match(await tab(), /waiting to send/); assert.match(await get('/admin/drafts/' + d.id, owner), /waiting to send/); assert.equal(calls.length, 0);
    await Promise.all([platform.outbox.drain(system, fake), platform.outbox.drain(system, fake)]); await platform.outbox.drain(system, fake); assert.deepEqual(out.splice(0).map(m => m.subject).sort(), ['Your content plan is ready', 'Your draft is approved'], 'connected: each waiting email goes once');
    // A row an older release already logged is called out, and can be sent once.
    await pool.query("UPDATE messages SET provider_status='logged' WHERE id=$1", [(await last()).id]); assert.match(await tab(), /No email went out, because email was not connected\.[\s\S]*Send the email again/); assert.doesNotMatch(await tab(), /Email sent/);
    assert.deepEqual((await Promise.all([1, 2].map(() => post(`/admin/creators/${bid}/plan/email`, owner)))).map(x => x.status).sort(), [303, 409], 'two presses queue it once'); await platform.outbox.drain(system, fake); assert.equal(out.splice(0).length, 1);
    await give('Plain'); await platform.outbox.drain(system, fake); const m = out.splice(0); assert.equal(m.length, 1); await pool.query('UPDATE messages SET delivered_at=now() WHERE id=$1', [(await last()).id]); assert.match(await tab(), /Email delivered to the creator/); await pool.query('UPDATE messages SET delivered_at=NULL WHERE id=$1', [(await last()).id]); assert.deepEqual([m[0].to, m[0].subject], ['bravo@example.test', 'Your content plan is ready']); assert.match(m[0].body, /\/hub\/plan/); assert.match(await tab(), /Email sent, delivery not confirmed/); assert.equal((await post(`/admin/creators/${bid}/plan/send`, owner)).status, 409, 'nothing new, no second email');
    await pool.query("INSERT INTO suppressions(channel,to_hmac,reason) VALUES('email',$1,'unsubscribed')", [system.privacy.email('bravo@example.test')]); await give('Unsubscribed'); await platform.outbox.drain(system, fake); assert.equal(out.splice(0).length, 1, 'an account email ignores a marketing unsubscribe');
    await give('Bounced'); next.push({ suppress: 'bounced' }); await platform.outbox.drain(system, fake); assert.match(await tab(), /The email did not reach the creator\./);
    assert.doesNotMatch(await tab(), /Send the email again/); assert.equal((await post(`/admin/creators/${bid}/plan/email`, owner)).status, 409); await pool.query('DELETE FROM suppressions');
    await give('Down'); for (let i = 0; i < 6; i++) { next.push({ retryable: true }); await due(); await platform.outbox.drain(system, fake); } assert.equal(out.length, 0); assert.match(await tab(), /The email did not reach the creator\.[\s\S]*Send the email again/);
    for (const [reason, code] of [['complained', 409], ['owner', 409], ['unsubscribed', 303]]) { await pool.query("INSERT INTO suppressions(channel,to_hmac,reason) VALUES('email',$1,$2)", [system.privacy.email('bravo@example.test'), reason]); assert.equal((await post(`/admin/creators/${bid}/plan/email`, owner)).status, code, reason); await pool.query('DELETE FROM suppressions'); }
    await platform.outbox.drain(system, fake); assert.equal(out.splice(0).length, 1, 'sent again after it failed');
    await pool.query("UPDATE creators SET status='inactive' WHERE id=$1", [bid]); await post(`/admin/creators/${bid}/plan/add`, owner, { title: 'Inactive', brief: 'B', platform: 'tiktok' }); assert.equal((await post(`/admin/creators/${bid}/plan/send`, owner)).status, 409, 'an inactive creator is sent nothing'); delete system.fetch;
  });

  await t.test('the provider takes it but its answer is lost: tried again, and the doubt is shown, never hidden', async () => {
    await pool.query("UPDATE messages SET status='cancelled' WHERE status='queued'"); const { postmark } = require('../backend/engine/messaging/adapters'), took = []; let lose = 'late';
    system.fetch = async (u, o) => { assert.equal(u, 'https://api.postmarkapp.com/email'); if (lose === 'never left') throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } }); took.push(JSON.parse(o.body)); if (lose === 'late') throw Object.assign(new Error('timeout'), { name: 'TimeoutError' }); if (lose === '500') return new Response('', { status: 500 }); return new Response(JSON.stringify({ MessageID: 'm' + took.length }), { status: 200 }); };
    const pm = { email: postmark(system, { server_token: 'fake', from_address: 'a@example.test', marketing_stream: 'm' }) }, go = () => platform.outbox.drain(system, pm), due = () => pool.query("UPDATE messages SET send_after=now() WHERE status='queued'"), page = d => get('/admin/drafts/' + d.id, owner), approve = async () => { const d = await draft('Words'); await post(`/admin/drafts/${d.id}/approve`, owner); return d; };
    for (const how of ['late', '500']) { lose = how; took.length = 0; const d = await approve(); await go(); assert.match(await page(d), /may already have this email\. It is tried again and could arrive twice/); lose = ''; await due(); await go(); await due(); await go();
      assert.equal(took.length, 2, 'this provider really took two copies'); assert.equal(took[0].Metadata.key, took[1].Metadata.key, 'under one key it does not act on'); assert.match(await page(d), /Email sent\. The provider did not answer an earlier try, so it may arrive twice/); }
    lose = 'never left'; took.length = 0; const sure = await approve(); await go(); assert.match(await page(sure), /waiting to send/); assert.doesNotMatch(await page(sure), /twice/, 'no doubt when it never left'); lose = ''; await due(); await go(); assert.equal(took.length, 1); assert.match(await page(sure), /Email sent, delivery not confirmed/);
    lose = 'late'; const dead = await approve(); for (let i = 0; i < 6; i++) { await due(); await go(); } assert.match(await page(dead), /The creator may or may not have this email\.[\s\S]*Send the email again/); lose = ''; assert.equal((await post(`/admin/drafts/${dead.id}/email`, owner)).status, 303); await go(); assert.match(await page(dead), /may arrive twice/, 'the doubt stays after sending again');
    const crash = await approve(); await pool.query("UPDATE messages SET status='sending',locked_at=now()-interval '9 minutes',attempts=1 WHERE idempotency_key=$1", ['creator.draft_approved:' + crash.id]); await go(); await due(); await go(); assert.match(await page(crash), /may arrive twice/, 'a server that stopped mid send is also unsure');
    // The interview invitation is sent while the team waits, so its answer must carry the same doubt.
    const ap = (await store.apply(cleanApplication(person('delta')), 'test-ip')).id; await pool.query("INSERT INTO platform_settings(key,value) VALUES('interview_url','https://cal.example.test/x') ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value"); system.mailSenders = pm; lose = 'late';
    assert.match(await require('../backend/lib/mail').interview(system, String(ap), { sends: 0 }), /they may already have the invitation\. It is tried again on its own and could arrive twice\./);
    assert.match(await require('../backend/lib/mail').interview(system, String(ap), { sends: 0 }), /not sent again/, 'a second press on the same page queues nothing'); delete system.mailSenders; delete system.fetch;
  });

  await t.test('links and blocks are checked again at each try', async () => {
    await pool.query("UPDATE messages SET status='cancelled' WHERE status='queued'"); await pool.query('DELETE FROM suppressions'); const mail = require('../backend/lib/mail'), out = [], next = [], fake = { email: { send: async m => { if (next.shift()) throw Object.assign(new Error('x'), { retryable: true }); out.push(m); return {}; } } }, due = () => pool.query("UPDATE messages SET send_after=now() WHERE status='queued'"), state = async k => (await rowsOf(k)).map(x => x.status), rowsOf = async k => (await pool.query('SELECT status,last_error FROM messages WHERE idempotency_key LIKE $1 ORDER BY id', [k + '%'])).rows;
    next.push(1); await mail.signin(system, await store.signinLink(id)); await platform.outbox.drain(system, fake); await due(); await platform.outbox.drain(system, fake, new Date(Date.now() + 31 * 60000)); assert.equal(out.length, 0, 'an expired sign-in link is not sent'); assert.equal((await rowsOf('creator.signin:')).at(-1).last_error, 'Stale, not sent');
    await mail.signin(system, await store.signinLink(id)); const l = await store.signinLink(id); await mail.signin(system, l); await platform.outbox.drain(system, fake); assert.equal(out.length, 1, 'only the newest link goes'); assert.ok(out[0].body.includes(l.signin)); assert.deepEqual((await state('creator.signin:')).slice(-2), ['cancelled', 'sent']);
    out.length = 0; next.push(1); const app = (await store.apply(cleanApplication(person('carol')), 'test-ip')).id; await mail.applied(system, app, person('carol')); await platform.outbox.drain(system, fake); await platform.outbox.optOut(system, { channel: 'email', to: 'carol@example.test', reason: 'complained' }); await due(); await platform.outbox.drain(system, fake); assert.equal(out.length, 0); assert.deepEqual(await state('creator.applied:app:' + app), ['suppressed'], 'blocked between tries');
  });

  await t.test('held back: an exact retry time, and retries at once or later never make a second application', async () => {
    const send = async () => { const x = await fetch(base + '/api/apply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(person('racer')) }); return { status: x.status, wait: Number(x.headers.get('retry-after')) }; };
    const count = async () => Number((await one('SELECT count(*)::int n FROM applications WHERE email_hmac=$1', [system.privacy.email('racer@example.test')])).n), before = Number((await one("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.applied:%'")).n);
    const all = await Promise.all(Array.from({ length: 12 }, send)); assert.equal(all.filter(x => x.status === 200).length, 5, 'five pass, as before'); const held = all.filter(x => x.status === 429); assert.equal(held.length, 7); for (const h of held) assert.ok(h.wait > 590 && h.wait <= 600, String(h.wait)); assert.equal(await count(), 1);
    const last = await send(); assert.equal(last.status, 429); const real = Date.now, shift = ms => { const at = real() + ms; Date.now = () => at; };
    try { shift(last.wait * 1000 - 2000); const early = await send(); assert.equal(early.status, 429, 'two seconds early is refused'); assert.ok(early.wait >= 1 && early.wait <= 3); shift(last.wait * 1000 + early.wait * 1000); assert.deepEqual((await Promise.all([send(), send()])).map(x => x.status), [200, 200], 'let in at the promised time'); } finally { Date.now = real; }
    assert.equal(await count(), 1, 'still one application'); assert.equal(Number((await one("SELECT count(*)::int n FROM messages WHERE idempotency_key LIKE 'creator.applied:%'")).n), before + 1, 'and one receipt');
  });
});
