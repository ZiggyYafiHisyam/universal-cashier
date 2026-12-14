/* ====================================================================
   Universal Cashier — frontend
   14-pos.js
   POS page: product grid, cart, holds, split, discounts
   ==================================================================== */

/* =====================================================================
   POS (Store checkout + Service snack counter)
   ===================================================================== */
function posPage() {
  const cats = ['Semua', ...new Set(items().map((i) => i.cat))];
  return `<div class="pos">
    <div>
      <div class="scan">${ic('scan')}<input class="in" id="scan" placeholder="Scan barcode atau cari produk…  (Enter untuk tambah)" value="${esc(UI.search)}" oninput="UI.search=this.value;paintProds()" onkeydown="scanKey(event)" autocomplete="off"></div>
      <div class="cats">${cats.map((c) => `<button class="chip ${UI.cat === c ? 'on' : ''}" onclick="UI.cat='${esc(c)}';renderPage()">${esc(c)}</button>`).join('')}</div>
      <div class="prods" id="prods">${prodsHTML()}</div>
      <p class="small faint mt">Scanner barcode USB langsung bekerja di kolom cari (ketik kode lalu Enter). Item bertanda “Varian” membuka pilihan Panas/Es, gula, dan catatan.</p>
    </div>
    <div class="card cart" id="cart">${cartHTML()}</div>
  </div>`;
}
function prodsHTML() {
  const q = UI.search.trim().toLowerCase();
  const list = items().filter((i) => (UI.cat === 'Semua' || i.cat === UI.cat) && (!q || i.name.toLowerCase().includes(q) || i.barcode.includes(q)));
  if (!items().length) return `<div class="empty" style="grid-column:1/-1">Belum ada produk di ${S.pkg === 'store' ? 'Store' : 'Service'} Package.<br><span class="small">${isOwner() ? 'Tambah di menu Produk & Harga.' : 'Owner menambahkannya di menu Produk & Harga.'}</span></div>`;
  if (!list.length) return `<div class="empty" style="grid-column:1/-1">Produk tidak ditemukan.</div>`;
  return list.map((i) => {
    const stk = stockOf(i), out = stk <= 0, low = !out && stk <= i.min;
    const meta = `<div class="meta">${i.fnb ? '<span class="badge">Varian</span>' : ''}${i.promo ? `<span class="badge info">-${i.promo}%</span>` : ''}${i.packQty ? `<span class="badge">${i.packQty} = ${rpk(i.packPrice)}</span>` : ''}</div>`;
    const pic = S.showPics !== false && (i.img || i.emoji);
    return `<button class="prod ${out ? 'out' : ''}" ${out ? 'disabled' : ''} onclick="tapItem('${i.id}')">
      ${pic ? `<div class="pic">${i.img ? `<img src="${esc(i.img)}" alt="" loading="lazy">` : esc(i.emoji)}${meta}</div>` : meta}
      <div class="nm">${esc(i.name)}</div>
      <div class="row between"><span class="pr">${i.promo ? `<s class="faint small">${rpk(i.price)}</s> ` : ''}${rp(unitPrice(i))}</span><span class="small ${out ? '' : low ? '' : 'faint'}" style="${out ? 'color:var(--danger)' : low ? 'color:var(--warn)' : ''}">${out ? 'Habis' : 'Stok ' + stk}</span></div>
    </button>`;
  }).join('');
}
function paintProds() { const p = $('prods'); if (p) p.innerHTML = prodsHTML(); }
function paintCart() { const c = $('cart'); if (c) c.innerHTML = cartHTML(); dispCart(); }
function scanKey(e) {
  if (e.key !== 'Enter') return;
  const q = UI.search.trim(); if (!q) return;
  const exact = items().find((i) => i.barcode && i.barcode === q);
  const matches = items().filter((i) => i.name.toLowerCase().includes(q.toLowerCase()));
  const hit = exact || (matches.length === 1 ? matches[0] : null);
  if (hit) { tapItem(hit.id); UI.search = ''; e.target.value = ''; paintProds(); }
  else toast(matches.length ? 'Beberapa produk cocok — pilih dari daftar' : 'Barcode tidak dikenal', 'warn');
}
const inCart = (id) => UI.cart.filter((l) => l.itemId === id).reduce((a, l) => a + l.qty, 0);
function tapItem(id) {
  const it = itemById(id); if (!it) return;
  if (!canAdd(it)) { toast(hasRecipe(it) ? `Bahan untuk ${it.name} tidak cukup` : `Stok ${it.name} tidak cukup`, 'warn'); return; }
  if (it.fnb) { openMods(it); return; }
  addLine(it, '', '');
}
function addLine(it, mods, note) {
  const ex = UI.cart.find((l) => l.itemId === it.id && l.mods === mods && l.note === note);
  if (ex) ex.qty++; else UI.cart.push({ key: uid('l'), itemId: it.id, name: it.name, qty: 1, mods, note, fnb: it.fnb });
  paintCart();
}
function openMods(it) {
  const drink = /kopi|non-kopi|minuman/i.test(it.cat);
  modal(esc(it.name), `
    ${drink ? `<div class="field"><label class="lbl">Suhu</label><div class="seg" id="m-temp"><button class="on" onclick="segPick(this)">Es</button><button onclick="segPick(this)">Panas</button></div></div>
    <div class="field"><label class="lbl">Gula</label><div class="seg" id="m-sugar"><button class="on" onclick="segPick(this)">Normal</button><button onclick="segPick(this)">Kurang</button><button onclick="segPick(this)">Tanpa</button></div></div>` :
    `<div class="field"><label class="lbl">Level pedas</label><div class="seg" id="m-spicy"><button class="on" onclick="segPick(this)">Tidak</button><button onclick="segPick(this)">Sedang</button><button onclick="segPick(this)">Pedas</button></div></div>`}
    <div class="field"><label class="lbl" for="m-note">Catatan untuk dapur/bar</label><input class="in" id="m-note" placeholder="mis. tanpa bawang, es sedikit" onkeydown="if(event.key==='Enter')confirmMods('${it.id}')"></div>
    <div class="row between"><span class="muted">Harga</span><b class="money">${rp(unitPrice(it))}</b></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="confirmMods('${it.id}')" autofocus>Tambah ke keranjang</button>`);
}
function segPick(b) { b.parentElement.querySelectorAll('button').forEach((x) => x.classList.remove('on')); b.classList.add('on'); }
const segVal = (id) => $(id)?.querySelector('.on')?.textContent || '';
function confirmMods(id) {
  const it = itemById(id); const parts = [];
  if ($('m-temp')) { parts.push(segVal('m-temp')); const s = segVal('m-sugar'); if (s !== 'Normal') parts.push(s === 'Tanpa' ? 'Tanpa gula' : 'Gula kurang'); }
  if ($('m-spicy')) { const s = segVal('m-spicy'); if (s !== 'Tidak') parts.push('Pedas ' + s.toLowerCase()); }
  const note = $('m-note').value.trim(); closeModal(); addLine(it, parts.join(', '), note);
}
function cartHTML() {
  const t = totals(UI.cart, UI.discount);
  const hasFnb = items().some((i) => i.fnb);
  const svc = S.pkg === 'service';
  const held = S.held.filter((h) => h.pkg === S.pkg);
  const activeSess = S.sessions.length;
  return `
    <div class="card-h"><h2>Pesanan</h2><div class="row">${held.length ? `<button class="btn sm" onclick="openHeld()">Ditahan (${held.length})</button>` : ''}${UI.cart.length ? `<button class="btn ghost sm" onclick="clearCart()">Kosongkan</button>` : ''}</div></div>
    ${hasFnb && !svc ? `<div class="row mb"><div class="seg"><button class="${UI.orderType === 'dinein' ? 'on' : ''}" onclick="UI.orderType='dinein';paintCart()">Dine-In</button><button class="${UI.orderType === 'takeaway' ? 'on' : ''}" onclick="UI.orderType='takeaway';paintCart()">Takeaway</button></div><input class="in grow" style="height:36px" placeholder="${UI.orderType === 'dinein' ? 'No. meja' : 'Nama pemesan'}" value="${esc(UI.table)}" oninput="UI.table=this.value"></div>` : ''}
    <div class="cart-lines">${UI.cart.length ? UI.cart.map((l, i) => `
      <div class="line">
        <div><div style="font-weight:600">${esc(l.name)}</div>${l.mods || l.note ? `<div class="mods">${esc([l.mods, l.note && '“' + l.note + '”'].filter(Boolean).join(' · '))}</div>` : ''}<div class="mods money">${rp(unitPrice(itemById(l.itemId)))} × ${l.qty}${(() => { const it = itemById(l.itemId); return it.packQty && l.qty >= it.packQty ? ' · harga grosir' : ''; })()}</div></div>
        <div class="col" style="align-items:flex-end;gap:6px"><b class="money">${rp(lineTotal(l))}</b><div class="row" style="gap:4px"><div class="qty"><button onclick="cartQty(${i},-1)" aria-label="Kurangi">−</button><span>${l.qty}</span><button onclick="cartQty(${i},1)" aria-label="Tambah">+</button></div></div></div>
      </div>`).join('') : `<div class="empty">Keranjang kosong.<br><span class="small">Scan barcode atau tap produk.</span></div>`}</div>
    <div class="sum">
      <div class="row"><span class="muted">Subtotal</span><span class="money">${rp(t.sub)}</span></div>
      <div class="row"><button class="btn ghost sm" style="padding:0;height:24px" onclick="openDiscount()">${t.disc ? 'Diskon' + (UI.discount.type === 'pct' ? ' ' + UI.discount.val + '%' : '') : '+ Tambah diskon'}</button><span class="money">${t.disc ? '− ' + rp(t.disc) : ''}</span></div>
      <div class="row total"><span>Total</span><span class="money">${rp(t.total)}</span></div>
    </div>
    <div class="grid g2 mt" style="gap:8px">
      <button class="btn" ${UI.cart.length ? '' : 'disabled'} onclick="holdCart()">Tahan</button>
      <button class="btn" ${UI.cart.length > 0 && (UI.cart.length > 1 || UI.cart[0]?.qty > 1) ? '' : 'disabled'} onclick="openSplit()">Pisah Bayar</button>
    </div>
    ${svc ? `<button class="btn block mt" ${UI.cart.length && activeSess ? '' : 'disabled'} onclick="openToTab()">Masukkan ke tab stasiun</button>` : ''}
    <button class="btn primary block lg mt" ${UI.cart.length ? '' : 'disabled'} onclick="checkout()">Bayar ${UI.cart.length ? rp(t.total) : ''}</button>`;
}
function cartQty(i, d) {
  const l = UI.cart[i]; if (!l) return; const it = itemById(l.itemId);
  if (d > 0 && !canAdd(it)) { toast(hasRecipe(it) ? 'Bahan baku tidak cukup' : 'Stok tidak cukup', 'warn'); return; }
  l.qty += d; if (l.qty <= 0) UI.cart.splice(i, 1); paintCart();
}
function clearCart() { UI.cart = []; UI.discount = { type: 'pct', val: 0 }; UI.table = ''; paintCart(); }
function openDiscount() {
  modal('Diskon', `<div class="field"><div class="seg" id="d-type"><button class="${UI.discount.type === 'pct' ? 'on' : ''}" onclick="segPick(this)">Persen (%)</button><button class="${UI.discount.type === 'rp' ? 'on' : ''}" onclick="segPick(this)">Nominal (Rp)</button></div></div>
    <div class="field"><label class="lbl" for="d-val">Nilai</label><input class="in" id="d-val" inputmode="numeric" value="${UI.discount.val || ''}" autofocus onkeydown="if(event.key==='Enter')applyDiscount()"></div>
    <div class="row wrap">${[5, 10, 15, 20].map((p) => `<button class="chip" onclick="$('d-type').children[0].click();$('d-val').value=${p}">${p}%</button>`).join('')}</div>`,
    `<button class="btn" onclick="UI.discount={type:'pct',val:0};closeModal();paintCart()">Hapus diskon</button><button class="btn primary" onclick="applyDiscount()">Terapkan</button>`);
}
function applyDiscount() { UI.discount = { type: segVal('d-type').startsWith('Persen') ? 'pct' : 'rp', val: num($('d-val').value) }; closeModal(); paintCart(); }
function holdCart() {
  const label = UI.table || ('Pesanan ' + hm(Date.now()));
  S.held.push({ id: uid('hd'), pkg: S.pkg, label, at: Date.now(), cart: UI.cart, orderType: UI.orderType, table: UI.table, discount: UI.discount, by: actor() });
  save(); toast(`Pesanan “${label}” ditahan`); clearCart();
}
function openHeld() {
  const held = S.held.filter((h) => h.pkg === S.pkg);
  modal('Pesanan ditahan', held.map((h) => { const t = totals(h.cart, h.discount); return `<div class="row between" style="padding:10px 0;border-bottom:1px solid var(--border)"><div><b>${esc(h.label)}</b><div class="small muted">${hm(h.at)} · ${h.cart.reduce((a, l) => a + l.qty, 0)} item · ${esc(h.by)}</div></div><div class="row"><b class="money">${rp(t.total)}</b><button class="btn sm" onclick="dropHeld('${h.id}')">Hapus</button><button class="btn primary sm" onclick="resumeHeld('${h.id}')">Lanjutkan</button></div></div>`; }).join('') || '<div class="empty">Tidak ada.</div>');
}
function resumeHeld(id) {
  if (UI.cart.length) { if (!confirm('Keranjang sekarang akan ditahan dulu. Lanjut?')) return; holdCart(); }
  const h = S.held.find((x) => x.id === id); S.held = S.held.filter((x) => x.id !== id); save();
  UI.cart = h.cart; UI.orderType = h.orderType; UI.table = h.table; UI.discount = h.discount; closeModal(); paintCart();
}
function dropHeld(id) { S.held = S.held.filter((x) => x.id !== id); save(); openHeld(); paintCart(); }

