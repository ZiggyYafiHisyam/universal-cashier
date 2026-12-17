/* ====================================================================
   services/state.service.js — the sync protocol the tills run on.

   The POS keeps its own copy of the shop's data (object `S` in the
   browser) so it keeps selling when the internet drops. Keeping that copy
   in step with the server is delta-based in both directions:

     GET   /api/state              -> the working set (first load)
     GET   /api/state?since=N      -> only what changed after version N
     PATCH /api/state              <- only what this till changed
                                      { base: N, set, upsert, remove }

   Every record carries the version it was last written at. A push is
   refused (409) only when it touches a record somebody else changed after
   `base`; the 409 carries those changes so the till can merge and push
   again. Everything else from two tills goes through side by side.

   What a till never gets: the owner password hash, cashier PIN hashes,
   lockout counters. What a cashier's push can never do: change a price,
   add a product, approve a void, verify a shift, edit staff. Those are
   enforced here, not just hidden in the UI.
   ==================================================================== */
import { db } from '../db/index.js';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { COLL, DOC_KEYS, SERVER_ONLY_DOCS, CLIENT_DOCS, LOG_CAP, getArr } from '../db/collections.js';
import { normalize } from '../db/schema.js';
import { defaultBrand, normBiz, staffPkgs } from '../db/defaults.js';
import { rateRules } from '../lib/money.js';

/* ---------------- what leaves the server ---------------- */
export const publicStaff = (s) => ({ id: s.id, name: s.name, active: s.active !== false, hasPin: !!s.pinHash, pkgs: staffPkgs(s) });

function clientValue(key, value) {
  return value;
}
function clientRow(coll, rec) {
  return coll === 'staff' ? publicStaff(rec) : rec;
}

export function clientState() {
  const d = db.data;
  const out = {};
  for (const [k, v] of Object.entries(d)) {
    if (SERVER_ONLY_DOCS.includes(k)) continue;
    out[k] = k === 'staff' ? v.map(publicStaff) : clientValue(k, v);
  }
  return out;
}

const syncInfo = () => ({ dbId: db.dbId, historyDays: config.historyDays, serverTime: Date.now() });

export function fullState() {
  return { ...syncInfo(), full: true, version: db.version, state: clientState() };
}

/* Changes after `since`, in the shape the till applies. */
export async function changesFor(since) {
  const ch = await db.changesSince(since);
  if (ch.tooOld || ch.dbId !== db.dbId) return fullState();
  const set = {};
  for (const [k, d] of Object.entries(ch.docs || {})) if (DOC_KEYS.includes(k) && !SERVER_ONLY_DOCS.includes(k)) set[k] = clientValue(k, d.value);
  const rows = {};
  for (const [coll, list] of Object.entries(ch.rows || {})) if (COLL[coll]) rows[coll] = list.map((r) => clientRow(coll, r.data));
  const removed = {};
  for (const [coll, ids] of Object.entries(ch.removed || {})) if (COLL[coll]) removed[coll] = ids;
  return { ...syncInfo(), full: false, version: ch.version, since, set, rows, removed };
}

/* Cheap summary for GET /api/state/meta and /api/health. */
export function stateMeta() {
  const d = db.data;
  return {
    version: db.version,
    dbId: db.dbId,
    setup: !!d.auth.ownerHash,
    counts: {
      tx: d.tx.length,
      shifts: d.shifts.length,
      openShifts: d.shifts.filter((s) => !s.closeAt).length,
      sessions: d.sessions.length,
      pendingRequests: d.requests.filter((r) => r.status === 'pending').length,
      products: { store: d.catalog.store.length, service: d.catalog.service.length },
      staff: d.staff.length,
    },
  };
}

/* ---------------- what a till may push ---------------- */
const MAX_ROW_BYTES = 400_000;       // a product with a photo is ~20KB; leave room
const MAX_IMG = { logo: 300_000, qris: 700_000 };
const isId = (v) => (typeof v === 'string' || typeof v === 'number') && String(v).length > 0 && String(v).length <= 80;

