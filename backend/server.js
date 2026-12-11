/* ====================================================================
   server.js — start here.

   npm run dev     node --watch, restarts on save
   npm start       plain run
   npm run reset   wipe the database back to the demo data

   Everything it does:
     - builds the express app (src/app.js)
     - listens on PORT (default 4000) and prints the LAN address, so a
       till or tablet on the same WiFi can be pointed at it
     - flushes the JSON database to disk on Ctrl+C, so nothing is lost
   ==================================================================== */
import os from 'node:os';
import { createApp } from './src/app.js';
import { config } from './src/config.js';
import { log } from './src/lib/logger.js';
import { db } from './src/db/index.js';
import { closeLogger } from './src/lib/logger.js';

/* The address to type into a tablet's browser. */
function lanAddresses() {
  return Object.values(os.networkInterfaces())
    .flat()
    .filter((n) => n && n.family === 'IPv4' && !n.internal)
    .map((n) => n.address);
}

const app = createApp();

const server = app.listen(config.port, config.host, () => {
  log.info('Universal Cashier backend berjalan', { port: config.port, env: config.env, db: config.db.file, rev: db.rev });
  console.log('');
  console.log(`  Aplikasi   http://localhost:${config.port}`);
  console.log(`  API        http://localhost:${config.port}/api`);
  for (const ip of lanAddresses()) console.log(`  Jaringan   http://${ip}:${config.port}   (kasir/tablet lain)`);
  console.log(`  Database   ${config.db.file}`);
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
  try { await db.flush(); log.info('database tersimpan', { rev: db.rev }); }
  catch (e) { log.error('gagal menyimpan database saat mematikan', { error: e.message }); }
  closeLogger();
  process.exit(0);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

/* A bug that escapes every handler still gets logged with its stack
   before the process dies, and the data still gets flushed. */
process.on('unhandledRejection', (reason) => {
  log.error('promise ditolak tanpa penanganan', { error: reason instanceof Error ? reason.message : String(reason), stack: reason?.stack });
});
process.on('uncaughtException', async (err) => {
  log.error('exception tak tertangkap', { error: err.message, stack: err.stack });
  try { await db.flush(); } catch (e) {}
  closeLogger();
  process.exit(1);
});
