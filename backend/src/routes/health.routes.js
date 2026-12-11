/* ====================================================================
   GET /api/health — is the server up, and what does it hold?
   The frontend calls this to decide whether it is online.
   ==================================================================== */
import { Router } from 'express';
import { stateMeta } from '../services/state.service.js';
import { config } from '../config.js';

export const healthRoutes = Router();

healthRoutes.get('/', (req, res) => {
  res.json({
    ok: true,
    env: config.env,
    uptimeSec: Math.round(process.uptime()),
    ...stateMeta(),
  });
});
