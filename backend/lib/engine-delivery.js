const platform = require('./platform');
const plugins = require('./plugins');

async function adapters(system) {
  const [email,sms] = await Promise.all(['email','sms'].map(id => platform.integrations.config(system,id)));
  const out = {};
  if (email.enabled && email.config.url && email.config.signing_secret) out.email = {
    async send(message) {
      const body = JSON.stringify(message);
      const r = await plugins.send({url:email.config.url,body,headers:{'Content-Type':'application/json','X-CA-Signature':plugins.sign(email.config.signing_secret,body),'Idempotency-Key':message.idempotencyKey}}).catch(e => { throw Object.assign(e,{retryable:!e.safe,unsure:!e.safe}); });
      if (r.status < 200 || r.status >= 300) throw Object.assign(new Error('Email delivery failed'),{retryable:r.status === 429 || r.status >= 500,unsure:r.status >= 500});
      return {};
    }
  };
  const c = sms.config;
  if (sms.enabled && c.account_sid && c.auth_token && (c.messaging_service_sid || c.from_number)) out.sms = {
    async send({to,body}) {
      const form = new URLSearchParams({To:to,Body:body,...(c.messaging_service_sid ? {MessagingServiceSid:c.messaging_service_sid} : {From:c.from_number})});
      const r = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(c.account_sid)}/Messages.json`,{method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),headers:{Authorization:'Basic '+Buffer.from(c.account_sid+':'+c.auth_token).toString('base64')},body:form});
      if (!r.ok) throw new Error('SMS delivery failed');
      return {ref:(await r.json()).sid};
    }
  };
  return out;
}
module.exports = { adapters };
