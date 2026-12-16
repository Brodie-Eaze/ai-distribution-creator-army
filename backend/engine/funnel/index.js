// Workshop funnel (docs/attribution/WORKSHOP-FUNNEL.md): one-click creator pages, /j/ render and registration,
// the smoke check after approval, the alert pass, and per-session counts. GoHighLevel plays no part in any of it.
// No routes here; lib/engine-routes.js calls in. `system` is { pool, privacy, env, log, store? }.
const { transaction } = require('../../lib/db');
const { first, rows, fail, Store } = require('../../lib/store');
const { token, signSession, readSession } = require('../../lib/security');
const { validEmail, utm } = require('../../lib/input');
const platform = require('../../lib/platform');
const links = require('../../lib/links');
const blocks = require('../../lib/funnel-render');
const { verifyClickRef } = require('../attribution/ids');

const esc = blocks.escape, CID = /^[\w-]{43}$/, MAX_SESSIONS = 6;
// Engineering defaults for the alert pass (WORKSHOP-FUNNEL §11); the owner overrides them in settings.
const ALERT_WINDOW_MINUTES = 120, STALL_MINUTES = 5, REPORT_GRACE_HOURS = 24;
// Versioned wording, so a consent record proves what the person agreed to (R-F22). Counsel signs off the text (OWNER-DECISIONS M4).
const WORDING = {
  email: { version: 'email-v1', text: blocks.CONSENT_TEXT.replace(' and text', '') },
  sms: { version: 'sms-v1', text: 'Text me reminders about this workshop. Reply STOP to opt out.' }
};
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)',
  [action, String(target).slice(0, 80), detail == null ? null : String(detail).slice(0, 500)]);

// ---------- Provisioning (R-F01..R-F06) ----------
// One page per creator per active workshop type that has a published page template. An upsert: a second run changes nothing.
// Returns the number of pages made. smoke queues the after-approval check.
async function provision(db, creatorId, { smoke = false } = {}) {
  const types = await rows(db, `SELECT DISTINCT ON (t.id) t.id, f.id AS funnel_id FROM workshop_types t
    JOIN funnels f ON f.workshop_type_id=t.id AND f.status='published' AND ${links.blockTemplate('f')} WHERE t.status='active' ORDER BY t.id, f.is_default DESC, f.id`);
  let made = 0;
  for (const t of types) {
    const r = await first(db, `INSERT INTO creator_pages(creator_id,workshop_type_id,template_funnel_id) VALUES($1,$2,$3)
      ON CONFLICT (creator_id,workshop_type_id) DO NOTHING RETURNING id`, [creatorId, t.id, t.funnel_id]);
    if (r) { made++; await audit(db, 'creator page provisioned', `provision:${creatorId}:${t.id}`); }
  }
  if (smoke && made) await platform.jobs.enqueue(db, { kind: 'funnel_smoke', key: `smoke:${creatorId}`, runAt: new Date(), data: { creator_id: Number(creatorId) } });
  return made;
}
// OWNER-DECISIONS R4 (recommended): a newly published type template gives every active creator a page.
async function provisionAll(db) {
  let made = 0;
  for (const c of await rows(db, "SELECT id FROM creators WHERE status='active' ORDER BY id")) made += await provision(db, c.id);
  return made;
}

