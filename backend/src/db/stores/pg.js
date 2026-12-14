/* ====================================================================
   db/stores/pg.js — Postgres storage (Neon in production).

   Tables (created on first use, see SCHEMA below):
     uc_meta        one row: database id, global version counter
     uc_doc         small settings objects, one row per key
     uc_rows        every record (sale, shift, product...), JSONB, one row each
     uc_tomb        "this row was deleted at version N", so a till that asks
                    for changes since N-1 also learns about deletions
     uc_server_log  the HTTP/request log (middleware/dbSession.js)

   Plus read-only views (v_transactions, v_products, v_shifts, v_staff,
   v_activity) so the data is readable in the Neon SQL editor.

   Every write runs in ONE transaction that locks uc_meta, so versions are
   strictly increasing and two server instances cannot interleave writes.
   Use Neon's POOLED connection string (host contains "-pooler") on
   Vercel: serverless functions open many short connections.
   ==================================================================== */
import pg from 'pg';
import crypto from 'node:crypto';

export class ConflictError extends Error {
  constructor(conflicts) { super('conflict'); this.conflicts = conflicts; }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS uc_meta (
  id          int PRIMARY KEY CHECK (id = 1),
  db_id       text NOT NULL,
  version     bigint NOT NULL DEFAULT 0,
  tomb_floor  bigint NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS uc_doc (
  key    text PRIMARY KEY,
  ver    bigint NOT NULL,
  value  jsonb NOT NULL
);
CREATE TABLE IF NOT EXISTS uc_rows (
  coll   text NOT NULL,
  id     text NOT NULL,
  ord    double precision NOT NULL DEFAULT 0,
  ver    bigint NOT NULL,
  data   jsonb NOT NULL,
  PRIMARY KEY (coll, id)
);
CREATE INDEX IF NOT EXISTS uc_rows_ver ON uc_rows (ver);
CREATE INDEX IF NOT EXISTS uc_rows_coll_ord ON uc_rows (coll, ord);
CREATE TABLE IF NOT EXISTS uc_tomb (
  coll  text NOT NULL,
  id    text NOT NULL,
  ver   bigint NOT NULL,
  at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (coll, id)
);
CREATE INDEX IF NOT EXISTS uc_tomb_ver ON uc_tomb (ver);
CREATE TABLE IF NOT EXISTS uc_server_log (
  id      bigserial PRIMARY KEY,
  at      timestamptz NOT NULL DEFAULT now(),
  level   text NOT NULL,
  method  text,
  path    text,
  status  int,
  ms      real,
  who     text,
  ip      text,
  req_id  text,
  msg     text,
  meta    jsonb
);
CREATE INDEX IF NOT EXISTS uc_server_log_at ON uc_server_log (at DESC);

CREATE OR REPLACE VIEW v_transactions AS
  SELECT id, data->>'code' AS code, to_timestamp((data->>'at')::double precision / 1000) AS at,
         data->>'pkg' AS pkg, data->>'cashier' AS cashier, data->>'kind' AS kind,
         (data->>'total')::numeric AS total, data->>'method' AS method, data->>'status' AS status, data
  FROM uc_rows WHERE coll = 'tx';
CREATE OR REPLACE VIEW v_products AS
  SELECT id, split_part(coll, '.', 2) AS pkg, data->>'name' AS name, data->>'cat' AS category,
         (data->>'price')::numeric AS price, (data->>'stock')::numeric AS stock, data->>'barcode' AS barcode, data
  FROM uc_rows WHERE coll LIKE 'product.%';
CREATE OR REPLACE VIEW v_shifts AS
  SELECT id, data->>'pkg' AS pkg, data->>'cashier' AS cashier,
         to_timestamp((data->>'openAt')::double precision / 1000) AS open_at,
         to_timestamp(NULLIF(data->>'closeAt', '')::double precision / 1000) AS close_at,
         (data->>'variance')::numeric AS variance, (data->>'verified')::boolean AS verified, data
  FROM uc_rows WHERE coll = 'shifts';
CREATE OR REPLACE VIEW v_staff AS
  SELECT id, data->>'name' AS name, (data->>'active')::boolean AS active
  FROM uc_rows WHERE coll = 'staff';
CREATE OR REPLACE VIEW v_activity AS
  SELECT id, to_timestamp((data->>'at')::double precision / 1000) AS at, data->>'who' AS who,
         data->>'action' AS action, data->>'detail' AS detail, data->>'pkg' AS pkg
  FROM uc_rows WHERE coll = 'logs';
`;

/* Tombstones older than this are dropped; a till that has been offline
   longer than that does a full reload instead of a delta. */
const TOMB_KEEP_DAYS = 60;

export function createStore(config) {
  const url = config.db.url;
  const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /sslmode=disable/.test(url);
  const pool = new pg.Pool({
    connectionString: url,
    max: config.db.poolMax,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
    // Neon requires TLS; a local Postgres usually has none
    ssl: local ? false : { rejectUnauthorized: true },
  });
  pool.on('error', () => {});      // an idle client dropped by Neon: the pool replaces it

  const q = (text, params) => pool.query(text, params);

  async function tx(fn, mode = '') {
    const c = await pool.connect();
    try {
      await c.query('BEGIN' + (mode ? ' ' + mode : ''));
      const out = await fn(c);
      await c.query('COMMIT');
      return out;
    } catch (e) {
      try { await c.query('ROLLBACK'); } catch (_) {}
      throw e;
    } finally {
      c.release();
    }
  }

  const docsOut = (rows) => Object.fromEntries(rows.map((r) => [r.key, { value: r.value, ver: Number(r.ver) }]));
  const rowsOut = (rows) => {
    const out = {};
    for (const r of rows) (out[r.coll] ||= []).push({ id: r.id, ord: Number(r.ord), ver: Number(r.ver), data: r.data });
    return out;
  };

  return {
    kind: 'postgres',

    async init() {
      await tx(async (c) => {
        // several cold starts may race to create the tables
        await c.query('SELECT pg_advisory_xact_lock(727274)');
        await c.query(SCHEMA);
        await c.query('INSERT INTO uc_meta (id, db_id) VALUES (1, $1) ON CONFLICT (id) DO NOTHING', [crypto.randomUUID()]);
      });
    },

    async meta() {
      const { rows } = await q('SELECT db_id, version FROM uc_meta WHERE id = 1');
      return { dbId: rows[0].db_id, version: Number(rows[0].version) };
    },

    /* the working set: everything except old sales and old activity log */
    async load({ sinceMs, logCap }) {
      return tx(async (c) => {
        const m = (await c.query('SELECT db_id, version FROM uc_meta WHERE id = 1')).rows[0];
        const docs = (await c.query('SELECT key, ver, value FROM uc_doc')).rows;
        const rows = (await c.query(`
          SELECT coll, id, ord, ver, data FROM uc_rows WHERE coll NOT IN ('tx', 'logs')
          UNION ALL
          SELECT coll, id, ord, ver, data FROM uc_rows
            WHERE coll = 'tx' AND (ord >= $1 OR data->>'status' = 'void_pending')
          UNION ALL
          (SELECT coll, id, ord, ver, data FROM uc_rows WHERE coll = 'logs' ORDER BY ord DESC LIMIT $2)
          ORDER BY coll, ord`, [sinceMs, logCap])).rows;
        return { dbId: m.db_id, version: Number(m.version), docs: docsOut(docs), rows: rowsOut(rows) };
      }, 'ISOLATION LEVEL REPEATABLE READ READ ONLY');
    },

    /* everything written after version `since` */
    async changes(since) {
      return tx(async (c) => {
        const m = (await c.query('SELECT db_id, version, tomb_floor FROM uc_meta WHERE id = 1')).rows[0];
        const base = { dbId: m.db_id, version: Number(m.version) };
        if (since < Number(m.tomb_floor)) return { ...base, tooOld: true };
        if (since >= base.version) return { ...base, docs: {}, rows: {}, removed: {} };
        const docs = (await c.query('SELECT key, ver, value FROM uc_doc WHERE ver > $1', [since])).rows;
        const rows = (await c.query('SELECT coll, id, ord, ver, data FROM uc_rows WHERE ver > $1 ORDER BY coll, ord', [since])).rows;
        const tombs = (await c.query('SELECT coll, id FROM uc_tomb WHERE ver > $1', [since])).rows;
        const removed = {};
        for (const t of tombs) (removed[t.coll] ||= []).push(t.id);
        return { ...base, docs: docsOut(docs), rows: rowsOut(rows), removed };
      }, 'ISOLATION LEVEL REPEATABLE READ READ ONLY');
    },

    /* Write one batch. `guard` items are refused (ConflictError) if someone
       else wrote them after `base`. Docs with merge:'max' are merged with
       what is stored (the receipt counters), never overwritten. */
    async commit({ base, docs = [], upserts = [], removes = [] }) {
      return tx(async (c) => {
        const m = (await c.query('SELECT version, tomb_floor FROM uc_meta WHERE id = 1 FOR UPDATE')).rows[0];
        const current = Number(m.version);

        if (current > base) {
          const gRows = [...upserts, ...removes].filter((r) => r.guard);
          const gDocs = docs.filter((d) => d.guard).map((d) => d.key);
          const conflicts = [];
          if (gRows.length) {
            const colls = gRows.map((r) => r.coll), ids = gRows.map((r) => r.id);
            const hit = await c.query(`
              SELECT r.coll, r.id FROM uc_rows r JOIN unnest($1::text[], $2::text[]) AS k(coll, id)
                ON r.coll = k.coll AND r.id = k.id WHERE r.ver > $3
              UNION
              SELECT t.coll, t.id FROM uc_tomb t JOIN unnest($1::text[], $2::text[]) AS k(coll, id)
                ON t.coll = k.coll AND t.id = k.id WHERE t.ver > $3`, [colls, ids, base]);
            conflicts.push(...hit.rows.map((r) => ({ coll: r.coll, id: r.id })));
          }
          if (gDocs.length) {
            const hit = await c.query('SELECT key FROM uc_doc WHERE key = ANY($1::text[]) AND ver > $2', [gDocs, base]);
            conflicts.push(...hit.rows.map((r) => ({ doc: r.key })));
          }
          if (conflicts.length) throw new ConflictError(conflicts);
        }

        const ver = current + 1;
        for (const d of docs) {
          let value = d.value;
          if (d.merge === 'max') {
            const cur = (await c.query('SELECT value FROM uc_doc WHERE key = $1 FOR UPDATE', [d.key])).rows[0];
            value = { ...(value || {}) };
            for (const [k, v] of Object.entries(cur ? cur.value || {} : {})) value[k] = Math.max(Number(v) || 0, Number(value[k]) || 0);
          }
          await c.query(`INSERT INTO uc_doc (key, ver, value) VALUES ($1, $2, $3::jsonb)
                         ON CONFLICT (key) DO UPDATE SET ver = EXCLUDED.ver, value = EXCLUDED.value`, [d.key, ver, JSON.stringify(value ?? null)]);
          d.stored = value;
        }
        if (upserts.length) {
          await c.query(`INSERT INTO uc_rows (coll, id, ord, ver, data)
                         SELECT k.coll, k.id, k.ord, $5, k.data::jsonb
                         FROM unnest($1::text[], $2::text[], $3::float8[], $4::text[]) AS k(coll, id, ord, data)
                         ON CONFLICT (coll, id) DO UPDATE SET ord = EXCLUDED.ord, ver = EXCLUDED.ver, data = EXCLUDED.data`,
          [upserts.map((u) => u.coll), upserts.map((u) => u.id), upserts.map((u) => u.ord), upserts.map((u) => u.json), ver]);
          await c.query(`DELETE FROM uc_tomb t USING unnest($1::text[], $2::text[]) AS k(coll, id)
                         WHERE t.coll = k.coll AND t.id = k.id`, [upserts.map((u) => u.coll), upserts.map((u) => u.id)]);
        }
        if (removes.length) {
          const colls = removes.map((r) => r.coll), ids = removes.map((r) => r.id);
          await c.query(`DELETE FROM uc_rows r USING unnest($1::text[], $2::text[]) AS k(coll, id)
                         WHERE r.coll = k.coll AND r.id = k.id`, [colls, ids]);
          await c.query(`INSERT INTO uc_tomb (coll, id, ver) SELECT k.coll, k.id, $3 FROM unnest($1::text[], $2::text[]) AS k(coll, id)
                         ON CONFLICT (coll, id) DO UPDATE SET ver = EXCLUDED.ver, at = now()`, [colls, ids, ver]);
        }
        // now and then, forget very old deletions (and remember how far back
        // deltas are still complete)
        let floor = Number(m.tomb_floor);
        if (Math.random() < 0.02) {
          const gone = await c.query(`DELETE FROM uc_tomb WHERE at < now() - interval '${TOMB_KEEP_DAYS} days' RETURNING ver`);
          for (const r of gone.rows) floor = Math.max(floor, Number(r.ver));
        }
        await c.query('UPDATE uc_meta SET version = $1, tomb_floor = $2, updated_at = now() WHERE id = 1', [ver, floor]);
        return { version: ver, behind: current !== base };
      });
    },

    async appendLogs(entries, keepDays) {
      if (!entries.length) return;
      await q(`INSERT INTO uc_server_log (at, level, method, path, status, ms, who, ip, req_id, msg, meta)
               SELECT to_timestamp(k.at / 1000.0), k.level, k.method, k.path, k.status, k.ms, k.who, k.ip, k.req_id, k.msg, k.meta::jsonb
               FROM unnest($1::float8[], $2::text[], $3::text[], $4::text[], $5::int[], $6::real[], $7::text[], $8::text[], $9::text[], $10::text[], $11::text[])
                 AS k(at, level, method, path, status, ms, who, ip, req_id, msg, meta)`,
      ['at', 'level', 'method', 'path', 'status', 'ms', 'who', 'ip', 'reqId', 'msg', 'meta'].map((f) => entries.map((e) => (f === 'meta' ? (e.meta ? JSON.stringify(e.meta) : null) : e[f] ?? null))));
      if (Math.random() < 0.01) await q(`DELETE FROM uc_server_log WHERE at < now() - ($1 || ' days')::interval`, [String(keepDays)]);
    },

    async readLogs({ limit = 200, level = '', q: search = '', before = null } = {}) {
      const where = [], params = [];
      if (level) { params.push(level); where.push(`level = $${params.length}`); }
      if (search) { params.push('%' + search + '%'); where.push(`(path ILIKE $${params.length} OR msg ILIKE $${params.length} OR who ILIKE $${params.length})`); }
      if (before) { params.push(before); where.push(`id < $${params.length}`); }
      params.push(Math.min(limit, 1000));
      const { rows } = await q(`SELECT id, at, level, method, path, status, ms, who, ip, req_id, msg, meta FROM uc_server_log
        ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT $${params.length}`, params);
      return rows.map((r) => ({ ...r, id: Number(r.id), at: new Date(r.at).getTime() }));
    },

    /* cold start: drop every business record and start a new database id
       (every till sees the new id and throws its local copy away) */
    async wipe() {
      await tx(async (c) => {
        await c.query('TRUNCATE uc_doc, uc_rows, uc_tomb, uc_server_log');
        await c.query('UPDATE uc_meta SET db_id = $1, version = 0, tomb_floor = 0, updated_at = now() WHERE id = 1', [crypto.randomUUID()]);
      });
    },

    async close() { await pool.end(); },
  };
}
