// Creator login links for Instagram and TikTok: start, callback, token upkeep and disconnect.
// The login proves the account is the creator's, so it is activated without owner review. Tokens are encrypted and never sent back out.
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { token, tokenHash } = require('./security');
const { audit, HANDLE_CTX } = require('./content');
const connectors = require('./connectors');

const PROVIDERS = ['instagram', 'tiktok'];
const CTX = 'social_links.token';
const TIMEOUT = 20000;
const mod = p => PROVIDERS.includes(p) ? connectors.byId[p] : fail(404);
const redirectUri = (env, p) => `${new URL(env.PUBLIC_URL).origin}/hub/connect/${p}/callback`;
const safe = msg => Object.assign(new Error(), { safe: msg });

// The owner's app keys, only when the connector is switched on and filled in.
async function app(system, p) {
  const m = mod(p), row = await first(system.pool, 'SELECT * FROM connectors WHERE id=$1', [p]);
  if (!row?.enabled) return null;
  const cfg = connectors.config(system.privacy, row);
  return m.fields.every(f => !f.required || cfg[f.key]) ? cfg : null;
}
const available = async system => (await Promise.all(PROVIDERS.map(async p => await app(system, p) ? p : null))).filter(Boolean);

// Connect: a single-use state bound to this creator, then off to the platform's login page.
async function start(system, creator, p) {
  const cfg = await app(system, p);
  if (!cfg) fail(409, `${mod(p).label} linking is not switched on yet.`);
  const state = token();
  await system.pool.query("DELETE FROM social_oauth_states WHERE created_at < now() - interval '1 hour'");
  await system.pool.query('INSERT INTO social_oauth_states(state_hash,creator_id,provider) VALUES($1,$2,$3)', [tokenHash(state), creator.id, p]);
  return mod(p).authorizeUrl(cfg, redirectUri(system.env, p), state);
}

