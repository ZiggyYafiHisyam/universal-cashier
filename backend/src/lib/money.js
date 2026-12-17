/* ====================================================================
   lib/money.js — pricing rules.

   These MUST match frontend/js/07-pricing.js. The frontend prices the
   cart so the cashier sees a total instantly; the backend re-prices the
   same lines when a transaction is posted, so a tampered or stale client
   cannot invent a total. If you change a rule, change it in both files.
   ==================================================================== */
import { pad } from './ids.js';

export const r100 = (n) => Math.round(n / 100) * 100;

/* promo is a percentage off the list price, rounded to Rp 100 */
export const unitPrice = (item) => r100(item.price * (1 - (item.promo || 0) / 100));

/* pack/wholesale price kicks in once qty reaches packQty (Aqua 24 = Rp 84.000) */
export function linePrice(item, qty) {
  if (!item) return 0;
  const u = unitPrice(item);
  if (item.packQty && item.packPrice && qty >= item.packQty) {
    const packs = Math.floor(qty / item.packQty);
    return packs * item.packPrice + (qty % item.packQty) * u;
  }
  return u * qty;
}

/* disc: { type: 'pct' | 'rp', val } */
export function totals(lines, disc) {
  const sub = lines.reduce((a, l) => a + (l.total ?? 0), 0);
  const d = !disc || !disc.val ? 0
    : disc.type === 'pct' ? r100(sub * Math.min(disc.val, 100) / 100)
    : Math.min(disc.val, sub);
  return { sub, disc: d, total: Math.max(0, sub - d) };
}

/* CASH-071226-001 / QRIS-071226-001, numbered per day + method + package */
export function nextCode(seq, method, pkg, t = Date.now()) {
  const d = new Date(t);
  const k = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${method}${pkg}`;
  seq[k] = (seq[k] || 0) + 1;
  return (method === 'cash' ? 'CASH' : 'QRIS') + '-' +
    pad(d.getDate()) + pad(d.getMonth() + 1) + String(d.getFullYear()).slice(2) +
    '-' + String(seq[k]).padStart(3, '0');
}

/* per-started-15-minutes, used for overtime and open billing */
export const quartersFrom = (ms) => Math.max(0, Math.ceil(ms / (15 * 60_000)));

/* ---------------- rental packages ---------------- */
/* Each station carries its own Rp-per-hour `rate`. A longer booking gets
   `hourOff` taken off every hour after the first, at most `maxOff` times:

     1 jam  rate
     2 jam  rate x 2 - hourOff
     3 jam  rate x 3 - hourOff x 2        (with the default maxOff of 2)
     4 jam  rate x 4 - hourOff x 2        no further discount

   Read the rules off a `rates` doc of any age — a shop set up before
   stations had their own rate has the old { ps, billiard } table here. */
export function rateRules(rates) {
  const r = rates && typeof rates === 'object' ? rates : {};
  return {
    hourOff: Math.max(0, Math.round(Number(r.hourOff) || 0)),
    maxOff: Number.isFinite(Number(r.maxOff)) ? Math.max(0, Math.round(Number(r.maxOff))) : 2,
  };
}

/* What a package of `hours` costs on a station charging `rate` per hour. */
export function pkgPrice(rate, hours, rates) {
  const { hourOff, maxOff } = rateRules(rates);
  const h = Math.max(0, Number(hours) || 0);
  const steps = Math.min(Math.max(0, Math.ceil(h) - 1), maxOff);
  return Math.max(0, r100((Number(rate) || 0) * h - hourOff * steps));
}
