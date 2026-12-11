/* ====================================================================
   /api/transactions, /api/requests — sales and the void flow.

   GET  /api/transactions?pkg=store&range=7d&q=CASH&limit=50&offset=0
   GET  /api/transactions/:id
   POST /api/transactions                          create a sale / rental bill
   POST /api/transactions/:id/void-request         cashier asks
   GET  /api/requests?status=pending
   POST /api/requests/:id/decide  { approve }      OWNER ONLY
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { requirePackage } from '../db/schema.js';
import { rangeBounds } from '../services/reports.service.js';
import { createTransaction, requestVoid, decideVoid } from '../services/sales.service.js';
import { rp } from '../lib/format.js';

export const transactionRoutes = Router();
export const requestRoutes = Router();

transactionRoutes.get('/', wrap(async (req, res) => {
  let rows = db.data.tx;
  if (req.query.pkg) rows = rows.filter((t) => t.pkg === requirePackage(req.query.pkg));
  if (req.query.range) { const [from, to] = rangeBounds(req.query.range); rows = rows.filter((t) => t.at >= from && t.at < to); }
  if (req.query.shiftId) rows = rows.filter((t) => t.shiftId === req.query.shiftId);
  if (req.query.status) rows = rows.filter((t) => t.status === req.query.status);
  if (req.query.method) rows = rows.filter((t) => t.method === req.query.method);
  if (req.query.q) {
    const q = String(req.query.q).toLowerCase();
    rows = rows.filter((t) => t.code.toLowerCase().includes(q) || t.cashier.toLowerCase().includes(q) ||
      t.lines.some((l) => l.name.toLowerCase().includes(q)));
  }

  const limit = Math.min(parseInt(req.query.limit, 10) || 50, 500);
  const offset = parseInt(req.query.offset, 10) || 0;
  const sorted = rows.slice().sort((a, b) => b.at - a.at);
  res.json({ total: sorted.length, limit, offset, rows: sorted.slice(offset, offset + limit) });
}));

transactionRoutes.get('/:id', wrap(async (req, res) => {
  const t = db.data.tx.find((x) => x.id === req.params.id) ||
            db.data.tx.find((x) => x.code === req.params.id);
  if (!t) throw ApiError.notFound('Transaksi tidak ditemukan');
  res.json(t);
}));

transactionRoutes.post('/', requireAuth, wrap(async (req, res) => {
  const { tx, change } = createTransaction(req.body, req.user);
  res.locals.audit = {
    action: tx.kind === 'rental' ? 'Selesai sewa' : 'Transaksi',
    detail: `${tx.code} · ${rp(tx.total)} · ${tx.method.toUpperCase()}`,
    pkg: tx.pkg,
  };
  req.log.info('transaksi dibuat', { code: tx.code, total: tx.total, method: tx.method, lines: tx.lines.length });
  res.status(201).json({ tx, change });
}));

transactionRoutes.post('/:id/void-request', requireAuth, wrap(async (req, res) => {
  const reqDoc = requestVoid(req.params.id, req.body, req.user);
  const tx = db.data.tx.find((t) => t.id === reqDoc.txId);
  res.locals.audit = { action: `Minta ${reqDoc.type.toLowerCase()}`, detail: `${tx.code} — ${reqDoc.reason}`, pkg: reqDoc.pkg };
  res.status(201).json(reqDoc);
}));

/* ---------------- void / refund decisions ---------------- */
requestRoutes.get('/', wrap(async (req, res) => {
  let rows = db.data.requests;
  if (req.query.pkg) rows = rows.filter((r) => r.pkg === requirePackage(req.query.pkg));
  if (req.query.status) rows = rows.filter((r) => r.status === req.query.status);
  const withTx = rows.slice().sort((a, b) => b.at - a.at)
    .map((r) => ({ ...r, tx: db.data.tx.find((t) => t.id === r.txId) || null }));
  res.json({ total: withTx.length, rows: withTx });
}));

/* The one rule the whole void flow exists for: a cashier cannot void
   their own sale. requireOwner is what enforces it. */
requestRoutes.post('/:id/decide', requireOwner, wrap(async (req, res) => {
  if (typeof req.body.approve !== 'boolean') throw ApiError.badRequest('approve harus true atau false');
  const out = decideVoid(req.params.id, req.body.approve, req.user);
  res.locals.audit = {
    action: req.body.approve ? `${out.request.type} disetujui` : `${out.request.type} ditolak`,
    detail: `${out.tx.code} · ${rp(out.tx.total)}${req.body.approve && out.tx.kind === 'sale' ? ' · stok dikembalikan' : ''}`,
    pkg: out.request.pkg,
  };
  req.log.info('keputusan void', { requestId: out.request.id, approve: req.body.approve, tx: out.tx.code });
  res.json(out);
}));
