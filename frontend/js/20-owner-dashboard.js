/* ====================================================================
   Universal Cashier — frontend
   20-owner-dashboard.js
   Owner dashboard: revenue, charts, best sellers, floor view
   ==================================================================== */

/* =====================================================================
   OWNER — DASHBOARD
   ===================================================================== */
function txIn(from, to = Infinity) { return S.tx.filter((t) => t.pkg === S.pkg && t.at >= from && t.at < to && t.status !== 'voided'); }
function dashPage() {
  const today = txIn(startOfDay()); const omset = today.reduce((a, t) => a + t.total, 0);
  const yest = txIn(startOfDay() - 86400000, startOfDay(Date.now() - 86400000) + (Date.now() - startOfDay())).reduce((a, t) => a + t.total, 0);
  const delta = yest ? Math.round((omset - yest) / yest * 100) : 0;
  const lows = lowList();
  const pend = S.requests.filter((r) => r.status === 'pending' && r.pkg === S.pkg);
  const unver = S.shifts.filter((s) => s.pkg === S.pkg && s.closeAt && !s.verified);
  const sh0 = activeShift(); const sh = sh0 && sh0.pkg === S.pkg ? sh0 : null;
  // 7 days
  const days = Array.from({ length: 7 }, (_, i) => { const d = startOfDay() - (6 - i) * 86400000; const v = txIn(d, d + 86400000).reduce((a, t) => a + t.total, 0); return { label: i === 6 ? 'Hari ini' : new Date(d).toLocaleDateString('id-ID', { weekday: 'short' }), value: v, tip: dshort(d) + ': ' + rp(v), hl: i === 6 }; });
  const hours = Array.from({ length: 15 }, (_, i) => { const h = 8 + i; const v = today.filter((t) => new Date(t.at).getHours() === h).reduce((a, t) => a + t.total, 0); return { label: h % 2 === 0 ? String(h) : '', value: v, tip: `${pad(h)}:00–${pad(h + 1)}:00 · ${rp(v)}` }; });
  const cash = today.filter((t) => t.method === 'cash').reduce((a, t) => a + t.total, 0), qris = omset - cash;
  // top items (7 days)
  const agg = {}; txIn(startOfDay() - 6 * 86400000).forEach((t) => t.lines.forEach((l) => { if (!l.itemId) return; agg[l.name] = (agg[l.name] || 0) + l.qty; }));
  const top = Object.entries(agg).sort((a, b) => b[1] - a[1]).slice(0, 6);
  const svc = S.pkg === 'service';
  const activeN = svc ? S.sessions.length : 0, usable = S.stations.filter((s) => !s.maint).length;
  const rentalRev = svc ? today.filter((t) => t.kind === 'rental').reduce((a, t) => a + t.lines.filter((l) => !l.itemId).reduce((x, l) => x + l.total, 0), 0) : 0;
  return gettingStarted() + `
    <div class="grid g4">
      <div class="card kpi"><div class="small muted">Omset hari ini</div><div class="v">${rp(omset)}</div><div class="s">${yest ? `${delta >= 0 ? '▲' : '▼'} ${Math.abs(delta)}% vs kemarin jam yang sama` : 'Belum ada pembanding'}</div></div>
      <div class="card kpi"><div class="small muted">Transaksi</div><div class="v">${today.length}</div><div class="s">Rata-rata ${rp(today.length ? omset / today.length : 0)}</div></div>
      ${svc ? `<div class="card kpi"><div class="small muted">Stasiun aktif</div><div class="v">${activeN}/${usable}</div><div class="s">Sewa hari ini ${rp(rentalRev)}</div></div>` : `<div class="card kpi"><div class="small muted">Shift berjalan</div><div class="v" style="font-size:20px">${sh ? esc(sh.cashier) : '—'}</div><div class="s">${sh ? 'Sejak ' + hm(sh.openAt) + ' · kas awal ' + rp(sh.openCash) : 'Tidak ada shift terbuka'}</div></div>`}
      <div class="card kpi"><div class="small muted">Stok menipis</div><div class="v" style="${lows.length ? '-webkit-text-fill-color:var(--warn);color:var(--warn)' : ''}">${lows.length}</div><div class="s">${lows.length ? lows.slice(0, 2).map((i) => esc(i.name)).join(', ') + (lows.length > 2 ? '…' : '') : 'Semua aman'}</div></div>
    </div>
    ${pend.length || unver.length ? `<div class="row wrap mt">${pend.length ? `<button class="note warn" style="cursor:pointer" onclick="go('approvals')"><b>${pend.length}</b> permintaan void/refund menunggu persetujuan →</button>` : ''}${unver.length ? `<button class="note" style="cursor:pointer" onclick="UI.rtab='shifts';go('reports')"><b>${unver.length}</b> tutup shift belum diverifikasi →</button>` : ''}</div>` : ''}
    <div class="grid g2 mt">
      <div class="card"><div class="card-h"><h2>Omset 7 hari</h2><span class="small muted">${rp(days.reduce((a, d) => a + d.value, 0))}</span></div>${bars(days)}</div>
      <div class="card"><div class="card-h"><h2>Omset per jam · hari ini</h2><span class="small muted">08:00–23:00</span></div>${bars(hours)}</div>
    </div>
    <div class="grid g3 mt" style="grid-template-columns:1fr 1.3fr 1fr">
      <div class="card"><div class="card-h"><h2>Metode bayar · hari ini</h2></div>
        ${omset ? `<div class="mix"><i style="width:${cash / omset * 100}%;background:var(--series-1)" data-tip="Tunai ${rp(cash)}"></i><i style="width:${qris / omset * 100}%;background:var(--series-2)" data-tip="QRIS ${rp(qris)}"></i></div>
        <div class="col mt small"><div class="row between"><span class="row"><span class="sw" style="background:var(--series-1)"></span>Tunai</span><span class="money">${rp(cash)} · ${Math.round(cash / omset * 100)}%</span></div><div class="row between"><span class="row"><span class="sw" style="background:var(--series-2)"></span>QRIS</span><span class="money">${rp(qris)} · ${Math.round(qris / omset * 100)}%</span></div></div>` : '<div class="empty">Belum ada transaksi.</div>'}
      </div>
      <div class="card"><div class="card-h"><h2>Terlaris · 7 hari</h2><span class="small muted">qty</span></div>${top.length ? top.map(([n, q]) => `<div class="hbar"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(n)}</span><div class="track"><i style="width:${q / top[0][1] * 100}%" data-tip="${esc(n)}: ${q}"></i></div><span class="r num" style="text-align:right">${q}</span></div>`).join('') : '<div class="empty">—</div>'}</div>
      <div class="card"><div class="card-h"><h2>Stok menipis</h2><button class="btn sm" onclick="go('ostock')">Restock</button></div>${lows.length ? lows.map((i) => `<div class="row between" style="padding:6px 0;border-bottom:1px dashed var(--border)"><span>${esc(i.name)}</span><span>${stockBadge(i)} <b class="num">${fq(i.stock)}</b>${i.unit ? ` <span class="small muted">${esc(i.unit)}</span>` : ''}</span></div>`).join('') : '<div class="empty">Semua stok aman.</div>'}</div>
    </div>
    ${svc ? `<div class="card mt"><div class="card-h"><h2>Lantai saat ini</h2><span class="small muted">read-only · operator yang mengelola sesi</span></div><div class="stations" style="pointer-events:none">${S.stations.map(stCard).join('')}</div></div>` : ''}
    <div class="card mt flush"><div class="card-h" style="padding:16px 16px 0"><h2>Tutup shift terakhir</h2><button class="btn sm" onclick="UI.rtab='shifts';go('reports')">Semua</button></div>${shiftTable(S.shifts.filter((s) => s.pkg === S.pkg && s.closeAt).slice(-5).reverse())}</div>`;
}
function bars(data) {
  const max = Math.max(1, ...data.map((d) => d.value)); const nice = niceMax(max);
  return `<div class="bars">${[0.5, 1].map((f) => `<div class="gl" style="bottom:${f * 100}%"></div>`).join('')}${data.map((d) => `<div class="b ${d.hl === false ? 'dim' : ''}" data-tip="${esc(d.tip)}"><i style="height:${d.value / nice * 100}%"></i></div>`).join('')}</div>
    <div class="xlab">${data.map((d) => `<span>${esc(d.label)}</span>`).join('')}</div><div class="small faint" style="margin-top:4px">Garis putus-putus: ${rpk(nice / 2)} dan ${rpk(nice)}</div>`;
}
function niceMax(v) { const p = Math.pow(10, Math.floor(Math.log10(v))); const n = v / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; }
function shiftTable(list) {
  return `<div class="scroll-x"><table class="t"><thead><tr><th>Kasir</th><th>Waktu</th><th class="r">Kas awal</th><th class="r">Tunai</th><th class="r">QRIS</th><th class="r">Seharusnya</th><th class="r">Dihitung</th><th class="r">Selisih</th><th>Catatan</th><th></th></tr></thead><tbody>
  ${list.length ? list.map((s) => `<tr><td><b>${esc(s.cashier)}</b></td><td class="small num">${dshort(s.openAt)} ${hm(s.openAt)}–${hm(s.closeAt)}</td><td class="r money">${rp(s.openCash)}</td><td class="r money">${rp(s.cashSales)}</td><td class="r money">${rp(s.qrisSales)}</td><td class="r money">${rp(s.expectedCash)}</td><td class="r money">${rp(s.countedCash)}</td>
    <td class="r"><b class="money" style="color:${s.variance ? 'var(--danger)' : 'var(--ok)'}">${s.variance > 0 ? '+' : ''}${rp(s.variance)}</b></td><td class="small" style="max-width:220px">${esc(s.note || '—')}</td>
    <td class="r">${s.verified ? '<span class="badge ok">Terverifikasi</span>' : isOwner() ? `<button class="btn sm primary" onclick="verifyShift('${s.id}')">Verifikasi</button>` : '<span class="badge">Belum</span>'}</td></tr>`).join('') : '<tr><td colspan="10" class="empty">Belum ada.</td></tr>'}</tbody></table></div>`;
}
function verifyShift(id) { const s = S.shifts.find((x) => x.id === id); s.verified = true; s.verifiedAt = Date.now(); log('Verifikasi tutup shift', `Shift ${s.cashier} ${dshort(s.openAt)} — selisih ${rp(s.variance)}`); save(); renderPage(); toast('Tutup shift diverifikasi', 'ok'); }

