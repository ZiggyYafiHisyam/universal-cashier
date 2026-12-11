/* ====================================================================
   Universal Cashier — frontend
   07-pricing.js
   Transaction codes, unit/pack/promo pricing, totals, happy hour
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
function isHappy(t = Date.now()) {
  const h = S.happy; if (!h.on) return false;
  const d = new Date(t), cur = pad(d.getHours()) + ':' + pad(d.getMinutes());
  return cur >= h.start && cur < h.end;
}

