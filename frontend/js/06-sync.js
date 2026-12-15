/* ====================================================================
   Universal Cashier — frontend
   06-sync.js
   Offline-first sync with the server (see docs/ARCHITECTURE.md).

   The till keeps the whole working set in `S` and in localStorage, so it
   keeps selling when the internet drops. Keeping it in step with the
   server is delta-based in both directions:

     push   only the records this device changed       PATCH /api/state
     pull   only what changed on the server since N    GET   /api/state?since=N

   How "changed" is known
   ----------------------
   SY (persisted under SYNC_KEY) remembers, per record, a hash of the
   version the server last confirmed. A record whose current hash differs
   is a local change to push; a server record that differs from SY is
   someone else's change to take in. When BOTH changed (another till sold
   the same product), resolveRow() merges them — e.g. stock becomes
   server stock + this till's own movement since the last sync — and the
   result is pushed again.

   save() stays synchronous (it is called from ~100 places): it writes
   localStorage at once and schedules a push.
   ==================================================================== */

/* Mirror of backend/src/db/collections.js — keep the two in step. */
const SYNC_COLLS = [
  { name: 'staff', path: ['staff'], serverOnly: true },
  { name: 'stations', path: ['stations'] },
  { name: 'product.store', path: ['catalog', 'store'], stock: true },
  { name: 'product.service', path: ['catalog', 'service'], stock: true },
  { name: 'ingredient.store', path: ['ingredients', 'store'], stock: true },
  { name: 'ingredient.service', path: ['ingredients', 'service'], stock: true },
  { name: 'tx', path: ['tx'], time: 'at', appendOnly: true },
  { name: 'shifts', path: ['shifts'], time: 'openAt', appendOnly: true },
  { name: 'sessions', path: ['sessions'], time: 'startAt' },
  { name: 'requests', path: ['requests'], time: 'at', appendOnly: true },
  { name: 'restocks', path: ['restocks'], time: 'at', appendOnly: true },
  { name: 'opnames', path: ['opnames'], time: 'at', appendOnly: true },
  { name: 'held', path: ['held'], time: 'at' },
  { name: 'logs', path: ['logs'], time: 'at', desc: true, appendOnly: true },
];
const CBY = Object.fromEntries(SYNC_COLLS.map((c) => [c.name, c]));
const SYNC_DOCS = ['biz', 'brand', 'rates', 'happy', 'equip', 'seq'];
const OWNER_DOCS = ['biz', 'brand', 'rates', 'happy', 'equip'];
const DEVICE_KEYS = ['pkg', 'theme', 'night', 'density', 'showPics', 'session', 'outbox', 'offlineManual', 'lastSync'];
const MAX_BATCH = 2_500_000;          // bytes per push; Vercel refuses bodies over 4.5MB

let SY = freshSync();
let PUB = null;                       // last /api/public answer
let netDown = false;
let pushing = false, pushAgain = false, pulling = false, retries = 0;
let pushT = null, flushT = null;

function freshSync(dbId = null) { return { dbId, ver: 0, rows: {}, docs: {}, stock: {} }; }

const hasToken = () => !!token.get();
const isOnline = () => !!S && !S.offlineManual && !netDown && navigator.onLine !== false;
const canSync = () => !IS_DISPLAY && isOnline() && hasToken() && !!SY.dbId;   // the customer display only reads
const pickKeys = (o, keys) => keys.reduce((a, k) => { if (o && o[k] !== undefined) a[k] = o[k]; return a; }, {});
const rk = (coll, id) => coll + '|' + id;

/* cyrb53: a fast 53-bit string hash. Only used to tell "same as the
   server's copy" from "changed" — never for anything secret. */
function hashStr(str) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
const hashOf = (v) => hashStr(JSON.stringify(v ?? null));
/* key-order independent equality, for "did the server send anything new" */
const stable = (v) => (v && typeof v === 'object' ? (Array.isArray(v) ? '[' + v.map(stable).join(',') + ']' : '{' + Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => JSON.stringify(k) + ':' + stable(v[k])).join(',') + '}') : JSON.stringify(v ?? null));

