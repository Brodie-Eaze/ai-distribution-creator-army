// Workflows in the redesigned console: sentence rows, a vertical flow builder and run history, on the same engine as the full builder.
// Only what the engine really does is offered here. Branches, splits and the advanced steps stay in the full builder (?view=classic).
// The two money rules (commission hold and payouts) are built into the system, so they are shown fixed and have no switch that works.
const { rows, first, fail } = require('../../../backend/lib/store');
const wf = require('../../../backend/lib/workflows');
const rules = require('../../../backend/lib/rules');
const { MERGE_FIELDS } = require('../../../backend/lib/platform').outbox;
const { e, json, day, clock } = require('./console-shell');
const { spark } = require('./console-views-more');
const { tabs } = require('./console-team');

const MONEY_NOTE = 'Money rules are fixed. The system never moves money.';
// Steps the console builder can edit. Everything else the engine runs is shown and kept, never rewritten here.
const EDITABLE = { wait: 'Wait', send_email: 'Send email', send_sms: 'Send SMS', notify_creator: 'Tell the creator', notify_owner: 'Tell you', add_tag: 'Add a tag', remove_tag: 'Remove a tag' };
const TRIGGER = t => wf.TRIGGERS[t]?.label || 'Not set';
const OFF = new Set(['draft', 'paused']);

// Templates are real drafts: each one starts off and publishes only when the owner turns it on.
const mk = (id, type, config, next = null) => ({ id, type, config, next });
const TEMPLATES = [
  ['Welcome a new creator', 'Tell a creator in the app as soon as you approve them.', 'creator_approved', { s1: mk('s1', 'notify_creator', { topic: 'welcome', channels: ['in_app'], templates: {} }) }, 's1'],
  ['Tell the creator about a sale', 'Tell a creator when a sale comes from their link.', 'sale_made', { s1: mk('s1', 'notify_creator', { topic: 'sale', channels: ['in_app'], templates: {} }) }, 's1'],
  ['Alert me on a new sale', 'Get an alert and an email when a sale is made.', 'sale_made', { s1: mk('s1', 'notify_owner', { text: 'A new sale came in.', email: true }) }, 's1'],
  ['Follow up no-shows', 'Wait two hours, then send your follow-up email.', 'no_show', { s1: mk('s1', 'wait', { kind: 'duration', amount: 2, unit: 'hours' }, 's2'), s2: mk('s2', 'send_email', { template_id: '' }) }, 's1'],
  ['Thank people who attended', 'Wait an hour after a workshop, then send your thank-you email.', 'attended', { s1: mk('s1', 'wait', { kind: 'duration', amount: 1, unit: 'hours' }, 's2'), s2: mk('s2', 'send_email', { template_id: '' }) }, 's1'],
  ['Blank', 'Start with a trigger and add steps yourself.', 'registered', {}, null]
];

// Steps in flow order from the start, following next. A branching step ends the straight line, so the page says so.
function flow(def) {
  const out = []; let at = def?.start, branched = false;
  for (let i = 0; i < 60 && at && def.steps[at]; i++) {
    const s = def.steps[at]; out.push(s);
    if (s.branches?.length || s.paths?.length || s.type === 'goto') branched = true;
    at = s.next;
  }
  return { steps: out, branched };
}
const label = s => s.name || wf.STEPS[s.type]?.label || s.type;

