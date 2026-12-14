// Shadow mode (section 21). Every legacy call site calls one hook here after its own write. The hook does nothing unless
// platform_settings.attribution_mode is 'shadow'. It runs the engine inside SAVEPOINT attr_shadow and rolls back to the
// savepoint on any error, so the legacy write is never affected (the reportSale pattern, payments.js).
const signup = require('./signup');
const attendance = require('./attendance');
const sale = require('./sale');
const compat = require('./compat');
const ledger = require('./ledger');
const { HOLD } = require('../../lib/rules');
const one = async (db, sql, v) => (await db.query(sql, v)).rows[0] || null;
const same = (a, b) => (a == null ? null : String(a)) === (b == null ? null : String(b));

// db must be a client inside a transaction (the legacy one). A bare pool gets a transaction of its own, after legacy committed.
async function run(db, log, name, work) {
  if (typeof db.release !== 'function' && typeof db.connect === 'function') return require('../../lib/db').transaction(db, c => run(c, log, name, work));
  await db.query('SAVEPOINT attr_shadow');
  try {
    const mode = (await one(db, "SELECT value FROM platform_settings WHERE key='attribution_mode'"))?.value;
    if (mode === 'shadow') await work({ db, mode: 'shadow', actor: 'system', now: new Date(), prefix: 'shadow:' });
    await db.query('RELEASE SAVEPOINT attr_shadow');
  } catch (e) {
    await db.query('ROLLBACK TO SAVEPOINT attr_shadow');
    await db.query('RELEASE SAVEPOINT attr_shadow');
    (log || console.error)(`attr.shadow.error site=${name} ${String(e && e.message || e).slice(0, 200)}`);
  }
}
const modeOf = async db => (await one(db, "SELECT value FROM platform_settings WHERE key='attribution_mode'"))?.value || 'legacy';

// ---- the diff writer: one row per (entity, entity_ref, diff_kind); a diff that goes away is resolved, not deleted.
async function writeDiffs(db, entity, ref, found) {
  for (const d of found) await db.query(`INSERT INTO attr_shadow_diffs(entity,entity_ref,legacy,engine,diff_kind,known_problem) VALUES($1,$2,$3,$4,$5,$6)
    ON CONFLICT (entity,entity_ref,diff_kind) DO UPDATE SET legacy=EXCLUDED.legacy,engine=EXCLUDED.engine,known_problem=EXCLUDED.known_problem,last_seen_at=now(),
      resolved_at=NULL,resolution=NULL,resolved_by=NULL`, [entity, String(ref), JSON.stringify(d.legacy), JSON.stringify(d.engine), d.kind, d.known || null]);
  await db.query(`UPDATE attr_shadow_diffs SET resolved_at=now(),resolution='converged',resolved_by='system'
    WHERE entity=$1 AND entity_ref=$2 AND resolved_at IS NULL AND diff_kind<>ALL($3::text[])`, [entity, String(ref), found.map(d => d.kind)]);
  return found;
}
// Before backfill finishes, a person whose history is not replayed yet cannot be judged: the diff is marked pending_backfill.
async function pending(db, at) {
  const s = Object.fromEntries((await db.query("SELECT key,value FROM platform_settings WHERE key IN ('attribution_t0','attribution_backfill_done')")).rows.map(r => [r.key, r.value]));
  return !!s.attribution_t0 && !s.attribution_backfill_done && +new Date(at) >= +new Date(s.attribution_t0);
}

// Registration: legacy creator (or the page's suggested creator) against the engine lead's creator.
async function diffRegistration(db, regId) {
  const r = await one(db, 'SELECT id,creator_id,suggested_creator_id,attribution_method,source,ts,contact_id FROM registrations WHERE id=$1', [regId]);
  if (!r) return [];
  const e = await one(db, `SELECT l.kind,l.data,s.id AS signup_id,ld.creator_id,ld.match_type,ld.state FROM attr_ledger l LEFT JOIN attr_signups s ON s.id=l.signup_id
    LEFT JOIN attr_leads ld ON ld.id=COALESCE(s.lead_id,l.lead_id) WHERE l.idempotency_key IN ($1,$2) ORDER BY l.id LIMIT 1`, [`shadow:signup:reg:${regId}`, `backfill:registrations:${regId}`]);
  if (!e) return writeDiffs(db, 'registration', regId, []);
  const legacyCreator = r.creator_id ?? r.suggested_creator_id, found = [];
  const legacy = { creator_id: legacyCreator && String(legacyCreator), method: r.attribution_method, source: r.source };
  const engine = { creator_id: e.creator_id && String(e.creator_id), match_type: e.match_type, state: e.state };
  if (e.kind === 'signup.duplicate') found.push({ kind: 'duplicate', legacy, engine, known: 10 });
  if (!same(legacyCreator, e.creator_id)) {
    let known = null;
    if (await pending(db, r.ts)) engine.pending_backfill = true;
    else if (r.source !== 'app' || ['ghl_hook', 'ghl_sync'].includes(e.data?.source)) known = 2;
    else if (r.attribution_method === 'code' && e.match_type === 'CLICK') known = 1;
    else if (!r.attribution_method && e.match_type === 'CLICK') known = 4;
    else if (legacyCreator && !e.creator_id && await one(db, "SELECT 1 AS x FROM creators WHERE id=$1 AND (paused_at IS NOT NULL OR status<>'active')", [legacyCreator])) known = 15;
    found.push({ kind: 'creator', legacy, engine, known });
  }
  return writeDiffs(db, 'registration', regId, found);
}

