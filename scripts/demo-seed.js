// Demo instance only: fills an EMPTY database with sample creators, workshops, sales and payouts so the owner can show the product.
// Refuses to run unless DEMO_MODE=1. Idempotent: does nothing once any creator exists. Every person is fake (example.com, 0400 000 xxx).
// It goes through the real code paths (Store.apply/approve/click/register/attend, handleStripe, payouts, team.invite, hub.saveItem).
// Only two things are written by SQL: timestamps (so 30 days of history exists) and the Zoom-owned workshop columns, because Zoom is never called.
// Usage in the service: server.js runs seed() on boot when DEMO_MODE=1. By hand: DEMO_MODE=1 DATABASE_URL=... node scripts/demo-seed.js
const crypto = require('node:crypto'), fs = require('node:fs'), path = require('node:path');
const { Store, fail } = require('../backend/lib/store');
const { cleanApplication, cleanRegistration } = require('../backend/lib/input');
const { handleStripe, reviewCommission } = require('../backend/lib/payments');
const { SEAT_PRICE_CENTS } = require('../backend/lib/rules');
const uploads = require('../backend/lib/uploads');
const workshops = require('../backend/lib/workshops');
const payouts = require('../backend/lib/payouts');
const hub = require('../backend/lib/hub');
const flows = require('../backend/lib/workflows');
const team = require('../backend/lib/team');
const views = require('../backend/lib/views');

const FRONT = path.join(__dirname, '..', 'shared', 'frontend');
const DAY = 86400000, HOUR = 3600000;
const phone = n => `0400 000 ${String(n % 1000).padStart(3, '0')}`;
const ago = (days, from = Date.now()) => new Date(from - days * DAY);

// Small seeded generator: the same sample data every time the demo is rebuilt.
function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const rand = rng(20261213);
const pick = list => list[Math.floor(rand() * list.length)];

// scale: clicks per day at the end of the window. from/to: days ago the creator was taking traffic. stage decides how far through onboarding they are.
const CREATORS = [
  { first: 'Maya', last: 'Reid', handle: 'mayareid.demo', photo: 'img/c1.jpg', niche: 'Business', platforms: [['Instagram', '10k to 100k'], ['TikTok', '10k to 100k']], stage: 'active', scale: 24, from: 28, joined: 52 },
  { first: 'Jordan', last: 'Cole', handle: 'jordancole.demo', photo: 'img/c3.jpg', niche: 'Finance', platforms: [['YouTube', '10k to 100k']], stage: 'active', scale: 15, from: 28, joined: 47 },
  { first: 'Amara', last: 'Okafor', handle: 'amaraokafor.demo', photo: 'img/w/w27.jpg', niche: 'Wellness', platforms: [['Instagram', '1k to 10k'], ['YouTube', '1k to 10k']], stage: 'active', scale: 10, from: 27, joined: 41 },
  { first: 'Lee', last: 'Tran', handle: 'leetran.demo', photo: 'img/w/w66.jpg', niche: 'Tech', platforms: [['TikTok', '10k to 100k']], stage: 'active', scale: 7, from: 24, joined: 33 },
  { first: 'Dana', last: 'Whitfield', handle: 'danawhitfield.demo', photo: 'img/w/w25.jpg', niche: 'Business', platforms: [['Instagram', '1k to 10k']], stage: 'active', scale: 6, from: 13, joined: 15 },
  { first: 'Marcus', last: 'Bell', handle: 'marcusbell.demo', photo: 'img/w/w33.jpg', niche: 'Finance', platforms: [['Facebook', '1k to 10k']], stage: 'paused', scale: 4, from: 28, to: 16, joined: 38 },
  { first: 'Harpreet', last: 'Gill', handle: 'harpreetgill.demo', photo: 'img/w/w35.jpg', niche: 'Business', platforms: [['LinkedIn', '1k to 10k']], stage: 'onboarding', scale: 0, joined: 2 },
  { first: 'Nina', last: 'Alvarez', handle: 'ninaalvarez.demo', photo: 'img/c4.jpg', niche: 'Lifestyle', platforms: [['Instagram', '10k to 100k']], stage: 'onboarding', scale: 0, joined: 1 }
];
// Two people who have applied and are waiting. No creator record yet, so no photo.
const APPLIED = [{ first: 'Owen', last: 'Prescott', handle: 'owenprescott.demo', niche: 'Tech', platform: ['YouTube', '1k to 10k'], days: 5, interview: 'booked' },
  { first: 'Zoe', last: 'Hartley', handle: 'zoehartley.demo', niche: 'Lifestyle', platform: ['Instagram', '10k to 100k'], days: 1 }];
