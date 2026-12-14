// The workflow builder at /admin/workflows: its page and the JSON API its canvas (frontend/workflows) talks to.
// Owner only: engine-routes.admin runs behind the admin cookie, and server.js checks CSRF on every POST before it gets here.
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { first, rows, fail } = require('../../../backend/lib/store');
const wf = require('../../../backend/lib/workflows');
const { shell } = require('./admin-views');
const { escape: e } = require('../../../backend/lib/portal-views');

const idOf = v => /^\d{1,18}$/.test(String(v ?? '')) ? String(v) : fail(400, 'Choose a valid record.');
// Static files are cached for a day, so each URL carries a hash of the file: a new build reaches owners at once.
const asset = ext => { const f = path.join(__dirname, '..', 'frontend', 'workflows', `builder.${ext}`);
  return `/workflows/builder.${ext}?v=${crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex').slice(0, 12)}`; };
const ASSETS = { css: asset('css'), js: asset('js') };

function page(csrf, w) {
  const root = `<link rel="stylesheet" href="${ASSETS.css}"><div id="wf-root" data-csrf="${e(csrf)}"${w ? ` data-id="${e(w.id)}"` : ''}></div><script type="module" src="${ASSETS.js}"></script>`;
  return w ? shell(w.name, root, 'workflows', csrf, ['/admin/workflows', 'Workflows'])
    : shell('Workflows', `<header class="ph"><div><h1>Workflows</h1></div></header>${root}`, 'workflows', csrf);
}

async function catalog(s) {
  const { pool } = s, events = new Map();
  for (const t of Object.values(wf.TRIGGERS)) if (!events.has(t.event)) events.set(t.event, t.label);
  events.set('zoom.connected', 'Join link ready');
  const [templates, endpoints, workshops, customValues, creators, workflows] = await Promise.all([
    rows(pool, 'SELECT id::text,name,channel FROM message_templates WHERE deleted_at IS NULL ORDER BY name'),
    rows(pool, "SELECT id::text,name FROM webhook_endpoints WHERE partner_app_id IS NULL AND status='active' ORDER BY name"),
    rows(pool, "SELECT id::text,title,starts_at FROM workshops WHERE status IN ('draft','scheduled') ORDER BY starts_at NULLS LAST,id LIMIT 200"),
    rows(pool, 'SELECT id::text,name,key FROM custom_values ORDER BY name'),
    // Codes only: display names are sealed and the filter matches on the id.
    rows(pool, "SELECT id::text,code FROM creators WHERE status='active' ORDER BY code LIMIT 1000"),
    rows(pool, "SELECT id::text,name,status FROM workflows WHERE status<>'archived' ORDER BY name")
  ]);
  return {
    triggers: Object.fromEntries(Object.entries(wf.TRIGGERS).map(([k, t]) => [k, { label: t.label, event: t.event, filters: t.filters, workshop: t.workshop, contact: t.contact, creator: t.creator }])),
    steps: Object.fromEntries(Object.entries(wf.STEPS).map(([k, t]) => [k, { group: t.group, label: t.label, contact: !!t.contact, sends: t.sends || '' }])),
    facts: wf.FACTS, ops: wf.OPS, topics: wf.TOPICS, events: [...events],
    options: { templates, endpoints, workshops, customValues, creators, workflows }
  };
}

async function detail(s, id) {
  const { pool } = s, w = await wf.get(pool, id);
  const [versions, runs, here, passed, latest, ctx] = await Promise.all([
    wf.versions(pool, id),
    rows(pool, `SELECT r.id::text,r.version,r.status,r.step,r.wake_at,r.started_at,r.ended_at,r.why,r.contact_id::text AS contact,c.code AS creator
      FROM workflow_runs r LEFT JOIN creators c ON c.id=r.creator_id WHERE r.workflow_id=$1 ORDER BY r.started_at DESC,r.id DESC LIMIT 200`, [id]),
    rows(pool, "SELECT step,count(*)::int AS n FROM workflow_runs WHERE workflow_id=$1 AND status IN ('waiting','running') AND step IS NOT NULL GROUP BY step", [id]),
    rows(pool, `SELECT l.step,count(DISTINCT l.run_id)::int AS n FROM workflow_log l JOIN workflow_runs r ON r.id=l.run_id
      WHERE r.workflow_id=$1 AND l.step IS NOT NULL GROUP BY l.step`, [id]),
    first(pool, 'SELECT (w.draft IS DISTINCT FROM v.def) AS changed FROM workflows w JOIN workflow_versions v ON v.workflow_id=w.id AND v.version=w.version WHERE w.id=$1', [id]),
    wf.publishContext(pool)
  ]);
  const counts = {};
  for (const r of here) (counts[r.step] ||= {}).here = r.n;
  for (const r of passed) (counts[r.step] ||= {}).passed = r.n;
  return {
    workflow: { id: String(w.id), sys: w.sys || '', name: w.name, folder: w.folder || '', status: w.status, version: w.version, def: wf.cleanDef(w.draft) || wf.blankDef() },
    changed: latest ? latest.changed : w.version === 0, errors: wf.validate(w.draft, { ...ctx, workflowId: id, confirm: true }), versions, runs, counts
  };
}

async function api(s, rest, body) {
  const { pool } = s;
  let m;
  if (rest === '') {
    if (!body) {
      const [list, cat] = await Promise.all([wf.list(pool), catalog(s)]);
      return { workflows: list.map(w => ({ ...w, id: String(w.id) })), catalog: cat };
    }
    return { id: String(await wf.create(pool, { name: body.name, folder: body.folder, copyOf: body.from ? idOf(body.from) : undefined })) };
  }
  if ((m = /^\/runs\/(\d{1,18})$/.exec(rest))) {
    if (!body) return wf.runDetail(s, m[1]);
    if (body.action === 'stop') await wf.stopRun(s, m[1]);
    else if (body.action === 'skip') await wf.skipWait(pool, m[1]);
    else fail(400);
    return {};
  }
  if (!(m = /^\/(\d{1,18})$/.exec(rest))) fail(404);
  const id = m[1];
  if (!body) return detail(s, id);
  switch (body.action) {
    case 'save': return wf.saveDraft(pool, id, { name: body.name, folder: body.folder, def: body.def });
    case 'folder': await wf.saveDraft(pool, id, { folder: body.folder, def: (await wf.get(pool, id)).draft }); return {};
    case 'publish': return wf.publish(pool, id, { confirm: body.confirm === true });
    case 'pause': case 'resume': case 'archive': await wf.setStatus(pool, id, body.action); return {};
    case 'restore': await wf.copyVersionToDraft(pool, id, idOf(body.version)); return {};
    case 'test': return wf.simulate(s, (await wf.get(pool, id)).draft, idOf(body.contact));
  }
  fail(400);
}

// null hands the request back to the form routes in engine-routes (create, append, publish, pause, resume).
async function route(s, tail, query, csrf, body) {
  if (tail === '/api' || tail.startsWith('/api/')) {
    try { return { json: await api(s, tail.slice(4), body) }; }
    catch (err) { if (err.status >= 400 && err.status < 500) return { status: err.status, json: { error: err.publicMessage || 'That did not work. Reload and try again.' } }; throw err; }
  }
  if (body) return null;
  if (tail === '' && !query.has('id')) return { html: page(csrf) };
  const id = tail === '' ? idOf(query.get('id')) : (/^\/(\d{1,18})$/.exec(tail) || fail(404))[1];
  return { html: page(csrf, await wf.get(s.pool, id)) };
}

module.exports = { route, api, catalog, detail };
