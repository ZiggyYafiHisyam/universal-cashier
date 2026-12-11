/* ====================================================================
   lib/logger.js — the one place that writes logs.

   Two sinks:
     console  pretty, coloured, for `npm run dev`
     file     backend/logs/app-YYYY-MM-DD.log, one JSON object per line
              (so you can `grep`, or pipe it into jq / any log viewer)

   Use it like:
     log.info('shift ditutup', { shiftId, variance });
     log.child({ reqId }).warn('stok minus', { itemId });

   Levels: debug < info < warn < error. LOG_LEVEL in .env sets the floor.
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../config.js';

const LEVELS = { debug: 10, info: 20, warn: 30, error: 40 };
const floor = LEVELS[config.log.level] ?? LEVELS.info;

const COLOR = { debug: '\x1b[90m', info: '\x1b[36m', warn: '\x1b[33m', error: '\x1b[31m', reset: '\x1b[0m', dim: '\x1b[90m' };
const useColor = process.stdout.isTTY;
const paint = (lvl, s) => (useColor ? COLOR[lvl] + s + COLOR.reset : s);

/* ---------- file sink ---------- */
let stream = null;
let streamDay = null;

function fileStream() {
  if (!config.log.toFile) return null;
  const day = new Date().toISOString().slice(0, 10);
  if (stream && streamDay === day) return stream;
  try {
    fs.mkdirSync(config.log.dir, { recursive: true });
    if (stream) stream.end();
    stream = fs.createWriteStream(path.join(config.log.dir, `app-${day}.log`), { flags: 'a' });
    stream.on('error', (e) => { console.error('[logger] tidak bisa menulis file log:', e.message); stream = null; });
    streamDay = day;
    return stream;
  } catch (e) {
    console.error('[logger] tidak bisa membuat folder log:', e.message);
    config.log.toFile = false;
    return null;
  }
}

/* ---------- formatting ---------- */
function compact(meta) {
  const parts = [];
  for (const [k, v] of Object.entries(meta)) {
    if (v === undefined) continue;
    parts.push(`${k}=${typeof v === 'object' ? JSON.stringify(v) : v}`);
  }
  return parts.join(' ');
}

function emit(level, bound, msg, meta) {
  if (LEVELS[level] < floor) return;
  const at = new Date();
  const record = { t: at.toISOString(), level, msg, ...bound, ...meta };

  const time = at.toTimeString().slice(0, 8);
  const tag = paint(level, level.toUpperCase().padEnd(5));
  const rest = compact({ ...bound, ...meta });
  const line = `${paint('dim', time)} ${tag} ${msg}${rest ? ' ' + paint('dim', rest) : ''}`;
  (level === 'error' || level === 'warn' ? console.error : console.log)(line);

  const s = fileStream();
  if (s) s.write(JSON.stringify(record) + '\n');
}

function make(bound = {}) {
  return {
    debug: (msg, meta = {}) => emit('debug', bound, msg, meta),
    info: (msg, meta = {}) => emit('info', bound, msg, meta),
    warn: (msg, meta = {}) => emit('warn', bound, msg, meta),
    error: (msg, meta = {}) => emit('error', bound, msg, meta),
    /* log.child({ reqId }) returns a logger that stamps every line with it */
    child: (extra) => make({ ...bound, ...extra }),
  };
}

export const log = make();

export function closeLogger() {
  if (stream) { stream.end(); stream = null; }
}