const FIRST = ['Tessa', 'Callum', 'Imogen', 'Rafael', 'Priya', 'Jonah', 'Ellis', 'Mei', 'Declan', 'Farah', 'Hugo', 'Isla', 'Kofi', 'Lena', 'Mateo', 'Noor', 'Omar', 'Pia', 'Quinn', 'Reuben', 'Sasha', 'Theo', 'Uma', 'Vince', 'Wren', 'Yara', 'Zane', 'Aisha', 'Bryn', 'Cleo'];
const LAST = ['Marlow', 'Ashby', 'Nakamura', 'Fernandes', 'Kapoor', 'Lindqvist', 'Oyelaran', 'Brandt', 'Quigley', 'Haddad', 'Voss', 'Ng', 'Mercer', 'Delacroix', 'Sato', 'Whelan', 'Abara', 'Costa', 'Rowe', 'Petrov'];
// [creator, workshop index, days after that workshop]. Every buyer clicked a creator link, signed up, attended and then paid.
// Spaced at least two days apart: the Home timeline draws one labelled marker per sale and overlaps labels that land closer.
const SALES = [['Jordan', 0, 1], ['Maya', 0, 4], ['Amara', 0, 6], ['Lee', 0, 8], ['Maya', 1, 1], ['Jordan', 1, 3], ['Amara', 1, 5], ['Dana', 1, 8]];
// Brisbane has no daylight saving, so 19:00 is always 09:00 UTC.
const WORKSHOPS = [
  { title: 'Free live workshop: AI Distribution partners', at: '2026-11-20T19:00:00+10:00', past: true, attend: 0.62, replay: 'https://example.com/replay/workshop-nov-20' },
  { title: 'Free live workshop: AI Distribution partners', at: '2026-12-04T19:00:00+10:00', past: true, attend: 0.58, replay: 'https://example.com/replay/workshop-dec-04' },
  { title: 'Free live workshop: AI Distribution partners', at: '2026-12-18T19:00:00+10:00', past: false }
];
const KIT = [
  ['reel', 'Why I stopped waiting for a promotion', 'vid/c1.mp4', 'instagram', 'Nobody told me you could build income off the back of one workshop. Here is what I did instead of waiting. Free live workshop, link in my bio. #ad'],
  ['reel', 'The skill from my day job I now use for myself', 'vid/c2.mp4', 'tiktok', 'Same skill, different boss. Come to the free live workshop and see how it works. Link in bio. #ad'],
  ['reel', 'My manager has no idea what I do after six', 'vid/c3.mp4', 'instagram', 'Side income that does not need a second job. Free workshop, link in bio. #ad'],
  ['reel', 'Three questions before you say yes to any program', 'vid/c4.mp4', 'youtube', 'Ask these three things first. Then watch the free workshop and judge it yourself. #ad'],
  ['reel', 'What a partner actually does in week one', 'vid/c5.mp4', 'tiktok', 'No inventory, no cold calls. Week one, start to finish. Free workshop link below. #ad'],
  ['reel', 'I almost scrolled past this', 'vid/c6.mp4', 'any', 'I nearly skipped it too. Glad I did not. Free live workshop, link in bio. #ad'],
  ['image', 'Workshop night: save your spot', 'img/c2.jpg', 'instagram', 'Free live workshop this Friday, 7pm Brisbane time. Save your spot through my link. #ad'],
  ['image', 'Behind the screen: my Friday routine', 'img/c5.jpg', 'facebook', 'Friday is workshop night. Here is how I get ready. Link in my bio. #ad'],
  ['image', 'The community channel', 'img/discord.jpg', 'any', 'Every partner gets the weekly creative drop. This is what the channel looks like. #ad'],
  ['story', 'Countdown to the workshop', '', 'instagram', 'Tap the sticker, add my link, and tell people the doors open at 7pm Brisbane time. #ad'],
  ['story', 'Poll: would you try a side income?', '', 'instagram', 'Post the poll, then reply to every answer with the workshop link. #ad'],
  ['caption', 'Caption: the honest version', '', 'any', 'I do not make promises about income. I can tell you what I learned in the workshop and what I did next. Free to watch, link in my bio. #ad'],
  ['caption', 'Caption: for the camera shy', '', 'any', 'You do not need to be on camera to do this. The workshop shows three ways to start. Link in bio. #ad'],
  ['hook', 'Hook: I stopped waiting for a promotion', '', 'any', 'I stopped waiting for a promotion the day I watched a free 60 minute workshop.'],
  ['hook', 'Hook: nobody told me this at school', '', 'any', 'Nobody told me you could do this with a phone and a link.'],
  ['hook', 'Hook: three things I wish I knew', '', 'any', 'Three things I wish I knew before I joined, and one I am glad I did not.'],
  ['image', 'Join the next live workshop', 'img/editorial.jpg', 'any', 'Join the next free live workshop. Use my link to save your spot. #ad', true],
  ['image', 'Partner program, weekly creative drop', 'img/c6.jpg', 'any', 'New creative every week for partners. Ask about the program at the workshop. #ad', true]
];
const ANNOUNCEMENTS = [['New in the kit: three reels for the 18 December workshop', 'Three fresh reels and a banner are in the content kit. Post one before Friday and add your link.', true],
  ['Payouts: how the 14 day hold works', 'A commission becomes ready 14 days after the sale. Request a payout from Earnings once it is ready.', false]];
