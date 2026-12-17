/* ====================================================================
   Universal Cashier — frontend
   07-pricing.js
   Transaction codes, unit/pack/promo pricing, totals, rental packages

   Must match backend/src/lib/money.js — the server re-prices everything
   a till sends, so a rule that differs here shows up as a wrong total.
   ==================================================================== */

function nextCode(method, t = Date.now()) {
  const k = dkey(t) + method + S.pkg;
  S.seq[k] = (S.seq[k] || 0) + 1;
  const d = new Date(t);
  return (method === 'cash' ? 'CASH' : 'QRIS') + '-' + pad(d.getDate()) + pad(d.getMonth() + 1) + String(d.getFullYear()).slice(2) + '-' + String(S.seq[k]).padStart(3, '0');
}

/* ---------------- pricing ---------------- */
function unitPrice(it) { return r100(it.price * (1 - (it.promo || 0) / 100)); }
function linePrice(it, qty) {
  if (!it) return 0;
  const u = unitPrice(it);
  if (it.packQty && it.packPrice && qty >= it.packQty) {
    const packs = Math.floor(qty / it.packQty);
    return packs * it.packPrice + (qty % it.packQty) * u;
  }
  return u * qty;
}
function lineTotal(l) { return l.itemId ? linePrice(itemById(l.itemId), l.qty) : l.price * l.qty; }
function totals(lines, disc) {
  const sub = lines.reduce((a, l) => a + lineTotal(l), 0);
  const d = !disc || !disc.val ? 0 : disc.type === 'pct' ? r100(sub * Math.min(disc.val, 100) / 100) : Math.min(disc.val, sub);
  return { sub, disc: d, total: Math.max(0, sub - d) };
}
/* ---------------- rental packages ---------------- */
/* Every station carries its own Rp-per-hour `rate`. S.rates is not a price
   list any more — it is the house rule that turns that rate into a package
   price: hourOff taken off each hour after the first, at most maxOff times.

     1 jam   rate
     2 jam   rate x 2 - hourOff
     3 jam   rate x 3 - hourOff x 2

   Read through rateRules() so a shop saved before stations had their own
   rate (S.rates was { ps, billiard }) still renders instead of throwing. */
function rateRules(r = S.rates) {
  const v = r && typeof r === 'object' ? r : {};
  return {
    hourOff: Math.max(0, Math.round(num(v.hourOff))),
    maxOff: Number.isFinite(Number(v.maxOff)) ? Math.max(0, Math.round(Number(v.maxOff))) : 2,
  };
}
const rateOf = (st) => Math.max(0, Math.round(num(st && st.rate)));

function pkgPrice(rate, hours, rules = S.rates) {
  const { hourOff, maxOff } = rateRules(rules);
  const h = Math.max(0, Number(hours) || 0);
  const steps = Math.min(Math.max(0, Math.ceil(h) - 1), maxOff);
  return Math.max(0, r100((Number(rate) || 0) * h - hourOff * steps));
}

