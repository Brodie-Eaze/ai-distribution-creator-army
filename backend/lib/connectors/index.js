// Connector registry: a fixed require list, never a path built from input. Secrets live only in config_enc and are never sent back out.
const { transaction } = require('../db');
const { rows, first, fail } = require('../store');
const { token, tokenHash, secretEqual } = require('../security');
const content = require('../content');
const accounts = require('../accounts');
const MODULES = [require('./manual'), require('./apify'), require('./youtube'), require('./claude-mcp'), require('./tiktok'), require('./instagram')];
const byId = Object.fromEntries(MODULES.map(m => [m.id, m]));
const CTX = id => `connectors.config:${id}`;
const SCOPES = ['campaigns:read', 'submissions:read', 'submissions:review', 'accounts:read', 'accounts:write', 'kit:write'];
const TIMEOUT = 20000;
const mod = id => byId[id] || fail(404);
const audit = content.audit;

// One row per module, created on boot. Adding a connector file needs no migration.
async function seed(pool) {
  await transaction(pool, async db => { for (const m of MODULES) await db.query('INSERT INTO connectors(id,kind,status) VALUES($1,$2,$3) ON CONFLICT (id) DO NOTHING', [m.id, m.kind, m.status || 'unconfigured']); });
}
const config = (privacy, row) => row?.config_enc ? JSON.parse(privacy.decrypt(row.config_enc, CTX(row.id))) : {};
const gaps = (m, cfg) => m.fields.filter(f => f.required && !cfg[f.key]).map(f => f.label);
// Stored status: a stub needs creator OAuth; missing required fields is unconfigured; off is disabled; on keeps the last run result.
function statusFor(m, cfg, enabled, last) {
  if (m.status) return m.status;
  if (gaps(m, cfg).length) return 'unconfigured';
  if (!enabled) return 'disabled';
  return last === 'error' ? 'error' : 'ok';
}

// Console list. Secret fields come back only as set or not set.
async function list(store) {
  const [all, tokens] = await Promise.all([rows(store.pool, 'SELECT * FROM connectors'), rows(store.pool, 'SELECT id,purpose,connector_id,label,scopes,created_at,last_used_at,revoked_at FROM connector_tokens ORDER BY revoked_at IS NOT NULL,created_at DESC,id DESC')]);
  const out = MODULES.map(m => {
    const row = all.find(r => r.id === m.id) || { id: m.id, enabled: false, auto_verify: false, status: 'unconfigured' }, cfg = config(store.privacy, row);
    return { ...row, config_enc: undefined, label: m.label, kind: m.kind, platforms: m.platforms, stub: !!m.status, missing: gaps(m, cfg),
      fields: m.fields.map(f => ({ ...f, set: !!cfg[f.key], value: f.secret ? undefined : cfg[f.key] || '' })), tokens: tokens.filter(t => t.connector_id === m.id) };
  });
  return { connectors: out, mcpTokens: tokens.filter(t => t.purpose === 'mcp'), scopes: SCOPES };
}

// Blank secret keeps the stored value; the clear box removes it. Values are never logged.
async function save(store, id, b) {
  const m = mod(id);
  await transaction(store.pool, async db => {
    const row = await first(db, 'SELECT * FROM connectors WHERE id=$1 FOR UPDATE', [id]);
    if (!row) fail(404);
    const cfg = config(store.privacy, row);
    for (const f of m.fields) {
      const v = typeof b[f.key] === 'string' ? b[f.key].trim() : '';
      if (v.length > 500) fail(400, `${f.label} is too long.`);
      if (f.secret) { if (b['clear_' + f.key] === 'on') delete cfg[f.key]; else if (v) cfg[f.key] = v; }
      else if (v) cfg[f.key] = v; else delete cfg[f.key];
    }
    const autoVerify = b.auto_verify === 'on' || b.auto_verify === true;
    await db.query('UPDATE connectors SET config_enc=$2,auto_verify=$3,status=$4,updated_at=now() WHERE id=$1',
      [id, Object.keys(cfg).length ? store.privacy.encrypt(JSON.stringify(cfg), CTX(id)) : null, autoVerify, statusFor(m, cfg, row.enabled, row.status)]);
    await audit(db, 'connector save', id);
  });
}
async function toggle(store, id, on) {
  const m = mod(id);
  await transaction(store.pool, async db => {
    const row = await first(db, 'SELECT * FROM connectors WHERE id=$1 FOR UPDATE', [id]), cfg = config(store.privacy, row);
    if (on && m.status) fail(409, 'This connector needs each creator to connect their own account, which is not built yet.');
    if (on && gaps(m, cfg).length) fail(400, `Fill in ${gaps(m, cfg).join(', ')} first.`);
    await db.query('UPDATE connectors SET enabled=$2,status=$3,updated_at=now() WHERE id=$1', [id, on, statusFor(m, cfg, on, row.status)]);
    await audit(db, on ? 'connector enable' : 'connector disable', id);
  });
}

