/* ====================================================================
   /api/shifts — open, close, verify.

   GET  /api/shifts?pkg=store&open=true
   GET  /api/shifts/:id                     with its transactions
   POST /api/shifts            { pkg, openCash, denomsOpen }   open a shift
   POST /api/shifts/:id/close  { countedCash, denomsClose, note }
   POST /api/shifts/:id/verify                                 OWNER ONLY

   The rules that matter and are enforced here, not just in the UI:
     - one open shift per package at a time
     - closing with a variance requires a note
     - only the owner can verify a close
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { requirePackage } from '../db/schema.js';
import { staffPkgs } from '../db/defaults.js';
import { rp } from '../lib/format.js';

export const shiftRoutes = Router();

/* Expected cash = what the drawer should hold: opening float + cash sales. */
function shiftNumbers(sh) {
  const rows = db.data.tx.filter((t) => t.shiftId === sh.id && t.status !== 'voided');
  const cash = rows.filter((t) => t.method === 'cash').reduce((a, t) => a + t.total, 0);
  const qris = rows.filter((t) => t.method === 'qris').reduce((a, t) => a + t.total, 0);
  return { cash, qris, count: rows.length, expected: sh.openCash + cash };
}

shiftRoutes.get('/', wrap(async (req, res) => {
  let rows = db.data.shifts;
  if (req.query.pkg) rows = rows.filter((s) => s.pkg === requirePackage(req.query.pkg));
  if (req.query.open === 'true') rows = rows.filter((s) => !s.closeAt);
  if (req.query.verified === 'false') rows = rows.filter((s) => s.closeAt && !s.verified);
  const sorted = rows.slice().sort((a, b) => b.openAt - a.openAt);
  res.json({
    total: sorted.length,
    rows: sorted.map((s) => (s.closeAt ? s : { ...s, live: shiftNumbers(s) })),
  });
}));

shiftRoutes.get('/:id', wrap(async (req, res) => {
  const sh = db.data.shifts.find((s) => s.id === req.params.id);
  if (!sh) throw ApiError.notFound('Shift tidak ditemukan');
  res.json({
    ...sh,
    live: sh.closeAt ? null : shiftNumbers(sh),
    tx: db.data.tx.filter((t) => t.shiftId === sh.id).sort((a, b) => a.at - b.at),
  });
}));

shiftRoutes.post('/', requireAuth, wrap(async (req, res) => {
  const pkg = requirePackage(req.body.pkg);
  if (req.user.role === 'cashier') {
    const st = db.data.staff.find((s) => s.id === req.user.staffId);
    if (!st || !staffPkgs(st).includes(pkg)) throw ApiError.forbidden('Kasir ini tidak terdaftar di paket itu');
  }
  if (db.data.shifts.some((s) => s.pkg === pkg && !s.closeAt)) {
    throw ApiError.conflict('Masih ada shift terbuka untuk paket ini — tutup dulu');
  }
  const openCash = Number(req.body.openCash) || 0;
  const sh = {
    id: uid('sh'), pkg, cashier: req.user.name,
    openAt: Date.now(), openCash,
    denomsOpen: req.body.denomsOpen || {},
    closeAt: null,
  };
  db.write((d) => { d.shifts.push(sh); });
  res.locals.audit = { action: 'Buka shift', detail: `Kas awal ${rp(openCash)}`, pkg };
  req.log.info('shift dibuka', { shiftId: sh.id, cashier: sh.cashier, openCash });
  res.status(201).json(sh);
}));

shiftRoutes.post('/:id/close', requireAuth, wrap(async (req, res) => {
  const sh = db.data.shifts.find((s) => s.id === req.params.id);
  if (!sh) throw ApiError.notFound('Shift tidak ditemukan');
  if (sh.closeAt) throw ApiError.conflict('Shift ini sudah ditutup');

  const n = shiftNumbers(sh);
  const counted = Number(req.body.countedCash);
  if (!Number.isFinite(counted)) throw ApiError.badRequest('countedCash harus angka');

  const variance = counted - n.expected;
  const note = String(req.body.note || '').trim();
  // The business rule from the RAD flow: an unexplained variance is not allowed.
  if (variance !== 0 && !note) {
    throw ApiError.badRequest('Selisih bukan Rp 0 — catatan wajib diisi', { variance, expected: n.expected, counted });
  }

  db.write(() => {
    Object.assign(sh, {
      closeAt: Date.now(),
      cashSales: n.cash, qrisSales: n.qris, txCount: n.count,
      expectedCash: n.expected, countedCash: counted,
      denomsClose: req.body.denomsClose || {},
      variance, note: variance ? note : '',
      verified: false, verifiedAt: null,
    });
  });

  res.locals.audit = { action: 'Tutup shift', detail: `Selisih ${rp(variance)} · omset ${rp(n.cash + n.qris)}`, pkg: sh.pkg };
  req.log[variance ? 'warn' : 'info']('shift ditutup', { shiftId: sh.id, cashier: sh.cashier, variance, expected: n.expected, counted });
  res.json(sh);
}));

shiftRoutes.post('/:id/verify', requireOwner, wrap(async (req, res) => {
  const sh = db.data.shifts.find((s) => s.id === req.params.id);
  if (!sh) throw ApiError.notFound('Shift tidak ditemukan');
  if (!sh.closeAt) throw ApiError.conflict('Shift belum ditutup');
  if (sh.verified) throw ApiError.conflict('Shift ini sudah diverifikasi');

  db.write(() => { sh.verified = true; sh.verifiedAt = Date.now(); });
  res.locals.audit = { action: 'Verifikasi tutup shift', detail: `Shift ${sh.cashier} — selisih ${rp(sh.variance)}`, pkg: sh.pkg };
  res.json(sh);
}));
