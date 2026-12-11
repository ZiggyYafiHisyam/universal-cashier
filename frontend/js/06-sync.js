/* ====================================================================
   Universal Cashier — frontend
   06-sync.js
   Persistence + online/offline. This replaces the old localStorage-only
   save()/load() from the mockup.

   How it works
   ------------
   save()        stays synchronous (it is called from ~100 places). It writes
                 the localStorage snapshot immediately and schedules a
                 debounced PUT /api/state.
   bootState()   async, called once from 28-boot.js: pull from the server,
                 fall back to the local snapshot, fall back to seed().
   queue()       appends to S.outbox; flush posts it to /api/sync/outbox.
   offline       either the user flipped the switch (S.offlineManual) or a
                 request failed (netDown). Writes keep working either way.

   State is split in two:
     SERVER_KEYS  business data, shared by every device  -> /api/state
     DEVICE_KEYS  this screen's own prefs                -> localStorage only
   Change those lists if you add a field and it lands on the wrong side.
   ==================================================================== */

const SERVER_KEYS = ['v', 'biz', 'ownerPass', 'brand', 'ingredients', 'staff', 'catalog',
  'stations', 'rates', 'happy', 'equip', 'sessions', 'tx', 'shifts', 'requests',
  'logs', 'restocks', 'opnames', 'held', 'seq'];
const DEVICE_KEYS = ['pkg', 'theme', 'night', 'density', 'showPics', 'session', 'outbox',
  'offlineManual', 'lastSync'];

let rev = 0;              // server revision we last saw; guards against clobbering
let baseline = null;      // serverPart() as it was when we last agreed with the server
let pushT = null;         // debounce timer for PUT /api/state
let flushT = null;        // debounce timer for the outbox
let netDown = false;      // last request failed
let pushing = false;      // a push is in flight
let pushAgain = false;    // another save() landed while pushing

const isOnline = () => !S.offlineManual && !netDown && navigator.onLine !== false;
const pickKeys = (o, keys) => keys.reduce((a, k) => { if (o[k] !== undefined) a[k] = o[k]; return a; }, {});
const serverPart = () => pickKeys(S, SERVER_KEYS);
const snapshot = () => JSON.parse(JSON.stringify(serverPart()));

/* ---------------- local snapshot ---------------- */
function saveLocal() {
  try { localStorage.setItem(KEY, JSON.stringify(S)); return true; }
  catch (e) { toast('Penyimpanan lokal penuh/terblokir', 'danger'); return false; }
}

/* The function every mutation in the app calls. Keep it synchronous. */
function save() {
  const ok = saveLocal();
  schedulePush();
  return ok;
}

/* ---------------- push to the server ---------------- */
function schedulePush() {
  if (!isOnline()) { paintSync(); return; }
  clearTimeout(pushT);
  pushT = setTimeout(pushNow, PUSH_DEBOUNCE);
  paintSync();
}

async function pushNow() {
  if (!isOnline()) return;
  if (pushing) { pushAgain = true; return; }
  pushing = true;
  try {
    const sent = snapshot();
    const res = await api.pushState(sent, rev);
    rev = res.rev;
    baseline = sent;                       // server and this device now agree
    netDown = false;
    S.lastSync = Date.now();
    saveLocal();
  } catch (e) {
    if (e instanceof ApiOffline) {
      netDown = true;
      toast('Server tidak terjangkau — bekerja offline, data tersimpan lokal', 'warn');
    } else if (e instanceof ApiError && e.status === 409) {
      // someone else pushed first. Merge their document with ours and send
      // the result, so neither till's sales are lost. One retry only: if the
      // merged push conflicts again the next save() will try afresh.
      await resolveConflict();
    } else {
      toast('Gagal menyimpan ke server: ' + e.message, 'danger');
    }
  } finally {
    pushing = false;
    paintSync();
    if (pushAgain) { pushAgain = false; schedulePush(); }
  }
}

/* ---------------- conflict merge ----------------
   Two tills can push in the same second. The loser gets a 409, and the
   naive answer (throw my document away, take the server's) would lose a
   sale that is already in the customer's hand. So instead:

     owner-edited data (catalog, staff, brand, rates...)  server wins
     append-only records (tx, logs, restocks, opnames)    union by id
     records that progress (shifts, requests, sessions)   the further-along one
     stock                                                server's level, then
                                                          re-apply the moves of
                                                          sales the server has
                                                          not seen yet

   That last step is why every sale stores `moves`: it is the exact list of
   what left the shelf, so it can be replayed onto someone else's figures
   without double-counting. */

const unionById = (serverRows = [], localRows = [], prefer = (srv) => srv) => {
  const out = new Map();
  for (const r of localRows) if (r && r.id) out.set(r.id, r);
  for (const r of serverRows) {
    if (!r || !r.id) continue;
    out.set(r.id, out.has(r.id) ? prefer(r, out.get(r.id)) : r);
  }
  return [...out.values()];
};

