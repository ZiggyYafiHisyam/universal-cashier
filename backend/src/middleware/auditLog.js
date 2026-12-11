/* ====================================================================
   middleware/auditLog.js — the BUSINESS audit trail.

   Different thing from requestLog.js, and the difference matters:

     requestLog  technical. "POST /api/transactions 201 in 12ms".
                 Goes to backend/logs/*.log. For you, debugging.
     auditLog    business. "Qori voided CASH-071226-004, Rp 46.000".
                 Goes into the `logs` collection in the database and
                 shows up on the owner's Activity Log screen. For the
                 shop owner, answering "who changed this?".

   How it works: a route that changes something calls
       res.locals.audit = { action: 'Void disetujui', detail: '...' };
   and this middleware writes it to the database AFTER the response is
   sent — the cashier never waits for the audit write.

   Nothing is recorded for a failed request (status >= 400), so the trail
   only ever contains things that actually happened.
   ==================================================================== */
import { db } from '../db/index.js';
import { uid } from '../lib/ids.js';

/* The one place the activity log is appended. Call it from a service too
   if you need to record something outside a request. */
export function recordAudit({ action, detail = '', who = 'Sistem', pkg = 'store' }) {
  // silent: appending to the audit trail must not bump db.rev, or every
  // till's optimistic-concurrency token goes stale on its own request and
  // they all end up retrying forever. See db/index.js write().
  db.write((data) => {
    if (!Array.isArray(data.logs)) data.logs = [];
    data.logs.unshift({ id: uid('lg'), at: Date.now(), who, action, detail, pkg });
    if (data.logs.length > 600) data.logs.length = 600;   // same cap as the frontend
  }, { silent: true });
}

export function auditLog(req, res, next) {
  res.on('finish', () => {
    const entry = res.locals.audit;
    if (!entry || res.statusCode >= 400) return;
    for (const e of [].concat(entry)) {
      try {
        recordAudit({
          action: e.action,
          detail: e.detail,
          who: e.who || (req.user ? req.user.name : 'Sistem'),
          pkg: e.pkg || req.body?.pkg || req.query?.pkg || 'store',
        });
      } catch (err) {
        req.log.error('gagal menulis audit log', { error: err.message, action: e.action });
      }
    }
  });
  next();
}
