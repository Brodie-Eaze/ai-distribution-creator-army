// The persona kit: ideas with talk tracks, approved lines, guidelines and a library picked for one creator by the team.
// suggest() fills a first version from approved wording and the creator's own application. It is not AI and nothing it writes is shown until the team shares it.
// Once shared, what the team adds, edits or removes shows to the creator straight away. Suggestions still wait for a share.
const { transaction } = require('./db');
const { first, rows, fail } = require('./store');
const { PLATFORMS, PNAME } = require('./content');
const hub = require('./hub');

const KINDS = { idea: 'Content ideas', piece: 'Library', message: 'Approved lines', guideline: 'Guidelines' };
const text = v => typeof v === 'string' ? v.replace(/\r\n/g, '\n').trim() : '';

// ---- Approved wording. The facts come from the approved posts in hub.STARTER. No income, price, deadline or results claims.
const CLOSE = 'Close: "AI Distribution runs a free live workshop on Zoom. You can watch it happen and ask questions. My link is in my bio."';
const IDEAS = [
  { title: 'What an AI distribution partner does', format: 'Talking to camera', camera: true, lines: c => [`Open: "Someone asked me what an AI distribution partner does. Here is the short answer."`, 'Middle: "The AI agents find leads, make content and book calls. The partner talks to the business. Then the team at AI Distribution installs it, trains people and supports them."', `For ${c.people}: say which of those three parts surprised you.`] },
  { title: 'Most people use AI like a search bar', format: 'Screen recording and voice', lines: c => ['Open on your screen. Type one ordinary question into a chat box and close the tab.', 'Voice: "Most people use AI like this. One question, one answer, done."', `Middle: "There are people putting a whole team of AI agents to work instead." Use an everyday example from ${c.niche}.`] },
  { title: 'Find, close, deliver', format: 'Three quick cuts', lines: () => ['Cut 1, the word Find: "AI agents find the leads and book the calls."', 'Cut 2, the word Close: "The partner talks to the business."', 'Cut 3, the word Deliver: "The team installs it, trains people and supports every customer."'] },
  { title: 'Questions I would ask before becoming a partner', format: 'Talking to camera', camera: true, lines: c => [`Open: "If you are curious about becoming an AI distribution partner, ask these first."`, 'Middle, one at a time: "Who does the install? Who supports the customer? What do I do each day? How does it start?"', `Say that the workshop ends with open questions, so ${c.people} can ask their own.`] },
  { title: 'Meet the AI team', format: 'Text on screen over daily footage', lines: c => [`Film something ordinary from ${c.niche}. Put one line on screen at a time.`, '"Prospector finds the leads." "IG Setter books the calls." "Content Engine writes the posts." "Inbox Closer follows up."', 'Last line on screen: "And a person talks to the business."'] },
  { title: 'Come to the workshop with me', format: 'Story, three frames', lines: c => ['Frame 1: "Going to a free live workshop on AI distribution. Coming?"', `Frame 2: a question box. "What would you ask?" Answer two from ${c.people}.`, 'Frame 3: the date from your portal, and your link as a sticker.'] },
  { title: 'Who does what after a business says yes', format: 'Carousel, four slides', lines: () => ['Slide 1: "A business says yes. What happens next?"', 'Slide 2: "The team installs it." Slide 3: "The team trains their people and supports them."', 'Slide 4: "The partner keeps the relationship." Then your workshop line.'] },
  { title: 'A question you get asked about AI', format: 'Reply to a comment', lines: c => [`Pick a real question about AI from ${c.people}. Show the comment on screen.`, 'Answer it in your own words first. Keep it to what you know.', 'Then: "I have been looking at how AI distribution partners work. This is where I would start."'] }
];
const MESSAGES = [
  ['What it is', 'AI Distribution partners resell established AI software to businesses, with a team of AI agents doing the legwork.'],
  ['What the partner does', 'The partner talks to the business. The AI agents find leads, make content and book calls.'],
  ['What the team does', 'The team installs, onboards, trains and supports every customer.'],
  ['The workshop', 'It is a free live workshop on Zoom. You see the AI agents working and can ask questions at the end.']
];
const GUIDELINES = [
  ['Show it is paid', 'Put #ad where people see it first, or use the paid partnership label. Every post, every time.'],
  ['No money or results claims', 'Do not say or hint at what anyone earns, and never promise a result.'],
  ['Only say what is true for you', 'Do not say you are a partner unless you are one. Do not describe a workshop you have not watched.'],
  ['No made-up urgency', 'Use a date only if it is on the workshop page. Never say spots are running out.']
];