function collArr(c, doc = S) {
  let o = doc;
  for (let i = 0; i < c.path.length - 1; i++) { if (!o[c.path[i]] || typeof o[c.path[i]] !== 'object') o[c.path[i]] = {}; o = o[c.path[i]]; }
  const last = c.path[c.path.length - 1];
  if (!Array.isArray(o[last])) o[last] = [];
  return o[last];
}
function sortColl(c) {
  if (!c.time) return;
  const arr = collArr(c);
  arr.sort((a, b) => (c.desc ? (b[c.time] || 0) - (a[c.time] || 0) : (a[c.time] || 0) - (b[c.time] || 0)));
}

/* a transaction is "synced" when the server holds exactly this version */
const txSynced = (t) => SY.rows[rk('tx', t.id)] === hashOf(t);

/* ---------------- local snapshot ---------------- */
function saveLocal() {
  if (IS_DISPLAY) return true;          // a second tab of the till: never overwrite the till's copy
  try {
    localStorage.setItem(KEY, JSON.stringify(S));
    localStorage.setItem(SYNC_KEY, JSON.stringify(SY));
    return true;
  } catch (e) {
    toast('Penyimpanan perangkat penuh/terblokir — data tetap dikirim ke server bila online', 'danger');
    return false;
  }
}

/* The function every mutation in the app calls. Keep it synchronous. */
function save() {
  pendingMemo.at = 0;
  const ok = saveLocal();
  schedulePush();
  return ok;
}

/* ---------------- what this device changed ---------------- */
/* Scan S against SY. forPush limits it to what this role may send. */
function scanLocal(forPush) {
  const owner = isOwner();
  const out = { set: {}, upsert: {}, remove: {}, rows: [], dels: [], docs: [], count: 0 };
  const present = new Set();
  for (const c of SYNC_COLLS) {
    if (c.serverOnly) continue;                       // staff: changed through /api/staff only
    for (const rec of collArr(c)) {
      if (!rec || rec.id === undefined || rec.id === null) continue;
      const k = rk(c.name, rec.id);
      present.add(k);
      const h = hashOf(rec);
      if (SY.rows[k] === h) continue;
      out.rows.push({ c, rec, k, h, baseStock: SY.stock[k] });
    }
  }
  for (const k of Object.keys(SY.rows)) {
    if (present.has(k)) continue;
    const c = CBY[k.slice(0, k.indexOf('|'))];
    if (!c || c.appendOnly || c.serverOnly) continue;
    out.dels.push({ c, id: k.slice(k.indexOf('|') + 1), k });
  }
  for (const key of SYNC_DOCS) {
    if (forPush && !owner && OWNER_DOCS.includes(key)) continue;
    const h = hashOf(S[key]);
    if (SY.docs[key] !== h) out.docs.push({ key, h, value: S[key] });
  }
  out.count = out.rows.length + out.dels.length + out.docs.length;
  return out;
}

/* Split a scan into request-sized batches. */
function batches(scan) {
  const list = [];
  let cur = { set: {}, upsert: {}, remove: {}, parts: [], size: 0 };
  const flush = () => { if (cur.parts.length) list.push(cur); cur = { set: {}, upsert: {}, remove: {}, parts: [], size: 0 }; };
  for (const d of scan.docs) { cur.set[d.key] = d.value; cur.parts.push(['doc', d]); cur.size += JSON.stringify(d.value ?? null).length; }
  for (const d of scan.dels) { (cur.remove[d.c.name] ||= []).push(d.id); cur.parts.push(['del', d]); }
  for (const r of scan.rows) {
    const size = JSON.stringify(r.rec).length;
    if (cur.size + size > MAX_BATCH && cur.parts.length) flush();
    (cur.upsert[r.c.name] ||= []).push(r.rec);
    cur.parts.push(['row', r]);
    cur.size += size;
  }
  flush();
  return list;
}