const TASKS = [['approval', 'Approve interview slot for Owen Prescott', 1], ['task', 'Call Zoe Hartley about her application', 2], ['task', 'Check Marcus Bell is still wanting to pause', 3], ['task', 'Send Harpreet Gill the onboarding checklist', 1]];

const clean = s => s.toLowerCase().replace(/[^a-z]/g, '');

async function seeded(pool) { return (await pool.query('SELECT 1 FROM creators LIMIT 1')).rows.length > 0; }

// Rotating DEMO_CREATOR_PASSWORD on Railway takes effect on the next boot, without reseeding.
async function syncMayaPassword(pool, privacy, env) {
  const row = (await pool.query('SELECT id FROM creators WHERE email_hmac=$1', [privacy.email('maya.reid@example.com')])).rows[0];
  if (row) await pool.query('UPDATE creators SET password_hash=$1 WHERE id=$2', [hub.hashPassword(env.DEMO_CREATOR_PASSWORD), row.id]);
}

async function seed(system, options = {}) {
  const env = options.env || system.env, log = options.log || system.log || (() => {});
  if (env.DEMO_MODE !== '1') throw new Error('demo-seed: refusing to run without DEMO_MODE=1');
  if (!env.DEMO_CREATOR_PASSWORD) throw new Error('demo-seed: DEMO_CREATOR_PASSWORD is required');
  const { pool, privacy } = system, store = new Store(pool, privacy, env);
  const c = await pool.connect();
  try {
    // One seeder at a time; a second boot while the first still runs waits here and then finds the data.
    await c.query('SELECT pg_advisory_lock(hashtextextended($1,0))', ['demo-seed']);
    if (await seeded(pool)) { await syncMayaPassword(pool, privacy, env); await kitPhotos(pool, env, log); await demoSettings(pool); log('demo-seed: already seeded'); return false; }
    const ctx = { system, store, env, log, pool, privacy, people: new Map(), workshopIds: [], regs: [], clickIds: [] };
    await people(ctx); await staff(ctx); await kit(ctx); await workshopRows(ctx); await traffic(ctx); await sales(ctx);
    await payoutRows(ctx); await engagement(ctx); await tasks(ctx); await kitPhotos(pool, env, log); await demoSettings(pool);
    log('demo-seed: done');
    return true;
  } finally { await c.query('SELECT pg_advisory_unlock(hashtextextended($1,0))', ['demo-seed']).catch(() => {}); c.release(); }
}