async function stats(s) {
  const [runs, last, sale, hold, money] = await Promise.all([
    rows(s.pool, "SELECT workflow_id,(started_at AT TIME ZONE 'UTC')::date AS d,count(*)::int n FROM workflow_runs WHERE started_at>now()-interval '30 days' GROUP BY 1,2"),
    rows(s.pool, 'SELECT workflow_id,max(started_at) AS at FROM workflow_runs GROUP BY 1'),
    first(s.pool, `SELECT count(*) FILTER (WHERE p.ts>now()-interval '30 days')::int n, max(p.ts) AS at FROM commissions c JOIN payments p ON p.id=c.payment_id`),
    first(s.pool, `SELECT count(*) FILTER (WHERE p.ts BETWEEN now()-interval '${rules.COMMISSION_HOLD_DAYS + 30} days' AND now()-interval '${rules.COMMISSION_HOLD_DAYS} days')::int n,
      max(p.ts + interval '${rules.COMMISSION_HOLD_DAYS} days') FILTER (WHERE p.ts + interval '${rules.COMMISSION_HOLD_DAYS} days' <= now()) AS at FROM commissions c JOIN payments p ON p.id=c.payment_id`),
    rows(s.pool, `SELECT 'sale' AS workflow_id,(p.ts AT TIME ZONE 'UTC')::date AS d,count(*)::int n FROM commissions c JOIN payments p ON p.id=c.payment_id WHERE p.ts>now()-interval '30 days' GROUP BY 2
      UNION ALL SELECT 'hold',((p.ts + interval '${rules.COMMISSION_HOLD_DAYS} days') AT TIME ZONE 'UTC')::date,count(*)::int FROM commissions c JOIN payments p ON p.id=c.payment_id
      WHERE p.ts BETWEEN now()-interval '${rules.COMMISSION_HOLD_DAYS + 30} days' AND now()-interval '${rules.COMMISSION_HOLD_DAYS} days' GROUP BY 2`)
  ]);
  const t = await require('../../../backend/engine/attribution/terms').at(s.pool);
  return { runs: [...runs, ...money], last: new Map(last.map(r => [String(r.workflow_id), r.at])), sale, hold, terms: { pct: t.bp / 100, hold: t.holdMs / 864e5 } };
}
// 30 days into 10 buckets of 3 days, oldest first, so a quiet workflow draws a flat line instead of nothing.
function series(list, id) {
  const v = Array(10).fill(0), now = Date.now();
  for (const r of list) if (String(r.workflow_id) === id) { const age = Math.floor((now - new Date(r.d).getTime()) / 864e5); if (age >= 0 && age < 30) v[9 - Math.floor(age / 3)] += r.n; }
  return v;
}

const chips = steps => { const shown = steps.slice(0, 4).map(s => `<span class="wf-c">${e(label(s))}</span>`).join('<span aria-hidden="true">·</span>'); return shown + (steps.length > 4 ? `<span class="wf-lk">+${steps.length - 4} more</span>` : ''); };
const sw = (name, on, text, disabled = false, extra = '') => `<input class="sw" type="checkbox" role="switch" aria-checked="${on}" aria-label="${e(text)}"${on ? ' checked' : ''}${disabled ? ' disabled title="Money rules are fixed"' : ''} ${name}${extra}>`;
const when = at => at ? `${day(at)}` : 'Never';