// Removes every saved key and turns the connector off. Repeating it changes nothing.
async function disconnect(store, id) {
  const m = mod(id);
  if (m.status) fail(409, 'This connector has nothing to disconnect.');
  await transaction(store.pool, async db => {
    await db.query("UPDATE connectors SET config_enc=NULL,enabled=false,status='unconfigured',last_error=NULL,auto_verify=false,updated_at=now() WHERE id=$1", [id]);
    await audit(db, 'connector disconnect', id);
  });
}

// Posts a connector may fetch: pending or approved, on an active account, on its platforms, tracking window still open, not erased. Public URLs only, no creator identity.
// Least recently read first, so every open post gets a turn when there are more than the limit.
const work = (pool, platforms, limit = 500) => rows(pool, `SELECT s.id AS submission_id,s.platform,s.url AS post_url,s.post_key,
  s.submitted_at + s.tracking_window_days*interval '1 day' AS tracking_ends_at FROM content_submissions s JOIN content_accounts a ON a.id=s.account_id AND a.status='active'
  WHERE s.status IN ('pending','approved') AND s.platform=ANY($1) AND s.post_key NOT LIKE 'erased:%' AND s.submitted_at + s.tracking_window_days*interval '1 day' > now()
  ORDER BY (SELECT max(v.observed_at) FROM content_view_snapshots v WHERE v.submission_id=s.id AND v.source_kind='connector') ASC NULLS FIRST,s.id LIMIT $2`, [platforms, limit]);
