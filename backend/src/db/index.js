/* ====================================================================
   db/index.js — the database, as the rest of the backend sees it.

   Storage
   -------
   DATABASE_URL set   -> Postgres (Neon in production)   stores/pg.js
   not set            -> one JSON file, for local dev     stores/file.js

   The working set
   ---------------
   Routes and services read and change ONE plain object, `db.data` (the
   business document, see schema.js), synchronously. That keeps the
   business rules simple. Around every request, middleware/dbSession.js:

     before   db.ready()     make db.data current: on a cold start load it,
                             otherwise fetch only what other server
                             instances wrote since (one cheap query)
     after    db.commit()    diff db.data against what was loaded and
                             write only the rows that changed, in one
                             transaction, bumping the global version
     on error db.rollback()  put db.data back the way it was

   So a handler never has to remember to save, and a request that fails
   half-way leaves nothing behind.

   Concurrency
   -----------
   Requests on one server instance run one at a time (dbSession.js).
   Across instances (Vercel can run several) every row carries the
   version it was written at: a commit that would overwrite a row another
   instance changed after this one loaded it is refused (409), and the
   till simply retries.
   ==================================================================== */
import { config } from '../config.js';
import { log } from '../lib/logger.js';
import { uid } from '../lib/ids.js';
import { ApiError } from '../lib/errors.js';
import { normalize } from './schema.js';
import { emptyDoc, defaultBrand, normBiz } from './defaults.js';
import { ROW_COLLS, COLL, DOC_KEYS, LOG_CAP, getArr, setArr, ordOf, sortRows, rowKey, PACKAGES } from './collections.js';

/* ---------------- the store ---------------- */
let storeP = null;
let store = null;
let ConflictErrorClass = null;
export function getStore() {
  if (!storeP) {
    storeP = (async () => {
      const mod = config.db.url ? await import('./stores/pg.js') : await import('./stores/file.js');
      ConflictErrorClass = mod.ConflictError;
      const st = mod.createStore(config);
      await st.init();
      log.info('database siap', { store: st.kind, ...(st.kind === 'file' ? { file: config.db.file } : {}) });
      store = st;
      return st;
    })().catch((e) => { storeP = null; throw e; });
  }
  return storeP;
}

/* ---------------- the working set ---------------- */
let data = null;              // the business document
let version = 0;              // database version `data` reflects
let dbId = null;              // changes when the database is wiped
const rowVer = new Map();     // rowKey -> version the row was written at
const docVer = new Map();     // doc key -> version
const snap = new Map();       // rowKey -> JSON of the row as stored
const ordSnap = new Map();    // rowKey -> its sort key
const docSnap = new Map();    // doc key -> JSON as stored
const collIds = new Map();    // coll -> Set(id) of rows held in memory

const historySince = () => Date.now() - config.historyDays * 86400000;

function normDoc(key, value) {
  if (key === 'brand') {
    const b = value && typeof value === 'object' ? value : {};
    for (const pk of PACKAGES) b[pk] = { ...defaultBrand()[pk], ...(b[pk] || {}) };
    return b;
  }
  if (key === 'biz' && value && typeof value === 'object') return normBiz(value);
  if (value === null || value === undefined) return emptyDoc()[key];
  return value;
}

function clearMaps() {
  rowVer.clear(); docVer.clear(); snap.clear(); ordSnap.clear(); docSnap.clear(); collIds.clear();
}

function remember(coll, id, rec, ord, ver) {
  const k = rowKey(coll, id);
  snap.set(k, JSON.stringify(rec));
  ordSnap.set(k, ord);
  if (ver !== undefined) rowVer.set(k, ver);
  if (!collIds.has(coll)) collIds.set(coll, new Set());
  collIds.get(coll).add(id);
}
function forget(coll, id) {
  const k = rowKey(coll, id);
  snap.delete(k); ordSnap.delete(k); rowVer.delete(k);
  collIds.get(coll)?.delete(id);
}

async function fullLoad(st) {
  const res = await st.load({ sinceMs: historySince(), logCap: LOG_CAP });
  clearMaps();
  const doc = emptyDoc();
  for (const k of DOC_KEYS) {
    if (res.docs[k]) { doc[k] = normDoc(k, res.docs[k].value); docVer.set(k, res.docs[k].ver); }
  }
  for (const c of ROW_COLLS) {
    const rows = sortRows(c, (res.rows[c.name] || []).slice());
    setArr(doc, c, rows.map((r) => r.data));
    for (const r of rows) remember(c.name, r.id, r.data, r.ord, r.ver);
  }
  data = normalize(doc);
  for (const k of DOC_KEYS) docSnap.set(k, JSON.stringify(data[k] ?? null));
  version = res.version;
  dbId = res.dbId;
  log.debug('working set dimuat', { version, rows: snap.size });
}

