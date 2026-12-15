/* ====================================================================
   Universal Cashier — frontend
   12-shell.js
   render(): sidebar, topbar, page router
   ==================================================================== */

/* =====================================================================
   RENDER
   ===================================================================== */
const NAV = {
  cashier_store: [['pos', 'Kasir', 'pos'], ['history', 'Riwayat', 'history'], ['stock', 'Stok', 'box'], ['close', 'Tutup Shift', 'lock']],
  cashier_service: [['floor', 'Lantai Stasiun', 'floor'], ['pos', 'Kasir Snack', 'pos'], ['history', 'Riwayat', 'history'], ['stock', 'Stok', 'box'], ['close', 'Tutup Shift', 'lock']],
  owner: [['dash', 'Dashboard', 'dash'], ['reports', 'Laporan', 'report'], ['products', 'Produk & Harga', 'tag'], ['ingr', 'Bahan Baku', 'flask'], ['ostock', 'Stok & Opname', 'box'], ['approvals', 'Persetujuan', 'check'], ['staff', 'Staf', 'users'], ['logs', 'Log Aktivitas', 'log'], ['settings', 'Pengaturan', 'gear']],
};
const TITLES = { pos: 'Kasir', floor: 'Lantai Stasiun', history: 'Riwayat Transaksi', stock: 'Stok Barang', close: 'Tutup Shift', dash: 'Dashboard', reports: 'Laporan', products: 'Produk & Harga', ingr: 'Bahan Baku & Resep', ostock: 'Stok & Opname', approvals: 'Persetujuan Void / Refund', staff: 'Staf & Akses', logs: 'Log Aktivitas', settings: 'Pengaturan' };
const navList = () => isOwner() ? NAV.owner.filter((n) => n[0] !== 'ingr' || S.pkg === 'store') : NAV['cashier_' + S.pkg];

function render() {
  if (IS_DISPLAY) { renderDisplay(); return; }
  applyTheme();
  if (PUB && PUB.setup === false) { renderSetup(); return; }
  if (S.session && !hasToken()) S.session = null;          // signed out elsewhere / token gone
  if (!S.session) { renderLogin(); return; }
  if (!enabledPkgs().length) {                             // setup step 2 not done yet
    if (S.session.role === 'owner') { renderPackagePick(); return; }
    S.session = null; save(); renderLogin(); return;
  }
  if (S.session.role === 'owner') fixPkg();
  if (S.session.role === 'cashier' && !activeShift()) { S.session = null; save(); renderLogin(); return; }
  if (S.session.role === 'cashier' && activeShift().pkg !== S.pkg) { S.pkg = activeShift().pkg; save(); }
  const list = navList();
  if (!UI.page || !list.find((n) => n[0] === UI.page)) UI.page = list[0][0];
  const pend = S.requests.filter((r) => r.status === 'pending' && r.pkg === S.pkg).length;
  const u = S.session;
  $('root').innerHTML = `<div class="app">
    <aside class="side">
      <div class="brand">${logoHTML()}<div><b>${esc(bizName())}</b><span class="small muted">${S.pkg === 'store' ? 'Store Package' : 'Service Package'}</span></div></div>
      ${list.map(([k, label, icon]) => `<button class="nav ${UI.page === k ? 'on' : ''}" onclick="go('${k}')">${ic(icon)}<span>${label}</span>${k === 'approvals' && pend ? `<span class="badge warn">${pend}</span>` : ''}</button>`).join('')}
      <div class="foot muted">${u.role === 'owner' ? 'Masuk sebagai <b>Owner</b>' : `Shift <b>${esc(u.name)}</b> sejak ${hm(activeShift()?.openAt)}`}<br><span class="faint">Universal Cashier v${APP_VERSION}</span></div>
    </aside>
    <main class="main">
      <header class="top">
        <h1 id="ptitle">${TITLES[UI.page]}</h1>
        ${u.role === 'owner' && enabledPkgs().length > 1
          ? `<button class="badge" style="cursor:pointer;border:0" onclick="switchPkg()" title="Ganti ke ${S.pkg === 'store' ? 'Service' : 'Store'} Package">${S.pkg === 'store' ? 'Store' : 'Service'} ⇄</button>`
          : `<span class="badge">${S.pkg === 'store' ? 'Store' : 'Service'}</span>`}
        <div class="grow"></div>
        <button id="sync" class="sync" onclick="toggleOnline()" title="Status sinkron ke server · klik untuk mode offline manual / sinkron sekarang"></button>
        <span class="clock" id="clock"></span>
        ${u.role === 'cashier' ? `<button class="btn ghost icon" onclick="openDisplay()" title="Buka layar pelanggan (layar kedua)" aria-label="Layar pelanggan">${ic('screen')}</button>` : ''}
        <button class="btn ghost icon" onclick="toggleTheme()" title="Ganti tema" aria-label="Ganti tema">${ic(currentTheme() === 'dark' ? 'sun' : 'moon')}</button>
        <div class="user"><div class="avatar">${esc((u.role === 'owner' ? 'OW' : u.name.slice(0, 2)).toUpperCase())}</div><div class="who small"><b>${esc(u.role === 'owner' ? 'Owner' : u.name)}</b><br><span class="muted">${u.role === 'owner' ? 'Super Admin' : 'Kasir'}</span></div>
          <button class="btn sm" onclick="${u.role === 'owner' ? 'logout()' : 'lockScreen()'}" title="${u.role === 'owner' ? 'Keluar' : 'Kunci layar (shift tetap berjalan)'}">${ic(u.role === 'owner' ? 'out' : 'lock', 15)}${u.role === 'owner' ? 'Keluar' : 'Kunci'}</button></div>
      </header>
      <section class="content" id="page"></section>
    </main></div>`;
  paintSync(); paintClock(); renderPage();
}
function go(p) { UI.page = p; if (p === 'settings') UI.bd = null; render(); window.scrollTo(0, 0); }
function renderPage() {
  const el = $('page'); if (!el) return;
  const fn = { pos: posPage, floor: floorPage, history: historyPage, stock: stockPage, close: closePage, dash: dashPage, reports: reportsPage, products: productsPage, ingr: ingredientsPage, ostock: ownerStockPage, approvals: approvalsPage, staff: staffPage, logs: logsPage, settings: settingsPage }[UI.page];
  el.innerHTML = fn ? fn() : '';
  if (UI.page === 'settings') paintBrandDraft();
  if (UI.page === 'pos') setTimeout(() => $('scan')?.focus(), 0);
}
function paintClock() { const c = $('clock'); if (c) { const d = new Date(); c.textContent = d.toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short' }) + ' · ' + hm(d) + ':' + pad(d.getSeconds()); } }

/* Owner only: hop between the two packages without signing out. */
function switchPkg() {
  const en = enabledPkgs(); if (en.length < 2 || !isOwner()) return;
  S.pkg = S.pkg === 'store' ? 'service' : 'store';
  UI.cart = []; UI.cat = 'Semua'; UI.prodQ = ''; UI.bd = null;
  save(); render();
  toast(`${PKG_LABEL[S.pkg]} · ${bizName()}`);
}