// ---------- Resolving a page ----------
// /j/<creator slug>[/<type slug>]. The live slug and any retired one resolve (R-F04). Null when there is no page.
async function resolve(db, creatorRef, typeSlug = null) {
  const r = await links.resolveCreator(db, creatorRef);
  // Same rule as /c/ (link-click filterReason): a paused creator, or one not onboarded while that is required, has no live page.
  if (!r || r.creator.status !== 'active' || r.creator.paused_at) return null;
  if ((await links.settings(db)).require_onboarding === 'on' && !(r.creator.quiz_passed_at && await require('../../lib/link-click').agreementOk(db, r.creator.id))) return null;
  const page = await first(db, `SELECT p.*, t.slug AS type_slug, t.name AS type_name FROM creator_pages p JOIN workshop_types t ON t.id=p.workshop_type_id AND t.status='active'
    WHERE p.creator_id=$1 AND p.enabled AND ($2::text IS NULL OR t.slug=$2)
      AND EXISTS (SELECT 1 FROM funnels f WHERE f.workshop_type_id=t.id AND f.status='published' AND ${links.blockTemplate('f')})
    ORDER BY EXISTS (SELECT 1 FROM funnels f WHERE f.workshop_type_id=t.id AND f.is_default AND f.status='published') DESC, t.id LIMIT 1`, [r.creator.id, typeSlug]);
  if (!page) return null;
  // The workshop page when it is this type's block template, else the template the page was made from, else the type's current
  // published template (ADR-0011 late binding). So switching the workshop page moves every creator page with it.
  const master = await require('../../lib/funnels').master(db);
  const funnel = (master && master.format !== 'html' && String(master.workshop_type_id) === String(page.workshop_type_id) ? master : null)
    || await first(db, `SELECT * FROM funnels f WHERE id=$1 AND status='published' AND ${links.blockTemplate('f')}`, [page.template_funnel_id])
    || await first(db, `SELECT * FROM funnels f WHERE workshop_type_id=$1 AND status='published' AND ${links.blockTemplate('f')} ORDER BY is_default DESC, id LIMIT 1`, [page.workshop_type_id]);
  if (!funnel) return null;
  return { creator: r.creator, slug: r.slug, page, funnel };
}
// R-F12: the type's open sessions past the cutoff, not full, soonest first, at most six.
async function sessions(db, typeId, now = new Date()) {
  const cutoff = +((await platform.settings.get(db)).funnel_cutoff_minutes || 0);
  return rows(db, `SELECT w.id,w.title,w.starts_at,w.timezone,w.journey FROM workshops w
    WHERE w.workshop_type_id=$1 AND w.status='scheduled' AND w.registration_open AND w.starts_at > $2
      AND (w.capacity IS NULL OR w.capacity > (SELECT count(*) FROM workshop_registrants g WHERE g.workshop_id=w.id AND g.status IN ('pending','registered')))
    ORDER BY w.starts_at,w.id LIMIT $3`, [typeId, new Date(+now + cutoff * 60000), MAX_SESSIONS]);
}
// R-F13: the start in the session's own zone, with its abbreviation.
const when = (d, tz, o = { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) =>
  new Intl.DateTimeFormat('en-AU', { timeZone: tz || 'Australia/Brisbane', ...o }).format(new Date(d)).replace(/^(\w+),/, '$1');
const displayName = (system, creator, page) => {
  const own = typeof page.fields?.display_name === 'string' && page.fields.display_name.trim();
  return own || system.privacy.decrypt(creator.display_name, 'creators.display_name').trim().split(/\s+/)[0];
};
function tagsFor(name, page, list) {
  const next = list[0], tz = next?.timezone;
  const photo = typeof page.fields?.photo_url === 'string' && /^\/[\w/.-]{1,200}$/.test(page.fields.photo_url) ? page.fields.photo_url : '';
  return { 'creator.display_name': name, 'creator.photo_url': photo, 'creator.bio': typeof page.fields?.bio === 'string' ? page.fields.bio.slice(0, 500) : '',
    'session.list': list.map(s => when(s.starts_at, s.timezone)).join('; '),
    'session.next.day': next ? when(next.starts_at, tz, { weekday: 'long' }) : '', 'session.next.date': next ? when(next.starts_at, tz, { day: 'numeric', month: 'long' }) : '',
    'session.next.time': next ? when(next.starts_at, tz, { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }) : '' };
}

// ---------- The form ----------
// Separate email and SMS boxes (R-F22), the signed page token (R-F11), the visitor zone and a honeypot (R-F26).
function form(b, { action, list, tokenValue, values = {}, errors = {} }) {
  const C = blocks.CLASS, v = k => esc(values[k] || ''), err = k => errors[k] ? `<p class="${C.error}" id="err-${k}">${esc(errors[k])}</p>` : '';
  const input = (name, label, type, auto, max, required) => `<div class="${C.field}"><label class="${C.label}" for="fn-${name}">${label}</label>`
    + `<input class="${C.input}" id="fn-${name}" name="${name}" type="${type}" autocomplete="${auto}" maxlength="${max}" value="${v(name)}"${required ? ' required' : ''}${errors[name] ? ` aria-invalid="true" aria-describedby="err-${name}"` : ''}>${err(name)}</div>`;
  const picked = String(values.session_id || '');
  const choose = list.length
    ? `<fieldset class="${C.sessions}"><legend class="${C.label}">Choose a session</legend>${list.map(s => {
      const iso = new Date(s.starts_at).toISOString();
      return `<label class="${C.option}"><input type="radio" name="session_id" value="${Number(s.id)}" required${picked === String(s.id) ? ' checked' : ''}> `
        + `<time datetime="${iso}">${esc(when(s.starts_at, s.timezone))}</time><span class="fn-local" data-at="${iso}"></span></label>`;
    }).join('')}</fieldset>${err('session_id')}`
    : `<p class="${C.note}">Get notified of the next session.</p><input type="hidden" name="session_id" value="none">`;
  return `<form class="${C.form}" id="form" method="post" action="${esc(action)}" novalidate>`
    + (Object.keys(errors).length ? `<p class="${C.error}" role="alert">${esc(errors.form || 'Please check the fields marked below.')}</p>` : '')
    + `<input type="hidden" name="ca_v" value="${esc(tokenValue)}"><input type="hidden" name="form_nonce" value="${esc(token())}">`
    + `<input type="hidden" name="visitor_tz" id="fn-tz" value="${v('visitor_tz')}">`
    + input('first_name', 'First name', 'text', 'given-name', 80, true) + input('last_name', 'Last name', 'text', 'family-name', 80, false)
    + input('email', 'Email', 'email', 'email', 200, true) + input('mobile', 'Mobile', 'tel', 'tel', 40, false)
    + choose
    + `<label class="${C.consent}"><input class="${C.checkbox}" type="checkbox" name="email_consent" required${values.email_consent ? ' checked' : ''}> ${esc(WORDING.email.text)}</label>${err('email_consent')}`
    + `<label class="${C.consent}"><input class="${C.checkbox}" type="checkbox" name="sms_consent"${values.sms_consent ? ' checked' : ''}> ${esc(WORDING.sms.text)}</label>${err('sms_consent')}`
    + `<div class="${C.honeypot}" aria-hidden="true"><label>Company <input name="company" tabindex="-1" autocomplete="off"></label></div>`
    + `<button class="${C.button}" type="submit">${esc(list.length ? b.button_label : 'Notify me')}</button></form><script src="/funnel.js" defer></script>`;
}

// ---------- Render (R-F10..R-F16) ----------
// Returns { status: 404 } or { status, html, cookieId, setCookie, versionId }. Records a view unless record is false.
// shortcut: the template version is read per request, not cached for 60 s (R-F16); add the cache if page load shows it.
async function render(system, { creatorRef, typeSlug = null, query = new URLSearchParams(), cookies = {}, record = true, now = new Date(), values, errors, status = 200, url, referrer, ip, ua }) {
  const db = system.pool, hit = await resolve(db, creatorRef, typeSlug);
  if (!hit) return { status: 404 };
  const { creator, page, funnel } = hit;
  const step = await first(db, 'SELECT * FROM funnel_steps WHERE funnel_id=$1 AND deleted_at IS NULL ORDER BY position LIMIT 1', [funnel.id]);
  if (!step) return { status: 404 };
  const prior = values?.ca_v ? readSession(values.ca_v, system.env.HMAC_KEY, +now) : null;
  const setCookie = !CID.test(cookies.ca_cid || ''), known = await require('../../lib/funnels').visitor(db, system.privacy, cookies, query, now), cookieId = known.cookieId || (prior?.role === 'jv' && prior.cid) || token();
  const variant = require('../../lib/funnels').choose(await rows(db, 'SELECT * FROM funnel_variants WHERE step_id=$1', [step.id]), cookieId, step.id);
  if (!variant) return { status: 404 };
  const content = (await first(db, 'SELECT content FROM funnel_versions WHERE id=$1', [variant.published_version_id])).content;
  const list = await sessions(db, page.workshop_type_id, now), name = displayName(system, creator, page);
  // The click ref from /c/ is checked here and again at submit (DESIGN R-12); a bad one is simply dropped.
  const clickId = verifyClickRef(system.env, query.get('k'), +now) || (prior?.role === 'jv' ? prior.k : null);
  const tokenValue = signSession({ role: 'jv', c: String(creator.id), p: String(page.id), t: String(page.workshop_type_id), v: String(variant.published_version_id),
    k: clickId || null, cid: cookieId }, system.env.HMAC_KEY, +now);
  const action = `/j/${hit.slug}/${page.type_slug}/register`;
  if (record) await transaction(db, async t => {
    const view = await first(t, `INSERT INTO funnel_views(funnel_id,step_id,variant_id,cookie_id,creator_id,version_id,ts,link_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [funnel.id, step.id, variant.id, cookieId, creator.id, variant.published_version_id, now, known.creator && String(known.creator.id) === String(creator.id) ? known.creator.linkId : null]);
    if (url) await require('../../lib/tracking').record(t, system, { kind: 'funnel', cookieId, creatorId: known.creator?.id, funnelViewId: view.id, mediumId: variant.id, url, referrer, ip, ua, at: now });
  });
  const settings = {};
  for (const r of await rows(db, "SELECT key,value FROM platform_settings WHERE key IN ('business_name','privacy_url','terms_url','timezone')")) settings[r.key] = r.value;
  const html = blocks.render(content, { funnel: { slug: funnel.slug }, step: { slug: step.slug, kind: step.kind }, nextStep: null, variantId: variant.id, creatorName: name,
    settings, nextWorkshop: list[0], tags: tagsFor(name, page, list), noindex: true,
    renderForm: b => form(b, { action, list, tokenValue, values: values || {}, errors: errors || {} }) });
  return { status, html, cookieId, setCookie, versionId: Number(variant.published_version_id), sessions: list.length, page };
}

// ---------- Registration (R-F20..R-F26) ----------
// Mobile to E.164: a leading + is kept; otherwise the visitor zone gives the country, else +61. Null when it cannot be read.
function e164(raw, tz) {
  const s = String(raw || '').replace(/[\s().-]/g, '');
  if (!s) return '';
  if (/^\+[1-9]\d{7,14}$/.test(s)) return s;
  const cc = /^America\//.test(tz || '') ? '1' : tz === 'Pacific/Auckland' ? '64' : tz === 'Europe/London' ? '44' : '61';
  if (cc === '1') return /^1?\d{10}$/.test(s) ? `+1${s.slice(-10)}` : null;
  return /^0\d{8,10}$/.test(s) ? `+${cc}${s.slice(1)}` : null;
}
const zoneOk = z => { try { return !!z && z.length <= 64 && !!new Intl.DateTimeFormat('en-AU', { timeZone: z }); } catch { return false; } };

// body: the posted form. Returns { status: 200, html } (thank you), or the page again with errors and typed values.
async function register(system, { creatorRef, typeSlug, body = {}, cookies = {}, ip, now = new Date(), query }) {
  const db = system.pool, hit = await resolve(db, creatorRef, typeSlug);
  if (!hit) fail(404);
  const { creator, page } = hit;
  const str = (k, max) => typeof body[k] === 'string' ? body[k].trim().slice(0, max) : '';
  const values = { first_name: str('first_name', 80), last_name: str('last_name', 80), email: str('email', 200).toLowerCase(), mobile: str('mobile', 40),
    session_id: str('session_id', 20), visitor_tz: str('visitor_tz', 64), email_consent: body.email_consent === 'on', sms_consent: body.sms_consent === 'on', ca_v: str('ca_v', 2000) };
  const again = (errors, status = 400) => render(system, { creatorRef, typeSlug, cookies, query, values, errors, status, record: false, now });
  const errors = {}, tz = zoneOk(values.visitor_tz) ? values.visitor_tz : null;
  const v = readSession(values.ca_v, system.env.HMAC_KEY, +now);
  // R-F21: the page token must be ours, for this page, and under 12 hours old.
  if (v?.role !== 'jv' || v.c !== String(creator.id) || v.p !== String(page.id)) return again({ form: 'This page had expired. Please check your details and send again.' });
  if (!values.first_name) errors.first_name = 'Enter your first name.';
  if (!validEmail(values.email)) errors.email = 'Enter a valid email address.';
  const phone = e164(values.mobile, tz);
  if (phone === null) errors.mobile = 'Enter a valid mobile number.';
  if (!values.email_consent) errors.email_consent = 'Tick the box so we can email you the join link.';
  if (values.sms_consent && !phone) errors.sms_consent = 'Add a mobile number to get texts.';
  const list = await sessions(db, page.workshop_type_id, now);
  const session = values.session_id === 'none' && !list.length ? null : list.find(s => String(s.id) === values.session_id);
  if (session === undefined) errors.session_id = list.length ? 'Choose a session.' : 'That session is no longer open.';
  if (!errors.email) {
    const supp = await platform.outbox.suppressionOf(db, 'email', system.privacy.email(values.email));
    if (supp && supp !== 'unsubscribed') errors.email = 'We cannot send email to this address. Try another one.';
  }
  if (Object.keys(errors).length) return again(errors);
  // The click inside the token is checked again at submit (DESIGN R-12).
  const clickRef = v.k && /^\d{1,18}$/.test(v.k) ? v.k : null;
  const a = { first_name: values.first_name, last_name: values.last_name, email: values.email, phone: phone || '', consent: true, sms_consent: values.sms_consent,
    consent_text: WORDING.email.text, consent_at: now.toISOString(), creator_code: hit.slug, referral_code: '', utm: utm(Object.fromEntries(query || [])) };
  const opts = { source: 'funnel', templateVersion: Number(v.v) || null, clickRef };
  const consents = async (t, regId) => {
    const c = await first(t, 'SELECT id FROM contacts WHERE email_hmac=$1', [system.privacy.email(values.email)]);
    if (!c) return;
    const src = `/j/${hit.slug}/${page.type_slug}`.slice(0, 200);
    await t.query(`INSERT INTO consent_records(contact_id,channel,class,action,wording_version,source,ip_hmac) VALUES($1,'email','marketing','granted',$2,$3,$4)`, [c.id, WORDING.email.version, src, ip || null]);
    if (values.sms_consent) await t.query(`INSERT INTO consent_records(contact_id,channel,class,action,wording_version,source,ip_hmac) VALUES($1,'sms','marketing','granted',$2,$3,$4)`, [c.id, WORDING.sms.version, src, ip || null]);
    if (tz) await t.query('UPDATE contacts SET visitor_tz=$2 WHERE id=$1', [c.id, tz]);
    // Never relayed to GHL (ADR-0014); the console queue leaves these out.
    await t.query("UPDATE registrations SET funnel_version_id=COALESCE(funnel_version_id,$2),relay_error='Workshop funnel: not sent to GHL' WHERE id=$1", [regId, Number(v.v) || null]);
  };
  const saveReferral = async t => {
    // No cookies: our signed page token names the visitor the page was shown to; store.credit still needs their click on this creator.
    const jar = CID.test(cookies.ca_cid || '') ? cookies : { ...cookies, ca_cid: v.cid, ca_ref: hit.slug, cid_source: 'form' };
    const r = await new Store(t, system.privacy, system.env).register(a, jar, ip, { ...opts, workshopId: session ? Number(session.id) : undefined });
    await consents(t, r.id);
    return { id: r.id, creator_id: r.creator?.id };
  };
  let result;
  try {
    if (session) result = await require('../../lib/workshops').register(system, { ...a, workshopId: Number(session.id) }, saveReferral);
    else await transaction(db, saveReferral);
  } catch (e) {
    if (e?.status === 409) return again({ session_id: e.publicMessage || 'That session is not open. Pick another one.' }, 409);
    throw e;
  }
  const joinLine = session ? (result?.status === 'registered' ? 'Your join link is on its way by email.' : 'Your join link will follow by email shortly.') : 'We will email you when the next session is booked.';
  const at = session ? `<p>${esc(when(session.starts_at, session.timezone))}</p>` : '';
  return { status: 200, html: require('../../lib/views').page('You are booked in', `<h1>${session ? 'You are booked in' : 'You are on the list'}</h1>${at}<p>${esc(joinLine)}</p>`) };
}

// ---------- Checks and alerts (R-F06, §11, ADR-0017) ----------
// Renders a page in process, as the visitor would get it, and checks the name and the session list or notify form.
async function check(system, creatorRef, typeSlug) {
  try {
    const out = await render(system, { creatorRef, typeSlug, record: false });
    if (out.status !== 200) return 'the page did not load';
    const name = esc(displayName(system, (await resolve(system.pool, creatorRef, typeSlug)).creator, out.page));
    if (!out.html.includes(name)) return 'the creator name is missing';
    if (!/name="session_id"/.test(out.html)) return 'there is no session list or notify form';
    return null;
  } catch { return 'the page failed to render'; }
}
async function smokeJob(job, system) {
  const id = job.data?.creator_id;
  const slug = await links.liveSlug(system.pool, id);
  if (!slug) return;
  for (const p of await rows(system.pool, `SELECT p.workshop_type_id,t.slug FROM creator_pages p JOIN workshop_types t ON t.id=p.workshop_type_id WHERE p.creator_id=$1 AND p.enabled`, [id])) {
    const problem = await check(system, slug, p.slug);
    if (problem) await transaction(system.pool, db => platform.alerts.owner(db, system, { key: `smoke:${id}:${p.workshop_type_id}`, creatorId: id,
      text: `A new creator page failed its check: ${problem}. Open the creator and preview their page.` }));
  }
}

const probeFails = new WeakMap();
// One pass per tick. Every alert is keyed so it fires once per condition and period.
async function alertsPass(system, now = new Date()) {
  const db = system.pool, s = await platform.settings.get(db), window = +(s.funnel_alert_window_minutes || ALERT_WINDOW_MINUTES), soon = new Date(+now + window * 60000);
  const day = now.toISOString().slice(0, 10), hour = now.toISOString().slice(0, 13), raised = [];
  const alert = async a => { if (await transaction(db, t => platform.alerts.owner(t, system, a))) raised.push(a.key); };
  // Join links missing: guests of a session starting soon who have no Zoom link yet.
  for (const w of await rows(db, `SELECT w.id,count(*)::int AS n FROM workshops w JOIN workshop_registrants g ON g.workshop_id=w.id AND g.status='pending'
      WHERE w.status='scheduled' AND w.starts_at BETWEEN $1 AND $2 GROUP BY w.id`, [now, soon]))
    await alert({ key: `nolink:${w.id}:${hour}`, severity: 'page', text: `${w.n} guests of session ${w.id}, starting soon, have no join link. Check Zoom, retry them from the session, or send the room link by hand.` });
  // Journey stalled: transactional messages for a session starting soon, due and not sent.
  const stalled = await first(db, `SELECT count(*)::int AS n FROM messages m WHERE m.transactional AND m.status='queued' AND m.send_after < $1
      AND EXISTS (SELECT 1 FROM workshop_registrants g JOIN workshops w ON w.id=g.workshop_id WHERE g.contact_id=m.contact_id AND w.status='scheduled' AND w.starts_at BETWEEN $2 AND $3)`,
  [new Date(+now - STALL_MINUTES * 60000), now, soon]);
  if (stalled.n) await alert({ key: `stalled:${hour}`, severity: 'page', text: `${stalled.n} reminders for a session starting soon are overdue. The scheduler may be down. Restart the app; late reminders skip safely.` });
  // Session list empty for a type that has live pages.
  for (const t of await rows(db, `SELECT t.id,t.name FROM workshop_types t WHERE t.status='active' AND EXISTS (SELECT 1 FROM creator_pages p WHERE p.workshop_type_id=t.id AND p.enabled)`))
    if (!(await sessions(db, t.id, now)).length) await alert({ key: `empty:${t.id}:${day}`, text: `Creator pages for ${t.name} have no session to book. Schedule a session.` });
  // Report import failed: no outcome a day after a session ended.
  for (const w of await rows(db, `SELECT w.id FROM workshops w WHERE w.status IN ('scheduled','ended') AND w.report_imported_at IS NULL AND w.zoom_id IS NOT NULL
      AND w.starts_at + (COALESCE(w.duration_minutes,0) || ' minutes')::interval + $2 * interval '1 hour' < $1
      AND EXISTS (SELECT 1 FROM workshop_registrants g WHERE g.workshop_id=w.id AND g.status='registered')`, [now, REPORT_GRACE_HOURS]))
    await alert({ key: `report:${w.id}`, text: `Attendance for session ${w.id} was never imported. Re-run the import from the session.` });
  // Synthetic probe: a test creator's page must render with a session list or notify form. Two failures in a row page.
  if (s.funnel_probe_creator) {
    const problem = await check(system, s.funnel_probe_creator, null), n = problem ? (probeFails.get(system) || 0) + 1 : 0;
    probeFails.set(system, n);
    if (n >= 2) await alert({ key: `probe:${hour}`, severity: 'page', text: `The page check failed twice in a row: ${problem}. Check the app and the database.` });
  }
  return raised;
}

// ---------- Counts (§9) ----------
// Creator scope: counts only, per session the creator has guests in, plus page views. No names, emails or amounts.
async function creatorCounts(db, creatorId) {
  const views = await first(db, 'SELECT count(*)::int AS n FROM funnel_views WHERE creator_id=$1 AND version_id IS NOT NULL', [creatorId]);
  const sessionsRows = await rows(db, `SELECT w.id AS workshop_id,w.starts_at,
      count(*) FILTER (WHERE g.status IN ('pending','registered'))::int AS signups, count(*) FILTER (WHERE g.status='registered')::int AS confirmed,
      count(*) FILTER (WHERE g.outcome='attended')::int AS attended, count(*) FILTER (WHERE g.outcome='no_show')::int AS no_show
    FROM workshop_registrants g JOIN workshops w ON w.id=g.workshop_id LEFT JOIN registrations r ON r.id=g.registration_id
    WHERE g.last_creator_id=$1 OR (g.last_creator_id IS NULL AND r.suggested_creator_id=$1 AND r.funnel_version_id IS NOT NULL) GROUP BY w.id ORDER BY w.starts_at DESC`, [creatorId]);
  return { page_views: views.n, sessions: sessionsRows.map(r => ({ ...r, workshop_id: Number(r.workshop_id) })) };
}
// Admin, per session and creator: guests, messages sent and delivered by journey step, opt-outs, Zoom failures.
async function adminSession(db, workshopId) {
  const guests = await rows(db, `SELECT COALESCE(g.last_creator_id,0) AS creator_id, count(*)::int AS guests, count(*) FILTER (WHERE g.outcome='attended')::int AS attended,
      count(*) FILTER (WHERE g.zoom_error IS NOT NULL OR g.status='failed')::int AS zoom_failures,
      count(*) FILTER (WHERE c.sms_opted_out_at IS NOT NULL OR EXISTS (SELECT 1 FROM suppressions s WHERE s.channel='email' AND s.to_hmac=c.email_hmac))::int AS opted_out
    FROM workshop_registrants g JOIN contacts c ON c.id=g.contact_id WHERE g.workshop_id=$1 GROUP BY 1 ORDER BY 1`, [workshopId]);
  const steps = await rows(db, `SELECT split_part(m.idempotency_key,':',3) AS step, m.channel, count(*) FILTER (WHERE m.status='sent' AND m.provider_status IS DISTINCT FROM 'logged')::int AS sent,
      count(m.delivered_at)::int AS delivered, count(m.clicked_at)::int AS clicked
    FROM messages m JOIN workflow_runs r ON m.idempotency_key LIKE 'wf:' || r.id || ':%' JOIN events e ON e.id=r.event_id
    WHERE e.data->>'workshop_id'=$1::text GROUP BY 1,2 ORDER BY 1,2`, [String(workshopId)]);
  return { guests: guests.map(g => ({ ...g, creator_id: Number(g.creator_id) || null })), steps };
}

module.exports = { WORDING, when, provision, provisionAll, resolve, sessions, render, register, e164, check, smokeJob, alertsPass, creatorCounts, adminSession,
  jobHandlers: { funnel_smoke: smokeJob } };