// Legacy commission normalized to the engine's vocabulary at `now`.
async function legacyAction(db, p, now) {
  const c = await one(db, "SELECT * FROM commissions WHERE payment_id=$1 AND status<>'clawback_owed'", [p.id]);
  if (!c || (p.status !== 'seat' && c.status !== 'paid')) return null;
  const claw = Number((await one(db, "SELECT COALESCE(sum(amount),0) v FROM commissions WHERE payment_id=$1 AND status='clawback_owed'", [p.id])).v);
  const lockAt = c.payable_at ? new Date(c.payable_at) : new Date(+new Date(p.ts) + HOLD);
  const state = c.status === 'paid' ? 'APPROVED' : c.status === 'reversed' ? 'REVERSED'
    : +lockAt <= +now && ['clear', 'approved'].includes(c.review_status) && !p.fee_pending ? 'APPROVED' : 'PENDING';
  return { creator_id: String(c.creator_id), current_amount_cents: Number(c.amount) - Number(c.reversed_amount) + claw, state, lock_at: lockAt.toISOString(), review: c.review_status,
    payable_at_set: !!c.payable_at };
}
// Payment: legacy commission creator, amount, state and payable date against the engine's would-be action (computed, never stored).
async function diffPayment(db, paymentId, now = new Date()) {
  const p = await one(db, 'SELECT * FROM payments WHERE id=$1', [paymentId]);
  if (!p) return [];
  const legacy = await legacyAction(db, p, now), w = await sale.wouldBe(db, p, { now, review: legacy?.review }), engine = w.action || { reason: w.reason };
  const found = [];
  if (!legacy && !w.action) return writeDiffs(db, 'payment', paymentId, found);
  if (!same(legacy?.creator_id, w.action?.creator_id)) {
    let known = null;
    if (await pending(db, p.ts)) engine.pending_backfill = true;
    else if (legacy && await one(db, `SELECT 1 AS x FROM counted_clicks k JOIN registrations r ON r.cookie_id=k.cookie_id AND r.email_hmac=$2 AND r.creator_id IS DISTINCT FROM k.creator_id
      WHERE k.creator_id=$1 AND k.email_hmac=$2 AND k.ts BETWEEN $3::timestamptz - interval '90 days' AND $3 LIMIT 1`, [legacy.creator_id, p.email_hmac, p.ts])) known = 6;
    else if (await one(db, `SELECT 1 AS x FROM registrations WHERE email_hmac=$1 AND attributed_at<ts AND $2::timestamptz-attributed_at>interval '90 days' AND $2::timestamptz-ts<=interval '90 days'`, [p.email_hmac, p.ts]))
      known = 7;
    else if (w.action?.match_type === 'MANUAL' || w.action?.hold_reasons.includes('creator_inactive')) known = 15;
    else if (legacy && await one(db, 'SELECT 1 AS x FROM counted_clicks WHERE creator_id=$1 AND email_hmac=$2 AND ts BETWEEN $3::timestamptz - interval \'90 days\' AND $3 LIMIT 1', [legacy.creator_id, p.email_hmac, p.ts])) known = 6;
    found.push({ kind: 'creator', legacy, engine, known });
  } else {
    const holds = w.action.hold_reasons, why = holds.includes('unverified_code') ? 1 : holds.includes('page_only') ? 3
      : w.action.match_type === 'MANUAL' || holds.includes('creator_inactive') || !legacy.payable_at_set ? 15 : null;
    if (legacy.current_amount_cents !== w.action.current_amount_cents) found.push({ kind: 'amount', legacy, engine, known: why });
    if (legacy.state !== w.action.state) found.push({ kind: 'state', legacy, engine, known: why });
    if (legacy.lock_at !== w.action.lock_at) found.push({ kind: 'lock_at', legacy, engine, known: why });
  }
  return writeDiffs(db, 'payment', paymentId, found);
}