async function listPage(s, csrf, said) {
  const [list, st] = await Promise.all([wf.list(s.pool), stats(s)]);
  const live = list.filter(w => w.status !== 'archived');
  const defs = new Map((await rows(s.pool, "SELECT id,draft FROM workflows WHERE status<>'archived'")).map(r => [String(r.id), r.draft]));
  const row = w => {
    const id = String(w.id), { steps } = flow(defs.get(id)), on = w.status === 'published', n = series(st.runs, id).reduce((a, b) => a + b, 0);
    return `<div class="wf-r${on ? '' : ' off'}" data-wf="${id}" data-href="/admin/workflows/${id}"><div class="wf-s">When <span class="wf-c tr">${e(TRIGGER(w.trigger))}</span>${steps.length ? ' →' : ''}${chips(steps)}${w.status === 'draft' ? '<span class="wf-lk">Draft</span>' : ''}</div>
<div class="wf-run">${spark(series(st.runs, id), 80, 22)}<span>${n}</span></div><div class="wf-last">${e(when(st.last.get(id)))}</div>${sw(`data-wfsw="${id}" data-name="${e(w.name)}" data-sends="${steps.some(x => ['send_email', 'send_sms'].includes(x.type)) ? 1 : 0}"`, on, `${w.name} on`)}</div>`;
  };
  const fixed = (id, trigger, steps, n, at) => `<div class="wf-r" data-wf="${id}" data-href="/admin/workflows/rule-${id}"><div class="wf-s">When <span class="wf-c tr">${e(trigger)}</span> →${steps.map(x => `<span class="wf-c">${e(x)}</span>`).join('<span aria-hidden="true">·</span>')}<span class="wf-lk">Money rule, fixed</span></div>
<div class="wf-run">${spark(series(st.runs, id), 80, 22)}<span>${n}</span></div><div class="wf-last">${e(when(at))}</div>${sw('', true, `${trigger} is always on`, true)}</div>`;
  return `<section class="screen" id="s-workflows"><div class="wrap">${tabs('workflows')}
<div class="ph"><div><h1>Workflows</h1></div><div class="acts"><a class="kb kb-g" href="/admin/workflows?view=classic">Full builder</a><button class="kb kb-p" type="button" id="wfNew" aria-controls="wfTpl">New workflow</button></div></div>
<p class="v-said" id="wfSaid" role="status"${said ? '' : ' hidden'}>${said ? `<span>${e(said)}</span>` : ''}</p>
<div class="wf-head" aria-hidden="true"><span>Workflow</span><span>Runs, 30 days</span><span>Last run</span><span>On</span></div>
<div id="wfList">${live.map(row).join('')}${fixed('sale', 'A sale is made through a creator link', [`Credit the creator ${st.terms.pct}%`, `Hold ${st.terms.hold} days`], st.sale.n, st.sale.at)}${fixed('hold', 'The hold ends', ['Mark commission payable', 'Tell you'], st.hold.n, st.hold.at)}</div>
</div></section>
<dialog id="wfTpl" class="v-sheet" aria-labelledby="wfTplT"><div class="v-sh"><button class="kp-x" type="button" data-close aria-label="Close">×</button><p class="v-k">Workflows</p><h2 id="wfTplT">Start from a template</h2>
<div id="wfTplL">${TEMPLATES.map((t, i) => `<button class="wf-tpl" type="button" data-tpl="${i}"><span><b>${e(t[0])}</b><small>${e(t[1])}</small></span><span aria-hidden="true">›</span></button>`).join('')}</div></div></dialog>
<script type="application/json" id="cx-wf">${json({ csrf, list: true })}</script>`;
}

// What a locked rule shows: its sentence and steps from the real constants, nothing to edit.
function fixedPage(kind, csrf, st) {
  const r = st[kind], runs = `${r.n} ${r.n === 1 ? 'run' : 'runs'} in the last 30 days${r.at ? ' · last ' + day(r.at) : ''}`;
  const sale = kind === 'sale', steps = sale ? [['Credit the creator', `${st.terms.pct}% of the cash collected, net of Stripe fees`], ['Hold', `${st.terms.hold} days`], ['Tell you', 'A commission is held for this creator']]
    : [['Mark commission payable', 'The hold has passed'], ['Tell you', 'A commission is ready to pay']];
  return `<section class="screen" id="s-workflows"><div class="wrap">${tabs('workflows')}<a class="wf-back" href="/admin/workflows">‹ Workflows</a>
<div class="wf-bh"><div><h1>When ${sale ? 'a sale is made through a creator link' : 'the hold ends'}</h1><p>${e(runs)}</p></div><div class="wf-ba"><label class="wf-onl">${sw('', true, 'Always on', true)}On</label></div></div>
<div class="wf-g"><div class="wf-flow"><div class="wf-n trg"><span class="wf-i">When</span><span class="wf-nt"><small>Trigger</small><b>${sale ? 'A sale is made through a creator link' : 'The hold ends'}</b></span></div>
${steps.map(([t, sub], i) => `<div class="wf-l"></div><div class="wf-n"><span class="wf-i">${i + 1}</span><span class="wf-nt"><small>${e(sub)}</small><b>${e(t)}</b></span></div>`).join('')}</div>
<aside class="wf-p"><p class="v-k">Fixed</p><h3>Nothing to edit here</h3><p class="wf-hint">${MONEY_NOTE}</p></aside></div></div></section>`;
}

