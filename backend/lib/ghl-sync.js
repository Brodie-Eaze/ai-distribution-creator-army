// Packet 6.6: read-only GoHighLevel sync. Reads form submissions, contacts and opportunities with the owner's
// Private Integration Token (integration 'ghl' in lib/platform.js) and never writes to GHL: the client below has one
// function, get(), with no method parameter, and a fixed path allowlist. Query names were confirmed with the GHL MCP
// describe_operation for get-forms-submissions (locationId, formId, startAt, endAt, limit<=100, page) and
// search-opportunity (locationId, pipelineId, limit, page). A won opportunity never creates money: Stripe is the only source.
const { transaction } = require('./db');
const { first, fail } = require('./store');
const { Store } = require('./store');
const platform = require('./platform');
const tracking = require('./tracking');

const BASE = 'https://services.leadconnectorhq.com', VERSION = '2021-07-28';
// GHL allows 100 requests per 10 s per location (research/ghl/integrations.md 5), so one request every 100 ms at most.
const SPACING_MS = 100, PAGE = 100, TIMEOUT_MS = 20000, LOCK = 724196406;
const PATHS = [/^\/forms\/submissions$/, /^\/contacts\/[\w-]{1,100}$/, /^\/opportunities\/search$/];
const EMAIL = /^[^\s@]{1,100}@[^\s@]{1,150}\.[^\s@]{2,40}$/;
const safe = (message, retryable = false) => Object.assign(new Error(message), { safe: message, retryable });
const safeError = e => e?.safe ? String(e.safe).slice(0, 200) : e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'The request timed out' : 'The request failed';
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [action, target, detail == null ? null : String(detail).slice(0, 500)]);
const ymd = d => new Date(d).toISOString().slice(0, 10);

// The only way out to GHL. Always GET; throws for any path outside the allowlist. Errors never carry the token or a body.
function client(cfg, { fetch: f = fetch, sleep = ms => new Promise(r => setTimeout(r, ms)) } = {}) {
  let last = 0;
  async function get(path, query = {}) {
    if (typeof path !== 'string' || !PATHS.some(r => r.test(path))) throw new Error('GHL path not allowed');
    const wait = last + SPACING_MS - Date.now();
    if (wait > 0) await sleep(wait);
    last = Date.now();
    const u = new URL(path, BASE);
    for (const [k, v] of Object.entries(query)) if (v != null && v !== '') u.searchParams.set(k, String(v));
    let res;
    try { res = await f(u, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(TIMEOUT_MS), headers: { Authorization: `Bearer ${cfg.token}`, Version: VERSION, Accept: 'application/json' } }); }
    catch (e) { throw safe(safeError(e), true); }
    if (res.status === 429) throw safe('GHL rate limit reached', true);
    if (res.status === 401 || res.status === 403) throw safe('GHL refused the token or its scopes');
    if (!res.ok) throw safe(`GHL answered ${res.status}`, res.status >= 500);
    try { return await res.json(); } catch { throw safe('GHL sent a reply that could not be read'); }
  }
  return Object.freeze({ get });
}

async function settings(system) {
  const { enabled, config } = await platform.integrations.config(system, 'ghl');
  return { enabled, cfg: config, forms: String(config.form_ids || '').split(',').map(s => s.trim()).filter(s => /^[\w-]{1,100}$/.test(s)) };
}
const state = pool => first(pool, 'SELECT start_on,synced_on,last_run_at,last_result FROM ghl_sync_state WHERE id=1');
// Owner picks the first sync date; there is no default.
async function setStartDate(system, value) {
  const v = typeof value === 'string' ? value.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v) || isNaN(new Date(v)) || ymd(v) !== v) fail(400, 'Pick a first sync date.');
  await transaction(system.pool, async db => {
    await db.query('UPDATE ghl_sync_state SET start_on=$1,synced_on=NULL WHERE id=1', [v]);
    await audit(db, 'ghl sync start date', '', v);
  });
}

// Console "Test": one submission read, nothing stored.
async function test(system, opts = {}) {
  const { cfg, forms } = await settings(system);
  if (!cfg.token || !cfg.location_id) fail(400, 'Fill in Private Integration Token, Location ID first.');
  try {
    await client(cfg, opts).get('/forms/submissions', { locationId: cfg.location_id, formId: forms[0], limit: 1 });
    await platform.integrations.mark(system, 'ghl', true);
    return { ok: true };
  } catch (e) { await platform.integrations.mark(system, 'ghl', false, safeError(e)); return { ok: false, error: safeError(e) }; }
}

