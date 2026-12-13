// HTML landing pages, owner side (research/html-pages-spec.md section 13, tests 1 to 19).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const zlib = require('node:zlib');
const pages = require('../backend/lib/html-pages');
const funnels = require('../backend/lib/funnels');
const customValues = require('../backend/lib/custom-values');
const { skip, setup, zip } = require('./html-fixtures');

const LIMITS = { maxBytes: 100000, maxFiles: 10, maxUnzipped: 200000 };
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const site = (extra = []) => [{ name: 'index.html', data: '<!doctype html><p>hi</p>' }, { name: 'css/site.css', data: 'body{background:url(../img/a.png)}' },
  { name: 'fonts/a.woff2', data: Buffer.from('wOF2fontbytes') }, { name: 'img/a.png', data: PNG, method: 0 }, ...extra];
const refused = (fn, re, status = 400) => assert.throws(fn, e => e.status === status && re.test(e.publicMessage), String(re));

test('zip reader', async t => {
  await t.test('reads index.html and assets; limits blank means off', () => {
    const r = pages.readZip(zip(site()), LIMITS);
    assert.equal(r.html.toString(), '<!doctype html><p>hi</p>');
    assert.deepEqual(r.files.map(f => [f.path, f.type]), [['css/site.css', 'text/css; charset=utf-8'], ['fonts/a.woff2', 'font/woff2'], ['img/a.png', 'image/png']]);
    assert.deepEqual(r.files[2].bytes, PNG);
    refused(() => pages.readZip(zip(site()), { ...LIMITS, maxFiles: null }), /turn this on/);
  });
  await t.test('size, count and bomb limits; the bomb stops inflating at the budget', () => {
    const z = zip(site());
    refused(() => pages.readZip(z, { ...LIMITS, maxBytes: z.length - 1 }), /byte limit/, 413);
    assert.ok(pages.readZip(z, { ...LIMITS, maxBytes: z.length }));
    refused(() => pages.readZip(z, { ...LIMITS, maxFiles: 3 }), /4 files/, 413);
    const bomb = zip([{ name: 'index.html', data: 'x' }, { name: 'big.txt', data: Buffer.alloc(20 * 1024 * 1024) }]);
    assert.ok(bomb.length < 50000);
    const real = zlib.inflateRawSync, seen = [];
    zlib.inflateRawSync = (b, o) => { seen.push(o.maxOutputLength); return real(b, o); };
    try { refused(() => pages.readZip(bomb, LIMITS), /unpacks to more/, 413); } finally { zlib.inflateRawSync = real; }
    assert.ok(seen.every(n => n <= LIMITS.maxUnzipped + 1), 'maxOutputLength never above the budget');
    // A header claiming a small size does not raise the budget.
    refused(() => pages.readZip(zip([{ name: 'index.html', data: 'x' }, { name: 'a.txt', data: Buffer.alloc(300000), usize: 10 }]), LIMITS), /unpacks to more/, 413);
  });
  await t.test('refusals, one case each', () => {
    const one = (entry, re) => refused(() => pages.readZip(zip([{ name: 'index.html', data: 'x' }, entry]), LIMITS), re);
    one({ name: '../x.css', data: 'a' }, /not an allowed file name/);
    one({ name: '/abs.css', data: 'a' }, /not an allowed file name/);
    one({ name: 'a\\b.css', data: 'a' }, /not an allowed file name/);
    one({ name: 'C:x.css', data: 'a' }, /not an allowed file name/);
    one({ name: 'a/./b.css', data: 'a' }, /not an allowed file name/);
    one({ name: 'bad\u0001.css', data: 'a' }, /not an allowed file name/);
    one({ name: 'link.css', data: '/etc/passwd', mode: 0o120777 }, /symlink/);
    one({ name: 'fifo.css', data: '', mode: 0o010644 }, /not a regular file/);
    one({ name: 'secret.css', data: 'a', flags: 1 }, /encrypted/);
    one({ name: 'big.css', data: 'a', extra: Buffer.from([1, 0, 0, 0]) }, /Zip64/);
    one({ name: 'inner.zip', data: 'PK' }, /not an allowed file type/);
    one({ name: 'run.exe', data: 'a' }, /not an allowed file type/);
    one({ name: 'logo.png', data: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 2, 1]) }, /looks like a program/);
    one({ name: 'app.js', data: '#!/bin/sh\nrm -rf /' }, /looks like a program/);
    one({ name: 'macho.png', data: Buffer.from([0xcf, 0xfa, 0xed, 0xfe, 7]) }, /looks like a program/);
    one({ name: 'INDEX.HTML', data: 'x' }, /twice with different letter case/);
    one({ name: 'about.html', data: 'x' }, /One page per zip. Upload about.html as its own page/);
    one({ name: 'a.css', data: 'abc', method: 12 }, /compression method/);
    one({ name: 'a.css', data: 'abc', crc: 1 }, /does not match/);
    one({ name: 'a.css', data: 'abc', flags: 8, descriptorCrc: 99 }, /data descriptor/);
    refused(() => pages.readZip(zip([{ name: 'index.html', data: 'x' }], { zip64Locator: true }), LIMITS), /Zip64/);
    refused(() => pages.readZip(zip([{ name: 'index.html', data: 'x' }], { disk: 1 }), LIMITS), /Multi-disk/);
    refused(() => pages.readZip(zip([{ name: 'a.css', data: 'x' }]), LIMITS), /needs index.html/);
    refused(() => pages.readZip(Buffer.from('not a zip at all, just text'), LIMITS), /not a zip/);
    assert.ok(pages.readZip(zip([{ name: 'index.html', data: 'x' }, { name: 'a.css', data: 'abc', flags: 8 }]), LIMITS).files.length === 1);
  });
  await t.test('one top folder is stripped; __MACOSX and .DS_Store are skipped', () => {
    const r = pages.readZip(zip([{ name: 'site/', data: '' }, { name: 'site/index.html', data: 'x' }, { name: 'site/css/a.css', data: 'a' },
      { name: '__MACOSX/site/._a.css', data: 'junk' }, { name: 'site/.DS_Store', data: 'junk' }]), LIMITS);
    assert.deepEqual(r.files.map(f => f.path), ['css/a.css']);
  });
});

