/* ====================================================================
   lib/errors.js — one error type for everything the API can refuse.

   throw new ApiError(404, 'Produk tidak ditemukan');
   throw ApiError.badRequest('pkg harus store atau service');

   middleware/errorHandler.js turns these into a JSON response. Anything
   that is NOT an ApiError becomes a 500 and gets logged with its stack,
   so a real bug is never hidden behind a tidy message.
   ==================================================================== */
export class ApiError extends Error {
  constructor(status, message, details = undefined) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
    this.expected = true;          // "this is a refusal, not a crash"
  }
  static badRequest(m, d) { return new ApiError(400, m, d); }
  static unauthorized(m = 'Belum login atau token kedaluwarsa') { return new ApiError(401, m); }
  static forbidden(m = 'Akses ditolak') { return new ApiError(403, m); }
  static notFound(m = 'Tidak ditemukan') { return new ApiError(404, m); }
  static conflict(m, d) { return new ApiError(409, m, d); }
}

/* Wrap an async route handler so a rejected promise reaches errorHandler
   instead of becoming an unhandled rejection.
     router.get('/x', wrap(async (req, res) => { ... }))
   Express 5 does this on its own; this project pins Express 4, which does not. */
export const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
