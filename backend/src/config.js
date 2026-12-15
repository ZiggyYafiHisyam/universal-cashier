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

/* On Vercel the filesystem is read-only (except /tmp, which is wiped
   between invocations), so a file database or file logs would silently
   lose data there. VERCEL is set by the platform itself. */
export const onVercel = !!process.env.VERCEL;

export const config = {
  env: str('NODE_ENV', onVercel ? 'production' : 'development'),
  port: int('PORT', 4000),
  host: str('HOST', '0.0.0.0'),

  db: {
    // Neon / any Postgres. When set, the JSON file below is not used.
    url: str('DATABASE_URL', '') || str('POSTGRES_URL', ''),
    // local development without Postgres
    file: path.resolve(BACKEND_DIR, str('DB_FILE', 'data/db.json')),
    poolMax: int('DB_POOL_MAX', onVercel ? 3 : 8),
  },

  // How far back the working set reaches: transactions older than this stay
  // in the database (reports, exports) but are not loaded into memory or
  // sent to the tills on every sync. 62 days covers the 30-day reports.
  historyDays: int('HISTORY_DAYS', 62),

  log: {
    level: str('LOG_LEVEL', 'info'),
    toFile: bool('LOG_TO_FILE', !onVercel),
    dir: path.join(BACKEND_DIR, 'logs'),
    bodies: bool('LOG_BODIES', false),
    // persist the HTTP log in the database (server_logs) so it can be read
    // from the owner screen even on Vercel, where there are no log files
    toDb: bool('LOG_TO_DB', true),
    keepDays: int('LOG_KEEP_DAYS', 30),
    // request paths that are too chatty to log at info level (and are not
    // written to the database unless they fail)
    quietPaths: ['/api/health', '/api/state', '/api/public', '/api/auth/me'],
  },

  auth: {
    secret: str('AUTH_SECRET', ''),
    ttlMs: int('TOKEN_TTL_HOURS', 14) * 3600_000,
    // owner login with "Ingat perangkat ini": stays signed in this long
    // (still revoked at once by a password change)
    ownerRememberMs: int('OWNER_REMEMBER_DAYS', 30) * 86_400_000,
    // wrong PINs / passwords before a temporary lock
    maxFails: int('AUTH_MAX_FAILS', 5),
    lockMs: int('AUTH_LOCK_MINUTES', 5) * 60_000,
  },

  // The one-time code the first visitor must type to become the owner.
  // Required in production so a stranger cannot claim a fresh deployment.
  setupCode: str('SETUP_CODE', ''),

  corsOrigin: str('CORS_ORIGIN', ''),

  // serve ../frontend from the backend, so one process runs the whole app
  // (Vercel serves the frontend itself)
  serveFrontend: bool('SERVE_FRONTEND', !onVercel),
};

export const isProd = config.env === 'production';

/* Problems that make the API unsafe to run. They are reported by
   GET /api/health and refuse every other request with a 503, instead of
   the server quietly running on a guessable secret or a throwaway disk. */
export function configProblems() {
  const out = [];
  if (!config.auth.secret) {
    if (isProd) out.push('AUTH_SECRET belum diisi (string acak minimal 32 karakter)');
  } else if (config.auth.secret.length < 32 && isProd) {
    out.push('AUTH_SECRET terlalu pendek (minimal 32 karakter)');
  }
  if (onVercel && !config.db.url) out.push('DATABASE_URL belum diisi (connection string Neon)');
  return out;
}

/* outside production a missing secret gets a per-process random one, so a
   dev server never runs on a secret that is published in the repository */
if (!config.auth.secret && !isProd) {
  config.auth.secret = 'dev-' + Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2) + Date.now();
}
