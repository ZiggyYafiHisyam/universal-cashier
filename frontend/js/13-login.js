/* ====================================================================
   Universal Cashier — frontend
   13-login.js
   Login, PIN, open shift, lock screen
   ==================================================================== */

/* =====================================================================
   LOGIN / SHIFT OPEN
   ===================================================================== */
let loginTab = 'cashier';
function renderLogin() {
  const sh = activeShift();
  const staff = S.staff.filter((s) => s.active);
  // an open shift belongs to one package: the cashier side is locked to it
  const lockPkg = !!sh && loginTab === 'cashier';
  if (lockPkg && S.pkg !== sh.pkg) S.pkg = sh.pkg;
  applyTheme();
  $('root').innerHTML = `<div class="login">
    <div class="hero">
      <div class="row">${logoHTML()}<div><b>${esc(bizName())}</b><div class="small muted">Universal Cashier · ${S.pkg === 'store' ? 'Store Package' : 'Service Package'}</div></div></div>
      <div>
        <h1 class="fill-text" style="font-size:30px;line-height:1.15;max-width:440px">Satu kasir untuk toko, kafe, rental PS, dan biliar.</h1>
        <p class="muted" style="max-width:440px">Buka shift dengan kas awal, layani pelanggan, lalu tutup shift dengan hitung uang per pecahan. Selisih kasir langsung terlihat oleh Owner.</p>
        <div class="grid g2 mt2" style="max-width:480px">
          <div class="pkgcard"><b>Store Package</b><div class="small muted">Kafe, FnB, minimarket. Scan barcode, varian minuman, tahan & pisah bill, stok otomatis.</div></div>
          <div class="pkgcard"><b>Service Package</b><div class="small muted">Rental PS & biliar. Timer paket/open billing, tab snack, perpanjang & pindah stasiun.</div></div>
        </div>
      </div>
      <div class="row between small muted"><span>${isOnline() ? 'Tersambung ke server · data aman tersimpan' : 'Offline · kasir yang sudah pernah masuk di perangkat ini tetap bisa lanjut'}</span><button class="btn ghost sm" onclick="toggleTheme()">${ic(currentTheme() === 'dark' ? 'sun' : 'moon', 15)} Tema</button></div>
    </div>
    <div class="pane"><div class="box">
      <label class="lbl">Paket</label>
      <div class="pkgpick" role="radiogroup" aria-label="Paket">${[['store', 'Store', 'Kafe, FnB, minimarket'], ['service', 'Service', 'Rental PS & biliar']].map(([k, n, d]) => `<button role="radio" aria-checked="${S.pkg === k}" class="pkgopt ${S.pkg === k ? 'on' : ''}" ${lockPkg && S.pkg !== k ? 'disabled' : ''} onclick="pickPkg('${k}')"><b>${ic(k === 'store' ? 'pos' : 'floor', 16)}${n} Package</b><span class="small muted">${d}</span></button>`).join('')}</div>
      ${lockPkg ? `<div class="note small mb" style="margin-top:-8px">Shift ${esc(sh.cashier)} masih terbuka di paket ini. Tutup shift dulu untuk ganti paket.</div>` : ''}
      <div class="seg mb" role="tablist"><button class="${loginTab === 'cashier' ? 'on' : ''}" onclick="loginTab='cashier';renderLogin()">Kasir</button><button class="${loginTab === 'owner' ? 'on' : ''}" onclick="loginTab='owner';renderLogin()">Owner</button></div>
      ${loginTab === 'cashier' ? (sh ? `
        <div class="card">
          <h2>Lanjutkan shift</h2>
          <p class="muted small">Shift <b>${esc(sh.cashier)}</b> masih terbuka sejak ${hm(sh.openAt)} (${dshort(sh.openAt)}). Hanya kasir ini yang bisa melanjutkan, atau tutup shift dulu.</p>
          <div class="field"><label class="lbl" for="pin">PIN ${esc(sh.cashier)}</label><input class="in" id="pin" type="password" inputmode="numeric" maxlength="6" autofocus onkeydown="if(event.key==='Enter')resumeShift()"></div>
          <button class="btn primary block lg" onclick="resumeShift()">Lanjutkan Shift</button>
        </div>` : `
        <div class="card">
          <h2>Buka shift</h2>
          ${staff.length ? `<p class="muted small">Pilih kasir, masukkan PIN, lalu hitung kas awal di laci.</p>` : `<div class="note small">Belum ada kasir aktif. Owner: masuk lewat tab <b>Owner</b>, lalu tambah kasir di menu <b>Staf</b>.</div>`}
          <div class="grid g2">
            <div class="field"><label class="lbl" for="who">Kasir</label><select class="in" id="who">${staff.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
            <div class="field"><label class="lbl" for="pin">PIN</label><input class="in" id="pin" type="password" inputmode="numeric" maxlength="6"></div>
          </div>
          <div class="row between"><label class="lbl" style="margin:0">Kas awal per pecahan</label></div>
          <div class="denoms mt" id="denoms">${denomInputs('o', 'updOpen()')}</div>
          <div class="row between mt"><span class="muted">Total kas awal</span><b class="money" id="openTotal" style="font-size:18px">Rp 0</b></div>
          <button class="btn primary block lg mt" onclick="openShift()" ${staff.length ? '' : 'disabled'}>Buka Shift</button>
        </div>`) : `
        <div class="card">
          <h2>Masuk Owner</h2>
          <p class="muted small">Akses penuh: laporan, harga, stok, staf, persetujuan void, verifikasi kas.</p>
          <div class="field"><label class="lbl" for="opass">Password</label><input class="in" id="opass" type="password" autofocus onkeydown="if(event.key==='Enter')ownerLogin()"></div>
          <button class="btn primary block lg" onclick="ownerLogin()">Masuk</button>
        </div>`}
    </div></div></div>`;
  const f = document.querySelector('[autofocus]'); if (f) f.focus();
}
function denomInputs(prefix, onch) {
  return DENOMS.map((d) => `<div class="denom"><span class="money">${rp(d)}</span><input class="in" id="${prefix}${d}" type="number" min="0" inputmode="numeric" placeholder="0" oninput="${onch}" aria-label="Jumlah ${rp(d)}"><span class="r" id="${prefix}${d}t">—</span></div>`).join('');
}
function readDenoms(prefix) {
  let total = 0; const map = {};
  DENOMS.forEach((d) => { const q = num($(prefix + d)?.value); map[d] = q; total += q * d; const t = $(prefix + d + 't'); if (t) t.textContent = q ? rp(q * d) : '—'; });
  return { total, map };
}
function updOpen() { $('openTotal').textContent = rp(readDenoms('o').total); }
/* ---------------- authentication ----------------
   The server checks the PIN / password and hands back a token
   (POST /api/auth/cashier | /api/auth/owner). Secrets never live in the
   app's data any more.

   Offline: a till must keep working when the internet drops mid-shift.
   So after a cashier signs in ONLINE on this device, the device keeps
   their token plus a salted PBKDF2 hash of the PIN (never the PIN).
   While that token is still valid (TOKEN_TTL_HOURS), the same cashier
   can unlock this device offline; everything they do syncs with that
   token once the connection is back. Nobody else can sign in offline,
   and the owner always needs a connection. */
const CT_KEY = 'uc_cashier_tokens';
const ctRead = () => { try { return JSON.parse(localStorage.getItem(CT_KEY) || '{}'); } catch (e) { return {}; } };
const ctWrite = (m) => { try { localStorage.setItem(CT_KEY, JSON.stringify(m)); } catch (e) {} };
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/=+$/, '');
async function pinHash(pin, salt) {
  if (!window.crypto || !crypto.subtle) return null;     // needs HTTPS (or localhost)
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(pin)), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode(salt), iterations: 150000 }, key, 256);
  return b64u(bits);
}
const tokenExp = (t) => { try { return JSON.parse(atob(t.split('.')[0].replace(/-/g, '+').replace(/_/g, '/'))).exp || 0; } catch (e) { return 0; } };

