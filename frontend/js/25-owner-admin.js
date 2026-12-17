/* ====================================================================
   Universal Cashier — frontend
   25-owner-admin.js
   Owner: approvals, staff, activity log, settings, brand
   ==================================================================== */

/* =====================================================================
   OWNER — APPROVALS, STAFF, LOGS, SETTINGS
   ===================================================================== */
function approvalsPage() {
  const reqs = S.requests.filter((r) => r.pkg === S.pkg).slice().reverse();
  const pend = reqs.filter((r) => r.status === 'pending'), done = reqs.filter((r) => r.status !== 'pending').slice(0, 20);
  const card = (r) => { const t = S.tx.find((x) => x.id === r.txId);
    // the sale can be older than the history kept on this device (HISTORY_DAYS)
    if (!t) return `<div class="card"><span class="badge">${esc(r.type)}</span> <span class="small muted">Transaksi ${esc(r.txId)} tidak ada di riwayat perangkat ini · ${esc(r.by)}, ${dfull(r.at)} · ${r.status === 'pending' ? 'menunggu' : r.status === 'approved' ? 'disetujui' : 'ditolak'}</span></div>`;
    return `<div class="card"><div class="row between"><div><span class="badge ${r.type === 'Refund' ? 'info' : 'warn'}">${r.type}</span> <b class="num">${t.code}</b></div><b class="money" style="font-size:18px">${rp(t.total)}</b></div>
    <div class="small muted mt">${esc(t.lines.map((l) => (l.qty > 1 ? l.qty + '× ' : '') + l.name).join(', '))}</div>
    <div class="note mt small">“${esc(r.reason)}”<br><span class="muted">— ${esc(r.by)}, ${dfull(r.at)} · transaksi ${hm(t.at)} · ${t.method === 'cash' ? 'Tunai' : 'QRIS'}</span></div>
    ${r.status === 'pending' ? `<div class="row mt" style="justify-content:flex-end"><button class="btn" onclick="showReceipt('${t.id}')">Lihat struk</button><button class="btn danger" onclick="decide('${r.id}',false)">Tolak</button><button class="btn primary" onclick="decide('${r.id}',true)">Setujui</button></div>` : `<div class="small mt">${r.status === 'approved' ? '<span class="badge ok">Disetujui</span>' : '<span class="badge danger">Ditolak</span>'} <span class="muted">${dfull(r.decidedAt)}</span></div>`}</div>`; };
  return `<h2 class="mb">Menunggu (${pend.length})</h2><div class="grid g2">${pend.length ? pend.map(card).join('') : '<div class="card empty" style="grid-column:1/-1">Tidak ada permintaan.</div>'}</div>
    <h2 class="mt2 mb">Riwayat keputusan</h2><div class="grid g2">${done.length ? done.map(card).join('') : '<div class="card empty" style="grid-column:1/-1">Belum ada.</div>'}</div>`;
}
function decide(id, ok) {
  const r = S.requests.find((x) => x.id === id); const t = r && S.tx.find((x) => x.id === r.txId);
  if (!t) { toast('Transaksi tidak ditemukan di perangkat ini', 'warn'); return; }
  if (ok && !confirm(`Setujui ${r.type.toLowerCase()} ${t.code} senilai ${rp(t.total)}? Stok item dikembalikan.`)) return;
  r.status = ok ? 'approved' : 'rejected'; r.decidedAt = Date.now();
  if (ok) { t.status = 'voided'; moveStock(t.moves || needsOf(t.lines), 1); }
  else t.status = 'paid';
  log(ok ? `${r.type} disetujui` : `${r.type} ditolak`, `${t.code} · ${rp(t.total)} (diajukan ${r.by})`); queue('request', t.id); save(); render(); toast(ok ? 'Disetujui · stok dikembalikan' : 'Ditolak', ok ? 'ok' : '');
}
/* Staff and the owner password are server-side: PINs are hashed there
   and never come back. These screens talk to /api/staff and
   /api/settings/password directly, then pull the result. */
const needServer = () => { if (canSync()) return true; toast('Butuh koneksi ke server', 'warn'); return false; };
/* Each package is its own business: the list shows the cashiers of the
   package the owner is looking at. A cashier can work in both. */
