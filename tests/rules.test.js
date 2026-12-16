const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { privacy, token, tokenHash, secretEqual, signSession, readSession, verifyStripe } = require('../backend/lib/security');
const { commission, refundReversal, remainingNet, lastTouch, WINDOW } = require('../backend/lib/rules');
const { cleanApplication, cleanRegistration, validApplication, validRegistration, rateLimiter, submissionGuard } = require('../backend/lib/input');
const { chargeData } = require('../backend/lib/payments');
const { workshop, dashboard } = require('../backend/lib/views');
const { relay } = require('../backend/lib/relay');
const http = require('node:http');
const env = { DATA_KEY: 'ab'.repeat(32), HMAC_KEY: 'test-only-secret' };

test('personal data encrypts with authenticated random IVs and normalized email HMACs', () => {
  const p = privacy(env), a = p.encrypt('Person@example.com', 'applications.payload_enc');
  assert.notEqual(a, p.encrypt('Person@example.com', 'applications.payload_enc'));
  assert.equal(p.decrypt(a, 'applications.payload_enc'), 'Person@example.com');
  assert.equal(p.email(' Person@EXAMPLE.com '), p.email('person@example.com'));
  assert.notEqual(p.ip('127.0.0.1'), '127.0.0.1');
  assert.throws(() => p.decrypt(a.slice(0, -4) + 'AAAA', 'applications.payload_enc'));
  assert.throws(() => privacy({ ...env, DATA_KEY: 'bad' }));
});
test('tokens have 32 random bytes and only their digest is used for lookup', () => {
  const a = token(), b = token();
  assert.equal(Buffer.from(a, 'base64url').length, 32);
  assert.notEqual(a, b);
  assert.equal(tokenHash(a), crypto.createHash('sha256').update(a).digest('hex'));
  assert.equal(new Map([[tokenHash(a), 7]]).get(tokenHash(a)), 7);
  assert.equal(new Map([[tokenHash(a), 7]]).get(tokenHash(b)), undefined);
});
test('secrets compare safely and missing secrets never authorize', () => {
  assert.equal(secretEqual('right', 'right'), true);
  for (const a of ['wrong', '', undefined, ['right']]) assert.equal(secretEqual(a, 'right'), false);
  assert.equal(secretEqual('', ''), false);
});
test('signed admin sessions expire after 12 hours and reject tampering or wrong purpose', () => {
  const s = signSession({ role: 'admin' }, env.HMAC_KEY, 1000);
  assert.equal(readSession(s, env.HMAC_KEY, 1001).role, 'admin');
  assert.equal(readSession(s + 'x', env.HMAC_KEY, 1001), null);
  assert.equal(readSession(s, env.HMAC_KEY, 1000 + 12 * 3600 * 1000), null);
  assert.equal(readSession(s, 'other', 1001), null);
});
test('Stripe signature verification accepts exact raw payload and rejects bad or stale signatures', () => {
  const raw = Buffer.from('{"type":"charge.succeeded"}'), now = 1700000000, key = 'whsec_test';
  const sig = crypto.createHmac('sha256', key).update(`${now}.`).update(raw).digest('hex');
  assert.equal(verifyStripe(raw, `t=${now},v1=bad,v1=${sig}`, key, now * 1000), true);
  assert.equal(verifyStripe(Buffer.from('{}'), `t=${now},v1=${sig}`, key, now * 1000), false);
  assert.equal(verifyStripe(raw, `t=${now},v1=${sig}`, key, (now + 301) * 1000), false);
  assert.equal(verifyStripe(raw, `t=${now},v1=${sig}`, key, (now - 301) * 1000), false);
  assert.equal(verifyStripe(raw, `t=${now},v1=${sig}`, '', now * 1000), false);
});
test('commission uses integer cents at 5 percent with half cents rounded up', () => {
  assert.equal(commission(699700 - 20321), 33969);
  assert.equal(commission(10), 1);
  assert.equal(commission(9), 0);
  assert.equal(commission(0), 0);
  assert.throws(() => commission(-1));
  assert.throws(() => commission(1.2));
});
test('refunds reverse cumulative proportional commission without rounding drift', () => {
  assert.equal(refundReversal(33969, 699700, 349850), 16985);
  assert.equal(refundReversal(33969, 699700, 699700), 33969);
  assert.equal(remainingNet(679379, 699700, 349850), 339689);
  assert.equal(refundReversal(1, 3, 3), 1);
  assert.throws(() => refundReversal(10, 100, 101));
});
test('attribution uses the last touch inside 90 days and excludes future touches', () => {
  const now = Date.now(), touches = [
    { creator_id: 1, ts: new Date(now - WINDOW - 1) },
    { creator_id: 2, ts: new Date(now - WINDOW) },
    { creator_id: 3, ts: new Date(now - 100) },
    { creator_id: 4, ts: new Date(now + 1) }
  ];
  assert.equal(lastTouch(touches, now).creator_id, 3);
  assert.equal(lastTouch(touches.slice(0, 2), now).creator_id, 2);
  assert.equal(lastTouch(touches.slice(0, 1), now), null);
});
test('registration validation requires names, email, mobile and explicit consent', () => {
  const a = cleanRegistration({ first_name: ' Pat ', last_name: 'Lee', email: 'PAT@EXAMPLE.COM ', phone: '+61 400 123 456', consent: true, creator_code: 'pat-abc' });
  assert.equal(validRegistration(a), true);
  assert.equal(a.email, 'pat@example.com');
  for (const field of ['first_name', 'last_name', 'email', 'phone', 'consent']) assert.equal(validRegistration({ ...a, [field]: '' }), false);
  assert.equal(validRegistration({ ...a, consent: 'true' }), false);
  assert.equal(validRegistration(cleanRegistration({ ...a, email: 'bad', phone: 'hi' })), false);
  assert.equal(validRegistration(cleanRegistration({ ...a, phone: '+------' })), false);
  assert.equal(validRegistration(cleanRegistration({ ...a, email: 'a'.repeat(201) + '@example.com' })), false);
});
test('application cleaning preserves existing relay fields and rejects unsafe platform URLs', () => {
  const a = cleanApplication({ first_name: 'Pat', last_name: 'Lee', email: 'pat@example.com', phone: '0400123456', consent: true,
    platforms: [{ name: 'Instagram', link: 'https://instagram.com/pat', audience: '1k' }], post1: 'https://example.com/post' });
  assert.equal(validApplication(a), true);
  assert.equal(a.platform_list, 'Instagram');
  assert.equal(a.best_posts, 'https://example.com/post');
  assert.equal(validApplication(cleanApplication({ ...a, platforms: [null, { name: 'X', link: 'javascript:alert(1)' }] })), false);
});
test('honeypot succeeds silently and rate limit allows five submissions per ten minutes', () => {
  const limited = rateLimiter();
  assert.equal(submissionGuard({ company: 'bot' }, 'ip-hmac', limited, 0), 200);
  for (let i = 0; i < 5; i++) assert.equal(submissionGuard({}, 'ip-hmac', limited, 1), 0);
  assert.equal(submissionGuard({}, 'ip-hmac', limited, 2), 429);
  assert.equal(submissionGuard({}, 'other-hmac', limited, 2), 0);
  assert.equal(submissionGuard({}, 'ip-hmac', limited, 600001), 0);
});
test('the retry time is exact, and a refused try still moves it later', () => {
  const limited = rateLimiter(), at = t => limited.retryAfter('key', t);
  assert.equal(at(0), 0); for (let i = 0; i < 5; i++) assert.equal(limited('key', i * 1000), false);
  assert.equal(limited('key', 60000), true); assert.equal(at(60000), 541, 'the second try leaves the window at 601 s');
  assert.equal(limited('key', 600999), true, 'one millisecond early is refused'); assert.equal(at(600999), 2, 'and that try pushed it to the third');
  assert.equal(limited('key', 602000), false, 'let in exactly on time');
  for (const start of [0, 137, 59999]) { const l = rateLimiter(); for (let i = 0; i < 9; i++) l('k', start + i * 777); const now = start + 8 * 777, s = l.retryAfter('k', now); assert.equal(l('k', now + s * 1000), false, 'the promised second always works'); }
  const hammer = rateLimiter(); let let_in = 0; for (let t = 0; t < 3600000; t += 1000) if (!hammer('k', t)) let_in++; assert.equal(let_in, 5, 'a sender that never stops still gets five, ever');
});
test('rate limiting uses a rolling ten-minute window including blocked attempts', () => {
  const limited = rateLimiter();
  for (let i = 0; i < 5; i++) assert.equal(limited('key', i * 100000), false);
  assert.equal(limited('key', 500000), true);
  assert.equal(limited('key', 600001), true);
  assert.equal(limited('key', 1200002), false);
});
test('charge validation tolerates absent identity and flags unverified products without counting known unrelated products', () => {
  const charge = { id: 'ch_x', created: 1700000000, amount: 100, currency: 'aud', billing_details: { email: 5 } };
  const data = chargeData(charge, { STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' }, privacy(env));
  assert.equal(data.email, null); assert.equal(data.unverified, true); assert.equal(data.feePending, true);
  assert.equal(chargeData({ ...charge, metadata: { product_id: 'prod_other' } }, { STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' }, privacy(env)), null);
  assert.throws(() => chargeData({ ...charge, amount_refunded: 101 }, {}, privacy(env)));
  assert.throws(() => chargeData({ ...charge, balance_transaction: { fee: -1, net: 101 } }, {}, privacy(env)));
  assert.equal(chargeData({ ...charge, metadata: { product_id: 'prod_seat' } }, {}, privacy(env)).unverified, true);
});
test('pages escape creator content, hide unset scheduling and render real empty states', () => {
  const c = { display_name: '<script>alert(1)</script>', code: 'pat-abc' };
  const html = workshop(c, { NEXT_WORKSHOP: '2026-12-17T18:00:00+10:00 | Live workshop' });
  // The page no longer names the creator (16 Dec 2026), so the name must not be there at all. What it still prints is escaped.
  assert.doesNotMatch(html, /alert\(1\)/); assert.match(html, /value="pat-abc"/);
  const bad = '"><script>alert(2)</script>', nasty = workshop({ ...c, code: bad }, {}, null, { copy: { hero_title: bad, work_list: bad, form_text: bad, done_text: bad }, questions: [{ id: 1, name: bad, data_type: 'RADIO', options: [bad], required: true }] });
  assert.ok(nasty.split('&gt;&lt;script&gt;alert(2)').length >= 6, 'the code, the headline, the list, the question and its choice'); assert.doesNotMatch(nasty, /<script>alert/);
  assert.match(html, /Brisbane time/); assert.match(html, /Live workshop/);
  assert.doesNotMatch(workshop(null, {}), /<time|Shared by/);
  assert.doesNotMatch(workshop(null, { NEXT_WORKSHOP: 'bad' }), /<time/);
  const empty = { clicks: 0, registrations: 0, attended: 0, partners: 0, money: {} };
  assert.match(dashboard(c, { PUBLIC_URL: 'https://example.com' }, { current: empty, previous: empty, range: { range: '30' }, share: { slug: 'pat-abc', host: '', max: 20, canChangeSlug: false }, links: [{ label: 'Main link', campaign: '', ...empty }], platforms: [], daily: [{ day: '2026-12-12', clicks: 0, registrations: 0 }], ledger: [], events: [] }), /No activity yet/);
});
test('external relays forward the supplied payload and fail softly without personal logs', async t => {
  const received = [], logs = [];
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const chunk of req) chunks.push(chunk);
    received.push(JSON.parse(Buffer.concat(chunks)));
    if (req.url === '/network-error') return req.socket.destroy();
    res.writeHead(req.url === '/failure' ? 503 : 200); res.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`, payload = { first_name: 'Example', email: 'example@example.test' };
  for (const route of ['/success', '/failure', '/network-error']) await assert.doesNotReject(relay({ MOBILE_AUTH_EMAIL_HOOK: base + route }, 'MOBILE_AUTH_EMAIL_HOOK', payload, 'apply', line => logs.push(line)));
  await relay({}, 'MOBILE_AUTH_EMAIL_HOOK', payload, 'apply', line => logs.push(line));
  assert.equal(received.length, 3); assert.deepEqual(received[0], payload);
  assert.deepEqual(logs, ['apply: relay HTTP 503', 'apply: relay failed', 'apply: MOBILE_AUTH_EMAIL_HOOK not set']);
});

test('Stripe product reads paginate line items and prefer them over PaymentIntent metadata', async t => {
  const { enrichCharge } = require('../backend/lib/stripe'), requests = [];
  t.mock.method(global, 'fetch', async (url, options) => {
    const u = new URL(url); requests.push(u); assert.equal(u.origin, 'https://api.stripe.com'); assert.equal(options.method, 'GET');
    if (u.pathname.includes('balance_transactions/')) return Response.json({ fee: 3, net: 97 });
    if (u.pathname.includes('payment_intents/')) return Response.json({ metadata: { product_id: 'prod_metadata' } });
    if (u.pathname === '/v1/checkout/sessions') return Response.json({ data: [{ id: 'cs_paginated' }] });
    if (!u.searchParams.has('starting_after')) return Response.json({ data: [{ id: 'li_first', price: { product: 'prod_other' } }], has_more: true });
    assert.equal(u.searchParams.get('starting_after'), 'li_first');
    return Response.json({ data: [{ id: 'li_second', price: { product: { id: 'prod_seat' } } }], has_more: false });
  });
  const charge = await enrichCharge({ id: 'ch_products', created: 1700000000, amount: 100, currency: 'aud', balance_transaction: 'txn_fees', payment_intent: 'pi_items' }, { STRIPE_SECRET_KEY: 'rk_test' }, () => {});
  assert.equal(requests.length, 5); assert.equal(charge.metadata.product_ids, 'prod_other,prod_seat');
  assert.equal(chargeData(charge, { STRIPE_SEAT_PRODUCT_IDS: 'prod_seat' }, privacy(env)).unverified, false);
});
