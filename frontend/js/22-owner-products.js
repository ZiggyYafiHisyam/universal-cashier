/* ====================================================================
   Universal Cashier — frontend
   22-owner-products.js
   Owner: products & prices, hourly rates, stations
   ==================================================================== */

/* =====================================================================
   OWNER — PRODUCTS, RATES, STATIONS
   ===================================================================== */
function productsPage() {
  const svc = S.pkg === 'service';
  return `${svc ? `<div class="grid g2 mb" style="align-items:start">
      ${stationRatesCard()}
      <div class="card flush"><div class="card-h" style="padding:16px 16px 0"><h2>Stasiun / meja</h2><button class="btn sm" onclick="addStation()">+ Stasiun</button></div>
        ${S.stations.length ? `<table class="t"><tbody>${S.stations.map((st) => `<tr><td><b>${stThumb(st)}${esc(st.name)}</b><div class="small muted">${st.kind === 'ps' ? 'PlayStation' : 'Biliar'} · ${rateOf(st) ? rp(rateOf(st)) + '/jam' : 'belum ada tarif'}</div></td><td>${sessOf(st.id) ? '<span class="badge info">Dipakai</span>' : ''}</td><td class="r"><label class="row small" style="justify-content:flex-end"><input type="checkbox" ${st.maint ? 'checked' : ''} ${sessOf(st.id) ? 'disabled' : ''} onchange="toggleMaint('${st.id}')"> Perbaikan</label></td><td class="r"><button class="btn ghost sm" ${sessOf(st.id) ? 'disabled' : ''} onclick="delStation('${st.id}')" aria-label="Hapus ${esc(st.name)}">${ic('x', 14)}</button></td></tr>`).join('')}</tbody></table>` : '<div class="empty">Belum ada stasiun. Klik <b>+ Stasiun</b>.</div>'}</div>
    </div>` : ''}
    <div class="row between wrap mb"><h2>${svc ? 'Menu snack & minuman' : 'Produk'} (${items().length})</h2><div class="row"><input class="in" style="width:220px" placeholder="Cari" value="${esc(UI.prodQ)}" oninput="UI.prodQ=this.value;$('prodrows').innerHTML=prodRows()"><button class="btn primary" onclick="editProduct()">+ Produk</button></div></div>
    <div class="card flush scroll-x"><table class="t"><thead><tr><th>Produk</th><th>Kategori</th><th class="r">Harga</th><th>Grosir / Pack</th><th>Promo</th><th class="r">Stok</th><th>Barcode</th><th></th></tr></thead><tbody id="prodrows">${prodRows()}</tbody></table></div>`;
}
function prodRows() {
  const q = UI.prodQ.toLowerCase();
  if (!items().length) return `<tr><td colspan="8"><div class="empty">Belum ada produk. Klik <b>+ Produk</b> untuk menambah yang pertama.</div></td></tr>`;
  return items().filter((i) => !q || i.name.toLowerCase().includes(q)).map((i) => `<tr><td><b>${i.img ? `<img src="${esc(i.img)}" alt="" style="width:22px;height:22px;border-radius:5px;object-fit:cover;vertical-align:-6px;margin-right:6px">` : i.emoji ? esc(i.emoji) + ' ' : ''}${esc(i.name)}</b>${i.fnb ? ' <span class="badge">Varian</span>' : ''}</td><td class="muted">${esc(i.cat)}</td><td class="r money">${rp(i.price)}</td><td class="small">${i.packQty ? `${i.packQty} pcs = ${rp(i.packPrice)}` : '—'}</td><td>${i.promo ? `<span class="badge info">-${i.promo}%</span>` : '—'}</td><td class="r num">${stockOf(i)}${hasRecipe(i) ? ' <span class="badge" title="Stok dihitung dari bahan baku">Resep</span>' : ''}</td><td class="small num muted">${i.barcode || '—'}</td><td class="r"><button class="btn sm" onclick="editProduct('${i.id}')">Ubah</button></td></tr>`).join('');
}
function editProduct(id) {
  const i = id ? itemById(id) : { name: '', cat: items()[0]?.cat || 'Umum', price: 0, stock: 0, min: 5, barcode: '', fnb: false, packQty: 0, packPrice: 0, promo: 0 };
  const cats = [...new Set(items().map((x) => x.cat))];
  const rcp = S.pkg === 'store';
  UI.recipe = (i.recipe || []).map((r) => ({ ...r })); UI.pimg = i.img || '';
  modal(id ? 'Ubah produk' : 'Produk baru', `
    <div class="row" style="align-items:flex-start;gap:12px"><div class="picbox" id="p-picbox">${i.img ? `<img src="${esc(i.img)}" alt="">` : esc(i.emoji || '')}</div>
      <div class="grow"><div class="field"><label class="lbl" for="p-name">Nama</label><input class="in" id="p-name" value="${esc(i.name)}" autofocus></div>
      <div class="row wrap" style="margin:-4px 0 12px"><input class="in" id="p-emoji" style="width:74px;text-align:center;font-size:18px" maxlength="4" placeholder="🙂" value="${esc(i.emoji || '')}" oninput="paintPicBox()" aria-label="Emoji produk"><label class="btn sm" for="p-file">${ic('img', 15)} Foto</label><button class="btn ghost sm" onclick="UI.pimg='';paintPicBox()">Hapus foto</button><span class="small muted">Emoji atau foto tampil di tombol kasir.</span></div>
      <input type="file" id="p-file" accept="image/*" class="hidden" onchange="pickProdImg(this)"></div></div>
    <div class="grid g2"><div class="field"><label class="lbl" for="p-cat">Kategori</label><input class="in" id="p-cat" list="catlist" value="${esc(i.cat)}"><datalist id="catlist">${cats.map((c) => `<option value="${esc(c)}">`).join('')}</datalist></div>
      <div class="field"><label class="lbl" for="p-price">Harga satuan</label><input class="in" id="p-price" inputmode="numeric" value="${i.price}" oninput="paintRecipeCost()"></div></div>
    <div class="grid g3"><div class="field"><label class="lbl" for="p-pq">Isi pack (opsional)</label><input class="in" id="p-pq" inputmode="numeric" value="${i.packQty || ''}" placeholder="mis. 24"></div>
      <div class="field"><label class="lbl" for="p-pp">Harga pack</label><input class="in" id="p-pp" inputmode="numeric" value="${i.packPrice || ''}"></div>
      <div class="field"><label class="lbl" for="p-promo">Promo %</label><input class="in" id="p-promo" inputmode="numeric" value="${i.promo || ''}"></div></div>
    <div class="grid g3"><div class="field"><label class="lbl" for="p-stock" id="p-stock-l">Stok${id ? ' (ubah via restock/opname)' : ' awal'}</label><input class="in" id="p-stock" inputmode="numeric" value="${i.stock}" ${id ? 'disabled' : ''}></div>
      <div class="field"><label class="lbl" for="p-min">Batas menipis</label><input class="in" id="p-min" inputmode="numeric" value="${i.min}"></div>
      <div class="field"><label class="lbl" for="p-bc">Barcode</label><input class="in" id="p-bc" value="${esc(i.barcode)}"></div></div>
    <label class="row small"><input type="checkbox" id="p-fnb" ${i.fnb ? 'checked' : ''}> Item FnB (punya varian & dicetak di slip dapur)</label>
    ${rcp ? `<h3 class="mt2">Komposisi / resep</h3>
    <p class="small muted" style="margin:4px 0 10px">Isi jika produk dibuat dari bahan baku. Stok produk lalu dihitung dari bahan, dan bahan berkurang setiap produk terjual. Kosongkan untuk barang jadi (stok sendiri).</p>
    <div id="rcp"></div>` : ''}`,
    `${id ? `<button class="btn danger" style="margin-right:auto" onclick="delProduct('${id}')">Hapus</button>` : ''}<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="saveProduct('${id || ''}')">Simpan</button>`, rcp);
  UI.recipeFor = id || '';
  if (rcp) paintRecipe();
}
function paintPicBox() { const b = $('p-picbox'); if (b) b.innerHTML = UI.pimg ? `<img src="${esc(UI.pimg)}" alt="">` : esc($('p-emoji').value); }
function pickProdImg(input) {
  const file = input.files[0]; input.value = ''; if (!file) return;
  if (!/^image\//.test(file.type)) { toast('File harus berupa gambar', 'warn'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); UI.pimg = shrinkImg(img, 200); paintPicBox(); };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Gambar tidak bisa dibaca', 'danger'); };
  img.src = url;
}
function paintRecipe() {
  const el = $('rcp'); if (!el) return;
  const list = ings('store');
  if (!list.length) { el.innerHTML = `<div class="note small">Belum ada bahan baku. Tambahkan dulu di menu <b>Bahan Baku</b>.</div>`; return; }
  el.innerHTML = UI.recipe.map((r, k) => { const g = ingById(r.ingId); return `<div class="recipe-row">
      <select class="in" onchange="UI.recipe[${k}].ingId=this.value;paintRecipe()" aria-label="Bahan">${list.map((x) => `<option value="${x.id}" ${x.id === r.ingId ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>
      <input class="in" inputmode="decimal" value="${r.qty ? fq(r.qty) : ''}" placeholder="Jumlah" aria-label="Jumlah per porsi" oninput="UI.recipe[${k}].qty=dec(this.value);paintRecipeCost()">
      <span class="u">${esc(g ? g.unit : '')}</span>
      <button class="btn ghost icon sm" style="width:30px" onclick="UI.recipe.splice(${k},1);paintRecipe()" aria-label="Hapus bahan">${ic('x', 15)}</button></div>`; }).join('')
    + `<div class="row between mt"><button class="btn sm" onclick="UI.recipe.push({ingId:'${list[0].id}',qty:0});paintRecipe()">+ Bahan</button><span class="small" id="rcp-cost"></span></div>`;
  paintRecipeCost();
  const stk = $('p-stock'); if (stk) { const on = UI.recipe.length > 0; stk.disabled = on || !!UI.recipeFor; $('p-stock-l').textContent = on ? 'Stok (dari bahan baku)' : UI.recipeFor ? 'Stok (ubah via restock/opname)' : 'Stok awal'; if (on) stk.value = ''; stk.placeholder = on ? 'otomatis' : ''; }
}
function paintRecipeCost() {
  const el = $('rcp-cost'); if (!el) return;
  const valid = UI.recipe.filter((r) => r.qty > 0);
  if (!valid.length) { el.innerHTML = ''; return; }
  const hpp = recipeCost(valid), price = num($('p-price')?.value);
  const portions = Math.max(0, Math.min(...valid.map((r) => { const g = ingById(r.ingId); return g ? Math.floor(g.stock / r.qty + 1e-9) : 0; })));
  const m = price ? Math.round((price - hpp) / price * 100) : 0;
  el.innerHTML = `HPP <b class="money">${rp(hpp)}</b>${price ? ` · margin <b style="color:${m < 30 ? 'var(--warn)' : 'var(--ok)'}">${m}%</b>` : ''} · cukup <b class="num">${portions}</b> porsi`;
}
function saveProduct(id) {
  const name = $('p-name').value.trim(); if (!name) { toast('Nama wajib', 'warn'); return; }
  const data = { name, cat: $('p-cat').value.trim() || 'Umum', price: num($('p-price').value), packQty: num($('p-pq').value), packPrice: num($('p-pp').value), promo: Math.min(90, num($('p-promo').value)), min: num($('p-min').value), barcode: $('p-bc').value.trim(), fnb: $('p-fnb').checked, emoji: $('p-emoji').value.trim() || (UI.pimg ? '' : guessEmoji(name)), img: UI.pimg || '' };
  if (data.packQty && !data.packPrice) { toast('Isi harga pack', 'warn'); return; }
  if (data.barcode && items().some((x) => x.barcode === data.barcode && x.id !== id)) { toast('Barcode sudah dipakai produk lain', 'warn'); return; }
  if (S.pkg === 'store') {
    if (UI.recipe.some((r) => !(r.qty > 0))) { toast('Isi jumlah setiap bahan (atau hapus barisnya)', 'warn'); return; }
    const merged = {}; UI.recipe.forEach((r) => { merged[r.ingId] = (merged[r.ingId] || 0) + r.qty; });
    data.recipe = Object.entries(merged).map(([ingId, qty]) => ({ ingId, qty }));
  }
  const rtxt = (r) => (r || []).map((x) => `${fq(x.qty)} ${ingById(x.ingId)?.unit || ''} ${ingById(x.ingId)?.name || ''}`.trim()).join(', ');
  if (id) { const it = itemById(id); const old = it.price; const oldR = rtxt(it.recipe); Object.assign(it, data); const newR = rtxt(it.recipe);
    log('Ubah produk', `${name}${old !== data.price ? `: harga ${rp(old)} → ${rp(data.price)}` : ''}${oldR !== newR ? ` · resep: ${newR || 'dihapus'}` : ''}`); }
  else { items().push({ id: uid(S.pkg[0] + 'i'), stock: data.recipe && data.recipe.length ? 0 : num($('p-stock').value), ...data }); log('Tambah produk', name + (data.recipe && data.recipe.length ? ` · resep: ${rtxt(data.recipe)}` : '')); }
  save(); closeModal(); renderPage(); toast('Tersimpan', 'ok');
}
function delProduct(id) { const it = itemById(id); if (!confirm(`Hapus ${it.name}? Riwayat transaksi tetap tersimpan.`)) return; S.catalog[S.pkg] = items().filter((x) => x.id !== id); log('Hapus produk', it.name); save(); closeModal(); renderPage(); }

/* =====================================================================
   OWNER — STATION RATES

   One price per station per hour, every day. A longer booking is
   discounted by S.rates (hourOff off each hour after the first, at most
   maxOff times) — see 07-pricing.js pkgPrice(). The page shows what the
   floor will quote; the editor behind "Ubah" is where it is changed.
   ===================================================================== */
function stationRatesCard() {
  const rows = S.stations.map((st) => {
    const r = rateOf(st);
    return `<tr><td><b>${stThumb(st)}${esc(st.name)}</b></td><td class="r money">${r ? rp(r) : '<span class="muted">belum diatur</span>'}</td><td class="r money muted">${r ? rp(pkgPrice(r, 3)) : '—'}</td></tr>`;
  }).join('');
  return `<div class="card"><div class="card-h"><h2>Tarif stasiun</h2><div class="row"><span class="badge">per jam</span><button class="btn sm" onclick="openRates()" ${S.stations.length ? '' : 'disabled'}>Ubah</button></div></div>
    <p class="small muted" style="margin:-4px 0 10px">Yang dikutip saat kasir memulai sesi, dan ditagih di layar tagihan.</p>
    ${S.stations.length ? `<table class="t"><thead><tr><th>Stasiun</th><th class="r">Per jam</th><th class="r">3 jam</th></tr></thead><tbody>${rows}</tbody></table>`
      : '<div class="empty">Tambah stasiun dulu, lalu atur tarifnya di sini.</div>'}</div>`;
}

/* The editor. Photos and rates are held in UI until "Simpan tarif", so
   backing out with Batal changes nothing. */
function openRates() {
  const { hourOff, maxOff } = rateRules();
  UI.rateImg = {};
  const row = (st) => `<tr>
    <td style="width:56px"><label class="picbox" for="ri-${st.id}" id="rb-${st.id}" style="width:44px;height:44px;font-size:18px;cursor:pointer" title="Ganti foto">${st.img ? `<img src="${esc(st.img)}" alt="">` : ic('img', 16)}</label>
      <input type="file" id="ri-${st.id}" accept="image/*" class="hidden" onchange="pickStationImg('${st.id}',this)"></td>
    <td><b>${esc(st.name)}</b><div class="small muted">${st.kind === 'ps' ? 'PlayStation' : 'Biliar'}</div></td>
    <td style="width:140px"><input class="in" id="rr-${st.id}" value="${rateOf(st) || ''}" placeholder="0" inputmode="numeric" oninput="paintRates()" aria-label="Tarif per jam ${esc(st.name)}"></td>
    <td class="r small muted" id="rp-${st.id}"></td></tr>`;
  modal('Tarif stasiun', `
    <p class="small muted" style="margin-top:0">Satu tarif per jam, berlaku setiap hari. Main lebih lama dapat potongan tiap jam tambahan. Sesi yang sedang berjalan tetap memakai tarif saat dimulai — tarif baru berlaku untuk sesi berikutnya.</p>
    <div class="row wrap note" style="gap:8px"><span class="small">Potongan</span><input class="in" id="r-off" value="${hourOff}" style="width:110px" inputmode="numeric" oninput="paintRates()" aria-label="Potongan per jam tambahan">
      <span class="small muted">per jam tambahan, maksimal</span><input class="in" id="r-max" value="${maxOff}" style="width:64px" inputmode="numeric" oninput="paintRates()" aria-label="Jumlah jam yang dapat potongan">
      <span class="small muted">jam</span></div>
    <table class="t mt"><thead><tr><th>Foto</th><th>Stasiun</th><th>Per jam</th><th class="r">2 jam · 3 jam</th></tr></thead>
      <tbody>${S.stations.map(row).join('')}</tbody></table>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="saveRates()">Simpan tarif</button>`, true);
  paintRates();
}

/* Live preview: every package price depends on the rate AND on the two
   discount fields, so one repaint redraws the whole table. */
function paintRates() {
  const rules = { hourOff: num($('r-off').value), maxOff: num($('r-max').value) };
  S.stations.forEach((st) => {
    const el = $('rp-' + st.id), input = $('rr-' + st.id); if (!el || !input) return;
    const r = num(input.value);
    el.textContent = r ? `${rp(pkgPrice(r, 2, rules))} · ${rp(pkgPrice(r, 3, rules))}` : '—';
  });
}

function pickStationImg(id, input) {
  const file = input.files[0]; input.value = ''; if (!file) return;
  if (!/^image\//.test(file.type)) { toast('File harus berupa gambar', 'warn'); return; }
  const url = URL.createObjectURL(file), img = new Image();
  img.onload = () => { URL.revokeObjectURL(url); UI.rateImg[id] = shrinkImg(img, 200); const b = $('rb-' + id); if (b) b.innerHTML = `<img src="${esc(UI.rateImg[id])}" alt="">`; };
  img.onerror = () => { URL.revokeObjectURL(url); toast('Gambar tidak bisa dibaca', 'danger'); };
  img.src = url;
}

function saveRates() {
  const rules = { hourOff: num($('r-off').value), maxOff: Math.min(12, num($('r-max').value)) };
  const changed = [];
  S.stations.forEach((st) => {
    // a station synced in from another till while this was open has no
    // input here — leave its rate alone rather than zeroing it
    const input = $('rr-' + st.id); if (!input) return;
    const r = num(input.value);
    if (r !== rateOf(st)) changed.push(`${st.name} ${rp(rateOf(st))} → ${rp(r)}`);
    st.rate = r;
    if (UI.rateImg[st.id]) st.img = UI.rateImg[st.id];
  });
  const ruleChanged = rules.hourOff !== rateRules().hourOff || rules.maxOff !== rateRules().maxOff;
  S.rates = rules;
  log('Ubah tarif', [changed.join(', '), ruleChanged ? `potongan ${rp(rules.hourOff)}/jam maks ${rules.maxOff}` : ''].filter(Boolean).join(' · ') || 'tanpa perubahan');
  save(); closeModal(); renderPage(); toast('Tarif disimpan', 'ok');
}

function toggleMaint(id) { const st = S.stations.find((x) => x.id === id); st.maint = !st.maint; log(st.maint ? 'Stasiun perbaikan' : 'Stasiun aktif', st.name); save(); renderPage(); }
function delStation(id) {
  const st = S.stations.find((x) => x.id === id);
  if (sessOf(st.id)) { toast(`${st.name} sedang dipakai`, 'warn'); return; }
  if (!confirm(`Hapus ${st.name}? Riwayat transaksinya tetap tersimpan.`)) return;
  S.stations = S.stations.filter((x) => x.id !== id); log('Hapus stasiun', st.name); save(); renderPage();
}
function addStation() {
  modal('Tambah stasiun', `<div class="field"><label class="lbl" for="sn">Nama</label><input class="in" id="sn" placeholder="mis. PS 7 / Meja 5" autofocus></div>
    <div class="grid g2"><div class="field"><label class="lbl" for="sk">Jenis</label><select class="in" id="sk"><option value="ps">PlayStation</option><option value="billiard">Biliar</option></select></div>
      <div class="field"><label class="lbl" for="sr">Tarif per jam</label><input class="in" id="sr" placeholder="0" inputmode="numeric"></div></div>
    <p class="small muted">Tarif bisa diubah kapan saja di kartu <b>Tarif stasiun</b>, lengkap dengan fotonya.</p>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="createStation()">Tambah</button>`);
}
function createStation() {
  const name = $('sn').value.trim(); if (!name) { toast('Isi nama stasiun', 'warn'); $('sn').focus(); return; }
  S.stations.push({ id: uid('st'), name, kind: $('sk').value, rate: num($('sr').value), img: '', maint: false });
  log('Tambah stasiun', `${name} · ${rp(num($('sr').value))}/jam`); save(); closeModal(); renderPage();
}

