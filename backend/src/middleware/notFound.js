/* ====================================================================
   middleware/notFound.js — mounted after every route, so an unknown
   /api/... path gets a JSON 404 instead of express's HTML page.
   ==================================================================== */
import { ApiError } from '../lib/errors.js';

export function notFound(req, res, next) {
  next(ApiError.notFound(`Tidak ada endpoint ${req.method} ${req.originalUrl}`));
}
