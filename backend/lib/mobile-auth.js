const { randomInt, createHmac } = require('node:crypto');
const { token, tokenHash, secretEqual, deriveKey } = require('./security');
const { first, fail } = require('./store');
const { transaction } = require('./db');
const { relay } = require('./relay');
const { validEmail } = require('./input');

const purposes = ['payout_details','delete_account','sign_out_everywhere'];
const digits = () => String(randomInt(1000000)).padStart(6,'0');
const hashCode = (s,id,purpose,code) => createHmac('sha256',deriveKey(s.env.HMAC_KEY,'mobile-code')).update(`${id}:${purpose}:${code}`).digest('hex');
const denied = () => { throw Object.assign(new Error(),{status:403,apiCode:'step_up_required',publicMessage:'Send a new confirmation code to your email.'}); };
async function mail(s,c,payload) {
  const a = await first(s.pool,'SELECT payload_enc FROM applications WHERE id=$1',[c.application_id]);
  const {email,first_name} = JSON.parse(s.privacy.decrypt(a.payload_enc,'applications.payload_enc'));
  if (!s.env.MOBILE_AUTH_EMAIL_HOOK) {
    const sender = await require('../engine/messaging/adapters').realEmail(s);
    if (!sender) return 'Email is unconfigured';
    try {
      await sender.send({to:email,subject:payload.link ? 'Sign in to Creator Army' : 'Confirm your change',body:[payload.link,'Your code is '+payload.code].filter(Boolean).join('\n'),idempotencyKey:token()});
      return null;
    } catch { s.log('mobile email: delivery failed'); return 'Email unavailable'; }
  }
  return relay(s.env,'MOBILE_AUTH_EMAIL_HOOK',{email,first_name,...payload},'mobile email',s.log);
}
async function magic(s,b,limited,ip) {
  const email = typeof b.email === 'string' ? b.email.trim().toLowerCase() : '';
  const h = s.privacy.email(email);
  if (limited(`clogin:${ip}`) || limited(`clogin:${h}`)) fail(429);
  // Never promise an email that cannot be sent (creator-lifecycle.md 9). Checked before the lookup, so it says nothing about who is a creator.
  if (!s.env.MOBILE_AUTH_EMAIL_HOOK && !(await require('../engine/messaging/adapters').realEmail(s))) fail(503,'Email sign-in is not set up yet. Sign in with Google or Apple, or ask the team for help.');
  const c = validEmail(email) && await first(s.pool,"SELECT id,application_id,dashboard_token_hash FROM creators WHERE email_hmac=$1 AND status='active'",[h]);
  if (c) {
    const t = token(), code = digits();
    await s.pool.query(`INSERT INTO magic_links(creator_id,binding,token_hash,code_hash,expires_at) VALUES($1,$2,$3,$4,now()+interval '15 minutes')
      ON CONFLICT(creator_id) DO UPDATE SET binding=excluded.binding,token_hash=excluded.token_hash,code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0`,[c.id,c.dashboard_token_hash,tokenHash(t),hashCode(s,c.id,'login',code)]);
    await mail(s,c,{link:`${s.env.PUBLIC_URL}/m/auth?t=${t}`,code});
  }
  return [202,{message:'If that email belongs to a creator, a sign-in link is on its way. It works for 15 minutes.'}];
}
async function exchange(s,b) {
  const byToken = typeof b.token === 'string' && /^[\w-]{43}$/.test(b.token);
  const email = typeof b.email === 'string' ? b.email.trim() : '';
  const result = await transaction(s.pool,async db => {
    const c = await first(db,`SELECT c.id,c.code,c.display_name,m.binding,m.code_hash,m.attempts FROM creators c JOIN magic_links m ON m.creator_id=c.id
      WHERE c.status='active' AND c.dashboard_token_hash=m.binding AND m.expires_at>now() AND ${byToken ? 'm.token_hash' : 'c.email_hmac'}=$1 FOR UPDATE OF c,m`,[byToken ? tokenHash(b.token) : s.privacy.email(email)]);
    if (!c || c.attempts >= 5) return {spent:!!c};
    if (!byToken && !(typeof b.code === 'string' && /^\d{6}$/.test(b.code) && secretEqual(c.code_hash,hashCode(s,c.id,'login',b.code)))) {
      await db.query('UPDATE magic_links SET attempts=attempts+1 WHERE creator_id=$1',[c.id]); return {spent:c.attempts >= 4};
    }
    await db.query('DELETE FROM magic_links WHERE creator_id=$1',[c.id]);
    return issue(s,db,c,b.device_label);
  });
  if (!result.session_token) fail(400,result.spent ? 'Send a new link to try again.' : 'That code did not work. Check it or send a new link.');
  return [200,result];
}
async function issue(s,db,c,device) {
  const value = token(), label = typeof device === 'string' ? device.trim().slice(0,100) : '';
  const session = await first(db,`INSERT INTO mobile_sessions(creator_id,token_hash,binding,device_label) VALUES($1,$2,$3,$4) RETURNING id, last_seen_at+interval '60 days' AS expires_at`,[c.id,tokenHash(value),c.binding,label]);
  // Only worth a notice when another device is already signed in: the creator just did this sign-in themselves.
  await db.query(`INSERT INTO mobile_notifications(creator_id,source,key,title,body,deep_link) SELECT $1,$2,'new_device','New sign-in','A device signed in to your creator account.','creatorarmy://me'
    WHERE EXISTS (SELECT 1 FROM mobile_sessions WHERE creator_id=$1 AND id<>$3 AND last_seen_at>now()-interval '60 days')`,[c.id,'session:'+session.id,session.id]);
  return {session_token:value,expires_at:session.expires_at,creator:{id:c.id,code:await require('./links').publicSlug(db,{id:c.id,code:c.code}),display_name:s.store.decode(c).display_name}};
}
async function providerLogin(s,provider,b) {
  const {sub,email} = await require('./mobile-identity').identity(provider,provider==='apple' ? b.identity_token : b.id_token,s.env);
  const result = await transaction(s.pool,async db => {
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1,0))',[provider+':'+sub]);
    const binding = await first(db,'SELECT creator_id FROM mobile_identities WHERE provider=$1 AND subject=$2',[provider,sub]);
    const c = await first(db,`SELECT id,code,display_name,dashboard_token_hash AS binding FROM creators WHERE status='active'
      AND ${binding ? 'id' : 'email_hmac'}=$1 FOR UPDATE`,[binding ? binding.creator_id : email ? s.privacy.email(email) : null]);
    if (c && (binding || (await db.query('INSERT INTO mobile_identities(provider,subject,creator_id) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[provider,sub,c.id])).rowCount))
      return issue(s,db,c,b.device_label);
    throw Object.assign(new Error(),{status:404,apiCode:'not_a_creator',publicMessage:'This account is not linked to a creator.'});
  });
  return [200,result];
}
async function authenticate(s,header) {
  const m = /^Bearer ([\w-]{43})$/i.exec(header || ''); if (!m) fail(401);
  const session = await first(s.pool,`UPDATE mobile_sessions m SET last_seen_at=now() FROM creators c WHERE m.creator_id=c.id AND c.status='active'
    AND m.binding=c.dashboard_token_hash AND m.token_hash=$1 AND m.last_seen_at>now()-interval '60 days' AND m.issued_at>now()-interval '180 days'
    RETURNING m.id AS session_id,c.*`,[tokenHash(m[1])]);
  if (!session) fail(401);
  return s.store.decode(session);
}
async function stepUp(s,c,purpose) {
  if (!purposes.includes(purpose)) fail(400,'Choose a valid purpose.');
  // No email service: say so and name the way that works, so the app never asks them to wait for nothing.
  if (!s.env.MOBILE_AUTH_EMAIL_HOOK && !(await require('../engine/messaging/adapters').realEmail(s))) throw Object.assign(new Error(),{status:503,apiCode:'email_off',publicMessage:purpose === 'payout_details' ? 'We cannot email codes yet. Add them on the website.' : 'We cannot email codes yet. The team can do this for you.'});
  const code = digits(), r = await first(s.pool,`INSERT INTO mobile_step_up(session_id,purpose,code_hash,expires_at) VALUES($1,$2,$3,now()+interval '10 minutes')
    ON CONFLICT(session_id,purpose) DO UPDATE SET code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0 RETURNING expires_at`,[c.session_id,purpose,hashCode(s,c.session_id,purpose,code)]);
  if (await mail(s,c,{code,purpose})) fail(503,'Confirmation email is unavailable.');
  return [202,{message:'We sent a code to your email to confirm this change.',expires_at:r.expires_at}];
}
async function verifyStep(s,c,purpose,code) {
  const ok = await transaction(s.pool,async db => {
    const r = await first(db,`SELECT code_hash FROM mobile_step_up WHERE session_id=$1 AND purpose=$2 AND expires_at>now() AND attempts<5 FOR UPDATE`,[c.session_id,purpose]);
    if (!r) return false;
    if (!secretEqual(r.code_hash,hashCode(s,c.session_id,purpose,typeof code === 'string' ? code : ''))) {
      await db.query('UPDATE mobile_step_up SET attempts=attempts+1 WHERE session_id=$1 AND purpose=$2',[c.session_id,purpose]); return false;
    }
    await db.query('DELETE FROM mobile_step_up WHERE session_id=$1 AND purpose=$2',[c.session_id,purpose]); return true;
  });
  if (!ok) denied();
}
module.exports = { magic,exchange,providerLogin,authenticate,stepUp,verifyStep };
