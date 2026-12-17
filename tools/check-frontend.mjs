/* ====================================================================
   tools/check-frontend.mjs      run with:  npm run check

   The frontend is plain classic scripts sharing one global scope, which
   means LOAD ORDER is part of the design — moving a <script> tag in
   frontend/index.html, or using something before the file that defines
   it, breaks the app at startup. That is the one mistake this catches.

   What it does:
     1. reads the <script src> list straight out of frontend/index.html
        (no duplicated list to keep in step)
     2. loads every file, in that order, into one shared VM context with
        just enough DOM stubbed out
     3. asserts the functions each screen depends on actually exist
     4. builds a small shop in memory (there is no demo data any more)
        and checks pricing, recipe stock, theme vars and the sync merge

   It does NOT replace opening the app in a browser — there is no layout
   or rendering here. It tells you the wiring is intact.
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FE = path.join(ROOT, 'frontend');

let failures = 0;
const ok = (msg) => console.log('  \x1b[32mok\x1b[0m   ' + msg);
const bad = (msg, detail) => { failures++; console.log('  \x1b[31mFAIL\x1b[0m ' + msg + (detail ? '\n       ' + detail : '')); };
const check = (cond, msg, detail) => (cond ? ok(msg) : bad(msg, detail));

/* ---------------- 1. the script list, from index.html ---------------- */
const html = fs.readFileSync(path.join(FE, 'index.html'), 'utf8');
const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((m) => m[1]);
const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)">/g)].map((m) => m[1]);

console.log(`\nUniversal Cashier — pemeriksaan frontend`);
console.log(`${scripts.length} skrip, ${styles.length} stylesheet dari frontend/index.html\n`);

console.log('File ada semua?');
for (const rel of [...scripts, ...styles]) {
  check(fs.existsSync(path.join(FE, rel)), rel);
}

/* every file on disk should be referenced, or it is dead weight */
const onDisk = [
  ...fs.readdirSync(path.join(FE, 'js')).map((f) => 'js/' + f),
  ...fs.readdirSync(path.join(FE, 'styles')).map((f) => 'styles/' + f),
];
const orphans = onDisk.filter((f) => !scripts.includes(f) && !styles.includes(f));
check(!orphans.length, 'tidak ada file yatim (ada di folder tapi tak dipanggil index.html)', orphans.join(', '));

if (failures) { console.log('\nBerhenti: ada file yang hilang.\n'); process.exit(1); }

/* ---------------- 2. a DOM just real enough to load into ---------------- */
function stubElement(id = '') {
  const el = {
    id, value: '', textContent: '', innerHTML: '', className: '', title: '',
    dataset: {}, style: { setProperty() {}, removeProperty() {}, cssText: '' },
    classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    children: [], parentElement: null,
    appendChild(c) { this.children.push(c); return c; },
    insertAdjacentHTML() {}, remove() {}, focus() {}, click() {},
    addEventListener() {}, removeEventListener() {},
    querySelector: () => null, querySelectorAll: () => [],
    getContext: () => null, setAttribute() {}, getAttribute: () => null, disabled: false,
  };
  return el;
}

const store = new Map();
const localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
  clear: () => store.clear(),
};

