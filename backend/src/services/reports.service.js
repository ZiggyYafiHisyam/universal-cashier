/* ====================================================================
   services/reports.service.js — the numbers the owner screens show.

   Computed on demand from the `tx` collection. At a few thousand
   transactions that is well under a millisecond, so there is nothing
   cached and nothing to invalidate. If the shop ever outgrows that,
   this is the file to add a daily rollup to.
   ==================================================================== */
import { db } from '../db/index.js';
import { startOfDay, dayKey } from '../lib/ids.js';
import { requirePackage } from '../db/schema.js';
import { lowStock } from './stock.service.js';

/* Voided sales never count towards revenue. */
const countable = (t, pkg) => t.pkg === pkg && t.status !== 'voided';

export function txBetween(pkg, from, to = Infinity) {
  return db.data.tx.filter((t) => countable(t, pkg) && t.at >= from && t.at < to);
}

/* range: 'today' | '7d' | '30d' | a number of days */
export function rangeBounds(range = 'today') {
  const t = startOfDay();
  if (range === 'today') return [t, Infinity];
  const days = range === '7d' ? 7 : range === '30d' ? 30 : Math.max(1, parseInt(range, 10) || 1);
  return [t - (days - 1) * 86400000, Infinity];
}

export function summary(pkgRaw, range = 'today') {
  const pkg = requirePackage(pkgRaw);
  const [from, to] = rangeBounds(range);
  const rows = txBetween(pkg, from, to);

  const revenue = rows.reduce((a, t) => a + t.total, 0);
  const byMethod = rows.reduce((a, t) => { a[t.method] = (a[t.method] || 0) + t.total; return a; }, {});

  // same window yesterday, so "vs kemarin" compares like with like
  const prev = txBetween(pkg, from - 86400000, from);
  const nowOffset = Date.now() - startOfDay();
  const prevSoFar = prev.filter((t) => t.at - startOfDay(t.at) <= nowOffset);

  return {
    pkg, range, from, to: to === Infinity ? null : to,
    revenue,
    txCount: rows.length,
    average: rows.length ? Math.round(revenue / rows.length) : 0,
    byMethod,
    vsYesterday: {
      revenue: prevSoFar.reduce((a, t) => a + t.total, 0),
      txCount: prevSoFar.length,
    },
    lowStock: lowStock(pkg),
    openShift: db.data.shifts.find((s) => s.pkg === pkg && !s.closeAt) || null,
    pendingRequests: db.data.requests.filter((r) => r.pkg === pkg && r.status === 'pending').length,
  };
}

/* Revenue per day for the last n days — the dashboard's bar chart. */
export function daily(pkgRaw, days = 7) {
  const pkg = requirePackage(pkgRaw);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const from = startOfDay() - i * 86400000;
    const rows = txBetween(pkg, from, from + 86400000);
    out.push({ day: dayKey(from), at: from, revenue: rows.reduce((a, t) => a + t.total, 0), txCount: rows.length });
  }
  return out;
}

/* Revenue per hour of the current day — shows the lunch and evening peaks. */
export function hourly(pkgRaw) {
  const pkg = requirePackage(pkgRaw);
  const buckets = Array.from({ length: 24 }, (_, h) => ({ hour: h, revenue: 0, txCount: 0 }));
  for (const t of txBetween(pkg, startOfDay())) {
    const b = buckets[new Date(t.at).getHours()];
    b.revenue += t.total; b.txCount += 1;
  }
  return buckets;
}

/* Best sellers by quantity, then by revenue. */
export function bestSellers(pkgRaw, range = 'today', limit = 10) {
  const pkg = requirePackage(pkgRaw);
  const [from, to] = rangeBounds(range);
  const acc = new Map();
  for (const t of txBetween(pkg, from, to)) {
    for (const l of t.lines) {
      const key = l.itemId || l.name;
      const row = acc.get(key) || { itemId: l.itemId || null, name: l.name, qty: 0, revenue: 0 };
      row.qty += l.qty;
      row.revenue += l.total;
      acc.set(key, row);
    }
  }
  return [...acc.values()].sort((a, b) => b.qty - a.qty || b.revenue - a.revenue).slice(0, limit);
}

/* Flat rows for the CSV / Excel export the owner screen offers. */
export function exportRows(pkgRaw, range = 'today') {
  const pkg = requirePackage(pkgRaw);
  const [from, to] = rangeBounds(range);
  return txBetween(pkg, from, to)
    .sort((a, b) => a.at - b.at)
    .flatMap((t) => t.lines.map((l) => ({
      kode: t.code,
      waktu: new Date(t.at).toISOString(),
      kasir: t.cashier,
      jenis: t.kind,
      item: l.name,
      qty: l.qty,
      harga: l.price,
      subtotal: l.total,
      diskon_transaksi: t.disc,
      total_transaksi: t.total,
      metode: t.method,
      stasiun: t.station || '',
      meja: t.table || '',
    })));
}

export function toCSV(rows) {
  if (!rows.length) return '';
  const head = Object.keys(rows[0]);
  const cell = (v) => {
    const s = String(v ?? '');
    return /[",\n;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  return [head.join(';'), ...rows.map((r) => head.map((h) => cell(r[h])).join(';'))].join('\r\n');
}