export function cleanDoc(key, value) {
  if (key === 'seq') {
    const out = {};
    for (const [k, v] of Object.entries(value || {})) if (Number.isFinite(Number(v)) && k.length <= 40) out[k] = Math.max(0, Math.floor(Number(v)));
    return out;
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw ApiError.badRequest(`${key} harus berupa objek`);
  if (key === 'biz') {
    // an older device may send biz without `packages`: keep the server's
    const b = normBiz(value, db.data.biz.packages);
    if (!b.packages.length && db.data.biz.packages.length) b.packages = db.data.biz.packages.slice();
    return b;
  }
  if (key === 'rates') {
    // not prices (those are on the stations) — just the package discount
    // ladder, so a till can never push anything but two small numbers
    const r = rateRules(value);
    if (r.maxOff > 12) throw ApiError.badRequest('rates.maxOff harus 0-12');
    return r;
  }
  if (key === 'brand') {
    const out = {};
    for (const pk of ['store', 'service']) {
      const b = { ...defaultBrand()[pk], ...(value[pk] || {}) };
      for (const [f, max] of Object.entries(MAX_IMG)) {
        if (b[f] && (typeof b[f] !== 'string' || !/^data:image\//.test(b[f]) || b[f].length > max)) {
          throw ApiError.badRequest(`Gambar ${f === 'qris' ? 'QRIS' : 'logo'} tidak valid atau terlalu besar`);
        }
      }
      out[pk] = b;
    }
    return out;
  }
  return value;
}

/* What a cashier's push is allowed to change on an existing record. */
function sanitizeForCashier(coll, rec, existing, user) {
  if (coll.startsWith('product.') || coll.startsWith('ingredient.')) {
    if (!existing) return null;                                  // cashiers do not create products
    const stock = Number(rec.stock);
    return Number.isFinite(stock) ? { ...existing, stock } : existing;
  }
  if (coll === 'stations') {
    if (!existing) return null;
    return { ...existing, maint: !!rec.maint };
  }
  if (coll === 'shifts') {
    if (!existing) {                                             // a new shift: only in a package this cashier works in
      const st = db.data.staff.find((s) => s.id === user.staffId);
      if (!st || !staffPkgs(st).includes(rec.pkg)) return null;
    }
    return { ...rec, verified: existing ? !!existing.verified : false, verifiedAt: existing ? existing.verifiedAt ?? null : null };
  }
  if (coll === 'requests') {
    if (existing && existing.status !== 'pending') return existing;    // already decided by the owner
    return { ...rec, status: 'pending', decidedAt: undefined, decidedBy: undefined };
  }
  if (coll === 'tx') {
    if (rec.status === 'voided' && (!existing || existing.status !== 'voided')) {
      return { ...rec, status: existing ? existing.status : 'paid' };  // only the owner voids
    }
    return rec;
  }
  return rec;
}

/* Apply a till's push to the working set. Returns { conflicts } — empty
   when everything was applied. Nothing is applied when there is a conflict. */
export function applyPush(body, user) {
  const base = Number(body.base);
  if (!Number.isFinite(base) || base < 0) throw ApiError.badRequest('base (versi terakhir yang diketahui) wajib diisi');
  if (body.dbId && body.dbId !== db.dbId) {
    throw ApiError.conflict('Database server sudah diganti — muat ulang aplikasi', { reset: true });
  }
  const role = user.role === 'owner' ? 'owner' : 'cashier';
  const set = body.set && typeof body.set === 'object' ? body.set : {};
  const upsert = body.upsert && typeof body.upsert === 'object' ? body.upsert : {};
  const remove = body.remove && typeof body.remove === 'object' ? body.remove : {};
  const d = db.data;
  const conflicts = [];
  const ignored = [];

  /* ---- check first, apply after: a conflict applies nothing ---- */
  const docs = [];
  for (const [k, v] of Object.entries(set)) {
    if (!CLIENT_DOCS[role].includes(k)) { ignored.push(k); continue; }
    if (k !== 'seq' && db.docVersion(k) > base) { conflicts.push({ doc: k }); continue; }
    docs.push([k, cleanDoc(k, v)]);
  }

  const rows = [];
  for (const [coll, list] of Object.entries(upsert)) {
    const c = COLL[coll];
    if (!c || c.serverOnly || !Array.isArray(list)) { ignored.push(coll); continue; }
    if (list.length > 5000) throw ApiError.badRequest('Terlalu banyak data dalam satu kiriman — kirim bertahap');
    for (const rec of list) {
      if (!rec || typeof rec !== 'object' || Array.isArray(rec) || !isId(rec.id)) throw ApiError.badRequest(`Data ${coll} tanpa id yang valid`);
      if (JSON.stringify(rec).length > MAX_ROW_BYTES) throw ApiError.badRequest(`Data ${coll} ${rec.id} terlalu besar`);
      const id = String(rec.id);
      if (coll !== 'logs' && db.rowVersion(coll, id) > base) { conflicts.push({ coll, id }); continue; }
      rows.push([c, { ...rec, id }]);
    }
  }

  const dels = [];
  for (const [coll, ids] of Object.entries(remove)) {
    const c = COLL[coll];
    if (!c || c.serverOnly || c.appendOnly || !Array.isArray(ids)) { ignored.push(coll); continue; }
    if (role === 'cashier' && !['sessions', 'held'].includes(coll)) { ignored.push(coll); continue; }
    for (const id of ids) {
      if (!isId(id)) continue;
      if (db.rowVersion(coll, String(id)) > base) { conflicts.push({ coll, id: String(id) }); continue; }
      dels.push([c, String(id)]);
    }
  }

  if (conflicts.length) return { conflicts, ignored };

  /* ---- apply ---- */
  for (const [k, v] of docs) {
    if (k === 'seq') {
      for (const [sk, sv] of Object.entries(v)) d.seq[sk] = Math.max(d.seq[sk] || 0, sv);
    } else {
      d[k] = v;
    }
  }
  for (const [c, rec] of rows) {
    const arr = getArr(d, c);
    const i = arr.findIndex((x) => x && String(x.id) === rec.id);
    const existing = i >= 0 ? arr[i] : null;
    if (c.name === 'logs' && existing) continue;                     // the activity log is write-once
    const next = role === 'cashier' ? sanitizeForCashier(c.name, rec, existing, user) : rec;
    if (!next) { ignored.push(`${c.name}:${rec.id}`); continue; }
    if (i >= 0) arr[i] = next;
    else if (c.name === 'logs') arr.unshift(next);
    else arr.push(next);
  }
  if (d.logs.length > LOG_CAP) d.logs.sort((a, b) => (b.at || 0) - (a.at || 0)).length = LOG_CAP;
  for (const [c, id] of dels) {
    const arr = getArr(d, c);
    const i = arr.findIndex((x) => x && String(x.id) === id);
    if (i >= 0) arr.splice(i, 1);
  }
  Object.assign(d, normalize(d));
  return { conflicts: [], ignored };
}
