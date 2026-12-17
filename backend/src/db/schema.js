/* ====================================================================
   db/schema.js — what every record looks like, and the guards that keep
   junk out of the database.

   There is no ORM here on purpose: the shape below IS the schema. Read
   it top to bottom and you know the whole data model. docs/DATA-MODEL.md
   is the same information in prose.
   ==================================================================== */
import { ApiError } from '../lib/errors.js';
import { defaultBrand, defaultBiz, normBiz, defaultEquip } from './defaults.js';
import { rateRules } from '../lib/money.js';
import { PACKAGES } from './collections.js';

export { PACKAGES };

/* --------------------------------------------------------------------
   THE DOCUMENT
   --------------------------------------------------------------------
   v           schema version (1)
   biz         { store, service, packages }  shop name per package + which packages are in use
   auth        { ownerEmail, ownerHash, gen, fails, lockUntil }   server only, never sent
   brand       { store: Brand, service: Brand }
   staff       Staff[]
   catalog     { store: Product[], service: Product[] }
   ingredients { store: Ingredient[], service: Ingredient[] }
   stations    Station[]                     service package only
   rates       { hourOff, maxOff }           package discount rule, not a price
   equip       { ps: {item:qty}, billiard: {item:qty} }         checklist templates
   sessions    Session[]                     running rentals
   tx          Tx[]                          every sale / rental bill
   shifts      Shift[]
   requests    VoidRequest[]
   restocks    Restock[]
   opnames     Opname[]                      physical stock counts
   logs        AuditEntry[]                  newest first, capped at 600
   held        HeldOrder[]
   seq         { 'YYYY-MM-DDcashstore': n }  per-day transaction counters

   Device-only fields (theme, density, showPics, session, outbox, pkg,
   night) are NOT stored here — they stay in each browser's localStorage.
   See frontend/js/06-sync.js: SERVER_KEYS / DEVICE_KEYS.
   -------------------------------------------------------------------- */

/* Product
   { id, name, cat, price, stock, min, fnb, barcode,
     packQty, packPrice, promo, emoji, img?, recipe?: [{ingId, qty}] }
   A product WITH a recipe has no stock of its own — its stock is how many
   portions its ingredients allow (see services/stock.service.js). */
export const PRODUCT_FIELDS = ['name', 'cat', 'price', 'stock', 'min', 'fnb', 'barcode',
  'packQty', 'packPrice', 'promo', 'emoji', 'img', 'recipe'];

/* Ingredient  { id, name, unit, stock, min, cost } — cost is Rp per unit */
export const INGREDIENT_FIELDS = ['name', 'unit', 'stock', 'min', 'cost'];

/* Staff  { id, name, pkgs, pinHash, active, gen, fails, lockUntil }
   pkgs: the packages this cashier works in (['store'], ['service'] or both;
   missing on cashiers saved before it existed = both)
   pinHash/fails/lockUntil never leave the server; clients see
   { id, name, active, hasPin }. `gen` bumps when the PIN changes or the
   cashier is deactivated, which invalidates their open tokens. */
export const STAFF_FIELDS = ['name', 'active'];

/* Station  { id, name, kind:'ps'|'billiard', rate, img?, maint }
   `rate` is this station's own price in Rp per hour — a VIP room is just a
   station with a bigger number, which is why there is no tier any more.
   A package of 2-3 hours is discounted by the `rates` rule (lib/money.js). */
export const STATION_FIELDS = ['name', 'kind', 'rate', 'img', 'maint'];

/* Tx
   { id, code, at, pkg, shiftId, cashier, kind:'sale'|'rental',
     lines: [{ itemId?, name, qty, price, total, mods, note, fnb }],
     sub, disc, total, method:'cash'|'qris', paid,
     status:'paid'|'void_pending'|'voided', synced,
     orderType:'dinein'|'takeaway'|'', table, station, minutes,
     moves: { stockRefId: qty }   what was deducted, so a void returns exactly that
   } */

/* Shift
   { id, pkg, cashier, openAt, openCash, denomsOpen, closeAt,
     cashSales, qrisSales, txCount, expectedCash, countedCash, denomsClose,
     variance, note, verified, verifiedAt } */