/* The server accepted a batch: it is now the confirmed version. */
function acceptSent(batch) {
  for (const [kind, p] of batch.parts) {
    if (kind === 'doc') SY.docs[p.key] = p.h;
    else if (kind === 'del') { delete SY.rows[p.k]; delete SY.stock[p.k]; }
    else { SY.rows[p.k] = p.h; if (p.c.stock) SY.stock[p.k] = Number(p.rec.stock) || 0; }
  }
}

/* ---------------- merging someone else's change ---------------- */
const TX_RANK = { paid: 0, void_pending: 1, voided: 2 };
const furtherShift = (a, b) => (a.verified ? a : b.verified ? b : a.closeAt ? a : b.closeAt ? b : a);
const furtherRequest = (a, b) => (a.status !== 'pending' ? a : b.status !== 'pending' ? b : a);
const round3 = (n) => Math.round(n * 1000) / 1000;

/* srv: the server's record, loc: this device's unsynced record,
   baseStock: the stock the server had when this device last synced it */
function resolveRow(c, srv, loc, baseStock) {
  if (c.stock) {
    const mine = baseStock === undefined ? 0 : (Number(loc.stock) || 0) - baseStock;
    const fields = isOwner() ? loc : srv;            // only the owner edits product details
    return { ...fields, stock: Math.max(0, round3((Number(srv.stock) || 0) + mine)) };
  }
  switch (c.name) {
    case 'tx': return (TX_RANK[loc.status] || 0) > (TX_RANK[srv.status] || 0) ? loc : srv;
    case 'shifts': return furtherShift(srv, loc);
    case 'requests': return furtherRequest(srv, loc);
    case 'logs': case 'staff': return srv;
    default: return loc;                              // sessions, held, stations: this device's edit
  }
}
function resolveDoc(key, srv, loc) {
  if (key === 'seq') {
    const out = { ...(srv || {}) };
    for (const [k, v] of Object.entries(loc || {})) out[k] = Math.max(v, out[k] || 0);
    return out;
  }
  return loc;
}

function normDocC(key, v) {
  if (key === 'biz' && v && typeof v === 'object') {
    // older data has no `packages`: it was set up before the choice existed (= both)
    return { ...v, packages: Array.isArray(v.packages) ? v.packages.filter((p) => p === 'store' || p === 'service') : ['store', 'service'] };
  }
  if (key === 'brand') {
    const b = v && typeof v === 'object' ? v : {};
    for (const pk of ['store', 'service']) b[pk] = { ...defaultBrand()[pk], ...(b[pk] || {}) };
    return b;
  }
  if (v === undefined || v === null) return emptyState()[key];
  return v;
}

function setBase(c, k, rec) {
  SY.rows[k] = hashOf(rec);
  if (c.stock) SY.stock[k] = Number(rec.stock) || 0;
}

/* Take one server record into S. Returns true when S visibly changed. */
function takeRow(c, rec, touched) {
  const arr = collArr(c);
  const k = rk(c.name, rec.id);
  const i = arr.findIndex((x) => x && x.id === rec.id);
  const local = i >= 0 ? arr[i] : null;
  const base = SY.rows[k];
  const localChanged = local ? hashOf(local) !== base : base !== undefined && !c.appendOnly && !c.serverOnly;
  let next = rec;
  if (localChanged && !c.serverOnly) next = local ? resolveRow(c, rec, local, SY.stock[k]) : null;   // null: deleted here, keep it deleted
  setBase(c, k, rec);
  if (next === null) return false;
  if (local && stable(local) === stable(next)) { arr[i] = next; return false; }
  if (i >= 0) arr[i] = next; else { arr.push(next); touched.add(c); }
  return true;
}