// ---------- People ----------
const HOST = { Instagram: 'https://instagram.com/', TikTok: 'https://tiktok.com/@', YouTube: 'https://youtube.com/@', Facebook: 'https://facebook.com/', LinkedIn: 'https://linkedin.com/in/' };
const application = (p, i) => cleanApplication({ first_name: p.first, last_name: p.last, email: `${clean(p.first)}.${clean(p.last)}@example.com`, phone: phone(10 + i), consent: true,
  location: ['Brisbane QLD', 'Sydney NSW', 'Melbourne VIC', 'Perth WA', 'Gold Coast QLD'][i % 5], niche: p.niche, audience: (p.platforms?.[0] || [p.platform])[1],
  platforms: (p.platforms || [p.platform]).map(([name, audience]) => ({ name, link: HOST[name] + p.handle, audience })),
  post_frequency: 'A few times a week', on_camera: 'Comfortable on camera', why: `I talk about ${p.niche.toLowerCase()} with my audience and want something useful to recommend.` });
async function people(ctx) {
  const { store, pool, env } = ctx, ag = require('../backend/lib/agreement'), sys = { pool, privacy: store.privacy, env, log: () => {} };
  // A published agreement so the demo can walk the whole setup. These business details are made up and only exist in the demo database.
  for (const [k, v] of Object.entries({ legal_entity_name: 'Example Distribution Pty Ltd', business_abn: '51824753556', business_address: 'Level 1, 1 Example Street, Brisbane QLD 4000', business_contact_email: 'hello@example.com' }))
    await pool.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING', [k, v]);
  if (!await ag.latest(pool)) await ag.publish(sys, { by: 'demo', summary: '', material: true });
  for (const [i, p] of CREATORS.entries()) {
    const app = await store.apply(application(p, i), 'demo-ip');
    const made = await store.approve(app.id);
    const joined = ago(p.joined);
    await pool.query('UPDATE applications SET created_at=$2 WHERE id=$1', [app.id, ago(p.joined + 3)]);
    await pool.query('UPDATE creators SET created_at=$2, audience=$3 WHERE id=$1', [made.creator.id, joined, p.niche]);
    const photo = await uploads.saveMedia(env, fs.readFileSync(path.join(FRONT, p.photo)));
    await pool.query('UPDATE creators SET photo_url=$1 WHERE id=$2', [photo.url, made.creator.id]);
    if (p.stage !== 'onboarding') {
      await store.onboarding(made.creator, { link_copied: 'on', disclosure: 'on', discord: 'on', post_voice: 'on', post_disclosure: 'on', first_post: 'on' }, null, 'demo-ip');
      await ag.accept(sys, made.creator, { version: (await ag.latest(pool)).version, typedName: `${p.first} ${p.last}`, consents: { read: true, age: true, disclosure: true, claims: true }, ip: 'demo-ip', ua: 'demo', surface: 'portal' });
      await pool.query('UPDATE creators SET agreement_accepted_at=$2, quiz_passed_at=$2 WHERE id=$1', [made.creator.id, ago(p.joined - 1)]);
    }
    // Only Maya's password is shared. The others get a random one nobody keeps, so the console does not flag them as "no password".
    if (p.stage !== 'onboarding') { const pw = p.first === 'Maya' ? env.DEMO_CREATOR_PASSWORD : crypto.randomBytes(18).toString('base64url'); await hub.setPassword(pool, made.creator, { password: pw, confirm: pw }); }
    ctx.people.set(p.first, { ...p, creator: made.creator, id: made.creator.id, code: made.creator.code, email: `${clean(p.first)}.${clean(p.last)}@example.com` });
  }
  for (const [i, p] of APPLIED.entries()) {
    const app = await store.apply(application({ ...p, platforms: [p.platform] }, 40 + i), 'demo-ip');
    await pool.query('UPDATE applications SET created_at=$2 WHERE id=$1', [app.id, ago(p.days)]);
    if (p.interview) await store.interview(app.id, { status: p.interview });
  }
}

async function staff(ctx) {
  const { system, pool, env } = ctx, owner = { role: 'owner', perms: team.preset('owner'), by: 'demo seed' };
  await team.setDomain(system, owner, 'example.com');
  const list = [['owner', 'Avery', 'Stone', 'Program owner', true], ['admin', 'Riley', 'Hanson', 'Operations lead', true], ['member', 'Kai', 'Bennett', 'Creator support', true], ['read_only', 'Sam', 'Ortiz', 'Finance reviewer', false]];
  for (const [role, first, last, title, active] of list) {
    const email = `${first.toLowerCase()}.${last.toLowerCase()}@example.com`;
    await team.invite(system, owner, { emails: [email], role });
    const row = (await pool.query('SELECT id FROM staff WHERE email_hmac=$1', [ctx.privacy.email(email)])).rows[0];
    await team.saveProfile(system, row.id, { first_name: first, last_name: last, job_title: title, phone: phone(300 + row.id), tz: 'Australia/Brisbane', notify_applications: active, notify_payouts: role !== 'member' });
    if (active) {
      const inv = (await pool.query('SELECT id FROM staff_invites WHERE staff_id=$1 AND used_at IS NULL', [row.id])).rows[0];
      await team.accept(system, inv.id, row.id);
      await pool.query('UPDATE staff SET last_active_at=$2 WHERE id=$1', [row.id, ago(rand() * 3)]);
    }
  }
}

