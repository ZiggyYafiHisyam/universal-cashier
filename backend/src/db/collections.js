/* ====================================================================
   db/collections.js — how the business document maps onto storage.

   The app works on one document (see schema.js). In the database it is
   split so that a sale writes one row, not the whole shop:

     DOC_KEYS   small settings objects, one row each in `uc_doc`
     ROW_COLLS  arrays of records, one row per record in `uc_rows`

   Every row and doc key carries the database `version` it was last
   written at. That is what lets a till ask "what changed since version
   N?" and push only what it changed (services/state.service.js).

   order     how a collection is sorted when loaded:
               'index'  the array position (small lists the owner orders)
               a field  the record's own timestamp
   desc      newest first (the activity log)
   appendOnly  records are never deleted through sync: a till trimming its
               local copy (the 600-entry activity log, old sales) must not
               delete them from the database
   window    only the recent part is kept in memory and sent to the tills;
               the rest stays in the database (see config.historyDays)
   ==================================================================== */

export const PACKAGES = ['store', 'service'];

export const ROW_COLLS = [
  { name: 'staff', path: ['staff'], order: 'index', serverOnly: true },
  { name: 'stations', path: ['stations'], order: 'index' },
  { name: 'product.store', path: ['catalog', 'store'], order: 'index' },
  { name: 'product.service', path: ['catalog', 'service'], order: 'index' },
  { name: 'ingredient.store', path: ['ingredients', 'store'], order: 'index' },
  { name: 'ingredient.service', path: ['ingredients', 'service'], order: 'index' },
  { name: 'tx', path: ['tx'], order: 'at', appendOnly: true, window: 'history' },
  { name: 'shifts', path: ['shifts'], order: 'openAt', appendOnly: true },
  { name: 'sessions', path: ['sessions'], order: 'startAt' },
  { name: 'requests', path: ['requests'], order: 'at', appendOnly: true },
  { name: 'restocks', path: ['restocks'], order: 'at', appendOnly: true },
  { name: 'opnames', path: ['opnames'], order: 'at', appendOnly: true },
  { name: 'held', path: ['held'], order: 'at' },
  { name: 'logs', path: ['logs'], order: 'at', desc: true, appendOnly: true, window: 'logs' },
];

export const COLL = Object.fromEntries(ROW_COLLS.map((c) => [c.name, c]));

/* `auth` holds the owner password hash and lockout counters: it never
   leaves the server. `seq` is the per-day receipt counter, merged by max. */
export const DOC_KEYS = ['biz', 'brand', 'rates', 'happy', 'equip', 'seq', 'auth'];
export const SERVER_ONLY_DOCS = ['auth'];

/* What a till may push, and what only the owner may push. */
export const CLIENT_DOCS = { owner: ['biz', 'brand', 'rates', 'happy', 'equip', 'seq'], cashier: ['seq'] };

/* the in-memory activity log keeps this many entries (same as the frontend) */
export const LOG_CAP = 600;

export const rowKey = (coll, id) => coll + '\u0000' + id;

export function getArr(doc, c) {
  let o = doc;
  for (let i = 0; i < c.path.length - 1; i++) {
    if (!o[c.path[i]] || typeof o[c.path[i]] !== 'object') o[c.path[i]] = {};
    o = o[c.path[i]];
  }
  const last = c.path[c.path.length - 1];
  if (!Array.isArray(o[last])) o[last] = [];
  return o[last];
}

export function setArr(doc, c, arr) {
  let o = doc;
  for (let i = 0; i < c.path.length - 1; i++) {
    if (!o[c.path[i]] || typeof o[c.path[i]] !== 'object') o[c.path[i]] = {};
    o = o[c.path[i]];
  }
  o[c.path[c.path.length - 1]] = arr;
}

/* the sort key stored next to a row */
export function ordOf(c, rec, index) {
  if (c.order === 'index') return index;
  const v = Number(rec && rec[c.order]);
  return Number.isFinite(v) ? v : 0;
}

/* put rows back into array order after a merge */
export function sortRows(c, rows) {
  return rows.sort((a, b) => (c.desc ? b.ord - a.ord : a.ord - b.ord));
}
