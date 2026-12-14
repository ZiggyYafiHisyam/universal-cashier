/* ====================================================================
   middleware/dbSession.js — one database "session" per API request.

   Wraps every /api request:

     1  waits its turn (one request at a time per server instance, so two
        requests never interleave changes to the working set)
     2  db.ready()  — the working set is current before the route runs
     3  the route runs and calls res.json(...) as usual
     4  BEFORE the response leaves:
          success  -> the audit entry (res.locals.audit) is added to the
                      activity log and db.commit() writes every change
          failure  -> db.rollback() drops whatever the route changed
          the request is written to the server log (uc_server_log)
     5  the response is sent, the next request may start

   Doing the commit before the response is sent matters on Vercel: once a
   serverless function has answered it may be frozen, so anything left to
   do "after" might never happen. If the commit fails, the client gets the
   error instead of a success that was never saved.
   ==================================================================== */
import { db } from '../db/index.js';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { recordAudit } from './auditLog.js';
import { safeBody } from './requestLog.js';

/* a tiny FIFO mutex */
let chain = Promise.resolve();
function acquire() {
  let release;
  const next = new Promise((r) => { release = r; });
  const turn = chain.then(() => release);
  chain = chain.then(() => next);
  return turn;
}

const MUTATING = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function shouldPersist(req, status) {
  if (!config.log.toDb) return false;
  if (status >= 400) return true;
  if (MUTATING.has(req.method)) return true;
  return false;                                  // routine reads stay in the console log only
}

export function dbSession(req, res, next) {
  let released = false;
  let releaseFn = null;
  const release = () => { if (!released && releaseFn) { released = true; releaseFn(); } };
  res.on('close', release);

  acquire().then(async (r) => {
    releaseFn = r;
    if (res.writableEnded || res.destroyed) return release();   // client gave up while queued
    try {
      await db.ready();
    } catch (e) {
      release();
      req.log.error('database tidak bisa dihubungi', { error: e.message });
      return next(new ApiError(503, 'Database tidak bisa dihubungi. Coba lagi sebentar.'));
    }

    const origSend = res.send.bind(res);
    let finishing = false;
    res.send = (body) => {
      if (finishing) return origSend(body);
      finishing = true;
      finish(body).finally(release);
      return res;
    };

    async function finish(body) {
      let out = body;
      if (res.statusCode < 400) {
        try {
          for (const e of [].concat(res.locals.audit || [])) {
            recordAudit({
              action: e.action,
              detail: e.detail,
              who: e.who || (req.user ? req.user.name : 'Sistem'),
              pkg: e.pkg || req.body?.pkg || req.query?.pkg || 'store',
            });
          }
          await db.commit();
        } catch (e) {
          db.rollback();
          const status = e.status || 500;
          res.locals.errorMessage = e.message;
          if (!e.expected) req.log.error('gagal menyimpan ke database', { error: e.message, stack: e.stack });
          res.status(status);
          res.set('Content-Type', 'application/json; charset=utf-8');
          res.removeHeader('ETag');
          out = JSON.stringify({ error: e.expected ? e.message : 'Gagal menyimpan ke database', status, reqId: req.id, ...(e.details ? { details: e.details } : {}) });
        }
      } else if (db.loaded && db.hasChanges()) {
        db.rollback();
      }
      if (shouldPersist(req, res.statusCode)) {
        const ms = Number(process.hrtime.bigint() - req.startedAt) / 1e6;
        const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : 'info';
        try {
          await db.appendServerLogs([{
            at: Date.now(), level, method: req.method, path: req.originalUrl.slice(0, 300), status: res.statusCode,
            ms: Math.round(ms * 10) / 10, who: req.user ? `${req.user.role}:${req.user.name}` : null,
            ip: req.ip || null, reqId: req.id, msg: res.locals.errorMessage || null,
            meta: config.log.bodies ? { body: safeBody(req.body) } : null,
          }]);
        } catch (e) {
          req.log.warn('log server tidak tersimpan ke database', { error: e.message });
        }
      }
      origSend(out);
    }

    next();
  }, next);
}
