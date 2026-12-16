// Internal staff: accounts, roles, one-time invites, sessions and the server-side permission check that runs on every /admin route.
// Creators are a separate table and a separate login. The ADMIN_PASSWORD login stays as the break-glass owner and is never a staff row.
const crypto = require('node:crypto');
const { transaction } = require('./db');
const { rows, first, fail } = require('./store');
const { token, tokenHash, secretEqual, deriveKey, signSession, readSession, adminBinding } = require('./security');
const platform = require('./platform');

const AREAS = [['home', 'Home'], ['creators', 'Creators'], ['applications', 'Applications'], ['workshops', 'Workshops'], ['links', 'Links'], ['content', 'Content'], ['payouts', 'Payouts'], ['tasks', 'Tasks'], ['settings', 'Settings']];
const ROLES = {
  owner: { label: 'Owner', blurb: 'Everything, including settings and who can sign in.' },
  admin: { label: 'Admin', blurb: 'Runs the program and records payouts. Cannot change settings.' },
  member: { label: 'Member', blurb: 'Works with creators, content and tasks. Sees payouts but cannot record them.' },
  read_only: { label: 'Read only', blurb: 'Sees everything except settings. Cannot change anything.' }
};
const INVITE_DAYS = 7, MAX_INVITES = 25;
const EMAIL = /^[^@\s]{1,64}@([^@\s]+\.[^@\s]+)$/, DOMAIN = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// ---- Permissions. The grid is { areas: { <area>: { v, e } }, rec }. Edit implies view, and recording payouts implies viewing Payouts.
function preset(role) {
  const top = role === 'owner' || role === 'admin', areas = {};
  for (const [a] of AREAS) {
    const settings = a === 'settings';
    areas[a] = { v: top || !settings, e: role === 'owner' || (role === 'admin' && !settings) || (role === 'member' && !['home', 'payouts', 'settings'].includes(a)) };
  }
  return { areas, rec: top };
}
function normalize(p) {
  const out = { areas: {}, rec: !!p?.rec };
  for (const [a] of AREAS) { const x = p?.areas?.[a] || {}; out.areas[a] = { v: !!(x.v || x.e), e: !!x.e }; }
  if (out.rec) out.areas.payouts.v = true;
  if (!out.areas.payouts.v) out.rec = false;
  return out;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const roleOf = p => Object.keys(ROLES).find(r => same(preset(r), p)) || 'custom';
const permsOf = row => row.perms ? normalize(row.perms) : preset(row.role);
// A person may only hand out access they hold themselves.
const within = (grant, own) => AREAS.every(([a]) => (!grant.areas[a].v || own.areas[a].v) && (!grant.areas[a].e || own.areas[a].e)) && (!grant.rec || own.rec);
const can = (perms, area, level) => !!perms.areas[area]?.[level];

// Every /admin path belongs to one area. Unknown paths fall to settings, the strictest, so a new route is closed by default.
const AREA_OF = [
  [/^\/admin\/?$/, 'home'],
  [/^\/admin\/(?:creators|accounts|account-posts|preview|portfolio|search\.json)(?:\/|$)/, 'creators'],
  [/^\/admin\/applications(?:\/|$)/, 'applications'],
  // Moving pinned links to the workshop page rewrites creator links: Links, not Workshops.
  [/^\/admin\/funnels\/\d{1,18}\/unpin$/, 'links'],
  [/^\/admin\/(?:workshops|funnels|html-pages|custom-values)(?:\/|$)/, 'workshops'],
  [/^\/admin\/(?:links|analytics|link-templates|attribution)(?:\/|$)/, 'links'],
  [/^\/admin\/(?:content|kit|items|training|announcements|campaigns|campaign-posts|campaign-review|campaign-settings|content-accounts|view-snapshots|drafts)(?:\/|$)/, 'content'],
  [/^\/admin\/(?:payouts|sales|unattributed|payments|commissions)(?:[/.]|$)/, 'payouts'],
  [/^\/admin\/tasks(?:\/|$)/, 'tasks']
];
// Routes that record money as paid also need the Record payouts switch. The app never moves money; this only marks what the owner sent.
const REC = /^\/admin\/(?:payouts\/\d{1,18}\/(?:paid|cancel)|creators\/\d{1,18}\/(?:pay|clawbacks)|payments\/\d{1,18}\/approve|commissions\/(?:\d{1,18}\/review|payments\/\d{1,18}\/approve))$/;
// These pages are in another area but exist to show a creator's money or bank details: they also need View on Payouts.
const MONEY = /^\/admin\/(?:preview|attribution\/parity|creators\/\d{1,18}\/(?:payout-details|view\/.*))$/;
// Anyone signed in may sign out and manage their own profile.
const SELF = /^\/admin\/(?:logout|profile|team\/profile)$/;
const areaOf = path => (AREA_OF.find(([re]) => re.test(path)) || [0, 'settings'])[1];
// Throws 403 unless this person may make this request. GET and HEAD need View; everything else needs Edit.
function authorize(who, method, path) {
  if (SELF.test(path)) return;
  const perms = who.perms, level = ['GET', 'HEAD'].includes(method) ? 'v' : 'e';
  if (!can(perms, areaOf(path), level) || (level === 'e' && REC.test(path) && !perms.rec) || (MONEY.test(path) && !can(perms, 'payouts', 'v'))) fail(403, 'Your role does not allow that.');
}

// May this person open that page?
const sees = (who, path) => { try { authorize(who, 'GET', path); return true; } catch { return false; } };

// ---- Sessions
// Break-glass owner (the ADMIN_PASSWORD cookie) first, then a staff session. A staff session dies the moment the row is not active.
async function principal(s, cookies) {
  const { env } = s, owner = readSession(cookies.ca_admin, env.HMAC_KEY);
  if (owner?.role === 'admin' && secretEqual(owner.binding, adminBinding(env))) return { kind: 'owner', role: 'owner', staffId: null, perms: preset('owner'), cookie: cookies.ca_admin, by: 'owner' };
  const sess = readSession(cookies.ca_staff, env.HMAC_KEY);
  if (sess?.role !== 'staff' || !s.ready) return null;
  const row = await first(s.pool, "SELECT id,role,perms,photo_url FROM staff WHERE id=$1 AND status='active'", [sess.id]);
  if (!row) return null;
  // Throttled to once a minute so browsing does not write on every request.
  await s.pool.query("UPDATE staff SET last_active_at=now() WHERE id=$1 AND (last_active_at IS NULL OR last_active_at < now() - interval '1 minute')", [row.id]);
  return { kind: 'staff', role: row.role, staffId: String(row.id), perms: permsOf(row), cookie: cookies.ca_staff, by: `staff ${row.id}`, photo: row.photo_url };
}
const sessionCookie = (s, staffId) => signSession({ role: 'staff', id: String(staffId), nonce: token() }, s.env.HMAC_KEY);

// ---- Rows
const emailOf = (s, r) => s.privacy.decrypt(r.email_enc, 'staff.email');
const profileOf = (s, r) => { try { return r.profile_enc ? JSON.parse(s.privacy.decrypt(r.profile_enc, 'staff.profile')) : {}; } catch { return {}; } };
const nameOf = p => [p.first_name, p.last_name].filter(Boolean).join(' ');
function view(s, r) {
  const p = profileOf(s, r);
  return { id: String(r.id), email: emailOf(s, r), name: nameOf(p), photo: r.photo_url, role: r.role, status: r.status, perms: permsOf(r), lastActive: r.last_active_at, lastInvited: r.last_invited_at, profile: p };
}
const audit = (db, who, action, target = '', detail = '') => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [String(action).slice(0, 80), String(target).slice(0, 80), `by ${who.by}${detail ? ': ' + detail : ''}`.slice(0, 500)]);
const get = async (db, id) => first(db, 'SELECT * FROM staff WHERE id=$1', [/^\d{1,18}$/.test(String(id)) ? id : 0]) || fail(404);
async function list(s) { return (await rows(s.pool, 'SELECT * FROM staff ORDER BY created_at,id LIMIT 500')).map(r => view(s, r)); }
const activeOwnersExcept = async (db, id) => (await first(db, "SELECT count(*)::int n FROM staff WHERE role='owner' AND status='active' AND id<>$1", [id])).n;