/* A closed shift beats an open one; a decided request beats a pending one. */
const furtherShift = (a, b) => (a.verified ? a : b.verified ? b : a.closeAt ? a : b.closeAt ? b : a);
const furtherRequest = (a, b) => (a.status !== 'pending' ? a : b.status !== 'pending' ? b : a);

/* Apply a transaction's `moves` to a document's catalog + ingredients. */
function applyMovesTo(doc, moves, sign) {
  const all = [...doc.catalog.store, ...doc.catalog.service, ...doc.ingredients.store, ...doc.ingredients.service];
  for (const [id, qty] of Object.entries(moves || {})) {
    const row = all.find((x) => x.id === id);
    if (row) row.stock = Math.max(0, Math.round((row.stock + sign * qty) * 1000) / 1000);
  }
}

/* Fields the owner edits as a whole. For these a 3-way compare decides:
   if we changed it since `base`, ours wins; otherwise the server's does.
   Without the baseline, a merge would quietly undo an owner's edit that had
   not been pushed yet. */
const SETTING_KEYS = ['biz', 'ownerPass', 'brand', 'rates', 'happy', 'equip', 'staff'];

function mergeDocs(server, local, base) {
  const out = JSON.parse(JSON.stringify(server));      // start from the server's view

  // catalog + ingredients: the owner's edits, but also where stock lives.
  // Take the server's copy (another till's sales are already in it) and then
  // replay our unsent sales' moves onto it, below.
  if (base) {
    for (const k of SETTING_KEYS) {
      const changedHere = JSON.stringify(local[k]) !== JSON.stringify(base[k]);
      if (changedHere) out[k] = local[k];              // our edit is newer than the base
    }
  }

  out.tx = unionById(server.tx, local.tx).sort((a, b) => a.at - b.at);
  out.restocks = unionById(server.restocks, local.restocks);
  out.opnames = unionById(server.opnames, local.opnames);
  out.held = unionById(server.held, local.held);
  out.sessions = unionById(server.sessions, local.sessions);
  out.shifts = unionById(server.shifts, local.shifts, furtherShift).sort((a, b) => a.openAt - b.openAt);
  out.requests = unionById(server.requests, local.requests, furtherRequest);
  out.logs = unionById(server.logs, local.logs).sort((a, b) => b.at - a.at).slice(0, 600);

  // keep the highest per-day counter from either side, so two tills cannot
  // mint the same transaction code after a merge
  out.seq = { ...local.seq };
  for (const [k, v] of Object.entries(server.seq || {})) out.seq[k] = Math.max(v, out.seq[k] || 0);

  // Products the server does not know about yet (added here, not pushed).
  if (base) {
    for (const pk of ['store', 'service']) {
      const srvIds = new Set(out.catalog[pk].map((i) => i.id));
      const baseIds = new Set((base.catalog?.[pk] || []).map((i) => i.id));
      for (const i of local.catalog[pk]) if (!srvIds.has(i.id) && !baseIds.has(i.id)) out.catalog[pk].push(i);
      const srvIng = new Set(out.ingredients[pk].map((g) => g.id));
      const baseIng = new Set((base.ingredients?.[pk] || []).map((g) => g.id));
      for (const g of local.ingredients[pk]) if (!srvIng.has(g.id) && !baseIng.has(g.id)) out.ingredients[pk].push(g);
    }
  }

  // replay the stock moves of sales the server has not got yet
  const known = new Set((server.tx || []).map((t) => t.id));
  for (const t of local.tx || []) {
    if (known.has(t.id) || t.kind !== 'sale' || t.status === 'voided') continue;
    applyMovesTo(out, t.moves, -1);
  }
  return out;
}

/* Pull, merge, push. Called when a push loses a race. */
async function resolveConflict() {
  try {
    const res = await api.pullState();
    const device = pickKeys(S, DEVICE_KEYS);
    const merged = mergeDocs(res.state, serverPart(), baseline);
    S = { ...merged, ...device };
    migrate(S);
    rev = res.rev;
    saveLocal();

    const ack = await api.pushState(serverPart(), rev);
    rev = ack.rev;
    baseline = snapshot();
    S.lastSync = Date.now();
    saveLocal();
    toast('Ada perubahan dari perangkat lain — data digabung dan disimpan', 'warn');
    applyTheme();
    if (!IS_DISPLAY) render(); else renderDisplay();
  } catch (e) {
    if (e instanceof ApiOffline) { netDown = true; return; }
    // Still conflicting, or the merge was rejected: keep the local copy
    // (it holds this till's sales) and let the next save() try again.
    console.warn('[uc] gagal menyelesaikan konflik', e);
    toast('Belum bisa menggabungkan data dengan server — tersimpan lokal, akan dicoba lagi', 'warn');
  }
}

