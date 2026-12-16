const { test } = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync, spawnSync } = require('node:child_process');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { Pool } = require('pg');
const { migrate } = require('../backend/lib/db');
const { privacy } = require('../backend/lib/security');
const hub = require('../backend/lib/hub'), push = require('../backend/lib/push'), platform = require('../backend/lib/platform');
const { Store } = require('../backend/lib/store');
const { cleanApplication } = require('../backend/lib/input');

test('new creative pushes', { skip: !process.env.TEST_DATABASE_URL && spawnSync('initdb', ['--version']).status !== 0 }, async t => {
  let dir, pool, control;
  const schema = 'push_' + crypto.randomBytes(6).toString('hex');
  t.after(async () => {
    try {
      if (pool) await pool.end();
      if (control) { await control.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`); await control.end(); }
    } finally {
      if (dir) {
        try { execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore' }); } catch {}
        fs.rmSync(dir, { recursive: true, force: true });
      }
    }
  });
  let config;
  if (process.env.TEST_DATABASE_URL) config = { connectionString: process.env.TEST_DATABASE_URL };
  else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ca-push-'));
    execFileSync('initdb', ['-D', path.join(dir, 'db'), '--auth=trust', '--no-locale', '--encoding=UTF8'], { stdio: 'ignore' });
    execFileSync('pg_ctl', ['-D', path.join(dir, 'db'), '-l', path.join(dir, 'postgres.log'), '-o', `-k ${dir} -h ''`, '-w', 'start'], { stdio: 'ignore' });
    config = { host: dir, database: 'postgres', user: os.userInfo().username };
  }
  control = new Pool(config); await control.query(`CREATE SCHEMA ${schema}`);
  pool = new Pool({ ...config, options: `-c search_path=${schema}` });
  await migrate(pool);
  const env = { DATABASE_URL: 'postgres://localhost/test', DATA_KEY: 'ac'.repeat(32), HMAC_KEY: 'push-test-key'.repeat(4), PUBLIC_URL: 'http://localhost', ADMIN_PASSWORD: 'test-only-password' };
  const p = privacy(env), system = { pool, env, privacy: p };
  const one = async (sql, args) => (await pool.query(sql, args)).rows[0];

  const store = new Store(pool, p, env);
  let n = 0;
  const creator = async (audience = '', status = 'active') => {
    n++;
    const app = await store.apply(cleanApplication({ first_name: 'Push', last_name: 'Creator' + 'abcdefgh'[n], email: `push${n}@example.test`, phone: `04001234${String(n).padStart(2, '0')}`, consent: true,
      platforms: [{ name: 'Instagram', link: `https://instagram.com/push${n}`, audience: '1k to 10k' }] }), 'ip');
    const c = (await store.approve(app.id)).creator;
    await pool.query('UPDATE creators SET audience=$2,status=$3 WHERE id=$1', [c.id, audience, status]);
    return c.id;
  };
  const device = async (creatorId, token, provider = 'expo') => {
    const s = await one("INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,'b','phone') RETURNING id", [creatorId, crypto.randomUUID()]);
    return (await one("INSERT INTO mobile_devices(session_id,token_enc,token_hash,provider,platform) VALUES($1,$2,$3,$4,'ios') RETURNING id",
      [s.id, p.encrypt(token, 'mobile_devices.token'), crypto.randomUUID(), provider])).id;
  };

  const fitness = await creator('Fitness'), general = await creator(''), beauty = await creator('Beauty'), muted = await creator(''), gone = await creator('', 'inactive');
  await device(fitness, 'ExponentPushToken[fit]');
  const dead = await device(general, 'ExponentPushToken[dead]');
  await device(general, 'apns-only', 'apns');
  await device(beauty, 'ExponentPushToken[beauty]');
  await device(muted, 'ExponentPushToken[muted]');
  await device(gone, 'ExponentPushToken[gone]');
  await pool.query("INSERT INTO mobile_preferences(creator_id,topics) VALUES($1,'{\"creative\":false}')", [muted]);

  const draft = await hub.saveItem(pool, 'content', { title: 'Draft', body: 'x' });
  assert.equal(await push.queueCreative(pool, draft), null, 'unpublished creatives do not push');
  const id = await hub.saveItem(pool, 'content', { title: 'Five habits that compound', body: 'Body', section: 'Fitness', published: true });
  assert.ok(await push.queueCreative(pool, id));
  assert.equal(await push.queueCreative(pool, id), null, 're-saving never queues a second push');
  const job = await one("SELECT * FROM jobs WHERE kind='push_creative'");

  const calls = [];
  const reply = (status, body) => async (url, opts) => { calls.push(JSON.parse(opts.body)); return { status, ok: status < 300, json: async () => body(JSON.parse(opts.body)) }; };
  // A server error is retried and nothing is marked sent.
  await assert.rejects(push.jobHandler({ fetch: reply(503, () => ({})) })(job, system), e => e.retryable === true);
  assert.equal(Number((await one('SELECT count(*) n FROM push_sends')).n), 0);

  calls.length = 0;
  await push.jobHandler({ fetch: reply(200, msgs => ({ data: msgs.map(m => m.to.includes('dead') ? { status: 'error', details: { error: 'DeviceNotRegistered' } } : { status: 'ok' }) })) })(job, system);
  const to = calls.flat().map(m => m.to).sort();
  assert.deepEqual(to, ['ExponentPushToken[dead]', 'ExponentPushToken[fit]'], 'audience, topic, status and provider all respected');
  assert.equal(calls[0][0].title, 'New creative');
  assert.equal(calls[0][0].body, 'Five habits that compound');
  assert.equal(calls[0][0].data.deep_link, `creatorarmy://kit/${id}`);
  assert.equal(await one('SELECT id FROM mobile_devices WHERE id=$1', [dead]), undefined, 'dead tokens are removed');

  calls.length = 0;
  await push.jobHandler({ fetch: reply(200, msgs => ({ data: msgs.map(() => ({ status: 'ok' })) })) })(job, system);
  assert.equal(calls.length, 0, 'a retry never pushes the same device twice');

  await pool.query('UPDATE hub_items SET deleted_at=now() WHERE id=$1', [id]);
  await pool.query('DELETE FROM push_sends');
  await push.jobHandler({ fetch: reply(200, () => ({ data: [] })) })(job, system);
  assert.equal(calls.length, 0, 'a creative deleted before sending is not pushed');

  // The creator's own sign-ups and sales reach only that creator, and respect their topic switches.
  await pool.query("INSERT INTO mobile_preferences(creator_id,topics) VALUES($1,'{\"sale\":false}') ON CONFLICT(creator_id) DO UPDATE SET topics=excluded.topics", [fitness]);
  await platform.events.emit(pool, { type: 'registration.created', dedupeKey: 'reg:push-1', creatorId: fitness, data: {} });
  await platform.events.emit(pool, { type: 'sale.created', dedupeKey: 'sale:push-1', creatorId: fitness, data: {} });
  await platform.events.emit(pool, { type: 'registration.created', dedupeKey: 'reg:push-2', creatorId: null, data: {} });
  await platform.events.dispatch(system);
  const jobs = (await pool.query("SELECT * FROM jobs WHERE kind='push_creator' ORDER BY id")).rows;
  assert.equal(jobs.length, 2, 'unattributed sign-ups queue nothing');
  calls.length = 0;
  for (const j of jobs) await push.creatorHandler({ fetch: reply(200, msgs => ({ data: msgs.map(() => ({ status: 'ok' })) })) })(j, system);
  assert.deepEqual(calls.flat().map(m => [m.to, m.title, m.data.deep_link]), [['ExponentPushToken[fit]', 'New sign-up', 'creatorarmy://home']], 'sale push skipped because the creator turned sales off');
  assert.ok(!JSON.stringify(calls).includes('$'), 'no amounts in pushes');

  // Every caption a creator copies carries the link, so it must carry the disclosure too.
  await hub.saveItem(pool, 'content', { title: 'Disclosed', body: '#ad Already disclosed', published: true }, { url: '/media/a.jpg', kind: 'image' });
  await hub.saveItem(pool, 'content', { title: 'Plain', body: 'No disclosure yet', published: true }, { url: '/media/b.mp4', kind: 'video' });
  const fit = await one('SELECT * FROM creators WHERE id=$1', [fitness]);
  const kit = await require('../backend/lib/mobile-data').kit(system, fit, new URLSearchParams());
  const slug = await require('../backend/lib/links').publicSlug(pool, fit);
  assert.ok(kit.items.length === 2 && kit.items.every(i => /^#ad /.test(i.copy_text) && i.copy_text.includes('/c/' + slug + '?')), 'copied captions open with #ad and carry the main link');
  assert.ok(kit.items.every(i => !/#ad #ad/.test(i.copy_text)), 'never disclosed twice');
    const { withAd } = require('../apps/creator-portal/backend/portal-data'), keep = t => assert.equal(withAd(t), t), front = t => assert.equal(withAd(t), '#ad ' + t);
    ['#ad Hello', '#AD hello', '#ad\nHello', ' #ad hello', 'Paid partnership with AI Distribution. Hello'].forEach(keep);
    ['Hello', 'Hello #ad', 'A long opening line\n\nthen more #ad', 'Hello. Paid partnership.', '#adventure starts here', '#ad-free mornings'].forEach(front);
    // The same disclosure closing the caption is not said twice. Only a lone #ad at the very end goes, never one inside the words.
    for (const [saved, copied] of [['Link in bio. #ad', '#ad Link in bio.'], ['Join us!\n\n#AD \n', '#ad Join us!'], ['Free night. #ai #ad', '#ad Free night. #ai'],
      ['Yes, this is an #ad', '#ad Yes, this is an #ad'], ['One. #ad Two.', '#ad One. #ad Two.'], ['#ad First. #ad', '#ad First. #ad'], ['Open now. #adventure', '#ad Open now. #adventure']]) assert.equal(withAd(saved), copied);
    const twice = await hub.saveItem(pool, 'content', { title: 'Twice', body: 'Come along. #ad', published: true }, { url: '/media/d.jpg', kind: 'image' }), tid = twice.id ?? twice;
    const shown = (await require('../backend/lib/mobile-data').kit(system, fit, new URLSearchParams())).items.find(i => i.title === 'Twice');
    assert.match(shown.copy_text, /^#ad Come along\.\n\nhttp/); assert.equal((await one('SELECT body FROM hub_items WHERE id=$1', [tid])).body, 'Come along. #ad', 'the saved words are untouched');
    await hub.deleteItem(pool, 'content', tid);

  // The app's banner is the console's banner flag, and its Home line reads the creator's own streak.
  assert.ok(kit.items.every(i => i.banner === false), 'nothing pinned yet, so no banner');
  const made = await hub.saveItem(pool, 'content', { title: 'Pinned', body: 'Pinned piece', published: true }, { url: '/media/c.jpg', kind: 'image' });
  await hub.kitPatch(pool, made.id ?? made, { banner: true });
  const pinned = (await require('../backend/lib/mobile-data').kit(system, fit, new URLSearchParams())).items.filter(i => i.banner);
  assert.deepEqual(pinned.map(i => i.title), ['Pinned'], 'a pinned piece is flagged as the banner');
  assert.deepEqual(await require('../backend/lib/mobile-data').posting(system, fit), { streak: 0, week: 0, last_posted_on: null, posted_today: false }, 'no posts yet');
  await hub.logPost(pool, fitness, kit.items[0].id, 'instagram');
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Brisbane' });
  assert.deepEqual(await require('../backend/lib/mobile-data').posting(system, fit), { streak: 1, week: 1, last_posted_on: today, posted_today: true }, 'one post today is a one day streak');

  // Each creative's link is tagged, so a click and the sign-up after it count toward that creative only.
  const [a, b] = kit.items;
  assert.ok(kit.items.every(i => i.copy_text.includes('utm_content=k' + i.id)), 'every link names its creative');
  await pool.query(`INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm) VALUES($1,'ck1','ip','ua',$2),($1,'ck1','ip','ua',$2),($1,'ck2','ip','ua',$3)`,
    [fitness, { utm_content: 'k' + a.id }, { utm_content: 'k' + b.id }]);
  await pool.query(`INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id) VALUES($1,'e1','x','ip','ck1'),($1,'e2','x','ip','nobrowser')`, [fitness]);
  const tagged = Object.fromEntries((await require('../backend/lib/mobile-data').kit(system, fit, new URLSearchParams())).items.map(i => [i.id, i.results]));
  assert.deepEqual(tagged[a.id], { clicks: 2, signups: 1, sales: 0 }, 'sign-up credited to the creative its browser clicked');
  assert.deepEqual(tagged[b.id], { clicks: 1, signups: 0, sales: 0 }, 'an untagged sign-up credits no creative');
  assert.equal(tagged[a.id] && (await require('../backend/lib/mobile-data').kit(system, fit, new URLSearchParams())).items.find(i => i.id === a.id).team_signups_7d, 1, 'team count for the week');

  // The sign-up push names the creative that brought it.
  const reg = await one("SELECT id FROM registrations WHERE email_hmac='e1'");
  await platform.events.emit(pool, { type: 'registration.created', dedupeKey: 'reg:' + reg.id, creatorId: fitness, data: {} });
  await platform.events.dispatch(system);
  const named = await one("SELECT * FROM jobs WHERE kind='push_creator' AND data->>'ref'=$1", ['reg:' + reg.id]);
  calls.length = 0;
  await push.creatorHandler({ fetch: reply(200, msgs => ({ data: msgs.map(() => ({ status: 'ok' })) })) })(named, system);
  assert.equal(calls.flat()[0].body, `Someone signed up from your post "${a.title}".`);
});
