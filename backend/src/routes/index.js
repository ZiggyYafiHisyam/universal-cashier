/* ====================================================================
   routes/index.js — the API's table of contents.

   Everything below is mounted under /api. Adding an endpoint means
   editing (or adding) one file in this folder and one line here.
   docs/API.md lists every route with an example.
   ==================================================================== */
import { Router } from 'express';

import { healthRoutes } from './health.routes.js';
import { authRoutes } from './auth.routes.js';
import { stateRoutes } from './state.routes.js';
import { syncRoutes } from './sync.routes.js';
import { productRoutes, ingredientRoutes } from './catalog.routes.js';
import { transactionRoutes, requestRoutes } from './sales.routes.js';
import { shiftRoutes } from './shifts.routes.js';
import { sessionRoutes, stationRoutes } from './sessions.routes.js';
import { stockRoutes } from './stock.routes.js';
import { staffRoutes, settingsRoutes, logRoutes } from './admin.routes.js';
import { reportRoutes } from './reports.routes.js';

export const api = Router();

api.use('/health', healthRoutes);           // is the server alive
api.use('/auth', authRoutes);               // PIN / password -> token
api.use('/state', stateRoutes);             // whole-document pull & push
api.use('/sync', syncRoutes);               // offline outbox

api.use('/products', productRoutes);        // catalogue
api.use('/ingredients', ingredientRoutes);  // raw ingredients & recipes
api.use('/transactions', transactionRoutes);// sales and rental bills
api.use('/requests', requestRoutes);        // void / refund decisions
api.use('/shifts', shiftRoutes);            // open, close, verify
api.use('/sessions', sessionRoutes);        // running rentals
api.use('/stations', stationRoutes);        // the floor
api.use('/stock', stockRoutes);             // restock & opname
api.use('/staff', staffRoutes);             // cashiers
api.use('/settings', settingsRoutes);       // business name, brand, rates
api.use('/logs', logRoutes);                // activity log + server log
api.use('/reports', reportRoutes);          // dashboard numbers & export

/* A plain GET /api lists what is available — handy when you have
   forgotten a path and do not want to open the docs. */
api.get('/', (req, res) => {
  res.json({
    name: 'Universal Cashier API',
    docs: 'docs/API.md',
    endpoints: [
      'GET    /api/health',
      'POST   /api/auth/cashier | /api/auth/owner | /api/auth/logout',
      'GET    /api/auth/me',
      'GET    /api/state | PUT /api/state | GET /api/state/meta | POST /api/state/reset',
      'POST   /api/sync/outbox | GET /api/sync/status',
      'GET    /api/products?pkg= | POST | PATCH /:id | DELETE /:id',
      'GET    /api/ingredients?pkg= | POST | PATCH /:id | DELETE /:id',
      'GET    /api/transactions | GET /:id | POST | POST /:id/void-request',
      'GET    /api/requests | POST /:id/decide',
      'GET    /api/shifts | GET /:id | POST | POST /:id/close | POST /:id/verify',
      'GET    /api/sessions | POST | POST /:id/extend|move|tab|stop | GET /:id/bill | DELETE /:id',
      'GET    /api/stations | POST | PATCH /:id',
      'GET    /api/stock?pkg= | /low | /restocks | /opnames | POST /restock | POST /opname',
      'GET    /api/staff | POST | PATCH /:id | DELETE /:id',
      'GET    /api/settings | PATCH | PUT /brand/:pkg | POST /password',
      'GET    /api/logs | GET /api/logs/server',
      'GET    /api/reports/summary|daily|hourly|best-sellers|export',
    ],
  });
});
