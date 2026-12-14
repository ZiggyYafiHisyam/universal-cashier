/* ====================================================================
   middleware/configCheck.js — refuse to run on an unsafe configuration.

   A production server with no AUTH_SECRET would sign tokens with
   something guessable; on Vercel without DATABASE_URL every write would
   vanish. Rather than run like that, every request except
   GET /api/health answers 503 with the list of what to fix.
   ==================================================================== */
import { configProblems } from '../config.js';
import { ApiError } from '../lib/errors.js';

export function configCheck(req, res, next) {
  if (req.path === '/health') return next();
  const problems = configProblems();
  if (problems.length) return next(new ApiError(503, 'Server belum dikonfigurasi: ' + problems.join('; '), { problems }));
  next();
}
