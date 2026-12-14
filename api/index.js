/* ====================================================================
   api/index.js — the backend as a Vercel serverless function.

   vercel.json rewrites every /api/* request here; Express sees the
   original path (/api/state, /api/auth/owner, ...) and routes it exactly
   as backend/server.js does locally. The frontend folder is served by
   Vercel's static hosting, not by this function.
   ==================================================================== */
import { createApp } from '../backend/src/app.js';

const app = createApp();
export default app;
