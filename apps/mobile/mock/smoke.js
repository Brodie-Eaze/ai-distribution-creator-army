// End to end check of the mock API: node mock/smoke.js. Exits non-zero on any failure.
const { server, BASE } = require('./server.js');
server.listen(0, async () => {
  const url = `http://127.0.0.1:${server.address().port}${BASE}`;
  let tok = '';
  const call = async (m, p, b, h = {}) => {
    const r = await fetch(url + p, { method: m, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: 'Bearer ' + tok } : {}), ...h }, body: b ? JSON.stringify(b) : undefined });
    const t = await r.text();
    return [r.status, t ? (r.headers.get('content-type').includes('json') ? JSON.parse(t) : t) : null];
  };
  const ok = (cond, msg) => { if (!cond) { console.log('FAIL', msg); process.exitCode = 1; } else console.log('ok', msg); };
  for (const [provider, field] of [['apple', 'identity_token'], ['google', 'id_token']]) {
    const path = '/auth/' + provider;
    const [status, session] = await call('POST', path, { [field]: 'mock' });
    ok(status === 200 && session.session_token.length === 43 && session.creator.id && session.expires_at, provider + ' session');
    ok((await call('GET', '/me', undefined, { Authorization: 'Bearer ' + session.session_token }))[1].id === session.creator.id, provider + ' authorized');
    const [missing, error] = await call('POST', path, { [field]: 'unknown' });
    ok(missing === 404 && error.error.code === 'not_a_creator', provider + ' unknown creator');
    ok((await call('POST', path, { [field]: ' ' }))[0] === 400, provider + ' empty token');
  }
  ok((await call('GET', '/me'))[0] === 401, 'no token 401');
  ok((await call('GET', '/auth/agreement'))[1].text_markdown.includes('Creator agreement'), 'public agreement');
  ok((await call('POST', '/auth/magic-link', { email: 'sam@example.com' }))[0] === 202, 'magic link 202');
  let [s, r] = await call('POST', '/auth/exchange', { email: 'sam@example.com', code: '000000' });
  ok(s === 400, 'bad code 400');
  [s, r] = await call('POST', '/auth/exchange', { email: 'sam@example.com', code: '246810' });
  tok = r.session_token; ok(s === 200 && tok.length === 43, 'exchange');
  for (const p of ['/me', '/home', '/links', '/content/kit', '/content/mine', '/content/drop', '/content/hooks', '/content/offer', '/content/disclosure', '/lessons', '/campaigns?sort=rate', '/campaigns/3', '/posts?status=pending', '/accounts', '/results?range=30', '/results?range=all', '/leaderboard', '/earnings?range=30', '/notifications', '/notification-preferences', '/account/delete', '/onboarding/agreement', '/onboarding/rules'])
    { [s] = await call('GET', p); ok(s === 200, 'GET ' + p); }
  [s, r] = await call('GET', '/ledger.csv'); ok(s === 200 && r.startsWith('"date"'), 'csv');
  [s, r] = await call('POST', '/campaigns/detect', { url: 'https://www.tiktok.com/@samk.creates/video/999' });
  ok(s === 200 && r.platform === 'tiktok' && r.submittable.length === 1, 'detect');
  const acct = r.submittable[0].accounts[0].id;
  [s, r] = await call('POST', '/campaigns/3/submit', { account_id: acct, url: 'https://www.tiktok.com/@samk.creates/video/999', posted_at: new Date().toISOString(), confirm: true }, { 'Idempotency-Key': 'k1' });
  ok(s === 201, 'submit'); const first = r.post_id;
  [s, r] = await call('POST', '/campaigns/3/submit', { account_id: acct, url: 'https://www.tiktok.com/@samk.creates/video/999', confirm: true }, { 'Idempotency-Key': 'k1' });
  ok(s === 201 && r.post_id === first, 'idempotent replay');
  [s, r] = await call('POST', '/campaigns/3/submit', { account_id: acct, url: 'https://www.tiktok.com/@samk.creates/video/999', confirm: true }, { 'Idempotency-Key': 'k2' });
  ok(s === 409 && r.error.message === 'This post has already been submitted.', 'duplicate 409');
  [s, r] = await call('GET', '/earnings'); ok(r.can_request, 'can request');
  const sale = r.seat_sales.find(line => line.state.startsWith('Pending'));
  ok(sale.partner_ref && Date.parse(sale.available_on) - Date.parse(sale.date) === 14 * 86400000, 'sale reference and 14 day hold');
  ok(r.seat_sales.some(line => line.state === 'Paid'), 'settled commission is paid');
  [s, r] = await call('POST', '/content/kit/21/posted', { platform: 'instagram' });
  ok(s === 200 && r.posted_count === 1, 'mark as posted');
  [s, r] = await call('GET', '/content/kit');
  ok(r.items.some(item => item.posted_count) && r.items.some(item => item.image_url), 'posted count and feed media');
  const up = new FormData(); up.set('media', new Blob(['pretend photo'], { type: 'image/png' }), 'a.png');
  const sentUp = await fetch(url + '/plan/media', { method: 'POST', headers: { Authorization: 'Bearer ' + tok }, body: up }), media = [(await sentUp.json()).name];
  ok(sentUp.status === 200 && /^[a-f0-9]{40}\.png$/.test(media[0]), 'plan file goes up');
  [s, r] = await call('POST', '/plan/send', { item: '1', media, caption: 'Hello' }); ok(s === 200 && r.id === '1', 'plan draft sent');
  [s, r] = await call('GET', '/plan/1'); ok(r.state === 'review' && r.files[0].name === media[0], 'plan piece in review');
  [s, r] = await call('POST', '/payouts/request', {}, { 'Idempotency-Key': 'p1' }); ok(s === 201, 'payout request');
  [s, r] = await call('POST', '/payouts/request', {}, { 'Idempotency-Key': 'p2' }); ok(s === 409, 'second payout 409: ' + r.error.message);
  [s, r] = await call('PUT', '/payout-details', { step_up_code: '135790', account_name: 'A', bsb: '062-000', account_number: '12345678' }); ok(s === 409, 'details blocked while open');
  [s, r] = await call('PUT', '/notification-preferences', { show_amounts: true, topics: { drop: false, security: false } });
  ok(r.show_amounts && !r.topics.find((t) => t.key === 'drop').enabled && r.topics.find((t) => t.key === 'security').enabled, 'prefs');
  [s, r] = await call('POST', '/notifications/read', { all: true }); ok(r.unread === 0, 'read all');
  [s, r] = await call('POST', '/devices', { platform: 'ios', push_token: 'ExponentPushToken[x]', provider: 'expo' }); ok(s === 201, 'device');
  [s, r] = await call('GET', '/posts/campaign/999999'); ok(s === 404, '404 other id');
  // fresh creator
  [s, r] = await call('POST', '/auth/exchange', { email: 'new@example.com', code: '246810' }); tok = r.session_token;
  [s, r] = await call('GET', '/me'); ok(!r.main_link, 'no link before rules pass');
  [s, r] = await call('GET', '/links'); ok(s === 422 && r.error.code === 'locked', 'links locked');
  [s, r] = await call('GET', '/onboarding/agreement');
  ok((await call('POST', '/onboarding/agreement', { version: r.version, typed_name: 'Maya', consents: {} }))[0] === 400, 'agreement needs a full name and every box');
  [s, r] = await call('POST', '/onboarding/agreement', { version: r.version, typed_name: 'Maya Reid', consents: Object.fromEntries(r.consents.map((x) => [x.key, true])) }); ok(s === 200 && r.accepted && r.accepted_at, 'agreement');
  const answers = { q0: 'yes', q1: 'no', q2: 'yes', q3: 'no', q4: 'no', q5: 'yes', q6: 'no', q7: 'yes', q8: 'no', q9: 'yes' };
  [s, r] = await call('POST', '/onboarding/rules', { answers }); ok(r.passed && r.score === 10, 'quiz pass');
  [s] = await call('POST', '/links', { label: 'Instagram', source: 'instagram' }); ok(s === 404, 'creators cannot make links');
  [s, r] = await call('POST', '/account/delete', { confirm: 'DELETE', step_up_code: '135790' }, { 'Idempotency-Key': 'd1' }); ok(s === 202, 'delete');
  [s] = await call('GET', '/me'); ok(s === 401, 'deleted session revoked');
  server.close(); process.exit();
});
