const { Pool } = require('pg');
const { privacy } = require('./security');
const { migrate, poolConfig } = require('./db');
const { upgradePrivacy, upgradeReviewFixes } = require('./upgrade');
const { Store } = require('./store');
const hub = require('./hub');
const { reconcileFees, recheckOrder } = require('./payments');
const connectors = require('./connectors');
const content = require('./content');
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
  const state = { env, log, ready: false, pool, retryInterval: 30000, feeInterval: 900000, startedAt: Date.now(), lastTickAt: null };
  const problem = line => { state.ready = false; if (line !== lastProblem) log(line); lastProblem = line; };
  const poolError = () => problem('system: DATABASE_URL unavailable');
  // pg reports a dropped connection as an event on the client while it is checked out, and an unheard 'error' event ends the process.
  // Nothing is hidden: the next query on that client, COMMIT included, rejects, and the pool throws the client away on release.
  const watch = p => { p?.on?.('error', poolError); p?.on?.('connect', client => client.on('error', () => {})); };
  watch(pool);
  state.refresh = () => {
    if (busy || stopped) return busy;
    busy = (async () => {
      const invalid = configuration(env);
      if (invalid.length) return problem(`system: missing or invalid ${invalid.join(', ')}`);
      try {
        env.PUBLIC_URL = new URL(env.PUBLIC_URL).origin;
        if (!state.pool) {
          state.pool = new Pool(poolConfig(env)); owned = true;
          watch(state.pool);
        }
        const p = privacy(env);
        await migrate(state.pool, undefined, { log });
        await upgradePrivacy(state.pool, p, env); await upgradeReviewFixes(state.pool, p);
        await hub.backfill(state.pool); await require('./links').backfill(state.pool); await hub.seed(state.pool); await hub.seed2(state.pool); await connectors.seed(state.pool);
        if (!listener) { await engines.workflows.seedSystem(state.pool); listener = engines.cv.listen(state.pool); await listener.ready; }
        state.privacy = p; state.store = new Store(state.pool, p, env); state.ready = true; lastProblem = null;
      } catch (error) { problem(`system: DATABASE_URL connect/migration failed ${errorLabel(error)}`); }
    })().finally(() => { busy = null; });
    return busy;
  };
  state.disable = () => problem('system: DATABASE_URL unavailable');
  const engines = require('./engine-routes');
  let listener, engineJob;
  const engineTimer = setInterval(() => {
    if (state.ready && !engineJob && !stopped) engineJob = engines.tick(state).then(() => { state.lastTickAt = Date.now(); }, e => log('engines: ' + errorLabel(e))).finally(() => { engineJob = null; });
  }, 60000);
  engineTimer.unref();
  state.initial = state.refresh();
  const timer = setInterval(state.refresh, state.retryInterval); timer.unref();
  let feeJob;
  state.reconcileFees = () => {
    if (!state.ready || feeJob || stopped) return feeJob;
    feeJob = reconcileFees(state.pool, env, log).catch(() => log('stripe: fee reconciliation failed')).finally(() => { feeJob = null; });
    return feeJob;
  };
  const feeTimer = setInterval(state.reconcileFees, state.feeInterval); feeTimer.unref();
  // Looks again at sales whose records changed. Work left over, or that failed, waits for the next minute.
  let orderJob;
  state.recheckOrder = () => {
    if (!state.ready || orderJob || stopped) return orderJob;
    orderJob = recheckOrder(state.pool, log).catch(() => log('stripe: sale order recheck failed')).finally(() => { orderJob = null; });
    return orderJob;
  };
  const orderTimer = setInterval(state.recheckOrder, 60000); orderTimer.unref();
  // Connector sweep: checked every minute, runs only once the owner sets an interval (D5). Empty means only Fetch now runs.
  let sweepJob, lastSweep = Date.now();
  state.sweep = async (now = Date.now()) => {
    if (!state.ready || sweepJob || stopped) return sweepJob;
    const minutes = Number((await content.settings(state.pool).catch(() => ({}))).sweep_minutes);
    if (!minutes || now - lastSweep < minutes * 60000) return;
    lastSweep = now;
    sweepJob = connectors.sweep(state, log).catch(() => log('connectors: sweep failed')).finally(() => { sweepJob = null; });
    return sweepJob;
  };
  const sweepTimer = setInterval(state.sweep, 60000); sweepTimer.unref();
  // Link health: one GET per distinct destination every 6 hours. Off in demo mode, where no outbound calls are allowed.
  let healthJob;
  state.linkHealth = () => {
    if (!state.ready || healthJob || stopped || env.DEMO_MODE) return healthJob;
    healthJob = require('./console-links').healthRun(state).catch(e => log('links: health check failed ' + errorLabel(e))).finally(() => { healthJob = null; });
    return healthJob;
  };
  const healthTimer = setInterval(state.linkHealth, 6 * 3600000); healthTimer.unref();
  // Draft videos are kept for 90 days: checked every hour.
  let draftJob;
  state.expireDrafts = () => {
    if (!state.ready || draftJob || stopped) return draftJob;
    draftJob = require('./plans').expire(state).catch(e => log('drafts: clean up failed ' + errorLabel(e))).finally(() => { draftJob = null; });
    return draftJob;
  };
  const draftTimer = setInterval(state.expireDrafts, 3600000); draftTimer.unref();
  let closing;
  state.close = () => closing ||= (async () => { stopped = true; clearInterval(draftTimer); await draftJob; clearInterval(healthTimer); await healthJob; clearInterval(engineTimer); clearInterval(timer); clearInterval(feeTimer); clearInterval(sweepTimer); clearInterval(orderTimer); await busy; await engineJob; await listener?.stop(); await feeJob; await sweepJob; await orderJob; if (owned) await state.pool.end(); else state.pool?.off?.('error', poolError); })(); // our own pool keeps its listener: a connection can still fail while it closes
  return state;
}
module.exports = { runtime, errorLabel };