async function rememberCashier(staffId, pin, tok) {
  const m = ctRead();
  for (const [k, v] of Object.entries(m)) if (!v || v.exp < Date.now()) delete m[k];
  const salt = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const hash = await pinHash(pin, salt).catch(() => null);
  if (hash) m[staffId] = { token: tok, exp: tokenExp(tok), salt, hash, db: SY.dbId };
  ctWrite(m);
}
async function offlineCashier(staffId, pin) {
  const e = ctRead()[staffId];
  if (!e || e.exp < Date.now() || e.db !== SY.dbId) return null;
  const h = await pinHash(pin, e.salt).catch(() => null);
  if (!h || h !== e.hash) return null;
  const st = S.staff.find((x) => x.id === staffId);
  token.set(e.token);
  return st ? { id: st.id, name: st.name, offline: true } : null;
}
function forgetCashierTokens() { try { localStorage.removeItem(CT_KEY); } catch (e) {} }

/* returns { id, name } or null (wrong PIN); throws a readable Error when
   the answer is "cannot tell" (offline without a remembered login, locked) */
async function authCashier(staffId, pin) {
  try {
    const res = await api.loginCashier(staffId, pin);
    token.set(res.token);
    netDown = false;
    await rememberCashier(res.staff.id, pin, res.token);
    return res.staff;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return null;
    if (e instanceof ApiError) throw new Error(e.message);
    if (e instanceof ApiOffline) {
      netDown = true;
      const ok = await offlineCashier(staffId, pin);
      if (ok) { toast('Masuk offline — data dikirim saat koneksi kembali', 'warn'); return ok; }
      throw new Error('Tidak ada koneksi ke server. Kasir yang belum pernah masuk di perangkat ini perlu koneksi.');
    }
    throw e;
  }
}

