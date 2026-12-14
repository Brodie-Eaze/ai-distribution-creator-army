const test = require('node:test'), assert = require('node:assert');
const crypto = require('node:crypto'), fs = require('node:fs');
const views = require('../apps/creator-portal/backend/hub-views');
const paths = require('../backend/paths');

// A fixed ?v= kept yesterday's sign-in styles in browsers for a day after a deploy (the seam the owner kept seeing).
test('both sign-in pages link signin.css by its content hash', () => {
  const hash = crypto.createHash('sha1').update(fs.readFileSync(paths.frontendFile('signin.css'))).digest('hex').slice(0, 10);
  for (const html of [views.adminLogin('', 'tok'), views.login({ csrf: 'tok' })]) {
    assert.match(html, new RegExp(`href="/signin\\.css\\?v=${hash}"`));
    assert.match(html, /theme-color" content="#09090b"/);
  }
});
