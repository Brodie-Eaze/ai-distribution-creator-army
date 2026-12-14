// Inbound provider webhooks (WORKSHOP-FUNNEL R-F53, R-F54) and message link clicks (R-F48). Each webhook is signature
// checked and idempotent on the provider's event id (message_events). An opt-out is written in the webhook transaction,
// and the drain checks suppression at send time, so nothing goes out after the webhook is processed.
const crypto = require('node:crypto');
const { transaction } = require('../../lib/db');
const { first, rows } = require('../../lib/store');
const { secretEqual } = require('../../lib/security');
const platform = require('../../lib/platform');

const STOP = ['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT'], START = ['START', 'UNSTOP'], HELP = ['HELP', 'INFO'];
const audit = (db, action, target = '', detail = null) => db.query('INSERT INTO admin_audit(action,target,detail) VALUES($1,$2,$3)', [action, String(target).slice(0, 80), detail]);
// First sight of a provider event id. False means it was handled before.
const once = async (db, provider, eventId, kind, messageId = null) => !!(await db.query(`INSERT INTO message_events(provider,event_id,kind,message_id) VALUES($1,$2,$3,$4)
  ON CONFLICT (provider,event_id) DO NOTHING`, [provider, String(eventId).slice(0, 200), String(kind).slice(0, 40), messageId])).rowCount;

// X-Twilio-Signature: base64 HMAC-SHA1 of the full URL plus every POST field (sorted by name) joined as name then value.
function twilioSignature(authToken, url, params) {
  const data = url + [...params.keys()].sort().map(k => k + params.get(k)).join('');
  return crypto.createHmac('sha1', authToken).update(data).digest('base64');
}
async function twilioAuth(system, path, raw, headers) {
  const { enabled, config } = await platform.integrations.config(system, 'sms');
  const params = new URLSearchParams(raw);
  if (!enabled || !config.auth_token) return null;
  const url = new URL(path, system.env.PUBLIC_URL).href;
  return secretEqual(String(headers['x-twilio-signature'] || ''), twilioSignature(config.auth_token, url, params)) ? params : null;
}

// /hooks/sms/inbound. STOP words opt the number out, START words opt it back in, HELP replies with the owner's text,
// anything else is a reply the workflows and the console see. Always answers with empty TwiML.
async function smsInbound(system, { raw, headers }) {
  const p = await twilioAuth(system, '/hooks/sms/inbound', raw, headers);
  if (!p) return { status: 403 };
  const sid = p.get('MessageSid') || p.get('SmsSid'), from = p.get('From') || '', word = String(p.get('Body') || '').trim().toUpperCase();
  if (!sid || !from) return { status: 400 };
  const h = platform.phoneHmac(system.env, from);
  await transaction(system.pool, async db => {
    if (!await once(db, 'twilio', `in:${sid}`, 'inbound')) return;
    const contacts = await rows(db, 'SELECT id FROM contacts WHERE phone_hmac=$1 AND forgotten_at IS NULL', [h]);
    if (STOP.includes(word)) {
      await platform.outbox.optOutIn(db, 'sms', h, 'stop');
      for (const c of contacts) {
        await db.query('UPDATE contacts SET sms_opted_out_at=COALESCE(sms_opted_out_at,now()),updated_at=now() WHERE id=$1', [c.id]);
        await db.query(`INSERT INTO consent_records(contact_id,channel,class,action,wording_version,source) VALUES($1,'sms','marketing','withdrawn','sms-stop','sms reply ${word}')`, [c.id]);
      }
      await audit(db, 'sms opt out', `contacts:${contacts.length}`, word);
    } else if (START.includes(word)) {
      await db.query("DELETE FROM suppressions WHERE channel='sms' AND to_hmac=$1 AND reason='stop'", [h]);
      for (const c of contacts) {
        await db.query('UPDATE contacts SET sms_opted_out_at=NULL,updated_at=now() WHERE id=$1', [c.id]);
        await db.query(`INSERT INTO consent_records(contact_id,channel,class,action,wording_version,source) VALUES($1,'sms','marketing','granted','sms-start','sms reply ${word}')`, [c.id]);
      }
      await audit(db, 'sms opt in', `contacts:${contacts.length}`, word);
    } else if (HELP.includes(word)) {
      const help = (await platform.settings.get(db)).funnel_sms_help;
      if (help) await platform.outbox.queue(db, system, { channel: 'sms', audience: contacts[0] ? 'contact' : 'owner', contactId: contacts[0]?.id, to: from, body: help,
        marketing: false, transactional: true, idempotencyKey: `smshelp:${sid}`, source: 'notification' });
    } else {
      for (const c of contacts) await platform.events.emit(db, { type: 'message.replied', dedupeKey: `reply:${sid}:${c.id}`, contactId: c.id, data: { channel: 'sms' } });
    }
  });
  return { status: 200, body: '<?xml version="1.0" encoding="UTF-8"?><Response/>', type: 'text/xml' };
}