// ---- hooks, one per legacy call site
// store.register, after a new registration row (a legacy repeat returned the old row and changed nothing).
const afterRegister = (db, log, { a, cookies, ip, opts, result }) => result.existing ? null : run(db, log, 'register', async ctx => {
  const r = await one(db, 'SELECT id,email_hmac,contact_id,ts FROM registrations WHERE id=$1', [result.id]);
  if (!r?.contact_id) return;
  const source = opts.source || (a.source === 'ghl_sync' ? 'ghl_sync' : 'app');
  const ghl = source !== 'app';
  // A GHL post carries a click id from a page URL, which proves nothing (R-60): the engine takes only the page's creator.
  await signup.record(ctx, { key: `shadow:signup:reg:${r.id}`, contactId: r.contact_id, emailHmac: r.email_hmac, t: r.ts, source,
    vid: ghl ? null : cookies.ca_cid || null, vidQuality: cookies.cid_source === 'form' ? 'form' : 'legacy_cookie', code: a.referral_code || null, page: a.creator_code || null,
    workshopId: opts.workshopId || null, registrationId: r.id, ipHmac: ip, disposable: !!a.email && require('../../lib/disposable-domains').has(a.email),
    clickRef: opts.clickRef || null, templateVersion: opts.templateVersion || null });
  await diffRegistration(db, r.id);
});
// store.attribute (owner credits a suggested creator): the engine keeps its own view; re-diff only.
const afterAttribute = (db, log, regId) => run(db, log, 'attribute', () => diffRegistration(db, regId));
// store.attend (GHL hook): the engine places it on the session that has started (R-36); legacy marked the latest registration (problem 9).
const afterAttend = (db, log, reg) => !reg ? null : run(db, log, 'attend', async ctx => {
  if (!reg.contact_id) return;
  const out = await attendance.fromGhl(ctx, { contactId: reg.contact_id, at: new Date(reg.attended_at), key: `shadow:att:ghl:${reg.id}` });
  const s = out.signupId ? await one(db, 'SELECT registration_id FROM attr_signups WHERE id=$1', [out.signupId]) : null;
  await writeDiffs(db, 'registration', reg.id, !same(s?.registration_id, reg.id)
    ? [{ kind: 'attendance', legacy: { registration_id: String(reg.id) }, engine: { registration_id: s?.registration_id ? String(s.registration_id) : null, unmatched: !!out.unmatched }, known: 9 }]
    : []);
});
// workshops.importReport: every registrant's outcome for one import run.
const afterReport = (db, log, { workshopId, importRun, outcomes }) => run(db, log, 'zoom_report', async ctx => {
  for (const o of outcomes) if (o.contactId) await attendance.fromZoom(ctx, { workshopId, contactId: o.contactId, outcome: o.outcome, at: o.at, importRun });
});
// Any change to a payment's commissions (Stripe events, owner review, hand credit, payouts): mirror, record the sale, diff.
const afterPayment = (db, log, paymentId) => run(db, log, 'payment', async ctx => {
  await compat.mirrorPayment(ctx, paymentId);
  const p = await one(db, 'SELECT * FROM payments WHERE id=$1', [paymentId]);
  if (p) await sale.record(ctx, p, `shadow:sale:${paymentId}`);
  await diffPayment(db, paymentId, ctx.now);
});
const afterPayments = async (db, log, ids) => { for (const id of [...new Set(ids.map(String))]) await afterPayment(db, log, id); };
// platform.forgetContact: drop visitor links and sign-up visitor ids. Ledger rows hold no personal data, so they stay.
const afterForget = (db, log, contactId) => run(db, log, 'forget', async ctx => {
  const n = (await db.query('DELETE FROM attr_identity_links WHERE contact_id=$1', [contactId])).rowCount;
  await db.query('UPDATE attr_signups SET vid=NULL,forgotten_at=COALESCE(forgotten_at,now()) WHERE contact_id=$1', [contactId]);
  await ledger.append(db, { key: `shadow:forget:${contactId}`, kind: 'forget.applied', mode: ctx.mode, actor: 'owner', contactId, data: { identity_links_removed: n } });
});
module.exports = { run, modeOf, writeDiffs, diffRegistration, diffPayment, afterRegister, afterAttribute, afterAttend, afterReport, afterPayment, afterPayments, afterForget };
