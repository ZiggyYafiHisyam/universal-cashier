/* ====================================================================
   Universal Cashier — frontend
   23-owner-ingredients.js
   Owner: raw ingredients & recipes (Store package)
   ==================================================================== */

/* =====================================================================
   OWNER — INGREDIENTS & RECIPES (Store package)
   ===================================================================== */
function ingredientsPage() {
  const list = ings(), withR = items().filter(hasRecipe);
  const usedIn = (gid) => items().filter((i) => hasRecipe(i) && i.recipe.some((r) => r.ingId === gid));
  return `<div class="note small mb">Bahan baku dipakai di resep produk. Saat produk berresep terjual, bahannya berkurang otomatis; stok produk dihitung dari bahan yang tersisa. Tambah stok bahan lewat <b>Stok & Opname</b>.</div>
    <div class="row between wrap mb"><h2>Bahan baku (${list.length})</h2><button class="btn primary" onclick="editIngredient()">+ Bahan</button></div>
    <div class="card flush scroll-x"><table class="t"><thead><tr><th>Bahan</th><th class="r">Stok</th><th class="r">Min.</th><th class="r">Harga / satuan</th><th>Dipakai di</th><th>Status</th><th></th></tr></thead><tbody>
    ${list.length ? list.map((g) => { const u = usedIn(g.id); return `<tr><td><b>${esc(g.name)}</b></td><td class="r"><b class="num">${fq(g.stock)}</b> <span class="small muted">${esc(g.unit)}</span></td><td class="r num muted">${fq(g.min)}</td><td class="r money">${g.cost ? rp(g.cost) : '—'}</td><td class="small muted">${u.length ? esc(u.map((i) => i.name).join(', ')) : '—'}</td><td>${stockBadge(g)}</td><td class="r"><button class="btn sm" onclick="editIngredient('${g.id}')">Ubah</button></td></tr>`; }).join('') : '<tr><td colspan="7"><div class="empty">Belum ada bahan baku.</div></td></tr>'}
    </tbody></table></div>
    <div class="row between wrap mt2 mb"><h2>Produk berresep (${withR.length})</h2><span class="small muted">Ubah resep dari Produk & Harga → Ubah</span></div>
    <div class="card flush scroll-x"><table class="t"><thead><tr><th>Produk</th><th>Komposisi per porsi</th><th class="r">Harga</th><th class="r">HPP</th><th class="r">Margin</th><th class="r">Bisa dibuat</th><th></th></tr></thead><tbody>
    ${withR.length ? withR.map((i) => { const hpp = recipeCost(i.recipe), price = unitPrice(i), m = price ? Math.round((price - hpp) / price * 100) : 0; return `<tr><td><b>${esc(i.name)}</b></td><td class="small">${i.recipe.map((r) => { const g = ingById(r.ingId); return g ? `${fq(r.qty)} ${esc(g.unit)} ${esc(g.name)}` : '<span style="color:var(--danger)">bahan terhapus</span>'; }).join(' · ')}</td><td class="r money">${rp(price)}</td><td class="r money">${rp(hpp)}</td><td class="r"><b style="color:${m < 30 ? 'var(--warn)' : 'var(--ok)'}">${m}%</b></td><td class="r num">${stockOf(i)}</td><td class="r"><button class="btn sm" onclick="editProduct('${i.id}')">Ubah</button></td></tr>`; }).join('') : '<tr><td colspan="7"><div class="empty">Belum ada produk dengan resep.</div></td></tr>'}
    </tbody></table></div>`;
}
function editIngredient(id) {
  const g = id ? ingById(id) : { name: '', unit: 'gr', stock: 0, min: 0, cost: 0 };
  modal(id ? 'Ubah bahan' : 'Bahan baru', `
    <div class="field"><label class="lbl" for="g-name">Nama bahan</label><input class="in" id="g-name" value="${esc(g.name)}" placeholder="mis. Susu UHT" autofocus></div>
    <div class="grid g2"><div class="field"><label class="lbl" for="g-unit">Satuan</label><input class="in" id="g-unit" list="unitlist" value="${esc(g.unit)}"><datalist id="unitlist">${['gr', 'kg', 'ml', 'L', 'pcs', 'porsi', 'butir', 'lembar', 'bks'].map((u) => `<option value="${u}">`).join('')}</datalist></div>
      <div class="field"><label class="lbl" for="g-cost">Harga beli per satuan (Rp)</label><input class="in" id="g-cost" inputmode="decimal" value="${g.cost || ''}" placeholder="untuk hitung HPP"></div></div>
    <div class="grid g2"><div class="field"><label class="lbl" for="g-stock">Stok${id ? ' (ubah via restock/opname)' : ' awal'}</label><input class="in" id="g-stock" inputmode="decimal" value="${fq(g.stock)}" ${id ? 'disabled' : ''}></div>
      <div class="field"><label class="lbl" for="g-min">Batas menipis</label><input class="in" id="g-min" inputmode="decimal" value="${fq(g.min)}"></div></div>`,
    `${id ? `<button class="btn danger" style="margin-right:auto" onclick="delIngredient('${id}')">Hapus</button>` : ''}<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="saveIngredient('${id || ''}')">Simpan</button>`);
}
function saveIngredient(id) {
  const name = $('g-name').value.trim(), unit = $('g-unit').value.trim();
  if (!name || !unit) { toast('Nama dan satuan wajib', 'warn'); return; }
  if (ings().some((x) => x.name.toLowerCase() === name.toLowerCase() && x.id !== id)) { toast('Nama bahan sudah ada', 'warn'); return; }
  const data = { name, unit, min: dec($('g-min').value), cost: dec($('g-cost').value) };
  if (id) { Object.assign(ingById(id), data); log('Ubah bahan', name); }
  else { ings().push({ id: uid('ing'), stock: dec($('g-stock').value), ...data }); log('Tambah bahan', `${name} (${unit})`); }
  save(); closeModal(); renderPage(); toast('Tersimpan', 'ok');
}
function delIngredient(id) {
  const g = ingById(id); const used = items().filter((i) => hasRecipe(i) && i.recipe.some((r) => r.ingId === id));
  if (used.length) { toast(`Masih dipakai di resep: ${used.map((i) => i.name).join(', ')}`, 'warn'); return; }
  if (!confirm(`Hapus bahan ${g.name}?`)) return;
  S.ingredients[S.pkg] = ings().filter((x) => x.id !== id); log('Hapus bahan', g.name); save(); closeModal(); renderPage();
}

