/* ====================================================================
   app.js — the express app, assembled.

   MIDDLEWARE ORDER IS THE WHOLE POINT OF THIS FILE. Each layer below
   sees the request on the way in and (for the ones that hook res) the
   response on the way out. Reading top to bottom tells you exactly what
   happens to a request:

     1  requestId       req.id + req.log, echoed as X-Request-Id
     2  requestLog      one console line when the response finishes
     3  cors            only when CORS_ORIGIN is set (frontend on another host)
     4  compression     gzip: the first sync of a busy shop is a few MB of JSON
     5  express.json    parse the body (limit 4mb: Vercel's own cap is 4.5mb)
     6  /api routes     routes/index.js — config check, database session,
                        auth and the audit trail are mounted in there
     7  static frontend ../frontend, so one process serves the whole app
                        (local/LAN only; on Vercel the platform serves it)
     8  notFound        unknown /api/... -> JSON 404
     9  errorHandler    anything thrown above -> JSON error (LAST, 4 args)

   Add a global middleware by putting it in middleware/ and inserting a
   line here — the position in this list is its position in the pipeline.
   ==================================================================== */
import express from 'express';
import cors from 'cors';
import compression from 'compression';
import path from 'node:path';
import { config, FRONTEND_DIR } from './config.js';
import { log } from './lib/logger.js';
import { api } from './routes/index.js';
import { requestId } from './middleware/requestId.js';
import { requestLog } from './middleware/requestLog.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();
  app.set('trust proxy', true);     // so req.ip is right behind Vercel / a reverse proxy
  app.disable('x-powered-by');
  app.disable('etag');              // API answers change with every sale; never 304 them

  app.use(requestId);
  app.use(requestLog);

  // Same origin needs no CORS at all. Set CORS_ORIGIN only when the
  // frontend is served from another host (comma separated list).
  if (config.corsOrigin) {
    app.use(cors({
      origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
      exposedHeaders: ['X-Request-Id'],
    }));
  }

  app.use(compression({ threshold: 2048 }));
  app.use(express.json({ limit: '4mb' }));

  // 6 — the API
  app.use('/api', api);

  // 7 — the frontend. One process, one port, no CORS in the normal case.
  if (config.serveFrontend) {
    app.use(express.static(FRONTEND_DIR, {
      etag: true,
      setHeaders(res, filePath) {
        // index.html must never be cached, or a till keeps running the old
        // build after you deploy; the hashed-free js/css are checked by etag
        if (path.basename(filePath) === 'index.html') res.set('Cache-Control', 'no-cache');
      },
    }));
    // the app is a single page (and uses #display for the customer screen),
    // so any non-/api path that is not a real file falls back to index.html
    app.get(/^\/(?!api\/).*/, (req, res, next) => {
      if (path.extname(req.path)) return next();      // a missing .js/.png is a 404, not the app
      res.sendFile(path.join(FRONTEND_DIR, 'index.html'));
    });
  }

  // 8, 9 — must stay last, in this order
  app.use(notFound);
  app.use(errorHandler);

  log.debug('aplikasi express dirakit', { serveFrontend: config.serveFrontend, cors: config.corsOrigin });
  return app;
}
