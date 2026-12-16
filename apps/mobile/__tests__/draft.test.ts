import { ApiError, createApi } from '../src/lib/api';
import { blocked, blockedEach, moved, sendBody, sendEach, uploader, type Slide } from '../src/lib/draft';

const slide = (key: string, o: Partial<Slide> = {}): Slide => ({ key, kind: 'image', uri: 'file:///' + key, type: 'image/jpeg', label: key + '.jpg', state: 'waiting', ...o });
const tick = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };

function rig(answer: (name: string, n: number, signal?: AbortSignal) => Promise<{ name: string; kind: 'image' | 'video' }>) {
  let list: Slide[] = [], going = 0, most = 0, n = 0;
  const removed: string[] = [];
  const api = {
    upload: jest.fn(async (_p: string, f: { name: string }, _on: (x: number) => void, signal?: AbortSignal) => { most = Math.max(most, ++going); try { return await answer(f.name, ++n, signal); } finally { going--; } }),
    post: jest.fn(async (_p: string, b: { name: string }) => { removed.push(b.name); }),
  };
  const up = uploader(api as never, (l) => { list = l; }, async () => {});
  return { up, api, removed, list: () => list, most: () => most };
}

describe('files going up', () => {
  it('sends one at a time, in order, and keeps the order chosen', async () => {
    const r = rig(async (f) => ({ name: 'srv-' + f, kind: 'image' }));
    r.up.add([slide('a'), slide('b'), slide('c')]); r.up.move('c', 0); await tick(); await tick();
    expect(r.most()).toBe(1);
    expect(r.list().map((s) => [s.key, s.state, s.name])).toEqual([['c', 'done', 'srv-c.jpg'], ['a', 'done', 'srv-a.jpg'], ['b', 'done', 'srv-b.jpg']]);
  });

  it('a failed file says why, does not stop the rest, and goes up on Try again', async () => {
    let bad = true;
    const r = rig(async (f) => { if (f === 'a.jpg' && bad) throw new ApiError(413, 'too_large', 'Files can be up to 100 MB.'); return { name: f, kind: 'image' }; });
    r.up.add([slide('a'), slide('b')]); await tick();
    expect(r.list().map((s) => [s.state, s.error])).toEqual([['failed', 'Files can be up to 100 MB.'], ['done', undefined]]);
    bad = false; r.up.retry('a'); await tick();
    expect(r.list().map((s) => s.state)).toEqual(['done', 'done']);
  });

  it('waits its turn when the server is still closing the last one, then gives up with its words', async () => {
    const busy = () => new ApiError(409, 'conflict', 'Your last upload is still coming in.');
    const once = rig(async (f, n) => { if (n === 1) throw busy(); return { name: f, kind: 'image' }; });
    once.up.add([slide('a')]); await tick(); expect(once.list()[0].state).toBe('done');
    const never = rig(async () => { throw busy(); });
    never.up.add([slide('a')]); await tick(); expect(never.api.upload).toHaveBeenCalledTimes(3); expect(never.list()[0].error).toBe('Your last upload is still coming in.');
  });

  it('taking a file out stops it and deletes it from the server, but never one another slide still uses', async () => {
    let stopped = false;
    const r = rig((f, _n, signal) => f === 'slow.jpg' ? new Promise((_ok, no) => signal!.addEventListener('abort', () => { stopped = true; no(new ApiError(0, 'stopped', '')); })) : Promise.resolve({ name: 'same.jpg', kind: 'image' }));
    r.up.add([slide('slow'), slide('a'), slide('b')]); await tick(); r.up.remove('slow'); await tick(); await tick();
    expect(stopped).toBe(true);
    expect(r.list().map((s) => [s.key, s.state, s.error])).toEqual([['a', 'done', undefined], ['b', 'failed', 'This file is already in there.']]);
    r.up.remove('b'); expect(r.removed).toEqual([]); r.up.remove('a'); expect(r.removed).toEqual(['same.jpg']);
  });

  it('files the server lost go up again if the phone has them', async () => {
    const r = rig(async (f) => ({ name: f, kind: 'image' }));
    r.up.add([slide('a'), { key: 'old', kind: 'image', name: 'old.png', state: 'done' }]); await tick(); r.up.lost(['a.jpg', 'old.png']); await tick();
    expect(r.list().map((s) => s.state)).toEqual(['done', 'failed']); expect(r.api.upload).toHaveBeenCalledTimes(2);
  });

  it('leaving takes back what went up, not the files of the last version', async () => {
    const r = rig(async (f) => ({ name: f, kind: 'image' }));
    r.up.add([{ key: 'old', kind: 'image', name: 'old.png', state: 'done' }, slide('a')]); await tick(); r.up.clear();
    expect(r.list()).toEqual([]); expect(r.removed).toEqual(['a.jpg']);
  });
});