const low = s => /^[A-Z][a-z]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s;
// Days between the first three planned posts, by the apply form's own answers (apps/landing/index.html, #fq), matched whole and never by part of a phrase.
// Anything else (no answer, an old application, a form field sent by hand) falls back to one a week, and the team sees and can change every date before sharing.
const GAPS = { daily: 2, 'a few times a week': 3, weekly: 7, 'a few times a month': 10 }, GAP_DEFAULT = 7;
const gapDays = v => { const k = text(v).toLowerCase().replace(/\s+/g, ' '); return Object.hasOwn(GAPS, k) ? GAPS[k] : GAP_DEFAULT; };
// What the application says about the person, as far as the kit needs it. Read when suggesting, never copied whole.
const profile = (a = {}) => { const clip = (v, n) => text(String(v || '')).replace(/\s+/g, ' ').slice(0, n);
  const on = (a.platforms || []).map(p => Object.keys(PNAME).find(k => PNAME[k].toLowerCase() === String(p.name || '').toLowerCase())).filter(Boolean);
  return { niche: clip(a.niche, 80), people: clip(a.audience, 120), platforms: on, camera: !/^\s*(no\b|not\b|never)|off camera|voice ?over/i.test(a.on_camera || ''), gap: gapDays(a.post_frequency) }; };
function draft(p) {
  const c = { niche: p.niche ? low(p.niche) : 'your niche', people: p.people ? low(p.people) : 'your audience' }, on = p.platforms.length ? p.platforms : ['instagram'];
  const ideas = IDEAS.filter(i => p.camera || !i.camera).sort((a, b) => p.camera ? !!b.camera - !!a.camera : 0).slice(0, 6)
    .map((i, n) => ({ kind: 'idea', title: i.title, format: i.format, platform: on[n % on.length], body: [...i.lines(c), CLOSE].join('\n\n') }));
  return { persona: p.niche || 'New creator', intro: `This is yours. It is built around ${c.niche} and ${c.people}, and how to show what becoming an AI distribution partner looks like.`.slice(0, 600),
    items: [...ideas, ...MESSAGES.map(([title, body]) => ({ kind: 'message', title, body })), ...GUIDELINES.map(([title, body]) => ({ kind: 'guideline', title, body }))] };
}

// ---- Reading
const SELECT = `SELECT k.id,k.kind,k.title,k.body,k.format,k.platform,k.hub_item_id,k.live FROM creator_kit_items k WHERE k.creator_id=$1 AND k.removed_at IS NULL ORDER BY k.id`;
async function forTeam(db, creatorId) {
  const [kit, items] = await Promise.all([first(db, 'SELECT * FROM creator_kits WHERE creator_id=$1', [creatorId]), rows(db, SELECT, [creatorId])]);
  return { kit: kit || null, items: items.map(i => ({ ...i, id: String(i.id) })) };
}
// What the creator sees: null until shared, then live items only. The pages look each piece up in library(), so a hidden or deleted one drops out.
async function forCreator(db, creatorId) {
  const { kit, items } = await forTeam(db, creatorId);
  if (!kit?.shared_at) return null;
  const of = k => items.filter(i => i.live && i.kind === k).map(({ id, title, body, format, platform }) => ({ id, title, body, format, platform }));
  return { persona: kit.persona, intro: kit.intro, updated_at: kit.updated_at, ideas: of('idea'), messages: of('message'), guidelines: of('guideline'), pieces: items.filter(i => i.live && i.kind === 'piece').map(i => ({ id: String(i.hub_item_id), note: i.body })) };
}
// Every content kit piece this creator can open: their niche's pieces, and any the team picked for them from another niche.
async function library(db, c) {
  const own = await hub.kit(db, c.audience), have = new Set(own.map(i => String(i.id)));
  const picked = new Set((await rows(db, `SELECT i.hub_item_id AS id FROM creator_kit_items i JOIN creator_kits k ON k.creator_id=i.creator_id
    WHERE i.creator_id=$1 AND i.live AND i.removed_at IS NULL AND i.hub_item_id IS NOT NULL AND k.shared_at IS NOT NULL`, [c.id])).map(r => String(r.id)).filter(id => !have.has(id)));
  return picked.size ? [...own, ...(await hub.items(db, 'content')).filter(i => hub.isKitPiece(i) && picked.has(String(i.id)))] : own;
}

