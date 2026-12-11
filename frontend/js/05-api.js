/* ====================================================================
   Universal Cashier — frontend
   05-api.js
   The only file that knows how to talk HTTP. Everything else calls
   api.get/post/put/del or one of the named helpers below.

   Rules:
   - Never throws for an offline network: it throws ApiOffline, and
     06-sync.js treats that as "stay offline, keep the outbox".
   - A 4xx/5xx throws ApiError with .status and .body so callers can show
     the server's message.
   ==================================================================== */

class ApiError extends Error {
  constructor(status, body) {
    super((body && (body.error || body.message)) || `HTTP ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.body = body;
  }
}
class ApiOffline extends Error {
  constructor(cause) { super('Tidak bisa menghubungi server'); this.name = 'ApiOffline'; this.cause = cause; }
}

const token = {
  get: () => { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } },
  set: (t) => { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) {} },
};

async function request(method, path, body, { timeout = 8000 } = {}) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), timeout);
  let res;
  try {
    res = await fetch(API_PREFIX + path, {
      method,
      signal: ctl.signal,
      headers: {
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        ...(token.get() ? { Authorization: 'Bearer ' + token.get() } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (e) {
    throw new ApiOffline(e);           // DNS, refused, aborted, CORS, offline
  } finally {
    clearTimeout(timer);
  }
  const text = await res.text();
  let payload = null;
  try { payload = text ? JSON.parse(text) : null; } catch (e) { payload = { error: text }; }
  if (!res.ok) {
    if (res.status === 401) token.set('');
    throw new ApiError(res.status, payload);
  }
  return payload;
}

const api = {
  get: (p, o) => request('GET', p, undefined, o),
  post: (p, b, o) => request('POST', p, b ?? {}, o),
  put: (p, b, o) => request('PUT', p, b ?? {}, o),
  patch: (p, b, o) => request('PATCH', p, b ?? {}, o),
  del: (p, o) => request('DELETE', p, undefined, o),

  /* ---- named endpoints (see docs/API.md) ---- */
  health: () => request('GET', '/health', undefined, { timeout: 3000 }),

  // auth
  loginCashier: (staffId, pin) => api.post('/auth/cashier', { staffId, pin }),
  loginOwner: (password) => api.post('/auth/owner', { password }),
  logout: () => api.post('/auth/logout'),

  // whole-document state (the sync model this app uses — see docs/ARCHITECTURE.md)
  // The shape is checked because a 200 is not proof of talking to this API:
  // a captive-portal hotspot or a static-only deploy happily answers with
  // its own HTML, and feeding that to the app would wipe the local state.
  async pullState(o) {
    const res = await api.get('/state', o);
    if (!res || typeof res !== 'object' || typeof res.rev !== 'number' || !res.state || !res.state.catalog) {
      throw new ApiOffline(new Error('Jawaban /api/state bukan dari server Universal Cashier'));
    }
    return res;
  },
  pushState: (state, rev) => api.put('/state', { state, rev }),

  // outbox flush: the operations a cashier performed while offline
  flushOutbox: (ops) => api.post('/sync/outbox', { ops }),

  // per-resource routes — not used by the current UI, there for when you
  // move a screen off whole-document sync. Examples in docs/API.md.
  products: (pkg) => api.get('/products?pkg=' + pkg),
  transactions: (q = '') => api.get('/transactions' + (q ? '?' + q : '')),
  serverLogs: (q = '') => api.get('/logs' + (q ? '?' + q : '')),
};