/* Fold another instance's writes (or a till's pull) into the working set. */
function applyChanges(ch) {
  for (const [k, d] of Object.entries(ch.docs || {})) {
    if (!DOC_KEYS.includes(k)) continue;
    data[k] = normDoc(k, d.value);
    docSnap.set(k, JSON.stringify(data[k] ?? null));
    docVer.set(k, d.ver);
  }
  const touched = new Set([...Object.keys(ch.rows || {}), ...Object.keys(ch.removed || {})]);
  for (const name of touched) {
    const c = COLL[name];
    if (!c) continue;
    const byId = new Map();
    getArr(data, c).forEach((rec, i) => { if (rec && rec.id != null) byId.set(rec.id, { ord: ordSnap.get(rowKey(name, rec.id)) ?? ordOf(c, rec, i), data: rec }); });
    for (const id of (ch.removed || {})[name] || []) { byId.delete(id); forget(name, id); }
    for (const r of (ch.rows || {})[name] || []) {
      byId.set(r.id, { ord: r.ord, data: r.data });
      remember(name, r.id, r.data, r.ord, r.ver);
    }
    let rows = sortRows(c, [...byId.values()]);
    if (c.window === 'logs' && rows.length > LOG_CAP) {
      for (const r of rows.slice(LOG_CAP)) forget(name, r.data.id);
      rows = rows.slice(0, LOG_CAP);
    }
    setArr(data, c, rows.map((r) => r.data));
  }
  version = Math.max(version, ch.version);
}

/* ---------------- diff, commit, rollback ---------------- */
function diff() {
  const upserts = [], removes = [], docs = [];
  for (const c of ROW_COLLS) {
    const seen = new Set();
    const arr = getArr(data, c);
    for (let i = 0; i < arr.length; i++) {
      const rec = arr[i];
      if (!rec || typeof rec !== 'object' || rec.id === undefined || rec.id === null || rec.id === '') continue;
      const id = String(rec.id);
      if (seen.has(id)) continue;                // a duplicate id in the array: first one wins
      seen.add(id);
      const k = rowKey(c.name, id);
      const json = JSON.stringify(rec);
      const ord = ordOf(c, rec, i);
      if (snap.get(k) !== json || ordSnap.get(k) !== ord) upserts.push({ coll: c.name, id, ord, json, rec });
    }
    if (!c.appendOnly) {
      for (const id of collIds.get(c.name) || []) if (!seen.has(id)) removes.push({ coll: c.name, id });
    }
  }
  for (const k of DOC_KEYS) {
    const json = JSON.stringify(data[k] ?? null);
    if (docSnap.get(k) !== json) docs.push({ key: k, value: data[k], json });
  }
  return { upserts, removes, docs };
}

function rebuildFromSnapshot() {
  for (const c of ROW_COLLS) {
    const rows = [...(collIds.get(c.name) || [])].map((id) => {
      const k = rowKey(c.name, id);
      return { ord: ordSnap.get(k), data: JSON.parse(snap.get(k)) };
    });
    setArr(data, c, sortRows(c, rows).map((r) => r.data));
  }
  for (const k of DOC_KEYS) {
    const j = docSnap.get(k);
    data[k] = j === undefined ? emptyDoc()[k] : normDoc(k, JSON.parse(j));
  }
}

/* ---------------- collections (the API routes use) ---------------- */
function collection(name) {
  const arr = () => {
    if (!Array.isArray(data[name])) data[name] = [];
    return data[name];
  };
  return {
    name,
    all: () => arr().slice(),
    count: (pred) => (pred ? arr().filter(pred).length : arr().length),
    find: (pred) => arr().filter(pred),
    findOne: (pred) => arr().find(pred) || null,
    byId: (id) => arr().find((r) => r.id === id) || null,
    insert(doc) {
      const row = { id: doc.id || uid(name.slice(0, 2)), ...doc };
      arr().push(row);
      return row;
    },
    /* update(id, patch) or update(id, row => { ... }) */
    update(id, patch) {
      const row = arr().find((r) => r.id === id);
      if (!row) return null;
      typeof patch === 'function' ? patch(row) : Object.assign(row, patch);
      return row;
    },
    remove(id) {
      const i = arr().findIndex((r) => r.id === id);
      if (i < 0) return false;
      arr().splice(i, 1);
      return true;
    },
    /* newest first, sliced — what most list endpoints want */
    page(pred, { limit = 100, offset = 0, sort = (a, b) => (b.at || 0) - (a.at || 0) } = {}) {
      const rows = (pred ? arr().filter(pred) : arr()).slice().sort(sort);
      return { total: rows.length, limit, offset, rows: rows.slice(offset, offset + limit) };
    },
  };
}
const collections = new Map();