/* split bill: pick quantities to pay now, the rest stays in the cart */
function openSplit() {
  modal('Pisah bayar', `<p class="muted small" style="margin-top:0">Pilih item yang dibayar sekarang. Sisanya tetap di keranjang untuk pembayaran berikutnya.</p>
    ${UI.cart.map((l, i) => `<div class="row between" style="padding:8px 0;border-bottom:1px dashed var(--border)"><div><b>${esc(l.name)}</b><div class="small muted">${esc(l.mods || '')} dari ${l.qty}</div></div><div class="qty"><button onclick="splitQ(${i},-1)">−</button><span id="sq${i}">0</span><button onclick="splitQ(${i},1)">+</button></div></div>`).join('')}
    <div class="row between mt"><span class="muted">Dibayar sekarang</span><b class="money" id="splitTotal" style="font-size:18px">Rp 0</b></div>`,
    `<button class="btn" onclick="splitAll()">Bagi rata 2</button><button class="btn primary" onclick="splitPay()">Bayar bagian ini</button>`);
  UI.split = UI.cart.map(() => 0);
}
function splitQ(i, d) { UI.split[i] = Math.max(0, Math.min(UI.cart[i].qty, UI.split[i] + d)); $('sq' + i).textContent = UI.split[i]; $('splitTotal').textContent = rp(totals(splitLines(), null).total); }
function splitAll() { UI.cart.forEach((l, i) => { UI.split[i] = Math.ceil(l.qty / 2); $('sq' + i).textContent = UI.split[i]; }); $('splitTotal').textContent = rp(totals(splitLines(), null).total); }
function splitLines() { return UI.cart.map((l, i) => ({ ...l, qty: UI.split[i] })).filter((l) => l.qty > 0); }
function splitPay() {
  const lines = splitLines(); if (!lines.length) { toast('Pilih minimal 1 item', 'warn'); return; }
  if (lines.length === UI.cart.length && lines.every((l, i) => l.qty === UI.cart.find((c) => c.key === l.key).qty)) { checkout(); return; }
  const t = totals(lines, null);
  openPayment({ kind: 'sale', lines, sub: t.sub, disc: 0, total: t.total, split: true });
}
function checkout() {
  const t = totals(UI.cart, UI.discount);
  openPayment({ kind: 'sale', lines: UI.cart.map((l) => ({ ...l })), sub: t.sub, disc: t.disc, total: t.total });
}

