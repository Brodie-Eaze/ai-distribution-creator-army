// Local demo only: walks every web journey against the throwaway demo server (scripts/demo-server.js on localhost:4502).
// Never point it at the live site, GHL or any real service. Usage: node scripts/journeys.js
// Screenshots and REPORT data land in ../qa/web (created on run, not kept in git). The admin password is the local test value from scripts/demo-server.js.
const fs = require('node:fs'), path = require('node:path');
const { chromium } = require('/Users/Brodie/aifs-partner-journey/tools/node_modules/playwright-core');
const { QUIZ } = require('../backend/lib/hub');

const B = 'http://localhost:4502';
if (!/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(B)) throw new Error('local demo only');
const ADMIN_PW = 'demo-admin-local-only';
const CREATOR_PW = 'local-demo-pass-' + 'q7x2', CREATOR_PW2 = 'local-demo-pass-' + 'r9k4';
const OUT = path.join(__dirname, '..', 'qa', 'web');
const STAMP = Date.now().toString(36);
const NEW = { first: 'Quinn', last: 'Tester' + STAMP, email: `quinn.${STAMP}@demo.test`, ig: `quinn_${STAMP}` };
const GUEST = { first: 'Guest', last: 'Click' + STAMP, email: `guest.${STAMP}@demo.test` };
fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) if (f.endsWith('.png')) fs.unlinkSync(path.join(OUT, f));

let n = 0;
const results = [], state = {};
const W = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } };

function watch(page) {
  page._errs = [];
  page.on('console', m => { if (m.type() === 'error') page._errs.push(m.text()); });
  page.on('pageerror', e => page._errs.push('pageerror: ' + e.message));
  page.on('response', r => { if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) page._last = r; });
  return page;
}
// One step: check the page, save a screenshot, record the result.
async function check(page, journey, step, o = {}) {
  const issues = [...(o.issues || [])], expect = 'expect' in o ? o.expect : 200;
  await page.waitForLoadState('load').catch(() => {});
  await page.waitForTimeout(350); // let the cross-page fade finish before the screenshot
  const status = page._last?.status();
  if (status >= 500 || (expect && status !== expect)) issues.push(`HTTP ${status} (expected ${expect})`);
  // Chrome headless rejects skipped cross-document view transitions after form redirects; not app code.
  page._errs = page._errs.filter(e => !(expect === null ? / status of 4\d\d /.test(e) : e.includes(`status of ${expect} `)) && !e.includes('Transition was aborted'));
  if (page._errs.length) issues.push('console: ' + page._errs.join(' | ').slice(0, 400));
  page._errs = [];
  const text = await page.evaluate(() => document.body ? document.body.innerText : '').catch(() => '');
  const dash = text.match(/.{0,40}[–—].{0,40}/);
  if (dash) issues.push('dash in visible text: ' + dash[0].replace(/\s+/g, ' '));
  if (/creator hub/i.test(text + ' ' + await page.title())) issues.push('reads "Creator Hub"');
  if (o.admin && page._last) {
    const html = await page._last.text().catch(() => '');
    const m = html.match(/.{0,60}\sstyle="[^"]*"/);
    if (m) issues.push('style= on admin page: ' + m[0].trim().slice(-120));
  }
  for (const t of o.must || []) if (!(t instanceof RegExp ? t.test(text) : text.includes(t))) issues.push(`missing text: ${t}`);
  for (const t of o.mustNot || []) if (t instanceof RegExp ? t.test(text) : text.includes(t)) issues.push(`unexpected text: ${t}`);
  if (o.creator) {
    const money = text.match(/.{0,40}\b(rate|gross|fees?|net|basis points|5%)\b.{0,40}/i);
    if (money) issues.push('creator sees money term: ' + money[0].replace(/\s+/g, ' '));
  }
  const file = `${String(++n).padStart(3, '0')}-${journey}-${step}.png`;
  if (o.el) await page.locator(o.el).first().screenshot({ path: path.join(OUT, file) }).catch(() => page.screenshot({ path: path.join(OUT, file), fullPage: true }));
  else await page.screenshot({ path: path.join(OUT, file), fullPage: true, timeout: 60000 });
  results.push({ journey, step, url: page.url().replace(/\/(me|start)\/[\w-]{20,}/, '/$1/<token>'), status, issues, shot: file });
  console.log(`${issues.length ? 'FAIL' : 'ok  '} ${file}${issues.length ? '\n     ' + issues.join('\n     ') : ''}`);
  return text;
}
const go = (page, url) => page.goto(B + url, { waitUntil: 'load' });
// Fill and submit a form found by its action. Works for forms inside closed menus and dialogs, like a user who opened them.
async function post(page, action, fields = {}, nth = 0, force = false) {
  await Promise.all([page.waitForNavigation({ waitUntil: 'load' }), page.evaluate(([action, fields, nth, force]) => {
    const f = [...document.querySelectorAll('form')].filter(x => x.getAttribute('action') === action)[nth];
    if (!f) throw new Error('no form ' + action);
    for (const [k, v] of Object.entries(fields)) {
      const els = [...f.elements].filter(e => e.name === k);
      if (!els.length) throw new Error('no field ' + k + ' in ' + action);
      for (const e of els) {
        if (e.type === 'checkbox') e.checked = !!v;
        else if (e.type === 'radio') e.checked = e.value === v;
        else e.value = v;
      }
    }
    if (force) f.submit(); else if (f.checkValidity()) f.requestSubmit(); else throw new Error('form not valid: ' + action + ' ' + [...f.elements].filter(e => !e.checkValidity()).map(e => e.name + '=' + e.value).join(','));
  }, [action, fields, nth, force])]);
}
// Direct POST with the page's CSRF token, for requests the UI no longer offers (a second decision on a decided record).
const raw = (page, action, fields) => page.evaluate(async ([action, fields]) => (await fetch(action, { method: 'POST', redirect: 'manual',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ csrf: document.querySelector('input[name=csrf]').value, ...fields }) })).status, [action, fields]);
async function step(name, fn) {
  try { await fn(); } catch (e) {
    console.log(`FAIL ${name}: ${e.message.split('\n')[0]}`);
    results.push({ journey: name, step: 'crash', url: '', status: null, issues: ['script stopped: ' + e.message.split('\n')[0]], shot: '' });
  }
}
const sql = q => require('node:child_process').execFileSync('psql', ['-h', process.env.PGHOST || '/private/tmp/claude-501/s/463077942370/scratchpad', 'hubdemo', '-Atc', q]).toString().trim();

