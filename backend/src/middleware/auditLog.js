/* ====================================================================
   middleware/auditLog.js — the BUSINESS audit trail.

   Different thing from the request log, and the difference matters:

     request log  technical. "POST /api/auth/owner 401 in 40ms".
                  Console + uc_server_log. For you, debugging.

     audit log    business. "Qori voided CASH-071226-004, Rp 46.000".
                  The `logs` collection, shown on the owner's Activity Log
                  screen. For the shop owner, answering "who changed this?".

   A route that changes something sets
       res.locals.audit = { action: 'Void disetujui', detail: '...' };
   and dbSession.js records it in the same commit as the change itself,
   only when the request succeeded — so the trail only ever contains
   things that actually happened.
   ==================================================================== */
import { db } from '../db/index.js';
import { uid } from '../lib/ids.js';
import { LOG_CAP } from '../db/collections.js';

/* The one place the activity log is appended from the server. Older
   entries stay in the database; memory keeps the newest LOG_CAP. */
export function recordAudit({ id, action, detail = '', who = 'Sistem', pkg = 'store', at = Date.now() }) {
  const logs = db.data.logs;
  const entry = { id: id || uid('lg'), at, who, action, detail: String(detail ?? ''), pkg };
  if (id && logs.some((l) => l.id === id)) return null;         // idempotent
  logs.unshift(entry);
  if (logs.length > LOG_CAP) logs.length = LOG_CAP;
  return entry;
}
