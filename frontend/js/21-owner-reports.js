/* ====================================================================
   Universal Cashier — frontend
   21-owner-reports.js
   Owner reports: ranges, CSV export, print/PDF
   ==================================================================== */

/* =====================================================================
   OWNER — REPORTS
   ===================================================================== */
function rangeBounds() { const t = startOfDay(); return UI.range === 'today' ? [t, Infinity] : UI.range === '7d' ? [t - 6 * 86400000, Infinity] : [t - 29 * 86400000, Infinity]; }
function reportsPage() {
  const [from] = rangeBounds();
  const tx = S.tx.filter((t) => t.pkg === S.pkg && t.at >= from);
  const ok = tx.filter((t) => t.status !== 'voided');
  const omset = ok.reduce((a, t) => a + t.total, 0), disc = ok.reduce((a, t) => a + (t.disc || 0), 0);
  const shifts = S.shifts.filter((s) => s.pkg === S.pkg && s.closeAt && s.closeAt >= from).reverse();
  const varSum = shifts.reduce((a, s) => a + s.variance, 0);
  const stockLog = [...S.restocks.filter((r) => r.pkg === S.pkg && r.at >= from).map((r) => ({ ...r, kind: 'Restock' })), ...S.opnames.filter((r) => r.pkg === S.pkg && r.at >= from).map((r) => ({ ...r, kind: 'Opname' }))].sort((a, b) => b.at - a.at);
  return `<div class="row between wrap mb">
      <div class="seg">${[['today', 'Hari ini'], ['7d', '7 hari'], ['30d', '30 hari']].map(([k, l]) => `<button class="${UI.range === k ? 'on' : ''}" onclick="UI.range='${k}';renderPage()">${l}</button>`).join('')}</div>
      <div class="row"><button class="btn" onclick="exportCSV()">Ekspor Excel (CSV)</button><button class="btn" onclick="printReport()">Cetak / PDF</button></div>
    </div>
    <div class="grid g4">
      <div class="card kpi"><div class="small muted">Omset</div><div class="v">${rp(omset)}</div><div class="s">${ok.length} transaksi</div></div>
      <div class="card kpi"><div class="small muted">Tunai / QRIS</div><div class="v" style="font-size:18px">${rpk(ok.filter((t) => t.method === 'cash').reduce((a, t) => a + t.total, 0))} / ${rpk(ok.filter((t) => t.method === 'qris').reduce((a, t) => a + t.total, 0))}</div><div class="s">Diskon diberikan ${rp(disc)}</div></div>
      <div class="card kpi"><div class="small muted">Void</div><div class="v">${tx.filter((t) => t.status === 'voided').length}</div><div class="s">${rp(tx.filter((t) => t.status === 'voided').reduce((a, t) => a + t.total, 0))}</div></div>
      <div class="card kpi"><div class="small muted">Total selisih kas</div><div class="v" style="color:${varSum ? 'var(--danger)' : 'var(--ok)'}">${varSum > 0 ? '+' : ''}${rp(varSum)}</div><div class="s">${shifts.length} tutup shift</div></div>
    </div>
    <div class="row mt mb"><div class="seg">${[['tx', 'Transaksi'], ['shifts', 'Tutup Shift'], ['stock', 'Restock & Opname']].map(([k, l]) => `<button class="${UI.rtab === k ? 'on' : ''}" onclick="UI.rtab='${k}';renderPage()">${l}</button>`).join('')}</div></div>
    <div class="card flush">${UI.rtab === 'shifts' ? shiftTable(shifts) : UI.rtab === 'stock' ? `<div class="scroll-x"><table class="t"><thead><tr><th>Waktu</th><th>Jenis</th><th>Produk</th><th class="r">Qty / Selisih</th><th>Keterangan</th><th>Oleh</th></tr></thead><tbody>${stockLog.length ? stockLog.map((r) => `<tr><td class="small num">${dfull(r.at)}</td><td><span class="badge ${r.kind === 'Restock' ? 'ok' : 'info'}">${r.kind}</span></td><td>${esc(r.name)}</td><td class="r num">${r.kind === 'Restock' ? '+' + r.qty : (r.diff > 0 ? '+' : '') + r.diff + ` <span class="muted small">(${r.system}→${r.physical})</span>`}</td><td class="small">${r.kind === 'Restock' ? esc(r.supplier || '—') + (r.cost ? ' · ' + rp(r.cost) : '') : esc(r.note || '—')}</td><td class="small">${esc(r.by)}</td></tr>`).join('') : '<tr><td colspan="6" class="empty">Belum ada.</td></tr>'}</tbody></table></div>` : `
      <div class="scroll-x"><table class="t"><thead><tr><th>Kode</th><th>Waktu</th><th>Kasir</th><th>Rincian</th><th>Metode</th><th class="r">Total</th><th>Status</th></tr></thead><tbody>
      ${tx.slice().reverse().slice(0, 300).map((t) => `<tr><td class="num"><b>${t.code}</b></td><td class="small num">${dshort(t.at)} ${hm(t.at)}</td><td>${esc(t.cashier)}</td><td class="small" style="max-width:320px">${esc(t.station ? t.station + ' · ' : '')}${esc(t.lines.map((l) => (l.qty > 1 ? l.qty + '× ' : '') + l.name).join(', '))}</td><td><span class="badge">${t.method === 'cash' ? 'Tunai' : 'QRIS'}</span></td><td class="r money"><b>${rp(t.total)}</b></td><td>${t.status === 'paid' ? '<span class="badge ok">Lunas</span>' : t.status === 'voided' ? '<span class="badge danger">Void</span>' : '<span class="badge warn">Menunggu</span>'}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">Belum ada transaksi.</td></tr>'}
      </tbody></table></div>`}</div>`;
}
function exportCSV() {
  const [from] = rangeBounds(); let rows;
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  if (UI.rtab === 'shifts') { rows = [['Kasir', 'Buka', 'Tutup', 'Kas awal', 'Tunai', 'QRIS', 'Seharusnya', 'Dihitung', 'Selisih', 'Catatan', 'Verifikasi']]; S.shifts.filter((s) => s.pkg === S.pkg && s.closeAt && s.closeAt >= from).forEach((s) => rows.push([s.cashier, dfull(s.openAt), dfull(s.closeAt), s.openCash, s.cashSales, s.qrisSales, s.expectedCash, s.countedCash, s.variance, s.note, s.verified ? 'Ya' : 'Belum'])); }
  else if (UI.rtab === 'stock') { rows = [['Waktu', 'Produk', 'Jumlah/Selisih', 'Ket', 'Oleh']]; S.restocks.filter((r) => r.pkg === S.pkg && r.at >= from).forEach((r) => rows.push([dfull(r.at), r.name, '+' + r.qty, 'Restock ' + (r.supplier || ''), r.by])); S.opnames.filter((r) => r.pkg === S.pkg && r.at >= from).forEach((r) => rows.push([dfull(r.at), r.name, r.diff, 'Opname ' + (r.note || ''), r.by])); }
  else { rows = [['Kode', 'Tanggal', 'Jam', 'Kasir', 'Jenis', 'Stasiun', 'Item', 'Subtotal', 'Diskon', 'Total', 'Metode', 'Status']]; S.tx.filter((t) => t.pkg === S.pkg && t.at >= from).forEach((t) => rows.push([t.code, new Date(t.at).toLocaleDateString('id-ID'), hm(t.at), t.cashier, t.kind === 'rental' ? 'Sewa' : 'Penjualan', t.station, t.lines.map((l) => l.qty + 'x ' + l.name).join('; '), t.sub, t.disc, t.total, t.method === 'cash' ? 'Tunai' : 'QRIS', t.status])); }
  const csv = '﻿' + rows.map((r) => r.map(cell).join(';')).join('\r\n');
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = `laporan-${S.pkg}-${UI.rtab}-${UI.range}-${dkey(Date.now())}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  log('Ekspor laporan', `${UI.rtab} · ${UI.range}`); save(); toast('File CSV diunduh (bisa dibuka di Excel)', 'ok');
}
function printReport() {
  const [from] = rangeBounds(); const tx = S.tx.filter((t) => t.pkg === S.pkg && t.at >= from && t.status !== 'voided');
  const omset = tx.reduce((a, t) => a + t.total, 0); const cash = tx.filter((t) => t.method === 'cash').reduce((a, t) => a + t.total, 0);
  const shifts = S.shifts.filter((s) => s.pkg === S.pkg && s.closeAt && s.closeAt >= from);
  const lbl = { today: 'Hari ini', '7d': '7 hari terakhir', '30d': '30 hari terakhir' }[UI.range];
  const b = brand();
  printHTML(`<div class="report" style="font:12px/1.5 Arial,sans-serif;padding:16px"><div style="display:flex;gap:12px;align-items:center">${b.logo ? `<img src="${esc(b.logo)}" alt="" style="height:44px;max-width:120px;object-fit:contain">` : ''}<div><h2 style="margin:0">${esc(bizName())} — Laporan ${lbl}</h2>${b.address || b.phone ? `<div>${esc([b.address, b.phone].filter(Boolean).join(' · '))}</div>` : ''}</div></div><p>Dicetak ${dfull(Date.now())}</p>
    <table style="border-collapse:collapse;width:100%;margin:10px 0" border="1" cellpadding="6"><tr><td>Omset</td><td>${rp(omset)}</td><td>Transaksi</td><td>${tx.length}</td></tr><tr><td>Tunai</td><td>${rp(cash)}</td><td>QRIS</td><td>${rp(omset - cash)}</td></tr></table>
    <h3>Tutup shift</h3><table style="border-collapse:collapse;width:100%" border="1" cellpadding="5"><tr><th>Kasir</th><th>Tanggal</th><th>Seharusnya</th><th>Dihitung</th><th>Selisih</th><th>Catatan</th></tr>${shifts.map((s) => `<tr><td>${esc(s.cashier)}</td><td>${dshort(s.openAt)}</td><td>${rp(s.expectedCash)}</td><td>${rp(s.countedCash)}</td><td>${rp(s.variance)}</td><td>${esc(s.note || '')}</td></tr>`).join('')}</table>
    <h3>Stok menipis</h3><p>${lowList().map((i) => `${esc(i.name)} (${fq(i.stock)}${i.unit ? ' ' + esc(i.unit) : ''})`).join(', ') || 'Tidak ada'}</p></div>`);
}