/* ---------------- the public object ---------------- */
export const db = {
  get data() {
    if (!data) throw new Error('db.data dipakai sebelum db.ready()');
    return data;
  },
  get version() { return version; },
  get dbId() { return dbId; },
  get loaded() { return !!data; },
  get storeKind() { return store ? store.kind : (config.db.url ? 'postgres' : 'file'); },

  /* version a row / doc key was last written at (0 = never) */
  rowVersion: (coll, id) => rowVer.get(rowKey(coll, id)) || 0,
  docVersion: (key) => docVer.get(key) || 0,

  /* Make db.data current. Called at the start of every API request. */
  async ready() {
    const st = await getStore();
    if (!data) return fullLoad(st);
    const m = await st.meta();
    if (m.dbId !== dbId) { log.warn('database diganti/dikosongkan — memuat ulang'); return fullLoad(st); }
    if (m.version > version) {
      const ch = await st.changes(version);
      if (ch.tooOld || ch.dbId !== dbId) return fullLoad(st);
      applyChanges(ch);
    }
  },

  read: (fn) => fn(data),
  /* kept for the route code: changes are picked up by commit() anyway */
  write: (fn) => fn(data),

  hasChanges() {
    if (!data) return false;
    const d = diff();
    return !!(d.upserts.length || d.removes.length || d.docs.length);
  },

  /* Write everything that changed since the last commit. Returns the new
     version (or the current one when there was nothing to write). */
  async commit() {
    if (!data) return version;
    const st = await getStore();
    const d = diff();
    if (!d.upserts.length && !d.removes.length && !d.docs.length) return version;
    const base = version;
    // the activity log and receipt counters only ever grow: never a conflict
    const docs = d.docs.map((x) => ({ key: x.key, value: x.value, guard: x.key !== 'seq', merge: x.key === 'seq' ? 'max' : null }));
    let res;
    try {
      res = await st.commit({
        base,
        upserts: d.upserts.map((u) => ({ coll: u.coll, id: u.id, ord: u.ord, json: u.json, guard: u.coll !== 'logs' })),
        removes: d.removes.map((r) => ({ ...r, guard: true })),
        docs,
      });
    } catch (e) {
      rebuildFromSnapshot();
      if (ConflictErrorClass && e instanceof ConflictErrorClass) {
        log.warn('konflik tulis antar instance server', { conflicts: e.conflicts.length });
        throw ApiError.conflict('Data baru saja diubah di perangkat lain — coba lagi', { retry: true });
      }
      throw e;
    }
    for (const u of d.upserts) remember(u.coll, u.id, u.rec, u.ord, res.version);
    for (const r of d.removes) forget(r.coll, r.id);
    for (const x of docs) {
      if (x.merge === 'max') data[x.key] = normDoc(x.key, x.stored ?? data[x.key]);
      docSnap.set(x.key, JSON.stringify(data[x.key] ?? null));
      docVer.set(x.key, res.version);
    }
    // another instance wrote in between: keep our base so the next ready()
    // also fetches their rows (ours come back unchanged, harmlessly)
    if (!res.behind) version = res.version;
    return res.version;
  },

  /* Undo everything since the last commit. */
  rollback() {
    if (data) rebuildFromSnapshot();
  },

  /* What a till needs to catch up from version `since`. Read straight from
     the store, so it is complete even for rows outside the working set. */
  async changesSince(since) {
    const st = await getStore();
    return st.changes(since);
  },

  /* Cold start: delete every record. Only scripts/db.js calls this. */
  async wipe() {
    const st = await getStore();
    await st.wipe();
    data = null;
    clearMaps();
  },

  async appendServerLogs(entries) {
    const st = await getStore();
    return st.appendLogs(entries, config.log.keepDays);
  },
  async readServerLogs(opts) {
    const st = await getStore();
    return st.readLogs(opts);
  },

  collection(name) {
    if (!collections.has(name)) collections.set(name, collection(name));
    return collections.get(name);
  },

  async close() {
    if (store) await store.close();
    store = null; storeP = null; data = null; clearMaps();
  },
};

/* The collections this app uses. Importing them by name reads nicer than
   db.collection('tx') scattered around the routes. See db/schema.js. */
export const tx = db.collection('tx');
export const shifts = db.collection('shifts');
export const sessions = db.collection('sessions');
export const stations = db.collection('stations');
export const requests = db.collection('requests');
export const restocks = db.collection('restocks');
export const opnames = db.collection('opnames');
export const logs = db.collection('logs');
export const staff = db.collection('staff');
export const held = db.collection('held');
