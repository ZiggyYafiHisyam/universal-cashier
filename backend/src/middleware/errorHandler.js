/* ====================================================================
   middleware/errorHandler.js  (runs LAST — must keep all four args)

   Turns anything thrown in a route into a JSON response:
     { error, status, reqId, details? }

   An ApiError is a refusal we chose: logged at warn, message shown as-is.
   Anything else is a bug: logged at error WITH the stack, and the client
   is told only "Kesalahan server" so an internal path never leaks.
   ==================================================================== */
import { ApiError } from '../lib/errors.js';
import { isProd } from '../config.js';

export function errorHandler(err, req, res, next) {   // eslint-disable-line no-unused-vars
  // JSON that express.json() could not parse arrives here as a SyntaxError
  const badJson = err instanceof SyntaxError && 'body' in err;
  const expected = badJson || err instanceof ApiError || err?.expected;
  const status = badJson ? 400 : expected ? (err.status || 400) : 500;
  const message = badJson ? 'Body bukan JSON yang valid'
    : expected ? err.message
    : 'Kesalahan server';   // a real bug: never leak the internal message

  res.locals.errorMessage = err.message;              // requestLog picks this up

  // A refusal is already on the access-log line (requestLog reads
  // res.locals.errorMessage), so only a real bug gets its own entry —
  // with the stack, which is the thing you actually need.
  if (!expected) {
    req.log?.error('kesalahan tak tertangani', { status, error: err.message, stack: err.stack, path: req.originalUrl });
  }

  if (res.headersSent) return;                        // response already streaming
  res.status(status).json({
    error: message,
    status,
    reqId: req.id,
    ...(expected && err.details ? { details: err.details } : {}),
    // the stack only helps while developing, and only for an actual bug
    ...(!expected && !isProd ? { stack: err.stack } : {}),
  });
}
