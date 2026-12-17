/* ====================================================================
   tools/check-backend.mjs      run with:  npm run check:api

   Starts the real app on a spare port against a THROWAWAY database and
   walks a cold start end to end. Your own data is never touched:

     - default: a scratch JSON file (backend/data/check-*.json, deleted)
     - CHECK_DATABASE_URL=postgres://...  the same flow on Postgres. That
       database is WIPED first, so point it at a test database only.
       DATABASE_URL from .env is deliberately ignored here.

   The flow:
     setup (with SETUP_CODE) -> owner adds cashier, products, recipe,
     stations -> cashier logs in -> open shift -> sell -> stock moves
     -> void asked / approved -> restock / opname -> rental session
     -> close shift -> verify -> delta sync (pull since, push, conflict)
   plus the refusals that matter: no secrets in any response, no access
   without a token, wrong PINs lock, a changed PIN signs devices out, a
   cashier cannot set prices, approve, verify or manage staff.
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PG = process.env.CHECK_DATABASE_URL || '';
const DB = path.join('data', `check-${Date.now()}.json`);

// set BEFORE config.js loads, so .env cannot point the check at real data
process.env.DATABASE_URL = PG;
process.env.POSTGRES_URL = '';
process.env.DB_FILE = DB;
process.env.LOG_LEVEL = 'error';
process.env.LOG_TO_FILE = 'false';
process.env.SERVE_FRONTEND = 'false';
process.env.AUTH_SECRET = 'check-secret-'.padEnd(40, 'x');
process.env.SETUP_CODE = 'kode-uji-123';
process.env.AUTH_MAX_FAILS = '3';

const { createApp } = await import('../backend/src/app.js');
const { config } = await import('../backend/src/config.js');
const { db, getStore } = await import('../backend/src/db/index.js');
const { normalize } = await import('../backend/src/db/schema.js');

let failures = 0;
const ok = (m) => console.log('  \x1b[32mok\x1b[0m   ' + m);
const bad = (m, d) => { failures++; console.log('  \x1b[31mFAIL\x1b[0m ' + m + (d ? '\n       ' + d : '')); };
const check = (cond, m, d) => (cond ? ok(m) : bad(m, d));

await getStore();
await db.wipe();                       // cold start (scratch file / test database)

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
  return { status: r.status, body: json, text };
}
const GET = (p) => call('GET', p);
const POST = (p, b) => call('POST', p, b);
const PATCH = (p, b) => call('PATCH', p, b);
const SECRET = /pinHash|ownerHash|scrypt\$|"pin"\s*:|kode-uji-123|rahasia-owner/;

console.log('\nUniversal Cashier — pemeriksaan backend');
console.log(`server uji di ${BASE}, database sekali pakai: ${PG ? 'Postgres (CHECK_DATABASE_URL)' : DB}\n`);

try {
  /* ---------------- cold start ---------------- */
  console.log('Cold start & setup');
  const health = await GET('/health');
  check(health.status === 200, `health 200 (${health.body?.store || '?'})`, JSON.stringify(health.body));
  let pub = (await GET('/public')).body;
  check(pub.setup === false && pub.needsCode === true && pub.staff.length === 0, 'database kosong: belum setup, butuh kode, tanpa kasir');
  check((await GET('/state')).status === 401, '/state tanpa token ditolak 401');
  check((await call('PUT', '/state', {})).status !== 200, 'PUT /state (timpa semua) sudah tidak ada');
  check((await POST('/auth/owner', { email: 'pemilik@uji.id', password: 'apa-saja-123' })).status === 409, 'login owner sebelum setup ditolak 409');
  check((await POST('/setup', { email: 'pemilik@uji.id', password: 'rahasia-owner', code: 'salah' })).status === 401, 'setup dengan kode salah ditolak 401');
  check((await POST('/setup', { email: 'pemilik@uji.id', password: 'pendek', code: 'kode-uji-123' })).status === 400, 'password owner < 8 karakter ditolak 400');
  check((await POST('/setup', { email: 'bukan-email', password: 'rahasia-owner', code: 'kode-uji-123' })).status === 400, 'email tidak valid ditolak 400');
  const setup = await POST('/setup', { email: ' Pemilik@Uji.ID ', password: 'rahasia-owner', code: 'kode-uji-123' });
  check(setup.status === 201 && !!setup.body.token, 'setup awal membuat owner dan memberi token');
  check((await POST('/setup', { email: 'lain@uji.id', password: 'rahasia-owner2', code: 'kode-uji-123' })).status === 409, 'setup kedua ditolak 409 (tidak bisa diambil alih)');
  pub = (await GET('/public')).body;
  check(pub.setup === true && Array.isArray(pub.biz.packages) && pub.biz.packages.length === 0, 'akun dibuat, paket belum dipilih (langkah 2)');
  check(!/pemilik@uji/i.test(JSON.stringify(pub)), 'email owner tidak tampil di /api/public');
  {
    auth = setup.body.token;
    const exp = JSON.parse(Buffer.from(setup.body.token.split('.')[0], 'base64url').toString()).exp;
    check(exp - Date.now() > 20 * 86_400_000, 'token dari setup bertahan ±30 hari (perangkat diingat)');
    check((await call('PUT', '/settings/packages', { packages: [] })).status === 400, 'tanpa paket ditolak 400');
    check((await call('PUT', '/settings/packages', { packages: ['store'], names: { store: '  ' } })).status === 400, 'paket tanpa nama usaha ditolak 400');
    const pk = await call('PUT', '/settings/packages', { packages: ['store', 'service', 'palsu'], names: { store: 'Kopi Uji', service: 'Arena Uji' } });
    check(pk.status === 200 && pk.body.biz.packages.join() === 'store,service', 'pilih kedua paket + nama usaha');
    pub = (await GET('/public')).body;
    check(pub.biz.store === 'Kopi Uji' && pub.biz.service === 'Arena Uji' && pub.biz.packages.length === 2, 'nama usaha & paket tersimpan');
    auth = '';
  }

  auth = setup.body.token;
  const OWNER0 = auth;
  const full0 = await GET('/state');
  check(full0.status === 200 && full0.body.full === true, 'owner menarik state penuh');
  const s0 = full0.body.state;
  check(!s0.tx.length && !s0.staff.length && !s0.catalog.store.length && !s0.logs.some((l) => !['Akun owner dibuat', 'Atur paket'].includes(l.action)), 'tidak ada data demo sama sekali');

  /* ---------------- owner fills the shop ---------------- */
  console.log('\nOwner mengisi toko');
  const addC = await POST('/staff', { name: 'Qori', pin: '1234' });
  check(addC.status === 201 && addC.body.hasPin === true, 'tambah kasir Qori');
  const C1 = addC.body.id;
  check((await POST('/staff', { name: 'qori', pin: '1111' })).status === 409, 'nama kasir kembar ditolak 409');
  check((await POST('/staff', { name: 'Budi', pin: '12' })).status === 400, 'PIN < 4 angka ditolak 400');
  check(addC.body.pkgs.join() === 'store,service', 'kasir tanpa pilihan paket ikut semua paket yang dipakai');
  check((await PATCH(`/staff/${C1}`, { pkgs: ['store'] })).body.pkgs.join() === 'store', 'Qori hanya kasir Store Package');
  check((await PATCH(`/staff/${C1}`, { pkgs: [] })).status === 400, 'kasir tanpa paket ditolak 400');
  const svc = await POST('/staff', { name: 'Sari', pin: '2468', pkgs: ['service'] });
  check(svc.status === 201 && svc.body.pkgs.join() === 'service', 'tambah kasir Sari khusus Service Package');
  const pubStaff = (await GET('/public')).body.staff;
  check(pubStaff.find((s) => s.name === 'Qori').pkgs.join() === 'store' && pubStaff.find((s) => s.name === 'Sari').pkgs.join() === 'service', '/public menyebut paket tiap kasir');
  check((await POST('/auth/cashier', { staffId: svc.body.id, pin: '2468', pkg: 'store' })).status === 403, 'kasir Service tidak bisa masuk ke Store (403)');
  const sariTok = await POST('/auth/cashier', { staffId: svc.body.id, pin: '2468', pkg: 'service' });
  check(sariTok.status === 200, 'kasir Service masuk ke Service Package');
  { const keep = auth; auth = sariTok.body.token;
    check((await POST('/shifts', { pkg: 'store', openCash: 0 })).status === 403, 'kasir Service tidak bisa buka shift Store (403)');
    auth = keep; }

  const fixture = {
    'ingredient.store': [
      { id: 'ing_kopi', name: 'Biji kopi', unit: 'gr', stock: 2000, cost: 200, min: 200 },
      { id: 'ing_cup', name: 'Cup', unit: 'pcs', stock: 200, cost: 500, min: 20 },
    ],
    'product.store': [
      { id: 'si1', name: 'Kopi Susu Gula Aren', cat: 'Kopi', price: 18000, packQty: 0, packPrice: 0, promo: 0, min: 0, barcode: '', fnb: true, emoji: '☕', img: '', stock: 0, recipe: [{ ingId: 'ing_kopi', qty: 18 }, { ingId: 'ing_cup', qty: 1 }] },
      { id: 'si16', name: 'Aqua 600ml', cat: 'Minuman', price: 4000, packQty: 24, packPrice: 84000, promo: 0, min: 6, barcode: '8886008101053', fnb: false, emoji: '💧', img: '', stock: 100 },
    ],
    'product.service': [
      { id: 'sv1', name: 'Indomie Goreng', cat: 'Makanan', price: 10000, packQty: 0, packPrice: 0, promo: 0, min: 0, barcode: '', fnb: false, emoji: '🍜', img: '', stock: 30 },
    ],
    stations: [
      { id: 'st1', name: 'PS 1', kind: 'ps', rate: 15000, img: '', maint: false },
      { id: 'st2', name: 'Meja 1', kind: 'billiard', rate: 30000, img: '', maint: true },
    ],
  };
  let ver = full0.body.version;
  const push1 = await PATCH('/state', { base: ver, dbId: full0.body.dbId, upsert: fixture,
    set: { rates: { hourOff: 5000, maxOff: 2 } } });
  check(push1.status === 200 && push1.body.version > ver, `owner kirim produk, resep, stasiun, tarif (versi ${ver} -> ${push1.body.version})`, JSON.stringify(push1.body).slice(0, 200));
  ver = push1.body.version;
  check((await GET('/products?pkg=store')).body.rows.length === 2, 'produk tersimpan di database');

  /* ---------------- auth ---------------- */
  console.log('\nAutentikasi');
  auth = '';
  check((await POST('/auth/owner', { email: 'pemilik@uji.id', password: 'salah-banget' })).status === 401, 'password owner salah ditolak 401');
  check((await POST('/auth/owner', { email: 'orang@lain.id', password: 'rahasia-owner' })).status === 401, 'email owner salah ditolak 401 (walau password benar)');
  check((await POST('/auth/owner', { password: 'rahasia-owner' })).status === 400, 'login owner tanpa email ditolak 400');
  check((await POST('/auth/cashier', { staffId: C1, pin: '0000' })).status === 401, 'PIN kasir salah ditolak 401');
  check((await POST('/auth/cashier', { staffId: 'tidak-ada', pin: '1234' })).status === 401, 'kasir tak dikenal ditolak 401');
  check((await POST('/auth/cashier', { staffId: C1 })).status === 400, 'field wajib kurang ditolak 400');

  const cashier = await POST('/auth/cashier', { staffId: C1, pin: '1234' });
  check(cashier.status === 200 && !!cashier.body.token, 'login kasir berhasil');
  const owner = await POST('/auth/owner', { email: 'PEMILIK@uji.id', password: 'rahasia-owner' });
  const shortExp = JSON.parse(Buffer.from(owner.body.token.split('.')[0], 'base64url').toString()).exp;
  check(shortExp - Date.now() < 15 * 3600_000 && owner.body.email === 'pemilik@uji.id', 'login tanpa "ingat perangkat": token ±14 jam, email tidak peka huruf besar');
  check(owner.status === 200 && !!owner.body.token, 'login owner berhasil');
  const CASHIER = cashier.body.token, OWNER = owner.body.token;

  auth = CASHIER;
  const staffList = await GET('/staff');
  check(!SECRET.test(staffList.text), 'PIN / hash tidak pernah ikut di respons /staff');
  check(!SECRET.test((await GET('/state')).text), 'state penuh tidak membawa hash / kode setup');
  check((await POST('/staff', { name: 'Penyusup', pin: '9999' })).status === 403, 'kasir tidak bisa menambah staf (403)');
  check(!SECRET.test((await GET('/public')).text), '/api/public tidak membocorkan rahasia');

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
  check(vr.status === 201 && vr.body.status === 'pending', 'kasir bisa MEMINTA void', `status ${vr.status} ${JSON.stringify(vr.body).slice(0, 400)}`);
  check((await GET(`/transactions/${cheat.body.tx.id}`)).body.status === 'void_pending', 'transaksi jadi void_pending');

  check((await POST(`/requests/${vr.body.id}/decide`, { approve: true })).status === 403,
    'kasir TIDAK bisa menyetujui void sendiri (403) — inti alur ini');

  auth = OWNER;
  const decided = await POST(`/requests/${vr.body.id}/decide`, { approve: true });
  check(decided.status === 200 && decided.body.tx?.status === 'voided', 'owner menyetujui void', `status ${decided.status} ${JSON.stringify(decided.body).slice(0, 400)}`);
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
  const stations = (await GET('/stations')).body;
  const free = stations.rows.find((s) => s.status === 'free');
  check(stations.rates.hourOff === 5000 && stations.rates.maxOff === 2 && !('happy' in stations), 'aturan potongan paket dikirim, tanpa happy hour');
  // PS 1 is Rp 15.000/jam: 2 jam = 30.000 - 5.000, 3 jam = 45.000 - 10.000
  const quoted = free.packages.map((p) => p.price);
  check(free.rate === 15000 && String(quoted) === String([15000, 25000, 35000]),
    `${free.name} Rp 15.000/jam dikutip 1-3 jam ${quoted.map((n) => n / 1000 + 'k').join(' / ')}`);

  const sess = await POST('/sessions', { stationId: free.id, mode: 'prepaid', hours: 3, customer: 'Uji' });
  check(sess.status === 201 && sess.body.rate === 15000 && sess.body.pkgPrice === 35000,
    `mulai paket 3 jam di ${free.name}: tarif Rp 15.000/jam dan harga paket Rp 35.000 terkunci di sesi`);
  check((await POST('/sessions', { stationId: free.id, mode: 'prepaid', hours: 1 })).status === 409, 'stasiun terpakai ditolak 409');

  const bill = (await GET(`/sessions/${sess.body.id}/bill`)).body;
  check(bill.total === 35000, `tagihan paket 3 jam = Rp ${bill.total.toLocaleString('id-ID')} (bukan 45.000)`);

  // raising the price mid-game must not move a bill already running
  auth = OWNER;
  const bump = await PATCH(`/stations/${free.id}`, { rate: 25000 });
  check(bump.body.rate === 25000, 'owner menaikkan tarif stasiun saat sesi berjalan', `status ${bump.status} ${JSON.stringify(bump.body).slice(0, 300)}`);
  check((await GET(`/sessions/${sess.body.id}/bill`)).body.total === 35000, 'tagihan sesi berjalan tidak ikut naik — tarif terkunci saat mulai');
  check((await PATCH(`/stations/${free.id}`, { rate: -5 })).status === 400, 'tarif negatif ditolak 400');
  await PATCH(`/stations/${free.id}`, { rate: 15000 });
  auth = CASHIER;

  // an extension is extra time on the locked rate: +30 mnt = 15.000 / 2
  check((await POST(`/sessions/${sess.body.id}/extend`, { minutes: 30 })).body.ext.length === 1, 'perpanjang +30 menit tercatat');
  check((await GET(`/sessions/${sess.body.id}/bill`)).body.total === 42500, 'perpanjang 30 mnt ditagih pro-rata tarif awal (35.000 + 7.500)');
  check((await POST(`/sessions/${sess.body.id}/stop`, {})).status === 400, 'stop paket lebih awal tanpa alasan ditolak 400');
  const stopped = await POST(`/sessions/${sess.body.id}/stop`, { reason: 'Pelanggan pulang' });
  check(stopped.status === 200 && stopped.body.early === true, 'stop lebih awal dengan alasan diterima dan ditandai early');

  const maint = (await GET('/stations')).body.rows.find((s) => s.maint || s.status === 'maint');
  check((await POST('/sessions', { stationId: maint.id, mode: 'open' })).status === 409, `stasiun perbaikan (${maint.name}) tidak bisa dipakai`);

  /* A shop set up before stations had their own rate: one rates table
     keyed by kind + tier. Loading it must carry each price across, not
     zero the floor. */
  const legacy = normalize({
    rates: { ps: { reguler: 12000, vip: 20000 }, billiard: { reguler: 35000, vip: 50000 } },
    happy: { on: true, start: '10:00', end: '15:00', pct: 20 },
    stations: [
      { id: 'a', name: 'PS 1', kind: 'ps', tier: 'reguler', maint: false },
      { id: 'b', name: 'PS VIP', kind: 'ps', tier: 'vip', maint: false },
      { id: 'c', name: 'Meja 1', kind: 'billiard', tier: 'vip', maint: false },
    ],
  });
  check(String(legacy.stations.map((s) => s.rate)) === String([12000, 20000, 50000]),
    `data lama: tarif kind+tier pindah ke tiap stasiun (${legacy.stations.map((s) => s.rate / 1000 + 'k').join(', ')})`);
  check(legacy.stations.every((s) => !('tier' in s)) && !('happy' in legacy), 'data lama: tier dan happy hour dibuang');
  check(legacy.rates.hourOff === 0 && legacy.rates.maxOff === 2, 'data lama: tanpa potongan paket sampai owner mengaturnya');
  // running it twice must not change anything again
  check(JSON.stringify(normalize(legacy)) === JSON.stringify(legacy), 'migrasi idempoten: jalan dua kali hasilnya sama');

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

  /* ---------------- delta sync ---------------- */
  console.log('\nSinkronisasi delta (antar perangkat)');
  const st = (await GET('/state')).body;
  const deviceKeys = ['theme', 'session', 'outbox', 'density', 'pkg', 'ownerPass'].filter((k) => k in st.state);
  check(!deviceKeys.length, 'state server tidak menyimpan pengaturan per-perangkat / password', deviceKeys.join(', '));
  const since = await GET(`/state?since=${st.version}&dbId=${st.dbId}`);
  check(since.status === 200 && !since.body.full && Object.keys(since.body.upsert || {}).length === 0, 'tarik sejak versi terkini: kosong');

  auth = CASHIER;
  const aqua0 = (await GET('/products/si16')).body;
  const cheat2 = await PATCH('/state', { base: st.version, dbId: st.dbId, upsert: { 'product.store': [{ ...aqua0, price: 1, stock: aqua0.stock - 2 }] } });
  check(cheat2.status === 200, 'kasir kirim stok baru', JSON.stringify(cheat2.body).slice(0, 160));
  const aqua1 = (await GET('/products/si16')).body;
  check(aqua1.price === 4000 && aqua1.stock === aqua0.stock - 2, `kasir hanya boleh ubah stok: harga tetap ${aqua1.price}, stok ${aqua0.stock} -> ${aqua1.stock}`);
  const stale = await PATCH('/state', { base: st.version, dbId: st.dbId, upsert: { 'product.store': [{ ...aqua0, stock: 1 }] } });
  check(stale.status === 409 && stale.body.conflicts?.length === 1, 'kiriman dari versi lama yang menabrak ditolak 409 + perubahan terbaru ikut');
  check((await PATCH('/state', { base: 0, dbId: 'db-lain', upsert: {} })).status === 409, 'dbId lain (database diganti) ditolak 409');
  check((await PATCH('/state', { base: cheat2.body.version, dbId: st.dbId, upsert: { tx: [{ id: 'tx-palsu', at: Date.now(), status: 'voided', total: 1, pkg: 'store', lines: [] }] } })).body?.ignored !== undefined,
    'kiriman kasir tetap disaring di server');
  const fakeVoid = (await GET('/state')).body.state.tx.find((t) => t.id === 'tx-palsu');
  check(!fakeVoid || fakeVoid.status !== 'voided', 'kasir tidak bisa menandai transaksi void sendiri');

  const flushed = await POST('/sync/outbox', { ops: [{ id: 'ob_test1', type: 'tx', ref: sale.body.tx.id, at: Date.now() - 300000, by: 'Qori', pkg: 'store' }] });
  check(flushed.body.accepted?.length === 1, 'outbox diterima');
  check((await POST('/sync/outbox', { ops: [{ id: 'ob_test1', type: 'tx', ref: sale.body.tx.id }] })).body.accepted.length === 1,
    'outbox idempoten: op id yang sama tidak ditulis dua kali');

  /* ---------------- reports & audit ---------------- */
  console.log('\nLaporan & jejak audit');
  auth = OWNER;
  const sum = (await GET('/reports/summary?pkg=store&range=7d')).body;
  check(sum.revenue > 0 && sum.txCount > 0, `ringkasan 7 hari: Rp ${sum.revenue.toLocaleString('id-ID')} dari ${sum.txCount} transaksi`);
  check((await GET('/reports/daily?pkg=store&days=7')).body.rows.length === 7, 'grafik harian 7 titik');
  check((await GET('/reports/hourly?pkg=store')).body.rows.length === 24, 'grafik per jam 24 titik');
  check((await GET('/reports/best-sellers?pkg=store&range=30d')).body.rows.length > 0, 'produk terlaris terisi');

  const csvRes = await fetch(`${BASE}/reports/export?pkg=store&range=7d`, { headers: { Authorization: 'Bearer ' + OWNER } });
  const csv = await csvRes.text();
  check(csvRes.status === 200 && csv.includes('CASH-') && csv.split('\r\n').length >= 2, `ekspor CSV ${csv.split('\r\n').length - 1} baris transaksi`);
  check((await GET('/products?pkg=bukan-paket')).status === 400, 'pkg tidak valid ditolak 400');
  const logs = (await GET('/logs?limit=200')).body.rows;
  auth = '';
  check((await GET('/reports/summary?pkg=store')).status === 401, 'laporan tanpa token ditolak 401');

  const expectAudit = ['Buka shift', 'Transaksi', 'Minta void', 'Void disetujui', 'Restock', 'Stok opname', 'Mulai sesi', 'Tutup shift', 'Verifikasi tutup shift'];
  const missing = expectAudit.filter((a) => !logs.some((l) => l.action === a));
  check(!missing.length, `jejak audit berisi ${expectAudit.length} jenis aksi`, missing.length ? 'tidak tercatat: ' + missing.join(', ') : '');
  check(logs.every((l) => l.who && l.action && l.at), 'tiap baris audit punya siapa / aksi / waktu');

  /* ---------------- lockout & revocation ---------------- */
  console.log('\nKeamanan login');
  auth = OWNER;
  const c2 = await POST('/staff', { name: 'Budi', pin: '5678' });
  auth = '';
  for (let i = 0; i < 3; i++) await POST('/auth/cashier', { staffId: c2.body.id, pin: '0000' });
  const locked = await POST('/auth/cashier', { staffId: c2.body.id, pin: '5678' });
  check(locked.status === 429, 'setelah 3x PIN salah, akun dikunci sementara (429) walau PIN benar', `dapat ${locked.status}`);

  auth = OWNER;
  check((await PATCH(`/staff/${C1}`, { pin: '4321' })).status === 200, 'owner mengganti PIN Qori');
  auth = CASHIER;
  check((await GET('/state/meta')).status === 401, 'token lama Qori langsung tidak berlaku (401)');
  auth = '';
  check((await POST('/auth/cashier', { staffId: C1, pin: '4321' })).status === 200, 'Qori masuk dengan PIN baru');

  auth = OWNER;
  const pw = await POST('/settings/password', { current: 'rahasia-owner', password: 'rahasia-baru-1', email: 'baru@uji.id' });
  check(pw.status === 200 && !!pw.body.token, 'owner mengganti password, dapat token baru');
  check((await GET('/state/meta')).status === 401, 'token owner lama ditolak setelah ganti password');
  auth = OWNER0;
  check((await GET('/state/meta')).status === 401, 'token dari setup juga ditolak');
  auth = pw.body.token;
  check((await GET('/state/meta')).status === 200, 'token baru berlaku');
  { const save = auth; auth = '';
    check((await POST('/auth/owner', { email: 'pemilik@uji.id', password: 'rahasia-baru-1' })).status === 401, 'email lama tidak bisa dipakai lagi');
    check((await POST('/auth/owner', { email: 'baru@uji.id', password: 'rahasia-baru-1', remember: true })).status === 200, 'masuk dengan email + password baru');
    auth = save; }
  check((await call('PUT', '/settings/packages', { packages: ['service'], names: { service: 'Arena Uji' } })).status === 200, 'owner bisa mematikan Store Package (tidak ada shift terbuka)');

  const srv = await GET('/logs/server?limit=50');
  check(srv.status === 200 && srv.body.rows.length > 0, `log server (middleware) tersimpan di database: ${srv.body.rows.length} baris`);
  check(!SECRET.test(JSON.stringify(srv.body)), 'log server tidak menyimpan PIN / password');
  auth = '';
  check((await GET('/logs/server')).status === 401, 'log server tanpa token ditolak');
} catch (e) {
  bad('pemeriksaan berhenti karena error', `${e.name}: ${e.message}\n       ${String(e.stack).split('\n')[1] || ''}`);
}

/* ---------------- tidy up ---------------- */
server.close();
if (PG) await db.wipe().catch(() => {});
await db.close().catch(() => {});
for (const f of [config.db.file, config.db.file + '.tmp']) {
  try { if (fs.existsSync(f)) fs.unlinkSync(f); } catch (e) {}
}

console.log('');
if (failures) { console.log(`\x1b[31m${failures} pemeriksaan gagal.\x1b[0m\n`); process.exit(1); }
console.log('\x1b[32mSemua pemeriksaan lolos.\x1b[0m Backend + aturan bisnis berjalan benar.\n');
process.exit(0);
