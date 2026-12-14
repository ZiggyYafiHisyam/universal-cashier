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
      <div class="row between small muted"><span>Mockup frontend — data disimpan di browser ini.</span><button class="btn ghost sm" onclick="toggleTheme()">${ic(currentTheme() === 'dark' ? 'sun' : 'moon', 15)} Tema</button></div>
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
          <p class="muted small">Pilih kasir, masukkan PIN, lalu hitung kas awal di laci.</p>
          <div class="grid g2">
            <div class="field"><label class="lbl" for="who">Kasir</label><select class="in" id="who">${staff.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('')}</select></div>
            <div class="field"><label class="lbl" for="pin">PIN</label><input class="in" id="pin" type="password" inputmode="numeric" maxlength="6"></div>
          </div>
          <div class="row between"><label class="lbl" style="margin:0">Kas awal per pecahan</label><button class="btn ghost sm" onclick="fillDemoCash()">Isi contoh</button></div>
          <div class="denoms mt" id="denoms">${denomInputs('o', 'updOpen()')}</div>
          <div class="row between mt"><span class="muted">Total kas awal</span><b class="money" id="openTotal" style="font-size:18px">Rp 0</b></div>
          <button class="btn primary block lg mt" onclick="openShift()">Buka Shift</button>
        </div>`) : `
        <div class="card">
          <h2>Masuk Owner</h2>
          <p class="muted small">Akses penuh: laporan, harga, stok, staf, persetujuan void, verifikasi kas.</p>
          <div class="field"><label class="lbl" for="opass">Password</label><input class="in" id="opass" type="password" autofocus onkeydown="if(event.key==='Enter')ownerLogin()"></div>
          <button class="btn primary block lg" onclick="ownerLogin()">Masuk</button>
        </div>`}
      <div class="note mt small">Demo: PIN Zeke <b>1611</b> · Halip <b>6969</b> · Hilmi <b>6767</b> · Owner <b>Owner123</b></div>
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
function fillDemoCash() { const m = { 50000: 2, 20000: 5, 10000: 5, 5000: 4, 2000: 5, 1000: 10 }; DENOMS.forEach((d) => { $('o' + d).value = m[d] || ''; }); updOpen(); }
/* ---------------- authentication ----------------
   The server checks the PIN / password and hands back a token
   (POST /api/auth/cashier | /api/auth/owner), and when it cannot, the
   check falls back to the local copy of S.staff / S.ownerPass.

   Only an explicit 401 counts as "wrong credential". Anything else — the
   network is down, the API answers 404 or 500, a proxy returns 502, or
   API_BASE points somewhere wrong — falls back to the local check. A
   cashier must never be locked out of the till because the API is broken;
   that is the whole reason this app keeps its own copy of the data. */
const authLocallyInstead = (e, where) => {
  if (e instanceof ApiError && e.status === 401) return false;   // genuinely wrong
  console.warn(`[uc] ${where}: server tidak bisa memverifikasi, memakai data lokal`, e);
  return true;
};

async function authCashier(staffId, pin) {
  const localCheck = () => {
    const st = S.staff.find((x) => x.id === staffId && x.active);
    return st && st.pin === pin ? { id: st.id, name: st.name } : null;
  };
  try {
    const res = await api.loginCashier(staffId, pin);
    token.set(res.token);
    return res.staff;                                  // { id, name }
  } catch (e) {
    return authLocallyInstead(e, 'login kasir') ? localCheck() : null;
  }
}

async function authOwner(password) {
  try {
    const res = await api.loginOwner(password);
    token.set(res.token);
    return true;
  } catch (e) {
    return authLocallyInstead(e, 'login owner') ? password === S.ownerPass : false;
  }
}

/* onclick handlers cannot await, so an unexpected throw would otherwise
   surface as a dead button. Report it instead. */
function loginFailed(e) {
  console.error('[uc] login gagal', e);
  toast('Tidak bisa masuk: ' + (e && e.message || e), 'danger');
}

async function openShift() {
  try { await doOpenShift(); } catch (e) { loginFailed(e); }
}
async function doOpenShift() {
  const staffId = $('who').value;
  const ok = await authCashier(staffId, $('pin').value);
  if (!ok) { toast('PIN salah', 'danger'); return; }
  const { total, map } = readDenoms('o');
  if (!total) { toast('Isi kas awal dulu (boleh Rp 0 jika laci kosong — isi 0 lalu konfirmasi)', 'warn'); if (!confirm('Kas awal Rp 0. Lanjutkan?')) return; }
  const sh = { id: uid('sh'), pkg: S.pkg, cashier: ok.name, openAt: Date.now(), openCash: total, denomsOpen: map, closeAt: null };
  S.shifts.push(sh); S.session = { role: 'cashier', name: ok.name, staffId: ok.id, shiftId: sh.id };
  log('Buka shift', `Kas awal ${rp(total)}`, ok.name); queue('shift', sh.id); save();
  UI.page = null; render(); toast(`Shift dibuka · kas awal ${rp(total)}`, 'ok');
}
async function resumeShift() {
  try { await doResumeShift(); } catch (e) { loginFailed(e); }
}
async function doResumeShift() {
  const sh = activeShift(); const st = S.staff.find((s) => s.name === sh.cashier);
  const ok = st && await authCashier(st.id, $('pin').value);
  if (!ok) { toast('PIN salah', 'danger'); return; }
  S.session = { role: 'cashier', name: ok.name, staffId: ok.id, shiftId: sh.id }; save(); UI.page = null; render();
}
async function ownerLogin() {
  try { await doOwnerLogin(); } catch (e) { loginFailed(e); }
}
async function doOwnerLogin() {
  if (!await authOwner($('opass').value)) { toast('Password salah', 'danger'); return; }
  S.session = { role: 'owner', name: 'Owner' }; log('Masuk owner', '', 'Owner'); save(); UI.page = null; render();
}
function lockScreen() { S.session = null; save(); loginTab = 'cashier'; closeModal(); render(); }
function logout() { S.session = null; token.set(''); api.logout().catch(() => {}); save(); loginTab = 'owner'; closeModal(); render(); }