// ---- Work domain: the Google account must be on it, and so must every invited email.
const domain = async db => (await first(db, "SELECT value FROM platform_settings WHERE key='team_domain'"))?.value || '';
async function setDomain(s, who, value) {
  const d = String(value || '').trim().toLowerCase().replace(/^@/, '');
  if (!DOMAIN.test(d) || d.length > 100) fail(400, 'That is not a domain. Use something like yourcompany.com.');
  await transaction(s.pool, async db => {
    await db.query("INSERT INTO platform_settings(key,value) VALUES('team_domain',$1) ON CONFLICT(key) DO UPDATE SET value=$1,updated_at=now()", [d]);
    await audit(db, who, 'team domain changed', '', d);
  });
  return d;
}

// ---- Invite tokens: random value plus an HMAC, so a forged token is refused before any lookup. Only the SHA-256 of the whole thing is stored.
const mac = (env, raw) => crypto.createHmac('sha256', deriveKey(env.HMAC_KEY, 'staff-invite')).update(raw).digest('base64url');
const hashOf = (env, value) => {
  const [raw, sig, extra] = String(value || '').split('.');
  return raw && sig && extra === undefined && /^[\w-]{20,64}$/.test(raw) && secretEqual(sig, mac(env, raw)) ? tokenHash(`${raw}.${sig}`) : null;
};
const inviteUrl = (env, t) => `${env.PUBLIC_URL}/join/${t}`;
// A newer invite replaces any open one, so only the latest link works.
async function issue(db, s, staffId) {
  const raw = token(), full = `${raw}.${mac(s.env, raw)}`;
  await db.query('UPDATE staff_invites SET revoked_at=now() WHERE staff_id=$1 AND used_at IS NULL AND revoked_at IS NULL', [staffId]);
  const r = await first(db, "INSERT INTO staff_invites(staff_id,token_hash,expires_at) VALUES($1,$2,now() + $3 * interval '1 day') RETURNING id,expires_at", [staffId, tokenHash(full), INVITE_DAYS]);
  await db.query('UPDATE staff SET last_invited_at=now(),updated_at=now() WHERE id=$1', [staffId]);
  return { token: full, id: String(r.id), expires: r.expires_at };
}
async function programName(db) { return (await first(db, "SELECT value FROM platform_settings WHERE key='program_name'"))?.value || 'Creator Army'; }
async function mail(db, s, to, invite, role) {
  const program = await programName(db), date = new Intl.DateTimeFormat('en-AU', { timeZone: 'Australia/Brisbane', day: 'numeric', month: 'long', year: 'numeric' }).format(invite.expires);
  await platform.outbox.queue(db, s, { channel: 'email', audience: 'owner', source: 'notification', marketing: false, to, idempotencyKey: `staff-invite:${invite.id}`,
    subject: `You're invited to join ${program}`,
    body: `You have been invited to join ${program} as ${ROLES[role]?.label || 'a team member'}.\n\nOpen this link and sign in with your Google work account for ${to}. It works once and expires on ${date}.\n\n${inviteUrl(s.env, invite.token)}` });
}

