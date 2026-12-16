// Thin client for the mobile API in API.md. It never formats money or computes figures: it moves JSON and
// turns every failure into an ApiError whose message is safe to show as is.

export class ApiError extends Error {
  status: number;
  code: string;
  field?: string;
  retryAfter?: number;
  /** Files the server no longer holds (410 when a draft is sent). */
  files?: string[];
  constructor(status: number, code: string, message: string, field?: string, retryAfter?: number) {
    super(message);
    this.status = status;
    this.code = code;
    this.field = field;
    this.retryAfter = retryAfter;
  }
}

export type RequestOptions = {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  form?: FormData;
  idempotencyKey?: string;
  text?: boolean;
  signal?: AbortSignal;
};

export type ApiDeps = {
  baseUrl: string;
  appVersion: string;
  getToken: () => Promise<string | null>;
  onUnauthorized?: () => void;
  onUpdateRequired?: () => void;
  /** Swapped in tests. */
  newRequest?: () => XMLHttpRequest;
  fetchImpl?: typeof fetch;
};

export const MESSAGES = {
  offline: 'You are offline. Check your connection and try again.',
  unauthorized: 'Please sign in again.',
  inactive: 'Your creator account is not active. Contact the team.',
  rateLimited: 'Please wait a moment and try again.',
  unavailable: 'We are down for a moment. Try again shortly.',
  server: 'Something went wrong on our side. Try again shortly.',
};

/** True when `have` is older than `min`. Both look like "1.2.3", anything after a space is ignored. */
export function isOlder(have: string, min: string): boolean {
  const parse = (v: string) => v.split(' ')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const a = parse(have);
  const b = parse(min);
  for (let i = 0; i < 3; i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) < (b[i] ?? 0);
  }
  return false;
}

/** Idempotency keys only need to be unique per creator for 24 hours, so Math.random is enough here. */
export function newIdempotencyKey(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

export function createApi(deps: ApiDeps) {
  const doFetch = deps.fetchImpl ?? fetch;

  async function request<T>(path: string, opts: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = {
      Accept: opts.text ? 'text/csv' : 'application/json',
      'X-App-Version': deps.appVersion,
    };
    const token = await deps.getToken();
    if (token) headers.Authorization = `Bearer ${token}`;
    if (opts.idempotencyKey) headers['Idempotency-Key'] = opts.idempotencyKey;
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      body = JSON.stringify(opts.body);
    }

    let res: Response;
    try {
      res = await doFetch(deps.baseUrl + path, { method: opts.method ?? 'GET', headers, body, signal: opts.signal });
    } catch (e) {
      if ((e as Error)?.name === 'AbortError') throw e;
      throw new ApiError(0, 'offline', MESSAGES.offline);
    }

    const min = res.headers.get('X-Min-App-Version');
    if (min && isOlder(deps.appVersion, min)) deps.onUpdateRequired?.();

    if (res.ok) {
      if (res.status === 204) return undefined as T;
      if (opts.text) return (await res.text()) as T;
      const raw = await res.text();
      return (raw ? JSON.parse(raw) : undefined) as T;
    }

    let err: { code?: string; message?: string; field?: string; files?: string[] } = {};
    try {
      err = (await res.json())?.error ?? {};
    } catch {
      // Empty or non-JSON error body. Fall back to the generic message for the status.
    }
    const retry = Number(res.headers.get('Retry-After')) || undefined;
    switch (res.status) {
      case 401:
        deps.onUnauthorized?.();
        throw new ApiError(401, 'unauthorized', MESSAGES.unauthorized);
      case 403:
        throw new ApiError(
          403,
          err.code ?? 'forbidden',
          err.message || (err.code === 'step_up_required' ? 'Enter the code we emailed you.' : MESSAGES.inactive),
        );
      case 429:
        throw new ApiError(429, 'rate_limited', MESSAGES.rateLimited, undefined, retry);
      case 503:
        if (err.code === 'email_off' && err.message) throw new ApiError(503, err.code, err.message);
        throw new ApiError(503, 'unavailable', MESSAGES.unavailable);
    }
    if (res.status >= 500) throw new ApiError(res.status, 'server_error', MESSAGES.server);
    throw Object.assign(new ApiError(res.status, err.code ?? 'invalid_request', err.message || MESSAGES.server, err.field), err.files && { files: err.files });
  }

  /** One file, with progress, which fetch cannot report. The server's own words are kept: they say what to do. */
  async function upload<T>(path: string, file: { uri: string; name: string; type: string }, onProgress: (part: number) => void, signal?: AbortSignal): Promise<T> {
    const token = await deps.getToken();
    if (signal?.aborted) throw new ApiError(0, 'stopped', '');
    return new Promise<T>((resolve, reject) => {
      const x = (deps.newRequest ?? (() => new XMLHttpRequest()))();
      const form = new FormData();
      form.append('media', file as unknown as Blob);
      x.open('POST', deps.baseUrl + path);
      x.setRequestHeader('Accept', 'application/json');
      x.setRequestHeader('X-App-Version', deps.appVersion);
      if (token) x.setRequestHeader('Authorization', `Bearer ${token}`);
      x.upload.onprogress = (e) => { if (e.total > 0) onProgress(Math.min(1, e.loaded / e.total)); };
      x.onerror = () => reject(new ApiError(0, 'offline', MESSAGES.offline));
      x.onabort = () => reject(new ApiError(0, 'stopped', ''));
      x.onload = () => {
        let body: (T & { error?: { code?: string; message?: string } }) | undefined;
        try { body = JSON.parse(x.responseText); } catch { /* not JSON: the status says enough */ }
        if (x.status >= 200 && x.status < 300 && body) return resolve(body);
        if (x.status === 401) { deps.onUnauthorized?.(); return reject(new ApiError(401, 'unauthorized', MESSAGES.unauthorized)); }
        reject(new ApiError(x.status, body?.error?.code ?? 'server_error', body?.error?.message || (x.status === 503 ? MESSAGES.unavailable : MESSAGES.server), undefined, Number(x.getResponseHeader('Retry-After')) || undefined));
      };
      signal?.addEventListener('abort', () => x.abort());
      x.send(form);
    });
  }

  return {
    request,
    upload,
    get: <T>(path: string) => request<T>(path),
    post: <T>(path: string, body: unknown = {}, idempotencyKey?: string) =>
      request<T>(path, { method: 'POST', body, idempotencyKey }),
    put: <T>(path: string, body: unknown) => request<T>(path, { method: 'PUT', body }),
    patch: <T>(path: string, body: unknown) => request<T>(path, { method: 'PATCH', body }),
    del: <T>(path: string) => request<T>(path, { method: 'DELETE' }),
  };
}

export type Api = ReturnType<typeof createApi>;
