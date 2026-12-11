/* ====================================================================
   middleware/requestId.js  (runs FIRST)

   Stamps every request with a short id and attaches a logger that
   carries it. From then on anything can call req.log.info(...) and the
   line is tied to that one request — which is what makes the log file
   readable when three tills are busy at once.

   Also echoes the id back as the X-Request-Id header, so a browser
   error and a server log line can be matched up.
   ==================================================================== */
import crypto from 'node:crypto';
import { log } from '../lib/logger.js';

export function requestId(req, res, next) {
  const incoming = req.get('X-Request-Id');
  req.id = incoming || crypto.randomBytes(4).toString('hex');
  req.startedAt = process.hrtime.bigint();
  req.log = log.child({ reqId: req.id });
  res.set('X-Request-Id', req.id);
  next();
}
