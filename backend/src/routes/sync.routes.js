/* ====================================================================
   /api/sync — receipts for what a till did while it was offline.

   POST /api/sync/outbox  <- { ops: [{ id, type, ref, at, by, pkg }] }
                          -> { accepted: [id] }

   The data itself already arrived through PATCH /api/state. What this
   adds is the audit trail for work done OFFLINE: the owner's Activity
   Log shows when a sale really happened and that it reached the server
   later, which is what you want to see after a power or internet cut.
   Ops that were sent within a minute are acknowledged without a log
   line, so the log is not flooded with one entry per sale.

   Idempotent: the log entry id is derived from the op id, so a till that
   retries after a timeout does not create duplicates.
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { recordAudit } from '../middleware/auditLog.js';

export const syncRoutes = Router();

const LABEL = {
  tx: 'Transaksi offline tersinkron',
  shift: 'Shift offline tersinkron',
  session: 'Sesi offline tersinkron',
  request: 'Permintaan offline tersinkron',
};

syncRoutes.post('/outbox', wrap(async (req, res) => {
  const ops = req.body.ops;
  if (!Array.isArray(ops)) throw ApiError.badRequest('ops harus berupa array');
  if (ops.length > 1000) throw ApiError.badRequest('Terlalu banyak ops dalam satu kiriman (maks 1000)');

  const accepted = [];
  let logged = 0;
  for (const op of ops) {
    if (!op || typeof op.id !== 'string' || op.id.length > 80) continue;
    accepted.push(op.id);
    const delayed = Number(op.at) && Date.now() - Number(op.at) > 60_000;
    if (!delayed) continue;
    const ref = String(op.ref ?? '').slice(0, 80);
    const t = op.type === 'tx' ? db.data.tx.find((x) => x.id === ref) : null;
    const entry = recordAudit({
      id: 'lg_ob_' + op.id,
      action: LABEL[op.type] || 'Data offline tersinkron',
      detail: `${t ? t.code : ref} · dibuat ${new Date(Number(op.at)).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' })}`,
      who: String(op.by || 'Sistem').slice(0, 40),
      pkg: op.pkg === 'service' ? 'service' : 'store',
    });
    if (entry) logged++;
  }
  if (logged) req.log.info('antrean offline diterima', { ops: ops.length, logged });
  res.json({ accepted });
}));

syncRoutes.get('/status', (req, res) => {
  res.json({ version: db.version, dbId: db.dbId, serverTime: Date.now() });
});