/* Apply GET /api/state?since=N (or a PATCH answer). */
function applyChanges(res) {
  let changed = false;
  const touched = new Set();
  for (const [key, v0] of Object.entries(res.set || {})) {
    if (!SYNC_DOCS.includes(key)) continue;
    const v = normDocC(key, v0);
    const mineChanged = SY.docs[key] !== undefined && hashOf(S[key]) !== SY.docs[key];
    const next = mineChanged ? resolveDoc(key, v, S[key]) : v;
    if (stable(S[key]) !== stable(next)) changed = true;
    S[key] = next;
    SY.docs[key] = hashOf(v);
  }
  for (const [coll, rows] of Object.entries(res.rows || {})) {
    const c = CBY[coll];
    if (!c) continue;
    for (const rec of rows) if (rec && rec.id !== undefined && takeRow(c, rec, touched)) changed = true;
  }
  for (const [coll, ids] of Object.entries(res.removed || {})) {
    const c = CBY[coll];
    if (!c) continue;
    const arr = collArr(c);
    for (const id of ids) {
      const k = rk(coll, id);
      const i = arr.findIndex((x) => x && x.id === id);
      const mine = i >= 0 && hashOf(arr[i]) !== SY.rows[k] && !c.serverOnly;
      if (i >= 0 && !mine) { arr.splice(i, 1); changed = true; }
      delete SY.rows[k]; delete SY.stock[k];
    }
  }
  touched.forEach(sortColl);
  SY.ver = Math.max(SY.ver, res.version);
  if (res.dbId) SY.dbId = res.dbId;
  return changed;
}

/* Replace the working set with GET /api/state (first load, or after a
   long time offline). Unsynced local work on the SAME database is kept
   and merged on top; a different database (wiped server) discards it. */
function applyFull(res) {
  const sameDb = SY.dbId === res.dbId;
  const pending = sameDb && S ? scanLocal(false) : null;
  // a doc this device never had from the server (fresh install, right after
  // setup) holds placeholder defaults, not an edit: the server's copy wins
  if (pending) pending.docs = pending.docs.filter((d) => SY.docs[d.key] !== undefined);
  const device = pickKeys(S || {}, DEVICE_KEYS);
  if (!sameDb) { device.session = null; device.outbox = []; }
  S = { ...emptyState(), ...res.state, ...device };
  migrate(S);
  applyDeviceDefaults();
  SY = freshSync(res.dbId);
  SY.ver = res.version;
  for (const c of SYNC_COLLS) for (const rec of collArr(c)) if (rec && rec.id !== undefined) setBase(c, rk(c.name, rec.id), rec);
  for (const key of SYNC_DOCS) { S[key] = normDocC(key, S[key]); SY.docs[key] = hashOf(S[key]); }
  if (pending && pending.count) {
    const touched = new Set();
    for (const p of pending.rows) {
      if (p.c.serverOnly) continue;
      const arr = collArr(p.c);
      const i = arr.findIndex((x) => x && x.id === p.rec.id);
      if (i >= 0) arr[i] = resolveRow(p.c, arr[i], p.rec, p.baseStock);
      else { arr.push(p.rec); touched.add(p.c); }
    }
    for (const d of pending.dels) {
      const arr = collArr(d.c);
      const i = arr.findIndex((x) => x && x.id === d.id);
      if (i >= 0) arr.splice(i, 1);
    }
    for (const d of pending.docs) S[d.key] = resolveDoc(d.key, S[d.key], d.value);
    touched.forEach(sortColl);
  }
  pruneHistory(res.historyDays);
  return true;
}

/* Sales older than the server's window are kept on the server only. */
function pruneHistory(days) {
  if (!days) return;
  const cut = Date.now() - days * 86400000;
  S.tx = S.tx.filter((t) => {
    if (t.at >= cut || t.status === 'void_pending') return true;
    const k = rk('tx', t.id);
    if (SY.rows[k] !== hashOf(t)) return true;        // not synced yet: keep
    delete SY.rows[k];
    return false;
  });
}

/* ---------------- push ---------------- */
function schedulePush(delay = PUSH_DEBOUNCE) {
  if (!canSync()) { paintSync(); return; }
  clearTimeout(pushT);
  pushT = setTimeout(() => { pushT = null; pushNow(); }, delay);
  paintSync();
}