async function authOwner(password) {
  try {
    const res = await api.loginOwner(password);
    token.set(res.token);
    netDown = false;
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) return false;
    if (e instanceof ApiError) throw new Error(e.message);
    if (e instanceof ApiOffline) { netDown = true; throw new Error('Masuk sebagai Owner butuh koneksi ke server.'); }
    throw e;
  }
}

/* onclick handlers cannot await, so an unexpected throw would otherwise
   surface as a dead button. Report it instead. */
function loginFailed(e) {
  console.warn('[uc] login gagal', e);
  toast((e && e.message) || String(e), 'danger');
}
/* keep a double tap from sending two logins */
let authBusy = false;
async function busy(fn) {
  if (authBusy) return;
  authBusy = true;
  document.querySelectorAll('.login .btn.primary').forEach((b) => { b.disabled = true; });
  try { await fn(); } catch (e) { loginFailed(e); }
  finally { authBusy = false; document.querySelectorAll('.login .btn.primary').forEach((b) => { b.disabled = false; }); }
}

function openShift() { return busy(doOpenShift); }
async function doOpenShift() {
  const staffId = $('who') && $('who').value;
  if (!staffId) { toast('Belum ada kasir. Owner perlu menambahkan kasir dulu.', 'warn'); return; }
  if (!/^\d{4,6}$/.test($('pin').value)) { toast('PIN 4–6 angka', 'warn'); return; }
  const { total, map } = readDenoms('o');
  if (!total && !confirm('Kas awal Rp 0. Lanjutkan?')) return;
  const ok = await authCashier(staffId, $('pin').value);
  if (!ok) { toast('PIN salah', 'danger'); $('pin').value = ''; $('pin').focus(); return; }
  if (!ok.offline) { await pullNow(); }
  if (activeShift()) { toast(`Shift ${activeShift().cashier} masih terbuka di perangkat lain. Lanjutkan atau tutup shift itu dulu.`, 'warn'); render(); return; }
  const sh = { id: uid('sh'), pkg: S.pkg, cashier: ok.name, openAt: Date.now(), openCash: total, denomsOpen: map, closeAt: null };
  S.shifts.push(sh); S.session = { role: 'cashier', name: ok.name, staffId: ok.id, shiftId: sh.id };
  log('Buka shift', `Kas awal ${rp(total)}`, ok.name); queue('shift', sh.id); save();
  UI.page = null; render(); toast(`Shift dibuka · kas awal ${rp(total)}`, 'ok');
  afterLogin();
}
function resumeShift() { return busy(doResumeShift); }
async function doResumeShift() {
  const sh = activeShift(); const st = S.staff.find((s) => s.name === sh.cashier);
  if (!st) { toast(`Kasir ${sh.cashier} tidak ditemukan/nonaktif. Owner bisa menutup shift ini.`, 'warn'); return; }
  const ok = await authCashier(st.id, $('pin').value);
  if (!ok) { toast('PIN salah', 'danger'); $('pin').value = ''; $('pin').focus(); return; }
  S.session = { role: 'cashier', name: ok.name, staffId: ok.id, shiftId: sh.id }; save(); UI.page = null; render();
  if (!ok.offline) afterLogin().then(() => refreshView());
}
function ownerLogin() { return busy(doOwnerLogin); }
async function doOwnerLogin() {
  if (!$('opass').value) { toast('Isi password', 'warn'); return; }
  if (!await authOwner($('opass').value)) { toast('Password salah', 'danger'); $('opass').value = ''; $('opass').focus(); return; }
  S.session = { role: 'owner', name: 'Owner' }; save();
  await afterLogin();
  UI.page = null; render();
}
/* Cashier: lock the screen, the shift (and its token) stays. */
function lockScreen() { S.session = null; save(); loginTab = 'cashier'; closeModal(); render(); }
/* Owner: send what is waiting, then end the session on this device. */
async function logout() {
  closeModal();
  if (canSync()) { try { await pushNow(); await api.logout(); } catch (e) {} }
  S.session = null; token.set(''); save(); loginTab = 'owner'; render();
}