// /hooks/sms/status: delivered, undelivered, failed.
async function smsStatus(system, { raw, headers }) {
  const p = await twilioAuth(system, '/hooks/sms/status', raw, headers);
  if (!p) return { status: 403 };
  const sid = p.get('MessageSid'), status = String(p.get('MessageStatus') || '').slice(0, 40);
  if (!sid || !status) return { status: 400 };
  await transaction(system.pool, async db => {
    const m = await first(db, "SELECT id,channel,to_hmac FROM messages WHERE provider_ref=$1 AND channel='sms'", [sid]);
    if (!await once(db, 'twilio', `st:${sid}:${status}`, status, m?.id)) return;
    if (!m) return;
    await db.query(`UPDATE messages SET provider_status=$2,delivered_at=CASE WHEN $2='delivered' THEN COALESCE(delivered_at,now()) ELSE delivered_at END WHERE id=$1`, [m.id, status]);
    if (String(p.get('ErrorCode')) === '21610') await platform.outbox.optOutIn(db, 'sms', m.to_hmac, 'stop');
  });
  return { status: 204 };
}

// /hooks/email/events (Postmark). Guarded by HTTP basic auth whose password is the webhook password set in the console.
async function emailEvents(system, { raw, headers }) {
  const { enabled, config } = await platform.integrations.config(system, 'postmark');
  const auth = /^Basic ([A-Za-z0-9+/=]{1,400})$/.exec(String(headers.authorization || ''));
  const pass = auth ? Buffer.from(auth[1], 'base64').toString().split(':').slice(1).join(':') : '';
  if (!enabled || !config.webhook_token || !secretEqual(pass, config.webhook_token)) return { status: 403 };
  let e; try { e = JSON.parse(raw); } catch { return { status: 400 }; }
  const kind = String(e?.RecordType || ''), ref = String(e?.MessageID || ''), eventId = `${kind}:${e?.ID ?? ref}:${e?.ReceivedAt || e?.DeliveredAt || e?.BouncedAt || ''}`;
  if (!kind || !ref) return { status: 400 };
  await transaction(system.pool, async db => {
    const m = await first(db, "SELECT id,to_hmac FROM messages WHERE provider_ref=$1 AND channel='email'", [ref]);
    if (!await once(db, 'postmark', eventId, kind.toLowerCase(), m?.id)) return;
    if (!m) return;
    if (kind === 'Delivery') await db.query("UPDATE messages SET provider_status='delivered',delivered_at=COALESCE(delivered_at,now()) WHERE id=$1", [m.id]);
    else if (kind === 'Bounce') {
      const hard = ['HardBounce', 'BadEmailAddress', 'ManuallyDeactivated'].includes(e.Type);
      await db.query('UPDATE messages SET provider_status=$2 WHERE id=$1', [m.id, hard ? 'bounced' : 'soft_bounce']);
      if (hard) await platform.outbox.optOutIn(db, 'email', m.to_hmac, 'bounced');
    } else if (kind === 'SpamComplaint') {
      await db.query("UPDATE messages SET provider_status='complained' WHERE id=$1", [m.id]);
      await platform.outbox.optOutIn(db, 'email', m.to_hmac, 'complained');
    } else if (kind === 'Click') await db.query('UPDATE messages SET clicked_at=COALESCE(clicked_at,now()) WHERE id=$1', [m.id]);
    else if (kind === 'Open') await db.query("UPDATE messages SET provider_status=COALESCE(provider_status,'opened') WHERE id=$1", [m.id]);
  });
  return { status: 200 };
}

// /mt/<token>: records the first click on the message and returns where to send the visitor. It never touches
// attribution cookies, so a forwarded email cannot move credit.
async function click(system, value) {
  const l = platform.outbox.readLink(system.env, value);
  if (!l) return null;
  await system.pool.query('UPDATE messages SET clicked_at=COALESCE(clicked_at,now()) WHERE id=$1', [l.messageId]);
  return l.url;
}

module.exports = { smsInbound, smsStatus, emailEvents, click, twilioSignature, STOP, START };
