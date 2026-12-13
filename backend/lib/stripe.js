const id = value => typeof value === 'string' ? value : value?.id;
const products = meta => String(meta?.product_ids || meta?.product_id || meta?.stripe_product_id || meta?.seat_product_id || meta?.product || '').split(',').map(s => s.trim()).filter(Boolean);
const balance = value => value && Number.isSafeInteger(value.fee) && value.fee >= 0 && Number.isSafeInteger(value.net) && value.net >= 0;
async function stripeGet(env, route) {
  const response = await fetch(`https://api.stripe.com/v1/${route}`, { method: 'GET', headers: { Authorization: `Bearer ${env.STRIPE_SECRET_KEY}` }, signal: AbortSignal.timeout(5000), redirect: 'error' });
  if (!response.ok) throw new Error('Stripe read failed');
  return response.json();
}
async function enrichCharge(charge, env, log) {
  if (!charge || !env.STRIPE_SECRET_KEY) return charge;
  const result = { ...charge };
  const bt = id(charge.balance_transaction);
  if (bt) try {
    const data = await stripeGet(env, `balance_transactions/${encodeURIComponent(bt)}`);
    if (!balance(data)) throw new Error('Invalid balance transaction');
    result.balance_transaction = { ...data, id: bt };
  } catch { log('stripe: fee lookup failed'); }
  const pi = id(charge.payment_intent);
  if (pi) try {
    const intent = await stripeGet(env, `payment_intents/${encodeURIComponent(pi)}`);
    let found = products(intent.metadata);
    if (found.length) result.metadata = { ...charge.metadata, product_ids: found.join(',') };
    const sessions = await stripeGet(env, `checkout/sessions?${new URLSearchParams({ payment_intent: pi, limit: '1' })}`);
    if (sessions.data?.[0]?.id) {
      const route = `checkout/sessions/${encodeURIComponent(sessions.data[0].id)}/line_items`;
      const items = []; let after;
      do {
        const page = await stripeGet(env, `${route}?${new URLSearchParams({ limit: '100', ...(after ? { starting_after: after } : {}) })}`);
        if (!Array.isArray(page.data)) throw new Error('Invalid line items');
        items.push(...page.data.map(item => id(item.price?.product)).filter(Boolean));
        const next = page.has_more ? page.data.at(-1)?.id : null;
        if (page.has_more && (!next || next === after)) throw new Error('Invalid pagination');
        after = next;
      } while (after);
      if (items.length) found = items;
    }
    if (found.length) result.metadata = { ...charge.metadata, product_ids: found.join(',') };
  } catch { log('stripe: product lookup failed'); }
  return result;
}
module.exports = { stripeGet, enrichCharge, products, balance, id };