// emails: array of strings. Returns { invited, skipped: [{ email, why }] }.
async function invite(s, who, { emails, role }) {
  if (!ROLES[role]) fail(400, 'Choose a role.');
  if (role === 'owner' && who.role !== 'owner') fail(403, 'Only an Owner can invite an Owner.');
  if (!within(preset(role), who.perms)) fail(403, 'You cannot give more access than you have.');
  const list_ = [...new Set((emails || []).map(x => String(x).trim().toLowerCase()).filter(Boolean))];
  if (!list_.length) fail(400, 'Add at least one email.');
  if (list_.length > MAX_INVITES) fail(400, `Invite up to ${MAX_INVITES} people at a time.`);
  return transaction(s.pool, async db => {
    const dom = await domain(db);
    if (!dom) fail(400, 'Set your work domain first.');
    const out = { invited: 0, skipped: [] };
    for (const email of list_) {
      const m = EMAIL.exec(email);
      if (!m || m[1] !== dom || email.length > 254) { out.skipped.push({ email, why: `Only ${dom} addresses can join.` }); continue; }
      const r = await first(db, `INSERT INTO staff(email_hmac,email_enc,role,invited_by) VALUES($1,$2,$3,$4) ON CONFLICT (email_hmac) DO NOTHING RETURNING id`,
        [s.privacy.email(email), s.privacy.encrypt(email, 'staff.email'), role, who.by]);
      if (!r) { out.skipped.push({ email, why: 'Already invited or on the team.' }); continue; }
      const inv = await issue(db, s, r.id);
      await mail(db, s, email, inv, role);
      await audit(db, who, 'staff invited', String(r.id), role);
      out.invited++;
    }
    return out;
  });
}
// Rotates the token and emails the new link. copy returns the link instead of leaving it only in the email.
async function reinvite(s, who, id, { copy = false } = {}) {
  return transaction(s.pool, async db => {
    const r = await first(db, 'SELECT * FROM staff WHERE id=$1 FOR UPDATE', [/^\d{1,18}$/.test(String(id)) ? id : 0]) || fail(404);
    if (r.status !== 'invited') fail(409, 'That person has already joined.');
    if (r.role === 'owner' && who.role !== 'owner') fail(403, 'Only an Owner can do that.');
    const inv = await issue(db, s, r.id);
    if (!copy) await mail(db, s, emailOf(s, r), inv, r.role);
    await audit(db, who, copy ? 'staff invite link copied' : 'staff invite resent', String(r.id));
    return { url: copy ? inviteUrl(s.env, inv.token) : null };
  });
}

