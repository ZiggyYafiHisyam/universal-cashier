/* ====================================================================
   Universal Cashier — frontend
   24-owner-stock.js
   Owner: restock + stock opname
   ==================================================================== */

/* =====================================================================
   OWNER — STOCK & OPNAME
   ===================================================================== */
function ownerStockPage() {
  const recent = S.restocks.filter((r) => r.pkg === S.pkg).slice(-6).reverse();
  return `<div class="grid g2" style="align-items:start">
    <div class="card"><h2>Restock barang masuk</h2><p class="small muted">Catat kiriman dari supplier. Stok bertambah langsung.</p>
      <div class="field mt"><label class="lbl" for="rs-item">Produk</label><select class="in" id="rs-item"><optgroup label="Produk">${items().filter((i) => !hasRecipe(i)).sort((a, b) => (a.stock - a.min) - (b.stock - b.min)).map((i) => `<option value="${i.id}">${esc(i.name)} — stok ${i.stock}${i.stock <= i.min ? ' (menipis)' : ''}</option>`).join('')}</optgroup>${ings().length ? `<optgroup label="Bahan baku">${ings().slice().sort((a, b) => (a.stock - a.min) - (b.stock - b.min)).map((g) => `<option value="${g.id}">${esc(g.name)} — ${fq(g.stock)} ${esc(g.unit)}${g.stock <= g.min ? ' (menipis)' : ''}</option>`).join('')}</optgroup>` : ''}</select></div>
      <div class="grid g3"><div class="field"><label class="lbl" for="rs-qty">Jumlah (pcs / satuan bahan)</label><input class="in" id="rs-qty" inputmode="decimal"></div><div class="field"><label class="lbl" for="rs-cost">Total harga beli</label><input class="in" id="rs-cost" inputmode="numeric" placeholder="opsional"></div><div class="field"><label class="lbl" for="rs-sup">Supplier</label><input class="in" id="rs-sup" placeholder="opsional"></div></div>
      <button class="btn primary" onclick="doRestock()">Simpan restock</button>
      <h3 class="mt2">Restock terakhir</h3>${recent.length ? recent.map((r) => `<div class="row between small" style="padding:6px 0;border-bottom:1px dashed var(--border)"><span>${esc(r.name)} <b>+${r.qty}</b> <span class="muted">${esc(r.supplier || '')}</span></span><span class="muted">${dshort(r.at)}</span></div>`).join('') : '<p class="small muted">Belum ada.</p>'}
    </div>
    <div class="card flush"><div class="card-h" style="padding:16px 16px 0"><div><h2>Selisih Stock</h2><p class="small muted" style="margin:2px 0 0">Isi jumlah fisik hanya untuk item yang dihitung. Selisih tercatat.</p></div><button class="btn primary sm" onclick="saveOpname()">Simpan Perubahan</button></div>
      <div class="scroll-x" style="max-height:560px;overflow-y:auto"><table class="t"><thead><tr><th>Produk</th><th class="r">Sistem</th><th class="r" style="width:110px">Fisik</th><th class="r">Selisih</th></tr></thead><tbody>
      ${items().filter((i) => !hasRecipe(i)).map((i) => `<tr><td>${esc(i.name)} ${i.stock <= i.min ? stockBadge(i) : ''}</td><td class="r num">${i.stock}</td><td class="r"><input class="in" data-op="${i.id}" inputmode="numeric" style="text-align:center" oninput="opDiff(this,${i.stock})"></td><td class="r num" data-opd="${i.id}">—</td></tr>`).join('')}
      ${ings().length ? `<tr><th colspan="4">Bahan baku</th></tr>` + ings().map((g) => `<tr><td>${esc(g.name)} <span class="small muted">(${esc(g.unit)})</span> ${g.stock <= g.min ? stockBadge(g) : ''}</td><td class="r num">${fq(g.stock)}</td><td class="r"><input class="in" data-op="${g.id}" inputmode="decimal" style="text-align:center" oninput="opDiff(this,${g.stock})"></td><td class="r num" data-opd="${g.id}">—</td></tr>`).join('') : ''}
      </tbody></table></div><div style="padding:12px 16px"><input class="in" id="op-note" placeholder="Catatan opname (mis. 2 Oreo rusak kemasan)"></div></div>
  </div>`;
}
function opDiff(el, sys) { const d = el.value === '' ? null : Math.round((dec(el.value) - sys) * 1000) / 1000; const c = document.querySelector(`[data-opd="${el.dataset.op}"]`); c.textContent = d === null ? '—' : (d > 0 ? '+' : '') + fq(d); c.style.color = d ? 'var(--danger)' : d === 0 ? 'var(--ok)' : ''; }
function doRestock() {
  const it = stockRef($('rs-item').value); const isIng = !!ingById(it.id); const qty = isIng ? dec($('rs-qty').value) : num($('rs-qty').value); if (!(qty > 0)) { toast('Isi jumlah', 'warn'); return; }
  it.stock = Math.round((it.stock + qty) * 1000) / 1000; S.restocks.push({ id: uid('rs'), at: Date.now(), pkg: S.pkg, itemId: it.id, name: it.name, qty, supplier: $('rs-sup').value.trim(), cost: num($('rs-cost').value), by: 'Owner' });
  const u = isIng ? ' ' + it.unit : '';
  log('Restock', `${it.name} +${fq(qty)}${u}${$('rs-sup').value ? ' (' + $('rs-sup').value.trim() + ')' : ''}`); queue('restock', it.id); save(); renderPage(); toast(`${it.name} +${fq(qty)}${u} · stok ${fq(it.stock)}${u}`, 'ok');
}
function saveOpname() {
  const rows = [...document.querySelectorAll('[data-op]')].filter((i) => i.value !== ''); if (!rows.length) { toast('Belum ada jumlah fisik yang diisi', 'warn'); return; }
  const note = $('op-note').value.trim(); let changed = 0;
  rows.forEach((i) => { const it = stockRef(i.dataset.op); const phys = ingById(it.id) ? dec(i.value) : num(i.value); const diff = Math.round((phys - it.stock) * 1000) / 1000; S.opnames.push({ id: uid('op'), at: Date.now(), pkg: S.pkg, itemId: it.id, name: it.name, system: it.stock, physical: phys, diff, note, by: 'Owner' }); if (diff) changed++; it.stock = phys; });
  log('Stock opname', `${rows.length} item dihitung, ${changed} selisih${note ? ' — ' + note : ''}`); queue('opname', ''); save(); renderPage(); toast(`Opname tersimpan: ${rows.length} item, ${changed} selisih`, changed ? 'warn' : 'ok');
}

