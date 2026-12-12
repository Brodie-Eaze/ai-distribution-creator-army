const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { EventEmitter } = require('node:events');
const { mediaType, saveMedia, serveMedia } = require('../backend/lib/uploads');
const { forAudience } = require('../backend/lib/hub');

const box = (brand, n = 64) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftyp' + brand, 'latin1'), Buffer.alloc(n)]);

test('media: video brands pass, HEIC and AVIF photos do not', () => {
  assert.equal(mediaType(box('isom')), 'mp4');
  assert.equal(mediaType(box('qt  ')), 'mov');
  assert.equal(mediaType(box('heic')), null);
  assert.equal(mediaType(box('avif')), null);
});

test('media: saved by content hash and served with byte ranges', async () => {
  const env = { UPLOADS_DIR: fs.mkdtempSync(path.join(os.tmpdir(), 'media-')) };
  const buf = box('isom', 1000), m = await saveMedia(env, buf);
  assert.match(m.url, /^\/media\/[a-f0-9]{40}\.mp4$/); assert.equal(m.kind, 'video');
  const name = m.url.slice(7);
  const res = Object.assign(new (require('node:stream').PassThrough)(), { writeHead(s, h) { this.status = s; this.h = h; } });
  const chunks = []; res.on('data', c => chunks.push(c));
  assert.equal(await serveMedia(env, { method: 'GET', headers: { range: 'bytes=0-9' } }, res, name, 'mp4'), true);
  await new Promise(r => res.on('end', r));
  assert.equal(res.status, 206); assert.equal(res.h['Content-Range'], `bytes 0-9/${buf.length}`);
  assert.deepEqual(Buffer.concat(chunks), buf.subarray(0, 10));
  assert.equal(await serveMedia(env, { method: 'GET', headers: {} }, new EventEmitter(), 'f'.repeat(40) + '.mp4', 'mp4'), false);
});

test('content kit: a creator sees their niche and everyone items, media first', () => {
  const list = [{ id: 1, section: 'Men 25 to 35' }, { id: 2, section: '' }, { id: 3, section: 'Corporate women 28 to 35', media_url: '/m' }, { id: 4, section: 'Anyone', media_url: '/m' }];
  assert.deepEqual(forAudience(list, 'Men 25 to 35').map(i => i.id), [4, 1, 2]);
  assert.deepEqual(forAudience(list, '').map(i => i.id), [3, 4, 1, 2]);
});