// Callback. Answers a short result code for the settings page: ok, cancelled, taken, expired or failed.
async function complete(system, creator, p, q, fetchImpl = fetch) {
  const m = mod(p), { pool, privacy } = system;
  const state = typeof q.get('state') === 'string' ? q.get('state') : '';
  const used = state && await first(pool, "DELETE FROM social_oauth_states WHERE state_hash=$1 AND creator_id=$2 AND provider=$3 AND created_at > now() - interval '10 minutes' RETURNING 1", [tokenHash(state), creator.id, p]);
  if (!used) return 'expired';
  if (q.get('error')) return q.get('error') === 'access_denied' ? 'cancelled' : 'failed';
  const code = String(q.get('code') || '').replace(/#_$/, '');
  const cfg = await app(system, p);
  if (!code || code.length > 2000 || !cfg) return 'failed';
  const ctx = { fetch: fetchImpl, signal: AbortSignal.timeout(TIMEOUT) };
  let tok, me;
  try { tok = await m.exchange(cfg, redirectUri(system.env, p), code, ctx); me = await m.profile(tok, ctx); }
  catch (e) { await audit(pool, 'social link failed', `creator:${creator.id}`, `${p}: ${connectors.safeError(e)}`); return 'failed'; }
  if (!/^[a-z0-9._]{1,50}$/.test(me.username)) return 'failed';
  const hmac = privacy.handle(p, me.username);
  const result = await transaction(pool, async db => {
    const other = await first(db, "SELECT l.account_id,a.creator_id FROM social_links l JOIN content_accounts a ON a.id=l.account_id WHERE l.provider=$1 AND l.external_user_id=$2 AND l.status<>'revoked' FOR UPDATE OF l", [p, tok.userId]);
    let a = await first(db, 'SELECT id,creator_id,status FROM content_accounts WHERE platform=$1 AND handle_hmac=$2 AND removed_at IS NULL FOR UPDATE', [p, hmac]);
    if ((other && String(other.creator_id) !== String(creator.id)) || (a && String(a.creator_id) !== String(creator.id))) return 'taken';
    if (!a) a = await first(db, "INSERT INTO content_accounts(creator_id,platform,handle_enc,handle_hmac,status,activated_at,activated_by) VALUES($1,$2,$3,$4,'active',now(),'login') RETURNING id,status", [creator.id, p, privacy.encrypt(me.username, HANDLE_CTX), hmac]);
    else if (a.status === 'pending') await db.query("UPDATE content_accounts SET status='active',activated_at=now(),activated_by='login' WHERE id=$1", [a.id]);
    // A renamed account: the old handle's link ends, the new handle takes it.
    if (other && String(other.account_id) !== String(a.id)) await db.query("UPDATE social_links SET status='revoked',token_enc=NULL,revoked_at=now() WHERE account_id=$1", [other.account_id]);
    await db.query(`INSERT INTO social_links(account_id,provider,external_user_id,token_enc,scopes,access_expires_at,refresh_expires_at)
      VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (account_id) DO UPDATE SET provider=$2,external_user_id=$3,token_enc=$4,scopes=$5,access_expires_at=$6,refresh_expires_at=$7,
      status='linked',last_error=NULL,linked_at=now(),refreshed_at=NULL,revoked_at=NULL`,
      [a.id, p, tok.userId, privacy.encrypt(JSON.stringify({ access: tok.access, refresh: tok.refresh }), CTX), String(tok.scopes).slice(0, 500), tok.accessExpiresAt, tok.refreshExpiresAt]);
    if (Number.isSafeInteger(me.followers)) await db.query('UPDATE content_accounts SET follower_count=$2,follower_count_at=now() WHERE id=$1', [a.id, me.followers]);
    await audit(db, 'account linked', `account:${a.id}`, `creator:${creator.id} ${p}${a.status === 'suspended' ? ' still suspended' : ''}`);
    return 'ok';
  });
  if (result === 'taken') { await m.revoke(cfg, tok, ctx).catch(() => {}); await audit(pool, 'social link refused', `creator:${creator.id}`, `${p}: linked to another creator`); }
  return result;
}

// A live token for a sync pass, refreshed first when due. Locked so two passes never spend the same TikTok refresh token.
async function session(system, accountId, p, cfg, ctx) {
  const m = mod(p), { pool, privacy } = system;
  const out = await transaction(pool, async db => {
    const l = await first(db, 'SELECT * FROM social_links WHERE account_id=$1 FOR UPDATE', [accountId]);
    if (!l || l.status !== 'linked') return { error: safe('The creator needs to connect again') };
    const tok = JSON.parse(privacy.decrypt(l.token_enc, CTX));
    if (!m.dueForRefresh(l)) return { tok };
    let t;
    try { t = await m.refresh(cfg, tok, ctx); } catch (e) { return { error: e }; }
    const next = { access: t.access, refresh: t.refresh ?? tok.refresh };
    await db.query('UPDATE social_links SET token_enc=$2,access_expires_at=$3,refresh_expires_at=COALESCE($4,refresh_expires_at),refreshed_at=now(),last_error=NULL WHERE account_id=$1',
      [accountId, privacy.encrypt(JSON.stringify(next), CTX), t.accessExpiresAt, t.refreshExpiresAt]);
    return { tok: next };
  });
  if (out.error) { if (out.error.auth) await expire(pool, accountId, connectors.safeError(out.error)); throw out.error; }
  return out.tok;
}
// The platform refused the token: the creator sees Reconnect.
async function expire(pool, accountId, message) {
  await pool.query("UPDATE social_links SET status='expired',last_error=$2 WHERE account_id=$1 AND status='linked'", [accountId, String(message).slice(0, 300)]);
}

// Disconnect: the platform is told when it has a revoke call; the tokens are deleted either way. The account and its history stay.
async function unlink(system, creator, accountId, fetchImpl = fetch) {
  const l = await first(system.pool, "SELECT l.* FROM social_links l JOIN content_accounts a ON a.id=l.account_id WHERE l.account_id=$1 AND a.creator_id=$2 AND l.status<>'revoked'", [accountId, creator.id]);
  if (!l) fail(404);
  const cfg = await app(system, l.provider);
  if (cfg) await mod(l.provider).revoke(cfg, JSON.parse(system.privacy.decrypt(l.token_enc, CTX)), { fetch: fetchImpl, signal: AbortSignal.timeout(TIMEOUT) }).catch(() => {});
  await transaction(system.pool, async db => {
    await db.query("UPDATE social_links SET status='revoked',token_enc=NULL,revoked_at=now() WHERE account_id=$1", [accountId]);
    await audit(db, 'account unlinked', `account:${accountId}`, `creator:${creator.id} ${l.provider}`);
  });
}

// Erasure deletes the tokens in its own transaction; this tells each platform afterwards, best effort, the same way unlink does.
async function revokeAll(system, tokens, fetchImpl = fetch) {
  for (const l of tokens) {
    const cfg = await app(system, l.provider).catch(() => null);
    if (cfg) await mod(l.provider).revoke(cfg, JSON.parse(system.privacy.decrypt(l.token_enc, CTX)), { fetch: fetchImpl, signal: AbortSignal.timeout(TIMEOUT) }).catch(() => {});
  }
}

// Live links for the settings page and the sync pass. No tokens.
const links = (pool, creatorId) => rows(pool, "SELECT l.account_id,l.provider,l.status FROM social_links l JOIN content_accounts a ON a.id=l.account_id WHERE a.creator_id=$1 AND l.status<>'revoked' AND a.removed_at IS NULL", [creatorId]);
const linkedIds = async (pool, ids) => new Set((await rows(pool, "SELECT account_id FROM social_links WHERE status='linked' AND account_id=ANY($1::bigint[])", [ids])).map(r => String(r.account_id)));

module.exports = { PROVIDERS, start, complete, session, expire, unlink, revokeAll, links, linkedIds, available, redirectUri };
