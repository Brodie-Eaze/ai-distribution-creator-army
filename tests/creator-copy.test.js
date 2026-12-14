const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { skip, setup } = require('./html-fixtures');
const hub = require('../backend/lib/hub');
const onboarding = require('../backend/lib/onboarding');
const agreement = require('../backend/lib/agreement');
const T = require('../backend/lib/mail-templates');

// Creator copy and the setup model (journey audit 14 Dec 2026). Creators never see "seat" or "sale", a price, the commission rate or a dash,
// and every number in the copy comes from the value that decides it: the rules check pass mark, the click window, the step order.
const BANNED = /\b(seats?|sales?)\b/i, PRICE = /\$\s?6,?997|699700|6,997/, RATE = /\b\d+(\.\d+)?\s?%/, DASH = /[–—]/;
// The AI agents are named on the workshop and in the kit. "Sales Trainer" is a product name, not copy about a sale.
const AGENTS = new RegExp(require('../apps/creator-portal/backend/path-views').agents.map(([a]) => a).join('|'), 'g');
const clean = text => String(text).replace(AGENTS, '');
const day = 86400000;

test('the rules check text follows the grader: one pass mark everywhere', async () => {
  assert.equal(hub.PASS_MARK, hub.QUIZ.length - 1);
  const grade = right => hub.gradeQuiz({ query: async () => ({ rows: [] }) }, 1, Object.fromEntries(hub.QUIZ.map(([, ok], i) => ['q' + i, (i < right) === ok ? 'yes' : 'no'])));
  assert.equal((await grade(hub.PASS_MARK)).passed, true, 'the pass mark passes');
  assert.equal((await grade(hub.PASS_MARK - 1)).passed, false, 'one fewer fails');
  const why = onboarding.STEPS.find(s => s[0] === 'rules')[3];
  assert.ok(why.includes(`${hub.PASS_MARK} of ${hub.QUIZ.length} right`), why);
  assert.doesNotMatch(why, /\b(nine|ten)\b/i, 'no number written out by hand');
  const views = fs.readFileSync(path.join(__dirname, '../apps/creator-portal/backend/path-views.js'), 'utf8');
  assert.doesNotMatch(views, /\b(Nine|Ten) (of|right|quick)\b/, 'the rules page reads the pass mark too');
});

