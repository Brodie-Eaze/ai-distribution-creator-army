// The docs describe what is built: every menu page and app screen is on docs/pages.md, and every link and file a doc names exists.
const { test } = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(root, f), 'utf8');
const walk = d => fs.readdirSync(path.join(root, d), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
const pages = read('docs/pages.md');

test('every page in the admin and creator menus is listed, and nothing else', () => {
  for (const [file, base] of [['apps/admin-portal/backend/console-shell.js', 'admin'], ['apps/creator-portal/backend/portal-shell.js', 'hub']]) {
    const menu = read(file).split('\n').filter(l => /^(const (NAV|SETTINGS|PAGES|MORE) =|  \[')/.test(l)).join('\n');
    const built = new Set([...menu.matchAll(new RegExp(`'(/${base}(?:/[a-z/-]+)?)'`, 'g'))].map(m => m[1]));
    const listed = new Set([...pages.matchAll(new RegExp('`(/' + base + '(?:/[a-z/-]+)?)`', 'g'))].map(m => m[1]));
    assert.ok(built.size > 15, file);
    assert.deepEqual([...listed].sort(), [...built].sort(), file);
  }
});
test('every app screen is listed, and nothing else', () => {
  const app = 'apps/mobile/src/app', built = walk(app).map(f => path.relative(app, f)).filter(f => f.endsWith('.tsx') && !/(^|\/)[_+]/.test(f) && f !== 'index.tsx');
  assert.deepEqual([...pages.matchAll(/`([^`]+\.tsx)`/g)].map(m => m[1]).sort(), built.sort());
});
test('links and file names in the docs resolve', () => {
  const missing = [];
  for (const doc of ['README.md', 'apps/mobile/README.md', 'apps/mobile/API.md', 'backend/engine/attribution/README.md', ...walk('docs').filter(f => f.endsWith('.md'))]) {
    const text = read(doc);
    for (const [, to] of text.matchAll(/\]\((?!https?:|#|mailto:)([^)#\s]+)(?:#[^)]*)?\)/g)) if (!fs.existsSync(path.join(root, path.dirname(doc), to))) missing.push(`${doc}: ${to}`);
    for (const [, to] of text.matchAll(/`((?:apps|backend|database|docs|scripts|shared|tests|content|tools)\/[\w./-]+)`/g)) if (!fs.existsSync(path.join(root, to))) missing.push(`${doc}: ${to}`);
  }
  assert.deepEqual(missing, []);
});
