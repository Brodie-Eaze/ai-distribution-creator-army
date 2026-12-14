// The credit rule (R-20 to R-32), in one transaction under the person lock that registration already takes.
// Candidates CLICK > CODE > PAGE, one winner; a CLICK lead locks the person for the sale window, CODE and PAGE leads are provisional.
const ledger = require('./ledger');
const terms = require('./terms');
const identity = require('./identity');
const { assign } = require('./session');
const fraud = require('./fraud');
const { REGISTRATION_DEDUPE_MS } = require('../../lib/rules');
const one = async (db, sql, v) => (await db.query(sql, v)).rows[0] || null;
const same = (a, b) => a != null && b != null && String(a) === String(b);
const IDENTITY_SOURCE = { app: 'signup', funnel: 'signup', page: 'signup', manual: 'signup', ghl_hook: 'ghl_hook', ghl_sync: 'ghl_sync', backfill: 'backfill' };

// A typed code or the page's creator, only when that creator is active and not paused (R-29).
async function activeCreator(db, ref) {
  if (!ref) return null;
  const found = await require('../../lib/links').resolveCreator(db, String(ref).trim().toLowerCase());
  return found && found.creator.status === 'active' && !found.creator.paused_at ? found.creator : null;
}

// inp: { key, contactId, emailHmac, t, vid, vidQuality ('cookie'|'legacy_cookie'|'form'), clickRef, code, page, source, workshopId,
//        registrationId, ipHmac, disposable, templateVersion (workshop funnel page version) }. ctx: { db, mode, actor, privacy }.
async function record(ctx, inp) {
  const { db } = ctx, t = new Date(inp.t), key = inp.key, P = inp.contactId;
  await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [inp.emailHmac]);
  // R-63: the replay hash covers only the decision inputs, so a resubmit that fixes a typo in a name is a plain replay.
  const h = ledger.sha([String(P), inp.workshopId || null, inp.clickRef || null, inp.vid || null, inp.code || null, inp.page || null]).slice(0, 32);
  const prior = await ledger.find(db, key);
  if (prior) {
    if (prior.data.h !== h) await ledger.keyReuse(db, ctx.privacy, { source: 'signup', key });
    return { replay: true, signupId: prior.signup_id, leadId: prior.lead_id, creatorId: prior.creator_id };
  }
  const base = { mode: ctx.mode, actor: ctx.actor, at: t, contactId: P };
  const tv = await terms.live(db, t), session = await assign(db, t, inp.workshopId, { dates: ctx.mode === 'backfill' });
  // Visitor ids from a URL or another system (form field, GHL hook) never create a link (R-12, R-60); only a cookie does.
  const ownVisitor = inp.vid && inp.vidQuality !== 'form' && inp.source !== 'ghl_hook' ? inp.vid : null;
  if (ownVisitor) await identity.link(ctx, { vid: ownVisitor, contactId: P, source: IDENTITY_SOURCE[inp.source] || 'signup', at: t, key, quality: inp.vidQuality });

  // R-32: one sign-up per person and session; without a session, a repeat inside the dedupe window is the same sign-up.
  const dup = session.key !== 'none'
    ? await one(db, 'SELECT * FROM attr_signups WHERE contact_id=$1 AND session_key=$2', [P, session.key])
    : await one(db, "SELECT * FROM attr_signups WHERE contact_id=$1 AND session_key='none' AND signed_up_at BETWEEN $2 AND $3 ORDER BY signed_up_at DESC LIMIT 1", [P, new Date(+t - REGISTRATION_DEDUPE_MS), t]);
  if (dup) {
    const lead = dup.lead_id ? await one(db, 'SELECT * FROM attr_leads WHERE id=$1', [dup.lead_id]) : null;
    await ledger.append(db, { ...base, key, kind: 'signup.duplicate', signupId: dup.id, leadId: dup.lead_id, creatorId: lead?.creator_id, data: { h, session_key: session.key, source: inp.source } });
    return { duplicate: true, signupId: dup.id, leadId: dup.lead_id, creatorId: lead?.creator_id ?? null, lead };
  }

  // R-24: a lead past its sale window expires here, lazily, and the rule runs fresh.
  let L = await one(db, "SELECT * FROM attr_leads WHERE contact_id=$1 AND state IN ('provisional','locked') FOR UPDATE", [P]);
  if (L && +L.expires_at <= +t) {
    await db.query("UPDATE attr_leads SET state='expired' WHERE id=$1", [L.id]);
    await ledger.append(db, { ...base, key: `${key}:expired`, kind: 'lead.expired', reason: 'WINDOW_ENDED', leadId: L.id, creatorId: L.creator_id, terms: L.terms_version });
    L = null;
  }

  // R-21: candidates, each computed on its own.
  const vids = [...new Set([ownVisitor || (inp.vidQuality === 'form' ? inp.vid : null), ...await identity.linked(db, P, t)].filter(Boolean))];
  let click = await one(db, `SELECT k.id,k.ts,k.creator_id,k.cookie_id FROM clicks k JOIN creators c ON c.id=k.creator_id
    WHERE k.counted AND c.status='active' AND k.ts BETWEEN $1 AND $2 AND (k.id=$3 OR k.cookie_id=ANY($4::text[])) ORDER BY k.ts DESC,k.id DESC LIMIT 1`,
  [new Date(+t - terms.days(tv.click_window_days)), t, inp.clickRef || null, vids]);
  // R-12 reuse: a click ref that already credited another person gives only a PAGE candidate (flag shared_click).
  let shared = null;
  if (click && same(click.id, inp.clickRef) && !vids.includes(click.cookie_id)
    && await one(db, 'SELECT 1 AS x FROM attr_signups s JOIN attr_leads l ON l.id=s.lead_id WHERE s.click_ref_click_id=$1 AND s.contact_id<>$2 LIMIT 1', [click.id, P])) {
    shared = await one(db, "SELECT * FROM creators WHERE id=$1 AND status='active' AND paused_at IS NULL", [click.creator_id]); click = null;
  }
  const code = await activeCreator(db, inp.code), page = shared || await activeCreator(db, inp.page);
  const cands = [click && { type: 'CLICK', creatorId: click.creator_id, click }, code && { type: 'CODE', creatorId: code.id }, page && { type: 'PAGE', creatorId: page.id }].filter(Boolean);
  const contend = (c, reason) => ledger.append(db, { ...base, key: `${key}:contender:${c.type}`, kind: 'lead.contender', reason, creatorId: c.creatorId, clickId: c.click?.id, terms: tv.version, data: { match_type: c.type } });

  const create = async (win, losers, superseded) => {
    const creator = await one(db, 'SELECT id,email_hmac FROM creators WHERE id=$1', [win.creatorId]);
    // R-28: the buyer is the creator, or this browser signed in as the creator.
    const self = same(creator.email_hmac, inp.emailHmac) || (vids.length > 0 && !!await one(db, 'SELECT 1 AS x FROM attr_identity_links WHERE vid=ANY($1::text[]) AND creator_id=$2 LIMIT 1', [vids, win.creatorId]));
    if (self && (await require('../../lib/links').settings(db)).self_referral === 'block') {
      await ledger.append(db, { ...base, key: `${key}:rejected`, kind: 'lead.rejected', reason: 'SELF_REFERRAL', creatorId: win.creatorId, clickId: win.click?.id, terms: tv.version, data: { match_type: win.type } });
      return null;
    }
    const holds = [], flags = [];
    if (win.type === 'CODE') holds.push('unverified_code');
    if (win.type === 'PAGE') holds.push('page_only');
    if (self) holds.push('self_referral');
    if (win.type === 'CLICK' && code && !same(code.id, win.creatorId)) { holds.push('code_click_conflict'); flags.push('code_click_conflict'); }
    if (shared && win.type === 'PAGE') flags.push('shared_click');
    let state = win.type === 'CLICK' ? 'locked' : 'provisional';
    // R-23b: a browser already linked to another person's live lead can only give a provisional lead.
    if (win.type === 'CLICK' && await one(db, `SELECT 1 AS x FROM attr_identity_links i JOIN attr_leads l ON l.contact_id=i.contact_id AND l.state IN ('provisional','locked')
      WHERE i.vid=$1 AND i.contact_id<>$2 LIMIT 1`, [win.click.cookie_id, P])) { state = 'provisional'; flags.push('shared_visitor'); }
    const sig = await fraud.signup(db, await fraud.rules(db), { contactId: P, creatorId: win.creatorId, click: win.click, t, ipHmac: inp.ipHmac, disposable: inp.disposable });
    flags.push(...sig.flags);
    if (superseded) await db.query("UPDATE attr_leads SET state='superseded' WHERE id=$1", [superseded.id]);
    const lead = await one(db, `INSERT INTO attr_leads(contact_id,creator_id,state,match_type,click_id,click_at,credited_at,expires_at,terms_version,hold_reasons,flags)
      VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`, [P, win.creatorId, state, win.type, win.click?.id || null, win.click?.ts || null, t,
      new Date(+t + terms.days(tv.sale_window_days)), tv.version, holds, flags]);
    if (superseded) {
      await db.query('UPDATE attr_leads SET superseded_by=$2 WHERE id=$1', [superseded.id, lead.id]);
      await ledger.append(db, { ...base, key: `${key}:superseded`, kind: 'lead.superseded', reason: 'SUPERSEDED_BY_CLICK', leadId: superseded.id, creatorId: superseded.creator_id, data: { by_lead: Number(lead.id) } });
    }
    await ledger.append(db, { ...base, key: `${key}:lead`, kind: 'lead.credited', leadId: lead.id, creatorId: lead.creator_id, clickId: lead.click_id, terms: tv.version,
      data: { match_type: lead.match_type, state, holds, flags, obs: sig.obs } });
    for (const c of losers) await contend(c, 'LOST_PRECEDENCE');
    return lead;
  };

  // R-22, R-23: precedence and lock.
  let lead = L;
  const [win, ...losers] = cands;
  if (L && L.state === 'provisional' && win?.type === 'CLICK' && !same(win.creatorId, L.creator_id)) lead = await create(win, losers, L);
  else if (L) { for (const c of cands) if (!same(c.creatorId, L.creator_id)) await contend(c, 'LEAD_LOCKED'); }
  else if (win) lead = await create(win, losers, null);

  const s = await one(db, `INSERT INTO attr_signups(contact_id,session_key,session_rule,workshop_id,registration_id,lead_id,source,vid,click_ref_click_id,signed_up_at)
    VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING *`, [P, session.key, session.rule, session.workshopId, inp.registrationId || null, lead?.id || null, inp.source,
    ledger_vid(inp.vid), inp.clickRef || null, t]);
  await ledger.append(db, { ...base, key, kind: 'signup.received', signupId: s.id, leadId: lead?.id, creatorId: lead?.creator_id, terms: tv.version,
    data: { h, session_key: session.key, session_rule: session.rule, source: inp.source, ...(inp.templateVersion ? { template_version: Number(inp.templateVersion) } : {}) } });
  return { signupId: s.id, leadId: lead?.id || null, creatorId: lead?.creator_id ?? null, lead, matchType: lead?.match_type || null, winner: win?.type || null };
}
const ledger_vid = v => /^[A-Za-z0-9_-]{43}$/.test(v || '') ? v : null;

// R-27: the owner confirms a provisional CODE or PAGE lead. A reason is required; the lead becomes locked.
async function confirm(ctx, leadId, { reason, nonce }) {
  const why = typeof reason === 'string' ? reason.trim() : '';
  if (!why || why.length > 300) throw Object.assign(new Error('Request could not be completed'), { status: 400, publicMessage: 'Give a reason for confirming.' });
  const lead = await one(ctx.db, "UPDATE attr_leads SET state='locked' WHERE id=$1 AND state='provisional' RETURNING *", [leadId]);
  if (!lead) throw Object.assign(new Error('Request could not be completed'), { status: 409, publicMessage: 'Only a provisional lead can be confirmed.' });
  await ledger.append(ctx.db, { key: `review:lead:${leadId}:confirm:${nonce}`, kind: 'lead.confirmed', mode: ctx.mode, actor: 'owner', reason: 'REVIEW_APPROVED',
    leadId, creatorId: lead.creator_id, contactId: lead.contact_id, data: { reason_length: why.length } });
  return lead;
}
module.exports = { record, confirm };
