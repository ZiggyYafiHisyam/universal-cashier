/* ====================================================================
   GET /api/health — is the server up, is it configured, can it reach
   the database? No login needed, no business data in the answer.
   Use it as the uptime check after deploying.
   ==================================================================== */
import { Router } from 'express';
import { config, configProblems, onVercel } from '../config.js';
import { getStore } from '../db/index.js';

export const healthRoutes = Router();

healthRoutes.get('/', async (req, res) => {
  const problems = configProblems();
  const out = {
    ok: false,
    env: config.env,
    vercel: onVercel,
    store: config.db.url ? 'postgres' : 'file',
    problems,
    serverTime: Date.now(),
  };
  // which build is answering (set by Vercel on git deployments)
  if (process.env.VERCEL_GIT_COMMIT_SHA) {
    out.build = {
      commit: process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 7),
      branch: process.env.VERCEL_GIT_COMMIT_REF || null,
      target: process.env.VERCEL_ENV || null,
    };
  }
  const t0 = Date.now();
  try {
    const st = await getStore();
    const m = await st.meta();
    out.db = { ok: true, version: m.version, latencyMs: Date.now() - t0 };
  } catch (e) {
    req.log.error('health: database gagal', { error: e.message });
    out.db = { ok: false, error: 'Database tidak bisa dihubungi' };
  }
  out.ok = !problems.length && out.db.ok;
  res.set('Cache-Control', 'no-store');
  res.status(out.ok ? 200 : 503).json(out);
});