// Business and program names for Settings, only where the owner has not set them.
async function demoSettings(pool) {
  for (const [k, v] of [['business_name', 'AI Distribution'], ['program_name', 'Creator Army']])
    await pool.query('INSERT INTO platform_settings(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING', [k, v]);
}

// ---------- Content kit ----------
// Gives kit pieces that have no picture one of the sample photos, oldest position first. Runs every boot; pieces with media are left alone.
async function kitPhotos(pool, env, log) {
  const dir = path.join(FRONT, 'img', 'kit'), files = fs.readdirSync(dir).filter(f => f.endsWith('.jpg')).sort();
  const bare = (await pool.query("SELECT id FROM hub_items WHERE kind='content' AND deleted_at IS NULL AND coalesce(media_url,'')='' AND coalesce(image_url,'')='' ORDER BY position, id LIMIT $1", [files.length])).rows;
  for (const [n, r] of bare.entries()) {
    const m = await uploads.saveMedia(env, fs.readFileSync(path.join(dir, files[n])));
    await pool.query('UPDATE hub_items SET media_url=$1, media_kind=$2 WHERE id=$3', [m.url, m.kind, r.id]);
  }
  if (bare.length) log(`demo-seed: ${bare.length} kit photos added`);
}
async function kit(ctx) {
  const { pool, env } = ctx, ids = [];
  for (const [type, title, file, platform, body, banner] of KIT) {
    const media = file ? await uploads.saveMedia(env, fs.readFileSync(path.join(FRONT, file))) : null;
    const id = await hub.saveItem(pool, 'content', { title, body, platform, published: 'on', section: '', item_type: media ? undefined : type }, media);
    if (banner) await hub.kitPatch(pool, id, { banner: 'on' });
    ids.push(id);
  }
  // Newest first in the gallery, banners on top, the way the owner would place them.
  await hub.kitReorder(pool, [...ids.slice(-2).reverse(), ...ids.slice(0, -2)]);
  for (const [i, [title, body, pinned]] of ANNOUNCEMENTS.entries()) {
    const id = await hub.saveItem(pool, 'announcement', { title, body, pinned, published: true });
    await pool.query('UPDATE hub_items SET created_at=$2 WHERE id=$1', [id, ago(1 + i * 4)]);
  }
  ctx.kit = ids;
}

// ---------- Workshops ----------
async function workshopRows(ctx) {
  const { system, pool } = ctx;
  for (const w of WORKSHOPS) {
    const day = w.at.slice(0, 10), id = await workshops.save(system, null, { title: w.title, agenda: 'Live walkthrough of the partner program with questions at the end.', zoom_kind: 'webinar',
      date: day, time: '19:00', timezone: 'Australia/Brisbane', duration_minutes: 60, capacity: 500, attended_min_minutes: 20, zoom_sends_emails: 'no' });
    // Zoom is never called on the demo, so the Zoom-owned columns are set here with made-up ids.
    const zoomId = String(81000000000 + Number(id) * 7919);
    if (w.past) await pool.query(`UPDATE workshops SET status='ended',zoom_id=$2,started_at=starts_at,ended_at=starts_at+interval '63 minutes',report_imported_at=starts_at+interval '2 hours',replay_url=$3 WHERE id=$1`, [id, zoomId, w.replay]);
    else await pool.query("UPDATE workshops SET status='scheduled',zoom_id=$2,registration_open=true WHERE id=$1", [id, zoomId]);
    ctx.workshopIds.push(Number(id));
  }
}

