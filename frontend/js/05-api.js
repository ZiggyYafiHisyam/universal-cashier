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

async function request(method, path, body, { timeout = 10000 } = {}) {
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
    // a wrong PIN / password at login is a 401 too: that must not sign this device out
    if (res.status === 401 && !path.startsWith('/auth/') && path !== '/setup') token.set('');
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
  health: () => request('GET', '/health', undefined, { timeout: 4000 }),

  // before login: shop name, brand, cashier list, setup status
  async publicInfo(o) {
    const res = await api.get('/public', o);
    // a 200 is not proof of talking to this API: a captive-portal hotspot
    // answers with its own HTML. Treat anything else as "offline".
    if (!res || typeof res !== 'object' || typeof res.dbId !== 'string' || typeof res.setup !== 'boolean') {
      throw new ApiOffline(new Error('Jawaban /api/public bukan dari server Universal Cashier'));
    }
    return res;
  },
  setup: (body) => api.post('/setup', body, { timeout: 15000 }),

  // auth
  loginCashier: (staffId, pin, pkg) => api.post('/auth/cashier', { staffId, pin, pkg }, { timeout: 12000 }),
  loginOwner: (email, password, remember) => api.post('/auth/owner', { email, password, remember: !!remember }, { timeout: 12000 }),
  logout: () => api.post('/auth/logout'),

  // delta sync (06-sync.js, docs/ARCHITECTURE.md)
  async pullState(since, dbId, o) {
    const q = since === undefined || since === null ? '' : `?since=${since}&dbId=${encodeURIComponent(dbId || '')}`;
    const res = await api.get('/state' + q, { timeout: 20000, ...o });
    if (!res || typeof res !== 'object' || typeof res.version !== 'number' || (res.full && !res.state)) {
      throw new ApiOffline(new Error('Jawaban /api/state bukan dari server Universal Cashier'));
    }
    return res;
  },
  pushState: (body) => api.patch('/state', body, { timeout: 30000 }),

  // outbox flush: receipts for what a till did while offline
  flushOutbox: (ops) => api.post('/sync/outbox', { ops }),

  // owner administration (needs a connection)
  addStaff: (body) => api.post('/staff', body),
  updateStaff: (id, body) => api.patch('/staff/' + encodeURIComponent(id), body),
  deleteStaff: (id) => api.del('/staff/' + encodeURIComponent(id)),
  changeOwner: (body) => api.post('/settings/password', body, { timeout: 15000 }),     // { current, password?, email? }
  setPackages: (packages, names) => api.put('/settings/packages', { packages, names }),
  serverLogs: (q = '') => api.get('/logs/server' + (q ? '?' + q : '')),

  // per-resource routes — not used by the current UI. Examples in docs/API.md.
  products: (pkg) => api.get('/products?pkg=' + pkg),
  transactions: (q = '') => api.get('/transactions' + (q ? '?' + q : '')),
};
