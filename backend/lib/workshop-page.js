// The workshop landing page (views.workshop) as the owner edits it: every line of wording, the questions on its form, and the
// show-up emails its guests get. Wording lives in global custom values (page_<key>), so {{custom_values.page_hero_title}} also
// works in an email. Questions are registration custom fields. Emails are the steps of the Workshop journey workflow.
const { rows, first, fail } = require('./store');
const { transaction } = require('./db');
const cv = require('./custom-values');

const B = ['<b>', '</b>'], EM = ['<em>', '</em>'], DIM = ['<span class="dim">', '</span>'];
// [key, label, the words on the page today, how *starred words* look, 'list' for one item per line]
const GROUPS = [
  ['Top of the page', [
    ['hero_title', 'Headline', 'Are you our next\nAI *millionaire?*', ['<span class="mill">', '</span>']],
    ['hero_text', 'Intro', 'We give you *the whole business.* The software to sell, the AI workforce that runs it and the support behind every customer. You make the sale. We handle the rest.', B],
    ['nav_button', 'Top right button', 'Save my spot'], ['main_button', 'Main button', 'Save my free spot'], ['second_button', 'Second button', 'See the reveal']]],
  ['What they get', [
    ['offer_title', 'Heading', 'We give you the whole business. *The team comes with it.*', DIM],
    ['offer_text', 'Text', 'Every US business is about to run on AI, and someone has to bring it to them. Here is everything we hand you on day one.'],
    ['offer_1_title', 'Item 1', 'The products'], ['offer_1_text', 'Item 1 text', 'EZ Check, customer finance and payment processing, ready to sell to US businesses.'],
    ['offer_2_title', 'Item 2', 'The workforce'], ['offer_2_text', 'Item 2 text', 'Ten AI agents set up for you. They find the businesses, warm them up and book the calls.'],
    ['offer_3_title', 'Item 3', 'The back office'], ['offer_3_text', 'Item 3 text', 'We handle installation, onboarding, training and support for every customer you bring in.'],
    ['offer_4_title', 'Item 4', 'The pay'], ['offer_4_text', 'Item 4 text', 'Three ways to get paid, all in USD.'],
    ['pay_1_figure', 'Pay 1', 'Up to 80%'], ['pay_1_title', 'Pay 1 name', 'Upfront software commission'], ['pay_1_text', 'Pay 1 text', 'Keep up to 80% of the upfront software payment on every sale.'],
    ['pay_2_title', 'Pay 2 name', 'Payment processing share'], ['pay_2_text', 'Pay 2 text', 'A share of eligible payment processing revenue as your customers process payments.'],
    ['pay_3_title', 'Pay 3 name', 'Customer financing share'], ['pay_3_text', 'Pay 3 text', 'A share of eligible financing revenue when your customers use the financing service.'],
    ['job_text', 'Keep your job', 'Keep your job. *The US business day overlaps your Australian morning.* You approve what goes out, show up to the calls and talk to people.', EM]]],
  ['Alone or with a team', [
    ['owner_title', 'Heading', 'Tools make you the employee. *A done-for-you team makes you the owner.*', DIM],
    ['alone_title', 'Left side', 'Building an AI business yourself'],
    ['alone_list', 'Left list', 'You find the leads\nYou write the content and post it\nYou chase every message\nYou do the admin\nNothing moves unless you do', null, 'list'],
    ['team_side_title', 'Right side', 'Starting with the workforce in place'],
    ['team_side_list', 'Right list', "Businesses are found for you\nThey're warmed up before the call\nCalls land on your calendar\nMarketing and admin keep moving\nYou approve, show up and talk", null, 'list'],
    ['work_title', 'Ten people heading', 'A business like this needs ten people.'],
    ['work_list', 'Ten jobs', 'Planning the week\nFinding the businesses\nWorking the DMs\nChasing the email\nCoaching the sales calls\nWriting the content\nRunning the socials\nRunning the paid ads\nHiring for new jobs\nKeeping you sharp', null, 'list'],
    ['work_question', 'Question', 'What if all ten were *already hired?*', ['<em class="nb">', '</em>']]]],
  ['The reveal', [
    ['reveal_title', 'Heading', 'Ten agents. One business.\nAlready built.'], ['reveal_text', 'Text', 'Sound on for the best experience.'],
    ['reveal_button', 'Button', 'Meet the workforce'], ['revealed_title', 'After the reveal', 'Meet your AI workforce.'],
    ['morning_title', 'Morning heading', 'You can take time off. *Why should your AI employees?*', DIM],
    ['morning_text', 'Morning text', "Have your AI workforce build your business while you sleep, and while you holiday over Christmas. Every agent knows its job and hands work to the next one. The Executive keeps it moving and reports back to you. Here's what a morning looks like."],
    ['org_title', 'Org chart heading', 'The org chart.'],
    ['org_text', 'Org chart text', "One Executive runs the week. A Mentor keeps you sharp. Three departments do the work. Tap any agent and they'll tell you exactly what they do for your business."],
    ['agents_title', 'Agents heading', "Pick an agent. *Hear what they'll do for you.*", DIM]]],
  ['Nothing goes out without your yes', [
    ['yes_title', 'Heading', 'All of the work. *None of the risk.*', DIM], ['yes_text', 'Text', 'The agents do the heavy lifting. You stay in control. Nothing goes out without your yes.'],
    ['yes_1_title', 'Item 1', 'Every message'], ['yes_1_text', 'Item 1 text', 'Prospector and IG Setter draft it. You approve it before it sends.'],
    ['yes_2_title', 'Item 2', 'Every booking'], ['yes_2_text', 'Item 2 text', 'Calls only land on your calendar when you say so.'],
    ['yes_3_title', 'Item 3', 'Every post'], ['yes_3_text', 'Item 3 text', 'Content Engine writes it. Social Media Manager posts it once you approve.'],
    ['yes_4_title', 'Item 4', 'Every ad'], ['yes_4_text', 'Item 4 text', 'Full-Stack Media builds campaigns paused until you say go live.']]],
  ['The close', [
    ['close_title', 'Heading', 'This is happening\nwith or without you.'],
    ['close_text', 'Text', "You're not behind in AI. You're just not deep enough in the game yet. *The business is built. The workforce is ready.* The ones who start now are the ones who will reap the rewards in 2027 and beyond.", B],
    ['now_title', 'Left side', 'IF YOU BOOK TODAY'], ['now_text', 'Left text', 'Your AI workforce is set up for you and you start selling while everyone else is still asking what AI agents are.'],
    ['later_title', 'Right side', 'IF YOU WAIT'], ['later_text', 'Right text', 'Someone else in your market books this call, takes the clients you would have had, and you hear about it later.'],
    ['rest_text', 'Under the button', 'You can rest while your AI workforce does the rest.'], ['last_text', 'Last line', "Don't be the one who saw this and scrolled past."]]],
  ['Sign-up form', [
    ['form_label', 'Small label', 'Free live workshop'], ['form_title', 'Heading', 'Save your *free spot.*', EM],
    ['form_text', 'Text', 'We email you the Zoom link and a reminder before we go live.'],
    ['done_title', 'After they sign up', 'You are *registered.*', EM], ['done_text', 'After they sign up, text', 'Check your email for the Zoom link.']]]
];
const FIELDS = GROUPS.flatMap(([, list]) => list), BY = new Map(FIELDS.map(f => [f[0], f]));
const valueKey = k => 'page_' + k;