async function pushNow() {
  if (!canSync()) { paintSync(); return; }
  if (pushing) { pushAgain = true; return; }
  clearTimeout(pushT); pushT = null;
  const scan = scanLocal(true);
  pendingMemo = { at: Date.now(), n: scan.count };
  if (!scan.count) { retries = 0; paintSync(); return; }
  pushing = true; paintSync();
  let changed = false;
  try {
    for (const b of batches(scan)) {
      const res = await api.pushState({ base: SY.ver, dbId: SY.dbId, set: b.set, upsert: b.upsert, remove: b.remove });
      acceptSent(b);
      if (applyChanges(res)) changed = true;
    }
    netDown = false; retries = 0;
    S.lastSync = Date.now();
    pendingMemo = { at: 0, n: 0 };
    saveLocal();
  } catch (e) {
    pendingMemo.at = 0;
    if (e instanceof ApiOffline) {
      if (!netDown) toast('Server tidak terjangkau — bekerja offline, data tersimpan di perangkat ini', 'warn');
      netDown = true;
    } else if (e instanceof ApiError && e.status === 409 && e.body && e.body.reset) {
      databaseReplaced();
    } else if (e instanceof ApiError && e.status === 409 && e.body && typeof e.body.version === 'number') {
      // another device changed some of the same records: take theirs in,
      // merge (resolveRow) and push the result again
      if (e.body.full) applyFull(e.body); else applyChanges(e.body);
      changed = true;
      saveLocal();
      if (++retries <= 5) pushAgain = true;
    } else if (e instanceof ApiError && e.status === 409) {
      if (++retries <= 5) pushAgain = true;            // a write race on the server: just retry
    } else if (e instanceof ApiError && e.status === 401) {
      authLost();
    } else {
      toast('Gagal menyimpan ke server: ' + e.message, 'danger');
    }
  } finally {
    pushing = false;
    paintSync();
    if (changed) refreshView();
    if (pushAgain) { pushAgain = false; schedulePush(retries ? 300 * retries : 150); }
  }
}

/* ---------------- pull ---------------- */
async function pullNow() {
  if (!canSync() || pulling) return false;
  pulling = true;
  try {
    const res = SY.ver ? await api.pullState(SY.ver, SY.dbId) : await api.pullState();
    let changed;
    if (res.full) {
      if (SY.dbId && res.dbId !== SY.dbId) { databaseReplaced(); return true; }
      changed = applyFull(res);
    } else {
      changed = applyChanges(res);
    }
    netDown = false;
    S.lastSync = Date.now();
    saveLocal();
    return changed;
  } catch (e) {
    if (e instanceof ApiOffline) netDown = true;
    else if (e instanceof ApiError && e.status === 401) authLost();
    else console.warn('[uc] tarik data gagal', e);
    return false;
  } finally {
    pulling = false;
    paintSync();
  }
}

/* A visible change from another device: redraw, unless the user is in the
   middle of something (a dialog or a text field) — then the next action
   redraws anyway. */
function refreshView() {
  if (IS_DISPLAY) return;
  if (modalOpen() || document.querySelector('.in:focus')) return;
  applyTheme();
  render();
}

/* ---------------- polling ---------------- */
async function syncPoll() {
  if (netDown && S && !S.offlineManual && navigator.onLine !== false) {
    // the server was unreachable: a cheap probe decides when to come back
    try {
      const pub = await api.publicInfo({ timeout: 6000 });
      netDown = false;
      if (SY.dbId && pub.dbId !== SY.dbId) { databaseReplaced(); return; }
      PUB = pub;
      if (!SY.dbId) SY.dbId = pub.dbId;
      applyPublic(pub);
      toast('Tersambung lagi ke server', 'ok');
    } catch (e) { paintSync(); return; }
  }
  if (!canSync() || pushing || pushT) { paintSync(); return; }
  if (scanLocal(true).count) { pushNow(); return; }
  if (await pullNow()) refreshView();
  if (S.outbox && S.outbox.length) scheduleFlush();
}

/* ---------------- the server lost us ---------------- */
function authLost() {
  if (!token.get()) return;
  token.set('');
  const wasOwner = isOwner();
  S.session = null;
  saveLocal();
  closeModal();
  loginTab = wasOwner ? 'owner' : 'cashier';
  toast('Sesi berakhir — masuk lagi untuk melanjutkan. Data di perangkat ini aman.', 'warn');
  if (!IS_DISPLAY) render();
}

