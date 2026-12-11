/* ====================================================================
   scripts/reset-db.js — `npm run reset`

   Deletes backend/data/db.json so the next start re-seeds the demo data.
   Use it when you have made a mess of the test data, or before handing
   the project to someone else.
   ==================================================================== */
import fs from 'node:fs';
import { config } from '../src/config.js';

const file = config.db.file;
if (!fs.existsSync(file)) {
  console.log(`Tidak ada database di ${file} — start berikutnya akan membuat data demo.`);
  process.exit(0);
}

const backup = file.replace(/\.json$/, `-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '')}.bak`);
fs.copyFileSync(file, backup);
fs.unlinkSync(file);
console.log(`Database dihapus. Cadangan: ${backup}`);
console.log('Jalankan `npm run dev` untuk membuat ulang data demo.');