/* Cold start: a short checklist until the basics exist. Disappears once done. */
function gettingStarted() {
  const svc = S.pkg === 'service';
  const steps = [
    [items().length > 0, svc ? 'Tambah menu snack & minuman' : 'Tambah produk & harga', 'products'],
    ...(svc ? [
      [S.stations.length > 0, 'Tambah stasiun PS / meja biliar', 'products'],
      [['ps', 'billiard'].some((k) => S.rates[k].reguler || S.rates[k].vip), 'Atur tarif per jam', 'products'],
    ] : []),
    [staffIn(S.pkg).some((s) => s.active), 'Tambah kasir + PIN', 'staff'],
    [!!brand().qris, 'Unggah gambar QRIS toko', 'settings'],
  ];
  if (steps.every((x) => x[0])) return '';
  const done = steps.filter((x) => x[0]).length;
  return `<div class="card mb"><div class="card-h"><h2>Mulai di sini</h2><span class="small muted">${done}/${steps.length} selesai · ${svc ? 'Service' : 'Store'} Package</span></div>
    <div class="col">${steps.map(([ok, label, page]) => `<button class="row between nav-step" style="text-align:left;padding:8px 0;background:none;border:0;border-bottom:1px solid var(--border);color:inherit;cursor:pointer" onclick="go('${page}')"><span>${ok ? '✅' : '⬜'} ${label}</span><span class="small muted">${ok ? 'Selesai' : 'Buka →'}</span></button>`).join('')}</div></div>`;
}