/* The server's database was wiped or replaced (cold start). Local data
   belongs to the old one and must not leak into the new one. */
function databaseReplaced() {
  try { localStorage.removeItem(KEY); localStorage.removeItem(SYNC_KEY); localStorage.removeItem('uc_cashier_tokens'); } catch (e) {}
  token.set('');
  toast('Database server sudah diganti — memuat ulang…', 'warn');
  setTimeout(() => location.reload(), 900);
}

/* ---------------- boot ---------------- */
/* Returns 'server' | 'setup' | 'cache' | 'offline'. */
async function bootState() {
  for (const k of OLD_KEYS) { try { localStorage.removeItem(k); } catch (e) {} }
  let cached = null, cachedSync = null;
  try { cached = JSON.parse(localStorage.getItem(KEY) || 'null'); cachedSync = JSON.parse(localStorage.getItem(SYNC_KEY) || 'null'); } catch (e) {}

  if (cached && cached.v === 1 && cachedSync && cachedSync.dbId) { S = cached; SY = { ...freshSync(), ...cachedSync }; }
  else { S = emptyState(); SY = freshSync(); }
  migrate(S);
  applyDeviceDefaults();
  if (IS_DISPLAY) return cached ? 'cache' : 'offline';   // shows what the till next to it shares

  try {
    PUB = await api.publicInfo({ timeout: 8000 });
    netDown = false;
  } catch (e) {
    if (!(e instanceof ApiOffline)) console.warn('[uc] /api/public gagal', e);
    netDown = true;
    return cached ? 'cache' : 'offline';
  }

  if (SY.dbId && SY.dbId !== PUB.dbId) {
    // the server was wiped or is a different shop: start clean
    const device = pickKeys(S, DEVICE_KEYS);
    S = { ...emptyState(), ...device, session: null, outbox: [] };
    SY = freshSync();
    token.set('');
  }
  if (!PUB.setup) { S.session = null; token.set(''); SY = freshSync(PUB.dbId); return 'setup'; }
  if (!SY.dbId) SY.dbId = PUB.dbId;
  applyPublic(PUB);

  if (hasToken()) await pullNow();
  if (!hasToken()) S.session = null;
  saveLocal();
  return 'server';
}

/* What /api/public says, folded in without touching this device's
   unsynced edits. Enough for the login screen. */
function applyPublic(pub) {
  const touched = new Set();
  const staff = CBY.staff;
  for (const s of S.staff) if (!pub.staff.some((p) => p.id === s.id)) delete SY.rows[rk('staff', s.id)];
  S.staff = S.staff.filter((s) => pub.staff.some((p) => p.id === s.id));
  for (const s of pub.staff) takeRow(staff, s, touched);
  for (const sh of pub.openShifts || []) if (!S.shifts.some((x) => x.id === sh.id)) takeRow(CBY.shifts, sh, touched);
  touched.forEach(sortColl);
  for (const key of ['biz', 'brand']) {
    if (hashOf(S[key]) !== SY.docs[key] && SY.docs[key] !== undefined) continue;   // edited here, not yet sent
    let v = pub[key];
    if (key === 'brand') v = Object.fromEntries(['store', 'service'].map((pk) => [pk, { ...pub.brand[pk], qris: (S.brand[pk] || {}).qris || '' }]));
    S[key] = normDocC(key, v);
    SY.docs[key] = hashOf(S[key]);            // the server's value: not a local edit
  }
}

/* After a successful login: catch up, then send what is waiting. */
async function afterLogin() {
  await pullNow();
  await pushNow();
  scheduleFlush();
}

function applyDeviceDefaults() {
  if (!S.pkg) S.pkg = 'store';
  if (!S.outbox) S.outbox = [];
  if (S.offlineManual === undefined) S.offlineManual = false;
  if (!S.night) S.night = { from: '18:00', to: '06:00' };
  if (!S.density) S.density = 'comfy';
  if (S.showPics === undefined) S.showPics = true;
}