/* ---------------- pull from the server ---------------- */
async function pullState({ announce = false, res = null } = {}) {
  res = res || await api.pullState();
  rev = res.rev;
  const device = pickKeys(S || {}, DEVICE_KEYS);
  S = { ...res.state, ...device };
  migrate(S);
  baseline = snapshot();
  netDown = false;
  S.lastSync = Date.now();
  saveLocal();
  if (announce) { toast('Data disegarkan dari server (ada perubahan dari perangkat lain)', 'warn'); applyTheme(); render(); }
  return S;
}

/* ---------------- boot ---------------- */
/* Order of preference: server -> local snapshot -> fresh demo seed. */
async function bootState() {
  let cached = null;
  try { const raw = localStorage.getItem(KEY); if (raw) cached = JSON.parse(raw); } catch (e) {}

  try {
    const res = await api.pullState();
    rev = res.rev;
    const device = pickKeys(cached || {}, DEVICE_KEYS);
    S = { ...res.state, ...device };
    migrate(S);
    applyDeviceDefaults();
    baseline = snapshot();
    saveLocal();
    return 'server';
  } catch (e) {
    if (!(e instanceof ApiOffline)) console.warn('[uc] pull gagal', e);
    netDown = true;
  }

  if (cached && cached.v === 1) {
    S = cached;
    migrate(S);
    applyDeviceDefaults();
    return 'cache';
  }

  S = seed();                      // 08-seed.js — demo data, no server needed
  applyDeviceDefaults();
  saveLocal();
  schedulePush();                  // if the server shows up, give it the seed
  return 'seed';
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
/* Called by every state-changing action (confirmPayment, doClose, ...).
   The entry is what the server needs to audit the operation. */
function queue(type, ref) {
  S.outbox.push({ id: uid('ob'), type, ref, at: Date.now(), by: actor(), pkg: S.pkg });
  scheduleFlush();
}

function scheduleFlush() {
  if (!isOnline() || !S.outbox.length) { paintSync(); return; }
  clearTimeout(flushT);
  flushT = setTimeout(flushNow, 900);
  paintSync();
}

async function flushNow() {
  if (!isOnline() || !S.outbox.length) return;
  const batch = S.outbox.slice();
  try {
    await pushNow();                               // state first, then the receipts
    const res = await api.flushOutbox(batch);
    const done = new Set((res && res.accepted) || batch.map((o) => o.id));
    batch.forEach((o) => { if (!done.has(o.id)) return; const t = S.tx.find((x) => x.id === o.ref); if (t) t.synced = true; });
    S.outbox = S.outbox.filter((o) => !done.has(o.id));
    S.lastSync = Date.now();
    netDown = false;
    saveLocal();
    if (UI.page === 'history') renderPage();
  } catch (e) {
    if (e instanceof ApiOffline) netDown = true;
    else toast('Sinkronisasi gagal: ' + e.message, 'danger');
  }
  paintSync();
}

/* ---------------- the online/offline switch in the topbar ---------------- */
function toggleOnline() {
  S.offlineManual = !S.offlineManual;
  if (!S.offlineManual) netDown = false;           // give the network another try
  saveLocal();
  toast(S.offlineManual ? 'Mode offline. Transaksi tetap tersimpan lokal.' : 'Koneksi kembali — menyinkronkan antrean…', S.offlineManual ? 'warn' : 'ok');
  paintSync();
  scheduleFlush();
  if (!S.offlineManual) pushNow();
}

function paintSync() {
  const el = $('sync'); if (!el) return;
  const n = S.outbox ? S.outbox.length : 0;
  const on = isOnline();
  el.className = 'sync ' + (on ? 'on' : 'off');
  const label = !on
    ? (S.offlineManual ? 'Offline · ' + n + ' antre' : 'Server mati · ' + n + ' antre')
    : (n || pushing ? 'Menyinkron' + (n ? ' ' + n : '') + '…' : 'Online · tersinkron');
  el.innerHTML = `<span class="dot"></span>${label}`;
  el.title = S.lastSync ? 'Sinkron terakhir ' + hm(S.lastSync) : '';
}

/* ---------------- idle polling ----------------
   Picks up changes made on another till. Deliberately skipped whenever this
   device has unsent work or the user is mid-edit, so a poll can never
   overwrite something that has not reached the server yet. */
async function syncPoll() {
  if (!isOnline() || pushing || pushT || flushT) return;
  if (S.outbox && S.outbox.length) return;
  if (modalOpen() || document.querySelector('.in:focus')) return;
  const before = rev;
  try {
    const res = await api.pullState({ timeout: 5000 });
    if (res.rev === before) { netDown = false; return; }
    await pullState({ res });
    applyTheme();
    if (!IS_DISPLAY) render(); else renderDisplay();
  } catch (e) {
    if (e instanceof ApiOffline) { netDown = true; paintSync(); }
  }
}

/* The browser's own events, so pulling the LAN cable is noticed. */
window.addEventListener('online', () => { netDown = false; paintSync(); scheduleFlush(); pushNow(); });
window.addEventListener('offline', () => { netDown = true; paintSync(); });