function pageQuery(url) {
  try { return Object.fromEntries(new URL(String(url)).searchParams); } catch { return {}; }
}
function names(s) {
  const o = s.others || {}, [first_name = '', ...rest] = String(s.name || '').trim().split(/\s+/);
  return { first_name: String(o.first_name || first_name).slice(0, 80), last_name: String(o.last_name || rest.join(' ')).slice(0, 80) };
}
// One submission. Returns what happened: seen, no_email, linked, credited, review, uncredited.
async function importSubmission(system, store, api, cfg, formId, s) {
  const { pool, privacy } = system, sid = String(s?.id || '');
  if (!/^[\w-]{1,100}$/.test(sid) || await first(pool, 'SELECT 1 AS x FROM ghl_submissions WHERE id=$1', [sid])) return 'seen';
  const at = isNaN(new Date(s.createdAt)) ? new Date() : new Date(s.createdAt), email = String(s.email || '').trim().toLowerCase();
  if (!EMAIL.test(email)) {
    await pool.query('INSERT INTO ghl_submissions(id,form_id,submitted_at) VALUES($1,$2,$3) ON CONFLICT DO NOTHING', [sid, formId, at]);
    return 'no_email';
  }
  const ghl = /^[\w-]{1,100}$/.test(String(s.contactId || '')) ? (await api.get(`/contacts/${s.contactId}`))?.contact || {} : {};
  const pageUrl = s.others?.eventData?.page?.url, q = pageQuery(pageUrl);
  const person = { ...names(s), email, phone: String(s.others?.phone || ghl.phone || '').slice(0, 40) };
  // GHL gives no consent record for us, so none is assumed: marketing sends stay off for this contact until consent is captured.
  const linked = await transaction(pool, async db => {
    const c = await platform.contacts.upsert(db, system, { ...person, at, attribution: ghl.attributionSource || (pageUrl ? { url: pageUrl, ...q } : null) });
    // GHL's attributionSource and lastAttributionSource become ghl touches and set first and last attribution (spec 3.3 item 4).
    await tracking.attachGhl(db, system, { contactId: c.id, attributionSource: ghl.attributionSource, lastAttributionSource: ghl.lastAttributionSource, pageUrl, at });
    const reg = await first(db, 'SELECT id FROM registrations WHERE contact_id=$1 OR email_hmac=$2 ORDER BY ts,id LIMIT 1', [c.id, privacy.email(email)]);
    if (!reg) return { contactId: c.id };
    await db.query('UPDATE registrations SET contact_id=$2 WHERE id=$1 AND contact_id IS NULL', [reg.id, c.id]);
    await db.query('INSERT INTO ghl_submissions(id,form_id,contact_id,registration_id,submitted_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [sid, formId, c.id, reg.id, at]);
    return null;
  });
  if (!linked) return 'linked';
  // Same credit rule as /hooks/ghl/registered: credit only with a real 43 char click id from that creator, else review.
  const cid = /^[\w-]{43}$/.test(q.cid || '') ? q.cid : '';
  // at: the submission time, so the touch time and the click window are the person's, not the import's.
  // unlessExists: the live GHL hook may have registered them since the check above; that row is linked instead.
  const { id: regId, creator, existing } = await store.register({ ...person, creator_code: String(q.creator || '').slice(0, 100), utm: {}, source: 'ghl_sync' },
    require('./link-click').withPageClick({}, cid, q.creator), privacy.ip('ghl_sync'), { at, unlessExists: true });
  if (existing) return transaction(pool, async db => {
    await db.query('UPDATE registrations SET contact_id=$2 WHERE id=$1 AND contact_id IS NULL', [regId, linked.contactId]);
    await db.query('INSERT INTO ghl_submissions(id,form_id,contact_id,registration_id,submitted_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [sid, formId, linked.contactId, regId, at]);
    return 'linked';
  });
  // A crash between register and here is safe: the next run finds this registration by email and links it.
  return transaction(pool, async db => {
    const r = await first(db, "UPDATE registrations SET source='ghl_sync',contact_id=$2 WHERE id=$1 RETURNING needs_review", [regId, linked.contactId]);
    await db.query('INSERT INTO ghl_submissions(id,form_id,contact_id,registration_id,submitted_at) VALUES($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING', [sid, formId, linked.contactId, regId, at]);
    await platform.events.emit(db, { type: 'registration.created', dedupeKey: `reg:${regId}`, creatorId: creator?.id || null, contactId: linked.contactId, occurredAt: at, data: { source: 'ghl_sync' } });
    await audit(db, 'ghl registration import', String(regId), creator ? 'credited' : r.needs_review ? 'review' : 'uncredited');
    return creator ? 'credited' : r.needs_review ? 'review' : 'uncredited';
  });
}
// Mirror only. Links to a contact by email HMAC when GHL returns one; the email itself is not stored.
async function importOpportunity(system, o) {
  const oid = String(o?.id || '');
  if (!/^[\w-]{1,100}$/.test(oid)) return;
  const email = String(o.contact?.email || '').trim();
  const contactId = EMAIL.test(email) ? await platform.contacts.find(system.pool, system, email) : null;
  const value = Number(o.monetaryValue), cents = o.monetaryValue != null && Number.isFinite(value) ? Math.round(value * 100) : null;
  const str = (v, n) => v == null ? null : String(v).slice(0, n);
  await system.pool.query(`INSERT INTO ghl_opportunities(id,contact_id,pipeline_id,stage_id,status,monetary_value_cents,ghl_updated_at) VALUES($1,$2,$3,$4,$5,$6,$7)
    ON CONFLICT (id) DO UPDATE SET contact_id=COALESCE(EXCLUDED.contact_id,ghl_opportunities.contact_id),pipeline_id=EXCLUDED.pipeline_id,stage_id=EXCLUDED.stage_id,
      status=EXCLUDED.status,monetary_value_cents=EXCLUDED.monetary_value_cents,ghl_updated_at=EXCLUDED.ghl_updated_at,imported_at=now()`,
  [oid, contactId, str(o.pipelineId, 100), str(o.pipelineStageId, 100), str(o.status, 40), cents, isNaN(new Date(o.updatedAt)) ? null : new Date(o.updatedAt)]);
}

// One run at a time across servers (session advisory lock). Returns counts, { skipped: true } when another run holds the lock.
async function sync(system, { fetch: f, sleep, now = new Date() } = {}) {
  const { pool } = system, { enabled, cfg, forms } = await settings(system);
  if (!enabled) fail(409, 'Turn GoHighLevel on first.');
  const st = await state(pool);
  if (!st.start_on) fail(400, 'Pick a first sync date.');
  const lock = await pool.connect();
  try {
    if (!(await lock.query('SELECT pg_try_advisory_lock($1) AS ok', [LOCK])).rows[0].ok) return { skipped: true };
    const api = client(cfg, { fetch: f, sleep }), store = new Store(pool, system.privacy, system.env), until = ymd(now);
    const out = { submissions: 0, seen: 0, no_email: 0, linked: 0, credited: 0, review: 0, uncredited: 0, opportunities: 0 };
    try {
      for (const formId of forms) for (let page = 1; ; page++) {
        const list = (await api.get('/forms/submissions', { locationId: cfg.location_id, formId, startAt: ymd(st.synced_on || st.start_on), endAt: until, limit: PAGE, page }))?.submissions || [];
        for (const s of list) { out.submissions++; out[await importSubmission(system, store, api, cfg, formId, s)]++; }
        if (list.length < PAGE) break;
      }
      if (cfg.pipeline_id) for (let page = 1; ; page++) {
        const list = (await api.get('/opportunities/search', { locationId: cfg.location_id, pipelineId: cfg.pipeline_id, limit: PAGE, page }))?.opportunities || [];
        for (const o of list) { await importOpportunity(system, o); out.opportunities++; }
        if (list.length < PAGE) break;
      }
    } catch (e) {
      await pool.query('UPDATE ghl_sync_state SET last_run_at=now(),last_result=$1 WHERE id=1', [JSON.stringify({ ...out, error: safeError(e) })]);
      await platform.integrations.mark(system, 'ghl', false, safeError(e));
      throw e;
    }
    await transaction(pool, async db => {
      await db.query('UPDATE ghl_sync_state SET synced_on=$1,last_run_at=now(),last_result=$2 WHERE id=1', [until, JSON.stringify(out)]);
      await audit(db, 'ghl sync', '', `${out.submissions} submissions, ${out.opportunities} opportunities`);
    });
    await platform.integrations.mark(system, 'ghl', true);
    return out;
  } finally {
    await lock.query('SELECT pg_advisory_unlock($1)', [LOCK]).catch(() => {});
    lock.release();
  }
}

// Scheduler hook: queues a ghl_sync job once per owner-set interval. No interval set means "Sync now" only.
async function schedule(system, now = new Date()) {
  const { enabled, cfg } = await settings(system), minutes = Number(cfg.sync_minutes);
  if (!enabled || !Number.isInteger(minutes) || minutes < 1) return null;
  return platform.jobs.enqueue(system.pool, { kind: 'ghl_sync', key: `ghl:${Math.floor(+now / (minutes * 60000))}`, runAt: now });
}
// Use as jobHandlers.ghl_sync = ghl.jobHandler(). opts as for sync (tests pass a mocked fetch).
const jobHandler = (opts = {}) => (job, system) => sync(system, opts);

module.exports = { client, test, sync, schedule, jobHandler, setStartDate, state, PATHS };