// ---- Team. Each write locks the creator first, so two people editing at once never cross.
const lock = async (db, id) => { const c = await first(db, 'SELECT id,status FROM creators WHERE id=$1 FOR UPDATE', [id]) || fail(404); if (c.status !== 'active') fail(409, 'This creator is paused. Reactivate them first.'); return first(db, 'SELECT * FROM creator_kits WHERE creator_id=$1', [id]); };
const touch = (db, id, by) => db.query('UPDATE creator_kits SET updated_at=now(),updated_by=$2 WHERE creator_id=$1', [id, by]);
const need = k => k || fail(409, 'Start the kit first.');
const add = (db, id, i, live) => db.query(`INSERT INTO creator_kit_items(creator_id,kind,title,body,format,platform,hub_item_id,live) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`, [id, i.kind, i.title || '', i.body || '', i.format || '', i.platform || null, i.hub_item_id || null, live]);

async function suggest(pool, id, application, by) {
  const p = profile(application), d = draft(p);
  return transaction(pool, async db => {
    const kit = await lock(db, id);
    if (!kit) await db.query('INSERT INTO creator_kits(creator_id,persona,intro,updated_by) VALUES($1,$2,$3,$4)', [id, d.persona.slice(0, 80), d.intro, by]); else await touch(db, id, by);
    const have = new Set((await rows(db, SELECT, [id])).map(i => i.kind === 'piece' ? 'piece:' + i.hub_item_id : i.kind + ':' + i.title));
    // Library: pieces for their niche or for everyone, on the platforms they use, video first for someone happy on camera.
    const c = await first(db, 'SELECT audience FROM creators WHERE id=$1', [id]), fits = (await hub.kit(db, c.audience)).filter(i => i.media_url && (i.platform === 'any' || !p.platforms.length || p.platforms.includes(i.platform)));
    const reel = i => i.media_kind === 'video', pieces = fits.sort((a, b) => p.camera ? reel(b) - reel(a) : reel(a) - reel(b)).slice(0, 6).map(i => ({ kind: 'piece', hub_item_id: i.id, title: '' }));
    const fresh = [...d.items, ...pieces].filter(i => !have.has(i.kind === 'piece' ? 'piece:' + i.hub_item_id : i.kind + ':' + i.title));
    for (const i of fresh) await add(db, id, i, false);
    // The plan starts from the first three ideas, spaced by how often they said they post. It waits for a share too.
    const planned = new Set((await rows(db, 'SELECT title FROM plan_items WHERE creator_id=$1 AND removed_at IS NULL', [id])).map(x => x.title)); let n = 0;
    if (!kit) for (const i of d.items.filter(x => x.kind === 'idea' && !planned.has(x.title)).slice(0, 3))
      await db.query(`INSERT INTO plan_items(creator_id,title,brief,platform,due_on) VALUES($1,$2,$3,$4,(now() AT TIME ZONE 'Australia/Brisbane')::date+$5::int)`, [id, i.title, `${i.format}\n\n${i.body}`, i.platform, 7 + p.gap * n++]);
    return fresh.length;
  });
}
async function save(pool, id, b, by) {
  const persona = text(b.persona), intro = text(b.intro);
  if (!persona || persona.length > 80) fail(400, 'Name the persona in up to 80 characters.');
  if (intro.length > 600) fail(400, 'Keep the welcome note to 600 characters.');
  return transaction(pool, async db => { await lock(db, id);
    if (b.audience !== undefined) await hub.setAudience(db, id, b.audience);
    await db.query('INSERT INTO creator_kits(creator_id,persona,intro,updated_by) VALUES($1,$2,$3,$4) ON CONFLICT(creator_id) DO UPDATE SET persona=$2,intro=$3,updated_by=$4,updated_at=now()', [id, persona, intro, by]); });
}
function clean(b, kind) {
  const title = text(b.title), body = text(b.body), format = text(b.format), platform = text(b.platform);
  if (!title || title.length > 140) fail(400, 'Add a title of up to 140 characters.');
  if (!body || body.length > 4000) fail(400, 'Add the words, up to 4,000 characters.');
  if (format.length > 60) fail(400, 'Keep the post type to 60 characters.');
  if (kind === 'idea' && !PLATFORMS.includes(platform)) fail(400, 'Choose where it will be posted.');
  return { kind, title, body, format: kind === 'idea' ? format : '', platform: kind === 'idea' ? platform : null };
}
async function saveItem(pool, id, itemId, b, by) {
  return transaction(pool, async db => {
    const kit = need(await lock(db, id));
    if (itemId) {
      const cur = await first(db, "SELECT kind FROM creator_kit_items WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL FOR UPDATE", [itemId, id]) || fail(404);
      if (cur.kind === 'piece') {
        const note = text(b.body);
        if (note.length > 600) fail(400, 'Keep the note to 600 characters.');
        await db.query('UPDATE creator_kit_items SET body=$2 WHERE id=$1', [itemId, note]);
        return touch(db, id, by);
      }
      const i = clean(b, cur.kind);
      await db.query('UPDATE creator_kit_items SET title=$2,body=$3,format=$4,platform=$5 WHERE id=$1', [itemId, i.title, i.body, i.format, i.platform]);
    } else { if (!['idea', 'message', 'guideline'].includes(b.kind)) fail(400, 'Pick what to add.'); await add(db, id, clean(b, b.kind), !!kit.shared_at); }
    await touch(db, id, by);
  });
}
async function remove(pool, id, itemId, by) {
  return transaction(pool, async db => { need(await lock(db, id));
    if (!(await db.query('UPDATE creator_kit_items SET removed_at=now() WHERE id=$1 AND creator_id=$2 AND removed_at IS NULL', [itemId, id])).rowCount) fail(404); await touch(db, id, by); });
}
// The whole library choice at once: what is ticked is in, what is not is out.
async function pieces(pool, id, b, by) {
  const want = Object.keys(b).map(k => /^piece_(\d{1,18})$/.exec(k)?.[1]).filter(Boolean);
  return transaction(pool, async db => {
    const kit = need(await lock(db, id)), ok = new Set((await hub.items(db, 'content')).filter(hub.isKitPiece).map(i => String(i.id)));
    if (want.some(x => !ok.has(x))) fail(400, 'One of those pieces is not in the library any more. Reload the page.');
    await db.query("UPDATE creator_kit_items SET removed_at=now() WHERE creator_id=$1 AND kind='piece' AND removed_at IS NULL AND NOT (hub_item_id=ANY($2::bigint[]))", [id, want]);
    const have = new Set((await rows(db, "SELECT hub_item_id FROM creator_kit_items WHERE creator_id=$1 AND kind='piece' AND removed_at IS NULL", [id])).map(x => String(x.hub_item_id)));
    for (const x of want.filter(w => !have.has(w))) await add(db, id, { kind: 'piece', hub_item_id: x }, !!kit.shared_at);
    await touch(db, id, by);
  });
}
// Shares everything still waiting, with any unsent plan pieces. The first share tells the creator; later ones just show.
async function share(system, id, by) {
  return transaction(system.pool, async db => {
    const kit = need(await lock(db, id));
    const n = (await db.query('UPDATE creator_kit_items SET live=true WHERE creator_id=$1 AND removed_at IS NULL AND NOT live', [id])).rowCount;
    if (kit.shared_at && !n) fail(409, 'There is nothing new to share.');
    if (!kit.shared_at && !await first(db, 'SELECT 1 AS x FROM creator_kit_items WHERE creator_id=$1 AND live AND removed_at IS NULL LIMIT 1', [id])) fail(409, 'Add something to the kit first.');
    await db.query('UPDATE creator_kits SET shared_at=COALESCE(shared_at,now()),updated_at=now(),updated_by=$2 WHERE creator_id=$1', [id, by]);
    if (kit.shared_at) return;
    await db.query('UPDATE plan_items SET sent_at=now() WHERE creator_id=$1 AND sent_at IS NULL AND removed_at IS NULL', [id]);
    await require('./mail').sendCreator(system, db, id, 'creator.kit_ready', { kit_url: new URL(system.env.PUBLIC_URL).origin + '/hub/kit' }, `creator.kit_ready:${id}`);
    await require('./platform').jobs.enqueue(db, { kind: 'push_creator', key: `kit.ready:${id}`, runAt: new Date(), data: { creator_id: Number(id), type: 'kit.ready', ref: String(id) } });
  });
}
// For erasure: the kit is about one person, so it goes completely.
const erase = async (db, id) => { for (const t of ['creator_kit_items', 'creator_kits']) await db.query(`DELETE FROM ${t} WHERE creator_id=$1`, [id]); };
module.exports = { GAPS, GAP_DEFAULT, gapDays, KINDS, profile, draft, forTeam, forCreator, library, suggest, save, saveItem, remove, pieces, share, erase };