const pkgShort = (p) => (p === 'store' ? 'Store' : 'Service');
function staffPage() {
  const two = enabledPkgs().length > 1;
  const list = staffIn(S.pkg);
  const since = Date.now() - 30 * 86400000;
  return `<div class="grid g2" style="align-items:start">
    <div class="card flush"><div class="card-h" style="padding:16px 16px 0"><div><h2>Kasir · ${esc(bizName())}</h2>${two ? `<p class="small muted" style="margin:2px 0 0">Hanya kasir ${PKG_LABEL[S.pkg]}. Ganti paket di bar atas untuk melihat kasir ${pkgShort(S.pkg === 'store' ? 'service' : 'store')}.</p>` : ''}</div><button class="btn sm primary" onclick="editStaff()">+ Kasir</button></div>
      <table class="t"><thead><tr><th>Nama</th><th>PIN</th><th>Status</th><th class="r">Transaksi 30 hr</th><th></th></tr></thead><tbody>
      ${list.length ? list.map((s) => `<tr><td><b>${esc(s.name)}</b>${two && staffPkgsOf(s).length > 1 ? ' <span class="badge">Store + Service</span>' : ''}</td><td class="num muted">••••</td><td>${s.active ? '<span class="badge ok">Aktif</span>' : '<span class="badge">Nonaktif</span>'}</td><td class="r num">${S.tx.filter((t) => t.cashier === s.name && t.pkg === S.pkg && t.at > since).length}</td><td class="r"><button class="btn sm" onclick="editStaff('${s.id}')">Ubah</button></td></tr>`).join('') : `<tr><td colspan="5"><div class="empty">Belum ada kasir di ${PKG_LABEL[S.pkg]}. Klik <b>+ Kasir</b>.</div></td></tr>`}
      </tbody></table>
      <p class="small muted" style="padding:0 16px 12px">PIN disimpan terenkripsi di server. Lupa PIN? Ubah kasirnya dan isi PIN baru — perangkat yang memakai PIN lama otomatis keluar.</p></div>
    <div class="card">
      <h2>Akun Owner</h2>
      <div class="field mt"><label class="lbl" for="pw-email">Email login</label><input class="in" id="pw-email" type="email" autocomplete="username" value="${esc(rememberedEmail())}"></div>
      <div class="field"><label class="lbl" for="pw-new">Password baru <span class="muted">(kosongkan jika tidak diganti)</span></label><input class="in" id="pw-new" type="password" autocomplete="new-password" placeholder="Minimal 8 karakter"></div>
      <div class="field"><label class="lbl" for="pw-new2">Ulangi password baru</label><input class="in" id="pw-new2" type="password" autocomplete="new-password"></div>
      <div class="field"><label class="lbl" for="pw-cur">Password sekarang <span class="muted">(wajib untuk menyimpan)</span></label><input class="in" id="pw-cur" type="password" autocomplete="current-password"></div>
      <button class="btn" onclick="changeOwnerPassword()">Simpan akun</button>
      <p class="small muted mt">Ganti password membuat perangkat lain yang masuk sebagai Owner otomatis keluar.</p>
    </div></div>`;
}
async function changeOwnerPassword() {
  const cur = $('pw-cur').value, p1 = $('pw-new').value, p2 = $('pw-new2').value, email = $('pw-email').value.trim().toLowerCase();
  if (!cur) { toast('Isi password sekarang', 'warn'); $('pw-cur').focus(); return; }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { toast('Email tidak valid', 'warn'); return; }
  if (p1 && p1.length < 8) { toast('Password baru minimal 8 karakter', 'warn'); return; }
  if (p1 !== p2) { toast('Ulangan password tidak sama', 'warn'); return; }
  if (!needServer()) return;
  try {
    const res = await api.changeOwner({ current: cur, email, ...(p1 ? { password: p1 } : {}) });
    token.set(res.token);
    rememberEmail(res.email);
    ['pw-cur', 'pw-new', 'pw-new2'].forEach((k) => { $(k).value = ''; });
    toast('Akun owner disimpan', 'ok');
    pullNow();
  } catch (e) { toast(e.message, 'danger'); }
}
function editStaff(id) {
  const s = id ? S.staff.find((x) => x.id === id) : { name: '', active: true, pkgs: [S.pkg] };
  if (!s) return;
  const mine = staffPkgsOf(s);
  // only packages the business uses are offered; with one package there is nothing to choose
  const pick = enabledPkgs().length > 1 ? `<div class="field"><span class="lbl">Bekerja di</span><div class="row wrap" style="gap:14px">${enabledPkgs().map((p) => `<label class="row small"><input type="checkbox" class="sf-pkg" value="${p}" ${mine.includes(p) ? 'checked' : ''}> ${esc(S.biz[p])} <span class="muted">(${pkgShort(p)})</span></label>`).join('')}</div><p class="small muted" style="margin:4px 0 0">Kasir hanya muncul dan bisa buka shift di paket yang dicentang.</p></div>` : '';
  modal(id ? 'Ubah kasir' : 'Kasir baru', `<div class="field"><label class="lbl" for="sf-n">Nama</label><input class="in" id="sf-n" value="${esc(s.name)}" maxlength="40" autofocus></div>${pick}
    <div class="field"><label class="lbl" for="sf-p">${id ? 'PIN baru (kosongkan jika tidak diganti)' : 'PIN (4–6 angka)'}</label><input class="in" id="sf-p" type="password" inputmode="numeric" maxlength="6" autocomplete="new-password"></div>
    <label class="row small"><input type="checkbox" id="sf-a" ${s.active ? 'checked' : ''}> Aktif (bisa buka shift)</label>`,
    `${id ? `<button class="btn danger" style="margin-right:auto" onclick="delStaff('${id}')">Hapus</button>` : ''}<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" id="sf-save" onclick="saveStaff('${id || ''}')">Simpan</button>`);
}
async function saveStaff(id) {
  const name = $('sf-n').value.trim(), pin = $('sf-p').value.trim(), active = $('sf-a').checked;
  if (!name) { toast('Nama wajib diisi', 'warn'); return; }
  if ((!id || pin) && !/^\d{4,6}$/.test(pin)) { toast('PIN 4–6 angka', 'warn'); return; }
  const other = S.staff.find((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== id);
  if (other) { toast(staffPkgsOf(other).includes(S.pkg) ? 'Nama sudah dipakai' : 'Nama sudah dipakai kasir di paket lain — beri nama berbeda, atau centang paket ini di kasir itu', 'warn'); return; }
  const boxes = [...document.querySelectorAll('.sf-pkg')];
  const pkgs = boxes.length ? boxes.filter((b) => b.checked).map((b) => b.value) : null;
  if (pkgs && !pkgs.length) { toast('Centang minimal satu paket', 'warn'); return; }
  if (!needServer()) return;
  $('sf-save').disabled = true;
  try {
    // one package in use: keep whatever the cashier already had; a new cashier joins this package
    if (id) await api.updateStaff(id, { name, active, ...(pin ? { pin } : {}), ...(pkgs ? { pkgs } : {}) });
    else await api.addStaff({ name, pin, active, pkgs: pkgs || [S.pkg] });
    closeModal();
    await pullNow();
    renderPage(); toast('Tersimpan', 'ok');
  } catch (e) { toast(e.message, 'danger'); if ($('sf-save')) $('sf-save').disabled = false; }
}
async function delStaff(id) {
  const s = S.staff.find((x) => x.id === id); if (!s) return;
  if (!confirm(`Hapus ${s.name}? Riwayat transaksinya tetap ada.`)) return;
  if (!needServer()) return;
  try { await api.deleteStaff(id); closeModal(); await pullNow(); renderPage(); toast('Kasir dihapus', 'ok'); }
  catch (e) { toast(e.message, 'danger'); }
}
/* The server's request log (middleware), for when something misbehaves. */
async function openServerLog(level = '') {
  if (!needServer()) return;
  let rows;
  try { rows = (await api.serverLogs(level ? 'level=' + level + '&limit=200' : 'limit=200')).rows; }
  catch (e) { toast(e.message, 'danger'); return; }
  modal('Log server', `<div class="seg mb">${[['', 'Semua'], ['warn', 'Peringatan'], ['error', 'Error']].map(([v, n]) => `<button class="${level === v ? 'on' : ''}" onclick="openServerLog('${v}')">${n}</button>`).join('')}</div>
    <div class="scroll-x" style="max-height:60vh;overflow:auto"><table class="t"><thead><tr><th>Waktu</th><th>Level</th><th>Permintaan</th><th class="r">Status</th><th class="r">ms</th></tr></thead><tbody>
    ${rows.length ? rows.map((r) => `<tr><td class="small num" style="white-space:nowrap">${dfull(r.at)}</td><td>${r.level === 'error' ? '<span class="badge danger">error</span>' : r.level === 'warn' ? '<span class="badge warn">warn</span>' : '<span class="small muted">info</span>'}</td><td class="small"><b>${esc(r.method || '')}</b> ${esc(r.path || '')}${r.msg ? `<div class="muted">${esc(r.msg)}</div>` : ''}${r.who ? `<div class="faint">${esc(r.who)}</div>` : ''}</td><td class="r num">${r.status || ''}</td><td class="r num">${r.ms ?? ''}</td></tr>`).join('') : '<tr><td colspan="5" class="empty">Belum ada.</td></tr>'}
    </tbody></table></div>`, `<button class="btn" onclick="closeModal()">Tutup</button>`);
}
function logsPage() {
  const q = UI.logQ.toLowerCase();
  const list = S.logs.filter((l) => l.pkg === S.pkg && (!q || (l.who + l.action + l.detail).toLowerCase().includes(q))).slice(0, 300);
  return `<div class="row between mb wrap"><span class="small muted">Semua aksi penting tercatat: login, perubahan harga, void, stop lebih awal, pindah stasiun, perlengkapan kurang, tutup shift. <button class="btn ghost sm" onclick="openServerLog()">Log server</button></span><input class="in" style="max-width:260px" placeholder="Cari nama / aksi" value="${esc(UI.logQ)}" oninput="UI.logQ=this.value;clearTimeout(window._lq);window._lq=setTimeout(()=>{renderPage();const i=document.querySelector('#page input.in');i.focus();i.setSelectionRange(i.value.length,i.value.length)},250)"></div>
    <div class="card flush scroll-x"><table class="t"><thead><tr><th>Waktu</th><th>Oleh</th><th>Aksi</th><th>Detail</th></tr></thead><tbody>
    ${list.length ? list.map((l) => `<tr><td class="small num" style="white-space:nowrap">${dfull(l.at)}</td><td><b>${esc(l.who)}</b></td><td>${/void|stop|kurang|selisih|hapus/i.test(l.action) ? `<span class="badge warn">${esc(l.action)}</span>` : esc(l.action)}</td><td class="small">${esc(l.detail)}</td></tr>`).join('') : '<tr><td colspan="4" class="empty">Belum ada.</td></tr>'}
    </tbody></table></div>`;
}
const SWATCHES = [['#2563eb', 'Biru'], ['#0f766e', 'Teal'], ['#16a34a', 'Hijau'], ['#ca8a04', 'Kuning'], ['#ea580c', 'Oranye'], ['#dc2626', 'Merah'], ['#db2777', 'Pink'], ['#7c3aed', 'Ungu'], ['#6f4e37', 'Kopi'], ['#0f172a', 'Navy']];
function settingsPage() {
  const b = brand(), pk = S.pkg === 'store' ? 'Store' : 'Service';
  if (!UI.bd || UI.bd.pkg !== S.pkg) UI.bd = { pkg: S.pkg, name: bizName(), ...b };
  const d = UI.bd;
  const f = (k, label, ph, ta) => `<div class="field"><label class="lbl" for="bf-${k}">${label}</label>${ta ? `<textarea class="in" id="bf-${k}" rows="2" placeholder="${ph}" oninput="bdSet('${k}',this.value)">${esc(d[k])}</textarea>` : `<input class="in" id="bf-${k}" placeholder="${ph}" value="${esc(d[k])}" oninput="bdSet('${k}',this.value)">`}</div>`;
  return `<div class="grid g2" style="align-items:start">
    <div class="card" style="grid-column:1/-1">
      <div class="card-h" style="align-items:flex-start;flex-wrap:wrap"><div style="flex:1 1 260px"><h2>Brand · ${pk} Package</h2><p class="small muted" style="margin:2px 0 0">Warna, logo, dan info struk khusus paket ini. Paket lain punya brand sendiri (ganti paket dari layar login).</p></div>
        <div class="row"><button class="btn" onclick="resetBrandDraft()">Kembalikan default</button><button class="btn primary" onclick="saveBrand()">Simpan brand</button></div></div>
      <div class="grid g2" style="align-items:start;gap:20px">
        <div>
          ${f('name', 'Nama usaha', 'mis. Kopi Senja')}
          <label class="lbl">Warna utama</label>
          <div class="swatches" id="bsw"></div>
          <div class="row mt" style="max-width:260px"><input type="color" class="colorin" id="bcol" value="${d.color || '#2a2a28'}" oninput="bdColor(this.value)" aria-label="Pilih warna"><input class="in" id="bhex" placeholder="#RRGGBB" value="${d.color || ''}" oninput="const c=normHex(this.value);if(c)bdColor(c,true)" aria-label="Kode warna hex"></div>
          <div id="bwarn"></div>
          <label class="lbl" style="margin-top:20px">Preset cepat</label>
          <div class="presets">${PRESETS.map(([n, pr], k) => `<button class="preset" onclick="bdPreset(${k})"><i style="background:linear-gradient(135deg,${pr.color},${pr.color2 || autoSecond(pr.color)})"></i>${n}</button>`).join('')}</div>
          <label class="lbl" style="margin-top:20px">Gaya tampilan</label>
          <div class="stypick" id="bsty"></div>
          <div class="grid g2 mt">
            <div><label class="lbl">Warna kedua (gradien & cahaya)</label><div class="row"><div class="seg" id="bc2seg"></div><input type="color" class="colorin" id="bcol2" oninput="UI.bd.color2=this.value;paintBrandDraft()" aria-label="Warna kedua"></div></div>
            <div><label class="lbl" for="bint">Intensitas warna <span id="bintv"></span></label><input type="range" class="in" id="bint" min="0" max="100" step="5" value="${d.intensity ?? 60}" oninput="UI.bd.intensity=+this.value;paintBrandDraft()"></div>
          </div>
          <div class="field mt"><label class="lbl" for="bfont">Pasangan huruf</label><select class="in" id="bfont" onchange="UI.bd.font=this.value;paintBrandDraft()">${Object.entries(FONTS).map(([k, f]) => `<option value="${k}" ${(d.font || 'modern') === k ? 'selected' : ''} style="font-family:${esc(f[1])}">${f[0]}</option>`).join('')}</select><div class="small muted" style="margin-top:4px">Memakai huruf bawaan perangkat (tetap jalan offline), jadi bentuknya bisa sedikit beda di tiap perangkat.</div></div>
          <label class="row small"><input type="checkbox" id="banim" ${d.anim !== false ? 'checked' : ''} onchange="UI.bd.anim=this.checked;paintBrandDraft()"> Animasi cahaya latar <span class="muted">(matikan jika tablet kasir terasa berat)</span></label>
          <label class="row small mt"><input type="checkbox" id="bcele" ${d.celebrate !== false ? 'checked' : ''} onchange="UI.bd.celebrate=this.checked"> Animasi perayaan (konfeti saat bayar sukses & kas pas)</label>
          <label class="lbl" style="margin-top:20px">Logo</label>
          <div class="row"><div class="logobox" id="blogo"></div><div class="col" style="gap:6px"><div class="row"><label class="btn sm" for="bfile">Unggah logo</label><button class="btn ghost sm" id="blogo-del" onclick="UI.bd.logo='';paintBrandDraft()">Hapus</button></div><span class="small muted">PNG/JPG/SVG, otomatis diperkecil. Tampil di aplikasi & laporan, tidak dicetak di struk.</span></div></div>
          <input type="file" id="bfile" accept="image/*" class="hidden" onchange="pickLogo(this)">
          <label class="lbl" style="margin-top:20px">Gambar QRIS</label>
          <div class="row"><div class="logobox" id="bqris" style="background:#fff"></div><div class="col" style="gap:6px"><div class="row"><label class="btn sm" for="bqfile">Unggah QRIS</label><button class="btn ghost sm" id="bqris-del" onclick="UI.bd.qris='';paintBrandDraft()">Hapus</button></div><span class="small muted">Foto/screenshot QRIS statis dari bank / aplikasi merchant. Tampil saat kasir memilih QRIS dan di layar pelanggan.</span></div></div>
          <input type="file" id="bqfile" accept="image/*" class="hidden" onchange="pickQris(this)">
          <h3 class="mt2 mb">Info di struk</h3>
          ${f('address', 'Alamat', 'mis. Jl. Sudirman No. 1, Padang')}
          <div class="grid g2">${f('phone', 'Telepon / WA', 'mis. 0812-xxxx-xxxx')}${f('social', 'Sosial media', 'mis. IG @kopisenja')}</div>
          ${f('wifi', 'Password WiFi (opsional)', 'kosongkan jika tidak perlu')}
          ${f('footer', 'Pesan penutup', 'mis. Terima kasih, sampai jumpa lagi!', true)}
        </div>
        <div>
          <label class="lbl">Pratinjau aplikasi</label><div class="bprev" id="bprev"></div>
          <label class="lbl" style="margin-top:20px">Pratinjau struk</label><div id="brcpt"></div>
        </div>
      </div>
    </div>
    <div class="card"><h2>Paket usaha</h2>
      <p class="small muted">Paket yang dipakai usaha ini. Mematikan paket hanya menyembunyikannya — datanya tetap tersimpan.</p>
      ${['store', 'service'].map((k) => `<div class="row between mt"><span>${enabledPkgs().includes(k) ? '✅' : '⬜'} ${PKG_LABEL[k]}</span><span class="small muted">${enabledPkgs().includes(k) ? esc(S.biz[k]) : 'tidak dipakai'}</span></div>`).join('')}
      <button class="btn mt" onclick="openPackages()">Ubah paket</button>
    </div>
    <div class="card"><h2>Sinkron & cadangan</h2>
      <div class="row between mt"><span>Status koneksi</span><button class="btn sm" onclick="toggleOnline();renderPage()">${S.offlineManual ? 'Sambungkan lagi' : 'Paksa mode offline'}</button></div>
      <div class="row between mt small"><span class="muted">Antrean belum terkirim</span><b class="num">${S.outbox.length}</b></div>
      <div class="row between small"><span class="muted">Sinkron terakhir</span><span>${S.lastSync ? dfull(S.lastSync) : '—'}</span></div>
      <div class="row between small"><span class="muted">Perubahan belum terkirim</span><b class="num">${pendingCount()}</b></div>
      <p class="small muted">Data utama tersimpan di server (database). Tiap perangkat menyimpan salinan, jadi kasir tetap bisa jualan saat internet putus dan semuanya dikirim begitu tersambung lagi.</p>
      <div class="row wrap mt"><button class="btn" onclick="pushNow().then(()=>pullNow()).then(()=>{renderPage();toast('Sinkron selesai','ok')})">Sinkron sekarang</button><button class="btn" onclick="exportBackup()">Unduh cadangan (JSON)</button></div>
    </div>
    <div class="card"><h2>Tampilan perangkat ini</h2><p class="small muted">Berlaku untuk perangkat ini. Gaya brand (Ambient, Neon, Gradien) punya versi terang dan gelap.</p>
      <label class="lbl mt">Mode</label><div class="seg">${[[null, 'Ikuti sistem'], ['light', 'Terang'], ['dark', 'Gelap'], ['auto', 'Jadwal']].map(([v, n]) => `<button class="${(S.theme || null) === v ? 'on' : ''}" onclick="S.theme=${v ? `'${v}'` : 'null'};save();render()">${n}</button>`).join('')}</div>
      ${S.theme === 'auto' ? `<div class="row wrap mt small"><span class="muted">Gelap mulai</span><input class="in" type="time" style="width:120px" value="${S.night.from}" onchange="S.night.from=this.value||'18:00';save();applyTheme()"><span class="muted">sampai</span><input class="in" type="time" style="width:120px" value="${S.night.to}" onchange="S.night.to=this.value||'06:00';save();applyTheme()"></div><p class="small muted" style="margin:6px 0 0">Cocok untuk venue malam: otomatis gelap setelah jam tutup siang.</p>` : ''}
      <label class="lbl" style="margin-top:16px">Kerapatan</label><div class="seg">${[['comfy', 'Nyaman'], ['compact', 'Ringkas']].map(([v, n]) => `<button class="${(S.density || 'comfy') === v ? 'on' : ''}" onclick="S.density='${v}';save();render()">${n}</button>`).join('')}</div>
      <p class="small muted" style="margin:6px 0 0">Ringkas memuat lebih banyak di tablet kecil.</p>
      <label class="row small mt"><input type="checkbox" ${S.showPics !== false ? 'checked' : ''} onchange="S.showPics=this.checked;save()"> Tampilkan emoji/foto produk di kasir</label></div>
  </div>`;
}
function bdPreset(k) {
  Object.assign(UI.bd, PRESETS[k][1]);
  if ($('bhex')) $('bhex').value = UI.bd.color; if ($('bcol')) $('bcol').value = UI.bd.color; if ($('bint')) $('bint').value = UI.bd.intensity; if ($('bfont')) $('bfont').value = UI.bd.font;
  paintBrandDraft(); toast(`Preset “${PRESETS[k][0]}” dipasang di pratinjau. Klik Simpan brand untuk menerapkan.`);
}
function bdStyle(k) { UI.bd.style = k; if (!UI.bd.color && k !== 'classic') { UI.bd.color = '#2563eb'; if ($('bhex')) $('bhex').value = UI.bd.color; toast('Gaya ini butuh warna brand: dipilihkan Biru, silakan ganti.'); } paintBrandDraft(); }
function bdSet(k, v) { UI.bd[k] = v; if (k === 'name') paintBrandPreview(); else paintBrandReceipt(); }
function bdColor(c, fromHex) { UI.bd.color = c; if (!fromHex && $('bhex')) $('bhex').value = c || ''; if ($('bcol') && c) $('bcol').value = c; paintBrandDraft(); }
function paintBrandDraft() {
  const d = UI.bd; if (!$('bsw')) return;
  $('bsw').innerHTML = `<button class="swatch neutral ${!d.color ? 'on' : ''}" title="Netral (default)" aria-label="Netral" onclick="bdColor(null)"></button>` + SWATCHES.map(([c, n]) => `<button class="swatch ${d.color === c ? 'on' : ''}" style="background:${c}" title="${n}" aria-label="${n}" onclick="bdColor('${c}')"></button>`).join('');
  const L = brandVars(d.color, false), D = brandVars(d.color, true); const w = [];
  if (L.faint) w.push('Warna sangat terang: tombol utama bisa kurang terlihat di mode terang. Pertimbangkan versi yang lebih gelap.');
  if (d.color && D.adjusted) w.push('Di mode gelap warna ini otomatis dicerahkan sedikit agar tetap kontras.');
  if (d.color) w.push(`Teks di atas tombol otomatis ${L.text === '#ffffff' ? 'putih' : 'hitam'} agar terbaca.`);
  $('bwarn').innerHTML = w.length ? `<div class="note small mt ${L.faint ? 'warn' : ''}">${w.join('<br>')}</div>` : '';
  const dark = currentTheme() === 'dark';
  $('bsty').innerHTML = STYLES.map(([k, n, desc]) => `<button class="styopt ${(d.style || 'ambient') === k ? 'on' : ''}" onclick="bdStyle('${k}')" title="${desc}"><span class="thumb" style="${varsCSS(themeVars({ ...d, color: d.color || '#2563eb', style: k }, dark))}"><span class="s"></span><span class="c"><i></i></span></span><b>${n}</b><span class="small muted" style="padding:0 2px;line-height:1.3">${desc}</span></button>`).join('');
  $('bc2seg').innerHTML = `<button class="${!d.color2 ? 'on' : ''}" onclick="UI.bd.color2=null;paintBrandDraft()">Otomatis</button><button class="${d.color2 ? 'on' : ''}" onclick="UI.bd.color2=$('bcol2').value;paintBrandDraft()">Pilih</button>`;
  $('bcol2').value = d.color2 || (d.color ? autoSecond(d.color) : '#7c3aed'); $('bcol2').disabled = !d.color;
  $('bintv').textContent = (d.intensity ?? 60) + '%';
  $('blogo').innerHTML = d.logo ? `<img src="${esc(d.logo)}" alt="Logo">` : `<span class="small faint">—</span>`;
  $('blogo-del').disabled = !d.logo;
  $('bqris').innerHTML = d.qris ? `<img src="${esc(d.qris)}" alt="QRIS">` : `<span class="small faint">—</span>`;
  $('bqris-del').disabled = !d.qris;
  paintBrandPreview(); paintBrandReceipt();
}
function paintBrandPreview() {
  const d = UI.bd, el = $('bprev'); if (!el) return;
  const base = { light: { '--bg': '#f3f3f1', '--surface': '#ffffff', '--surface-3': '#ebebe8', '--border': '#e1e1dd', '--border-strong': '#cfcfca', '--text': '#1c1c1a', '--muted': '#6a6a65' },
    dark: { '--bg': '#141413', '--surface': '#1d1d1c', '--surface-3': '#2c2c2a', '--border': '#30302e', '--border-strong': '#3e3e3b', '--text': '#ececea', '--muted': '#a2a29c' } };
  el.innerHTML = ['light', 'dark'].map((m) => {
    const vars = { ...(d.color ? themeVars(d, m === 'dark') : themeVars({ ...d, color: null }, m === 'dark')), ...fontVars(d) };
    return `<div class="pane" style="${varsCSS(vars)};color-scheme:${m};font-family:var(--font-body)">
      <div class="ambient"><i></i><i></i><i></i></div>
      <span class="lab">${m === 'light' ? 'Terang' : 'Gelap'}</span>
      <div class="row">${d.logo ? `<div class="logo img"><img src="${esc(d.logo)}" alt=""></div>` : `<div class="logo">${esc((d.name || '?').slice(0, 1))}</div>`}<b style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(d.name || '—')}</b></div>
      <div class="nav on">${ic('pos')}<span>Kasir</span></div>
      <div class="card kpi"><div class="small muted">Omset hari ini</div><div class="v">Rp 1,2 jt</div></div>
      <div class="row wrap"><span class="chip on">Kopi</span><span class="chip">Snack</span></div>
      <div class="row"><button class="btn primary grow" tabindex="-1">Bayar Rp 18.000</button></div></div>`; }).join('');
}
function paintBrandReceipt() {
  const el = $('brcpt'); if (!el) return; const d = UI.bd;
  el.innerHTML = `<div class="receipt">${receiptHead(d.name || '—', d)}<div class="r"><span>Kopi Susu</span><span>18.000</span></div><hr><div class="r"><b>TOTAL</b><b>Rp 18.000</b></div>${receiptFoot(d)}</div>`;
}
function shrinkImg(img, max) {
  const w = img.naturalWidth || max, h = img.naturalHeight || max, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
  c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
  const webp = c.toDataURL('image/webp', 0.85); return webp.startsWith('data:image/webp') ? webp : c.toDataURL('image/png');
}
function pickLogo(input) {
  const file = input.files[0]; input.value = ''; if (!file) return;
  if (!/^image\//.test(file.type)) { toast('File harus berupa gambar', 'warn'); return; }
  if (file.size > 5e6) { toast('Gambar maksimal 5 MB', 'warn'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { let out = shrinkImg(img, 256); if (out.length > 150000) out = shrinkImg(img, 160); URL.revokeObjectURL(url); UI.bd.logo = out; paintBrandDraft(); };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Gambar tidak bisa dibaca', 'danger'); };
  img.src = url;
}
/* A QR must stay sharp: PNG (lossless), up to 800px, within the server's ~700KB. */
function pickQris(input) {
  const file = input.files[0]; input.value = ''; if (!file) return;
  if (!/^image\//.test(file.type)) { toast('File harus berupa gambar', 'warn'); return; }
  if (file.size > 8e6) { toast('Gambar maksimal 8 MB', 'warn'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => {
    URL.revokeObjectURL(url);
    let out = '';
    for (const max of [800, 640, 512]) {
      const w = img.naturalWidth || max, h = img.naturalHeight || max, k = Math.min(1, max / Math.max(w, h));
      const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingEnabled = k < 1; g.drawImage(img, 0, 0, c.width, c.height);
      out = c.toDataURL('image/png');
      if (out.length <= 680000) break;
      const jpg = c.toDataURL('image/jpeg', 0.92); if (jpg.length <= 680000) { out = jpg; break; }
    }
    if (out.length > 680000) { toast('Gambar QRIS terlalu besar — potong agar hanya kode QR-nya', 'warn'); return; }
    UI.bd.qris = out; paintBrandDraft();
  };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Gambar tidak bisa dibaca', 'danger'); };
  img.src = url;
}
function resetBrandDraft() { Object.assign(UI.bd, { color: null, color2: null, style: 'ambient', intensity: 60, anim: true, font: 'modern', celebrate: true, logo: '' }); if ($('bfont')) $('bfont').value = 'modern'; if ($('bcele')) $('bcele').checked = true; if ($('bint')) $('bint').value = 60; if ($('banim')) $('banim').checked = true; if ($('bhex')) $('bhex').value = ''; paintBrandDraft(); toast('Warna & logo dikembalikan. Klik “Simpan brand” untuk menerapkan.'); }
function saveBrand() {
  const d = UI.bd;
  if ($('bhex').value.trim() && !normHex($('bhex').value)) { toast('Kode warna tidak valid (contoh: #2563eb)', 'warn'); return; }
  const prev = { b: { ...brand() }, name: bizName() };
  S.biz[S.pkg] = d.name.trim() || S.biz[S.pkg];
  S.brand[S.pkg] = { color: d.color || null, color2: d.color2 || null, style: d.style || 'ambient', intensity: d.intensity ?? 60, anim: d.anim !== false, font: d.font || 'modern', celebrate: d.celebrate !== false, logo: d.logo || '', qris: d.qris || '', address: d.address.trim(), phone: d.phone.trim(), social: d.social.trim(), wifi: d.wifi.trim(), footer: d.footer.trim() };
  log('Ubah brand', `${S.biz[S.pkg]} · ${STYLES.find((x) => x[0] === (d.color ? d.style : 'classic'))[1]} · warna ${d.color || 'netral'}${d.logo ? ' · logo' : ''}`);
  if (!save()) { S.brand[S.pkg] = prev.b; S.biz[S.pkg] = prev.name; save(); return; }
  UI.bd = null; render(); toast('Brand disimpan', 'ok');
}
function openPackages() {
  if (!needServer()) return;
  const en = enabledPkgs();
  UI.pp = Object.fromEntries(['store', 'service'].map((k) => [k, { on: en.includes(k), name: en.includes(k) ? S.biz[k] : '' }]));
  modal('Paket usaha', `<p class="small muted">Centang paket yang dipakai dan isi nama usahanya.</p><div id="ppm-list"></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" id="ppm-go" onclick="savePackagesClick()">Simpan</button>`);
  paintPackagePick();
}
function pickPkg(p) {
  if (S.pkg === p) return;
  S.pkg = p; UI.cart = []; UI.cat = 'Semua'; UI.prodQ = ''; UI.page = null; save(); renderLogin();
}
function exportBackup() { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify({ ...S, session: null }, null, 1)], { type: 'application/json' })); a.download = `backup-universal-cashier-${dkey(Date.now())}.json`; a.click(); log('Unduh cadangan'); save(); }