/* service: push cart into an active station tab */
function openToTab() {
  const list = S.sessions.map((s) => ({ s, st: S.stations.find((x) => x.id === s.stationId) }));
  modal('Masukkan ke tab stasiun', `<p class="muted small" style="margin-top:0">Item dibayar bersama sewa saat sesi selesai. Stok langsung berkurang.</p>
    <div class="col">${list.map(({ s, st }) => `<button class="btn block" style="justify-content:space-between;height:48px" onclick="cartToTab('${s.id}')"><span><b>${esc(st.name)}</b> <span class="muted">${esc(s.customer || 'Tanpa nama')}</span></span><span class="muted small">${s.tab.length} item di tab</span></button>`).join('')}</div>`);
}
function cartToTab(sid) {
  const s = S.sessions.find((x) => x.id === sid); const st = S.stations.find((x) => x.id === s.stationId);
  moveStock(needsOf(UI.cart), -1);
  UI.cart.forEach((l) => { const it = itemById(l.itemId); s.tab.push({ itemId: l.itemId, name: l.name + (l.mods ? ` (${l.mods})` : ''), price: unitPrice(it), qty: l.qty }); });
  log('Tambah ke tab', `${st.name}: ${UI.cart.map((l) => l.qty + '× ' + l.name).join(', ')}`); save(); closeModal(); toast(`Masuk ke tab ${st.name}`, 'ok'); clearCart(); paintProds();
}