const safe = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function draw([, , , mark, kind], text) {
  if (kind === 'list') return text.split('\n').map(x => x.trim()).filter(Boolean).map(x => `<li>${safe(x)}</li>`).join('');
  const [a, b] = mark || ['', ''];
  return safe(text).replace(/\*([^*\n]+)\*/g, `${a}$1${b}`).replace(/\n/g, '<br>');
}
// { key: html } for views.workshop. Anything not changed is the page's own wording.
const html = (copy = {}) => Object.fromEntries(FIELDS.map(f => [f[0], draw(f, copy[f[0]] ?? f[2])]));

const stored = async db => new Map((await rows(db, "SELECT id,key,value FROM custom_values WHERE scope='global' AND key=ANY($1)", [FIELDS.map(f => valueKey(f[0]))])).map(r => [r.key.slice(5), r]));
const revOf = map => require('node:crypto').createHash('sha1').update(JSON.stringify([...map].map(([k, r]) => [k, r.value]).sort())).digest('hex').slice(0, 12);

// ---------- Questions ----------
const TYPES = { TEXT: 'Short answer', LARGE_TEXT: 'Long answer', RADIO: 'Pick one', CHECKBOX: 'Pick any', NUMERICAL: 'Number', DATE: 'Date' };
const MAX_QUESTIONS = 10;
const formOf = async db => { const r = await first(db, "SELECT value FROM platform_settings WHERE key='workshop_form'"); try { return r ? JSON.parse(r.value) : []; } catch { return []; } };
async function questions(db) {
  const form = await formOf(db); if (!form.length) return [];
  const defs = new Map((await rows(db, 'SELECT * FROM custom_fields WHERE id=ANY($1) AND deleted_at IS NULL', [form.map(x => x.id)])).map(d => [String(d.id), d]));
  return form.filter(x => defs.has(String(x.id))).map(x => ({ ...defs.get(String(x.id)), required: !!x.required }));
}
// The answers in a posted form as { 'registration.key': value }. A missing or bad one is a 400 that names the question.
async function answers(db, body) {
  const out = {};
  for (const q of await questions(db)) {
    const raw = body['q_' + q.id], empty = raw == null || (Array.isArray(raw) ? !raw.length : !String(raw).trim());
    if (empty) { if (q.required) fail(400, `Please answer: ${q.name}`); continue; }
    out[`${q.model}.${q.key}`] = cv.fields.validate(q, raw);
  }
  return out;
}