/* ---------------- outbox ---------------- */
/* Receipts of state-changing actions (confirmPayment, doClose, ...). The
   data itself travels with the push; these let the server put work done
   offline into the owner's activity log with its real time. */
function queue(type, ref) {
  S.outbox.push({ id: uid('ob'), type, ref, at: Date.now(), by: actor(), pkg: S.pkg });
  if (S.outbox.length > 2000) S.outbox.splice(0, S.outbox.length - 2000);
  scheduleFlush();
}

function scheduleFlush() {
  if (!canSync() || !S.outbox || !S.outbox.length) { paintSync(); return; }
  clearTimeout(flushT);
  flushT = setTimeout(flushNow, 1200);
  paintSync();
}

async function flushNow() {
  flushT = null;
  if (!canSync() || !S.outbox.length) return;
  await pushNow();                               // the data first, then the receipts
  if (!canSync() || scanLocal(true).count) { scheduleFlush(); return; }
  const batch = S.outbox.slice(0, 500);
  try {
    const res = await api.flushOutbox(batch);
    const done = new Set((res && res.accepted) || batch.map((o) => o.id));
    S.outbox = S.outbox.filter((o) => !done.has(o.id));
    netDown = false;
    saveLocal();
    if (S.outbox.length) scheduleFlush();
    if (UI.page === 'history') renderPage();
  } catch (e) {
    if (e instanceof ApiOffline) netDown = true;
    else if (e instanceof ApiError && e.status === 401) authLost();
    else console.warn('[uc] antrean gagal dikirim', e);
  }
  paintSync();
}

/* ---------------- the online/offline switch in the topbar ---------------- */
function toggleOnline() {
  S.offlineManual = !S.offlineManual;
  if (!S.offlineManual) netDown = false;           // give the network another try
  saveLocal();
  toast(S.offlineManual ? 'Mode offline. Transaksi tetap tersimpan di perangkat ini.' : 'Menyambung lagi — mengirim data yang tertunda…', S.offlineManual ? 'warn' : 'ok');
  paintSync();
  if (!S.offlineManual) { pushNow().then(() => pullNow()).then((c) => { if (c) refreshView(); scheduleFlush(); }); }
}

/* Hashing every record is cheap but not free on a slow tablet with a few
   thousand sales: the topbar badge recounts at most every 2 seconds. */
let pendingMemo = { at: 0, n: 0 };
function pendingCount() {
  if (Date.now() - pendingMemo.at < 2000) return pendingMemo.n;
  try { pendingMemo = { at: Date.now(), n: scanLocal(true).count }; } catch (e) { pendingMemo = { at: Date.now(), n: 0 }; }
  return pendingMemo.n;
}

function paintSync() {
  const el = $('sync'); if (!el || !S) return;
  const n = pendingCount();
  const on = isOnline();
  el.className = 'sync ' + (on && hasToken() ? 'on' : 'off');
  const label = !on
    ? (S.offlineManual ? 'Offline' : 'Tidak ada koneksi') + (n ? ' · ' + n + ' tertunda' : '')
    : !hasToken() ? 'Belum masuk'
    : (n || pushing ? 'Menyimpan' + (n ? ' ' + n : '') + '…' : 'Tersimpan di server');
  el.innerHTML = `<span class="dot"></span>${label}`;
  el.title = (S.lastSync ? 'Sinkron terakhir ' + hm(S.lastSync) + '. ' : '') + 'Klik untuk ' + (S.offlineManual ? 'menyambung lagi' : 'beralih ke mode offline');
}

/* The browser's own events, so pulling the LAN cable is noticed. */
window.addEventListener('online', () => { netDown = false; paintSync(); pushNow().then(() => pullNow()).then((c) => { if (c) refreshView(); scheduleFlush(); }); });
window.addEventListener('offline', () => { netDown = true; paintSync(); });
/* A till left in the background catches up as soon as it is looked at. */
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S) syncPoll(); });