describe('sending', () => {
  const done = [slide('a', { state: 'done', name: '1.jpg' }), slide('b', { state: 'done', name: '2.jpg' })];
  it('Send is off until everything is in place', () => {
    expect(blocked([], 'x', [], [])).toBe('Add a video or photo');
    expect(blocked([slide('a', { state: 'failed' }), ...done], 'x', [], [])).toMatch(/Try again or remove/);
    expect(blocked([slide('a', { state: 'going' })], 'x', [], [])).toBe('Your files are going up');
    expect(blocked(done, '  ', [], [])).toBe('Add a caption');
    expect(blocked(done, 'x', ['one', 'two'], [true])).toBe('Tick each change');
    expect(blocked(done, 'x', ['one', 'two'], [true, true])).toBe('');
  });
  it('names the files in order, with the piece or the place and every change ticked', () => {
    expect(sendBody(moved(done, 'b', 0), { item: '7', platform: 'x', caption: 'c', note: '', changes: ['one', 'two'] })).toEqual({ item: '7', media: ['2.jpg', '1.jpg'], caption: 'c', note: '', fixed_0: 'on', fixed_1: 'on' });
    expect(sendBody(done, { platform: 'tiktok', caption: 'c', note: 'n', changes: [] })).toEqual({ platform: 'tiktok', media: ['1.jpg', '2.jpg'], caption: 'c', note: 'n' });
  });
});

describe('one upload', () => {
  const go = (status: number, text: string, extra: Record<string, string> = {}) => {
    const x = { upload: {} as { onprogress?: (e: { loaded: number; total: number }) => void }, status, responseText: text, headers: {} as Record<string, string>, open: jest.fn(), setRequestHeader(k: string, v: string) { this.headers[k] = v; }, getResponseHeader: (k: string) => extra[k] ?? null, abort: jest.fn(), onload: () => {}, onerror: () => {}, onabort: () => {}, send() { this.upload.onprogress?.({ loaded: 5, total: 10 }); if (status) this.onload(); else this.onerror(); } };
    const out = jest.fn(), seen: number[] = [], api = createApi({ baseUrl: 'https://x.test/api/m/v1', appVersion: '1', getToken: async () => 'tok', onUnauthorized: out, newRequest: () => x as unknown as XMLHttpRequest });
    return { x, out, seen, p: api.upload<{ name: string }>('/plan/media', { uri: 'file:///a', name: 'a.jpg', type: 'image/jpeg' }, (n) => seen.push(n)) };
  };
  it('carries the session and reports progress', async () => {
    const r = go(200, '{"name":"1.jpg"}'); await expect(r.p).resolves.toEqual({ name: '1.jpg' }); expect(r.x.headers.Authorization).toBe('Bearer tok'); expect(r.seen).toEqual([0.5]);
  });
  it('keeps the server\'s words and the wait', async () => {
    await expect(go(429, '{"error":{"code":"rate_limited","message":"Too many uploads in the last hour. Try again later."}}', { 'Retry-After': '3500' }).p).rejects.toMatchObject({ status: 429, message: 'Too many uploads in the last hour. Try again later.', retryAfter: 3500 });
    await expect(go(502, '<html>').p).rejects.toMatchObject({ status: 502, code: 'server_error' }); await expect(go(0, '').p).rejects.toMatchObject({ code: 'offline' });
  });
  it('signs out on 401', async () => { const r = go(401, '{}'); await expect(r.p).rejects.toMatchObject({ status: 401 }); expect(r.out).toHaveBeenCalled(); });
});

describe('a batch of separate posts', () => {
  const three = () => ['a', 'b', 'c'].map((k) => slide(k, { state: 'done', name: k, caption: 'Words ' + k }));
  const run = async (answer: (s: Slide) => Promise<unknown>) => {
    const tried: string[] = [], sent: string[] = [], missed: string[][] = [];
    const ok = await sendEach(three(), (s) => { tried.push(s.key); return answer(s); }, (k) => sent.push(k), (k, why) => missed.push([k, why]));
    return { ok, tried, sent, missed };
  };

  it('needs a file, every upload finished, and words for each post', () => {
    expect(blockedEach([])).not.toBe('');
    expect(blockedEach([slide('a', { caption: 'x' })])).not.toBe('');
    expect(blockedEach([slide('a', { state: 'done', name: 'a', caption: ' ' }), slide('b', { state: 'done', name: 'b' })])).toBe('Add 2 captions');
    expect(blockedEach(three())).toBe('');
  });

  it('one refused post is named with its reason and the rest still go', async () => {
    expect(await run(async (s) => { if (s.key === 'b') throw new ApiError(409, 'conflict', 'That file is gone.'); }))
      .toEqual({ ok: 2, tried: ['a', 'b', 'c'], sent: ['a', 'c'], missed: [['b', 'That file is gone.']] });
  });

  it('signed out, offline, over a limit or a server fault stops the run, and nothing unsent is called sent', async () => {
    for (const status of [0, 401, 429, 503]) {
      const r = await run(async (s) => { if (s.key === 'b') throw new ApiError(status, 'x', 'No.'); });
      expect([status, r.ok, r.tried, r.sent]).toEqual([status, 1, ['a', 'b'], ['a']]);
    }
  });

  it('a sent post leaves the list and its file is not let go', async () => {
    const r = rig(async (f) => ({ name: 'srv-' + f, kind: 'image' }));
    r.up.add([slide('a'), slide('b')]); await tick(); r.up.sent('a');
    expect(r.list().map((s) => s.key)).toEqual(['b']); expect(r.removed).toEqual([]);
  });

  it('a full server is waited out, well past the three tries for a busy one', async () => {
    const r = rig(async (f, n) => { if (n < 10) throw new ApiError(503, 'busy', 'Busy.'); return { name: f, kind: 'image' }; });
    r.up.add([slide('a')]); for (let i = 0; i < 10; i++) await tick();
    expect(r.list()[0].state).toBe('done'); expect(r.api.upload).toHaveBeenCalledTimes(10);
  });
});