// Puts each guest's answers on the guest, from their newest sign-up that has any. guests: [{ reg }] or [{ contact }].
async function addAnswers(system, guests) {
  const ids = k => guests.map(g => g[k]).filter(Boolean);
  const got = await rows(system.pool, `SELECT id,contact_id,custom_fields_enc AS x FROM registrations WHERE custom_fields_enc IS NOT NULL AND (id=ANY($1::bigint[]) OR contact_id=ANY($2::bigint[])) ORDER BY id`, [ids('reg'), ids('contact')]);
  if (!got.length) return;
  const names = new Map((await cv.fields.list(system.pool, 'registration')).map(f => [f.key, f.name])), by = new Map();
  for (const r of got) { const a = JSON.parse(system.privacy.decrypt(r.x, 'registrations.custom_fields')); for (const k of ['r' + r.id, 'c' + r.contact_id]) by.set(k, a); }
  for (const g of guests) { const a = by.get(g.reg ? 'r' + g.reg : 'c' + g.contact); if (a) g.answers = Object.entries(a).filter(([k]) => names.has(k)).map(([k, v]) => [names.get(k), [].concat(v).join(', ')]); }
}

// What the public page needs, for views.workshop's extra argument.
async function forPage(db) {
  const copy = Object.fromEntries([...await stored(db)].map(([k, r]) => [k, r.value]));
  if (Object.values(copy).some(v => v.includes('{{'))) { const ctx = await cv.context(db); for (const k of Object.keys(copy)) copy[k] = cv.render(copy[k], ctx, 'text').out; }
  return { copy, questions: await questions(db) };
}

// ---------- Show-up emails ----------
const WHEN = { confirm: 'Straight after sign-up', confirm_later: 'Straight after sign-up, if Zoom is slow with the link', confirm_sms: 'Straight after sign-up', day_before: 'The day before',
  hour_email: 'An hour before', hour_sms: 'An hour before', now_email: 'As it starts', now_sms: 'As it starts', thanks: 'After, if they came', missed: 'After, if they missed it' };
const NEEDS = { confirm: '{{join_url}}', confirm_sms: '{{join_url}}', day_before: '{{join_url}}', hour_email: '{{join_url}}', hour_sms: '{{join_url}}', now_email: '{{join_url}}', now_sms: '{{join_url}}', thanks: '{{replay_url}}', missed: '{{replay_url}}' };
const flow = db => first(db, `SELECT w.*,v.def AS live FROM workflows w LEFT JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version WHERE w.sys='workshop_journey' AND w.status<>'archived'`);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b); // both come from jsonb, which orders keys itself
const messages = def => Object.keys(WHEN).filter(k => ['send_email', 'send_sms'].includes(def?.steps?.[k]?.type)).map(k => {
  const s = def.steps[k]; return { id: k, when: WHEN[k], text: s.type === 'send_sms', subject: s.config.subject || '', body: s.config.body || '', template: s.config.template_id || '' }; });
const upcoming = db => rows(db, "SELECT id,title,starts_at,timezone,journey,registration_open FROM workshops WHERE status='scheduled' AND starts_at>now() ORDER BY starts_at");

