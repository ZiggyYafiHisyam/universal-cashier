/* ====================================================================
   middleware/requestLog.js — the HTTP access log.

   One line per request, written when the response finishes, so it can
   include the status and how long it took:

     14:02:11 INFO  POST /api/transactions 201 12ms  reqId=9f3a who=Qori size=842

   Level depends on the status: 5xx -> error, 4xx -> warn, else info.
   Paths in config.log.quietPaths (health, state polling) drop to debug
   so the 30-second poll from every till does not bury the real traffic.

   Set LOG_BODIES=true in .env to also log request bodies while
   debugging. Passwords and PINs are redacted either way.

   This is the CONSOLE line (on Vercel: the function logs). The copy kept
   in the database (uc_server_log) is written by dbSession.js, before the
   response leaves, so it survives a serverless function being frozen.
   ==================================================================== */
import { config } from '../config.js';

const REDACT = new Set(['pin', 'password', 'current', 'code', 'ownerPass', 'token', 'authorization', 'secret', 'email']);

/* Replace sensitive values, and never log a whole 500KB state document. */
export function safeBody(body) {
  if (!body || typeof body !== 'object') return undefined;
  const out = {};
  for (const [k, v] of Object.entries(body)) {
    if (REDACT.has(k)) { out[k] = '***'; continue; }
    if (v && typeof v === 'object') {
      const json = JSON.stringify(v);
      out[k] = json.length > 300 ? `[${Array.isArray(v) ? v.length + ' items' : 'object'}, ${json.length}b]` : v;
      continue;
    }
    out[k] = v;
  }
  return out;
}

export function requestLog(req, res, next) {
  const quiet = config.log.quietPaths.some((p) => req.path === p || req.path.startsWith(p + '/'));

  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - req.startedAt) / 1e6;
    const level = res.statusCode >= 500 ? 'error' : res.statusCode >= 400 ? 'warn' : quiet ? 'debug' : 'info';
    req.log[level](`${req.method} ${req.originalUrl} ${res.statusCode} ${ms.toFixed(1)}ms`, {
      who: req.user ? `${req.user.role}:${req.user.name}` : undefined,
      ip: req.ip,
      size: res.get('Content-Length'),
      body: config.log.bodies ? safeBody(req.body) : undefined,
      err: res.locals.errorMessage,            // set by errorHandler
    });
  });

  next();
}