const runList = runs => runs.length ? `<div class="wf-h"><ul>${runs.map(r => {
  const st = r.status === 'done' ? ['', 'Done'] : r.status === 'failed' ? ['fl', 'Failed'] : ['sk', r.status === 'waiting' ? 'Waiting' : r.status === 'running' ? 'Running' : 'Stopped'];
  return `<li><span>${e(day(r.started_at))} ${e(clock(r.started_at))}</span><span>Run ${e(r.id)}${r.why ? `<span class="w wf-wb">${e(String(r.why).slice(0, 140))}</span>` : ''}</span><span class="wf-st ${st[0]}"><i></i>${st[1]}</span></li>`; }).join('')}</ul></div>` : '<p class="wf-hint">No runs yet.</p>';

async function builderPage(s, id, csrf, said) {
  const rule = /^rule-(sale|hold)$/.exec(String(id));
  if (rule) return fixedPage(rule[1], csrf, await stats(s));
  const w = await wf.get(s.pool, id), def = wf.cleanDef(w.draft) || wf.blankDef();
  const [runs, templates, stat] = await Promise.all([wf.runs(s.pool, id, 50), rows(s.pool, 'SELECT id::text,name,channel,subject,body,locked FROM message_templates WHERE deleted_at IS NULL ORDER BY name'), stats(s)]);
  const n = series(stat.runs, String(id)).reduce((a, b) => a + b, 0), { branched } = flow(def), on = w.status === 'published';
  // unpublished: the draft differs from the version that runs, so the builder offers Publish changes from the first load (console-controls.md 2).
  const live = w.version ? await first(s.pool, 'SELECT def FROM workflow_versions WHERE workflow_id=$1 AND version=$2', [w.id, w.version]) : null;
  const unpublished = !!live && JSON.stringify(wf.cleanDef(live.def)) !== JSON.stringify(def);
  const data = { csrf, id: String(w.id), def, status: w.status, unpublished, templates, branched, topics: wf.TOPICS, editable: EDITABLE, merge: MERGE_FIELDS, triggers: Object.entries(wf.TRIGGERS).map(([k, t]) => [k, t.label]),
    labels: Object.fromEntries(Object.entries(wf.STEPS).map(([k, t]) => [k, t.label])) };
  return `<section class="screen" id="s-workflows"><div class="wrap">${tabs('workflows')}<a class="wf-back" href="/admin/workflows">‹ Workflows</a>
<div class="wf-bh"><div><h1 id="wfT">${e(w.name)}</h1><p>${n} ${n === 1 ? 'run' : 'runs'} in the last 30 days · last ${e(when(stat.last.get(String(id))).toLowerCase())}</p></div>
<div class="wf-ba"><label class="wf-onl">${sw(`data-wfsw="${w.id}" data-name="${e(w.name)}" data-sends="${flow(def).steps.some(x => ['send_email', 'send_sms'].includes(x.type)) ? 1 : 0}"`, on, 'Workflow on')}<span id="wfOnT">${on ? 'On' : 'Off'}</span></label><button class="kb kb-g" type="button" data-wftest>Test run</button></div></div>
<p class="v-said" id="wfSaid" role="status"${said ? '' : ' hidden'}>${said ? `<span>${e(said)}</span>` : ''}</p>
<nav class="ptabs" aria-label="Workflow views"><a href="#" data-wftab="flow" class="on">Flow</a><a href="#" data-wftab="hist">Run history</a></nav>
<div id="wfFlowV"><div class="wf-g"><div class="wf-flow" id="wfFlow"></div><aside class="wf-p" id="wfP"></aside></div></div>
<div id="wfHistV" hidden>${runList(runs)}</div>
</div></section>
<script type="application/json" id="cx-wf">${json(data)}</script>`;
}

// ---- Writes. All return { json } for fetch callers. Only the signed in owner or staff with Settings access get this far.
const ok = (extra = {}) => ({ json: { ok: true, ...extra } });
const bad = error => ({ json: { ok: false, error } });
const isId = v => /^\d{1,18}$/.test(String(v ?? ''));
const parse = (v, fallback) => { if (typeof v !== 'string') return v ?? fallback; try { return JSON.parse(v); } catch { return fallback; } };