// Short and safe: never a response body, never a secret.
const safeError = e => e?.safe ? String(e.safe).slice(0, 200) : e?.name === 'TimeoutError' || e?.name === 'AbortError' ? 'The request timed out' : 'The request failed';
async function mark(pool, id, ok, error) {
  await pool.query(`UPDATE connectors SET last_run_at=now(),last_ok_at=CASE WHEN $2 THEN now() ELSE last_ok_at END,last_error=$3,
    status=CASE WHEN status IN ('unconfigured','needs_creator_oauth','disabled') THEN status WHEN $2 THEN 'ok' ELSE 'error' END,updated_at=now() WHERE id=$1`, [id, ok, ok ? null : error]);
}
async function run(system, id, { limit, record = true, fetchImpl = fetch } = {}) {
  const m = mod(id), { pool, privacy } = system;
  if (m.kind !== 'api' || m.status) fail(409, 'This connector does not fetch views itself.');
  const row = await first(pool, 'SELECT * FROM connectors WHERE id=$1', [id]), cfg = config(privacy, row);
  if (gaps(m, cfg).length) fail(400, `Fill in ${gaps(m, cfg).join(', ')} first.`);
  if (record && !row.enabled) fail(409, 'Turn the connector on first.');
  const accts = record ? await accountPass(system, m, id, cfg, row.auto_verify, fetchImpl) : null;
  const posts = await work(pool, m.platforms, limit);
  if (!posts.length) { if (accts) await mark(pool, id, true, null); return { posts: 0, note: 'No live posts to fetch', accounts: accts }; }
  let found;
  try { found = await m.fetchViews(posts.map(p => ({ submission_id: Number(p.submission_id), platform: p.platform, post_url: p.post_url, post_key: p.post_key })), cfg, { fetch: fetchImpl, signal: AbortSignal.timeout(TIMEOUT) }); }
  catch (e) { await mark(pool, id, false, safeError(e)); return { posts: posts.length, error: safeError(e) }; }
  const counts = { accepted: 0, duplicate: 0, stale: 0, refused: 0, dropped: found.errors || 0 };
  if (record) for (const f of found) {
    const r = await recordOne(pool, id, row.auto_verify, f);
    counts[r.result]++;
  }
  await mark(pool, id, true, null);
  return { posts: posts.length, found: found.length, ...counts, accounts: accts };
}
// Active accounts only. A connector that lists posts gets each account's public profile; one failure is logged and the pass goes on.
async function accountPass(system, m, id, cfg, autoVerify, fetchImpl) {
  if (!m.listPosts) return null;
  const out = { accounts: 0, errors: 0 }, list = await accounts.active(system.store, m.platforms);
  // Login connectors read only accounts the creator linked, with that creator's own token.
  const social = m.oauth ? require('../social') : null, linked = social ? await social.linkedIds(system.pool, list.map(a => a.account_id)) : null;
  for (const a of list) {
    if (linked) a.linked = linked.has(String(a.account_id));
    if (!m.canList?.(a, cfg)) continue;
    out.accounts++;
    const ctx = { fetch: fetchImpl, signal: AbortSignal.timeout(TIMEOUT) };
    if (social) ctx.session = () => social.session(system, a.account_id, a.platform, cfg, ctx);
    try { await accounts.record(system.store, id, { account_id: a.account_id, ...await m.listPosts(a, cfg, ctx) }, { autoVerify }); }
    catch (e) { out.errors++; if (social && e.auth) await social.expire(system.pool, a.account_id, safeError(e)); await accounts.syncError(system.pool, a.account_id, id, safeError(e)); }
  }
  return out;
}
async function recordOne(pool, connectorId, autoVerify, f) {
  try {
    return await content.recordSnapshot(pool, { submissionId: f.submission_id, sourceKind: 'connector', connectorId, externalId: String(f.external_id).slice(0, 200), views: f.views, observedAt: new Date(f.observed_at), autoVerify });
  } catch (e) { if (e.status === 409) return { result: 'duplicate' }; if (e.status === 404) return { result: 'refused', reason: 'unknown_submission' }; throw e; }
}
// Console Test: one live post, nothing stored.
const test = (system, id, fetchImpl) => run(system, id, { limit: 1, record: false, fetchImpl });
const fetchNow = (system, id, fetchImpl) => run(system, id, { fetchImpl });
// Timer sweep over every enabled api connector. The interval is an owner setting; empty means only Fetch now runs.
async function sweep(system, log = () => {}, fetchImpl = fetch) {
  for (const r of await rows(system.pool, "SELECT id FROM connectors WHERE enabled AND kind='api' ORDER BY id")) {
    if (!byId[r.id] || byId[r.id].status) continue;
    try { const out = await run(system, r.id, { fetchImpl }); if (out.error) log(`connectors: ${r.id} error`); }
    catch { log(`connectors: ${r.id} sweep failed`); }
  }
}

// Tokens: cak_<purpose>_<random>. Only the sha256 is stored; the plaintext is shown once.
async function issue(pool, { purpose, connectorId = null, label = '', scopes }) {
  const name = typeof label === 'string' ? label.trim().slice(0, 80) : '';
  if (purpose === 'ingest') { if (mod(connectorId).kind !== 'mcp') fail(400, 'Only the Claude MCP connector takes ingest tokens.'); scopes = ['views:write']; }
  else {
    scopes = SCOPES.filter(s => [].concat(scopes || []).includes(s));
    if (!scopes.length) fail(400, 'Choose at least one scope.');
    connectorId = null;
  }
  const plain = `cak_${purpose}_${token()}`;
  await transaction(pool, async db => {
    const r = await first(db, 'INSERT INTO connector_tokens(purpose,connector_id,label,token_hash,scopes) VALUES($1,$2,$3,$4,$5) RETURNING id', [purpose, connectorId, name, tokenHash(plain), scopes]);
    await audit(db, purpose === 'mcp' ? 'mcp token issued' : 'connector token issued', `token:${r.id}`, connectorId || scopes.join(' '));
  });
  return plain;
}
async function rotate(pool, id) {
  const plain = await transaction(pool, async db => {
    const old = await first(db, 'SELECT * FROM connector_tokens WHERE id=$1 AND revoked_at IS NULL FOR UPDATE', [id]);
    if (!old) fail(404);
    await db.query('UPDATE connector_tokens SET revoked_at=now() WHERE id=$1', [id]);
    const p = `cak_${old.purpose}_${token()}`;
    const r = await first(db, 'INSERT INTO connector_tokens(purpose,connector_id,label,token_hash,scopes) VALUES($1,$2,$3,$4,$5) RETURNING id', [old.purpose, old.connector_id, old.label, tokenHash(p), old.scopes]);
    await audit(db, 'connector token rotate', `token:${id}`, `replaced by token:${r.id}`);
    return p;
  });
  return plain;
}
async function revoke(pool, id) {
  await transaction(pool, async db => {
    const r = await first(db, 'UPDATE connector_tokens SET revoked_at=now() WHERE id=$1 AND revoked_at IS NULL RETURNING id', [id]);
    if (!r) fail(404);
    await audit(db, 'connector token revoke', `token:${id}`);
  });
}
// Missing, unknown, revoked and wrong-purpose tokens all come back null, so callers answer 401 with no detail.
async function authenticate(pool, header, purpose) {
  const m = /^Bearer (cak_(ingest|mcp)_[\w-]{43})$/.exec(String(header || ''));
  if (!m || m[2] !== purpose) return null;
  const h = tokenHash(m[1]);
  const t = await first(pool, `SELECT t.*,c.enabled FROM connector_tokens t LEFT JOIN connectors c ON c.id=t.connector_id WHERE t.token_hash=$1 AND t.revoked_at IS NULL`, [h]);
  if (!t || !secretEqual(t.token_hash, h) || t.purpose !== purpose) return null;
  if (purpose === 'ingest' && (!t.enabled || !byId[t.connector_id] || byId[t.connector_id].kind !== 'mcp')) return null;
  await pool.query('UPDATE connector_tokens SET last_used_at=now() WHERE id=$1', [t.id]);
  return t;
}