/* =====================================================================
   FIRST RUN — create the owner (POST /api/setup)
   ===================================================================== */
function renderSetup() {
  applyTheme();
  const needsCode = PUB && PUB.needsCode;
  $('root').innerHTML = `<div class="login">
    <div class="hero">
      <div class="row"><div class="logo">U</div><div><b>Universal Cashier</b><div class="small muted">Setup pertama</div></div></div>
      <div>
        <h1 class="fill-text" style="font-size:30px;line-height:1.15;max-width:440px">Selamat datang. Siapkan toko Anda.</h1>
        <p class="muted" style="max-width:440px">Buat password Owner dan beri nama usaha. Setelah ini, tambah produk, kasir, dan stasiun dari menu Owner. Semua data tersimpan di server.</p>
        <ol class="small muted" style="max-width:440px;line-height:1.8;padding-left:18px">
          <li>Buat akun Owner (langkah ini)</li><li>Tambah produk & harga</li><li>Tambah kasir + PIN di menu Staf</li><li>Atur brand, logo & gambar QRIS di Pengaturan</li>
        </ol>
      </div>
      <div class="small muted">Universal Cashier v${APP_VERSION}</div>
    </div>
    <div class="pane"><div class="box"><div class="card">
      <h2>Buat akun Owner</h2>
      ${needsCode ? `<div class="field"><label class="lbl" for="su-code">Kode setup</label><input class="in" id="su-code" autocomplete="one-time-code" placeholder="Dari environment SETUP_CODE"><div class="small muted" style="margin-top:4px">Kode yang diisi saat deploy, supaya orang lain tidak bisa mengambil alih toko baru ini.</div></div>` : ''}
      <div class="field"><label class="lbl" for="su-store">Nama usaha — Store Package</label><input class="in" id="su-store" placeholder="mis. Kopi Senja" maxlength="80"></div>
      <div class="field"><label class="lbl" for="su-service">Nama usaha — Service Package</label><input class="in" id="su-service" placeholder="mis. Arena PS Senja (boleh dikosongkan)" maxlength="80"></div>
      <div class="field"><label class="lbl" for="su-p1">Password Owner</label><input class="in" id="su-p1" type="password" autocomplete="new-password" placeholder="Minimal 8 karakter"></div>
      <div class="field"><label class="lbl" for="su-p2">Ulangi password</label><input class="in" id="su-p2" type="password" autocomplete="new-password" onkeydown="if(event.key==='Enter')doSetupClick()"></div>
      <button class="btn primary block lg" onclick="doSetupClick()">Buat & masuk</button>
      <p class="small muted mt">Simpan password ini baik-baik. Password bisa diganti nanti dari menu Staf.</p>
    </div></div></div></div>`;
  const f = $(needsCode ? 'su-code' : 'su-store'); if (f) f.focus();
}
function doSetupClick() { return busy(doSetup); }
async function doSetup() {
  const p1 = $('su-p1').value, p2 = $('su-p2').value;
  if (p1.length < 8) { toast('Password minimal 8 karakter', 'warn'); return; }
  if (p1 !== p2) { toast('Ulangan password tidak sama', 'warn'); return; }
  const store = $('su-store').value.trim();
  if (!store) { toast('Isi nama usaha', 'warn'); return; }
  let res;
  try {
    res = await api.setup({ code: $('su-code') ? $('su-code').value.trim() : undefined, password: p1, biz: { store, service: $('su-service').value.trim() || store } });
  } catch (e) {
    if (e instanceof ApiOffline) throw new Error('Tidak ada koneksi ke server');
    if (e instanceof ApiError && e.status === 409) { toast(e.message, 'warn'); setTimeout(() => location.reload(), 900); return; }
    throw new Error(e.message);
  }
  token.set(res.token);
  PUB = { ...PUB, setup: true };
  SY = freshSync(PUB.dbId);
  S.session = { role: 'owner', name: 'Owner' };
  await pullNow();
  save();
  UI.page = 'dash';
  render();
  toast('Toko siap. Mulai dengan menambah produk dan kasir.', 'ok');
}

