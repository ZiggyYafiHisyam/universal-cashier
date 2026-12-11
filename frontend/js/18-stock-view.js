/* ====================================================================
   Universal Cashier — frontend
   18-stock-view.js
   Cashier read-only stock page
   ==================================================================== */

/* =====================================================================
   STOCK (cashier read-only)
   ===================================================================== */
function stockPage() {
  const q = UI.prodQ.toLowerCase();
  const list = items().filter((i) => !q || i.name.toLowerCase().includes(q)).slice().sort((a, b) => (stockOf(a) - a.min) - (stockOf(b) - b.min));
  const low = lowList().length;
  return `<div class="row between wrap mb"><div class="note small">Kasir hanya melihat stok. Restock & stock opname dilakukan Owner. ${low ? `<b style="color:var(--warn)">${low} item menipis.</b>` : ''}</div>
    <input class="in" style="max-width:260px" placeholder="Cari produk" value="${esc(UI.prodQ)}" oninput="UI.prodQ=this.value;$('stk').innerHTML=stockRows()"></div>
    <div class="card flush scroll-x"><table class="t"><thead><tr><th>Produk</th><th>Kategori</th><th>Barcode</th><th class="r">Harga</th><th class="r">Stok</th><th class="r">Min.</th><th>Status</th></tr></thead><tbody id="stk">${stockRows(list)}</tbody></table></div>
    ${ings().length ? `<h2 class="mt2 mb">Bahan baku</h2><div class="card flush scroll-x"><table class="t"><thead><tr><th>Bahan</th><th class="r">Stok</th><th class="r">Min.</th><th>Status</th></tr></thead><tbody>${ings().slice().sort((a, b) => (a.stock - a.min) - (b.stock - b.min)).map((g) => `<tr><td><b>${esc(g.name)}</b></td><td class="r"><b class="num">${fq(g.stock)}</b> <span class="small muted">${esc(g.unit)}</span></td><td class="r muted num">${fq(g.min)}</td><td>${stockBadge(g)}</td></tr>`).join('')}</tbody></table></div>` : ''}`;
}
function stockRows(list) {
  const q = UI.prodQ.toLowerCase();
  list = list || items().filter((i) => !q || i.name.toLowerCase().includes(q)).slice().sort((a, b) => (stockOf(a) - a.min) - (stockOf(b) - b.min));
  return list.map((i) => `<tr><td><b>${esc(i.name)}</b>${hasRecipe(i) ? ' <span class="badge" title="Stok dihitung dari bahan baku">Resep</span>' : ''}</td><td class="muted">${esc(i.cat)}</td><td class="num small muted">${i.barcode || '—'}</td><td class="r money">${rp(i.price)}</td><td class="r"><b class="num">${stockOf(i)}</b></td><td class="r muted num">${i.min}</td><td>${stockBadge({ stock: stockOf(i), min: i.min })}</td></tr>`).join('');
}
const stockBadge = (i) => i.stock <= 0 ? '<span class="badge danger">Habis</span>' : i.stock <= i.min ? '<span class="badge warn">Menipis</span>' : '<span class="badge ok">Aman</span>';

