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
     4. runs the pure logic (seed, migrate, pricing, theme vars) and
        checks the numbers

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
    getContext: () => null, setAttribute() {}, getAttribute: () => null,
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
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
sandbox.document = {
  documentElement: stubElement('html'),
  body: stubElement('body'),
  title: '',
  getElementById: (id) => stubElement(id),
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
  'persistensi & sinkron': ['save', 'bootState', 'pullState', 'queue', 'scheduleFlush', 'toggleOnline', 'paintSync', 'isOnline', 'syncPoll'],
  'backend': ['api', 'request', 'token', 'ApiError', 'ApiOffline'],
  'login & shift': ['openShift', 'resumeShift', 'ownerLogin', 'lockScreen', 'logout', 'authCashier', 'authOwner', 'doClose', 'authLocallyInstead', 'loginFailed'],
  'POS': ['posPage', 'tapItem', 'addLine', 'checkout', 'holdCart', 'openSplit', 'applyDiscount', 'scanKey'],
  'pembayaran & struk': ['openPayment', 'confirmPayment', 'receiptHTML', 'showReceipt', 'printHTML'],
  'stasiun (paket servis)': ['floorPage', 'startSession', 'stopSess', 'extendSess', 'moveSess', 'sessionBill', 'finishSession', 'tabAdd'],
  'owner': ['dashPage', 'reportsPage', 'productsPage', 'ingredientsPage', 'ownerStockPage', 'approvalsPage', 'staffPage', 'logsPage', 'settingsPage', 'decide', 'verifyShift', 'doRestock', 'saveOpname', 'exportCSV'],
  'stok & resep': ['stockOf', 'needsOf', 'moveStock', 'canAdd', 'hasRecipe', 'recipeCost'],
  'harga': ['unitPrice', 'linePrice', 'totals', 'nextCode', 'isHappy'],
  'brand & tema': ['applyBrand', 'applyTheme', 'themeVars', 'brandVars', 'currentTheme', 'saveBrand'],
  'tampilan & shell': ['render', 'renderPage', 'go', 'toast', 'modal', 'closeModal', 'celebrate'],
  'layar pelanggan': ['renderDisplay', 'pushDisplay', 'openDisplay', 'dispCart'],
  'data demo': ['seed', 'migrate', 'defaultBrand', 'seedIngredients'],
};
for (const [group, names] of Object.entries(EXPECTED)) {
  const missing = names.filter((n) => !defined(n));
  check(!missing.length, group + ` (${names.length})`, missing.length ? 'hilang: ' + missing.join(', ') : '');
}

/* ---------------- 5. the logic actually computes ---------------- */
console.log('\nLogika murni');
try {
  const S = ev('S = seed()');
  check(S.v === 1, 'seed() menghasilkan dokumen v1');
  check(S.tx.length > 400, `seed() membuat riwayat 14 hari (${S.tx.length} transaksi)`);
  check(S.shifts.length > 20 && S.shifts.every((s) => s.closeAt || !s.closeAt), `seed() membuat ${S.shifts.length} shift`);
  check(S.sessions.length === 5, `seed() membuat ${S.sessions.length} sesi berjalan`);
  check(S.catalog.store.length === 23 && S.catalog.service.length === 11, 'katalog kedua paket terisi');
  check(S.ingredients.store.length === 15, `${S.ingredients.store.length} bahan baku + resep`);

  // pricing: pack price, promo, discount
  const aqua = S.catalog.store.find((i) => i.name === 'Aqua 600ml');
  check(ev('linePrice(S.catalog.store.find(i=>i.name==="Aqua 600ml"), 24)') === 84000, `harga pack: Aqua x24 = Rp ${ev('linePrice(S.catalog.store.find(i=>i.name==="Aqua 600ml"), 24)').toLocaleString('id-ID')} (harusnya 84.000)`);
  check(ev('linePrice(S.catalog.store.find(i=>i.name==="Aqua 600ml"), 25)') === 88000, `harga pack + sisa: Aqua x25 = Rp ${ev('linePrice(S.catalog.store.find(i=>i.name==="Aqua 600ml"), 25)').toLocaleString('id-ID')}`);
  const yog = S.catalog.store.find((i) => i.promo > 0);
  check(ev('unitPrice(S.catalog.store.find(i=>i.promo>0))') < yog.price, `promo ${yog.promo}% diterapkan: ${yog.name} ${yog.price} -> ${ev('unitPrice(S.catalog.store.find(i=>i.promo>0))')}`);
  const t1 = ev('totals([{itemId: S.catalog.store.find(i=>i.name==="Aqua 600ml").id, qty:2}], {type:"pct", val:10})');
  check(t1.sub === 8000 && t1.disc === 800 && t1.total === 7200, `diskon 10%: sub ${t1.sub} disc ${t1.disc} total ${t1.total}`);

  // recipe stock: a product with a recipe is limited by its ingredients
  const kopi = S.catalog.store.find((i) => i.name === 'Kopi Susu Gula Aren');
  const portions = ev('stockOf(S.catalog.store.find(i=>i.name==="Kopi Susu Gula Aren"))');
  check(ev('hasRecipe(S.catalog.store.find(i=>i.name==="Kopi Susu Gula Aren"))') && portions > 0 && portions !== kopi.stock,
    `stok resep dihitung dari bahan: ${kopi.name} = ${portions} porsi (field stock-nya ${kopi.stock}, diabaikan)`);
  const need = ev('needsOf([{itemId: S.catalog.store.find(i=>i.name==="Kopi Susu Gula Aren").id, qty:3}])');
  check(need.ing_kopi === 54 && need.ing_cup === 3, `needsOf() 3 porsi: ${JSON.stringify(need)}`);
  check(ev('recipeCost(S.catalog.store.find(i=>i.name==="Kopi Susu Gula Aren").recipe)') > 0, `HPP resep Rp ${ev('recipeCost(S.catalog.store.find(i=>i.name==="Kopi Susu Gula Aren").recipe)').toLocaleString('id-ID')}`);

  // theme: a brand colour must produce a full set of CSS variables
  const vars = ev('themeVars({color:"#ea580c", style:"ambient", intensity:60, font:"modern"}, false)');
  check(Object.keys(vars).length > 10 && vars['--accent'], `themeVars() menghasilkan ${Object.keys(vars).length} variabel CSS`);

  // migrate: an old document gets the new defaults without losing data
  const migrated = ev(`(() => {
    const old = { v: 1, tx: [], shifts: [], catalog: { store: [], service: [] }, staff: [], biz: { store: 'X', service: 'Y' } };
    const keep = S; S = old; migrate(old); S = keep;
    return { brand: !!old.brand, ingredients: !!old.ingredients, night: !!old.night };
  })()`);
  check(migrated.brand && migrated.ingredients && migrated.night, 'migrate() mengisi brand, bahan baku, jadwal tema');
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
