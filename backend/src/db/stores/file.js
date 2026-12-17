/* ====================================================================
   db/stores/file.js — the same storage contract as pg.js, in one JSON file.

   For local development and the automated checks only: no install, no
   Postgres. It is a single process writing one file, so it is NOT for
   production (and config.js refuses it on Vercel). Set DATABASE_URL to
   use Postgres instead.
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export class ConflictError extends Error {
  constructor(conflicts) { super('conflict'); this.conflicts = conflicts; }
}

const TOMB_KEEP_MS = 60 * 86400000;
const LOG_KEEP = 5000;
const key = (coll, id) => coll + '\u0000' + id;
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

export function createStore(config) {
  const FILE = config.db.file;
  let S = null;

  const fresh = () => ({ meta: { dbId: crypto.randomUUID(), version: 0, tombFloor: 0 }, docs: {}, rows: {}, tombs: {}, logs: [], logSeq: 0 });

  function read() {
    if (S) return S;
    try {
      S = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : null;
    } catch (e) {
      const bak = FILE + '.corrupt-' + Date.now() + '.bak';
      try { fs.copyFileSync(FILE, bak); } catch (_) {}
      console.error(`[db] ${FILE} tidak bisa dibaca, disalin ke ${bak}; memulai database baru`);
      S = null;
    }
    if (!S || !S.meta) { S = fresh(); write(); }
    return S;
  }

  /* Write to a temp file and rename over the real one, so a crash
     mid-write cannot leave a half-written database.

     On Windows that rename fails with EPERM or EBUSY whenever anything
     else has the target open for even a moment — Defender scanning the
     file we just wrote, a backup agent, an editor watching the folder.
     It is transient, so retry briefly before giving up: without this a
     sale occasionally comes back "Gagal menyimpan ke database" and the
     write is lost. */
  function write() {
    fs.mkdirSync(path.dirname(FILE), { recursive: true });
    const tmp = FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(S));
    for (let attempt = 0; ; attempt++) {
      try { fs.renameSync(tmp, FILE); return; }       // atomic on the same volume
      catch (e) {
        if (attempt >= 10 || (e.code !== 'EPERM' && e.code !== 'EBUSY' && e.code !== 'EACCES')) throw e;
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);   // 20ms, no async
      }
    }
  }

  const rowOut = (r) => ({ id: r.id, ord: r.ord, ver: r.ver, data: clone(r.data) });
  const group = (list) => {
    const out = {};
    for (const r of list) (out[r.coll] ||= []).push(rowOut(r));
    for (const k of Object.keys(out)) out[k].sort((a, b) => a.ord - b.ord);
    return out;
  };

  return {
    kind: 'file',
    async init() { read(); },
    async meta() { const s = read(); return { dbId: s.meta.dbId, version: s.meta.version }; },

    async load({ sinceMs, logCap }) {
      const s = read();
      const all = Object.values(s.rows);
      const logs = all.filter((r) => r.coll === 'logs').sort((a, b) => b.ord - a.ord).slice(0, logCap);
      const rest = all.filter((r) => r.coll !== 'logs' && (r.coll !== 'tx' || r.ord >= sinceMs || r.data.status === 'void_pending'));
      return {
        dbId: s.meta.dbId, version: s.meta.version,
        docs: Object.fromEntries(Object.entries(s.docs).map(([k, d]) => [k, { value: clone(d.value), ver: d.ver }])),
        rows: group([...rest, ...logs]),
      };
    },

    async changes(since) {
      const s = read();
      const base = { dbId: s.meta.dbId, version: s.meta.version };
      if (since < s.meta.tombFloor) return { ...base, tooOld: true };
      const removed = {};
      for (const t of Object.values(s.tombs)) if (t.ver > since) (removed[t.coll] ||= []).push(t.id);
      return {
        ...base,
        docs: Object.fromEntries(Object.entries(s.docs).filter(([, d]) => d.ver > since).map(([k, d]) => [k, { value: clone(d.value), ver: d.ver }])),
        rows: group(Object.values(s.rows).filter((r) => r.ver > since)),
        removed,
      };
    },

    async commit({ base, docs = [], upserts = [], removes = [] }) {
      const s = read();
      const current = s.meta.version;
      if (current > base) {
        const conflicts = [];
        for (const r of [...upserts, ...removes]) {
          if (!r.guard) continue;
          const k = key(r.coll, r.id);
          if ((s.rows[k] && s.rows[k].ver > base) || (s.tombs[k] && s.tombs[k].ver > base)) conflicts.push({ coll: r.coll, id: r.id });
        }
        for (const d of docs) if (d.guard && s.docs[d.key] && s.docs[d.key].ver > base) conflicts.push({ doc: d.key });
        if (conflicts.length) throw new ConflictError(conflicts);
      }
      const ver = current + 1;
      for (const d of docs) {
        let value = clone(d.value);
        if (d.merge === 'max') {
          value = { ...(value || {}) };
          for (const [k, v] of Object.entries(s.docs[d.key]?.value || {})) value[k] = Math.max(Number(v) || 0, Number(value[k]) || 0);
        }
        s.docs[d.key] = { ver, value };
        d.stored = clone(value);
      }
      for (const u of upserts) {
        const k = key(u.coll, u.id);
        s.rows[k] = { coll: u.coll, id: u.id, ord: u.ord, ver, data: JSON.parse(u.json) };
        delete s.tombs[k];
      }
      for (const r of removes) {
        const k = key(r.coll, r.id);
        delete s.rows[k];
        s.tombs[k] = { coll: r.coll, id: r.id, ver, at: Date.now() };
      }
      for (const [k, t] of Object.entries(s.tombs)) {
        if (Date.now() - t.at > TOMB_KEEP_MS) { s.meta.tombFloor = Math.max(s.meta.tombFloor, t.ver); delete s.tombs[k]; }
      }
      s.meta.version = ver;
      write();
      return { version: ver, behind: current !== base };
    },

    async appendLogs(entries) {
      if (!entries.length) return;
      const s = read();
      for (const e of entries) s.logs.push({ id: ++s.logSeq, ...e });
      if (s.logs.length > LOG_KEEP) s.logs.splice(0, s.logs.length - LOG_KEEP);
      write();
    },

    async readLogs({ limit = 200, level = '', q = '', before = null } = {}) {
      const s = read();
      const needle = String(q || '').toLowerCase();
      return s.logs.slice().reverse()
        .filter((l) => (!level || l.level === level) && (!before || l.id < before)
          && (!needle || [l.path, l.msg, l.who].some((v) => String(v || '').toLowerCase().includes(needle))))
        .slice(0, Math.min(limit, 1000))
        .map((l) => ({ ...l, req_id: l.reqId }));
    },

    async wipe() {
      S = fresh();
      write();
    },

    async close() {},
  };
}
