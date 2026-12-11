/* ====================================================================
   /api/state — the whole-document sync (see services/state.service.js)

   GET    /api/state        -> { rev, state, serverTime }
   PUT    /api/state        <- { rev, state }  -> { rev }     409 if stale
   GET    /api/state/meta   -> counts, for a quick health check
   POST   /api/state/reset  -> wipe and re-seed the demo data
   ==================================================================== */
import { Router } from 'express';
import { wrap } from '../lib/errors.js';
import { getState, replaceState, resetState, stateMeta } from '../services/state.service.js';

export const stateRoutes = Router();

stateRoutes.get('/', (req, res) => res.json(getState()));

stateRoutes.get('/meta', (req, res) => res.json(stateMeta()));

stateRoutes.put('/', wrap(async (req, res) => {
  res.json(replaceState({ state: req.body.state, rev: req.body.rev }));
}));

/* Deliberately not owner-only: the demo Reset button on the settings
   screen uses it. Lock it down with requireOwner for a real shop. */
stateRoutes.post('/reset', wrap(async (req, res) => {
  req.log.warn('reset data demo diminta', { ip: req.ip });
  const out = resetState();
  res.json({ rev: out.rev, ok: true });
}));