test('html pages', { skip }, async t => {
  const { pool, env, system, row, setting } = await setup(t);
  const lastAudit = () => row('SELECT * FROM admin_audit ORDER BY id DESC LIMIT 1');
  const auditCount = async () => (await row('SELECT count(*)::int AS n FROM admin_audit')).n;
  const type = await customValues.workshopTypes.save(pool, { name: 'Sales sprint', slug: 'sprint' });
  await customValues.save(pool, { name: 'Host', value: 'Dana' });
  const { funnel, step, variant: vA } = await pages.createPage(pool, { name: 'Sprint page', slug: 'sprint', workshopTypeId: type.id });
  assert.equal((await lastAudit()).action, 'page created');
  assert.equal(step.format, 'html'); assert.equal(step.form_mode, 'marked'); assert.equal(vA.weight, 100);
  const CONSENT = 'I agree to be contacted about the workshop.';
  const CLEAN = `<!doctype html><html><head><link rel="stylesheet" href="css/site.css"></head><body><h1>{{custom_values.title}} with {{ custom_values.host }}</h1>
<p>{{url.city | "your area"}} {{partner.name | "a friend"}}</p>
<form data-register><input name="first_name"><input name="last_name"><input name="email"><input name="phone">
<label><input type="checkbox" name="consent"> ${CONSENT}</label><button>Save my seat</button></form></body></html>`;
  const save = (b = {}) => pages.saveVersion(pool, { stepId: step.id, variantId: vA.id, html: CLEAN, consentText: CONSENT, source: 'paste', actor: 'owner', env, ...b });

  await t.test('2: limits blank switch paste off; one byte over is 413', async () => {
    await assert.rejects(save(), e => e.status === 400 && /turn this on/.test(e.publicMessage));
    await setting('pages_html_max_bytes', Buffer.byteLength('<p>abc</p>'));
    await assert.rejects(save({ html: '<p>abcd</p>' }), e => e.status === 413);
    await setting('pages_html_max_bytes', 100000);
  });

  let first;
  await t.test('1 and 10: full document and fragment both save byte for byte; every save is a new version', async () => {
    const before = await auditCount();
    first = await save();
    assert.equal(first.version_number, 1);
    assert.deepEqual(first.warnings.map(w => w.code), ['missing_file'], 'a paste has no css file');
    const v1 = await row('SELECT * FROM html_versions WHERE id=$1', [first.version_id]);
    assert.equal(v1.html, CLEAN); assert.equal(v1.source, 'paste'); assert.equal(v1.consent_text, CONSENT);
    assert.equal(await auditCount(), before + 1);
    assert.match((await lastAudit()).detail, new RegExp(`version ${first.version_id} paste 1 warnings`));
    const frag = '<section>Only a fragment &amp; text</section>';
    const second = await save({ html: frag, consentText: '' });
    assert.equal(second.version_number, 2);
    assert.equal((await row('SELECT html FROM html_versions WHERE id=$1', [second.version_id])).html, frag);
    assert.equal(String((await row('SELECT html_version_id FROM funnel_variants WHERE id=$1', [vA.id])).html_version_id), String(second.version_id));
    await assert.rejects(pool.query("UPDATE html_versions SET actor='x' WHERE id=$1", [first.version_id]), /never updated/);
  });

  await t.test('3: invalid UTF-8 and NUL refused', async () => {
    await assert.rejects(save({ html: Buffer.from([0x3c, 0x70, 0x3e, 0xc3, 0x28]), source: 'file' }), e => /not valid UTF-8/.test(e.publicMessage));
    await assert.rejects(save({ html: '<p>a\0b</p>' }), e => /NUL/.test(e.publicMessage));
    await assert.rejects(save({ html: '<p>\ud800</p>' }), e => /not valid UTF-8/.test(e.publicMessage));
  });

  await t.test('4: zip upload stores files once by hash; a repeat adds no asset rows', async () => {
    const z = zip([{ name: 'index.html', data: CLEAN }, { name: 'css/site.css', data: 'h1{font-family:x;src:url(../fonts/a.woff2)}' },
      { name: 'fonts/a.woff2', data: 'wOF2' }, { name: 'img/hero.png', data: PNG }]);
    await assert.rejects(save({ zip: z, html: undefined, source: 'zip' }), e => /Zip upload is off/.test(e.publicMessage));
    for (const [k, v] of Object.entries({ pages_zip_max_bytes: 100000, pages_zip_max_files: 10, pages_zip_max_unzipped_bytes: 500000 })) await setting(k, v);
    const r = await save({ zip: z, html: undefined, source: 'zip' });
    assert.equal((await row('SELECT count(*)::int AS n FROM html_version_files WHERE version_id=$1', [r.version_id])).n, 3);
    const assets = (await row('SELECT count(*)::int AS n FROM html_assets')).n;
    const again = await pages.upload(system, { stepId: step.id, fields: { variant_id: String(vA.id), consent_text: CONSENT }, file: z, kind: 'api', actor: 'token:1' });
    assert.equal((await row('SELECT source FROM html_versions WHERE id=$1', [again.version_id])).source, 'api');
    assert.equal((await row('SELECT count(*)::int AS n FROM html_assets')).n, assets);
    const html = await pages.upload(system, { stepId: step.id, fields: { variant_id: String(vA.id), consent_text: CONSENT }, file: Buffer.from(CLEAN), kind: 'api', actor: 'token:1' });
    assert.equal((await row('SELECT count(*)::int AS n FROM html_version_files WHERE version_id=$1', [html.version_id])).n, 0);
  });

  await t.test('8: unknown merge keys and tags in unsafe positions are refused', async () => {
    const no = (html, re) => assert.rejects(save({ html }), e => e.status === 400 && re.test(e.publicMessage), html);
    await no('<p>{{custom_values.nope}}</p>', /Unknown merge field custom_values.nope/);
    await no('<p>{{contact.first_name}}</p>', /cannot be used here/);
    await no('<a href="/x?{{custom_values.host}}">x</a>', /href attribute/);
    await no('<img src="{{url.img}}">', /src attribute/);
    await no('<p style="color:{{custom_values.host}}">x</p>', /style attribute/);
    await no('<b onclick="go(\'{{custom_values.host}}\')">x</b>', /onclick attribute/);
    await no('<script>var h="{{custom_values.host}}"</script>', /<script> block/);
    await no('<style>p:after{content:"{{custom_values.host}}"}</style>', /<style> block/);
    await no('<form action="{{custom_values.host}}"></form>', /action attribute/);
    assert.ok(await save({ html: '<img alt="{{custom_values.host}}" src="a.png"><!-- <a href="{{custom_values.host}}"> -->' }));
  });

  await t.test('9: each warning fires on a crafted page and none on a clean one', async () => {
    const files = ['css/site.css'], ourHosts = ['app.example.test'];
    const codes = async (html, o = {}) => (await pages.checkHtml(pool, html, { workshopTypeId: type.id, formMode: 'marked', consentText: CONSENT, files, ourHosts, ...o })).map(w => w.code);
    assert.deepEqual(await codes(CLEAN), []);
    const bad = `<html><head><base href="/"><meta http-equiv="refresh" content="1"><meta http-equiv="Content-Security-Policy" content="x">
      <script src="https://cdn.other.test/x.js"></script><script src="https://app.example.test/ok.js"></script><script>document.cookie="a=1";</script></head>
      <body><iframe src="https://video.test/e"></iframe><img src="img/missing.png"><form action="https://elsewhere.test/post"><input name="q"></form>
      <form data-register><input name="email"></form>{{custom_values.Bad}}</body></html>`;
    const got = await codes(bad);
    for (const c of ['external_script', 'iframe', 'base', 'meta_refresh', 'meta_csp', 'form_elsewhere', 'form_name', 'form_phone', 'form_consent', 'consent_missing',
      'missing_file', 'storage', 'stray_tag', 'no_doctype']) assert.ok(got.includes(c), c);
    assert.equal(got.filter(c => c === 'external_script').length, 1);
    assert.ok((await codes('<!doctype html><p>no form</p>')).includes('no_register_form'));
    assert.ok((await codes('<!doctype html><form><input name="email"></form>', { formMode: 'first', consentText: '' })).includes('consent_blank'));
    assert.deepEqual(await codes('<!doctype html><p>thanks</p>', { formMode: 'off', consentText: '' }), []);
  });

  let vB;
  await t.test('11: duplicate copies HTML, files and consent text into a new variation at weight 0', async () => {
    vB = await pages.duplicate(pool, step.id, vA.id, {});
    assert.equal(vB.name, 'B'); assert.equal(vB.weight, 0);
    assert.equal((await lastAudit()).action, 'page variant duplicated');
    const a = await row('SELECT h.* FROM html_versions h JOIN funnel_variants v ON v.html_version_id=h.id WHERE v.id=$1', [vA.id]);
    const b = await row('SELECT * FROM html_versions WHERE id=$1', [vB.html_version_id]);
    assert.equal(b.html, a.html); assert.equal(b.consent_text, a.consent_text); assert.equal(b.source, 'duplicate'); assert.notEqual(b.public_key, a.public_key);
    const files = async id => (await pool.query('SELECT path,sha256 FROM html_version_files WHERE version_id=$1 ORDER BY path', [id])).rows;
    assert.deepEqual(await files(b.id), await files(a.id));
    const c = await pages.addVariant(pool, step.id, {});
    assert.equal(c.name, 'C');
    await funnels.archiveVariant(pool, funnel.id, c.id);
    await assert.rejects(pages.addVariant(pool, step.id, { name: 'B' }), e => e.status === 409);
  });

  await t.test('12: setSplit refuses bad totals, fractions, negatives and archived variations', async () => {
    const before = await auditCount();
    const archived = (await row("SELECT id FROM funnel_variants WHERE step_id=$1 AND name='C'", [step.id])).id;
    for (const w of [{ [vA.id]: 60, [vB.id]: 30 }, { [vA.id]: 50.5, [vB.id]: 49.5 }, { [vA.id]: 110, [vB.id]: -10 }, { [vA.id]: 50, [vB.id]: 50, [archived]: 0 }, { [vA.id]: 100 }])
      await assert.rejects(pages.setSplit(pool, step.id, w), e => e.status === 400);
    assert.equal(await auditCount(), before, 'a failed action writes no audit row');
    await pages.setSplit(pool, step.id, { [vA.id]: 70, [vB.id]: '30' });
    assert.equal((await lastAudit()).detail, `${vA.id}=70,${vB.id}=30 by owner`);
  });

  await t.test('15 and 16: publish rules, rollback to an older version, restore does not publish', async () => {
    const latest = await row('SELECT html_version_id FROM funnel_variants WHERE id=$1', [vA.id]);
    const frag = (await row("SELECT id FROM html_versions WHERE variant_id=$1 AND html LIKE '<section>%'", [vA.id])).id;
    await assert.rejects(pages.publish(pool, step.id, vA.id, frag), e => /no sign up form/.test(e.publicMessage));
    const noConsent = await save({ consentText: '' });
    await assert.rejects(pages.publish(pool, step.id, vA.id, noConsent.version_id), e => /consent text/.test(e.publicMessage));
    await pages.publish(pool, step.id, vA.id, first.version_id);
    assert.equal((await lastAudit()).detail, `${vA.id}<-${first.version_id} by owner`);
    assert.equal((await row('SELECT status FROM funnels WHERE id=$1', [funnel.id])).status, 'published');
    const v = await row('SELECT v.html_version_id,pv.content FROM funnel_variants v JOIN funnel_versions pv ON pv.id=v.published_version_id WHERE v.id=$1', [vA.id]);
    assert.equal(String(v.content.html_version_id), String(first.version_id));
    assert.notEqual(String(v.html_version_id), String(first.version_id), 'the latest save stays the draft');
    const r = await pages.restore(pool, step.id, vA.id, first.version_id);
    const rv = await row('SELECT * FROM html_versions WHERE id=$1', [r.version_id]);
    assert.equal(rv.source, 'restore'); assert.equal(String(rv.restored_from), String(first.version_id)); assert.equal(rv.html, CLEAN);
    assert.equal(String((await row('SELECT pv.content FROM funnel_variants v JOIN funnel_versions pv ON pv.id=v.published_version_id WHERE v.id=$1', [vA.id])).content.html_version_id), String(first.version_id));
    const list = await pages.versions(pool, step.id, vA.id);
    assert.equal(list[0].id, r.version_id); assert.equal(list.find(x => x.live).id, first.version_id);
    void latest;
    // Form setting off: a page with no form publishes.
    const thanks = await pages.createPage(pool, { funnelId: funnel.id, stepSlug: 'thanks' });
    await pages.saveSettings(pool, thanks.step.id, { form_mode: 'off' });
    const tv = await pages.saveVersion(pool, { stepId: thanks.step.id, variantId: thanks.variant.id, html: '<!doctype html><p>Thanks</p>', source: 'paste', actor: 'owner', env });
    await pages.publish(pool, thanks.step.id, thanks.variant.id, tv.version_id);
  });

  await t.test('17: winner and archive work on html variations; stats stay', async () => {
    await pages.publish(pool, step.id, vB.id, (await save({ variantId: vB.id })).version_id);
    await funnels.declareWinner(pool, funnel.id, vB.id);
    const vs = (await pool.query('SELECT id,weight,archived_at FROM funnel_variants WHERE step_id=$1 ORDER BY id', [step.id])).rows;
    assert.deepEqual(vs.map(v => [v.weight, !!v.archived_at]), [[0, true], [100, false], [0, true]]);
    const s = await pages.stats(pool, step.id, '30');
    assert.equal(s.variants.length, 3);
    assert.ok(s.variants.every(v => v.sale_rate === null && v.rate === null));
    assert.equal(s.events.length, 3);
    const got = await pages.get(pool, step.id);
    assert.equal(got.url, '/p/sprint'); assert.deepEqual(got.variants.map(v => v.status), ['Archived', 'Live', 'Archived']);
    assert.equal((await pages.list(pool, '30')).length, 2);
  });

  await t.test('owner settings: validators, pages host rules, audit', async () => {
    await assert.rejects(pages.saveOwnerSettings(system, { pages_zip_max_files: '0' }), e => e.status === 400);
    await assert.rejects(pages.saveOwnerSettings(system, { pages_host: 'https://app.example.test' }), e => e.status === 400);
    await assert.rejects(pages.saveOwnerSettings(system, { pages_same_origin: 'yes' }), e => /pages host/.test(e.publicMessage));
    const s = await pages.saveOwnerSettings(system, { pages_host: 'https://pages.example.net', pages_same_origin: 'yes' });
    assert.equal(s.pages_same_origin, 'yes');
    assert.equal((await lastAudit()).action, 'pages owner settings saved');
    await pages.saveOwnerSettings(system, { pages_host: '', pages_same_origin: '' });
    await assert.rejects(pages.saveSettings(pool, step.id, { form_mode: 'all' }), e => e.status === 400);
  });

  await t.test('preview tokens expire after ten minutes', () => {
    const { readSession } = require('../backend/lib/security');
    const now = Date.now(), tok = pages.previewToken(env, first.version_id, null, now);
    assert.equal(readSession(tok, env.HMAC_KEY, now + 9 * 60000).role, 'page_preview');
    assert.equal(readSession(tok, env.HMAC_KEY, now + 11 * 60000), null);
  });
});