// Ingest: each snapshot is judged on its own. Bodies and URLs are not logged.
async function ingest(system, tok, body) {
  const { pool } = system, { snapshots: items, accounts: accts } = mod(tok.connector_id).ingest(body);
  const c = await first(pool, 'SELECT auto_verify FROM connectors WHERE id=$1', [tok.connector_id]), results = [];
  const accountResults = [];
  for (const a of accts) accountResults.push(await accounts.record(system.store, tok.connector_id, a, { autoVerify: c.auto_verify }));
  if (accts.length) await audit(pool, 'connector ingest accounts', tok.connector_id, `${accountResults.filter(r => r.result === 'accepted').length} of ${accts.length} accounts read`);
  if (!items.length) return { results, accounts: accountResults };
  for (const it of items) {
    const s = await first(pool, 'SELECT id,platform,post_key FROM content_submissions WHERE id=$1', [it.submission_id]);
    let r;
    if (!s) r = { result: 'refused', reason: 'unknown_submission' };
    else if (content.postKey(it.post_url, s.platform) !== s.post_key) r = { result: 'refused', reason: 'url_mismatch' };
    else if (!Number.isSafeInteger(it.views) || it.views < 0) r = { result: 'refused', reason: 'bad_views' };
    else r = await recordOne(pool, tok.connector_id, c.auto_verify, { ...it, views: it.views });
    results.push({ external_id: it.external_id, result: r.result, ...(r.reason ? { reason: r.reason } : {}) });
  }
  await audit(pool, 'connector ingest', tok.connector_id, `accepted ${results.filter(r => r.result === 'accepted').length} of ${results.length}`);
  return { results, accounts: accountResults };
}
async function workFor(pool, tok) {
  const posts = await work(pool, mod(tok.connector_id).platforms);
  await audit(pool, 'connector work read', tok.connector_id, `${posts.length} posts`);
  return { posts: posts.map(p => ({ submission_id: Number(p.submission_id), platform: p.platform, post_url: p.post_url, tracking_ends_at: p.tracking_ends_at })) };
}

// One plain line for the console after Test or Fetch now.
function describe(r, kind) {
  const acct = r.accounts ? ` ${r.accounts.accounts} active account${r.accounts.accounts === 1 ? '' : 's'} read, ${r.accounts.errors} failed.` : '';
  if (r.note) return r.note + '.' + acct;
  if (r.error) return `${kind === 'test' ? 'Test' : 'Fetch'} failed: ${r.error}.`;
  if (kind === 'test') return `Test worked. ${r.found} count${r.found === 1 ? '' : 's'} read from ${r.posts} post. Nothing was stored.`;
  return `Checked ${r.posts} posts. ${r.found} counts found: ${r.accepted} stored, ${r.duplicate + r.stale} already known, ${r.refused} refused, ${r.dropped} dropped.${acct}`;
}

module.exports = { config, describe, MODULES, byId, SCOPES, seed, list, save, toggle, disconnect, test, fetchNow, sweep, issue, rotate, revoke, authenticate, ingest, workFor, work, safeError };