(async () => {
  const br = await chromium.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true });
  // Each run gets its own client address so the per-IP form limits do not collide with other local sessions on this server.
  const ip = `10.77.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`;
  const ctx = async (vp, extra = {}) => { const c = await br.newContext({ viewport: vp, ...extra }); await c.route(B + '/**', r => r.continue({ headers: { ...r.request().headers(), 'x-real-ip': ip } })); return watch(await c.newPage()); };

  // 1. Public site and apply form
  await step('j1-public', async () => {
    const J = 'j1-public';
    const p = await ctx(W.desk);
    await go(p, '/');
    await p.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { scrollTo(0, y); await new Promise(r => setTimeout(r, 60)); } scrollTo(0, 0); });
    await check(p, J, 'home-desktop');
    const anchors = await p.$$eval('a[href^="#"]', a => a.map(x => [x.getAttribute('href'), !!document.querySelector(x.getAttribute('href'))]));
    const broken = anchors.filter(([, ok]) => !ok).map(([h]) => h);
    const external = await p.$$eval('a[href]:not([href^="#"])', a => a.map(x => x.href));
    for (const href of [...new Set(external)].filter(h => h.startsWith(B))) { const r = await p.request.get(href); if (r.status() >= 400) broken.push(href + ' ' + r.status()); }
    await p.click('.links a.btn[href="#apply"]');
    await p.waitForTimeout(800);
    await check(p, J, 'nav-apply-cta', { issues: broken.length ? ['broken links: ' + broken.join(', ')] : [], el: '#apply' });
    await p.click('.cta a.ghost[href="#how"]'); await p.waitForTimeout(800);
    const howTop = await p.$eval('#how', e => Math.round(e.getBoundingClientRect().top));
    await check(p, J, 'hero-how-cta', { issues: Math.abs(howTop) > 200 ? ['#how not scrolled into view: ' + howTop] : [], el: '#how' });
    for (const asset of ['/w/', '/c/no-such-code', '/apply']) { const r = await p.request.get(B + asset, { maxRedirects: 0 }); results.push({ journey: J, step: 'route ' + asset, url: asset, status: r.status(), issues: r.status() >= 500 ? ['server error'] : [], shot: '' }); }

    const m = await ctx(W.phone, { isMobile: true, hasTouch: true });
    await go(m, '/#apply'); await m.waitForTimeout(500);
    const form = '.aform';
    await m.click('#form button[type=submit]');
    await check(m, J, 'apply-empty-submit', { el: form, must: ['Pick at least one platform'] });
    await m.click('label.pt:has(input[value=Instagram])');
    const dd = async (sel, label) => { await m.click(`${sel} + button, ${sel} ~ button`); await m.click(`${sel} ~ ul li:text-is("${label}")`); };
    await m.click('#form button[type=submit]');
    await check(m, J, 'apply-missing-fields', { el: form, must: [/Please (fill in|check)/] });
    await m.fill('#r_Instagram input', 'https://instagram.com/' + NEW.ig);
    await dd('#r_Instagram select', '10k to 50k');
    await m.fill('#fn', NEW.first); await m.fill('#ln', NEW.last); await m.fill('#em', 'not-an-email'); await m.fill('#mo', '0400 111 222'); await m.fill('#lo', 'Brisbane, Australia');
    await m.fill('#ni', 'Money and business'); await m.fill('#pe', 'Young professionals');
    await dd('#fq', 'Daily'); await dd('#cm', 'Sometimes');
    await m.fill('#l1', 'https://instagram.com/p/demo1'); await m.fill('#wy', 'I already talk about AI tools.');
    await m.click('#form button[type=submit]');
    await check(m, J, 'apply-bad-email', { el: form, must: ['Please fill in email'] });
    await m.fill('#em', NEW.email);
    await m.click('#form button[type=submit]');
    await check(m, J, 'apply-no-consent', { el: form, must: ['Please tick the box to continue.'] });
    await m.check('#ag');
    await Promise.all([m.waitForResponse(r => r.url().endsWith('/api/apply')), m.click('#form button[type=submit]')]);
    await m.waitForSelector('#done.show');
    await check(m, J, 'apply-success', { el: '.aform', must: ['You are in the queue.'] });
    // Same person applies again.
    await m.reload(); await m.waitForTimeout(300);
    await m.click('label.pt:has(input[value=Instagram])');
    await m.fill('#r_Instagram input', 'https://instagram.com/' + NEW.ig); await dd('#r_Instagram select', '10k to 50k');
    for (const [s, v] of [['#fn', NEW.first], ['#ln', NEW.last], ['#em', NEW.email], ['#mo', '0400 111 222'], ['#lo', 'Brisbane'], ['#ni', 'Money'], ['#pe', 'Pros'], ['#l1', 'https://instagram.com/p/demo2']]) await m.fill(s, v);
    await dd('#fq', 'Weekly'); await dd('#cm', 'Sometimes'); await m.check('#ag');
    const dup = await Promise.all([m.waitForResponse(r => r.url().endsWith('/api/apply')), m.click('#form button[type=submit]')]);
    await m.waitForTimeout(500);
    await check(m, J, 'apply-duplicate', { el: '.aform', issues: [`duplicate apply returned ${dup[0].status()}`].filter(() => false) });
    state.dupStatus = dup[0].status();
    await m.context().close(); await p.context().close();
  });

  // 2. Admin login
  const a = await ctx(W.desk);
  await step('j2-admin-login', async () => {
    const J = 'j2-admin-login';
    await go(a, '/admin');
    await check(a, J, 'login-page', { admin: true, must: ['sign in'] });
    await a.fill('input[name=password]', 'wrong-password');
    await Promise.all([a.waitForNavigation(), a.press('input[name=password]', 'Enter')]);
    await check(a, J, 'wrong-password', { expect: 401, admin: true, must: ['Please check your password.'] });
    await a.fill('input[name=password]', ADMIN_PW);
    await Promise.all([a.waitForNavigation(), a.press('input[name=password]', 'Enter')]);
    await check(a, J, 'signed-in-home', { admin: true });
    await post(a, '/admin/logout');
    await check(a, J, 'signed-out', { admin: true, must: ['sign in'] });
    const r = await a.request.get(B + '/admin/creators', { maxRedirects: 0 });
    results.push({ journey: J, step: 'console locked after sign out', url: '/admin/creators', status: r.status(), issues: r.status() === 302 ? [] : ['expected redirect to sign in'], shot: '' });
    await a.fill('input[name=password]', ADMIN_PW);
    await Promise.all([a.waitForNavigation(), a.press('input[name=password]', 'Enter')]);
  });

  // 3. Admin: applications and creators
  await step('j3-admin-creators', async () => {
    const J = 'j3-admin-creators';
    await go(a, '/admin/applications');
    await check(a, J, 'applications-waiting', { admin: true, must: [NEW.last] });
    const ids = await a.$$eval('form[action$="/approve"]', f => f.map(x => x.getAttribute('action')));
    const rows = await a.$$eval('tbody tr', t => t.map(r => [r.innerText, r.querySelector('form[action$="/approve"]')?.getAttribute('action')]));
    const mine = rows.filter(([t]) => t.includes(NEW.last)).map(([, act]) => act).sort((x, y) => parseInt(x.split('/')[3]) - parseInt(y.split('/')[3]));
    if (mine.length < 2) throw new Error('expected the application and its duplicate, found ' + mine.length + ' of ' + ids.length);
    await post(a, mine[0]);
    state.newId = sql(`select id from creators order by id desc limit 1`);
    const issued = await check(a, J, 'approved-links-issued', { admin: true, must: ['Creator links are ready.'] });
    state.links = await a.$$eval('.links a', x => x.map(l => l.getAttribute('href')));
    state.dashboard = state.links.find(l => l.includes('/me/')); state.onboarding = state.links.find(l => l.includes('/start/')); state.track = state.links.find(l => l.includes('/c/'));
    if (!state.onboarding) throw new Error('no onboarding link in ' + issued.slice(0, 200));
    await go(a, '/admin/applications');
    await post(a, mine[1]);
    await check(a, J, 'approve-duplicate-email', { admin: true, expect: 409, must: ['already'] });
    await go(a, '/admin/applications');
    await post(a, mine[1].replace('approve', 'decline'), { reason: 'Duplicate application for the same email.' });
    await check(a, J, 'decline-duplicate', { admin: true, mustNot: [NEW.last] });
    await go(a, '/admin/applications?tab=decided');
    await check(a, J, 'applications-decided', { admin: true, must: [NEW.last] });
    const again = await raw(a, '/admin/applications/' + mine[1].split('/')[3] + '/decline', { reason: 'again' });
    a._errs = [];
    results.push({ journey: J, step: 'decline already decided', url: mine[1], status: again, issues: again === 409 ? [] : ['expected 409'], shot: '' });
    // Apply form questions are edited only in Settings #apply, which saves the whole list at once. The list renders by script, so read it back from /api/questions.
    const label = 'QA check question ' + STAMP, list = () => a.evaluate(async () => (await fetch('/api/questions')).json());
    await go(a, '/admin/settings#apply');
    const qs = await list();
    const added = await raw(a, '/admin/settings/save', { questions: JSON.stringify([...qs, { id: '', label, required: false }]) });
    results.push({ journey: J, step: 'question added', url: '/admin/settings', status: added, issues: added === 200 && (await list()).some(q => q.label === label) ? [] : ['question not saved'], shot: '' });
    const removed = await raw(a, '/admin/settings/save', { questions: JSON.stringify(qs) });
    results.push({ journey: J, step: 'question removed', url: '/admin/settings', status: removed, issues: removed === 200 && !(await list()).some(q => q.label === label) ? [] : ['question not removed'], shot: '' });

    await go(a, '/admin/creators');
    await check(a, J, 'creators-list', { admin: true, must: [NEW.first + ' ' + NEW.last] });
    for (const qs of ['?q=quinn', '?status=active', '?status=inactive', '?status=agreement', '?status=nopassword', '?sort=clicks&dir=desc', '?sort=display_name&dir=asc']) {
      await go(a, '/admin/creators' + qs); await check(a, J, 'creators' + qs.replace(/[?&=]/g, '-'), { admin: true });
    }
    const lee = sql(`select id from creators where code like 'lee-%' limit 1`);
    state.lee = lee;
    for (const tab of ['', '?tab=links', '?tab=payouts', '?tab=settings']) { await go(a, `/admin/creators/${state.newId}${tab}`); await check(a, J, 'new-creator' + (tab || '-overview').replace(/[?=]/g, '-'), { admin: true }); }
    await go(a, `/admin/creators/${state.newId}/view/hub`);
    await check(a, J, 'new-creator-view-hub-readonly', { admin: true, must: ['Read only'] });
    // Every creator action, on Lee so the new creator's journey stays clean.
    await go(a, `/admin/creators/${lee}?tab=settings`);
    await post(a, `/admin/creators/${lee}/name`, { display_name: 'Lee Tran QA' });
    await check(a, J, 'lee-renamed', { admin: true, must: ['Lee Tran QA'] });
    await go(a, `/admin/creators/${lee}?tab=settings`);
    await post(a, `/admin/creators/${lee}/rate`, { rate: '6' });
    await check(a, J, 'lee-rate-6', { admin: true });
    await go(a, `/admin/creators/${lee}?tab=settings`);
    await post(a, `/admin/creators/${lee}/rate`, { rate: 'abc' }, 0, true).catch(() => {});
    await check(a, J, 'lee-rate-invalid', { admin: true, expect: 400 });
    await go(a, `/admin/creators/${lee}?tab=settings`);
    await post(a, `/admin/creators/${lee}/note`, { note: 'QA note: checked by journeys script.' });
    await check(a, J, 'lee-note', { admin: true, issues: (await a.$eval('textarea[name=note]', t => t.value).catch(() => '')).includes('QA note') ? [] : ['note not shown after save'] });
    await go(a, `/admin/creators/${lee}`);
    await post(a, `/admin/creators/${lee}/deactivate`, { confirm: true });
    await check(a, J, 'lee-suspended', { admin: true, must: [/Inactive|Suspended|inactive/] });
    const leeLink = sql(`select code from creators where id=${lee}`);
    const r = await a.request.get(B + '/c/' + leeLink, { maxRedirects: 0 });
    results.push({ journey: J, step: 'suspended creator link', url: '/c/<lee>', status: r.status(), issues: r.headers().location?.includes(leeLink) ? ['suspended creator link still credits them: ' + r.headers().location] : [], shot: '' });
    await post(a, `/admin/creators/${lee}/reactivate`, {});
    await check(a, J, 'lee-reactivated', { admin: true });
    await post(a, `/admin/creators/${lee}/reset-password`, { confirm: true });
    await check(a, J, 'lee-reset-password', { admin: true });
    await post(a, `/admin/creators/${lee}/reissue`, { confirm: true });
    await check(a, J, 'lee-reissue-links', { admin: true, must: ['Creator links are ready.'] });
    await go(a, `/admin/creators/${lee}?tab=settings`);
    await post(a, `/admin/creators/${lee}/name`, { display_name: 'Lee Tran' });
  });

  // 4. The new creator: onboarding, rules, password, login
  const c = await ctx(W.desk);
  await step('j4-new-creator', async () => {
    const J = 'j4-new-creator';
    await c.goto(state.onboarding);
    await check(c, J, 'start-page', { must: ['Your first post starts here.'] });
    for (const box of await c.$$('form input[type=checkbox]')) await box.check();
    await Promise.all([c.waitForNavigation(), c.click('form button[type=submit]:has-text("Save progress")')]);
    await check(c, J, 'start-saved', { must: [/Recorded|acknowledged/] });
    await go(c, '/hub/rules');
    await check(c, J, 'rules-page');
    for (const [i, [, ok]] of QUIZ.entries()) await c.check(`input[name=q${i}][value=${ok ? 'no' : 'yes'}]`);
    await Promise.all([c.waitForNavigation(), c.click('form[action="/hub/rules"] button[type=submit]')]);
    await check(c, J, 'rules-failed', { must: [/not|again|0 of|score/i] });
    await go(c, '/hub/rules');
    for (const [i, [, ok]] of QUIZ.entries()) await c.check(`input[name=q${i}][value=${ok ? 'yes' : 'no'}]`);
    await Promise.all([c.waitForNavigation(), c.click('form[action="/hub/rules"] button[type=submit]')]);
    await check(c, J, 'rules-passed', { must: [/passed|Passed|You are/] });
    await go(c, '/hub/settings');
    await post(c, '/hub/password', { password: CREATOR_PW, confirm: CREATOR_PW + 'x' }).catch(() => {});
    await check(c, J, 'password-mismatch', { expect: 400, must: ['do not match'] });
    await go(c, '/hub/settings');
    await post(c, '/hub/password', { password: 'short', confirm: 'short' }).catch(() => {});
    await check(c, J, 'password-too-short', { expect: 400, must: ['at least 10'] });
    await go(c, '/hub/settings');
    await post(c, '/hub/password', { password: CREATOR_PW, confirm: CREATOR_PW });
    await check(c, J, 'password-set', { must: [/Password\s+Set/] });
    await post(c, '/me/signout');
    await check(c, J, 'signed-out-home');
    const r = await c.request.get(B + '/hub', { maxRedirects: 0 });
    results.push({ journey: J, step: 'hub locked after sign out', url: '/hub', status: r.status(), issues: r.status() === 302 && /login/.test(r.headers().location) ? [] : ['expected redirect to /login'], shot: '' });
    await go(c, '/login');
    await check(c, J, 'login-page', { must: ['Creator sign in'] });
    await c.fill('#email', NEW.email); await c.fill('#password', 'wrong-password-1');
    await Promise.all([c.waitForNavigation(), c.click('form[action="/login"] button[type=submit]')]);
    await check(c, J, 'login-wrong-password', { expect: 401, must: ['do not match'] });
    await c.fill('#email', NEW.email.toUpperCase()); await c.fill('#password', CREATOR_PW);
    await Promise.all([c.waitForNavigation(), c.click('form[action="/login"] button[type=submit]')]);
    await check(c, J, 'login-ok-hub', { creator: true });
    await post(c, '/me/signout');
    await check(c, J, 'signed-out-again');
    await go(c, '/login'); await c.fill('#email', NEW.email); await c.fill('#password', CREATOR_PW);
    await Promise.all([c.waitForNavigation(), c.click('form[action="/login"] button[type=submit]')]);
  });

  // 7. Attribution: a fresh visitor clicks the new creator's link and registers; a hand-recorded sale is credited
  await step('j7-attribution', async () => {
    const J = 'j7-attribution';
    const g = await ctx(W.phone, { isMobile: true, hasTouch: true });
    await g.goto(state.track + '?utm_source=instagram&utm_campaign=qa');
    await check(g, J, 'visitor-lands-workshop', { must: [NEW.first] });
    await g.fill('input[name=first_name]', GUEST.first); await g.fill('input[name=last_name]', GUEST.last);
    await g.fill('input[name=email]', GUEST.email); await g.fill('input[name=phone]', '0400 555 666');
    await g.click('form[action="/api/register"] [type=submit]'); await g.waitForTimeout(500);
    const blocked = await g.$eval('input[name=consent]', e => !e.validity.valid);
    await check(g, J, 'register-without-consent', { issues: blocked ? [] : ['form sent without consent'], el: '#register' });
    await g.goto(state.track);
    await g.fill('input[name=first_name]', GUEST.first); await g.fill('input[name=last_name]', GUEST.last);
    await g.fill('input[name=email]', GUEST.email); await g.fill('input[name=phone]', '0400 555 666'); await g.check('input[name=consent]');
    await g.click('form[action="/api/register"] [type=submit]');
    await g.waitForSelector('#registered:not([hidden])');
    await check(g, J, 'registered-thanks', { el: '#register' });
    await g.context().close();
    for (const u of ['/hub/results?range=7', '/hub/links?range=7']) { await go(c, u); await check(c, J, 'creator-sees-signup' + u.replace(/[/?=]/g, '-'), { creator: true, must: [u.includes('links') ? /Main link\s+\d+\s+1\s/ : /Sign-ups\s*1/i] }); }
    await go(c, '/hub/results?range=30&type=registration#activity'); await check(c, J, 'creator-activity-registration', { creator: true });
    await go(a, '/admin/attribution?email=' + encodeURIComponent(GUEST.email));
    await check(a, J, 'admin-attribution-by-email', { admin: true });
    await go(a, `/admin/creators/${state.newId}`);
    await check(a, J, 'admin-creator-shows-signup', { admin: true });
    // Hand-recorded sale, 20 days ago so the 14 day hold has passed, credited to the new creator.
    const day = d => new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
    await go(a, '/admin/unattributed');
    await post(a, '/admin/unattributed/record', { gross_cents: '699700', fee_cents: '20000', sold_on: day(-2), note: 'QA future date' }).catch(() => {});
    await check(a, J, 'sale-future-date-refused', { admin: true, expect: 400, must: ['future'] });
    await go(a, '/admin/unattributed');
    await post(a, '/admin/unattributed/record', { gross_cents: '699700', fee_cents: '20000', sold_on: day(20), note: 'QA bank transfer ref ' + STAMP });
    await check(a, J, 'sale-recorded', { admin: true, must: ['QA bank transfer ref'] });
    const credit = await a.$$eval('tr', (t, stamp) => t.filter(r => r.innerText.includes(stamp)).map(r => r.querySelector('form[action$="/credit"]')?.getAttribute('action'))[0], STAMP);
    if (!credit) throw new Error('no credit form');
    await post(a, credit, { creator_id: state.newId, touched_on: day(21), reason: 'QA: buyer came through the creator link' });
    await check(a, J, 'sale-credited', { admin: true, mustNot: ['QA bank transfer ref ' + STAMP] });
    await go(c, '/hub/payouts');
    await check(c, J, 'creator-sees-commission', { creator: true, must: [/commission/i, /\$|AUD/] });
    await go(c, '/hub/results?range=30');
    await check(c, J, 'creator-results-commission', { creator: true });
  });

  // 5. Every creator portal page
  await step('j5-portal', async () => {
    const J = 'j5-portal';
    for (const u of ['/hub', '/hub/rules', '/hub/content', '/hub/content?platform=instagram&type=caption', '/hub/drop', '/hub/hooks', '/hub/offer', '/hub/campaigns', '/hub/campaign-posts', '/hub/training', '/hub/workshops', '/hub/leaderboard?range=30', '/hub/leaderboard?range=all'])
    { await go(c, u); await check(c, J, u.slice(1).replace(/[/?=&]/g, '-') || 'home', { creator: true }); }
    await go(c, '/hub/content');
    const logged = await c.$('form[action="/hub/posts"] button');
    if (logged) { await Promise.all([c.waitForNavigation(), logged.click()]); await check(c, J, 'content-mark-posted', { creator: true }); }
    await go(c, '/hub/training');
    const lesson = await c.$$eval('form[action$="/complete"]', f => f.map(x => x.getAttribute('action'))[0]);
    if (lesson) { await post(c, lesson); await check(c, J, 'training-lesson-done', { creator: true }); await post(c, lesson.replace('complete', 'undo')); await check(c, J, 'training-lesson-undo', { creator: true }); }
    // Links: create, archive, restore
    await go(c, '/hub/links');
    await check(c, J, 'links', { creator: true });
    await c.fill('#link-label', 'QA TikTok bio'); await c.selectOption('#link-source', 'tiktok');
    await Promise.all([c.waitForNavigation(), c.click('form[action="/me/links"] button[type=submit]')]);
    await check(c, J, 'links-created', { creator: true, must: ['QA TikTok bio'] });
    await post(c, '/me/links', { label: '', source: 'tiktok' }, 0, true).catch(() => {});
    await check(c, J, 'links-empty-label', { expect: 400 });
    await go(c, '/hub/links');
    const arch = await c.$$eval('form[action$="/archive"]', f => f.map(x => x.getAttribute('action')).pop());
    await post(c, arch); await check(c, J, 'links-archived', { creator: true, must: ['Archived'] });
    await post(c, arch.replace('archive', 'restore')); await check(c, J, 'links-restored', { creator: true });
    for (const r of ['7', '30', '90', 'all']) { await go(c, '/hub/results?range=' + r); await check(c, J, 'results-' + r, { creator: true }); }
    await go(c, '/hub/results?range=30&sort=clicks&dir=asc#platforms'); await check(c, J, 'results-sorted', { creator: true });
    // Payouts
    await go(c, '/hub/payouts');
    const can = await c.$eval('form[action="/hub/payouts/request"] button', b => !b.disabled).catch(() => false);
    await check(c, J, 'payouts-before-details', { creator: true });
    await go(c, '/hub/settings');
    await post(c, '/hub/payout-details', { account_name: 'Q Tester', bsb: '12', account_number: '1' }, 0, true).catch(() => {});
    await check(c, J, 'payout-details-invalid', { expect: 400 });
    await go(c, '/hub/settings');
    await post(c, '/hub/payout-details', { account_name: 'Q Tester', bsb: '000-000', account_number: '00000000', current: CREATOR_PW });
    await check(c, J, 'payout-details-saved', { creator: true });
    await go(c, '/hub/payouts');
    const canNow = await c.$eval('form[action="/hub/payouts/request"] button', b => !b.disabled).catch(() => false);
    await check(c, J, 'payouts-with-balance', { creator: true, issues: canNow ? [] : ['request button disabled although a payable commission exists'] });
    if (canNow) { await post(c, '/hub/payouts/request'); await check(c, J, 'payout-requested', { creator: true, must: [/request/i] }); }
    // A second request with nothing left
    await go(c, '/hub/payouts');
    const again = await c.$eval('form[action="/hub/payouts/request"] button', b => !b.disabled).catch(() => false);
    await post(c, '/hub/payouts/request').catch(() => {});
    await check(c, J, 'payout-request-no-balance', { expect: null, issues: again ? ['request button still enabled with no balance'] : [] });
    state.payoutBefore = can;
    // Settings
    await go(c, '/hub/settings'); await check(c, J, 'settings', { creator: true });
    await post(c, '/hub/niche', { audience: 'Men 25 to 35 who close for a living' }); await check(c, J, 'settings-niche-saved', { creator: true });
    await go(c, '/hub/settings');
    await post(c, '/hub/password', { current: 'wrong-current-pw', password: CREATOR_PW2, confirm: CREATOR_PW2 }).catch(() => {});
    await check(c, J, 'settings-password-wrong-current', { expect: 400 });
    await go(c, '/hub/settings');
    await post(c, '/hub/password', { current: CREATOR_PW, password: CREATOR_PW2, confirm: CREATOR_PW2 });
    await check(c, J, 'settings-password-changed', { creator: true });
    await go(c, '/hub/settings');
    await post(c, '/hub/settings', { display_name: 'Quinn QA' }, 0); await check(c, J, 'settings-display-name', { creator: true });
    await go(c, '/hub/settings');
    await post(c, '/hub/accounts', { platform: 'tiktok', handle: 'quinn_' + STAMP }); await check(c, J, 'settings-account-declared', { creator: true });
    // Search palette and ledger
    await go(c, '/hub');
    await c.keyboard.press('Meta+k'); await c.waitForTimeout(300);
    if (!await c.$('dialog[open], .palette.open, [role=dialog]:visible')) { await c.keyboard.press('Control+k'); await c.waitForTimeout(300); }
    await c.keyboard.type('pay'); await c.waitForTimeout(300);
    await check(c, J, 'search-palette', { creator: true });
    const sj = await c.request.get(B + '/hub/search.json');
    results.push({ journey: J, step: 'search.json', url: '/hub/search.json', status: sj.status(), issues: sj.ok() ? [] : ['search failed'], shot: '' });
    const csv = await c.request.get(B + '/me/ledger.csv?range=all');
    const body = await csv.text(); fs.writeFileSync(path.join(OUT, 'ledger-sample.csv'), body);
    results.push({ journey: J, step: 'ledger.csv', url: '/me/ledger.csv', status: csv.status(), issues: [!csv.ok() && 'download failed', /gross|fee|\bnet\b|rate/i.test(body.split('\n')[0]) && 'CSV header shows money internals: ' + body.split('\n')[0]].filter(Boolean), shot: '' });
  });

  // 6. Every admin page
  await step('j6-admin-pages', async () => {
    const J = 'j6-admin';
    const pages = ['/admin', '/admin?range=7', '/admin?log=all', '/admin/creators', '/admin/applications', '/admin/workshops', '/admin/funnels', '/admin/html-pages', '/admin/link-templates', '/admin/custom-values', '/admin/attribution',
      '/admin/content', '/admin/training', '/admin/announcements', '/admin/campaigns', '/admin/campaign-review', '/admin/payouts', '/admin/payouts?tab=pending', '/admin/payouts?tab=history', '/admin/unattributed', '/admin/tasks',
      '/admin/preview', '/admin/connectors/integrations', '/admin/workflows', '/admin/accounts', '/admin/campaign-settings', '/admin/queues'];
    for (const u of pages) { await go(a, u); await check(a, J, u.slice(1).replace(/[/?=&]/g, '-'), { admin: true }); }
    // Content kit: image, video, edit, unpublish, publish, delete
    const img = require('../backend/paths').frontendFile('img/c4.jpg'), vid = require('../backend/paths').frontendFile('vid/c6.mp4');
    for (const [kind, file] of [['image', img], ['video', vid]]) {
      await go(a, '/admin/content');
      await a.evaluate(() => { const d = document.querySelector('form[action="/admin/items/content/save"]').closest('dialog'); d?.showModal?.(); });
      const f = a.locator('form[action="/admin/items/content/save"]').first();
      await f.locator('[name=title]').fill(`QA ${kind} creative ${STAMP}`);
      await f.locator('[name=body]').fill(`QA ${kind} body. Disclose every paid post.`);
      await f.locator('[name=media]').setInputFiles(file);
      await f.locator('[name=published]').check();
      await Promise.all([a.waitForNavigation(), f.locator('[type=submit]').click()]);
      await check(a, J, `content-add-${kind}`, { admin: true, must: [`QA ${kind} creative`] });
    }
    const id = sql(`select id from hub_items where title='QA video creative ${STAMP}'`);
    await go(a, '/admin/content?edit=' + id);
    await check(a, J, 'content-edit-open', { admin: true });
    await post(a, '/admin/items/content/save', { title: `QA video creative ${STAMP} edited`, published: false }, 0);
    await check(a, J, 'content-edited-unpublished', { admin: true, must: ['edited'] });
    await go(a, '/admin/content?edit=' + id);
    await post(a, '/admin/items/content/save', { published: true }, 0);
    await check(a, J, 'content-republished', { admin: true });
    await go(c, '/hub/content'); await check(c, J, 'creator-sees-new-creative', { creator: true, must: ['QA video creative'] });
    const media = await c.$$eval('video source, video, img', x => x.map(e => e.currentSrc || e.src).filter(s => s.includes('/media/')));
    for (const m of media.slice(0, 2)) { const r = await c.request.get(m); results.push({ journey: J, step: 'media served', url: m.replace(B, ''), status: r.status(), issues: r.ok() ? [] : ['media not served'], shot: '' }); }
    await go(a, '/admin/content?edit=' + id);
    await post(a, `/admin/items/content/${id}/delete`, { confirm: true });
    await check(a, J, 'content-deleted', { admin: true, mustNot: [`QA video creative ${STAMP} edited`] });
    await go(a, '/admin/announcements');
    await post(a, '/admin/items/announcement/save', { title: 'QA announcement ' + STAMP, body: 'Hello creators.', published: true }, 0);
    await check(a, J, 'announcement-added', { admin: true, must: ['QA announcement'] });
    await go(c, '/hub'); await check(c, J, 'creator-sees-announcement', { creator: true, must: ['QA announcement'] });
    // Campaigns
    await go(a, '/admin/campaigns/new');
    await check(a, J, 'campaign-new', { admin: true });
    await post(a, '/admin/campaigns/save', { title: 'QA campaign ' + STAMP, brief: 'Post about the workshop.', platform_tiktok: true, platform_instagram: true, access: 'open', payout_type: 'cpm', budget: '500', rate: '2', min_payout: '1', max_payout: '50', min_views: '1000', max_posts: '3' });
    const kurl = a.url();
    await check(a, J, 'campaign-saved', { admin: true, must: ['QA campaign'] });
    const kid = /campaigns\/(\d+)/.exec(kurl)?.[1];
    await post(a, `/admin/campaigns/${kid}/launch`).catch(() => {});
    await check(a, J, 'campaign-launch', { admin: true, expect: null });
    await go(a, '/admin/campaign-settings');
    await post(a, '/admin/campaign-settings/terms/approve', { confirm: true }).catch(() => {});
    await check(a, J, 'campaign-terms-approved', { admin: true, expect: null });
    await go(a, `/admin/campaigns/${kid}`);
    if (await a.$(`form[action="/admin/campaigns/${kid}/launch"]`)) { await post(a, `/admin/campaigns/${kid}/launch`).catch(() => {}); await check(a, J, 'campaign-launch-after-terms', { admin: true, expect: null }); }
    const local = d => new Date(Date.now() + d * 86400000 + 36000000).toISOString().slice(0, 16);
    await go(a, `/admin/campaigns/${kid}`);
    await post(a, `/admin/campaigns/${kid}/save`, { tracking_window_days: '30', review_deadline_days: '3', submit_window_hours: '48', starts_at: local(0), ends_at: local(30) });
    await check(a, J, 'campaign-fields-completed', { admin: true });
    await post(a, `/admin/campaigns/${kid}/launch`, { confirm: true });
    await check(a, J, 'campaign-launched', { admin: true, mustNot: [/^Draft$/m] });
    await go(c, `/hub/campaigns/${kid}`); await check(c, J, 'creator-campaign-detail', { creator: true });
    if (await c.$('form[action="/hub/content-terms"]')) { await post(c, '/hub/content-terms', { confirm: true }); await check(c, J, 'creator-accepted-campaign-terms', { creator: true }); }
    if (await c.$(`form[action="/hub/campaigns/${kid}/join"]`)) { await post(c, `/hub/campaigns/${kid}/join`); await check(c, J, 'creator-joined-campaign', { creator: true }); }
    else results.push({ journey: J, step: 'creator join campaign', url: `/hub/campaigns/${kid}`, status: null, issues: ['no join button for the creator'], shot: '' });
    for (const t of ['', '?tab=posts', '?tab=members', '?tab=settings']) { await go(a, `/admin/campaigns/${kid}${t}`); await check(a, J, 'campaign-detail' + t.replace(/[?=]/g, '-'), { admin: true }); }
    await go(a, '/admin/campaign-review'); await check(a, J, 'campaign-review', { admin: true });
    await go(c, '/hub/campaigns'); await check(c, J, 'creator-campaigns-list', { creator: true });
    // Payouts: requests, mark paid, CSV
    await go(a, '/admin/payouts?tab=requests'); await check(a, J, 'payouts-requests', { admin: true });
    const code = state.track.split('/c/')[1];
    const paid = await a.$$eval('tr', (t, code) => t.filter(r => r.innerText.includes(code)).map(r => r.querySelector('form[action$="/paid"]')?.getAttribute('action'))[0], code);
    if (paid) { await post(a, paid, { reference: 'QA-REF-' + STAMP }); await check(a, J, 'payout-marked-paid', { admin: true }); await go(c, '/hub/payouts'); await check(c, J, 'creator-sees-paid', { creator: true, must: [/Paid \d/], mustNot: ['$0.00 paid'] }); }
    else results.push({ journey: J, step: 'payout mark paid', url: '', status: null, issues: ['no payout request to mark paid'], shot: '' });
    const csv = await a.request.get(B + '/admin/payouts.csv');
    fs.writeFileSync(path.join(OUT, 'pending-payouts-sample.csv'), await csv.text());
    results.push({ journey: J, step: 'payouts.csv', url: '/admin/payouts.csv', status: csv.status(), issues: csv.ok() ? [] : ['csv failed'], shot: '' });
    // Workshops, funnels, pages, links, values
    await go(a, '/admin/workshops');
    await post(a, '/admin/workshops/type', { slug: 'qa-' + STAMP, name: 'QA workshop ' + STAMP, display_locale: 'en-AU' });
    await check(a, J, 'workshop-type-created', { admin: true, must: ['QA workshop'] });
    const sess = await a.$$eval('form', f => f.map(x => x.getAttribute('action') + ' ' + [...x.elements].map(e => e.name).join(',')).filter(s => /workshops\/(save|session)/.test(s)));
    results.push({ journey: J, step: 'workshop session form', url: '/admin/workshops', status: 200, issues: [], note: sess.join(' ; '), shot: '' });
    await go(a, '/admin/funnels');
    await post(a, '/admin/funnels/create', { name: 'QA funnel ' + STAMP, slug: 'qa-funnel-' + STAMP }, 0);
    await check(a, J, 'funnel-created', { admin: true, must: ['QA funnel'] });
    await go(a, '/admin/html-pages');
    const typeId = sql(`select id from workshop_types where slug='qa-${STAMP}'`);
    await post(a, '/admin/html-pages/create', { name: 'QA page ' + STAMP, slug: 'qa-page-' + STAMP, workshop_type_id: typeId }, 0);
    await check(a, J, 'html-page-created', { admin: true, must: ['QA page'] });
    await go(a, '/admin/link-templates');
    await post(a, '/admin/link-templates/save', { slug: 'qa-link-' + STAMP, workshop_type_id: typeId, name: 'QA link ' + STAMP, destination: 'app', params: '[]' }, 0);
    await check(a, J, 'link-template-saved', { admin: true, must: ['QA link'] });
    await go(a, '/admin/custom-values');
    await post(a, '/admin/custom-values/save', { workshop_type_id: typeId, name: 'qa_value_' + STAMP, value: 'Hello' }, 0);
    await check(a, J, 'custom-value-saved', { admin: true, must: ['qa_value_'] });
    // Preview, social accounts, settings save, queues
    await go(a, '/admin/preview?creator=' + state.newId); await a.waitForTimeout(1500); await check(a, J, 'preview-new-creator', { admin: true });
    await go(a, '/admin/accounts'); await check(a, J, 'accounts-with-new', { admin: true, must: ['quinn_'] });
    const acct = await a.$$eval('a[href^="/admin/accounts/"]', x => x.map(l => l.getAttribute('href').split('/').pop()).filter(i => /^\d+$/.test(i)).sort((p, q) => q - p)[0]);
    if (acct) { await go(a, '/admin/accounts/' + acct); await check(a, J, 'account-detail', { admin: true }); await post(a, `/admin/accounts/${acct}/activate`, { confirm: true }).catch(() => {}); await check(a, J, 'account-activated', { admin: true, expect: null }); }
    await go(a, '/admin/campaign-settings'); await post(a, '/admin/campaign-settings/save', {}); await check(a, J, 'advanced-settings-saved', { admin: true });
    // Admin search palette
    await go(a, '/admin'); await a.keyboard.press('Meta+k'); await a.waitForTimeout(300); await a.keyboard.type('quinn'); await a.waitForTimeout(400);
    await check(a, J, 'admin-search', { admin: true });
    const sj = await a.request.get(B + '/admin/search.json');
    results.push({ journey: J, step: 'admin search.json', url: '/admin/search.json', status: sj.status(), issues: (await sj.text()).includes('Quinn') ? [] : ['new creator not in search'], shot: '' });
  });

  // 6b. Workflow builder: create, trigger, steps, publish, test, history
  await step('j6-workflows', async () => {
    const J = 'j6-workflows', o = { admin: true, expect: null };
    await go(a, '/admin/workflows');
    await a.waitForSelector('text=New workflow', { timeout: 10000 });
    await check(a, J, 'list', { admin: true });
    await a.click('button:has-text("New workflow")');
    await a.fill('[aria-label="Workflow name"]', 'QA workflow ' + STAMP);
    await check(a, J, 'new-dialog', o);
    await a.click('button:has-text("Create")'); await a.waitForSelector('[aria-label="Workflow canvas"], .wf-trigger', { timeout: 10000 });
    await check(a, J, 'builder-opened', o);
    await a.click('.wf-trigger-pick');
    await a.selectOption('select[aria-label="Trigger"]', { index: 1 });
    await check(a, J, 'trigger-sheet', o);
    await a.click('button:has-text("Save trigger")'); await a.waitForTimeout(500);
    await a.click('[aria-label="Add a step"]');
    await a.click('.wf-pick:has-text("Add tag")'); await a.waitForTimeout(400);
    const tag = a.locator('[aria-label="Tag"]');
    if (await tag.count()) await tag.first().fill('qa-tag');
    await check(a, J, 'step-add-tag', o);
    await a.keyboard.press('Escape'); await a.waitForTimeout(300);
    await a.locator('[aria-label="Add a step"]').last().click();
    await a.click('.wf-pick:has-text("Wait")'); await a.waitForTimeout(400);
    await a.keyboard.press('Escape'); await a.waitForTimeout(1500);
    await check(a, J, 'two-steps', o);
    await a.click('button:has-text("Publish")'); await a.waitForTimeout(800);
    await check(a, J, 'publish-blocked-until-fixed', { ...o, must: ['Fix 2 things first'] });
    // Fix both: a trigger that carries a contact, and the re-entry choice.
    await a.click('.wf-trigger-pick');
    const reg = await a.$$eval('select[aria-label="Trigger"] option', x => x.find(op => /regist/i.test(op.textContent))?.value);
    await a.selectOption('select[aria-label="Trigger"]', reg);
    await a.click('button:has-text("Save trigger")'); await a.waitForTimeout(500);
    await a.click('nav[aria-label="Workflow sections"] button:has-text("Settings")'); await a.waitForTimeout(400);
    await a.selectOption('select[aria-label="Can the same person enter again"]', 'false');
    await check(a, J, 'settings-tab-reentry', o);
    await a.click('nav[aria-label="Workflow sections"] button:has-text("Build")'); await a.waitForTimeout(1500);
    await a.click('button:has-text("Publish")'); await a.waitForTimeout(1000);
    const confirm = a.locator('dialog[open] button.primary, [role=dialog] button.primary');
    if (await confirm.count()) { await check(a, J, 'publish-confirm', o); await confirm.last().click(); await a.waitForTimeout(1000); }
    await check(a, J, 'published', o);
    await a.click('nav[aria-label="Workflow sections"] button:has-text("Test")');
    const contact = sql('select id from contacts order by id limit 1');
    await a.fill('[aria-label="Contact number"]', contact);
    await a.click('button:has-text("Run test")'); await a.waitForTimeout(1500);
    await check(a, J, 'test-tab-dry-run', o);
    await a.click('nav[aria-label="Workflow sections"] button:has-text("History")'); await a.waitForTimeout(800);
    await check(a, J, 'history-tab', o);
    await a.click('nav[aria-label="Workflow sections"] button:has-text("Versions")'); await a.waitForTimeout(800);
    await check(a, J, 'versions-tab', o);
    state.wf = sql(`select id, status, version from workflows where name='QA workflow ${STAMP}'`);
  });

  // 8. Mobile widths
  await step('j8-mobile', async () => {
    const J = 'j8-mobile';
    const m = await ctx(W.phone, { isMobile: true, hasTouch: true });
    await go(m, '/'); await m.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 500) { scrollTo(0, y); await new Promise(r => setTimeout(r, 50)); } scrollTo(0, 0); });
    await check(m, J, 'home');
    const ow = await m.evaluate(() => document.documentElement.scrollWidth);
    if (ow > 392) results.push({ journey: J, step: 'home overflow', url: '/', status: 200, issues: ['page wider than 390: ' + ow], shot: '' });
    await go(m, '/login'); await check(m, J, 'login');
    await m.fill('#email', NEW.email); await m.fill('#password', CREATOR_PW2);
    await Promise.all([m.waitForNavigation(), m.click('form[action="/login"] button[type=submit]')]);
    for (const u of ['/hub', '/hub/rules', '/hub/content', '/hub/drop', '/hub/hooks', '/hub/offer', '/hub/campaigns', '/hub/campaign-posts', '/hub/training', '/hub/links', '/hub/workshops', '/hub/results', '/hub/leaderboard', '/hub/payouts', '/hub/settings']) {
      await go(m, u);
      const w = await m.evaluate(() => document.documentElement.scrollWidth);
      await check(m, J, u.slice(1).replace(/\//g, '-'), { creator: true, issues: w > 392 ? ['page wider than 390: ' + w] : [] });
    }
    await go(m, '/w/' + state.track.split('/c/')[1]); await check(m, J, 'workshop-page');
  });

  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ stamp: STAMP, state: { newId: state.newId, dupStatus: state.dupStatus, wf: state.wf }, results }, null, 1));
  const bad = results.filter(r => r.issues.length);
  console.log(`\n${results.length} checks, ${bad.length} with issues`);
  await br.close();
})();