async function post(s, u, b) {
  const p = u.pathname;
  if (!p.startsWith('/admin/workflows/')) return null;
  if (p === '/admin/workflows/new') {
    const t = TEMPLATES[+b.template];
    if (!t) fail(400, 'Choose a template.');
    const id = await wf.create(s.pool, { name: t[0], folder: '' });
    await wf.saveDraft(s.pool, id, { name: t[0], def: { trigger: { type: t[2], filters: {} }, settings: { reenter: false }, start: t[4], steps: t[3] } });
    return ok({ id: String(id), url: `/admin/workflows/${id}` });
  }
  // The email or SMS a step sends, written in the builder panel. Same rules as the full builder; system messages stay locked.
  if (p === '/admin/workflows/message') {
    const channel = String(b.channel), name = String(b.name || '').trim(), subject = String(b.subject || '').trim(), body = String(b.body || '');
    if (!['email', 'sms'].includes(channel) || !name || name.length > 80 || !body.trim() || body.length > 10000 || (channel === 'email' && !subject) || subject.length > 200) fail(400, 'Add a subject and a message.');
    await require('../../../backend/lib/platform').outbox.checkTemplateRefs(s.pool, [subject, body].join(' '));
    if (isId(b.id)) {
      const r = await s.pool.query('UPDATE message_templates SET name=$2,subject=$3,body=$4,updated_at=now() WHERE id=$1 AND channel=$5 AND deleted_at IS NULL AND NOT locked', [b.id, name, channel === 'email' ? subject : null, body, channel]);
      if (!r.rowCount) fail(400, 'This message is locked or gone.');
      return ok({ id: String(b.id) });
    }
    const r = await first(s.pool, 'INSERT INTO message_templates(name,channel,subject,body) VALUES($1,$2,$3,$4) RETURNING id::text', [name, channel, channel === 'email' ? subject : null, body]);
    return ok({ id: r.id });
  }
  const m = /^\/admin\/workflows\/(\d{1,18})\/(save|toggle|test)$/.exec(p);
  if (!m) return null;
  const [, id, action] = m;
  // The classic form posts fields, not a builder definition: it goes on to the classic handler, which redirects (GAPS console-workflows).
  if (action === 'save' && b.trigger !== undefined) return null;
  if (action === 'save') {
    const def = parse(b.def, null); if (!def) fail(400, 'The workflow could not be read.');
    def.settings = { ...(def.settings || {}), reenter: !!def.settings?.reenter };
    const r = await wf.saveDraft(s.pool, id, { name: b.name, def });
    return ok({ errors: r.errors });
  }
  if (action === 'toggle') {
    const w = await wf.get(s.pool, id);
    if (b.on !== 'on') { if (w.status === 'published') await wf.setStatus(s.pool, id, 'pause'); return ok({ status: 'paused' }); }
    // Publish changes publishes the draft whatever the state; the switch alone resumes the published version.
    if (w.status === 'paused' && b.publish !== 'on') { await wf.setStatus(s.pool, id, 'resume'); return ok({ status: 'published' }); }
    if (w.status === 'published' && b.publish !== 'on') return ok({ status: 'published' });
    const r = await wf.publish(s.pool, id, { confirm: b.confirm === 'on' });
    return r.errors.length ? bad(r.errors[0].msg) : ok({ status: 'published' });
  }
  // Test run: the engine's own simulator on the newest real contact. It sends nothing and writes nothing.
  const c = await first(s.pool, 'SELECT id FROM contacts WHERE forgotten_at IS NULL ORDER BY id DESC LIMIT 1');
  if (!c) return bad('There is no one to test with yet. Register for a workshop first, then run the test.');
  const r = await wf.simulate(s, (await wf.get(s.pool, id)).draft, String(c.id));
  return ok({ trail: r.trail, errors: r.errors });
}

module.exports = { listPage, builderPage, post, TEMPLATES, EDITABLE };