// ---- Roles and status, with the Owner rules.
async function setAccess(s, who, id, { role, perms }) {
  return transaction(s.pool, async db => {
    const r = await first(db, 'SELECT * FROM staff WHERE id=$1 FOR UPDATE', [/^\d{1,18}$/.test(String(id)) ? id : 0]) || fail(404);
    if (r.status === 'deactivated') fail(409, 'Reactivate them first.');
    if (who.staffId === String(r.id)) fail(403, 'You cannot change your own access.');
    let next = role === 'custom' || !role ? normalize(perms || permsOf(r)) : null, newRole = role;
    if (role && role !== 'custom') { if (!ROLES[role]) fail(400, 'Choose a role.'); next = preset(role); }
    if (next) newRole = roleOf(next);
    if ((newRole === 'owner' || r.role === 'owner') && who.role !== 'owner') fail(403, 'Only an Owner can change an Owner.');
    if (!within(next, who.perms)) fail(403, 'You cannot give more access than you have.');
    if (r.role === 'owner' && newRole !== 'owner' && r.status === 'active' && !(await activeOwnersExcept(db, r.id))) fail(409, 'Keep at least one Owner. Make someone else an Owner first.');
    await db.query('UPDATE staff SET role=$2,perms=$3,updated_at=now() WHERE id=$1', [r.id, newRole, newRole === 'custom' ? JSON.stringify(next) : null]);
    await audit(db, who, 'staff role changed', String(r.id), `${r.role} to ${newRole}`);
    return { role: newRole };
  });
}
async function setActive(s, who, id, on) {
  return transaction(s.pool, async db => {
    const r = await first(db, 'SELECT * FROM staff WHERE id=$1 FOR UPDATE', [/^\d{1,18}$/.test(String(id)) ? id : 0]) || fail(404);
    if (r.role === 'owner' && who.role !== 'owner') fail(403, 'Only an Owner can do that.');
    if (on) {
      if (r.status !== 'deactivated') fail(409, 'They are not deactivated.');
      const back = r.prev_status === 'invited' ? 'invited' : 'active';
      await db.query('UPDATE staff SET status=$2,prev_status=NULL,updated_at=now() WHERE id=$1', [r.id, back]);
      if (back === 'invited') await mail(db, s, emailOf(s, r), await issue(db, s, r.id), r.role);
      await audit(db, who, 'staff reactivated', String(r.id));
      return { status: back };
    }
    if (who.staffId === String(r.id)) fail(403, 'You cannot deactivate yourself.');
    if (r.status === 'deactivated') return { status: 'deactivated' };
    if (r.role === 'owner' && r.status === 'active' && !(await activeOwnersExcept(db, r.id))) fail(409, 'Keep at least one Owner. Make someone else an Owner first.');
    await db.query("UPDATE staff SET status='deactivated',prev_status=$2,updated_at=now() WHERE id=$1", [r.id, r.status]);
    await db.query('UPDATE staff_invites SET revoked_at=now() WHERE staff_id=$1 AND used_at IS NULL AND revoked_at IS NULL', [r.id]);
    await audit(db, who, 'staff deactivated', String(r.id));
    return { status: 'deactivated' };
  });
}

// ---- Joining. The token proves the invite; Google proves the person. lookup never changes anything.
async function lookup(s, value) {
  const h = hashOf(s.env, value);
  if (!h) return null;
  const r = await first(s.pool, `SELECT i.id AS invite_id,i.expires_at,i.used_at,i.revoked_at,s.* FROM staff_invites i JOIN staff s ON s.id=i.staff_id WHERE i.token_hash=$1`, [h]);
  if (!r) return null;
  const state = r.used_at ? 'used' : r.revoked_at ? 'replaced' : new Date(r.expires_at) <= new Date() ? 'expired' : r.status !== 'invited' ? 'closed' : 'open';
  return { state, staff: r, email: emailOf(s, r), role: r.role };
}
// Atomic single use: two tabs finishing at once cannot both win.
async function accept(s, inviteId, staffId) {
  return transaction(s.pool, async db => {
    if (!await first(db, 'UPDATE staff_invites SET used_at=now() WHERE id=$1 AND used_at IS NULL AND revoked_at IS NULL AND expires_at>now() RETURNING id', [inviteId])) fail(410, 'This invite was already used or has expired.');
    const r = await first(db, "UPDATE staff SET status='active',last_active_at=now(),updated_at=now() WHERE id=$1 AND status='invited' RETURNING id", [staffId]) || fail(410, 'This invite is no longer open.');
    await audit(db, { by: `staff ${r.id}` }, 'staff joined', String(r.id));
    return String(r.id);
  });
}
const findByEmail = async (s, email) => first(s.pool, 'SELECT * FROM staff WHERE email_hmac=$1', [s.privacy.email(email)]);
async function signedIn(s, staffId) { await audit(s.pool, { by: `staff ${staffId}` }, 'staff signed in', String(staffId)); }