test('setup steps are numbered in the order they are shown', () => {
  assert.deepEqual(onboarding.STEPS.map(s => s[1]), onboarding.STEPS.map((s, i) => i + 1));
  assert.deepEqual(onboarding.evaluate({}).items.map(i => i.n), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test('the agreement states the click window and hold from the terms in force, never the rate', () => {
  const s = { legal_entity_name: 'Test Pty Ltd', business_abn: '51824753556', business_address: '1 Test St', business_contact_email: 'a@example.test' };
  const now = agreement.fill(agreement.template(), { ...s, _terms: { bp: 500, holdMs: 14 * day, windowMs: 90 * day } });
  const later = agreement.fill(agreement.template(), { ...s, _terms: { bp: 500, holdMs: 14 * day, windowMs: 120 * day } });
  assert.deepEqual(later.unfilled, []);
  assert.match(now.text, /pays within 90 days/); assert.match(later.text, /pays within 120 days/);
  assert.doesNotMatch(later.text, /\b90 days\b/, 'no window left hard coded');
  assert.doesNotMatch(now.text, /\d+(\.\d+)?\s?%/, 'the agreement never states the commission rate (owner decision 14 Dec 2026)');
  assert.match(agreement.template(), /\{\{terms\.window_days\}\}/);
});

test('seeded kit, drop, hooks and lessons: no seat, sale, price, rate or dash', () => {
  const texts = [...hub.STARTER.announcement.flatMap(a => [a.title, a.body]), ...hub.STARTER.content.flat(), ...hub.STARTER.lesson.flat(), ...hub.DROP.flat(), ...Object.entries(hub.HOOKS).flat(2)].map(String);
  for (const t of texts) {
    assert.doesNotMatch(clean(t), BANNED, t); assert.doesNotMatch(t, PRICE, t); assert.doesNotMatch(t, RATE, t); assert.doesNotMatch(t, DASH, t);
  }
  const lessons = hub.STARTER.lesson.map(l => l[3]).join('\n');
  assert.doesNotMatch(lessons, /\b90 days\b/, 'the window is filled from the terms');
  assert.doesNotMatch(lessons, /\*\*Payouts\*\*|Under Tracking links/, 'lessons name the pages as the nav does');
});

// Every piece of copy in the app source: string literals with a space in them, and JSX text. Keys such as 'sale' have no space.
test('app strings: no seat, sale, price or rate', () => {
  const files = [], walk = d => { for (const f of fs.readdirSync(d, { withFileTypes: true })) f.isDirectory() ? walk(path.join(d, f.name)) : /\.tsx?$/.test(f.name) && files.push(path.join(d, f.name)); };
  walk(path.join(__dirname, '../apps/mobile/src'));
  assert.ok(files.length > 30);
  const hits = [];
  for (const f of files) {
    const src = fs.readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
    const strings = [...src.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`|>([^<>{}\n]+)</g)].map(m => (m[1] ?? m[2] ?? m[3] ?? m[4]).replace(/\$\{[^}]*\}/g, ' ')).filter(s => / \S/.test(s.trim()) || /^[A-Z]/.test(s.trim()));
    for (const s of strings) if (BANNED.test(clean(s)) || PRICE.test(s) || RATE.test(s)) hits.push(`${path.relative(process.cwd(), f)}: ${s.trim()}`);
  }
  assert.deepEqual(hits, []);
});

test('mail: the new agreement ready email is plain and has no banned words', () => {
  const out = T.compose('creator.agreement_ready', T.sample(), { business: {}, origin: 'https://app.example.com' });
  assert.equal(out.subject, 'The creator agreement is ready');
  assert.match(out.html, /Read and accept/); assert.doesNotMatch(out.text, BANNED); assert.doesNotMatch(out.text, DASH);
  for (const t of T.TEMPLATES.filter(x => x.audience === 'creator')) assert.doesNotMatch(clean(T.compose(t.key, T.sample(), { business: {}, origin: 'https://app.example.com' }).text.replace(/\{\{unsubscribe_url\}\}/g, '')), BANNED, t.key);
});

test('app sentences count properly', () => {
  const { sentence } = require('../backend/lib/mobile-data');
  assert.equal(sentence({ clicks: 1, registrations: 3 }, '30'), '1 click and 3 sign-ups in the last 30 days.');
  assert.equal(sentence({ clicks: 2, registrations: 1 }, 'all'), '2 clicks and 1 sign-up since you started.');
});

test('creator copy on a real database', { skip }, async t => {
  const f = await setup(t), { pool, system, row, setting } = f;
  const mail = require('../backend/lib/mail'), data = require('../backend/lib/mobile-data');
  const store = c => system.store.decode(c);
  const msgs = async like => (await pool.query('SELECT * FROM messages WHERE idempotency_key LIKE $1 ORDER BY id', [like])).rows;

  await t.test('the kit wording migration takes seat and sale out of console-written pieces, and keeps the rest of the text', async () => {
    const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/070-kit-no-seat-or-sale.sql'), 'utf8');
    const add = (kind, title, body) => pool.query('INSERT INTO hub_items(kind,title,body) VALUES($1,$2,$3) RETURNING id', [kind, title, body]).then(r => r.rows[0].id);
    const ids = [await add('content', 'Workshop night: save your seat', 'Free live workshop this Fri. Save your seat through my link.'),
      await add('content', 'YouTube description block', 'Free live workshop. Save a seat here: /c/x'), await add('content', 'Close', 'The link to save a seat is in my bio. Save a free seat now.'),
      await add('lesson', 'Hooks', 'Use the agents working live and the free seat.'), await add('announcement', 'Ready', 'A commission becomes ready 14 days after the sale.')];
    // Whole words only: a longer word that starts with the phrase is the owner's own text and stays as written.
    const kept = [['Save your seating plan', 'Ready 14 days after the sales review. Pick a free seating spot. Save a seats chart.']];
    const keptIds = [];
    for (const [title, text] of kept) keptIds.push(await add('content', title, text));
    for (let n = 0; n < 2; n++) await pool.query(sql);
    assert.deepEqual((await pool.query('SELECT title, body FROM hub_items WHERE id = ANY($1) ORDER BY id', [keptIds])).rows.map(r => [r.title, r.body]), kept, '"sales" and "seating" are not touched');
    const out = (await pool.query('SELECT title, body FROM hub_items WHERE id = ANY($1) ORDER BY id', [ids])).rows;
    for (const r of out) assert.doesNotMatch(r.title + ' ' + r.body, /\bseats?\b|\bsales?\b/i);
    assert.deepEqual(out.map(r => r.title + ' | ' + r.body), ['Workshop night: save your spot | Free live workshop this Fri. Save your spot through my link.',
      'YouTube description block | Free live workshop. Save a spot here: /c/x', 'Close | The link to save a spot is in my bio. Save a free spot now.',
      'Hooks | Use the agents working live and the free spot.', 'Ready | A commission becomes ready 14 days after they join.']);
    await pool.query('DELETE FROM hub_items WHERE id = ANY($1)', [[...ids, ...keptIds]]);
  });

  await t.test('the copy migration rewrites only the exact seeded strings, and twice is the same as once', async () => {
    const sql = fs.readFileSync(path.join(__dirname, '../database/migrations/065-creator-copy.sql'), 'utf8');
    const add = (kind, title, body, section = '') => pool.query('INSERT INTO hub_items(kind,title,body,section) VALUES($1,$2,$3,$4) RETURNING id', [kind, title, body, section]).then(r => r.rows[0].id);
    const kit = await add('content', 'Meet the agents', 'My own intro.\n\nSave your seat:');
    const seat = await add('content', 'Line', 'They walk through it on a free live workshop. Seat link:');
    const lesson = await add('lesson', 'How your link works', '## The 90 days\n\nWhen someone clicks your link, sign-ups and payments from that person are credited to you for 90 days. If they later click.\n\n## Tracking links\n\nIn **Results** you can make a separate link for each platform or post.');
    const paid = await add('lesson', 'Paid', 'Payouts are made by the owner by hand and recorded in **Payouts**, where you can see pending.');
    const hook = await add('content', 'The skill from my sales job I am now curious to use for myself', 'The skill from my sales job I am now curious to use for myself', 'Men 25 to 35 in high-ticket sales');
    const own = await add('content', 'Owner wrote this', 'A sale I made on my own words.');
    const edited = await add('content', 'I watched a team of AI agents book sales calls. Here is what that looked like', 'My own caption for this hook.');
    const c = await f.approve('copy-mig@example.test', 'copymig');
    await pool.query("UPDATE creators SET audience='Men 25 to 35 in high-ticket sales' WHERE id=$1", [c.id]);
    const body = async id => (await row('SELECT title,body,section FROM hub_items WHERE id=$1', [id]));
    for (let n = 0; n < 2; n++) await pool.query(sql);
    assert.equal((await body(kit)).body, 'My own intro.\n\nSave your spot:', 'the owner\'s own line is kept');
    assert.equal((await body(seat)).body, 'They walk through it on a free live workshop. Save your spot:');
    assert.match((await body(lesson)).body, /^## The \{\{terms\.window_days\}\} days\n\n.*for \{\{terms\.window_days\}\} days\. If they later click\./);
    assert.match((await body(lesson)).body, /choose \*\*Make a tracking link\*\*/);
    assert.match((await body(paid)).body, /recorded in \*\*Earnings\*\*/);
    assert.deepEqual(await body(hook), { title: 'The skill I use closing every day, I am now curious to use for myself', body: 'The skill I use closing every day, I am now curious to use for myself', section: 'Men 25 to 35 who close for a living' });
    assert.equal((await row('SELECT audience FROM creators WHERE id=$1', [c.id])).audience, 'Men 25 to 35 who close for a living');
    assert.equal((await body(own)).body, 'A sale I made on my own words.', 'text that is not a seed is left alone');
    assert.deepEqual(await body(edited), { title: 'I watched a team of AI agents book calls. Here is what that looked like', body: 'My own caption for this hook.', section: '' }, 'an owner-edited hook body is kept');
    await pool.query('DELETE FROM hub_items');
  });

  await t.test('lessons say the click window in force: 90 days, then 120 once the terms change', async () => {
    await hub.seed(pool);
    const c = await f.approve('copy-lesson@example.test', 'copylesson');
    const link = async () => (await hub.lessons(pool, c.id)).find(l => l.title === 'How your link works').body;
    assert.match(await link(), /## The 90 days[\s\S]*for 90 days\./); assert.doesNotMatch(await link(), /\{\{/);
    await pool.query(`INSERT INTO attr_terms(version,commission_bp,click_window_days,sale_window_days,hold_days,notice_days,credit_policy,effective_from,reason,created_by)
      SELECT max(version)+1,500,120,120,14,0,'lock_at_signup',now()-interval '1 second','test window','test' FROM attr_terms`);
    assert.match(await link(), /## The 120 days[\s\S]*for 120 days\./);
    assert.match(agreement.fill(agreement.template(), await agreement.settingsOf(pool)).text, /pays within 120 days/, 'the agreement follows the same terms');
  });

  await t.test('GET /me path is the same eight setup steps as onboarding', async () => {
    const c = await row('SELECT * FROM creators ORDER BY id DESC LIMIT 1');
    const me = await data.me(system, store(c)), st = await onboarding.state(system, c.id);
    assert.deepEqual(me.path.steps.map(s => s.key), onboarding.STEPS.map(s => s[0]));
    assert.equal(me.path.of, 8); assert.equal(me.path.done, st.done_count);
    assert.deepEqual(me.path.steps.filter(s => !s.optional).map(s => s.key), onboarding.REQUIRED);
    assert.ok(!me.path.steps.some(s => /notifications|for each platform/i.test(s.key + s.title)), 'no steps the web does not have');
  });

  await t.test('publishing the first agreement emails the creators waiting on step 1, once each', async () => {
    const waiting = (await pool.query("SELECT count(*)::int n FROM creators WHERE status='active'")).rows[0].n;
    await Promise.all(Object.entries({ legal_entity_name: 'Test Pty Ltd', business_abn: '51824753556', business_address: '1 Test St, Brisbane QLD 4000', business_contact_email: 'legal@example.test' }).map(([k, v]) => setting(k, v)));
    const v1 = await agreement.publish(system, { by: 'owner', summary: '' });
    assert.equal(v1.first, true);
    assert.equal((await msgs('creator.agreement_ready:%')).length, waiting, 'every creator waiting on step 1');
    const c = await row("SELECT * FROM creators WHERE status='active' ORDER BY id LIMIT 1");
    await agreement.accept(system, c, { version: v1.version, typedName: 'Pat Creator', consents: { read: true, age: true, disclosure: true, claims: true }, ip: 'h'.repeat(64), ua: 'test', surface: 'portal' });
    assert.equal(await mail.agreementReady(system), 0, 'a second run sends nothing new');
    await agreement.saveDraft(pool, agreement.template().replace('Keep non-public information', 'Keep all non-public information'), 'owner');
    await agreement.publish(system, { by: 'owner', summary: 'Wording.', material: false });
    assert.equal((await msgs('creator.agreement_ready:%')).length, waiting, 'a later version is the update email, not this one');
    // review 8: the version is committed before the emails, so a mail failure is logged and the publish still succeeds.
    const realUpdated = mail.agreementUpdated, realLog = system.log, logged = [];
    mail.agreementUpdated = async () => { throw Object.assign(new Error('provider down'), { code: 'EMAILDOWN' }); };
    system.log = m => logged.push(m);
    try {
      await agreement.saveDraft(pool, agreement.template().replace('Keep non-public information', 'Keep every piece of non-public information'), 'owner');
      const v3 = await agreement.publish(system, { by: 'owner', summary: 'Wording again.', material: false });
      assert.ok((await row('SELECT 1 AS x FROM agreement_versions WHERE version=$1', [v3.version])), 'published');
      assert.ok(logged.some(m => /agreement .* emails not queued \(EMAILDOWN\)/.test(m)), logged.join('\n'));
    } finally { mail.agreementUpdated = realUpdated; system.log = realLog; }
  });

});
