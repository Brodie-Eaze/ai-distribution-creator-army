const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { skip, setup } = require('./html-fixtures');
const T = require('../backend/lib/mail-templates');
const { layout } = require('../backend/lib/mail-layout');

// Affiliate part B, unit level: every email template, idempotent sends, onboarding reminders, the agreement lifecycle and ABN checks.
// Emails go to a fake transport. Nothing here can reach a real inbox.
const DASH = /[–—]/, SEAT = /\bseats?\b/i, PRICE = /\$\s?6,?997|699700|6,997/, HYPE = /\b(amazing|incredible|guaranteed?|passive income|get rich|quit your job)\b/i;
const day = 86400000;

test('every system email renders: subject, html, plain text, one button, no banned words, no leftover merge tags', () => {
  assert.equal(T.TEMPLATES.length, 37, '25 creator, 7 registrant, 5 owner');
  const keys = T.TEMPLATES.map(t => t.key);
  for (const k of ['creator.applied', 'creator.approved', 'creator.signin', 'creator.declined', 'creator.onboarding_1', 'creator.onboarding_2', 'creator.onboarding_3', 'creator.onboarded', 'creator.first_signup', 'creator.commission_created', 'creator.commission_payable', 'creator.commission_held', 'creator.commission_reversed', 'creator.paid', 'creator.agreement_updated', 'creator.agreement_ready', 'creator.workshop_changed', 'creator.link_paused', 'creator.inactive_30', 'creator.kit_ready',
    'registrant.confirmed', 'registrant.reminder_24h', 'registrant.reminder_1h', 'registrant.reminder_10m', 'registrant.time_changed', 'registrant.cancelled', 'registrant.replay',
    'owner.new_application', 'owner.commission_held', 'owner.link_health_failing', 'owner.creator_stuck', 'owner.zoom_registration_failed']) assert.ok(keys.includes(k), k);
  const subjects = { 'creator.applied': 'We got your application', 'creator.approved': "You're in. Here's how to start", 'creator.declined': 'About your Creator Army application', 'creator.onboarding_1': 'Two steps left before your link works',
    'creator.onboarding_2': 'Your link is ready when you are', 'creator.onboarding_3': 'Still want to post for us?', 'creator.onboarded': "You're all set", 'creator.first_signup': 'Someone signed up through your link', 'creator.commission_created': 'You earned a commission',
    'creator.commission_payable': 'Your commission is ready to be paid', 'creator.commission_held': "We're checking a commission", 'creator.commission_reversed': 'A commission has changed', 'creator.paid': "We've paid you",
    'creator.agreement_updated': "We've updated the creator agreement", 'creator.workshop_changed': 'The workshop time has changed', 'creator.link_paused': 'One of your links is paused', 'creator.inactive_30': 'New posts ready for you', 'creator.kit_ready': 'Your kit is ready',
    'registrant.reminder_1h': 'Starting in an hour', 'registrant.reminder_10m': "We're starting soon", 'registrant.replay': 'Missed it? Watch the replay' };
  const business = { name: 'Test Pty Ltd', abn: '51 824 753 556', address: '1 Test St, Brisbane QLD 4000' };
  for (const t of T.TEMPLATES) {
    const out = T.compose(t.key, T.sample(), { business, origin: 'https://app.example.com' }), all = out.subject + out.html + out.text;
    if (subjects[t.key]) assert.equal(out.subject, subjects[t.key], t.key);
    assert.doesNotMatch(all, DASH, t.key + ' dash'); assert.doesNotMatch(all, SEAT, t.key + ' seat'); assert.doesNotMatch(all, PRICE, t.key + ' price'); assert.doesNotMatch(all, HYPE, t.key + ' hype');
    assert.doesNotMatch(all.replace(/\{\{unsubscribe_url\}\}/g, ''), /\{\{|undefined|NaN|\[object/, t.key + ' leftover tag');
    assert.match(out.html, /^<!DOCTYPE html>/); assert.match(out.html, /<table role="presentation"/); assert.match(out.html, /color-scheme/); assert.match(out.html, /bgcolor="#000000"/);
    assert.match(out.html, /<img src="https:\/\/app\.example\.com\/brand\/apple-touch-icon\.png"/); assert.doesNotMatch(out.html.replace(/<!--[\s\S]*?-->/g, ''), /\.svg|<script|<style\b|class=/, t.key + ' email-safe html');
    assert.ok((out.html.match(/bgcolor="#ff3d77"/g) || []).length <= 1, 'one button at most');
    assert.ok(out.html.includes('Test Pty Ltd') && out.html.includes('ABN 51 824 753 556') && out.html.includes('1 Test St'), 'footer identity');
    assert.ok(out.text.split('\n').length > 3 && !/<[a-z]/i.test(out.text), 'plain text part has no markup');
    assert.equal(out.text.includes('Unsubscribe:'), !t.locked, t.key + ' unsubscribe only on optional emails');
    const links = [...out.html.matchAll(/href="([^"]+)"/g)].map(m => m[1]).filter(h => h !== '{{unsubscribe_url}}');
    for (const h of links) assert.match(h, /^https?:\/\/[^\s"]+$/, t.key + ' link ' + h);
  }
});
test('creator emails never state the price or call it a seat, even if the values try to', () => {
  for (const t of T.TEMPLATES.filter(t => t.key.startsWith('creator.'))) {
    const out = T.compose(t.key, { ...T.sample(), first_name: '{{evil}}', decline_reason: 'a {{b}} c' }, {});
    assert.doesNotMatch(out.html + out.text, /\{\{(?!unsubscribe_url)/, t.key + ' typed values cannot inject a merge tag');
    assert.doesNotMatch(out.html + out.text, PRICE);
  }
});
test('the layout escapes values and refuses unsafe links', () => {
  const out = layout({ subject: 'A <b>x</b>', blocks: [{ t: 'p', text: '<script>alert(1)</script>' }, { t: 'link', text: 'x', url: 'javascript:alert(1)' }], button: { label: 'Go', url: 'javascript:alert(1)' } });
  assert.doesNotMatch(out.html, /<script|javascript:/i); assert.match(out.html, /&lt;script&gt;/);
});
test('workshop sentences come from the computed values and drop out when there is no session', () => {
  const v = T.sample();
  assert.match(T.compose('creator.onboarding_2', v, {}).text, /Thursday 17 December at 4:00 pm \(PT\)/);
  assert.doesNotMatch(T.compose('creator.onboarding_2', { ...v, cv: {} }, {}).text, /next one runs/);
});

test('ABN check digits', () => {
  const { validAbn } = require('../backend/lib/onboarding');
  for (const ok of ['51824753556', '51 824 753 556', '53004085616']) assert.equal(validAbn(ok), true, ok);
  for (const bad of ['', '12345678901', '5182475355', '518247535567', 'abcdefghijk', '51824753557', null, undefined]) assert.equal(validAbn(bad), false, String(bad));
});

test('mail and onboarding on a real database', { skip }, async t => {
  const f = await setup(t), { pool, system, row, setting } = f, p = system.privacy;
  const sent = []; system.mailSenders = { email: { send: async m => { sent.push(m); return {}; } } };
  const platform = require('../backend/lib/platform'), mail = require('../backend/lib/mail'), ob = require('../backend/lib/onboarding'), ag = require('../backend/lib/agreement');
  const logs = []; system.log = l => logs.push(l);
  const drain = () => platform.outbox.drain(system, system.mailSenders);
  const creator = async (email, first = 'Pat') => f.approve(email, email.split('@')[0], first);
  const age = (id, ms) => pool.query('UPDATE creators SET created_at=$2 WHERE id=$1', [id, new Date(Date.now() - ms)]);
  const biz = () => Promise.all(Object.entries({ legal_entity_name: 'Test Pty Ltd', business_abn: '51824753556', business_address: '1 Test St, Brisbane QLD 4000', business_contact_email: 'legal@example.test', business_name: 'Test Pty Ltd' }).map(([k, v]) => setting(k, v)));
  const accept = (c, version, extra = {}) => ag.accept(system, c, { version, typedName: 'Pat Creator', consents: { read: true, age: true, disclosure: true, claims: true }, ip: 'h'.repeat(64), ua: 'test', surface: 'portal', ...extra });
  const msgs = async like => (await pool.query('SELECT * FROM messages WHERE idempotency_key LIKE $1 ORDER BY id', [like])).rows;

  await t.test('agreement: nothing to accept before publishing, and publishing needs real business details', async () => {
    const c = await creator('a1@example.test');
    assert.equal((await ag.standing(pool, c.id)).published, false);
    await assert.rejects(() => accept(c, '2026-01-01'), e => e.status === 409);
    await assert.rejects(() => ag.publish(system, { by: 'owner', summary: '' }), e => e.status === 409 && /Legal entity name/.test(e.publicMessage), 'no invented identity');
    await biz();
    const bare = ag.fill(ag.template(), {});
    assert.ok(bare.unfilled.includes('business.legal_name'), 'unset placeholders stay visible');
  });

  let v1, c1;
  await t.test('agreement: publish version 1, accept honestly, idempotently, with hash and device evidence', async () => {
    c1 = await creator('a2@example.test');
    const r = await ag.publish(system, { by: 'owner', summary: '' });
    v1 = r.version; assert.match(v1, /^\d{4}-\d{2}-\d{2}$/); assert.equal(r.first, true);
    const ver = await row('SELECT * FROM agreement_versions WHERE version=$1', [v1]);
    assert.equal(ver.body_sha256, crypto.createHash('sha256').update(ver.body).digest('hex'));
    assert.equal(ver.body.includes('{{'), false); assert.doesNotMatch(ver.body, /\d%/, 'never the rate'); assert.match(ver.body, /14 days/); assert.match(ver.body, /\$50\.00|A\$50\.00/); assert.match(ver.body, /Queensland, Australia/);
    for (const consents of [{}, { read: true }, { read: true, age: true, disclosure: true }, { read: true, age: true, disclosure: true, claims: 'yes' }])
      await assert.rejects(() => accept(c1, v1, { consents }), e => e.status === 400, JSON.stringify(consents));
    for (const typedName of ['', 'Pat', '  ', '1 2', 'x'.repeat(120) + ' y', null]) await assert.rejects(() => accept(c1, v1, { typedName }), e => e.status === 400, String(typedName));
    await assert.rejects(() => accept(c1, '2000-01-01'), e => e.status === 409, 'a stale version');
    assert.equal((await ag.standing(pool, c1.id)).ok, false);
    const a = await accept(c1, v1), again = await accept(c1, v1);
    assert.equal(a.first, true); assert.equal(again.first, false);
    const rec = await row('SELECT * FROM agreement_acceptances WHERE creator_id=$1', [c1.id]);
    assert.equal(rec.body_sha256, ver.body_sha256); assert.equal(rec.surface, 'portal'); assert.equal(p.decrypt(rec.typed_name_enc, 'agreement_acceptances.typed_name'), 'Pat Creator');
    assert.equal((await ag.standing(pool, c1.id)).ok, true);
    assert.equal((await row('SELECT agreement_version FROM creators WHERE id=$1', [c1.id])).agreement_version, v1, 'older code still reads the latest');
    await assert.rejects(() => pool.query('UPDATE agreement_acceptances SET ua=$1', ['x']), /append-only/);
    await assert.rejects(() => pool.query('DELETE FROM agreement_acceptances'), /append-only/);
  });

  await t.test('agreement: a plain version asks for nothing, a material one is announced once and must be re-accepted by its effective date', async () => {
    const c2 = await creator('a3@example.test');
    await ag.saveDraft(pool, ag.template().replace('Keep non-public information', 'Keep all non-public information'), 'owner');
    await assert.rejects(() => ag.publish(system, { by: 'owner', summary: '' }), e => e.status === 400, 'a change summary is required after the first version');
    const plain = await ag.publish(system, { by: 'owner', summary: 'Confidentiality wording.', material: false });
    assert.match(plain.version, /^\d{4}-\d{2}-\d{2}\.1$/); assert.equal(plain.material, false);
    assert.equal((await ag.standing(pool, c1.id)).ok, true, 'version 1 still stands');
    assert.equal((await msgs(`creator.agreement_updated:${plain.version}:%`)).length, 3, 'every active creator is told');
    await mail.agreementUpdated(system, plain.version);
    assert.equal((await msgs(`creator.agreement_updated:${plain.version}:%`)).length, 3, 'announcing again sends nothing new');
    const note = (await msgs(`creator.agreement_updated:${plain.version}:${c1.id}`))[0], body = JSON.parse(p.decrypt(note.payload_enc, 'messages.payload_enc'));
    assert.match(body.body, /Confidentiality wording/); assert.match(body.body, /do not need to do anything/i);
    await ag.saveDraft(pool, ag.template().replace('Keep non-public information', 'Keep all non-public information about us'), 'owner');
    await assert.rejects(() => ag.publish(system, { by: 'owner', summary: 'Bigger.', material: true, effectiveAt: new Date(Date.now() + 5 * day) }), e => e.status === 400, 'under the notice period');
    const mat = await ag.publish(system, { by: 'owner', summary: 'Bigger change.', material: true, effectiveAt: new Date(Date.now() + 31 * day) });
    assert.equal(mat.material, true);
    const mailBody = JSON.parse(p.decrypt((await msgs(`creator.agreement_updated:${mat.version}:${c1.id}`))[0].payload_enc, 'messages.payload_enc'));
    assert.match(mailBody.body, /Your links keep working until/);
    let s = await ag.standing(pool, c1.id);
    assert.equal(s.ok, true, 'links keep crediting until the effective date'); assert.ok(s.pending); assert.equal(s.onCurrent, false);
    // Time passes: the effective date arrives. History is append only, so the date is moved with the trigger off for this one check.
    await pool.query('ALTER TABLE agreement_versions DISABLE TRIGGER agreement_versions_append_only');
    await pool.query("UPDATE agreement_versions SET effective_at=now()-interval '1 minute' WHERE version=$1", [mat.version]);
    await pool.query('ALTER TABLE agreement_versions ENABLE TRIGGER agreement_versions_append_only');
    assert.equal((await ag.standing(pool, c1.id)).ok, false, 'not accepted by the effective date: links stop crediting');
    assert.equal((await ag.standing(pool, c2.id)).ok, false);
    await accept(c1, mat.version);
    s = await ag.standing(pool, c1.id); assert.equal(s.ok, true); assert.equal(s.onCurrent, true);
    assert.equal((await pool.query('SELECT count(*)::int n FROM agreement_acceptances WHERE creator_id=$1', [c1.id])).rows[0].n, 2, 'both acceptances are kept');
    await assert.rejects(() => ag.publish(system, { by: 'owner', summary: 'Same text again.' }), e => e.status === 409, 'identical text');
  });

  await t.test('onboarding: steps in order, links locked until 1 and 2, completion once with one event and one email', async () => {
    const c = await creator('o1@example.test');
    // "Credit only onboarded creators" is on for this part: only then are links locked behind steps 1 and 2.
    await pool.query("INSERT INTO platform_settings(key,value) VALUES('links_require_onboarding','on') ON CONFLICT(key) DO UPDATE SET value='on'");
    let s = await ob.state(system, c.id);
    assert.deepEqual(s.items.map(i => i.key), ['agreement', 'rules', 'links', 'payout', 'password', 'profile', 'social', 'app']);
    assert.deepEqual(s.items.map(i => i.n), [1, 2, 3, 4, 5, 6, 7, 8]); assert.equal(s.done_count, 0); assert.equal(s.label, '0 of 8');
    assert.match(s.items.find(i => i.key === 'links').locked, /Finish steps 1 and 2/);
    await ob.copiedLink(system, c);
    assert.equal((await ob.state(system, c.id)).items.find(i => i.key === 'links').done, false, 'a copy before steps 1 and 2 does not count');
    assert.equal((await ob.state(system, c.id)).items.find(i => i.key === 'links').badge, 'Locked');
    await pool.query("DELETE FROM platform_settings WHERE key='links_require_onboarding'");
    s = await ob.state(system, c.id);
    assert.equal(s.items.find(i => i.key === 'links').locked, '', 'with the switch off nothing is locked');
    assert.equal(s.items.find(i => i.key === 'links').done, true, 'and the copy already made counts');
    await accept(c, (await ag.latest(pool)).version); await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [c.id]);
    s = await ob.state(system, c.id); assert.equal(s.items.find(i => i.key === 'links').done, true); assert.equal(s.next.key, 'payout');
    await assert.rejects(() => ob.saveTax(system, c, { tax_residency: 'AU', abn: '12345678901', gst_registered: 'no' }), e => e.status === 400);
    await assert.rejects(() => ob.saveTax(system, c, { tax_residency: 'AU' }), e => e.status === 400);
    await assert.rejects(() => ob.saveTax(system, c, { tax_residency: 'moon' }), e => e.status === 400);
    await ob.saveTax(system, c, { tax_residency: 'AU', abn: '51 824 753 556', gst_registered: 'no' });
    assert.equal((await ob.refresh(system, c.id)).complete, false, 'payout details still open');
    await pool.query("UPDATE creators SET payout_details_enc='x' WHERE id=$1", [c.id]);
    await Promise.all([ob.refresh(system, c.id), ob.refresh(system, c.id), ob.refresh(system, c.id)]);
    await ob.refresh(system, c.id);
    assert.ok((await row('SELECT onboarding_completed_at FROM creators WHERE id=$1', [c.id])).onboarding_completed_at);
    assert.deepEqual({ ...await row('SELECT onboarding_token_hash,onboarding_expires_at FROM creators WHERE id=$1', [c.id]) }, { onboarding_token_hash: null, onboarding_expires_at: null }, 'finishing setup retires the welcome link');
    assert.equal((await msgs(`onb:${c.id}:done`)).length, 1); assert.equal((await pool.query("SELECT count(*)::int n FROM events WHERE type='creator.onboarded' AND creator_id=$1", [c.id])).rows[0].n, 1);
    assert.equal((await ob.state(system, c.id)).label, 'Done');
    assert.equal((await row('SELECT abn_last3,tax_residency FROM creators WHERE id=$1', [c.id])).abn_last3, '556');
  });

  await t.test('onboarding state without a published agreement: step 1 is not available, nothing is locked, the strip asks for something doable', () => {
    const row = { agreement_published: false, links_gated: false, agreement_ok: false, quiz_passed_at: null, checklist: {}, has_payout: false, tax_details_at: null };
    const s = ob.evaluate(row), step = k => s.items.find(i => i.key === k);
    assert.equal(step('agreement').status, 'unavailable'); assert.equal(step('agreement').badge, 'Not available yet'); assert.equal(step('agreement').available, false);
    assert.equal(step('links').locked, ''); assert.equal(step('links').badge, 'Required', 'Copy your link is not Locked while the switch is off');
    assert.equal(step('rules').badge, 'Required');
    assert.ok(s.required_open.includes('agreement') && !s.complete, 'the creator is not onboarded without it');
    assert.ok(!s.actionable_required.includes('agreement'));
    assert.equal(s.next.key, 'rules', 'the next step skips the agreement');
    assert.equal(ob.nudge(s, false).key, 'rules'); assert.match(ob.nudge(s, false).text, /Pass the rules check/);
    assert.equal(ob.nudge(s, true).key, 'payout', 'money waiting comes first');
    assert.equal(ob.nudge(s, true, false).key, 'payout'); assert.equal(ob.nudge(s, false, false), null, 'Earnings only ever shows the payout line');
    assert.notEqual(ob.label({ ...row, reminder3_sent: true }), 'Stuck: agreement', 'the console never calls a creator stuck on a step they cannot do');
    assert.equal(ob.label({ ...row, reminder3_sent: true }), 'Stuck: rules check');
    const live = ob.evaluate({ ...row, agreement_published: true });
    assert.equal(live.items.find(i => i.key === 'agreement').badge, 'Required'); assert.equal(live.next.key, 'agreement');
    const gated = ob.evaluate({ ...row, links_gated: true }), links = gated.items.find(i => i.key === 'links');
    assert.equal(links.badge, 'Locked'); assert.match(links.locked, /Finish steps 1 and 2/);
    const allDone = ob.evaluate({ ...row, agreement_published: true, agreement_ok: true, quiz_passed_at: new Date(), checklist: { link_copied: true }, has_payout: true, tax_details_at: new Date() });
    assert.equal(ob.nudge(allDone, false), null, 'complete: no strip');
    assert.equal(ob.nudge(allDone, true), null, 'payout is done, so no commission line either');
  });

  await t.test('reminders: 48 hours, 5 days, 10 days, once each, and none when the steps are done', async () => {
    const early = await creator('r0@example.test'), c = await creator('r1@example.test'), done = await creator('r2@example.test'), partial = await creator('r3@example.test');
    const cur = (await ag.latest(pool)).version;
    for (const x of [done, partial]) { await accept(x, cur); await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [x.id]); }
    await ob.copiedLink(system, done); await ob.copiedLink(system, partial);
    for (const x of [early, c, done, partial]) await age(x.id, 47 * 3600000);
    await mail.reminders(system); assert.equal((await msgs('onb:%:_')).length, 0, 'nothing before 48 hours');
    for (const x of [c, done, partial]) await age(x.id, 49 * 3600000);
    await pool.query("UPDATE creators SET payout_details_enc='x', tax_details_at=now() WHERE id=ANY($1)", [[done.id]]);
    await ob.refresh(system, done.id);
    await mail.reminders(system); await mail.reminders(system);
    assert.equal((await msgs(`onb:${c.id}:1`)).length, 1, 'reminder 1 once'); assert.equal((await msgs(`onb:${done.id}:%`)).length, 1, 'completed creator only gets the all set email');
    assert.equal((await msgs(`onb:${partial.id}:1`)).length, 0, 'steps 1 and 2 are done, so no reminder 1');
    const m1 = (await msgs(`onb:${c.id}:1`))[0], body1 = JSON.parse(p.decrypt(m1.payload_enc, 'messages.payload_enc'));
    assert.equal(body1.subject, 'Two steps left before your link works'); assert.equal(m1.marketing, true); assert.match(body1.html, /Accept the creator agreement/); assert.match(body1.html, /unsubscribe_url/);
    await age(c.id, 6 * day); await age(partial.id, 6 * day); await mail.reminders(system);
    assert.equal((await msgs(`onb:${c.id}:2`)).length, 1); assert.equal((await msgs(`onb:${partial.id}:2`)).length, 0, 'step 3 is done for this one');
    await age(c.id, 11 * day); await mail.reminders(system); await mail.reminders(system);
    assert.equal((await msgs(`onb:${c.id}:3`)).length, 1);
    await age(c.id, 40 * day); await mail.reminders(system); await mail.reminders(system);
    assert.deepEqual((await msgs(`onb:${c.id}:%`)).map(m => m.idempotency_key), [`onb:${c.id}:1`, `onb:${c.id}:2`, `onb:${c.id}:3`], 'no reminder after the third');
    const old = await creator('r-old@example.test'); await age(old.id, 30 * day); await mail.reminders(system);
    assert.equal((await msgs(`onb:${old.id}:%`)).length, 0, 'creators approved before the flow existed get no backlog of reminders');
    assert.equal((await ob.state(system, c.id)).label, 'Stuck: agreement', 'shows in Stuck in setup');
    assert.ok((await ob.needsAttention(pool)).stuck.some(s => s.id === String(c.id)));
    assert.ok(logs.some(l => /owner alert owner\.creator_stuck not sent, no owner email/.test(l)), 'the owner alert is logged, not silently lost');
    assert.equal(logs.filter(l => /@|Pat/.test(l)).length, 0, 'no personal data in logs');
    // Steps done after the reminder was queued but before it went: it is cancelled, not sent.
    const late = await creator('r4@example.test'); await age(late.id, 49 * 3600000); await mail.reminders(system);
    assert.equal((await msgs(`onb:${late.id}:1`))[0].status, 'queued');
    await accept(late, cur); await pool.query('UPDATE creators SET quiz_passed_at=now() WHERE id=$1', [late.id]); await ob.refresh(system, late.id);
    assert.equal((await msgs(`onb:${late.id}:1`))[0].status, 'cancelled', 'finishing cancels the queued reminder');
  });

  await t.test('review 15 Dec 2: "commission payable, no payout details" reads each line\'s payable date, not a fixed 14 days', async () => {
    const c = await creator('hold7@example.test'), later = await creator('hold30@example.test');
    const sale = async (who, daysAgo, holdDays) => {
      const pay = (await pool.query("INSERT INTO payments(stripe_charge_id,email_hmac,gross,fee,net,currency,ts,status) VALUES($1,'h',10000,300,9700,'aud',$2,'seat') RETURNING id", ['ch_hold_' + who.id, new Date(Date.now() - daysAgo * day)])).rows[0];
      await pool.query('INSERT INTO commissions(payment_id,creator_id,amount,ts,rate_bp,payable_at) VALUES($1,$2,485,$3,500,$4)', [pay.id, who.id, new Date(Date.now() - daysAgo * day), new Date(Date.now() - (daysAgo - holdDays) * day)]);
    };
    await sale(c, 8, 7); await sale(later, 20, 30); // payable since yesterday; still on a 30 day hold although 20 days old
    const flagged = (await ob.needsAttention(pool)).no_payout;
    assert.ok(flagged.includes(String(c.id)), 'past a 7 day hold'); assert.ok(!flagged.includes(String(later.id)), 'inside a 30 day hold');
    await mail.reminders(system);
    assert.equal((await msgs(`onb:${c.id}:payout`)).length, 1); assert.equal((await msgs(`onb:${later.id}:payout`)).length, 0);
  });

  await t.test('outbox: account emails reach an unsubscribed creator, reminders do not; html and text both go to the transport', async () => {
    const c = await creator('u1@example.test'); sent.length = 0;
    await platform.outbox.optOut(system, { channel: 'email', to: 'u1@example.test', reason: 'unsubscribed' });
    await age(c.id, 49 * 3600000);
    await mail.reminders(system);
    await mail.sendCreator(system, pool, c.id, 'creator.commission_created', { amount_cents: 34389, payable_date: '28 Dec 2026' }, `t:commission:${c.id}`);
    await mail.sendCreator(system, pool, c.id, 'creator.commission_created', { amount_cents: 34389, payable_date: '28 Dec 2026' }, `t:commission:${c.id}`);
    await drain();
    const mine = sent.filter(m => m.to === 'u1@example.test');
    assert.equal(mine.length, 1, 'only the account email'); assert.equal(mine[0].subject, 'You earned a commission');
    assert.ok(mine[0].html.startsWith('<!DOCTYPE html>')); assert.ok(mine[0].body.includes('A$343.89')); assert.doesNotMatch(mine[0].html + mine[0].body, /payable on 28 Dec 2026 once the 14 day hold ends[\s\S]*rate/i);
    assert.equal((await row("SELECT status FROM messages WHERE idempotency_key=$1", [`onb:${c.id}:1`])).status, 'suppressed');
    // Email not connected: a reminder waits, then expires before the next one is due, so connecting never sends a pile. Finishing setup stops it.
    const off = { email: { log: true, send: async () => { throw new Error('held, never logged'); } } }, w = await creator('u3@example.test'); await age(w.id, 49 * 3600000); await mail.reminders(system); await platform.outbox.drain(system, off);
    const held = () => row("SELECT status,last_error FROM messages WHERE idempotency_key=$1", [`onb:${w.id}:1`]); assert.equal((await held()).status, 'queued');
    const late = []; await platform.outbox.drain(system, { email: { send: async m => { late.push(m); return {}; } } }, new Date(Date.now() + 49 * 3600000)); assert.deepEqual(await held(), { status: 'failed', last_error: 'Stale, not sent' }); assert.ok(!late.some(m => m.to === 'u3@example.test'));
    await pool.query("UPDATE messages SET status='queued' WHERE idempotency_key=$1", [`onb:${w.id}:1`]); await mail.onboarded(system, pool, w.id); assert.equal((await held()).status, 'cancelled');
    // A reminder to someone who has not opted out carries a working unsubscribe link.
    const d = await creator('u2@example.test'); await age(d.id, 49 * 3600000); await mail.reminders(system); await drain();
    const rem = sent.find(m => m.to === 'u2@example.test');
    assert.ok(rem && /https:\/\/app\.example\.test\/u\/[\w.-]+/.test(rem.html) && /Unsubscribe: https:\/\/app\.example\.test\/u\//.test(rem.body));
  });

  await t.test('idempotent sends: the same key queues one message however many times it is called, including in parallel', async () => {
    const c = await creator('i1@example.test');
    const results = await Promise.all(Array.from({ length: 5 }, () => mail.sendCreator(system, pool, c.id, 'creator.paid', { amount_cents: 100, paid_date: '1 Jan 2027' }, `paid:${c.id}:1`)));
    assert.equal(results.filter(Boolean).length, 1);
    assert.equal((await msgs(`paid:${c.id}:1`)).length, 1);
    await assert.rejects(() => mail.sendCreator(system, pool, c.id, 'creator.paid', {}, ''), e => e.status === 400, 'a key is required');
  });

  await t.test('test send: only to the owner address, nothing in demo mode, one per minute, unknown template refused', async () => {
    await drain(); sent.length = 0;
    system.env.DEMO_MODE = '1'; assert.equal((await mail.sendTest(system, 'owner@example.test', 'creator.approved')).status, 'demo'); assert.equal(sent.length, 0); delete system.env.DEMO_MODE;
    await assert.rejects(() => mail.sendTest(system, '', 'creator.approved'), e => e.status === 400);
    await assert.rejects(() => mail.sendTest(system, 'owner@example.test', 'nope'), e => e.status === 404);
    const [a, b] = [await mail.sendTest(system, 'owner@example.test', 'creator.approved'), await mail.sendTest(system, 'owner@example.test', 'creator.approved')];
    assert.equal(a.status, 'sent'); assert.equal(b.status, 'duplicate'); assert.equal(sent.length, 1); assert.equal(sent[0].to, 'owner@example.test');
    for (const t of T.TEMPLATES) await mail.sendTest(system, 'owner@example.test', t.key);
    assert.ok(sent.every(m => m.to === 'owner@example.test'), 'every test went to the owner and nobody else');
    assert.equal(sent.length, 1 + T.TEMPLATES.length - 1, 'one per template, the duplicate not repeated');
  });
});
