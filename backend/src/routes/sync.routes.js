/* ====================================================================
   /api/sync — what a till did while it was offline.

   POST /api/sync/outbox  <- { ops: [{ id, type, ref, at, by, pkg }] }
                          -> { accepted: [id], rev }

   The ops are receipts, not commands: the state document pushed just
   before them already contains the data. What this endpoint adds is the
   audit trail — the owner's Activity Log ends up showing when each sale
   actually happened and when it reached the server, which is exactly
   what you want to see after a power cut.

   It is idempotent: an op id already recorded is accepted again without
   being written twice, so a till that retries after a timeout is safe.
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { recordAudit } from '../middleware/auditLog.js';

export const syncRoutes = Router();

const seen = new Set();          // op ids handled since the server started

const LABEL = {
  tx: 'Transaksi tersinkron',
  shift: 'Shift tersinkron',
  session: 'Sesi tersinkron',
  request: 'Permintaan void tersinkron',
};

syncRoutes.post('/outbox', wrap(async (req, res) => {
  const ops = req.body.ops;
  if (!Array.isArray(ops)) throw ApiError.badRequest('ops harus berupa array');
  if (ops.length > 500) throw ApiError.badRequest('Terlalu banyak ops dalam satu kiriman (maks 500)');

  const accepted = [];
  for (const op of ops) {
    if (!op || !op.id) continue;
    accepted.push(op.id);
    if (seen.has(op.id)) continue;
    seen.add(op.id);

    // mark the matching transaction as synced
    if (op.type === 'tx') {
      db.write((d) => { const t = d.tx.find((x) => x.id === op.ref); if (t) t.synced = true; });
    }

    const delayed = op.at && Date.now() - op.at > 60_000;
    recordAudit({
      action: LABEL[op.type] || 'Sinkron',
      detail: `${op.ref}${delayed ? ` (dibuat ${new Date(op.at).toLocaleString('id-ID')}, offline)` : ''}`,
      who: op.by || 'Sistem',
      pkg: op.pkg || 'store',
    });
  }

  if (seen.size > 5000) seen.clear();          // keep the dedupe set bounded

  req.log.info('outbox diterima', { ops: ops.length, accepted: accepted.length });
  res.json({ accepted, rev: db.rev });
}));

/* What the server thinks the sync situation is. Handy when a till
   insists it is out of date. */
syncRoutes.get('/status', (req, res) => {
  res.json({
    rev: db.rev,
    serverTime: Date.now(),
    opsSeenSinceBoot: seen.size,
  });
});
