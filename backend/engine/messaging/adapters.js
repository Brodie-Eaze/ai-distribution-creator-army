// Messaging adapters (WORKSHOP-FUNNEL R-F50..R-F52, ADR-0013). One sender per channel for platform.outbox.drain:
// send({ to, subject, body, html, idempotencyKey, marketing }) -> { ref } or throws { retryable } | { suppress } | { reason }.
// unsure: the provider may have taken the message and only its answer was lost. Postmark and Twilio have no idempotency key, so the retry can
// arrive as a second copy. Nothing here can rule that out; the outbox keeps the doubt on the message.
// Keys live only in integrations.config_enc, entered in the console. With no provider on, the log adapter records what
// would be sent and sends nothing.
const platform = require('../../lib/platform');

const httpFetch = system => system.fetch || fetch;
const retryable = (reason = 'provider_down', unsure = false) => Object.assign(new Error(reason), { retryable: true, reason, unsure, safe: 'The provider is not answering' });
const NEVER_LEFT = ['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN'];
const rejected = (reason, safe) => Object.assign(new Error(reason), { reason, safe });
const net = async work => { try { return await work(); } catch (e) { if (e?.retryable || e?.reason || e?.suppress) throw e; throw retryable('provider_down', !NEVER_LEFT.includes(e?.cause?.code || e?.code)); } };

// Records the message on its own row (provider_ref 'log', provider_status 'logged'). No address or text leaves the process.
const logAdapter = channel => ({ log: true, async send() { return { ref: 'log', status: 'logged', channel }; } });

// Postmark: transactional and marketing go on separate message streams (OWNER-DECISIONS M1).
function postmark(system, c) {
  return { async send(m) {
    const r = await net(() => httpFetch(system)('https://api.postmarkapp.com/email', { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Postmark-Server-Token': c.server_token },
      body: JSON.stringify({ From: c.from_name ? `${c.from_name} <${c.from_address}>` : c.from_address, To: m.to, Subject: m.subject || '', TextBody: m.body,
        ...(m.html ? { HtmlBody: m.html } : {}), MessageStream: m.marketing ? c.marketing_stream : c.transactional_stream || 'outbound',
        Metadata: { key: String(m.idempotencyKey).slice(0, 80) } }) }));
    if (r.status === 429 || r.status >= 500) throw retryable(r.status === 429 ? 'rate_limited' : 'provider_down', r.status >= 500);
    const out = await r.json().catch(() => ({}));
    // 406: inactive recipient (bounced or complained before); 300: invalid address.
    if (out.ErrorCode === 406) throw Object.assign(rejected('suppressed', 'The address is inactive at the provider'), { suppress: 'bounced' });
    if (out.ErrorCode === 300) throw rejected('invalid_address', 'The address is not valid');
    if (!r.ok || out.ErrorCode) throw rejected('rejected', `The provider refused the message (${Number(out.ErrorCode) || r.status})`);
    return { ref: out.MessageID };
  } };
}

// Twilio REST, through a Messaging Service when one is set (R-F52). Status callbacks come back to /hooks/sms/status.
function twilio(system, c) {
  return { async send({ to, body }) {
    const form = new URLSearchParams({ To: to, Body: body, StatusCallback: `${new URL(system.env.PUBLIC_URL).origin}/hooks/sms/status`,
      ...(c.messaging_service_sid ? { MessagingServiceSid: c.messaging_service_sid } : { From: c.from_number }) });
    const r = await net(() => httpFetch(system)(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}/Messages.json`, { method: 'POST', redirect: 'error',
      signal: AbortSignal.timeout(10000), headers: { Authorization: 'Basic ' + Buffer.from(c.account_sid + ':' + c.auth_token).toString('base64') }, body: form }));
    if (r.status === 429 || r.status >= 500) throw retryable(r.status === 429 ? 'rate_limited' : 'provider_down', r.status >= 500);
    const out = await r.json().catch(() => ({}));
    if (out.code === 21610) throw Object.assign(rejected('suppressed', 'The recipient replied STOP'), { suppress: 'stop' });
    if ([21211, 21614, 21217].includes(out.code)) throw rejected('invalid_address', 'The number is not valid');
    if (!r.ok) throw rejected('rejected', `The provider refused the message (${Number(out.code) || r.status})`);
    return { ref: out.sid };
  } };
}

// Postmark when it is on; else the signed email webhook when that is on (lib/engine-delivery.js); else log. Twilio, else log.
async function adapters(system) {
  const legacy = await require('../../lib/engine-delivery').adapters(system);
  const pm = await platform.integrations.config(system, 'postmark'), sms = await platform.integrations.config(system, 'sms');
  const p = pm.config, t = sms.config;
  return {
    email: pm.enabled && p.server_token && p.from_address && p.marketing_stream ? postmark(system, p) : legacy.email || logAdapter('email'),
    sms: sms.enabled && t.account_sid && t.auth_token && (t.messaging_service_sid || t.from_number) ? twilio(system, t) : logAdapter('sms')
  };
}

// The email sender that really sends (Postmark or the signed webhook), or null when only the log adapter is on.
// Every "is email connected" check uses this, so Postmark counts everywhere (review 14 Dec, finding 5).
const realEmail = async system => { const e = (await adapters(system)).email; return e.log ? null : e; };

module.exports = { adapters, realEmail, postmark, twilio, logAdapter };
