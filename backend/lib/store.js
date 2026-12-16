const crypto = require('node:crypto');
const { transaction } = require('./db');
const { token, tokenHash } = require('./security');
const { REGISTRATION_DEDUPE_MS, WELCOME_LINK_DAYS } = require('./rules');
const WELCOME_UNTIL = `now()+interval '${WELCOME_LINK_DAYS} days'`;
// The click window of the terms version live at that instant (engine/attribution/terms.js).
const termsAt = (db, at) => require('../engine/attribution/terms').at(db, at);
const fail = (status, publicMessage) => { throw Object.assign(new Error('Request could not be completed'), { status, publicMessage }); };
const rows = async (db, sql, values = []) => {
  try { return (await db.query(sql, values)).rows; }
  catch (error) { error.database = true; throw error; }
};
const first = async (db, sql, values) => (await rows(db, sql, values))[0] || null;
// An interview email still waiting to go is stopped once the application moves on (booked by hand, approved, declined, or sent again).
const dropInvite = (db, id) => db.query("UPDATE messages SET status='cancelled',locked_at=NULL WHERE status='queued' AND id=(SELECT interview_message_id FROM applications WHERE id=$1)", [id]);

class Store {
  // env (HMAC_KEY, PUBLIC_URL) lets register write the contact and touches; without it they are skipped (phone lookup needs HMAC_KEY).
  constructor(pool, privacy, env = null) { this.pool = pool; this.privacy = privacy; this.env = env; }
  decode(c) { return c ? { ...c, display_name: this.privacy.decrypt(c.display_name, 'creators.display_name') } : null; }
  // A creator link name, retired or live, or the older creator code. Anything else is no creator.
  async creator(code) {
    const found = await require('./links').resolveCreator(this.pool, code);
    return found?.creator.status === 'active' ? this.decode(found.creator) : null;
  }
  // The welcome (setup) link. Good until setup is finished (onboarding.refresh clears it) and for WELCOME_LINK_DAYS from when it was made.
  async byToken(value) {
    if (!/^[\w-]{43}$/.test(value)) return null;
    return this.decode(await first(this.pool, `SELECT c.*,(SELECT slug FROM creator_slugs g WHERE g.creator_id=c.id AND g.retired_at IS NULL) AS slug FROM creators c
      WHERE onboarding_token_hash=$1 AND onboarding_expires_at>now() AND status='active'`, [tokenHash(value)]));
  }
  async bySession(session) {
    if (session?.role !== 'creator' || !/^\d+$/.test(String(session.id))) return null;
    return this.decode(await first(this.pool, "SELECT c.*,(SELECT slug FROM creator_slugs g WHERE g.creator_id=c.id AND g.retired_at IS NULL) AS slug FROM creators c WHERE id=$1 AND dashboard_token_hash=$2 AND status='active'", [session.id, session.binding]));
  }
  // One open application or creator per email (email_hmac is of the lowercased address). A repeat returns { duplicate: true }
  // and writes nothing, so no second task, alert or email. The lock makes two simultaneous submits one.
  async apply(a, ip) {
    const hmac = this.privacy.email(a.email);
    return transaction(this.pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,2))', [hmac]);
      if (await first(db, "SELECT 1 AS yes FROM applications WHERE email_hmac=$1 AND status='pending' UNION ALL SELECT 1 FROM creators WHERE email_hmac=$1 LIMIT 1", [hmac])) return { duplicate: true };
      return first(db, 'INSERT INTO applications(email_hmac,payload_enc,ip_hmac) VALUES($1,$2,$3) RETURNING id',
        [hmac, this.privacy.encrypt(JSON.stringify(a), 'applications.payload_enc'), ip]);
    });
  }
  // Every request is kept; `counted` says whether it credits anyone. extra.filter is a reason decided by the caller (bot, paused link, ...).
  // Otherwise the same IP and user agent on the same creator inside the repeat window is a repeat of a counted click (spec 7.2 and D14), found
  // under a lock so simultaneous requests (a prefetch racing the visit) count once. A repeat keeps the earlier visitor id when the browser sent none.
  async click(creator, cid, ip, ua, utm, touch = null, extra = {}) {
    const links = require('./links');
    return transaction(this.pool, async db => {
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,1))', [`${creator.id}:${ip}:${ua}`]);
      let reason = extra.filter || null, cookieId = cid;
      if (!reason) {
        const minutes = (await links.settings(db)).repeat_window_minutes;
        const prior = await first(db, `SELECT id,ts,cookie_id FROM clicks WHERE creator_id=$1 AND ip_hmac=$2 AND ua=$3 AND counted AND ts>$4 ORDER BY ts DESC,id DESC LIMIT 1`,
          [creator.id, ip, ua, new Date(Date.now() - minutes * 60000)]);
        if (prior) { reason = 'repeat'; if (extra.cookieFresh) cookieId = prior.cookie_id; }
      }
      const click = await first(db, `INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac,link_template_id,link_id,sub_id,slug,device,counted,filter_reason)
        VALUES($1,$2,$3,$4,$5,(SELECT email_hmac FROM registrations WHERE cookie_id=$2 ORDER BY ts DESC,id DESC LIMIT 1),$6,$7,$8,$9,$10,$11,$12) RETURNING id,ts`,
      [creator.id, cookieId, ip, ua, utm, touch?.linkTemplateId || null, extra.linkId || null, extra.subId || null, extra.slug || null, extra.device || null, !reason, reason]);
      if (reason) return { ...click, repeat: reason === 'repeat', counted: false, reason, cookie_id: cookieId };
      if (touch?.query) {
        const defs = await rows(db,'SELECT model,key,query_key,data_type,options FROM custom_fields WHERE capture AND deleted_at IS NULL');
        const values = Object.fromEntries(defs.filter(f => Object.hasOwn(touch.query,f.query_key)).map(f => [f.query_key,touch.query[f.query_key]]));
        if (Object.keys(values).length) await db.query('UPDATE clicks SET captured_fields_enc=$2 WHERE id=$1',[click.id,this.privacy.encrypt(JSON.stringify(values),'clicks.captured_fields')]);
      }
      if (touch) await require('./tracking').record(db, this, { ...touch, kind: 'link', cookieId: cid, clickId: click.id, creatorId: creator.id, ua, at: click.ts, linkId: extra.linkId, subId: extra.subId });
      return { ...click, repeat: false, counted: true, reason: null, cookie_id: cookieId };
    });
  }
  // Who gets the sign-up (spec 7.4), first match wins: the referral code the person typed, the click id from the form, the cookie, then nobody.
  // A creator's own sign-up through their own link is recorded and flagged (self_referral), or dropped when the owner chose "block" (D6).
  async credit(db, a, cookies, emailHmac, ip, now) {
    const links = require('./links'), set = await links.settings(db);
    const click = cookies.ca_cid ? await first(db, `SELECT k.ts,k.captured_fields_enc,c.id,c.code,c.email_hmac AS own_email FROM counted_clicks k JOIN creators c ON c.id=k.creator_id
      WHERE k.cookie_id=$1 AND c.status='active' AND c.paused_at IS NULL AND k.ts >= $2 AND k.ts <= $3 ORDER BY k.ts DESC,k.id DESC LIMIT 1`, [cookies.ca_cid, new Date(+now - (await termsAt(db, now)).windowMs), now]) : null;
    const named = cookies.ca_ref ? (await links.resolveCreator(db, cookies.ca_ref))?.creator : null;
    const clicked = click && named && String(named.id) === String(click.id) ? click : null;
    const typedRef = typeof a.referral_code === 'string' ? await links.resolveCreator(db, a.referral_code.trim()) : null;
    // A paused creator earns nothing, whichever way the sign-up names them (GAPS public-creator-link).
    const typed = typedRef?.creator.status === 'active' && !typedRef.creator.paused_at ? typedRef.creator : null;
    const flags = [];
    let chosen = clicked && { id: clicked.id, own: clicked.own_email }, method = clicked ? (cookies.cid_source === 'form' ? 'click_param' : 'cookie') : null;
    if (typed && String(typed.id) !== String(chosen?.id)) {
      if (chosen) flags.push('code_cookie_conflict');
      if (!chosen || set.code_wins === 'on') { chosen = { id: typed.id, own: typed.email_hmac }; method = 'code'; }
    }
    if (chosen && chosen.own === emailHmac) { if (set.self_referral === 'hold') flags.push('self_referral'); else chosen = null; }
    if (chosen) {
      if (require('./disposable-domains').has(a.email)) flags.push('disposable_email');
      if (await first(db, `SELECT 1 AS x FROM creators WHERE id=$1 AND agreement_ip_hmac=$2 UNION ALL SELECT 1 FROM clicks WHERE creator_id=$1 AND ip_hmac=$2 AND filter_reason='self' AND ts>$3 LIMIT 1`,
        [chosen.id, ip, new Date(+now - 30 * 86400000)])) flags.push('same_ip_as_creator');
    }
    const creator = chosen ? this.decode(await first(db, 'SELECT * FROM creators WHERE id=$1', [chosen.id])) : null;
    const verified = !!(clicked && creator && String(clicked.id) === String(creator.id));
    // Named by the page only (no cookie, nothing typed): the owner decides. Never for the creator's own email.
    const suggested = !creator ? await first(db, "SELECT id FROM creators WHERE (code=$1 OR id=(SELECT creator_id FROM creator_slugs WHERE slug=$1)) AND status='active' AND email_hmac IS DISTINCT FROM $2", [a.creator_code, emailHmac]) : null;
    return { click: clicked, verified, creator, suggested, method, flags, code: typed ? String(a.referral_code).trim().toLowerCase().slice(0, 30) : null };
  }
  // opts.at: when the person actually signed up (GHL sync imports later). It is the registration's ts, so an owner credit
  // from review (attributed_at=ts) carries the real sign-up date. opts.unlessExists: return the person's existing
  // registration instead of adding one (GHL sync), checked under the same lock.
  // shortcut: the click window is still measured from import time; measure it from opts.at once GHL click ids are known to predate the submission.
  async register(a, cookies, ip, opts = {}) {
    return transaction(this.pool, async db => {
      const now = new Date(), at = opts.at ? new Date(opts.at) : now, emailHmac = this.privacy.email(a.email);
      // One lock per person, shared with contacts.upsert, so a sync import and the live GHL hook never both add a registration.
      await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [emailHmac]);
      if (opts.unlessExists) {
        const old = await first(db, 'SELECT id FROM registrations WHERE email_hmac=$1 ORDER BY ts,id LIMIT 1', [emailHmac]);
        if (old) return { id: old.id, creator: null, existing: true };
      }
      // One sign-up per person per session: a double submit or the back button returns the first sign-up, and the first keeps the credit.
      // Without a session (the plain workshop page) the same email from the same browser inside REGISTRATION_DEDUPE_MS is the same sign-up.
      const again = opts.workshopId
        ? await first(db, `SELECT r.id,r.creator_id FROM registrations r JOIN workshop_registrants g ON g.registration_id=r.id WHERE g.workshop_id=$1 AND r.email_hmac=$2 ORDER BY r.id LIMIT 1`, [opts.workshopId, emailHmac])
        : opts.at || !cookies.ca_cid ? null : await first(db, 'SELECT id,creator_id FROM registrations WHERE email_hmac=$1 AND cookie_id=$2 AND ts>$3 ORDER BY ts DESC,id DESC LIMIT 1', [emailHmac, cookies.ca_cid, new Date(+now - REGISTRATION_DEDUPE_MS)]);
      if (again) return { id: again.id, creator: again.creator_id ? this.decode(await first(db, 'SELECT * FROM creators WHERE id=$1', [again.creator_id])) : null, existing: true };
      // opts.held: a GHL post without the secret header, naming click id opts.held. Taken only for a counted click inside the window
      // that no sign-up has used yet (one click, one sign-up), and never credited here: the click's creator is suggested and the owner
      // decides in Queues. The click is not linked to the person, so no sale can reach the creator through it before that.
      let held = null;
      if (opts.held) {
        await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', ['cid:' + opts.held]);
        const k = await first(db, `SELECT k.creator_id FROM counted_clicks k JOIN creators c ON c.id=k.creator_id WHERE k.cookie_id=$1 AND c.status='active' AND c.paused_at IS NULL
          AND k.ts >= $2 AND k.ts <= $3 ORDER BY k.ts DESC,k.id DESC LIMIT 1`, [opts.held, new Date(+now - (await termsAt(db, now)).windowMs), now]);
        if (!k || await first(db, 'SELECT 1 AS x FROM registrations WHERE cookie_id=$1 LIMIT 1', [opts.held])) fail(401);
        held = { id: k.creator_id };
      }
      const credit = held ? { click: null, verified: false, creator: null, suggested: held, method: null, flags: [], code: null } : await this.credit(db, a, cookies, emailHmac, ip, now);
      const { click, verified, creator, suggested } = credit;
      const registration = await first(db, `INSERT INTO registrations(creator_id,suggested_creator_id,needs_review,email_hmac,payload_enc,ip_hmac,cookie_id,attributed_at,ts,referral_code,attribution_method,flags)
        VALUES($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,now()),$10,$11,$12) RETURNING id`, [creator?.id || null, suggested?.id || null, !!suggested,
        emailHmac, this.privacy.encrypt(JSON.stringify(a), 'registrations.payload_enc'), ip, cookies.ca_cid || opts.held || null, creator ? (verified ? click.ts : at) : null, opts.at ? at : null,
        credit.code, creator ? credit.method : null, credit.flags]);
      if (verified) await db.query('UPDATE clicks SET email_hmac=$1 WHERE cookie_id=$2 AND email_hmac IS NULL', [emailHmac, cookies.ca_cid]);
      if (held) await db.query("INSERT INTO admin_audit(action,target,detail) VALUES('ghl sign-up held for review',$1,'no secret header')", [String(registration.id)]);
      // Spec 0.2 and 3.4: contact, first and last touch, then registration.created, all in this transaction. None of it touches money.
      const platform = require('./platform');
      let contact = null;
      if (this.env?.HMAC_KEY) {
        const system = { pool: this.pool, privacy: this.privacy, env: this.env, log: () => {} };
        contact = await platform.contacts.upsert(db, system, { ...a, at, attribution: a.utm });
        await db.query('UPDATE registrations SET contact_id=$2 WHERE id=$1', [registration.id, contact.id]);
        if (verified && click.captured_fields_enc) {
          const fields = require('./custom-values').fields;
          const submitted = JSON.parse(this.privacy.decrypt(click.captured_fields_enc,'clicks.captured_fields'));
          const defs = await rows(db,'SELECT * FROM custom_fields WHERE capture AND deleted_at IS NULL AND query_key=ANY($1::text[])',[Object.keys(submitted)]);
          const block = {fields:defs.map(f => ({field_key:f.model+'.'+f.key,hidden:true}))};
          const values = fields.accept(defs,block,submitted);
          await fields.write(db,this.privacy,{contactId:contact.id,registrationId:registration.id},values);
        }
        // opts.answers: the owner's own questions on the workshop page, already checked (lib/workshop-page.js).
        // Last, so what a guest typed beats a value that came in on the link.
        if (opts.answers && Object.keys(opts.answers).length) await require('./custom-values').fields.write(db, this.privacy, { contactId: contact.id, registrationId: registration.id }, opts.answers);
        await require('./tracking').attachRegistration(db, system, { registrationId: registration.id, contactId: contact.id, cookieId: cookies.ca_cid, at });
        // A typed or prefilled code is a touch of its own, once per contact, creator and Brisbane day (spec 7.6).
        if (creator && credit.method === 'code' && !(await first(db, `SELECT 1 AS x FROM touches WHERE kind='code' AND contact_id=$1 AND creator_id=$2 AND ts>=$3`, [contact.id, creator.id, require('./metrics').startOfDay(at)])))
          await require('./tracking').record(db, system, { kind: 'code', cookieId: cookies.ca_cid, contactId: contact.id, creatorId: creator.id, url: `${this.env.PUBLIC_URL}/w/${creator.code}`, ip, at });
      }
      const u = a.utm || {};
      await platform.events.emit(db, { type: 'registration.created', dedupeKey: `reg:${registration.id}`, creatorId: creator?.id || null, contactId: contact?.id || null, occurredAt: at,
        data: { registration_id: Number(registration.id), workshop_id: opts.workshopId || null, link_campaign: u.utm_campaign || null, utm_source: u.utm_source || null } });
      // Attribution shadow (phase D): a no-op unless attribution_mode is 'shadow'; it can never fail this registration.
      await require('../engine/attribution/shadow').afterRegister(db, this.env?.log, { a, cookies, ip, opts, result: { id: registration.id } });
      return { id: registration.id, creator };
    });
  }
  async attribute(id) {
    const r = await first(this.pool, `UPDATE registrations SET creator_id=suggested_creator_id,attributed_at=ts,needs_review=false
      WHERE id=$1 AND needs_review AND suggested_creator_id IS NOT NULL AND creator_id IS NULL RETURNING id`, [id]);
    if (!r) fail(409);
    await require('../engine/attribution/shadow').afterAttribute(this.pool, this.env?.log, id);
  }
  async relayResult(table, id, error) {
    if (!['applications', 'registrations'].includes(table)) fail(400);
    await rows(this.pool, `UPDATE ${table} SET relayed_at=CASE WHEN $1::text IS NULL THEN now() ELSE NULL END,relay_error=$1 WHERE id=$2`, [error, id]);
  }
  async relayPayload(table, id) {
    if (!['applications', 'registrations'].includes(table)) fail(400);
    const r = await first(this.pool, `SELECT * FROM ${table} WHERE id=$1`, [id]);
    if (!r) fail(404);
    const a = JSON.parse(this.privacy.decrypt(r.payload_enc, `${table}.payload_enc`));
    if (table === 'applications') return a;
    const creator = r.creator_id ? this.decode(await first(this.pool, 'SELECT * FROM creators WHERE id=$1', [r.creator_id])) : null;
    return { ...a, creator_code: creator?.code || '', creator_name: creator?.display_name || '' };
  }
  async queues() {
    const unverified = (await rows(this.pool, `SELECT r.*,c.code FROM registrations r
      JOIN creators c ON c.id=r.suggested_creator_id WHERE r.needs_review ORDER BY r.ts DESC,r.id DESC`))
      .map(r => ({ ...r, data: JSON.parse(this.privacy.decrypt(r.payload_enc, 'registrations.payload_enc')) }));
    const unrelayed = [];
    for (const table of ['applications', 'registrations']) {
      for (const r of await rows(this.pool, `SELECT * FROM ${table} WHERE relayed_at IS NULL AND relay_error IS NOT NULL AND relay_error NOT IN ('Workshop funnel: not sent to GHL','GHL relays are off') ORDER BY id DESC`))
        unrelayed.push({ ...r, table, data: JSON.parse(this.privacy.decrypt(r.payload_enc, `${table}.payload_enc`)) });
    }
    const payments = await rows(this.pool, "SELECT * FROM payments WHERE status='needs_review' ORDER BY ts DESC,id DESC");
    const deletions = await rows(this.pool,'SELECT d.creator_id,d.requested_at,c.code FROM deletion_requests d JOIN creators c ON c.id=d.creator_id WHERE d.completed_at IS NULL ORDER BY d.requested_at');
    return { unverified, unrelayed, payments, deletions };
  }
  async status(id, status) {
    const r = await first(this.pool, "UPDATE creators SET status=$1 WHERE id=$2 AND ($1<>'active' OR NOT EXISTS (SELECT 1 FROM deletion_requests WHERE creator_id=$2)) RETURNING id", [status, id]);
    if (!r && await first(this.pool, 'SELECT 1 AS x FROM deletion_requests WHERE creator_id=$1', [id])) fail(409, 'They asked to delete their account, so they cannot be resumed. Erase their data from their profile.');
    if (!r) fail(404);
  }
  // Right to be forgotten (creator-lifecycle.md 5): personal details are erased and the request is closed. Commissions, payouts and the
  // agreement acceptance stay, unnamed, because tax and contract records must be kept. Only a creator who asked can be erased.
  async erase(id) {
    return transaction(this.pool, async db => {
      const req = await first(db, 'SELECT * FROM deletion_requests WHERE creator_id=$1 FOR UPDATE', [id]) || fail(409, 'They have not asked to delete their account.');
      if (req.completed_at) return { already: true };
      const c = await first(db, 'SELECT id,application_id,email_hmac FROM creators WHERE id=$1 FOR UPDATE', [id]) || fail(404);
      // Once erased they cannot sign in to add payout details, so money still owed would never be recorded as paid.
      if (await first(db, `SELECT 1 AS x FROM commissions WHERE creator_id=$1 AND status='pending'
          UNION ALL SELECT 1 FROM content_earnings WHERE creator_id=$1 AND status='pending' LIMIT 1`, [id]))
        fail(409, 'They are still owed money. Pay or settle what they are owed first, then erase.');
      await db.query(`UPDATE creators SET status='inactive',code='erased-'||id,display_name=$2,email_hmac=NULL,password_hash=NULL,dashboard_token_hash=$3,onboarding_token_hash=$4,signin_token_hash=NULL,
        payout_details_enc=NULL,payout_last3=NULL,payout_method=NULL,abn_enc=NULL,abn_last3=NULL,tax_residency=NULL,gst_registered=NULL,photo_url='',bio='',niche='',
        audience='',owner_note_enc=NULL,agreement_ip_hmac=NULL,leaderboard_visible=false WHERE id=$1`, [id, this.privacy.encrypt('Deleted creator', 'creators.display_name'), tokenHash(token()), tokenHash(token())]);
      // The application's phone goes on the SMS suppression list before it is blanked, so a later workshop sign-up under
      // another email with the same phone is never texted (a creator need not have been a workshop contact).
      const app = c.application_id && await first(db, 'SELECT payload_enc FROM applications WHERE id=$1', [c.application_id]);
      const appPhone = app ? JSON.parse(this.privacy.decrypt(app.payload_enc, 'applications.payload_enc')).phone : '';
      if (appPhone) {
        if (!this.env?.HMAC_KEY) throw new Error('erase needs HMAC_KEY to suppress the application phone');
        const h = require('./platform').phoneHmac(this.env, appPhone);
        // A phone with no digits (e.g. "n/a") hashes to '' and can never be texted: skip it so the erase still completes.
        if (h) await db.query("INSERT INTO suppressions(channel,to_hmac,reason) VALUES('sms',$1,'owner') ON CONFLICT (channel,to_hmac) DO UPDATE SET reason='owner'", [h]);
      }
      if (c.application_id) await db.query('UPDATE applications SET payload_enc=$2,email_hmac=$3 WHERE id=$1', [c.application_id,
        this.privacy.encrypt(JSON.stringify({ first_name: 'Deleted', last_name: 'creator', email: '', phone: '', platforms: [] }), 'applications.payload_enc'), 'erased:' + c.application_id]);
      for (const sql of ['DELETE FROM mobile_devices WHERE session_id IN (SELECT id FROM mobile_sessions WHERE creator_id=$1)', 'DELETE FROM mobile_sessions WHERE creator_id=$1', 'DELETE FROM mobile_identities WHERE creator_id=$1'])
        await db.query(sql, [id]);
      await db.query("UPDATE creator_links SET archived_at=COALESCE(archived_at,now()),label='Erased link' WHERE creator_id=$1", [id]);
      // Their link names (often their name or handle) are renamed and retired, so /c/<name> stops resolving and the name is free again.
      await db.query(`UPDATE creator_slugs s SET slug='erased-'||s.creator_id||'-'||x.n,retired_at=COALESCE(s.retired_at,now())
        FROM (SELECT slug, row_number() OVER (ORDER BY created_at, slug) AS n FROM creator_slugs WHERE creator_id=$1) x WHERE s.slug=x.slug`, [id]);
      // Social accounts: handles blanked, OAuth tokens deleted (returned so the caller can revoke them at the platform), platform ids freed.
      const tokens = await rows(db, `SELECT l.provider,l.token_enc FROM social_links l JOIN content_accounts a ON a.id=l.account_id
        WHERE a.creator_id=$1 AND l.token_enc IS NOT NULL FOR UPDATE OF l`, [id]);
      await db.query(`UPDATE social_links l SET status='revoked',token_enc=NULL,revoked_at=COALESCE(l.revoked_at,now()),external_user_id='erased-'||l.id,last_error=NULL
        FROM content_accounts a WHERE a.id=l.account_id AND a.creator_id=$1`, [id]);
      await db.query("UPDATE content_accounts SET removed_at=COALESCE(removed_at,now()),handle_enc=$2,handle_hmac='erased:'||id WHERE creator_id=$1",
        [id, this.privacy.encrypt('', 'content_accounts.handle')]);
      await db.query("UPDATE creator_pages SET fields='{}',enabled=false,updated_at=now() WHERE creator_id=$1", [id]);
      await db.query("UPDATE agreement_acceptances SET typed_name_enc='erased' WHERE creator_id=$1 AND typed_name_enc<>'erased'", [id]);
      // Every email or text to them (as creator or applicant), and the owner's "stuck in setup" alert that names them: address, subject and body redacted; anything still queued never goes out.
      await db.query(`UPDATE messages SET status=CASE WHEN status='queued' THEN 'cancelled' ELSE status END,payload_enc=$3,to_hmac='erased'
        WHERE creator_id=$1 OR (channel='email' AND to_hmac=$2) OR idempotency_key='stuck:'||$1`, [id, c.email_hmac || '', this.privacy.encrypt('{}', 'messages.payload_enc')]);
      // The same person as a workshop contact: name, email and device traces gone, only the keyed hash kept, and on the suppression
      // list for email (and SMS when a phone was on file), so no workflow, reminder or campaign reaches them again (owner, 15 Dec).
      if (c.email_hmac) {
        const k = await first(db, 'SELECT id,phone_hmac FROM contacts WHERE email_hmac=$1', [c.email_hmac]);
        for (const [channel, h] of [['email', c.email_hmac], ['sms', k?.phone_hmac]]) if (h)
          await db.query("INSERT INTO suppressions(channel,to_hmac,reason) VALUES($1,$2,'owner') ON CONFLICT (channel,to_hmac) DO UPDATE SET reason='owner'", [channel, h]);
        if (k) {
          await require('./platform').contacts.forgetIn(db, { privacy: this.privacy, log: this.env?.log }, k.id);
          await db.query('UPDATE touches SET ip_hmac=NULL,ua=NULL WHERE contact_id=$1', [k.id]);
        }
      }
      // Post links carry their handle (tiktok.com/@name/...), and a post id rebuilds that link. The rows stay as the earnings record; the URL and id do not.
      await db.query("UPDATE submissions SET url='erased' WHERE creator_id=$1", [id]);
      await db.query("UPDATE content_submissions SET url='erased',post_key='erased:'||id WHERE creator_id=$1", [id]);
      await db.query("UPDATE content_account_posts p SET url='erased',post_key='erased:'||p.id FROM content_accounts a WHERE a.id=p.account_id AND a.creator_id=$1", [id]);
      // Their drafts are video of them: the rows go here, the files are written down, and the caller deletes them once this commits.
      const drafts = await require('./plans').forget(db, id);
      await require('./kits').erase(db, id);
      await db.query('UPDATE deletion_requests SET completed_at=now() WHERE creator_id=$1', [id]);
      await db.query('INSERT INTO admin_audit(action,target) VALUES($1,$2)', ['creator erased on request', String(id)]);
      return { already: false, tokens, drafts };
    });
  }
  async attend(email) {
    await transaction(this.pool, async db => {
      const r = await first(db, `UPDATE registrations SET attended_at=now() WHERE id=
        (SELECT id FROM registrations WHERE email_hmac=$1 ORDER BY ts DESC,id DESC LIMIT 1) AND attended_at IS NULL RETURNING id,creator_id,contact_id,attended_at`, [this.privacy.email(email)]);
      // Only the first time attended_at is set (spec 0.2), so GHL-run workshops still drive workflows.
      if (r) await require('./platform').events.emit(db, { type: 'attendance.recorded', dedupeKey: `att:ghl:${r.id}`, creatorId: r.creator_id, contactId: r.contact_id,
        occurredAt: r.attended_at, data: { registration_id: Number(r.id) } });
      await require('../engine/attribution/shadow').afterAttend(db, this.env?.log, r);
    });
  }
  async applications() {
    // not_sent: the last interview email failed, bounced or was stopped, so "Link sent" would be untrue.
    return (await rows(this.pool, `SELECT a.*,m.status AS invite_status,m.last_error AS invite_error,m.sent_at AS invite_sent_at,
      CASE WHEN a.interview_status='link_sent' AND (m.status IN ('failed','suppressed','cancelled') OR m.provider_status IN ('bounced','logged')) THEN 'not_sent' ELSE a.interview_status END AS interview_status,
      (SELECT id FROM creators c WHERE c.application_id=a.id) AS creator_id
      FROM applications a LEFT JOIN messages m ON m.id=a.interview_message_id ORDER BY a.created_at DESC,a.id DESC`)).map(a => ({ ...a, data: JSON.parse(this.privacy.decrypt(a.payload_enc, 'applications.payload_enc')),
      decline_reason: a.decline_reason && this.privacy.decrypt(a.decline_reason, 'applications.decline_reason'),
      interview_notes: a.interview_notes_enc ? this.privacy.decrypt(a.interview_notes_enc, 'applications.interview_notes_enc') : '' }));
  }
  // Interview: status moves only between the known steps; notes are encrypted like the rest of the application.
  async interview(id, b) {
    const status = ['link_sent', 'booked', 'done', 'no_show'].includes(b.status) ? b.status : null;
    const notes = typeof b.notes === 'string' ? b.notes.trim().slice(0, 5000) : null;
    if (!status && notes === null) fail(400);
    const result = await transaction(this.pool, async db => {
      if (!await first(db, 'SELECT 1 FROM applications WHERE id=$1 FOR UPDATE', [id])) fail(404);
      if (status) await dropInvite(db, id);
      return first(db, `UPDATE applications SET interview_status=COALESCE($2,interview_status),interview_message_id=CASE WHEN $2::text IS NULL THEN interview_message_id END,
      interview_notes_enc=CASE WHEN $3::boolean THEN $4 ELSE interview_notes_enc END,interview_updated_at=now() WHERE id=$1 RETURNING id`,
      [id, status, notes !== null, notes ? this.privacy.encrypt(notes, 'applications.interview_notes_enc') : null]);
    });
    if (!result) fail(404);
  }
  async creators() {
    const creators = (await rows(this.pool, 'SELECT c.*,(SELECT slug FROM creator_slugs g WHERE g.creator_id=c.id AND g.retired_at IS NULL) AS slug FROM creators c ORDER BY created_at DESC,id DESC')).map(c => this.decode(c));
    const grouped = await groupedMetrics(this.pool, null, new Date(0));
    for (const c of creators) c.metrics = grouped[c.id] || emptyMetrics();
    return creators;
  }
  async approve(id) {
    return transaction(this.pool, async db => {
      const a = await first(db, 'SELECT * FROM applications WHERE id=$1 FOR UPDATE', [id]);
      if (!a) fail(404); if (a.status !== 'pending') fail(409);
      const data = JSON.parse(this.privacy.decrypt(a.payload_enc, 'applications.payload_enc')), dashboard = token(), onboarding = token();
      // One creator per email: a second application from the same person would make a second account that sign-in cannot tell apart.
      if (await first(db, 'SELECT id FROM creators WHERE email_hmac=$1 LIMIT 1', [this.privacy.email(data.email)])) fail(409, 'This email already belongs to a creator. Decline this application.');
      const name = `${data.first_name} ${data.last_name}`;
      const handle = new URL(data.platforms[0].link).pathname.split('/').filter(Boolean).at(-1) || 'creator';
      const slug = handle.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'creator';
      let creator;
      for (let i = 0; i < 10 && !creator; i++) {
        const suffix = Array.from({ length: 3 }, () => crypto.randomInt(36).toString(36)).join('');
        creator = await first(db, `INSERT INTO creators(application_id,code,display_name,dashboard_token_hash,onboarding_token_hash,email_hmac,onboarding_expires_at)
          VALUES($1,$2,$3,$4,$5,$6,${WELCOME_UNTIL}) ON CONFLICT(code) DO NOTHING RETURNING *`,
        [id, `${slug}-${suffix}`, this.privacy.encrypt(name, 'creators.display_name'), tokenHash(dashboard), tokenHash(onboarding), this.privacy.email(data.email)]);
      }
      if (!creator) fail(503);
      await db.query("UPDATE applications SET status='approved' WHERE id=$1", [id]);
      await dropInvite(db, id);
      await require('./links').ensureLinks(db, creator, { displayName: name, actor: 'system' });
      // Workshop funnel R-F01: the creator's pages exist from this commit on; a smoke check runs after it.
      await require('../engine/funnel').provision(db, creator.id, { smoke: true });
      await require('./platform').events.emit(db, { type: 'creator.approved', dedupeKey: `approved:${creator.id}`, creatorId: creator.id, data: {} });
      return { creator: this.decode(creator), data, dashboard, onboarding };
    });
  }
  async decline(id, reason) {
    const why = typeof reason === 'string' ? reason.trim() : '';
    if (!why || why.length > 500) fail(400, 'Give a reason for declining.');
    await transaction(this.pool, async db => {
      if (!await first(db, "UPDATE applications SET status='declined',decline_reason=$2 WHERE id=$1 AND status='pending' RETURNING id", [id, this.privacy.encrypt(why, 'applications.decline_reason')])) fail(409);
      await dropInvite(db, id);
    });
  }
  // A new invite link, good for WELCOME_LINK_DAYS, for a creator still setting up. One who finished setup gets none (onboarding is null):
  // callers send them a sign-in link instead. Sessions in the hub and the app are bound to the dashboard token (never a login link
  // itself), so it changes only when the owner asks for new private links (signOut), never for a reminder (creator-lifecycle.md 6).
  async reissue(id, { signOut = false } = {}) {
    return transaction(this.pool, async db => {
      const dashboard = signOut ? token() : null, onboarding = token();
      const c = await first(db, `UPDATE creators SET dashboard_token_hash=COALESCE($1,dashboard_token_hash),
        onboarding_token_hash=CASE WHEN onboarding_completed_at IS NULL THEN $2 ELSE onboarding_token_hash END,
        onboarding_expires_at=CASE WHEN onboarding_completed_at IS NULL THEN ${WELCOME_UNTIL} ELSE onboarding_expires_at END,
        signin_token_hash=CASE WHEN $1::text IS NULL THEN signin_token_hash END,signin_expires_at=CASE WHEN $1::text IS NULL THEN signin_expires_at END
        WHERE id=$3 AND status='active' RETURNING *`, [dashboard && tokenHash(dashboard), tokenHash(onboarding), id]);
      if (!c) fail(404);
      const a = await first(db, 'SELECT payload_enc FROM applications WHERE id=$1', [c.application_id]);
      return { creator: this.decode(c), data: JSON.parse(this.privacy.decrypt(a.payload_enc, 'applications.payload_enc')), dashboard, onboarding: c.onboarding_completed_at ? null : onboarding };
    });
  }
  // A sign-in link from the login page: its own token, good once for 30 minutes. The welcome (onboarding) link is left as it was.
  async signinLink(id) {
    const signin = token();
    const c = await first(this.pool, `UPDATE creators SET signin_token_hash=$1,signin_expires_at=now()+interval '30 minutes' WHERE id=$2 AND status='active' RETURNING *`, [tokenHash(signin), id]);
    if (!c) fail(404);
    const a = await first(this.pool, 'SELECT payload_enc FROM applications WHERE id=$1', [c.application_id]);
    return { creator: this.decode(c), data: JSON.parse(this.privacy.decrypt(a.payload_enc, 'applications.payload_enc')), signin };
  }
  // True while a sign-in token is unused and inside its 30 minutes; spends nothing.
  async signinValid(value) {
    if (!/^[\w-]{43}$/.test(value)) return false;
    return !!await first(this.pool, `SELECT 1 FROM creators WHERE signin_token_hash=$1 AND signin_expires_at>now() AND status='active'`, [tokenHash(value)]);
  }
  // Spends a sign-in token: the creator, or null when it is unknown, used or past its 30 minutes.
  async useSignin(value) {
    if (!/^[\w-]{43}$/.test(value)) return null;
    return this.decode(await first(this.pool, `UPDATE creators SET signin_token_hash=NULL,signin_expires_at=NULL
      WHERE signin_token_hash=$1 AND signin_expires_at>now() AND status='active' RETURNING *`, [tokenHash(value)]));
  }
  async onboarding(c, b, agreementVersion, ip) {
    if (b.agreement && b.agreement_version !== agreementVersion) fail(409);
    const checklist = Object.fromEntries(['link_copied', 'disclosure', 'discord', 'post_voice', 'post_disclosure', 'first_post'].map(k => [k, b[k] === true || b[k] === 'on']));
    await rows(this.pool, `UPDATE creators SET checklist=$1,
      agreement_accepted_at=CASE WHEN $2 THEN CASE WHEN agreement_version=$3 THEN agreement_accepted_at ELSE now() END ELSE agreement_accepted_at END,
      agreement_version=CASE WHEN $2 THEN $3 ELSE agreement_version END,
      agreement_ip_hmac=CASE WHEN $2 THEN $4 ELSE agreement_ip_hmac END WHERE id=$5`,
    [checklist, b.agreement === true || b.agreement === 'on', agreementVersion, ip, c.id]);
  }
}
const emptyMetrics = () => ({ clicks: 0, visitors: 0, registrations: 0, attended: 0, partners: 0, money: {} });
// The one place every per-creator funnel and money number is worked out. Console, creator portal, mobile and the partner API all call this.
// Window is since (inclusive) to until (exclusive, null = open). Counts are events in the window, not a cohort:
//   clicks: deduped click rows by click time; visitors: distinct browsers behind them.
//   registrations: sign-ups credited to the creator, by sign-up time. attended: those sign-ups' attendance, by the time they attended.
//   partners: people whose first standing paid seat (not refunded or disputed away) falls in the window; a sale with no buyer email counts as one person.
//   money: commissions on seat sales by sale time; net is the Stripe net after refunds and disputes.
// STANDING and REVERSED are the SQL for "a sale that still counts" and "the amount taken back", shared by every query below.
const REVERSED = 'LEAST(p.gross,p.refunded_amount+p.disputed_amount)', STANDING = 'p.gross>p.refunded_amount+p.disputed_amount';
async function groupedMetrics(db, creatorId, since, until = null) {
  const result = {}, get = id => result[id] ||= emptyMetrics();
  const values = [creatorId, since, until];
  for (const r of await rows(db, `SELECT creator_id,sum(clicks)::int AS clicks,sum(visitors)::int AS visitors,sum(registrations)::int AS registrations,sum(attended)::int AS attended FROM (
    SELECT creator_id,count(*) AS clicks,count(DISTINCT cookie_id) AS visitors,0 AS registrations,0 AS attended FROM counted_clicks WHERE ($1::bigint IS NULL OR creator_id=$1) AND ts >= $2 AND ($3::timestamptz IS NULL OR ts<$3) GROUP BY creator_id
    UNION ALL SELECT creator_id,0,0,count(*) FILTER (WHERE ts >= $2 AND ($3::timestamptz IS NULL OR ts<$3)),count(*) FILTER (WHERE attended_at >= $2 AND ($3::timestamptz IS NULL OR attended_at<$3)) FROM counted_registrations
      WHERE creator_id IS NOT NULL AND ($1::bigint IS NULL OR creator_id=$1) GROUP BY creator_id) totals GROUP BY creator_id`, values))
    Object.assign(get(r.creator_id), { clicks: r.clicks, visitors: r.visitors, registrations: r.registrations, attended: r.attended });
  for (const r of await rows(db, `SELECT creator_id,count(*)::int AS partners FROM (
    SELECT c.creator_id,COALESCE(p.email_hmac,'payment:'||p.id) AS person FROM payments p JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed'
      WHERE ($1::bigint IS NULL OR c.creator_id=$1) AND ${STANDING} AND p.status='seat'
      GROUP BY c.creator_id,COALESCE(p.email_hmac,'payment:'||p.id) HAVING min(p.ts)>=$2 AND ($3::timestamptz IS NULL OR min(p.ts)<$3)) people GROUP BY creator_id`, values))
    get(r.creator_id).partners = r.partners;
  const bucket = (id, currency) => get(id).money[currency] ||= { net: 0, earned: 0, pending: 0, reversed: 0, paid: 0, clawback_owed: 0, fee_pending: 0 };
  for (const r of await rows(db, `SELECT c.creator_id,p.currency,
      sum(p.net-COALESCE(round(p.net::numeric*${REVERSED}/NULLIF(p.gross,0)),0)) AS net,
      count(*) FILTER (WHERE p.fee_pending)::int AS fee_pending
    FROM payments p JOIN commissions c ON c.payment_id=p.id AND c.status<>'clawback_owed'
    WHERE ($1::bigint IS NULL OR c.creator_id=$1) AND p.ts >= $2 AND ($3::timestamptz IS NULL OR p.ts<$3) AND (p.status='seat' OR c.status IN ('paid','clawback_owed')) GROUP BY c.creator_id,p.currency`, values))
    Object.assign(bucket(r.creator_id, r.currency), { net: Number(r.net), fee_pending: r.fee_pending });
  for (const r of await rows(db, `SELECT c.creator_id,p.currency,sum(c.amount-c.reversed_amount) AS earned,
      COALESCE(sum(c.amount-c.reversed_amount) FILTER (WHERE c.status='pending'),0) AS pending,
      COALESCE(sum(c.amount-c.reversed_amount) FILTER (WHERE c.status='paid'),0) AS paid,
      sum(c.reversed_amount) + COALESCE(sum(-c.amount) FILTER (WHERE c.status='clawback_owed'),0) AS reversed,
      COALESCE(sum(-c.amount) FILTER (WHERE c.status='clawback_owed' AND c.settled_at IS NULL),0) AS clawback_owed
    FROM commissions c JOIN payments p ON p.id=c.payment_id
    WHERE ($1::bigint IS NULL OR c.creator_id=$1) AND p.ts >= $2 AND ($3::timestamptz IS NULL OR p.ts<$3) AND (p.status='seat' OR c.status IN ('paid','clawback_owed')) GROUP BY c.creator_id,p.currency`, values)) {
    const m = bucket(r.creator_id, r.currency);
    for (const key of ['earned', 'pending', 'paid', 'reversed', 'clawback_owed']) m[key] = Number(r[key]);
  }
  return result;
}
async function metrics(db, creatorId) {
  const result = {};
  for (const [key, since] of [['all', new Date(0)], ['month', new Date(Date.now() - 30 * 86400000)]])
    result[key] = (await groupedMetrics(db, creatorId, since))[creatorId] || emptyMetrics();
  return result;
}
module.exports = { Store, metrics, groupedMetrics, emptyMetrics, first, rows, fail, dropInvite };
