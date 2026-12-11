/* ====================================================================
   config.js — every knob in one place.

   Values come from backend/../.env (see .env.example) or the real
   environment. Nothing else in the backend reads process.env, so this
   file is the only thing you edit to change ports, paths or log levels.
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_DIR = path.resolve(here, '..');          // backend/
export const ROOT_DIR = path.resolve(BACKEND_DIR, '..');      // project root
export const FRONTEND_DIR = path.join(ROOT_DIR, 'frontend');

/* --- a tiny .env reader, so there is no dotenv dependency --- */
function loadEnvFile(file) {
  if (!fs.existsSync(file)) return;
  for (const raw of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (/^(['"]).*\1$/.test(val)) val = val.slice(1, -1);
    if (process.env[key] === undefined) process.env[key] = val;
  }
}
loadEnvFile(path.join(ROOT_DIR, '.env'));

const str = (k, d) => process.env[k] ?? d;
const int = (k, d) => { const n = parseInt(process.env[k] ?? '', 10); return Number.isFinite(n) ? n : d; };
const bool = (k, d) => { const v = process.env[k]; return v === undefined ? d : /^(1|true|yes|on)$/i.test(v); };

export const config = {
  env: str('NODE_ENV', 'development'),
  port: int('PORT', 4000),
  host: str('HOST', '0.0.0.0'),

  db: {
    file: path.resolve(BACKEND_DIR, str('DB_FILE', 'data/db.json')),
    flushMs: int('DB_FLUSH_MS', 400),
  },

  log: {
    level: str('LOG_LEVEL', 'info'),
    toFile: bool('LOG_TO_FILE', true),
    dir: path.join(BACKEND_DIR, 'logs'),
    bodies: bool('LOG_BODIES', false),
    // request paths that are too chatty to log at info level
    quietPaths: ['/api/health', '/api/state'],
  },

  auth: {
    secret: str('AUTH_SECRET', 'dev-only-insecure-secret'),
    ttlMs: int('TOKEN_TTL_HOURS', 14) * 3600_000,
  },

  corsOrigin: str('CORS_ORIGIN', '*'),

  // serve ../frontend from the backend, so one process runs the whole app
  serveFrontend: bool('SERVE_FRONTEND', true),
};

export const isProd = config.env === 'production';