// ---------- Traffic: clicks, sign-ups, attendance ----------
const clickTimes = (p, now) => {
  const out = [], to = p.to || 0;
  for (let d = p.from; d >= to; d--) {
    // Traffic grows over the month, peaks at weekends and never lands twice the same way.
    const growth = 0.55 + 0.9 * (1 - d / 29), weekday = [1.25, 0.9, 0.95, 1, 1.05, 1.15, 1.3][new Date(+now - d * DAY).getUTCDay()];
    for (let k = Math.max(0, Math.round(p.scale * growth * weekday * (0.7 + rand() * 0.6))); k > 0; k--) out.push(new Date(+now - (d + rand()) * DAY - 30 * 60000));
  }
  return out;
};
// How many days each creator posted from the kit (engagement), and so which kit pieces their visitors can arrive from.
const POSTS = { Maya: 14, Jordan: 8, Amara: 5, Lee: 4, Dana: 2 };
// One visitor: a click on the creator's link, and for some, a sign-up. About a third of social clicks from a creator who posts kit
// pieces come through a piece's own link (utm_content k<id>), as real kit links do, so Content shows real per-piece counts.
async function visit(ctx, p, at, guest) {
  const { store, pool } = ctx, cid = crypto.randomBytes(32).toString('base64url').slice(0, 43), source = pick(['instagram', 'instagram', 'tiktok', 'youtube', 'direct']);
  const posted = Math.min(POSTS[p.first] || 0, 6), piece = source !== 'direct' && posted && rand() < 0.35 ? { utm_content: 'k' + ctx.kit[Math.floor(rand() * posted)] } : {};
  // The real /c/ route saves the link id with every click. Without it the per-link counts in Links control read zero.
  p.linkId ??= (await pool.query('SELECT id FROM creator_links WHERE creator_id=$1 AND is_default', [p.creator.id])).rows[0].id;
  await store.click(p.creator, cid, `ip-${crypto.randomBytes(4).toString('hex')}`, 'Mozilla/5.0 (demo)', source === 'direct' ? {} : { utm_source: source, utm_medium: 'social', ...piece }, null, { linkId: p.linkId });
  await pool.query('UPDATE clicks SET ts=$2 WHERE cookie_id=$1', [cid, at]);
  if (!guest) return null;
  const regAt = new Date(Math.min(+at + (2 + rand() * 25) * 60000, Date.now() - 60000));
  const reg = await store.register(cleanRegistration({ first_name: guest.first, last_name: guest.last, email: guest.email, phone: guest.phone, consent: true, creator_code: p.code,
    utm: source === 'direct' ? {} : { utm_source: source, utm_medium: 'social', ...piece } }), { ca_cid: cid, ca_ref: p.code }, 'demo-guest', { at: regAt });
  await pool.query('UPDATE registrations SET attributed_at=$2 WHERE id=$1', [reg.id, at]);
  return { id: reg.id, at: regAt, creator: p, guest };
}
let guestN = 0;
const newGuest = () => { const first = FIRST[guestN % FIRST.length], last = LAST[Math.floor(guestN / FIRST.length * 7 + guestN * 3) % LAST.length]; guestN++; return { first, last, email: `${clean(first)}.${clean(last)}${guestN}@example.com`, phone: phone(100 + guestN) }; };

