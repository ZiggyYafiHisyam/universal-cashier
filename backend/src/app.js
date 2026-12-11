/* ====================================================================
   app.js — the express app, assembled.

   MIDDLEWARE ORDER IS THE WHOLE POINT OF THIS FILE. Each layer below
   sees the request on the way in and (for the ones that hook res) the
   response on the way out. Reading top to bottom tells you exactly what
   happens to a request:

     1  cors            answer preflights, allow the till's origin
     2  express.json    parse the body (limit 8mb: logos are base64)
     3  requestId       req.id + req.log, echoed as X-Request-Id
     4  requestLog      one access-log line when the response finishes
     5  attachUser      decode the Bearer token into req.user (never refuses)
     6  auditLog        after a successful mutation, write the business log
     7  /api routes     routes/index.js
     8  static frontend ../frontend, so one process serves the whole app
     9  notFound        unknown /api/... -> JSON 404
    10  errorHandler    anything thrown above -> JSON error (LAST, 4 args)

   Add a global middleware by putting it in middleware/ and inserting a
   line here — the position in this list is its position in the pipeline.
   ==================================================================== */
import express from 'express';
import cors from 'cors';
import path from 'node:path';

import { config, FRONTEND_DIR } from './config.js';
import { log } from './lib/logger.js';
import { api } from './routes/index.js';
import { requestId } from './middleware/requestId.js';
import { requestLog } from './middleware/requestLog.js';
import { attachUser } from './middleware/auth.js';
import { auditLog } from './middleware/auditLog.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';

export function createApp() {
  const app = express();

  app.set('trust proxy', true);     // so req.ip is right behind a reverse proxy
  app.disable('x-powered-by');

  // 1 — CORS. Needed when a tablet loads the frontend from somewhere else.
  app.use(cors({
    origin: config.corsOrigin === '*' ? true : config.corsOrigin.split(',').map((s) => s.trim()),
    credentials: true,
    exposedHeaders: ['X-Request-Id'],
  }));

  // 2 — body parsing. 8mb because brand logos and product photos travel
  //     as base64 data URLs inside the state document.
  app.use(express.json({ limit: '8mb' }));

  // 3..6 — the middleware you will actually touch; see middleware/
  app.use(requestId);
  app.use(requestLog);
  app.use(attachUser);
  app.use(auditLog);

  // 7 — the API
  app.use('/api', api);

  // 8 — the frontend. One process, one port, no CORS in the normal case.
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

  // 9, 10 — must stay last, in this order
  app.use(notFound);
  app.use(errorHandler);

  log.debug('aplikasi express dirakit', { serveFrontend: config.serveFrontend, cors: config.corsOrigin });
  return app;
}
