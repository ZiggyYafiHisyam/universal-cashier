/* ====================================================================
   tools/check-backend.mjs      run with:  npm run check:api

   Starts the real app on a spare port against a THROWAWAY database
   (backend/data/check-*.json, deleted afterwards), walks the whole
   operator flow, and asserts the rules hold. Your own data is untouched.

   The flow it walks is the one from the PRD:
     login -> open shift with counted cash -> sell -> check the stock moved
     -> ask for a void -> owner approves -> stock comes back
     -> close the shift (variance needs a note) -> owner verifies
   plus the refusals that matter: a cashier cannot void or verify, a
   client cannot set its own prices, a stale revision cannot clobber.
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DB = path.join('data', `check-${Date.now()}.json`);

// point config.js at a scratch database and quiet the logs before importing
process.env.DB_FILE = DB;
process.env.LOG_LEVEL = 'error';
process.env.LOG_TO_FILE = 'false';
process.env.SERVE_FRONTEND = 'false';
process.env.AUTH_SECRET = 'check-secret';

const { createApp } = await import('../backend/src/app.js');
const { config } = await import('../backend/src/config.js');
const { db } = await import('../backend/src/db/index.js');

let failures = 0;
const ok = (m) => console.log('  \x1b[32mok\x1b[0m   ' + m);
const bad = (m, d) => { failures++; console.log('  \x1b[31mFAIL\x1b[0m ' + m + (d ? '\n       ' + d : '')); };
const check = (cond, m, d) => (cond ? ok(m) : bad(m, d));

const app = createApp();
const server = await new Promise((res) => { const s = app.listen(0, '127.0.0.1', () => res(s)); });
const BASE = `http://127.0.0.1:${server.address().port}/api`;

let auth = '';
async function call(method, p, body) {
  const r = await fetch(BASE + p, {
    method,
    headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: 'Bearer ' + auth } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await r.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = { raw: text }; }
  return { status: r.status, body: json };
}
const GET = (p) => call('GET', p);
const POST = (p, b) => call('POST', p, b);
const PUT = (p, b) => call('PUT', p, b);

console.log('\nUniversal Cashier — pemeriksaan backend');
console.log(`server uji di ${BASE}, database sekali pakai ${DB}\n`);

try {
  /* ---------------- auth ---------------- */
  console.log('Autentikasi');
  check((await POST('/auth/owner', { password: 'salah' })).status === 401, 'password owner salah ditolak 401');
  check((await POST('/auth/cashier', { staffId: 'c1', pin: '0000' })).status === 401, 'PIN kasir salah ditolak 401');
  check((await POST('/auth/cashier', { staffId: 'tidak-ada', pin: '1234' })).status === 401, 'kasir tak dikenal ditolak 401');
  check((await POST('/auth/cashier', { staffId: 'c1' })).status === 400, 'field wajib kurang ditolak 400');

  const cashier = await POST('/auth/cashier', { staffId: 'c1', pin: '1234' });
  check(cashier.status === 200 && !!cashier.body.token, 'login kasir berhasil (PIN 1234)');
  const owner = await POST('/auth/owner', { password: 'owner123' });
  check(owner.status === 200 && !!owner.body.token, 'login owner berhasil');

  const CASHIER = cashier.body.token, OWNER = owner.body.token;

  const staffList = await GET('/staff');
  check(JSON.stringify(staffList.body).indexOf('"pin"') === -1, 'PIN tidak pernah ikut di respons /staff');

  /* ---------------- shift ---------------- */
  console.log('\nShift');
  auth = CASHIER;
  const shift = await POST('/shifts', { pkg: 'store', openCash: 300000 });
  check(shift.status === 201 && shift.body.openCash === 300000, 'buka shift dengan kas awal Rp 300.000');
  const dup = await POST('/shifts', { pkg: 'store', openCash: 100000 });
  check(dup.status === 409, 'shift kedua untuk paket yang sama ditolak 409', `dapat ${dup.status}`);

  /* ---------------- selling ---------------- */
  console.log('\nPenjualan & stok');
  const before = (await GET('/ingredients?pkg=store')).body.rows;
  const kopiBefore = before.find((g) => g.id === 'ing_kopi').stock;

  const sale = await POST('/transactions', { pkg: 'store', kind: 'sale', method: 'cash', paid: 50000, lines: [{ itemId: 'si1', qty: 2 }] });
  check(sale.status === 201, 'jual 2 Kopi Susu Gula Aren', JSON.stringify(sale.body).slice(0, 150));
  check(sale.body.tx?.total === 36000, `total dihitung server: Rp ${sale.body.tx?.total?.toLocaleString('id-ID')}`);
  check(sale.body.change === 14000, `kembalian Rp ${sale.body.change?.toLocaleString('id-ID')}`);
  check(/^CASH-\d{6}-\d{3}$/.test(sale.body.tx?.code || ''), `kode transaksi ${sale.body.tx?.code}`);

  const after = (await GET('/ingredients?pkg=store')).body.rows;
  const kopiAfter = after.find((g) => g.id === 'ing_kopi').stock;
  check(kopiAfter === kopiBefore - 36, `resep mengurangi bahan: biji kopi ${kopiBefore} -> ${kopiAfter} (2 x 18 gr)`);

  check((await POST('/transactions', { pkg: 'store', kind: 'sale', method: 'cash', paid: 100, lines: [{ itemId: 'si1', qty: 1 }] })).status === 400,
    'uang diterima kurang dari total ditolak 400');

  const cheat = await POST('/transactions', { pkg: 'store', kind: 'sale', method: 'qris', lines: [{ itemId: 'si16', qty: 24, price: 1 }] });
  check(cheat.body.tx?.total === 84000, `harga dari klien diabaikan: Aqua x24 ditagih Rp ${cheat.body.tx?.total?.toLocaleString('id-ID')} (harga pack), bukan Rp 24`);

  const tooMany = await POST('/transactions', { pkg: 'store', kind: 'sale', method: 'qris', lines: [{ itemId: 'si1', qty: 99999 }] });
  check(tooMany.status === 409, 'stok tidak cukup ditolak 409', `dapat ${tooMany.status}`);
  check((await POST('/transactions', { pkg: 'store', kind: 'sale', method: 'cash', paid: 1, lines: [] })).status === 400, 'transaksi tanpa baris ditolak 400');

  /* ---------------- void flow ---------------- */
  console.log('\nVoid / refund');
  const aquaStockBefore = (await GET('/products/si16')).body.stock;
  check((await POST(`/transactions/${cheat.body.tx.id}/void-request`, { reason: '' })).status === 400, 'minta void tanpa alasan ditolak 400');

  const vr = await POST(`/transactions/${cheat.body.tx.id}/void-request`, { type: 'Void', reason: 'Salah input' });
  check(vr.status === 201 && vr.body.status === 'pending', 'kasir bisa MEMINTA void');
  check((await GET(`/transactions/${cheat.body.tx.id}`)).body.status === 'void_pending', 'transaksi jadi void_pending');

  check((await POST(`/requests/${vr.body.id}/decide`, { approve: true })).status === 403,
    'kasir TIDAK bisa menyetujui void sendiri (403) — inti alur ini');

  auth = OWNER;
  const decided = await POST(`/requests/${vr.body.id}/decide`, { approve: true });
  check(decided.status === 200 && decided.body.tx.status === 'voided', 'owner menyetujui void');
  const aquaStockAfter = (await GET('/products/si16')).body.stock;
  check(aquaStockAfter === aquaStockBefore + 24, `stok kembali tepat: Aqua ${aquaStockBefore} -> ${aquaStockAfter}`);
  check((await POST(`/requests/${vr.body.id}/decide`, { approve: false })).status === 409, 'keputusan ganda ditolak 409');

  /* ---------------- restock & opname ---------------- */
  console.log('\nRestock & opname');
  const rs = await POST('/stock/restock', { pkg: 'store', itemId: 'ing_kopi', qty: 1000, supplier: 'CV Uji', cost: 250000 });
  check(rs.status === 201 && rs.body.stock === kopiAfter + 1000, `restock menaikkan stok: ${kopiAfter} -> ${rs.body.stock}`);
  check((await POST('/stock/restock', { pkg: 'store', itemId: 'si1', qty: 5 })).status === 400,
    'produk resep tidak bisa di-restock langsung (restock bahannya)');

  const op = await POST('/stock/opname', { pkg: 'store', items: [{ itemId: 'ing_kopi', counted: 3000 }] });
  check(op.status === 201 && op.body.items[0].diff === 3000 - rs.body.stock, `opname mencatat selisih ${op.body.items[0].diff}`);
  check((await GET('/ingredients?pkg=store')).body.rows.find((g) => g.id === 'ing_kopi').stock === 3000, 'hasil hitung fisik jadi stok baru');

  /* ---------------- sessions ---------------- */
  console.log('\nSesi sewa (paket servis)');
  auth = CASHIER;
  const free = (await GET('/stations')).body.rows.find((s) => s.status === 'free');
  const sess = await POST('/sessions', { stationId: free.id, mode: 'prepaid', hours: 1, customer: 'Uji' });
  check(sess.status === 201 && sess.body.rate > 0, `mulai sesi 1 jam di ${free.name}, tarif terkunci Rp ${sess.body.rate.toLocaleString('id-ID')}`);
  check((await POST('/sessions', { stationId: free.id, mode: 'prepaid', hours: 1 })).status === 409, 'stasiun terpakai ditolak 409');

  const bill = (await GET(`/sessions/${sess.body.id}/bill`)).body;
  check(bill.total === sess.body.rate, `tagihan paket 1 jam = Rp ${bill.total.toLocaleString('id-ID')}`);
  check((await POST(`/sessions/${sess.body.id}/extend`, { minutes: 30 })).body.ext.length === 1, 'perpanjang +30 menit tercatat');
  check((await POST(`/sessions/${sess.body.id}/stop`, {})).status === 400, 'stop paket lebih awal tanpa alasan ditolak 400');
  const stopped = await POST(`/sessions/${sess.body.id}/stop`, { reason: 'Pelanggan pulang' });
  check(stopped.status === 200 && stopped.body.early === true, 'stop lebih awal dengan alasan diterima dan ditandai early');

  const maint = (await GET('/stations')).body.rows.find((s) => s.maint);
  check((await POST('/sessions', { stationId: maint.id, mode: 'open' })).status === 409, `stasiun perbaikan (${maint.name}) tidak bisa dipakai`);

  /* ---------------- close & verify ---------------- */
  console.log('\nTutup & verifikasi shift');
  const sid = shift.body.id;
  const noNote = await POST(`/shifts/${sid}/close`, { countedCash: 1 });
  check(noNote.status === 400 && noNote.body.details?.expected > 0, 'selisih tanpa catatan ditolak 400 (aturan RAD)');

  const live = (await GET(`/shifts/${sid}`)).body.live;
  const exact = await POST(`/shifts/${sid}/close`, { countedCash: live.expected });
  check(exact.status === 200 && exact.body.variance === 0, `tutup dengan kas pas: selisih Rp ${exact.body.variance}, tanpa catatan`);

  check((await POST(`/shifts/${sid}/verify`, {})).status === 403, 'kasir tidak bisa verifikasi tutup shift (403)');
  auth = OWNER;
  check((await POST(`/shifts/${sid}/verify`, {})).body.verified === true, 'owner memverifikasi tutup shift');
  check((await POST(`/shifts/${sid}/verify`, {})).status === 409, 'verifikasi ganda ditolak 409');

  /* ---------------- state sync ---------------- */
  console.log('\nSinkronisasi dokumen');
  const st = (await GET('/state')).body;
  const deviceKeys = ['theme', 'session', 'outbox', 'density', 'pkg'].filter((k) => k in st.state);
  check(!deviceKeys.length, 'state server tidak menyimpan pengaturan per-perangkat', deviceKeys.join(', '));
  check((await PUT('/state', { rev: st.rev, state: st.state })).body.rev === st.rev + 1, 'push dengan rev terkini menaikkan rev');
  check((await PUT('/state', { rev: st.rev, state: st.state })).status === 409, 'push dengan rev kedaluwarsa ditolak 409 (tidak menimpa)');
  check((await PUT('/state', { rev: null, state: 'bukan objek' })).status === 400, 'state bukan objek ditolak 400');

  const flushed = await POST('/sync/outbox', { ops: [{ id: 'ob_test1', type: 'tx', ref: sale.body.tx.id, at: Date.now() - 300000, by: 'Qori', pkg: 'store' }] });
  check(flushed.body.accepted?.length === 1, 'outbox diterima');
  check((await POST('/sync/outbox', { ops: [{ id: 'ob_test1', type: 'tx', ref: sale.body.tx.id }] })).body.accepted.length === 1,
    'outbox idempoten: op id yang sama tidak ditulis dua kali');

  /* ---------------- reports & audit ---------------- */
  console.log('\nLaporan & jejak audit');
  const sum = (await GET('/reports/summary?pkg=store&range=7d')).body;
  check(sum.revenue > 0 && sum.txCount > 0, `ringkasan 7 hari: Rp ${sum.revenue.toLocaleString('id-ID')} dari ${sum.txCount} transaksi`);
  check((await GET('/reports/daily?pkg=store&days=7')).body.rows.length === 7, 'grafik harian 7 titik');
  check((await GET('/reports/hourly?pkg=store')).body.rows.length === 24, 'grafik per jam 24 titik');
  check((await GET('/reports/best-sellers?pkg=store&range=30d')).body.rows.length > 0, 'produk terlaris terisi');

  const csvRes = await fetch(`${BASE}/reports/export?pkg=store&range=7d`, { headers: { Authorization: 'Bearer ' + OWNER } });
  const csv = await csvRes.text();
  check(csvRes.status === 200 && csv.includes(';') && csv.split('\r\n').length > 2, `ekspor CSV ${csv.split('\r\n').length - 1} baris`);

  auth = '';
  check((await GET('/reports/summary?pkg=store')).status === 401, 'laporan tanpa token ditolak 401');
  check((await GET('/products?pkg=bukan-paket')).status === 400, 'pkg tidak valid ditolak 400');

  const logs = (await GET('/logs?limit=200')).body.rows;
  const expectAudit = ['Buka shift', 'Transaksi', 'Minta void', 'Void disetujui', 'Restock', 'Stok opname', 'Mulai sesi', 'Tutup shift', 'Verifikasi tutup shift'];
  const missing = expectAudit.filter((a) => !logs.some((l) => l.action === a));
  check(!missing.length, `jejak audit berisi ${expectAudit.length} jenis aksi`, missing.length ? 'tidak tercatat: ' + missing.join(', ') : '');
  check(logs.every((l) => l.who && l.action && l.at), 'tiap baris audit punya siapa / aksi / waktu');
} catch (e) {
  bad('pemeriksaan berhenti karena error', `${e.name}: ${e.message}\n       ${String(e.stack).split('\n')[1] || ''}`);
}

/* ---------------- tidy up ---------------- */
server.close();
await db.flush().catch(() => {});
for (const f of [config.db.file, config.db.file + '.tmp']) {
  try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
}

console.log('');
if (failures) { console.log(`\x1b[31m${failures} pemeriksaan gagal.\x1b[0m\n`); process.exit(1); }
console.log('\x1b[32mSemua pemeriksaan lolos.\x1b[0m Backend + aturan bisnis berjalan benar.\n');
process.exit(0);