async function traffic(ctx) {
  const now = new Date(), when = WORKSHOPS.map(w => new Date(w.at));
  // Buyers first: each signs up 1 to 6 days before the workshop they attend.
  for (const [who, w, after] of SALES) {
    const p = ctx.people.get(who), guest = newGuest(), at = new Date(+when[w] - (1 + rand() * 5) * DAY);
    const reg = await visit(ctx, p, at, guest);
    ctx.regs.push({ ...reg, workshop: w, attend: true, buyer: { who, after } });
  }
  for (const p of ctx.people.values()) {
    if (!p.scale) continue;
    for (const at of clickTimes(p, now)) {
      // About 7 in 100 visitors sign up; the next workshop after that day is the one they book.
      const guest = rand() < 0.07 ? newGuest() : null, reg = await visit(ctx, p, at, guest);
      if (reg) {
        const w = when.findIndex(t => +t > +reg.at);
        ctx.regs.push({ ...reg, workshop: w < 0 ? 2 : w });
      }
    }
  }
  // Past workshops: some guests attend. Recorded through Store.attend so attendance events fire, then dated to the session.
  const byWorkshop = [[], [], []];
  for (const r of ctx.regs) byWorkshop[r.workshop].push(r);
  const { store, pool, privacy } = ctx;
  for (const [w, list] of byWorkshop.entries()) {
    const start = when[w], past = WORKSHOPS[w].past;
    for (const r of list) {
      const regRow = (await pool.query('SELECT contact_id FROM registrations WHERE id=$1', [r.id])).rows[0];
      const attended = past && (r.attend || rand() < WORKSHOPS[w].attend);
      const joinUrl = privacy.encrypt(`https://example.com/join/${crypto.randomBytes(6).toString('hex')}`, workshops.JOIN_CTX);
      const seconds = attended ? Math.round((20 + rand() * 42) * 60) : past ? 0 : null;
      await pool.query(`INSERT INTO workshop_registrants(workshop_id,registration_id,contact_id,first_creator_id,last_creator_id,status,zoom_registrant_id,join_url_enc,first_joined_at,attended_seconds,outcome,created_at,updated_at)
        VALUES($1,$2,$3,$4,$4,'registered',$5,$6,$7,$8,$9,$10,$10)`, [ctx.workshopIds[w], r.id, regRow.contact_id, r.creator.id, `demo-${r.id}`, joinUrl,
        attended ? new Date(+start + 60000 * (1 + rand() * 6)) : null, seconds, !past ? null : attended ? 'attended' : 'no_show', r.at]);
      if (attended) {
        await store.attend(r.guest.email);
        await pool.query('UPDATE registrations SET attended_at=$2 WHERE id=$1', [r.id, new Date(+start + 60000 * (1 + rand() * 6))]);
      }
    }
  }
}

// ---------- Sales: a fake Stripe event through the real webhook handler ----------
async function sales(ctx) {
  const { pool, privacy, log } = ctx;
  // A private copy of env: no Stripe keys, only the seat product allowed, so nothing here can call out.
  const env = { STRIPE_SEAT_PRODUCT_IDS: 'prod_demo_seat' };
  let n = 0;
  for (const r of ctx.regs.filter(x => x.buyer)) {
    const created = Math.floor((+new Date(WORKSHOPS[r.workshop].at) + r.buyer.after * DAY) / 1000), fee = Math.round(SEAT_PRICE_CENTS * 0.0175) + 30, seq = String(++n).padStart(3, '0');
    if (created * 1000 > Date.now()) fail(500);
    const charge = { id: `ch_demo_${seq}`, object: 'charge', amount: SEAT_PRICE_CENTS, currency: 'aud', created, amount_refunded: 0, payment_intent: `pi_demo_${seq}`,
      billing_details: { email: r.guest.email }, metadata: { product_id: 'prod_demo_seat' }, balance_transaction: { id: `txn_demo_${seq}`, fee, net: SEAT_PRICE_CENTS - fee, currency: 'aud' } };
    await handleStripe(pool, { id: `evt_demo_${seq}`, type: 'charge.succeeded', data: { object: charge } }, env, privacy, log);
  }
  // Every sale starts held for review. The demo owner has answered all but the newest.
  const held = (await pool.query("SELECT id FROM commissions WHERE review_status='held' ORDER BY ts DESC,id DESC")).rows;
  for (const c of held.slice(1)) await reviewCommission(pool, c.id, 'approve', 'Asked the buyer', 'owner');
}

// ---------- Payouts ----------
const BANK = { account_name: 'Sample Account', bsb: '000000', account_number: '00000000' };
async function payoutRows(ctx) {
  const { pool, store } = ctx, now = Date.now();
  for (const who of ['Maya', 'Jordan', 'Amara']) {
    const p = ctx.people.get(who), c = await hub.creatorById(store, p.id);
    await payouts.saveDetails(store, c, { ...BANK, account_name: `${p.first} ${p.last}` }, { emailVerified: true });
  }
  // Jordan was paid for his first sale; Amara has asked for hers and is waiting; Maya has money ready and has not asked.
  const jordan = await payouts.requestPayout(pool, ctx.people.get('Jordan').id, now);
  await payouts.markPaid(pool, jordan.id, 'DEMO-REF-0001');
  await pool.query('UPDATE payout_requests SET requested_at=$2,paid_at=$3 WHERE id=$1', [jordan.id, ago(13), ago(11)]);
  await pool.query('UPDATE commissions SET paid_at=$2 WHERE payout_request_id=$1', [jordan.id, ago(11)]);
  const amara = await payouts.requestPayout(pool, ctx.people.get('Amara').id, now);
  await pool.query('UPDATE payout_requests SET requested_at=$2 WHERE id=$1', [amara.id, ago(1.2)]);
}

