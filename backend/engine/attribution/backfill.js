// Backfill (phase C, section 21). Replays history before T0 into the projections with mode 'backfill' and keys
// backfill:<table>:<id>. Historic commissions are imported as LEGACY actions with their exact amounts and states; the
// engine's own view of the same payment is only a shadow diff. Nothing outside attr_* is written.
// Resumable: the cursor is the last replayed stream item in the ledger, and every item is idempotent, so a rerun after a
// crash picks up where it stopped. Bounded: items are read in batches and each item commits on its own.
const { transaction } = require('../../lib/db');
const signup = require('./signup');
const attendance = require('./attendance');
const sale = require('./sale');
const compat = require('./compat');
const shadow = require('./shadow');
const one = async (db, sql, v) => (await db.query(sql, v)).rows[0] || null;
const ORDER = { r: 1, a: 2, g: 3, p: 4 };

// T0 is fixed once. Shadow is switched on at T0 in the same transaction, so no event falls in a gap (section 21).
async function start(pool, now = new Date()) {
  return transaction(pool, async db => {
    await db.query("SELECT pg_advisory_xact_lock(hashtextextended('attr_backfill',0))");
    const t0 = await one(db, "SELECT value FROM platform_settings WHERE key='attribution_t0'");
    if (t0) return new Date(t0.value);
    await db.query("INSERT INTO platform_settings(key,value) VALUES('attribution_t0',$1)", [now.toISOString()]);
    await db.query("INSERT INTO platform_settings(key,value) VALUES('attribution_mode','shadow') ON CONFLICT(key) DO UPDATE SET value='shadow'");
    await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('attribution backfill started','attribution',$1)", [`T0 ${now.toISOString()}, mode shadow`]);
    return now;
  });
}
// Where to resume: the latest stream item already in the ledger. Items at that instant are replayed again, harmlessly.
async function cursor(db) {
  const r = await one(db, "SELECT max(occurred_at) at FROM attr_ledger WHERE mode='backfill' AND kind IN ('signup.received','signup.duplicate','sale.received','attendance.recorded','attendance.no_show')");
  return r?.at ? new Date(r.at) : new Date(0);
}
// The merged history in time order: sign-ups, then Zoom outcomes, then attendance known by email, then payments at the same instant.
async function batch(db, t0, after, size) {
  return (await db.query(`SELECT *,ts::text tsx FROM (
      SELECT 'r' k,id,ts FROM registrations WHERE ts<$1
      UNION ALL SELECT 'a',g.id,COALESCE(g.first_joined_at,w.ended_at,w.starts_at) FROM workshop_registrants g JOIN workshops w ON w.id=g.workshop_id WHERE g.outcome IS NOT NULL AND g.contact_id IS NOT NULL
      UNION ALL SELECT 'g',r.id,r.attended_at FROM registrations r WHERE r.attended_at IS NOT NULL AND r.contact_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM workshop_registrants g WHERE g.registration_id=r.id AND g.outcome='attended')
      UNION ALL SELECT 'p',id,ts FROM payments WHERE ts<$1) s
    WHERE ts<$1 AND (ts,CASE k WHEN 'r' THEN 1 WHEN 'a' THEN 2 WHEN 'g' THEN 3 ELSE 4 END,id) > ($2,$3,$4) ORDER BY ts,CASE k WHEN 'r' THEN 1 WHEN 'a' THEN 2 WHEN 'g' THEN 3 ELSE 4 END,id LIMIT $5`,
  [t0, after.ts, after.ord, after.id, size])).rows;
}
async function item(pool, it, counts, now) {
  await transaction(pool, async db => {
    const ctx = { db, mode: 'backfill', actor: 'backfill', now, prefix: 'backfill:' };
    if (it.k === 'r') {
      const r = await one(db, `SELECT r.*,(SELECT min(workshop_id) FROM workshop_registrants g WHERE g.registration_id=r.id) workshop_id,
        (SELECT code FROM creators c WHERE c.id=r.suggested_creator_id) page FROM registrations r WHERE r.id=$1`, [it.id]);
      if (!r.contact_id) { counts.skipped_no_contact++; return; }
      const noCookie = r.source !== 'app';
      const out = await signup.record(ctx, { key: `backfill:registrations:${r.id}`, contactId: r.contact_id, emailHmac: r.email_hmac, t: r.ts, source: 'backfill',
        vid: noCookie ? null : r.cookie_id, vidQuality: 'legacy_cookie', code: r.referral_code, page: r.page, workshopId: r.workshop_id, registrationId: r.id,
        ipHmac: r.ip_hmac, disposable: (r.flags || []).includes('disposable_email') });
      counts[out.replay ? 'replayed' : out.duplicate ? 'duplicates' : 'signups']++;
      if (out.leadId && !out.duplicate && !out.replay) counts.leads++;
      await shadow.diffRegistration(db, r.id);
    } else if (it.k === 'a') {
      const g = await one(db, 'SELECT * FROM workshop_registrants WHERE id=$1', [it.id]);
      await attendance.fromZoom(ctx, { workshopId: g.workshop_id, contactId: g.contact_id, outcome: g.outcome, at: it.ts, key: `backfill:workshop_registrants:${g.id}` });
      counts.attendance++;
    } else if (it.k === 'g') {
      const r = await one(db, 'SELECT id,contact_id FROM registrations WHERE id=$1', [it.id]);
      await attendance.fromEmail(ctx, { contactId: r.contact_id, at: it.ts, key: `backfill:registrations:${r.id}:attended` });
      counts.attendance++;
    } else {
      const p = await one(db, 'SELECT * FROM payments WHERE id=$1', [it.id]);
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [p.stripe_charge_id || `payment:${p.id}`]);
      await compat.mirrorPayment(ctx, p.id);
      await sale.record(ctx, p, `backfill:payments:${p.id}`);
      await shadow.diffPayment(db, p.id, now);
      counts.payments++;
    }
  });
}
// Runs to the end (or `limit` items) and returns counts. On completion: marks done and re-diffs every shadow diff marked pending_backfill.
async function run(pool, { size = 500, limit = Infinity, log = () => {}, now = new Date() } = {}) {
  const t0 = await start(pool, now);
  const counts = { t0: t0.toISOString(), signups: 0, duplicates: 0, replayed: 0, leads: 0, attendance: 0, payments: 0, skipped_no_contact: 0, done: false };
  const from = await cursor(pool);
  let after = { ts: new Date(+from - 1), ord: 0, id: 0 }, seen = 0;
  for (;;) {
    const items = await batch(pool, t0, after, Math.min(size, limit - seen));
    if (!items.length) break;
    for (const it of items) { await item(pool, it, counts, new Date()); after = { ts: it.tsx, ord: ORDER[it.k], id: it.id }; }
    seen += items.length;
    log(`attr.backfill batch items=${items.length} through=${after.ts}`);
    if (seen >= limit) return counts;
  }
  await transaction(pool, async db => {
    await db.query("INSERT INTO platform_settings(key,value) VALUES('attribution_backfill_done',$1) ON CONFLICT(key) DO NOTHING", [new Date().toISOString()]);
    for (const d of (await db.query("SELECT entity,entity_ref FROM attr_shadow_diffs WHERE resolved_at IS NULL AND engine ? 'pending_backfill'")).rows)
      await (d.entity === 'registration' ? shadow.diffRegistration(db, d.entity_ref) : shadow.diffPayment(db, d.entity_ref));
    await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('attribution backfill finished','attribution',$1)", [JSON.stringify(counts).slice(0, 500)]);
  });
  counts.done = true;
  return counts;
}
module.exports = { start, run, cursor };
