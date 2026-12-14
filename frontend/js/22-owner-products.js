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
      <div class="card"><div class="card-h"><h2>Tarif per jam</h2><button class="btn sm primary" onclick="saveRates()">Simpan tarif</button></div>
        <table class="t"><thead><tr><th></th><th>Reguler</th><th>VIP</th></tr></thead><tbody>${[['ps', 'PlayStation'], ['billiard', 'Biliar']].map(([k, l]) => `<tr><td><b>${l}</b></td><td><input class="in" id="r-${k}-reguler" value="${S.rates[k].reguler}" inputmode="numeric"></td><td><input class="in" id="r-${k}-vip" value="${S.rates[k].vip}" inputmode="numeric"></td></tr>`).join('')}</tbody></table>
        <div class="row wrap mt"><label class="row small"><input type="checkbox" id="hh-on" ${S.happy.on ? 'checked' : ''}> Happy Hour</label><input class="in" id="hh-start" type="time" value="${S.happy.start}" style="width:120px"><span class="muted">–</span><input class="in" id="hh-end" type="time" value="${S.happy.end}" style="width:120px"><input class="in" id="hh-pct" value="${S.happy.pct}" style="width:70px" inputmode="numeric"><span class="muted">% off</span></div>
        <p class="small muted">Paket = tarif × jam. Open billing & overtime dihitung per 15 menit berjalan. Perubahan berlaku untuk sesi baru.</p></div>
      <div class="card flush"><div class="card-h" style="padding:16px 16px 0"><h2>Stasiun / meja</h2><button class="btn sm" onclick="addStation()">+ Stasiun</button></div>
        <table class="t"><tbody>${S.stations.map((st) => `<tr><td><b>${esc(st.name)}</b><div class="small muted">${st.kind === 'ps' ? 'PlayStation' : 'Biliar'}</div></td><td><select class="in" onchange="setTier('${st.id}',this.value)" style="height:30px"><option value="reguler" ${st.tier === 'reguler' ? 'selected' : ''}>Reguler</option><option value="vip" ${st.tier === 'vip' ? 'selected' : ''}>VIP</option></select></td><td>${sessOf(st.id) ? '<span class="badge info">Dipakai</span>' : ''}</td><td class="r"><label class="row small" style="justify-content:flex-end"><input type="checkbox" ${st.maint ? 'checked' : ''} ${sessOf(st.id) ? 'disabled' : ''} onchange="toggleMaint('${st.id}')"> Perbaikan</label></td></tr>`).join('')}</tbody></table></div>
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
function saveRates() {
  ['ps', 'billiard'].forEach((k) => ['reguler', 'vip'].forEach((t) => { S.rates[k][t] = num($(`r-${k}-${t}`).value); }));
  S.happy = { on: $('hh-on').checked, start: $('hh-start').value || '10:00', end: $('hh-end').value || '15:00', pct: Math.min(90, num($('hh-pct').value)) };
  log('Ubah tarif', `PS ${rp(S.rates.ps.reguler)}/${rp(S.rates.ps.vip)} · Biliar ${rp(S.rates.billiard.reguler)}/${rp(S.rates.billiard.vip)} · HH ${S.happy.on ? S.happy.start + '–' + S.happy.end + ' -' + S.happy.pct + '%' : 'off'}`); save(); toast('Tarif disimpan', 'ok');
}
function setTier(id, v) { const st = S.stations.find((x) => x.id === id); st.tier = v; log('Ubah stasiun', `${st.name} → ${v}`); save(); }
function toggleMaint(id) { const st = S.stations.find((x) => x.id === id); st.maint = !st.maint; log(st.maint ? 'Stasiun perbaikan' : 'Stasiun aktif', st.name); save(); renderPage(); }
function addStation() {
  modal('Tambah stasiun', `<div class="field"><label class="lbl" for="sn">Nama</label><input class="in" id="sn" placeholder="mis. PS 7 / Meja 5" autofocus></div>
    <div class="grid g2"><div class="field"><label class="lbl">Jenis</label><select class="in" id="sk"><option value="ps">PlayStation</option><option value="billiard">Biliar</option></select></div><div class="field"><label class="lbl">Tier</label><select class="in" id="stt"><option value="reguler">Reguler</option><option value="vip">VIP</option></select></div></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="if(!$('sn').value.trim())return;S.stations.push({id:uid('st'),name:$('sn').value.trim(),kind:$('sk').value,tier:$('stt').value,maint:false});log('Tambah stasiun',$('sn').value.trim());save();closeModal();renderPage()">Tambah</button>`);
}