const sandbox = {
  console,
  localStorage,
  setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
  fetch: () => Promise.reject(new Error('offline in check')),
  AbortController: globalThis.AbortController,
  Math, Date, JSON, parseInt, parseFloat, isFinite, isNaN,
  Intl, Set, Map, Object, Array, String, Number, Boolean, Error, Promise, RegExp,
  encodeURIComponent, decodeURIComponent, btoa: (s) => Buffer.from(s, 'binary').toString('base64'),
  navigator: { onLine: true },
  location: { hash: '', href: 'http://localhost:4000/', reload() {} },
  matchMedia: () => ({ matches: false, addEventListener() {}, addListener() {} }),
  requestAnimationFrame: (f) => { f(0); return 0; },
  process: { hrtime: process.hrtime },
  addEventListener() {}, removeEventListener() {}, dispatchEvent() {},
  print() {}, alert() {}, confirm: () => true, prompt: () => null,
  scrollTo() {}, open: () => null, URL: { createObjectURL: () => 'blob:stub', revokeObjectURL() {} },
  Blob: class { constructor() {} }, FileReader: class { readAsDataURL() {} },
  Image: class { constructor() {} },
  atob: (s) => Buffer.from(s, 'base64').toString('binary'),
  TextEncoder, crypto: globalThis.crypto,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
/* One stub per id, kept for the run: a value written by one function has
   to still be there when the next one reads it, or a screen that paints
   from its own inputs (the rate editor) cannot be exercised at all. */
const byId = new Map();
sandbox.document = {
  documentElement: stubElement('html'),
  body: stubElement('body'),
  title: '',
  getElementById: (id) => { if (!byId.has(id)) byId.set(id, stubElement(id)); return byId.get(id); },
  createElement: (t) => stubElement(t),
  querySelector: () => null,
  querySelectorAll: () => [],
  addEventListener() {},
};

const ctx = vm.createContext(sandbox);

/* Top-level `const`/`let`/`class` live in the context's lexical scope, not
   as properties of the global object (same as in a browser), so existence
   has to be tested by evaluating code inside the context rather than by
   reading ctx.whatever. */
const ev = (expr) => vm.runInContext(expr, ctx);
const defined = (name) => ev(`typeof ${name} !== 'undefined'`);

/* ---------------- 3. load, in order ---------------- */
console.log('\nMemuat skrip berurutan (urutan = urutan di index.html)');
for (const rel of scripts) {
  const file = path.join(FE, rel);
  try {
    new vm.Script(fs.readFileSync(file, 'utf8'), { filename: rel }).runInContext(ctx);
    ok(rel);
  } catch (e) {
    bad(rel, `${e.name}: ${e.message}`);
    // a load error cascades, so stop here rather than print 20 more
    console.log('\n  Skrip ini gagal dimuat, jadi semua yang di bawahnya belum diuji.');
    console.log('  Biasanya: file ini memakai sesuatu yang baru didefinisikan di file berikutnya.\n');
    process.exit(1);
  }
}

/* ---------------- 4. the wiring each screen needs ---------------- */
console.log('\nFungsi yang dipakai tiap layar');
const EXPECTED = {
  'sinkron (06-sync)': ['save', 'saveLocal', 'bootState', 'pullNow', 'pushNow', 'scanLocal', 'applyChanges', 'applyFull', 'applyPublic', 'afterLogin', 'resolveRow', 'queue', 'scheduleFlush', 'toggleOnline', 'paintSync', 'isOnline', 'canSync', 'syncPoll', 'txSynced', 'authLost', 'databaseReplaced'],
  'backend': ['api', 'request', 'token', 'ApiError', 'ApiOffline'],
  'setup, login & shift': ['renderSetup', 'doSetup', 'renderPackagePick', 'packageChecklist', 'ppToggle', 'savePackages', 'enabledPkgs', 'fixPkg', 'rememberedEmail', 'defaultLoginTab', 'switchPkg', 'openPackages', 'openShift', 'resumeShift', 'ownerLogin', 'lockScreen', 'logout', 'authCashier', 'authOwner', 'offlineCashier', 'rememberCashier', 'doClose', 'loginFailed'],
  'POS': ['posPage', 'tapItem', 'addLine', 'checkout', 'holdCart', 'openSplit', 'applyDiscount', 'scanKey'],
  'pembayaran & struk': ['openPayment', 'confirmPayment', 'qrisHTML', 'receiptHTML', 'showReceipt', 'printHTML'],
  'stasiun (paket servis)': ['floorPage', 'startSession', 'stopSess', 'extendSess', 'moveSess', 'sessionBill', 'finishSession', 'tabAdd', 'stationRatesCard', 'openRates', 'saveRates', 'paintRates', 'addStation', 'createStation', 'delStation', 'unpriced'],
  'owner': ['dashPage', 'gettingStarted', 'reportsPage', 'productsPage', 'ingredientsPage', 'ownerStockPage', 'approvalsPage', 'staffPage', 'saveStaff', 'changeOwnerPassword', 'logsPage', 'openServerLog', 'settingsPage', 'pickQris', 'decide', 'verifyShift', 'doRestock', 'saveOpname', 'exportCSV'],
  'stok & resep': ['stockOf', 'needsOf', 'moveStock', 'canAdd', 'hasRecipe', 'recipeCost'],
  'harga': ['unitPrice', 'linePrice', 'totals', 'nextCode', 'pkgPrice', 'rateRules', 'rateOf'],
  'brand & tema': ['applyBrand', 'applyTheme', 'themeVars', 'brandVars', 'currentTheme', 'saveBrand'],
  'tampilan & shell': ['render', 'renderPage', 'go', 'toast', 'modal', 'closeModal', 'celebrate'],
  'layar pelanggan': ['renderDisplay', 'pushDisplay', 'openDisplay', 'dispCart'],
  'data awal': ['emptyState', 'migrate', 'defaultBrand', 'guessEmoji'],
};
const GONE = ['seed', 'seedIngredients', 'resetDemo', 'fillDemoCash', 'authLocallyInstead', 'qrSVG', 'isHappy', 'setTier'];
const still = GONE.filter(defined);
check(!still.length, 'kode demo sudah dibuang', still.length ? 'masih ada: ' + still.join(', ') : '');
const src = scripts.map((rel) => fs.readFileSync(path.join(FE, rel), 'utf8')).join('\n');
const leaks = ['ownerPass =', 'Owner123', '1611', 'Mockup', 'state/reset'].filter((w) => src.includes(w));
check(!leaks.length, 'tidak ada password/PIN demo atau teks mockup di kode', leaks.join(', '));
for (const [group, names] of Object.entries(EXPECTED)) {
  const missing = names.filter((n) => !defined(n));
  check(!missing.length, group + ` (${names.length})`, missing.length ? 'hilang: ' + missing.join(', ') : '');
}

/* ---------------- 5. the logic actually computes ---------------- */
console.log('\nLogika murni (toko contoh dibuat di memori)');
try {
  const E = ev('emptyState()');
  check(E.v === 1 && !E.staff.length && !E.catalog.store.length && !E.tx.length, 'emptyState(): toko kosong, tanpa data demo');
  check(!E.stations.length && E.brand.store.qris === '', 'tanpa stasiun dan QRIS kosong sampai owner mengisi');
  check(E.rates.hourOff === 5000 && E.rates.maxOff === 2 && !('happy' in E), 'rates = aturan potongan paket, happy hour sudah tidak ada');

  ev(`S = emptyState(); applyDeviceDefaults(); migrate(S);
    S.ingredients.store.push({ id: 'ing_kopi', name: 'Kopi', unit: 'g', stock: 1000, cost: 200, min: 100 },
                             { id: 'ing_cup', name: 'Cup', unit: 'pcs', stock: 40, cost: 500, min: 10 });
    S.catalog.store.push({ id: 'p_aqua', name: 'Aqua 600ml', cat: 'Minuman', price: 4000, packQty: 24, packPrice: 84000, promo: 0, min: 5, barcode: '899', fnb: false, emoji: '', img: '', stock: 100 },
                         { id: 'p_yog', name: 'Yogurt', cat: 'Snack', price: 10000, packQty: 0, packPrice: 0, promo: 20, min: 0, barcode: '', fnb: false, emoji: '', img: '', stock: 10 },
                         { id: 'p_kopi', name: 'Kopi Susu', cat: 'Kopi', price: 18000, packQty: 0, packPrice: 0, promo: 0, min: 0, barcode: '', fnb: true, emoji: '', img: '', stock: 0,
                           recipe: [{ ingId: 'ing_kopi', qty: 18 }, { ingId: 'ing_cup', qty: 1 }] });`);

  const lp = (q) => ev(`linePrice(itemById('p_aqua'), ${q})`);
  check(lp(24) === 84000, `harga pack: Aqua x24 = Rp ${lp(24).toLocaleString('id-ID')} (harusnya 84.000)`);
  check(lp(25) === 88000, `harga pack + sisa: Aqua x25 = Rp ${lp(25).toLocaleString('id-ID')} (harusnya 88.000)`);
  check(ev(`unitPrice(itemById('p_yog'))`) === 8000, `promo 20%: Yogurt 10.000 -> ${ev(`unitPrice(itemById('p_yog'))`)}`);
  const t1 = ev(`totals([{ itemId: 'p_aqua', qty: 2 }], { type: 'pct', val: 10 })`);
  check(t1.sub === 8000 && t1.disc === 800 && t1.total === 7200, `diskon 10%: sub ${t1.sub} disc ${t1.disc} total ${t1.total}`);

  const portions = ev(`stockOf(itemById('p_kopi'))`);
  check(portions === 40, `stok resep dari bahan: Kopi Susu = ${portions} porsi (cup 40, kopi 1000g/18g = 55)`);
  const need = ev(`needsOf([{ itemId: 'p_kopi', qty: 3 }])`);
  check(need.ing_kopi === 54 && need.ing_cup === 3, `needsOf() 3 porsi: ${JSON.stringify(need)}`);
  check(ev(`recipeCost(itemById('p_kopi').recipe)`) === 4100, `HPP resep Rp ${ev(`recipeCost(itemById('p_kopi').recipe)`)}`);
  check(ev(`guessEmoji('Es Teh Manis')`) !== '' , `guessEmoji(): "Es Teh Manis" -> ${ev(`guessEmoji('Es Teh Manis')`)}`);

  const vars = ev('themeVars({color:"#ea580c", style:"ambient", intensity:60, font:"modern"}, false)');
  check(Object.keys(vars).length > 10 && vars['--accent'], `themeVars() menghasilkan ${Object.keys(vars).length} variabel CSS`);

  // sync: what this device changed is found, and a stock merge keeps both sides' sales
  const scan = ev(`SY = freshSync('db_test'); scanLocal(false)`);
  check(scan.rows.length === 5, `scanLocal(): 5 baris baru terdeteksi (${scan.rows.length})`);
  ev(`for (const r of scanLocal(false).rows) { SY.rows[r.k] = r.h; if (r.rec.stock !== undefined) SY.stock[r.k] = r.rec.stock; }
      for (const k of SYNC_DOCS) SY.docs[k] = hashOf(normDocC(k, S[k]));`);
  check(ev('scanLocal(false).count') === 0, 'setelah terkirim: tidak ada perubahan tertunda');
  ev(`itemById('p_aqua').stock = 97`);              // this till sold 3
  const merged = ev(`resolveRow(CBY['product.store'], { ...itemById('p_aqua'), stock: 95 }, itemById('p_aqua'), 100)`);
  check(merged && merged.stock === 92, `gabung stok: server 95 (till lain jual 5) + lokal -3 = ${merged && merged.stock} (harusnya 92)`);

  const migrated = ev(`(() => {
    const old = { v: 1, tx: [], shifts: [], catalog: { store: [], service: [] }, staff: [], biz: { store: 'X', service: 'Y' }, ownerPass: 'x' };
    migrate(old);
    return { brand: !!old.brand, ingredients: !!old.ingredients, pass: 'ownerPass' in old };
  })()`);
  check(migrated.brand && migrated.ingredients && !migrated.pass, 'migrate() mengisi default dan membuang ownerPass lama');

  /* Rental packages: one rate per station, Rp hourOff off every hour
     after the first, at most maxOff times (07-pricing.js pkgPrice). */
  ev(`S.rates = { hourOff: 5000, maxOff: 2 };
    S.stations.push({ id: 'tv1', name: 'TV 1', kind: 'ps', rate: 15000, img: '', maint: false },
                    { id: 'lng', name: 'Lounge Room', kind: 'ps', rate: 55000, img: '', maint: false },
                    { id: 'tv9', name: 'TV 9', kind: 'ps', rate: 0, img: '', maint: false });`);
  const ladder = (rate) => [1, 2, 3, 4].map((h) => ev(`pkgPrice(${rate}, ${h})`));
  const tv1 = ladder(15000), lounge = ladder(55000);
  check(String(tv1) === String([15000, 25000, 35000, 50000]), `TV 1 Rp 15.000/jam -> 1-4 jam ${tv1.map((n) => n / 1000 + 'k').join(' / ')}`);
  check(String(lounge) === String([55000, 105000, 155000, 210000]), `Lounge Rp 55.000/jam -> 1-4 jam ${lounge.map((n) => n / 1000 + 'k').join(' / ')}`);
  check(ev(`pkgPrice(0, 3)`) === 0, 'stasiun tanpa tarif tetap Rp 0, bukan potongan negatif');
  check(ev(`pkgPrice(15000, 3, { hourOff: 0, maxOff: 2 })`) === 45000, 'potongan 0 = tarif x jam');
  check(ev(`unpriced().map((s) => s.name).join()`) === 'TV 9', 'unpriced() menemukan stasiun yang belum diberi tarif');
  check(ev(`rateRules({ ps: { reguler: 1 } }).hourOff`) === 0 && ev(`rateRules({ ps: {} }).maxOff`) === 2,
    'rates bentuk lama (ps/billiard) dibaca tanpa error, tanpa potongan');

  /* The owner's rate card and editor are pure template strings: render
     them and look for the numbers the screen is supposed to quote. */
  const card = ev(`stationRatesCard()`);
  check(card.includes('Rp 15.000') && card.includes('Rp 35.000') && card.includes('Lounge Room'),
    'kartu "Tarif stasiun" menampilkan per jam dan harga 3 jam');
  check(card.includes('belum diatur'), 'stasiun tanpa tarif ditandai "belum diatur", bukan Rp 0');
  const page = ev(`S.pkg = 'service'; productsPage()`);
  check(page.includes('Tarif stasiun') && page.includes('Stasiun / meja') && !page.includes('Happy Hour'),
    'halaman Produk & Harga: kartu tarif + daftar stasiun, tanpa Happy Hour');
  ev(`openRates()`);
  const editor = ev(`document.getElementById('modal-root').innerHTML`);
  check(editor.includes('rr-tv1') && editor.includes('rr-lng') && editor.includes('Simpan tarif') && editor.includes('55000'),
    'editor tarif terbuka: satu input per stasiun, terisi tarif yang berlaku');
  ev(`document.getElementById('rr-tv1').value = '20000'; document.getElementById('r-off').value = '5000'; document.getElementById('r-max').value = '2'; paintRates();`);
  check(ev(`document.getElementById('rp-tv1').textContent`) === 'Rp 35.000 · Rp 50.000',
    'pratinjau hidup: ubah tarif jadi 20.000 -> 2 jam Rp 35.000, 3 jam Rp 50.000');
  // saving writes the rate onto each station and the rule onto S.rates
  const saved = ev(`saveRates(); ({ tv1: S.stations[0].rate, rules: S.rates, logged: S.logs[0] && S.logs[0].detail })`);
  check(saved.tv1 === 20000 && saved.rules.hourOff === 5000 && saved.rules.maxOff === 2, 'Simpan tarif menulis tarif ke stasiun dan aturan ke S.rates');
  check(/TV 1/.test(saved.logged), `perubahan tarif masuk log aktivitas: "${saved.logged}"`);

  /* The bill must follow the price locked at the start, not the station's
     current rate — the owner raising prices mid-game is the whole point. */
  const locked = ev(`
    S.session = { name: 'Kasir Uji' };
    S.sessions = [{ id: 'ss1', stationId: 'tv1', mode: 'prepaid', hours: 3, startAt: Date.now() - 60000,
                    ext: [], rate: 15000, pkgPrice: 35000, customer: 'Uji', tab: [], equipOut: {}, moves: [], warned: {} }];
    S.stations[0].rate = 99000;
    sessionBill(S.sessions[0]).sub`);
  check(locked === 35000, `sesi berjalan tetap Rp 35.000 walau tarif stasiun dinaikkan ke Rp 99.000 (dapat Rp ${locked.toLocaleString('id-ID')})`);
  const oldSess = ev(`sessionBill({ ...S.sessions[0], pkgPrice: undefined }).sub`);
  check(oldSess === 45000, 'sesi lama tanpa pkgPrice jatuh kembali ke tarif x jam (Rp 45.000)');
  ev(`closeModal(); S.sessions = []; S.pkg = 'store';`);
} catch (e) {
  bad('logika murni gagal dijalankan', `${e.name}: ${e.message}\n       ${String(e.stack).split('\n')[1] || ''}`);
}

/* ---------------- verdict ---------------- */
console.log('');
if (failures) {
  console.log(`\x1b[31m${failures} pemeriksaan gagal.\x1b[0m\n`);
  process.exit(1);
}
console.log('\x1b[32mSemua pemeriksaan lolos.\x1b[0m Frontend terpasang benar.\n');
