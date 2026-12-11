/* ====================================================================
   /api/stock — restock and stock opname (physical count).

   GET  /api/stock?pkg=store            everything with its stock level
   GET  /api/stock/low?pkg=store        only what needs ordering
   POST /api/stock/restock              owner: goods in
   GET  /api/stock/restocks?pkg=store   purchase history
   POST /api/stock/opname               owner: physical count -> differences
   GET  /api/stock/opnames?pkg=store    count history

   A restock raises stock and records the supplier and purchase price.
   An opname does not "fix" anything quietly: the difference between the
   system figure and the counted figure is written down, which is the
   whole point of counting.
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { requireOwner } from '../middleware/auth.js';
import { requirePackage, requireFields } from '../db/schema.js';
import { productsOf, ingredientsOf, stockRef, stockOf, hasRecipe, lowStock } from '../services/stock.service.js';
import { rp } from '../lib/format.js';

export const stockRoutes = Router();

/* One list of everything that has a stock level: plain products and raw
   ingredients. Recipe products are shown but are not counted directly —
   their stock comes from the ingredients. */
stockRoutes.get('/', wrap(async (req, res) => {
  const pkg = requirePackage(req.query.pkg);
  res.json({
    pkg,
    products: productsOf(pkg).map((i) => ({
      id: i.id, name: i.name, cat: i.cat, stock: stockOf(i), min: i.min,
      countable: !hasRecipe(i), unit: '',
      status: stockOf(i) <= 0 ? 'habis' : stockOf(i) <= i.min ? 'menipis' : 'aman',
    })),
    ingredients: ingredientsOf(pkg).map((g) => ({
      id: g.id, name: g.name, stock: g.stock, min: g.min, unit: g.unit, cost: g.cost, countable: true,
      status: g.stock <= 0 ? 'habis' : g.stock <= g.min ? 'menipis' : 'aman',
    })),
  });
}));

stockRoutes.get('/low', wrap(async (req, res) => {
  const pkg = requirePackage(req.query.pkg);
  res.json({ pkg, rows: lowStock(pkg) });
}));

/* ---------------- restock ---------------- */
stockRoutes.get('/restocks', wrap(async (req, res) => {
  let rows = db.data.restocks;
  if (req.query.pkg) rows = rows.filter((r) => r.pkg === requirePackage(req.query.pkg));
  res.json({ total: rows.length, rows: rows.slice().sort((a, b) => b.at - a.at) });
}));

stockRoutes.post('/restock', requireOwner, wrap(async (req, res) => {
  const pkg = requirePackage(req.body.pkg);
  requireFields(req.body, ['itemId', 'qty']);
  const target = stockRef(req.body.itemId);
  if (!target) throw ApiError.notFound('Barang atau bahan tidak ditemukan');
  if (hasRecipe(target)) throw ApiError.badRequest('Produk resep tidak di-restock langsung — restock bahannya');

  const qty = Number(req.body.qty);
  if (!(qty > 0)) throw ApiError.badRequest('qty harus lebih dari 0');
  const cost = Number(req.body.cost) || 0;

  const row = {
    id: uid('rs'), at: Date.now(), pkg,
    itemId: target.id, name: target.name, qty,
    supplier: String(req.body.supplier || ''), cost,
    by: req.user.name,
  };
  db.write((d) => {
    target.stock = Math.round((target.stock + qty) * 1000) / 1000;
    d.restocks.push(row);
  });

  res.locals.audit = { action: 'Restock', detail: `${target.name} +${qty}${row.supplier ? ` (${row.supplier})` : ''} · ${rp(cost)}`, pkg };
  req.log.info('restock', { item: target.name, qty, newStock: target.stock, cost });
  res.status(201).json({ restock: row, stock: target.stock });
}));

/* ---------------- opname (physical count) ---------------- */
stockRoutes.get('/opnames', wrap(async (req, res) => {
  let rows = db.data.opnames;
  if (req.query.pkg) rows = rows.filter((o) => o.pkg === requirePackage(req.query.pkg));
  res.json({ total: rows.length, rows: rows.slice().sort((a, b) => b.at - a.at) });
}));

stockRoutes.post('/opname', requireOwner, wrap(async (req, res) => {
  const pkg = requirePackage(req.body.pkg);
  if (!Array.isArray(req.body.items) || !req.body.items.length) throw ApiError.badRequest('items tidak boleh kosong');

  const items = [];
  for (const row of req.body.items) {
    const target = stockRef(row.itemId);
    if (!target) throw ApiError.badRequest(`Tidak ditemukan: ${row.itemId}`);
    if (hasRecipe(target)) throw ApiError.badRequest(`${target.name} adalah produk resep — hitung bahannya`);
    const counted = Number(row.counted);
    if (!Number.isFinite(counted) || counted < 0) throw ApiError.badRequest(`counted tidak valid untuk ${target.name}`);
    items.push({ itemId: target.id, name: target.name, system: target.stock, counted, diff: Math.round((counted - target.stock) * 1000) / 1000 });
  }

  const record = { id: uid('op'), at: Date.now(), pkg, by: req.user.name, items, note: String(req.body.note || '') };

  // the counted figure becomes the truth; the difference is kept on record
  db.write((d) => {
    for (const row of items) { const t = stockRef(row.itemId); if (t) t.stock = row.counted; }
    d.opnames.push(record);
  });

  const off = items.filter((i) => i.diff !== 0);
  res.locals.audit = {
    action: 'Stok opname',
    detail: `${items.length} item dihitung · ${off.length ? off.map((i) => `${i.name} ${i.diff > 0 ? '+' : ''}${i.diff}`).join(', ') : 'semua cocok'}`,
    pkg,
  };
  req.log[off.length ? 'warn' : 'info']('opname selesai', { counted: items.length, mismatched: off.length });
  res.status(201).json(record);
}));