async function saveMessage(system, b) {
  const w = await flow(system.pool) || fail(404), def = structuredClone(w.draft), s = def.steps[b.step];
  if (!Object.hasOwn(WHEN, b.step || '') || !s) fail(404);
  if (w.status === 'published' && !same(w.draft, w.live)) fail(409, 'This sequence has changes waiting in Workflows. Publish them there first.');
  const body = String(b.body || '').replace(/\r\n/g, '\n').trim(), subject = String(b.subject || '').trim(), need = NEEDS[b.step];
  if (!body || body.length > 5000) fail(400, 'Write a message of up to 5,000 characters.');
  if (s.type === 'send_email' && (!subject || subject.length > 200)) fail(400, 'Write a subject of up to 200 characters.');
  if (need && !body.includes(need)) fail(400, `Keep ${need} in this message. It is the link people use.`);
  s.config = { ...s.config, body, template_id: '', ...(s.type === 'send_email' ? { subject } : {}) };
  await platform().outbox.checkTemplateRefs(system.pool, [subject, body].join(' '));
  const { errors } = await wf().saveDraft(system.pool, w.id, { def });
  if (w.status !== 'draft') await publish(system, w.id); else if (errors.length) fail(400, errors[0].msg);
}
const wf = () => require('./workflows'), platform = () => require('./platform');
async function publish(system, id) { const { errors } = await wf().publish(system.pool, id, { confirm: true }); if (errors.length) fail(400, errors[0].msg); }

// On: the sequence is live, every coming session uses it, and people already signed up join at the next message due.
async function turnOn(system) {
  if (!await require('./mail').inviteSender(system)) fail(409, 'Connect an email service first. Until then nobody would get these emails.');
  const w = await flow(system.pool) || fail(404);
  if (w.status === 'paused') await wf().setStatus(system.pool, w.id, 'resume'); else if (w.status !== 'published') await publish(system, w.id);
  let sessions = 0, guests = 0;
  for (const s of await upcoming(system.pool)) {
    if (!s.journey) await require('./workshops').save(system, s.id, { journey: 'yes' });
    sessions++; guests += await wf().joinJourney(system, w.id, s.id);
  }
  return { sessions, guests };
}
async function turnOff(system) {
  const w = await flow(system.pool) || fail(404);
  for (const s of await rows(system.pool, "SELECT id FROM workshops WHERE journey AND status IN ('draft','scheduled')")) await require('./workshops').save(system, s.id, { journey: 'no' });
  if (w.status === 'published') await wf().setStatus(system.pool, w.id, 'pause');
}

