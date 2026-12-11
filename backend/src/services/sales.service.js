/* ====================================================================
   services/sales.service.js — transactions and voids, priced server-side.

   This is the path a real (non-mockup) checkout should take. The frontend
   still prices the cart locally so the cashier sees a total instantly,
   but when the sale is posted here the lines are re-priced from the
   catalogue and the stock is checked. A stale tab or a tampered request
   cannot set its own total.

   createTransaction()  POST /api/transactions
   requestVoid()        POST /api/transactions/:id/void-request   (cashier)
   decideVoid()         POST /api/requests/:id/decide             (owner only)
   ==================================================================== */
import { db } from '../db/index.js';
import { ApiError } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { linePrice, unitPrice, totals, nextCode } from '../lib/money.js';
import { requirePackage } from '../db/schema.js';
import { productById, assertAvailable, moveStock, needsOf } from './stock.service.js';

/* --------------------------------------------------------------------
   createTransaction
   body: { pkg, kind:'sale'|'rental', method:'cash'|'qris', paid,
           lines: [{ itemId?, name?, qty, price?, mods?, note? }],
           disc?: { type:'pct'|'rp', val }, orderType?, table?,
           station?, minutes?, shiftId? }
   -------------------------------------------------------------------- */
export function createTransaction(body, user) {
  const pkg = requirePackage(body.pkg);
  const kind = body.kind === 'rental' ? 'rental' : 'sale';
  const method = body.method === 'qris' ? 'qris' : 'cash';

  if (!Array.isArray(body.lines) || !body.lines.length) throw ApiError.badRequest('lines tidak boleh kosong');

  // --- re-price every line from the catalogue ---
  const lines = body.lines.map((l) => {
    const qty = Number(l.qty);
    if (!Number.isFinite(qty) || qty <= 0) throw ApiError.badRequest(`qty tidak valid untuk "${l.name || l.itemId}"`);

    if (l.itemId) {
      const it = productById(l.itemId);
      if (!it) throw ApiError.badRequest(`Produk tidak ditemukan: ${l.itemId}`);
      return {
        itemId: it.id, name: it.name, qty,
        price: unitPrice(it),                      // server price, not the client's
        total: linePrice(it, qty),                 // handles pack price + promo
        mods: l.mods || '', note: l.note || '', fnb: !!it.fnb,
      };
    }
    // a rental / manual line has no catalogue entry: the price is whatever
    // the session bill worked out, so it is taken as given but must be a number
    const price = Number(l.price);
    if (!Number.isFinite(price) || price < 0) throw ApiError.badRequest(`price tidak valid untuk "${l.name}"`);
    if (!l.name) throw ApiError.badRequest('Baris tanpa itemId wajib punya name');
    return { name: String(l.name), qty, price, total: price * qty, mods: l.mods || '', note: l.note || '' };
  });

  const sums = totals(lines, body.disc);

  // --- cash must cover the total ---
  const paid = method === 'cash' ? Number(body.paid ?? 0) : sums.total;
  if (method === 'cash' && paid < sums.total) {
    throw ApiError.badRequest(`Uang diterima (${paid}) kurang dari total (${sums.total})`);
  }

  // --- stock: check, then deduct, recording exactly what moved ---
  let moves = {};
  if (kind === 'sale') moves = assertAvailable(lines);

  const shift = body.shiftId
    ? db.data.shifts.find((s) => s.id === body.shiftId)
    : db.data.shifts.find((s) => s.pkg === pkg && !s.closeAt);
  if (!shift) throw ApiError.badRequest('Tidak ada shift terbuka untuk paket ini — buka shift dulu');
  if (shift.closeAt) throw ApiError.conflict('Shift itu sudah ditutup');

  const at = Date.now();
  const tx = {
    id: uid('tx'),
    code: db.write((d) => nextCode(d.seq, method, pkg, at)),
    at, pkg, shiftId: shift.id,
    cashier: user?.name || shift.cashier,
    kind, lines,
    sub: sums.sub, disc: sums.disc, total: sums.total,
    method, paid,
    status: 'paid',
    synced: true,
    orderType: kind === 'sale' ? (body.orderType || '') : '',
    table: body.table || '',
    station: body.station || '',
    minutes: Number(body.minutes) || 0,
    moves,
  };

  db.write((d) => { d.tx.push(tx); });
  if (kind === 'sale') moveStock(moves, -1);

  return { tx, change: method === 'cash' ? paid - sums.total : 0 };
}

/* --------------------------------------------------------------------
   Void / refund. A cashier may only ASK; the owner decides. That split
   is the whole point of the flow, so it is enforced in the routes by
   requireOwner, not just hidden in the UI.
   -------------------------------------------------------------------- */
export function requestVoid(txId, { type = 'Void', reason }, user) {
  const tx = db.data.tx.find((t) => t.id === txId);
  if (!tx) throw ApiError.notFound('Transaksi tidak ditemukan');
  if (tx.status !== 'paid') throw ApiError.conflict(`Transaksi ini sudah berstatus "${tx.status}"`);
  if (!reason || !String(reason).trim()) throw ApiError.badRequest('Alasan wajib diisi');

  const req = {
    id: uid('rq'), txId, type: type === 'Refund' ? 'Refund' : 'Void',
    reason: String(reason).trim(),
    by: user?.name || tx.cashier, at: Date.now(),
    status: 'pending', pkg: tx.pkg,
  };
  db.write((d) => { d.requests.push(req); const t = d.tx.find((x) => x.id === txId); t.status = 'void_pending'; });
  return req;
}

export function decideVoid(reqId, approve, user) {
  const req = db.data.requests.find((r) => r.id === reqId);
  if (!req) throw ApiError.notFound('Permintaan tidak ditemukan');
  if (req.status !== 'pending') throw ApiError.conflict('Permintaan ini sudah diputuskan');

  const tx = db.data.tx.find((t) => t.id === req.txId);
  if (!tx) throw ApiError.notFound('Transaksi terkait sudah tidak ada');

  db.write((d) => {
    const r = d.requests.find((x) => x.id === reqId);
    r.status = approve ? 'approved' : 'rejected';
    r.decidedBy = user?.name || 'Owner';
    r.decidedAt = Date.now();
    const t = d.tx.find((x) => x.id === req.txId);
    t.status = approve ? 'voided' : 'paid';
  });

  // Approved: put back exactly what the sale took. `moves` is recorded on
  // the transaction, so a changed recipe cannot make the return wrong.
  if (approve && tx.kind === 'sale') moveStock(tx.moves || needsOf(tx.lines), +1);

  return { request: db.data.requests.find((r) => r.id === reqId), tx: db.data.tx.find((t) => t.id === req.txId) };
}
