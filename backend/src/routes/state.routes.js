/* ====================================================================
   /api/state — the sync the tills run on (services/state.service.js)

   GET   /api/state             -> { full: true, version, state, ... }
   GET   /api/state?since=N     -> { full: false, version, set, rows, removed }
                                   (full: true again if N is too old)
   PATCH /api/state             <- { base, dbId, set, upsert, remove }
                                -> 200 { version, ...changes since base }
                                   409 { conflicts, ...changes since base }
   GET   /api/state/meta        -> version + counts (cheap)

   All of them need a login. There is no "replace everything" and no
   "reset" over HTTP: wiping the database is `npm run db:reset`, run by
   whoever holds the server credentials.
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { applyPush, changesFor, fullState, stateMeta } from '../services/state.service.js';

export const stateRoutes = Router();

stateRoutes.get('/', wrap(async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (req.query.since === undefined || req.query.since === '') return res.json(fullState());
  const since = Number(req.query.since);
  if (!Number.isFinite(since) || since < 0) throw ApiError.badRequest('since harus angka versi');
  if (req.query.dbId && req.query.dbId !== db.dbId) return res.json(fullState());
  res.json(await changesFor(since));
}));

stateRoutes.get('/meta', (req, res) => res.json(stateMeta()));

stateRoutes.patch('/', wrap(async (req, res) => {
  const base = Number(req.body.base);
  const { conflicts, ignored } = applyPush(req.body, req.user);
  if (conflicts.length) {
    const changes = await changesFor(base);
    return res.status(409).json({ error: 'Ada data yang diubah di perangkat lain', status: 409, conflicts, ...changes });
  }
  await db.commit();                                // so the answer can carry the new version
  if (ignored.length) req.log.warn('sebagian kiriman diabaikan (hak akses)', { role: req.user.role, ignored: ignored.slice(0, 20) });
  res.json({ ok: true, ignored, ...(await changesFor(base)) });
}));