// ---------- The console screen ----------
async function load(system) {
  const db = system.pool, have = await stored(db), w = await flow(db), sessions = await upcoming(db), form = await questions(db);
  const dated = sessions.length ? null : await first(db, 'SELECT starts_at,title FROM workshop_dates WHERE starts_at>now() ORDER BY starts_at LIMIT 1');
  return { groups: GROUPS.map(([name, list]) => ({ name, changed: list.filter(f => have.has(f[0]) && have.get(f[0]).value !== f[2]).length,
      fields: list.map(([key, label, text, mark, kind]) => ({ key, label, value: have.get(key)?.value ?? text, long: kind === 'list' || text.length > 60 || text.includes('\n'), mark: !!mark, list: kind === 'list' })) })),
    rev: revOf(have), types: TYPES, questions: form, master: await require('./funnels').master(db), session: sessions[0] || null, dated,
    texts: !(await require('../engine/messaging/adapters').adapters(system)).sms.log,
    emails: { on: w?.status === 'published' && (!sessions.length || sessions.every(s => s.journey)), id: w?.id, list: messages(w?.draft) } };
}
async function saveCopy(pool, b, actor) {
  const changed = await transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('workshop_page',0))");
    const have = await stored(db); let n = 0;
    if (b.rev !== revOf(have)) fail(409, 'Someone else changed this page while you had it open. Reload to see their version.');
    for (const [key, label, text] of FIELDS) {
      if (typeof b[key] !== 'string') continue;
      const value = b[key].replace(/\r\n/g, '\n').trim(), cur = have.get(key);
      if (value === (cur?.value ?? text)) continue;
      if (value.length > 1000) fail(400, `${label} can be up to 1,000 characters.`);
      if (!value && /^(?:hero_title|main_button|form_title)$/.test(key)) fail(400, `${label} cannot be empty.`);
      await cv.checkRefs(db, value);
      await cv.saveIn(db, { id: cur?.id, name: 'Page ' + key.replace(/_/g, ' '), value }, { actor, viaWorkflow: true }); n++;
    }
    return n;
  });
  if (changed) cv.invalidate(pool, 'global');
  return changed;
}
const resetCopy = async (pool, b, actor) => { const g = GROUPS.find(x => x[0] === b.group) || fail(404); return saveCopy(pool, { rev: b.rev, ...Object.fromEntries(g[1].map(f => [f[0], f[2]])) }, actor); };
async function setForm(db, list) { await db.query("INSERT INTO platform_settings(key,value) VALUES('workshop_form',$1) ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()", [JSON.stringify(list)]); }
async function changeForm(pool, change) {
  await transaction(pool, async db => { await db.query("SELECT pg_advisory_xact_lock(hashtextextended('workshop_form',0))"); await setForm(db, change(await formOf(db))); });
}
async function saveQuestion(pool, b, actor) {
  const on = (await formOf(pool)).map(x => String(x.id)), required = b.required === 'on';
  if (b.id && !on.includes(String(b.id))) fail(404);
  // A question taken off the form and added again picks up its old field, and the answers it already holds.
  const back = b.id ? null : await first(pool, "SELECT id FROM custom_fields WHERE model='registration' AND deleted_at IS NULL AND lower(name)=lower($1) AND data_type=$2 AND NOT id=ANY($3::bigint[])", [String(b.name || '').trim(), String(b.data_type || ''), on]);
  const id = b.id || back?.id || null;
  if (!b.id && (await questions(pool)).length >= MAX_QUESTIONS) fail(400, `The form can have up to ${MAX_QUESTIONS} questions.`);
  const cur = id && await first(pool, `SELECT *,${cv.REV} FROM custom_fields WHERE id=$1`, [id]);
  if (!id && !Object.hasOwn(TYPES, b.data_type || '')) fail(400, 'Pick how people answer.');
  const f = await cv.fields.save(pool, { id, model: 'registration', name: b.name, data_type: cur ? undefined : b.data_type, options: b.options, query_key: cur?.query_key, capture: cur?.capture, placeholder: cur?.placeholder }, { actor, rev: cur?.rev });
  await changeForm(pool, list => b.id ? list.map(x => String(x.id) === String(id) ? { id: x.id, required } : x) : [...list, { id: Number(f.id), required }]);
}
// Off the form only: the question and every answer already given are kept.
const removeQuestion = (pool, id) => changeForm(pool, list => list.filter(x => String(x.id) !== String(id)));
const moveQuestion = (pool, id) => changeForm(pool, list => { const i = list.findIndex(x => String(x.id) === String(id)); if (i > 0) [list[i - 1], list[i]] = [list[i], list[i - 1]]; return list; });

const BASE = '/admin/workshops/page';
async function post(system, path, b, actor) {
  if (!path.startsWith(BASE + '/')) return null;
  const { pool } = system, done = (line, hash = '') => ({ location: BASE + hash, line });
  switch (path.slice(BASE.length + 1)) {
    case 'copy': { const n = await saveCopy(pool, b, actor); return done(n ? `Saved. ${n} ${n === 1 ? 'change is' : 'changes are'} on the page now.` : 'Nothing was changed.'); }
    case 'reset': await resetCopy(pool, b, actor); return done('The original words are back.');
    case 'question': await saveQuestion(pool, b, actor); return done('Question saved. It is on the form now.', '#form');
    case 'question/remove': await removeQuestion(pool, b.id); return done('Question removed from the form. Answers already given are kept.', '#form');
    case 'question/up': await moveQuestion(pool, b.id); return done('Moved up.', '#form');
    case 'message': await saveMessage(system, b); return done('Message saved.', '#emails');
    case 'emails/on': { const r = await turnOn(system); return done(`Show-up emails are on.${r.guests ? ` ${r.guests} ${r.guests === 1 ? 'person' : 'people'} already signed up will get the ones still to come.` : ''}`, '#emails'); }
    case 'emails/off': await turnOff(system); return done('Show-up emails are off.', '#emails');
    case 'use': await require('./funnels').setDefault(pool, null, actor); return done('Every creator link opens this page now.');
  }
  return fail(404);
}
module.exports = { GROUPS, FIELDS, html, forPage, answers, addAnswers, load, post, BASE };