/* Session (a running rental)
   { id, stationId, mode:'prepaid'|'open', hours, startAt,
     ext: [{min, at}], rate, hhPct, customer,
     tab: [{itemId, name, price, qty}], equipOut, moves, by,
     warned: {soon,over}, stopAt?, stopReason? } */

/* VoidRequest { id, txId, type:'Void'|'Refund', reason, by, at,
                 status:'pending'|'approved'|'rejected', pkg, decidedBy?, decidedAt? } */

/* Restock { id, at, pkg, itemId, name, qty, supplier, cost, by } */
/* Opname  { id, at, pkg, by, items: [{itemId, name, system, counted, diff}] } */
/* AuditEntry { id, at, who, action, detail, pkg } */

/* --------------------------------------------------------------------
   Guards
   -------------------------------------------------------------------- */
export function requirePackage(pkg) {
  if (!PACKAGES.includes(pkg)) throw ApiError.badRequest(`pkg harus salah satu dari: ${PACKAGES.join(', ')}`);
  return pkg;
}

/* Keep only known fields, coerce the numbers. Anything a client sends that
   is not in `fields` is dropped rather than stored. */
export function pick(body, fields) {
  const out = {};
  for (const f of fields) if (body[f] !== undefined) out[f] = body[f];
  return out;
}

export function numberFields(obj, fields) {
  for (const f of fields) {
    if (obj[f] === undefined) continue;
    const n = Number(obj[f]);
    if (!Number.isFinite(n)) throw ApiError.badRequest(`${f} harus angka`);
    obj[f] = n;
  }
  return obj;
}

export function requireFields(body, fields) {
  const missing = fields.filter((f) => body[f] === undefined || body[f] === '' || body[f] === null);
  if (missing.length) throw ApiError.badRequest('Field wajib belum diisi: ' + missing.join(', '), { missing });
  return body;
}

/* --------------------------------------------------------------------
   normalize(doc) — make an incoming or on-disk document safe to use.
   Fills in collections that are missing, drops device-only keys that an
   older client may still be pushing, and runs the same migration the
   frontend does so both sides agree on defaults.
   -------------------------------------------------------------------- */
const DEVICE_ONLY = ['theme', 'density', 'showPics', 'session', 'outbox', 'online',
  'offlineManual', 'lastSync', 'night', 'pkg', 'ownerPass', '_sync'];

const ARRAYS = ['staff', 'stations', 'sessions', 'tx', 'shifts', 'requests', 'logs', 'restocks', 'opnames', 'held'];

export function normalize(doc) {
  const s = { ...doc };
  for (const k of DEVICE_ONLY) delete s[k];

  s.v = 1;
  for (const k of ARRAYS) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.seq || typeof s.seq !== 'object') s.seq = {};
  if (!s.auth || typeof s.auth !== 'object') s.auth = {};
  s.biz = s.biz ? normBiz(s.biz) : defaultBiz();
  if (!s.catalog) s.catalog = { store: [], service: [] };
  for (const pk of PACKAGES) if (!Array.isArray(s.catalog[pk])) s.catalog[pk] = [];
  if (!s.ingredients) s.ingredients = { store: [], service: [] };
  for (const pk of PACKAGES) if (!Array.isArray(s.ingredients[pk])) s.ingredients[pk] = [];
  /* Stations used to share one rates table keyed by kind + tier. A shop
     saved in that shape gets each station its own `rate` carried over from
     the row it used to point at, so nothing is silently repriced to zero.
     Runs once: `rates` is rewritten below and the old shape never returns. */
  const old = doc.rates;
  if (old && old.ps && typeof old.ps === 'object' && 'reguler' in old.ps) {
    for (const st of s.stations) {
      if (st && typeof st.rate !== 'number') st.rate = Number(old[st.kind]?.[st.tier]) || 0;
      if (st) delete st.tier;
    }
  }
  s.rates = rateRules(s.rates);
  delete s.happy;                 // happy hour was removed; the doc goes with it
  if (!s.equip) s.equip = defaultEquip();

  if (!s.brand) s.brand = defaultBrand();
  for (const pk of PACKAGES) s.brand[pk] = { ...defaultBrand()[pk], ...(s.brand[pk] || {}) };
  return s;
}
