/* ====================================================================
   middleware/rateLimit.js — slow down password / PIN guessing.

   Per IP, in memory: a burst of login attempts from one address gets a
   429. On serverless each instance counts separately, so this is only a
   first line; the real protection is the per-account lockout that lives
   in the database (routes/auth.routes.js).
   ==================================================================== */
import { ApiError } from '../lib/errors.js';

export function rateLimit({ windowMs = 5 * 60_000, max = 30 } = {}) {
  const hits = new Map();
  return (req, res, next) => {
    const now = Date.now();
    const key = req.ip || 'unknown';
    const h = hits.get(key);
    if (!h || now - h.start > windowMs) hits.set(key, { start: now, n: 1 });
    else if (++h.n > max) {
      res.set('Retry-After', String(Math.ceil((h.start + windowMs - now) / 1000)));
      return next(new ApiError(429, 'Terlalu banyak percobaan. Tunggu beberapa menit.'));
    }
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > windowMs) hits.delete(k);
    next();
  };
}
