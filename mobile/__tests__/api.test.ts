import { ApiError, createApi, isOlder, MESSAGES, newIdempotencyKey } from '../src/lib/api';

function res(status: number, body?: unknown, headers: Record<string, string> = {}) {
  const text = body === undefined ? '' : typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (k: string) => headers[k] ?? headers[k.toLowerCase()] ?? null },
    text: async () => text,
    json: async () => JSON.parse(text),
  } as unknown as Response;
}

function setup(reply: Response | Error, token: string | null = 'tok_abcdefghijklmnopqrstuvwxyz') {
  const fetchImpl = jest.fn(async () => {
    if (reply instanceof Error) throw reply;
    return reply;
  });
  const onUnauthorized = jest.fn();
  const onUpdateRequired = jest.fn();
  const api = createApi({ baseUrl: 'https://x.test/api/m/v1', appVersion: '1.0.0 (1)', getToken: async () => token, fetchImpl, onUnauthorized, onUpdateRequired });
  return { api, fetchImpl, onUnauthorized, onUpdateRequired };
}

const caught = async (p: Promise<unknown>) => {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error('expected a rejection');
};

describe('api client', () => {
  it('sends the Preview header on every request instead of reading a creator token', async () => {
    const fetchImpl = jest.fn(async () => res(200, {}));
    const getToken = jest.fn(async () => 'real-creator-token');
    const api = createApi({ baseUrl: '/api/m/v1', appVersion: '1.0.0', getToken, getPreviewToken: () => 'signed.preview', fetchImpl });
    await api.get('/me');
    await api.post('/links', {});
    for (const [, init] of fetchImpl.mock.calls as unknown as [string, RequestInit][]) {
      expect(init.headers).toMatchObject({ Authorization: 'Preview signed.preview' });
    }
    expect(getToken).not.toHaveBeenCalled();
  });
  it('sends bearer token, app version and JSON body', async () => {
    const { api, fetchImpl } = setup(res(200, { ok: 1 }));
    await expect(api.post('/links', { label: 'Bio' })).resolves.toEqual({ ok: 1 });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://x.test/api/m/v1/links');
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"label":"Bio"}');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer tok_abcdefghijklmnopqrstuvwxyz', 'X-App-Version': '1.0.0 (1)', 'Content-Type': 'application/json; charset=utf-8' });
  });

  it('omits Authorization when signed out', async () => {
    const { api, fetchImpl } = setup(res(202, { message: 'm' }), null);
    await api.post('/auth/magic-link', { email: 'a@b.co' });
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].headers).not.toHaveProperty('Authorization');
  });

  it('passes the Idempotency-Key header', async () => {
    const { api, fetchImpl } = setup(res(201, { id: '5' }));
    await api.post('/payouts/request', {}, 'key-1');
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ 'Idempotency-Key': 'key-1' });
  });

  it('returns undefined for 204', async () => {
    const { api } = setup(res(204));
    await expect(api.post('/auth/sign-out')).resolves.toBeUndefined();
  });

  it('keeps the server message and field on 4xx', async () => {
    const { api } = setup(res(409, { error: { code: 'conflict', message: 'This post has already been submitted.', field: 'url' } }));
    const e = await caught(api.post('/campaigns/3/submit', {}));
    expect(e).toBeInstanceOf(ApiError);
    expect(e).toMatchObject({ status: 409, code: 'conflict', message: 'This post has already been submitted.', field: 'url' });
  });

  it('signs out on 401, even with an empty body', async () => {
    const { api, onUnauthorized } = setup(res(401));
    const e = await caught(api.get('/me'));
    expect(e.code).toBe('unauthorized');
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it('maps 429 with Retry-After, 503 and 500 to safe messages', async () => {
    let e = await caught(setup(res(429, undefined, { 'Retry-After': '12' })).api.get('/home'));
    expect(e).toMatchObject({ code: 'rate_limited', retryAfter: 12, message: MESSAGES.rateLimited });
    e = await caught(setup(res(503, '<html>')).api.get('/home'));
    expect(e).toMatchObject({ code: 'unavailable', message: MESSAGES.unavailable });
    e = await caught(setup(res(500, { error: { code: 'server_error', message: 'stack trace at db.js:12' } })).api.get('/home'));
    expect(e.message).toBe(MESSAGES.server);
  });

  it('reports inactive creators and step-up on 403', async () => {
    let e = await caught(setup(res(403, { error: { code: 'forbidden' } })).api.get('/home'));
    expect(e.message).toBe(MESSAGES.inactive);
    e = await caught(setup(res(403, { error: { code: 'step_up_required', message: 'Enter the code.' } })).api.put('/payout-details', {}));
    expect(e).toMatchObject({ code: 'step_up_required', message: 'Enter the code.' });
  });

  it('turns a network failure into an offline error', async () => {
    const e = await caught(setup(new TypeError('Network request failed')).api.get('/home'));
    expect(e).toMatchObject({ status: 0, code: 'offline' });
  });

  it('asks for an update when X-Min-App-Version is newer', async () => {
    const { api, onUpdateRequired } = setup(res(200, {}, { 'X-Min-App-Version': '1.2.0' }));
    await api.get('/home');
    expect(onUpdateRequired).toHaveBeenCalled();
  });

  it('reads CSV as text', async () => {
    const { api, fetchImpl } = setup(res(200, '"date"\n'));
    await expect(api.request('/ledger.csv', { text: true })).resolves.toBe('"date"\n');
    expect((fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1].headers).toMatchObject({ Accept: 'text/csv' });
  });
});

describe('helpers', () => {
  it('compares versions', () => {
    expect(isOlder('1.0.0 (42)', '1.0.1')).toBe(true);
    expect(isOlder('1.10.0', '1.9.9')).toBe(false);
    expect(isOlder('2.0.0', '2.0.0')).toBe(false);
  });
  it('makes v4 style idempotency keys that differ', () => {
    const a = newIdempotencyKey();
    expect(a).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(newIdempotencyKey()).not.toBe(a);
  });
});