// ---- Profile. Time zones are IANA names; the label is what the person picks.
const ZONES = [['Australia/Brisbane', 'Brisbane (AEST)'], ['Australia/Sydney', 'Sydney (AEDT)'], ['Australia/Melbourne', 'Melbourne (AEDT)'], ['Australia/Adelaide', 'Adelaide (ACDT)'], ['Australia/Perth', 'Perth (AWST)'],
  ['Pacific/Auckland', 'Auckland (NZDT)'], ['America/Los_Angeles', 'Los Angeles (PST)'], ['America/New_York', 'New York (EST)'], ['Europe/London', 'London (GMT)']];
const NOTIFY = [['applications', 'New applications'], ['payouts', 'Payout requests']];
const clip = (v, n) => String(v ?? '').trim().slice(0, n);
function cleanProfile(b) {
  const tz = ZONES.some(([z]) => z === b.tz) ? b.tz : ZONES[0][0], phone = clip(b.phone, 30);
  if (phone && !/^[\d\s+()-]+$/.test(phone)) fail(400, 'Use digits for the phone number.');
  return { first_name: clip(b.first_name, 60), last_name: clip(b.last_name, 60), phone, job_title: clip(b.job_title, 80), tz, signature: clip(b.signature, 500),
    notify: Object.fromEntries(NOTIFY.map(([k]) => [k, b['notify_' + k] === 'on' || b['notify_' + k] === true || b['notify_' + k] === '1'])) };
}
async function saveProfile(s, staffId, b, photo) {
  const clean = cleanProfile(b);
  await transaction(s.pool, async db => {
    await db.query('UPDATE staff SET profile_enc=$2,photo_url=COALESCE($3,photo_url),updated_at=now() WHERE id=$1', [staffId, s.privacy.encrypt(JSON.stringify(clean), 'staff.profile'), photo || null]);
    await audit(db, { by: `staff ${staffId}` }, 'staff profile saved', String(staffId));
  });
}
async function me(s, staffId) { return view(s, await get(s.pool, staffId)); }

// ---- Alerts to the owner and to staff who asked. Plain text with no names: an alert only says that something happened.
const KINDS = { applications: ['A new application came in', 'Open Applications in the console to review it.'], payouts: ['A creator asked to be paid', 'Open Payouts in the console to see the request.'], connections: ['A connection needs attention', 'Open Connections in the console to see which one failed.'],
  handover: ['A workshop guest is ready for sales', 'Open Tasks in the console to follow up.'] };
async function notify(s, kind, ref) {
  const [subject, text] = KINDS[kind] || fail(400);
  const [on, to] = await Promise.all([first(s.pool, 'SELECT value FROM platform_settings WHERE key=$1', ['notify_' + kind]), first(s.pool, "SELECT value FROM platform_settings WHERE key='owner_notify_email'")]);
  const targets = new Set();
  if (to?.value && on?.value !== 'off') targets.add(to.value);
  if (kind !== 'connections') for (const r of await rows(s.pool, "SELECT * FROM staff WHERE status='active'")) if (profileOf(s, r).notify?.[kind]) targets.add(emailOf(s, r));
  await transaction(s.pool, async db => {
    for (const addr of targets) await platform.outbox.queue(db, s, { channel: 'email', audience: 'owner', source: 'notification', marketing: false, to: addr, subject, body: text,
      idempotencyKey: `notify:${kind}:${ref}:${s.privacy.email(addr).slice(0, 16)}` });
  });
}

module.exports = { AREAS, ROLES, ZONES, NOTIFY, INVITE_DAYS, MAX_INVITES, preset, normalize, roleOf, permsOf, within, can, areaOf, authorize, sees, principal, sessionCookie, view, list, get, domain, setDomain, invite, reinvite,
  setAccess, setActive, lookup, accept, findByEmail, signedIn, saveProfile, me, notify, emailOf, profileOf, audit, hashOf, programName };
