/* ====================================================================
   server.js — start here.

   npm run dev        node --watch, restarts on save
   npm start          plain run
   npm run db:reset   wipe the database (cold start)

   For running the whole app on your own machine or a shop server. On
   Vercel this file is not used: api/index.js exports the same app.

   Everything it does:
     - builds the express app (src/app.js)
     - listens on PORT (default 4000) and prints the LAN address, so a
       till or tablet on the same WiFi can be pointed at it
     - closes the database pool on Ctrl+C
   ==================================================================== */
import os from 'node:os';
import { createApp } from './src/app.js';
import { config } from './src/config.js';
import { log } from './src/lib/logger.js';
import { db, getStore } from './src/db/index.js';
import { closeLogger } from './src/lib/logger.js';

/* The address to type into a tablet's browser. */
function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
}

const app = createApp();

// connect (and create the tables) before taking traffic, so a wrong
// DATABASE_URL fails loudly at start instead of on the first sale
try { await getStore(); } catch (e) {
  log.error('database tidak bisa dihubungi', { error: e.message });
  process.exit(1);
}

const server = app.listen(config.port, config.host, () => {
  log.info('Universal Cashier backend berjalan', { port: config.port, env: config.env, store: config.db.url ? 'postgres' : 'file' });
  console.log('');
  console.log(`  Aplikasi   http://localhost:${config.port}`);
  console.log(`  API        http://localhost:${config.port}/api`);
  for (const ip of lanAddresses()) console.log(`  Jaringan   http://${ip}:${config.port}   (kasir/tablet lain)`);
  console.log(`  Database   ${config.db.url ? 'Postgres (DATABASE_URL)' : config.db.file}`);
  console.log(`  Log        ${config.log.toFile ? config.log.dir : 'konsol saja'}`);
  console.log('');
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    log.error(`Port ${config.port} sudah dipakai. Ganti PORT di .env atau tutup proses lain.`);
    process.exit(1);
  }
  log.error('server error', { error: e.message });
  process.exit(1);
});

/* ---------------- shutdown ----------------
   The database lives in memory and is snapshotted on a debounce, so a
   hard kill could drop the last few hundred milliseconds of writes.
   Flush before exiting. */
let closing = false;
async function shutdown(signal) {
  if (closing) return;
  closing = true;
  log.info('mematikan server', { signal });
  server.close();
  try { await db.close(); } catch (e) { log.error('gagal menutup database', { error: e.message }); }
  closeLogger();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

/* A bug that escapes every handler still gets logged with its stack
   before the process dies. Every change is committed per request, so
   there is nothing left to flush. */
process.on('unhandledRejection', (reason) => {
  log.error('promise ditolak tanpa penanganan', { error: reason instanceof Error ? reason.message : String(reason), stack: reason?.stack });
});
process.on('uncaughtException', async (err) => {
  log.error('exception tak tertangkap', { error: err.message, stack: err.stack });
  closeLogger();
  process.exit(1);
});