// ---------- Posts, training, leaderboard visibility, paused creator ----------
async function engagement(ctx) {
  const { pool, store } = ctx, lessons = (await pool.query("SELECT id FROM hub_items WHERE kind='lesson' AND deleted_at IS NULL ORDER BY section,position,id")).rows;
  const progress = { Maya: 1, Jordan: 1, Amara: 0.7, Lee: 0.5, Dana: 0.3, Marcus: 0.2, Harpreet: 0, Nina: 0 };
  for (const [who, share] of Object.entries(progress)) {
    for (const l of lessons.slice(0, Math.round(lessons.length * share))) await hub.complete(pool, ctx.people.get(who).id, l.id);
  }
  for (const [who, days] of Object.entries(POSTS)) {
    for (let d = 0; d < days; d++) {
      const item = ctx.kit[d % 6];
      const id = ctx.people.get(who).id;
      await hub.logPost(pool, id, item, ['instagram', 'tiktok', 'youtube'][d % 3]);
      await pool.query('UPDATE creator_posts SET posted_at=$2 WHERE id=(SELECT max(id) FROM creator_posts WHERE creator_id=$1)', [id, new Date(Date.now() - d * DAY - 3 * HOUR)]);
    }
  }
  await store.status(ctx.people.get('Marcus').id, 'inactive');
}

// ---------- Owner tasks and alerts ----------
// Tasks and alerts normally come from a workflow run. Each hangs off one run, with the step set so approvals count as open.
async function tasks(ctx) {
  const { pool, privacy } = ctx, events = (await pool.query('SELECT id FROM events ORDER BY id LIMIT $1', [TASKS.length])).rows;
  // A real published workflow owns the runs. Its trigger (a commission becoming available) never fires on demo data, so it only ever holds these tasks.
  const id = await flows.create(pool, { name: 'Follow up with creators', folder: 'Creators' });
  const def = { trigger: { type: 'commission_available', filters: {} }, settings: { reenter: false }, start: 'follow_up', steps: { follow_up: { id: 'follow_up', type: 'task', config: { title: 'Follow up with the creator', due_days: '2' } } } };
  const saved = await flows.saveDraft(pool, id, { def }), published = saved.errors.length ? saved : await flows.publish(pool, id);
  if (published.errors.length) fail(500);
  const wf = { id, version: published.version };
  let first;
  for (const [i, [kind, title, due]] of TASKS.entries()) {
    const run = (await pool.query("INSERT INTO workflow_runs(workflow_id,version,event_id,status,step) VALUES($1,$2,$3,'waiting','demo') RETURNING id", [wf.id, wf.version, events[i].id])).rows[0];
    first ||= run.id;
    await pool.query('INSERT INTO owner_tasks(run_id,step,idempotency_key,kind,title_enc,due_at) VALUES($1,$2,$3,$4,$5,$6)', [run.id, 'demo', `demo:${i}`, kind, privacy.encrypt(title, 'owner_tasks.title'), new Date(Date.now() + due * DAY)]);
  }
  for (const [i, text] of ['Zoe Hartley applied through the creator form.', 'Amara Okafor asked to be paid.'].entries())
    await pool.query('INSERT INTO owner_alerts(run_id,idempotency_key,body_enc,created_at) VALUES($1,$2,$3,$4)', [first, `demo:alert:${i}`, privacy.encrypt(text, 'owner_alerts.body'), ago(0.1 + i * 0.5)]);
}

module.exports = { seed, seeded };
if (require.main === module) {
  if (process.env.DEMO_MODE !== '1') { console.error('demo-seed: refusing to run without DEMO_MODE=1'); process.exit(1); }
  const { createServer } = require('../backend/server');
  (async () => {
    const server = await createServer({ env: process.env });
    await server.system.initial;
    console.log(await seed(server.system, { env: process.env, log: console.log }) ? 'seeded' : 'already seeded');
    server.close(); process.exit(0);
  })().catch(e => { console.error('demo-seed failed', e.message); process.exit(1); });
}
