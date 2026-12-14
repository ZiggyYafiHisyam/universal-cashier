/* ====================================================================
   scripts/db.js — database chores, run from the project root:

     npm run db:init     create the tables (also happens on first request)
     npm run db:status   what is in there
     npm run db:reset    COLD START: delete every record — products,
                         staff, sales, logs, the owner account. Asks you
                         to type the word RESET (or pass --yes).

   Uses the same DATABASE_URL as the server (from .env or the shell), so
   to reset production, run it with production's DATABASE_URL.
   ==================================================================== */
import readline from 'node:readline/promises';
import { config } from '../src/config.js';
import { db, getStore } from '../src/db/index.js';

const cmd = process.argv[2] || 'status';
const where = config.db.url ? `Postgres ${config.db.url.replace(/\/\/[^@]*@/, '//***@').replace(/\?.*$/, '')}` : `file ${config.db.file}`;

async function status() {
  await db.ready();
  const d = db.data;
  console.log(`Database : ${where}`);
  console.log(`Versi    : ${db.version}   id ${db.dbId}`);
  console.log(`Setup    : ${d.auth.ownerHash ? 'sudah (owner ada)' : 'BELUM — buka aplikasi untuk setup owner'}`);
  console.log(`Isi      : ${d.staff.length} kasir, ${d.catalog.store.length + d.catalog.service.length} produk, ${d.tx.length} transaksi (${config.historyDays} hari terakhir), ${d.shifts.length} shift`);
}

try {
  if (cmd === 'init') {
    await getStore();
    console.log(`Tabel siap di ${where}`);
  } else if (cmd === 'status') {
    await status();
  } else if (cmd === 'reset') {
    console.log(`\nIni akan MENGHAPUS SEMUA DATA di ${where}:`);
    console.log('produk, kasir, transaksi, shift, log, dan akun owner. Tidak bisa dibatalkan.\n');
    let ok = process.argv.includes('--yes');
    if (!ok) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      ok = (await rl.question('Ketik RESET untuk lanjut: ')).trim() === 'RESET';
      rl.close();
    }
    if (!ok) { console.log('Dibatalkan.'); process.exit(1); }
    await db.wipe();
    console.log('Database kosong. Buka aplikasi untuk setup owner baru.');
    console.log('Semua kasir/tablet akan membuang data lokal lamanya saat tersambung lagi.');
  } else {
    console.log('Perintah: init | status | reset');
    process.exitCode = 1;
  }
} catch (e) {
  console.error('Gagal:', e.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
