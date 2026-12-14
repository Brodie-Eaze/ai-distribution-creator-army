// GET /get-app: the one download link. Phones go to their store once the owner sets the store URL; everything else gets the page.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const getApp = require('../apps/creator-portal/backend/get-app');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Mobile Safari/537.36';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15';
const IOS = 'https://apps.apple.com/au/app/ai-distribution/id1234567890', PLAY = 'https://play.google.com/store/apps/details?id=com.aidistribution.creators';
const env = (extra = {}) => ({ PUBLIC_URL: 'https://creators.example.test', ...extra });

test('a phone goes straight to its store when the store link is set', () => {
  const e = env({ IOS_APP_URL: IOS, ANDROID_APP_URL: PLAY });
  assert.deepEqual(getApp.route(e, IPHONE), { redirect: IOS });
  assert.deepEqual(getApp.route(e, IPAD), { redirect: IOS }, 'an iPad that reports as a Mac');
  assert.deepEqual(getApp.route(e, ANDROID), { redirect: PLAY });
});

test('a computer gets the page: a QR of /get-app and both store buttons', () => {
  const { html, redirect } = getApp.route(env({ IOS_APP_URL: IOS, ANDROID_APP_URL: PLAY }), MAC);
  assert.equal(redirect, undefined);
  assert.match(html, /<svg[^>]+aria-label="Scan to get the app"/);
  assert.ok(html.includes(`href="${IOS}">App Store</a>`)); assert.ok(html.includes(`href="${PLAY.replace(/&/g, '&amp;')}">Google Play</a>`));
  assert.doesNotMatch(html, /coming soon/); assert.doesNotMatch(html, /[–—]/);
});

test('with no store link yet nothing redirects and the page opens the web app', () => {
  for (const ua of [IPHONE, ANDROID, MAC]) {
    const r = getApp.route(env(), ua);
    assert.equal(r.redirect, undefined); assert.match(r.html, /href="\/app\/">Open the web app</); assert.doesNotMatch(r.html, /<svg[^>]+Scan to get the app|App Store|Google Play/);
  }
  // Only the matching store redirects: an iPhone with just the Play link set sees the page with that button.
  const only = getApp.route(env({ ANDROID_APP_URL: PLAY }), IPHONE);
  assert.equal(only.redirect, undefined); assert.match(only.html, />Google Play</); assert.doesNotMatch(only.html, />App Store</);
});

test('an http, non-store or malformed URL is ignored', () => {
  for (const bad of ['http://apps.apple.com/app/id1', 'https://evil.example/apps.apple.com', 'https://apps.apple.com.evil.example/x', 'javascript:alert(1)', 'not a url', 'https://play.google.com/x'])
    assert.equal(getApp.stores({ IOS_APP_URL: bad }).ios, '', bad);
  assert.equal(getApp.stores({ ANDROID_APP_URL: 'https://apps.apple.com/x' }).android, '', 'each variable only takes its own store');
  const r = getApp.route(env({ IOS_APP_URL: 'http://apps.apple.com/app/id1', ANDROID_APP_URL: 'https://evil.example/' }), IPHONE);
  assert.equal(r.redirect, undefined); assert.match(r.html, /Open the web app/);
});
