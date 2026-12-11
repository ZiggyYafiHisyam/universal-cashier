/* ====================================================================
   db/index.js — the TEMPORARY database.

   What it is
   ----------
   The whole dataset lives in one plain JS object in memory. After every
   write it is snapshotted to backend/data/db.json (debounced, written to
   a .tmp file then renamed, so a crash mid-write cannot corrupt it).
   Restarting the server keeps the data; deleting db.json starts fresh
   from db/seed.js.

   Why it is enough for now
   ------------------------
   One shop, a handful of tills, a few thousand transactions a month.
   It needs no install, no migrations, and the data is a readable JSON
   file you can open and edit by hand.

   When to replace it
   ------------------
   Multiple branches, concurrent writers, or more data than fits in RAM.
   Then rewrite THIS FILE ONLY against SQLite/Postgres, keeping the
   collection API below. Nothing outside db/ knows how data is stored.

   The API
   -------
   db.data                    the raw object (read-only use, please)
   db.rev                     revision counter, bumped on every write
   db.read(fn)                 run fn(data) without touching rev
   db.write(fn)                run fn(data), bump rev, schedule a flush
   db.collection('tx')         -> { all, find, byId, insert, update, remove }
   db.flush()                  force the snapshot now (used on shutdown)
   db.reset()                  wipe and re-seed
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';
import { log } from '../lib/logger.js';
import { uid } from '../lib/ids.js';
import { seedData, EMPTY_SHAPE } from './seed.js';
import { normalize } from './schema.js';

const FILE = config.db.file;
const TMP = FILE + '.tmp';

let data = null;
let rev = 0;
let flushTimer = null;
let writingTo = null;          // in-flight disk write, so flushes queue up
let dirty = false;             // there are changes not yet on disk

/* ---------------- load / save ---------------- */
function loadFromDisk() {
  try {
    if (!fs.existsSync(FILE)) return null;
    const raw = fs.readFileSync(FILE, 'utf8');
    if (!raw.trim()) return null;
    const parsed = JSON.parse(raw);
    log.info('database dimuat', { file: path.relative(config.db.file, FILE) || path.basename(FILE), rev: parsed.rev || 0 });
    return parsed;
  } catch (e) {
    // Never silently throw away someone's shop data: keep a copy.
    const bak = FILE + '.corrupt-' + Date.now() + '.bak';
    try { fs.copyFileSync(FILE, bak); } catch (_) {}
    log.error('db.json tidak bisa dibaca — memulai data baru', { error: e.message, backup: path.basename(bak) });
    return null;
  }
}

function writeToDisk() {
  dirty = false;
  const payload = JSON.stringify({ rev, savedAt: Date.now(), data }, null, 2);
  writingTo = (writingTo || Promise.resolve())
    .then(() => fs.promises.mkdir(path.dirname(FILE), { recursive: true }))
    .then(() => fs.promises.writeFile(TMP, payload, 'utf8'))
    .then(() => fs.promises.rename(TMP, FILE))      // atomic on the same volume
    .then(() => log.debug('snapshot db tersimpan', { rev, bytes: payload.length }))
    .catch((e) => log.error('gagal menulis db.json', { error: e.message }));
  return writingTo;
}

function scheduleFlush() {
  clearTimeout(flushTimer);
  flushTimer = setTimeout(() => writeToDisk(), config.db.flushMs);
}

/* ---------------- init ---------------- */
function init() {
  const onDisk = loadFromDisk();
  if (onDisk && onDisk.data) {
    // normalize() fills in anything an older file is missing and drops the
    // per-device keys (theme, session, outbox...) that belong in the browser
    data = normalize({ ...EMPTY_SHAPE(), ...onDisk.data });
    rev = onDisk.rev || 0;
  } else {
    data = normalize(seedData());
    rev = 1;
    log.info('database baru dibuat dari seed demo', { file: FILE });
    writeToDisk();
  }
}
init();

/* ---------------- collections ----------------
   A "collection" is just an array on data. This wrapper gives it the
   find/insert/update/remove shape a real driver would have, so routes
   read the same whether the store is JSON or SQL. */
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
      db.write(() => { arr().push(row); });
      return row;
    },
    /* update(id, patch) or update(id, row => { ... }) */
    update(id, patch) {
      const row = arr().find((r) => r.id === id);
      if (!row) return null;
      db.write(() => { typeof patch === 'function' ? patch(row) : Object.assign(row, patch); });
      return row;
    },
    remove(id) {
      const i = arr().findIndex((r) => r.id === id);
      if (i < 0) return false;
      db.write(() => { arr().splice(i, 1); });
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

export const db = {
  get data() { return data; },
  get rev() { return rev; },

  read: (fn) => fn(data),

  /* write(fn)                 a change clients must notice -> bumps rev
     write(fn, { silent: true }) an append clients need not re-pull for

     rev is the optimistic-concurrency token for PUT /api/state: a till
     sends the rev it last saw and is refused if the server has moved on.
     So anything that bumps rev invalidates every till's token. The audit
     log is appended on nearly every request (middleware/auditLog.js), and
     bumping rev for it would leave the tills permanently stale and stuck
     retrying. Audit entries are append-only and arrive with the next real
     change, so they are written silently. */
  write(fn, { silent = false } = {}) {
    const out = fn(data);
    if (!silent) rev += 1;
    dirty = true;
    scheduleFlush();
    return out;
  },

  /* replace the whole business document in one go — what PUT /api/state does */
  replace(next) {
    data = next;
    rev += 1;
    dirty = true;
    scheduleFlush();
    return rev;
  },

  collection(name) {
    if (!collections.has(name)) collections.set(name, collection(name));
    return collections.get(name);
  },

  async flush() {
    clearTimeout(flushTimer);
    await writeToDisk();
    await writingTo;
  },

  reset() {
    data = normalize(seedData());
    rev += 1;
    dirty = true;
    log.warn('database direset ke data demo');
    scheduleFlush();
    return rev;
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
