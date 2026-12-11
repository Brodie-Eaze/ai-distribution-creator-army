const crypto = require('node:crypto');
const { transaction } = require('./db');
const { token, tokenHash } = require('./security');
const { WINDOW, remainingNet } = require('./rules');
const fail = status => { throw Object.assign(new Error('Request could not be completed'), { status }); };
const rows = async (db, sql, values = []) => (await db.query(sql, values)).rows;
const first = async (db, sql, values) => (await rows(db, sql, values))[0] || null;

class Store {
  constructor(pool, privacy) { this.pool = pool; this.privacy = privacy; }
  decode(c) { return c ? { ...c, display_name: this.privacy.decrypt(c.display_name) } : null; }
  async creator(code) { return this.decode(await first(this.pool, "SELECT * FROM creators WHERE code=$1 AND status='active'", [code])); }
  async byToken(value, kind) {
    if (!/^[\w-]{43}$/.test(value) || !['dashboard', 'onboarding'].includes(kind)) return null;
    return this.decode(await first(this.pool, `SELECT * FROM creators WHERE ${kind}_token_hash=$1 AND status='active'`, [tokenHash(value)]));
  }
  async bySession(session) {
    if (session?.role !== 'creator' || !/^\d+$/.test(String(session.id))) return null;
    return this.decode(await first(this.pool, "SELECT * FROM creators WHERE id=$1 AND dashboard_token_hash=$2 AND status='active'", [session.id, session.binding]));
  }
  async apply(a, ip) {
    return first(this.pool, 'INSERT INTO applications(email_hmac,payload_enc,ip_hmac) VALUES($1,$2,$3) RETURNING id',
      [this.privacy.email(a.email), this.privacy.encrypt(JSON.stringify(a)), ip]);
  }
  async click(creator, cid, ip, ua, utm) {
    await this.pool.query(`INSERT INTO clicks(creator_id,cookie_id,ip_hmac,ua,utm,email_hmac)
      VALUES($1,$2,$3,$4,$5,(SELECT email_hmac FROM registrations WHERE cookie_id=$2 ORDER BY ts DESC,id DESC LIMIT 1))`,
    [creator.id, cid, ip, ua, utm]);
  }
  async register(a, cookies, ip) {
    return transaction(this.pool, async db => {
      const now = new Date();
      const click = cookies.ca_cid ? await first(db, `SELECT k.ts,c.id,c.code FROM clicks k JOIN creators c ON c.id=k.creator_id
        WHERE k.cookie_id=$1 AND c.status='active' AND k.ts >= $2 AND k.ts <= $3 ORDER BY k.ts DESC,k.id DESC LIMIT 1`,
      [cookies.ca_cid, new Date(+now - WINDOW), now]) : null;
      const code = click && click.code === cookies.ca_ref ? click.code : a.creator_code;
      const creator = this.decode(await first(db, "SELECT * FROM creators WHERE code=$1 AND status='active'", [code]));
      const attributed = creator ? click && click.code === creator.code ? click.ts : now : null;
      await db.query(`INSERT INTO registrations(creator_id,email_hmac,payload_enc,ip_hmac,cookie_id,attributed_at)
        VALUES($1,$2,$3,$4,$5,$6)`, [creator?.id || null, this.privacy.email(a.email), this.privacy.encrypt(JSON.stringify(a)), ip, cookies.ca_cid || null, attributed]);
      if (cookies.ca_cid) await db.query('UPDATE clicks SET email_hmac=$1 WHERE cookie_id=$2 AND email_hmac IS NULL', [this.privacy.email(a.email), cookies.ca_cid]);
      return creator;
    });
  }
  async attend(email) {
    await this.pool.query(`UPDATE registrations SET attended_at=COALESCE(attended_at,now()) WHERE id=
      (SELECT id FROM registrations WHERE email_hmac=$1 ORDER BY ts DESC,id DESC LIMIT 1)`, [this.privacy.email(email)]);
  }
  async applications() {
    return (await rows(this.pool, 'SELECT * FROM applications ORDER BY created_at DESC,id DESC')).map(a => ({ ...a, data: JSON.parse(this.privacy.decrypt(a.payload_enc)) }));
  }
  async creators() {
    const creators = (await rows(this.pool, 'SELECT * FROM creators ORDER BY created_at DESC,id DESC')).map(c => this.decode(c));
    for (const c of creators) c.metrics = (await metrics(this.pool, c.id)).all;
    return creators;
  }
  async approve(id) {
    return transaction(this.pool, async db => {
      const a = await first(db, 'SELECT * FROM applications WHERE id=$1 FOR UPDATE', [id]);
      if (!a) fail(404); if (a.status !== 'pending') fail(409);
      const data = JSON.parse(this.privacy.decrypt(a.payload_enc)), dashboard = token(), onboarding = token();
      const name = `${data.first_name} ${data.last_name}`;
      const handle = new URL(data.platforms[0].link).pathname.split('/').filter(Boolean).at(-1) || 'creator';
      const slug = handle.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'creator';
      let creator;
      for (let i = 0; i < 10 && !creator; i++) {
        const suffix = Array.from({ length: 3 }, () => crypto.randomInt(36).toString(36)).join('');
        creator = await first(db, `INSERT INTO creators(application_id,code,display_name,dashboard_token_hash,onboarding_token_hash)
          VALUES($1,$2,$3,$4,$5) ON CONFLICT(code) DO NOTHING RETURNING *`,
        [id, `${slug}-${suffix}`, this.privacy.encrypt(name), tokenHash(dashboard), tokenHash(onboarding)]);
      }
      if (!creator) fail(503);
      await db.query("UPDATE applications SET status='approved' WHERE id=$1", [id]);
      return { creator: this.decode(creator), data, dashboard, onboarding };
    });
  }
  async decline(id) {
    const result = await first(this.pool, "UPDATE applications SET status='declined' WHERE id=$1 AND status='pending' RETURNING id", [id]);
    if (!result) fail(409);
  }
  async reissue(id) {
    return transaction(this.pool, async db => {
      const dashboard = token(), onboarding = token();
      const c = await first(db, `UPDATE creators SET dashboard_token_hash=$1,onboarding_token_hash=$2
        WHERE id=$3 AND status='active' RETURNING *`, [tokenHash(dashboard), tokenHash(onboarding), id]);
      if (!c) fail(404);
      const a = await first(db, 'SELECT payload_enc FROM applications WHERE id=$1', [c.application_id]);
      return { creator: this.decode(c), data: JSON.parse(this.privacy.decrypt(a.payload_enc)), dashboard, onboarding };
    });
  }
  async onboarding(c, b, agreementVersion, ip) {
    if (b.agreement && b.agreement_version !== agreementVersion) fail(409);
    const checklist = Object.fromEntries(['link_copied', 'disclosure', 'discord', 'post_voice', 'post_disclosure', 'first_post'].map(k => [k, b[k] === true || b[k] === 'on']));
    await this.pool.query(`UPDATE creators SET checklist=$1,
      agreement_accepted_at=CASE WHEN $2 THEN CASE WHEN agreement_version=$3 THEN agreement_accepted_at ELSE now() END ELSE agreement_accepted_at END,
      agreement_version=CASE WHEN $2 THEN $3 ELSE agreement_version END,
      agreement_ip_hmac=CASE WHEN $2 THEN $4 ELSE agreement_ip_hmac END WHERE id=$5`,
    [checklist, b.agreement === true || b.agreement === 'on', agreementVersion, ip, c.id]);
  }
}
async function metrics(db, creatorId) {
  const result = {};
  for (const [key, since] of [['all', new Date(0)], ['month', new Date(Date.now() - 30 * 86400000)]]) {
    const counts = await first(db, `SELECT
      (SELECT count(*)::int FROM clicks WHERE creator_id=$1 AND ts >= $2) AS clicks,
      (SELECT count(*)::int FROM registrations WHERE creator_id=$1 AND ts >= $2) AS registrations,
      (SELECT count(*)::int FROM registrations WHERE creator_id=$1 AND attended_at >= $2) AS attended,
      (SELECT count(*)::int FROM (SELECT p.email_hmac FROM payments p JOIN commissions c ON c.payment_id=p.id
        WHERE c.creator_id=$1 AND p.gross>0 GROUP BY p.email_hmac HAVING min(p.ts)>=$2) people) AS partners`, [creatorId, since]);
    const payments = await rows(db, `SELECT p.*,c.amount,c.reversed_amount,c.status FROM payments p
      JOIN commissions c ON c.payment_id=p.id WHERE c.creator_id=$1 AND p.ts >= $2`, [creatorId, since]);
    const money = {};
    for (const p of payments) {
      const m = money[p.currency] ||= { net: 0, earned: 0, pending: 0, reversed: 0, paid: 0, fee_pending: 0 };
      const earned = Number(p.amount) - Number(p.reversed_amount);
      m.net += remainingNet(Number(p.net), Number(p.gross), Number(p.refunded_amount));
      m.earned += earned; m.reversed += Number(p.reversed_amount);
      if (p.status === 'pending') m.pending += earned;
      if (p.status === 'paid') m.paid += earned;
      if (p.fee_pending) m.fee_pending++;
    }
    result[key] = { ...counts, money };
  }
  return result;
}
module.exports = { Store, metrics, first, rows, fail };
