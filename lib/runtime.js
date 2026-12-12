const { Pool } = require('pg');
const { privacy } = require('./security');
const { migrate } = require('./db');
const { upgradePrivacy } = require('./upgrade');
const { Store } = require('./store');
const { reconcileFees } = require('./payments');
function configuration(env) {
  const invalid = [];
  try { if (!['postgres:', 'postgresql:'].includes(new URL(env.DATABASE_URL).protocol)) throw 0; } catch { invalid.push('DATABASE_URL'); }
  if (!/^[a-f\d]{64}$/i.test(env.DATA_KEY || '')) invalid.push('DATA_KEY');
  if (typeof env.HMAC_KEY !== 'string' || env.HMAC_KEY.trim().length < 32) invalid.push('HMAC_KEY');
  if (typeof env.ADMIN_PASSWORD !== 'string' || !env.ADMIN_PASSWORD.trim()) invalid.push('ADMIN_PASSWORD');
  try {
    const u = new URL(env.PUBLIC_URL);
    if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password || u.search || u.hash || u.pathname !== '/') throw 0;
  } catch { invalid.push('PUBLIC_URL'); }
  return invalid;
}
const errorLabel = error => `${String(error.name || 'Error').replace(/[^\w]/g, '')} ${String(error.code || '').replace(/[^\w]/g, '')}`.trim();
function runtime(pool, env, log) {
  let busy, owned = false, stopped = false, lastProblem;
  const state = { ready: false, pool, retryInterval: 30000, feeInterval: 900000 };
  const problem = line => { state.ready = false; if (line !== lastProblem) log(line); lastProblem = line; };
  const poolError = () => problem('system: DATABASE_URL unavailable');
  pool?.on?.('error', poolError);
  state.refresh = () => {
    if (busy || stopped) return busy;
    busy = (async () => {
      const invalid = configuration(env);
      if (invalid.length) return problem(`system: missing or invalid ${invalid.join(', ')}`);
      try {
        env.PUBLIC_URL = new URL(env.PUBLIC_URL).origin;
        if (!state.pool) {
          state.pool = new Pool({ connectionString: env.DATABASE_URL, connectionTimeoutMillis: 5000, query_timeout: 5000 }); owned = true;
          state.pool.on('error', poolError);
        }
        const p = privacy(env);
        await migrate(state.pool);
        await upgradePrivacy(state.pool, p, env);
        state.privacy = p; state.store = new Store(state.pool, p); state.ready = true; lastProblem = null;
      } catch (error) { problem(`system: DATABASE_URL connect/migration failed ${errorLabel(error)}`); }
    })().finally(() => { busy = null; });
    return busy;
  };
  state.disable = () => problem('system: DATABASE_URL unavailable');
  state.initial = state.refresh();
  const timer = setInterval(state.refresh, state.retryInterval); timer.unref();
  let feeJob;
  state.reconcileFees = () => {
    if (!state.ready || feeJob || stopped) return feeJob;
    feeJob = reconcileFees(state.pool, env, log).catch(() => log('stripe: fee reconciliation failed')).finally(() => { feeJob = null; });
    return feeJob;
  };
  const feeTimer = setInterval(state.reconcileFees, state.feeInterval); feeTimer.unref();
  state.close = async () => { stopped = true; clearInterval(timer); clearInterval(feeTimer); await busy; await feeJob; state.pool?.off?.('error', poolError); if (owned) await state.pool.end(); };
  return state;
}
module.exports = { runtime, errorLabel };
