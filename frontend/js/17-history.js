/* ====================================================================
   Universal Cashier — frontend
   17-history.js
   Transaction history, reprint, void/refund request
   ==================================================================== */

/* =====================================================================
   HISTORY + VOID REQUEST
   ===================================================================== */
function historyPage() {
  const sh = activeShift(); const q = UI.histQ.trim().toLowerCase();
  let list = S.tx.filter((t) => t.pkg === S.pkg);
  if (UI.histFilter === 'shift') list = list.filter((t) => t.shiftId === sh?.id);
  if (UI.histFilter === 'today') list = list.filter((t) => t.at >= startOfDay());
  if (q) list = list.filter((t) => t.code.toLowerCase().includes(q) || t.lines.some((l) => l.name.toLowerCase().includes(q)) || (t.station || '').toLowerCase().includes(q));
  list = list.slice().reverse().slice(0, 200);
  return `<div class="row between wrap mb">
      <div class="seg">${[['shift', 'Shift ini'], ['today', 'Hari ini'], ['all', 'Semua']].map(([k, l]) => `<button class="${UI.histFilter === k ? 'on' : ''}" onclick="UI.histFilter='${k}';renderPage()">${l}</button>`).join('')}</div>
      <input class="in" style="max-width:280px" placeholder="Cari kode / item / stasiun" value="${esc(UI.histQ)}" oninput="UI.histQ=this.value;clearTimeout(window._hq);window._hq=setTimeout(()=>{renderPage();const i=document.querySelector('#page input.in');i.focus();i.setSelectionRange(i.value.length,i.value.length)},250)">
    </div>
    <div class="card flush scroll-x"><table class="t"><thead><tr><th>Kode</th><th>Waktu</th><th>Rincian</th><th>Metode</th><th class="r">Total</th><th>Status</th><th>Sinkron</th><th></th></tr></thead><tbody>
    ${list.length ? list.map((t) => `<tr>
      <td><b class="num">${t.code}</b><div class="small muted">${esc(t.cashier)}</div></td>
      <td class="num">${UI.histFilter === 'all' ? dshort(t.at) + ' ' : ''}${hm(t.at)}</td>
      <td class="small" style="max-width:300px">${esc(t.station ? t.station + ' · ' : '')}${esc(t.lines.map((l) => (l.qty > 1 ? l.qty + '× ' : '') + l.name).join(', '))}</td>
      <td><span class="badge">${t.method === 'cash' ? 'Tunai' : 'QRIS'}</span></td>
      <td class="r"><b class="money">${rp(t.total)}</b></td>
      <td>${t.status === 'paid' ? '<span class="badge ok">Lunas</span>' : t.status === 'voided' ? '<span class="badge danger">Void</span>' : '<span class="badge warn">Menunggu Owner</span>'}</td>
      <td>${txSynced(t) ? '<span class="small" style="color:var(--ok)">✓</span>' : `<span class="small" style="color:var(--warn)">${isOnline() ? 'mengirim' : 'antre'}</span>`}</td>
      <td class="r" style="white-space:nowrap"><button class="btn sm" onclick="showReceipt('${t.id}')">Struk</button> ${t.status === 'paid' && !isOwner() ? `<button class="btn sm danger" onclick="reqVoid('${t.id}')">Ajukan void</button>` : ''}</td>
    </tr>`).join('') : `<tr><td colspan="8" class="empty">Belum ada transaksi.</td></tr>`}
    </tbody></table></div>`;
}
function reqVoid(id) {
  const t = S.tx.find((x) => x.id === id);
  modal('Ajukan void / refund', `<div class="note mb"><b>${t.code}</b> · ${rp(t.total)} · ${t.method === 'cash' ? 'Tunai' : 'QRIS'}<br><span class="small">Kasir tidak bisa membatalkan sendiri. Owner akan menyetujui atau menolak; stok dikembalikan setelah disetujui.</span></div>
    <div class="field"><label class="lbl">Jenis</label><div class="seg" id="v-type"><button class="on" onclick="segPick(this)">Void</button><button onclick="segPick(this)">Refund</button></div></div>
    <div class="field"><label class="lbl" for="v-why">Alasan (wajib)</label><textarea class="in" id="v-why" autofocus placeholder="mis. salah input, pelanggan batal"></textarea></div>`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" onclick="sendVoid('${id}')">Kirim ke Owner</button>`);
}
function sendVoid(id) {
  const why = $('v-why').value.trim(); if (!why) { toast('Alasan wajib diisi', 'warn'); return; }
  const t = S.tx.find((x) => x.id === id); t.status = 'void_pending';
  S.requests.push({ id: uid('rq'), txId: id, type: segVal('v-type'), reason: why, by: S.session.name, at: Date.now(), status: 'pending', pkg: S.pkg });
  log('Ajukan ' + segVal('v-type').toLowerCase(), `${t.code} · ${rp(t.total)} — ${why}`); queue('request', id); save(); closeModal(); renderPage(); toast('Permintaan dikirim ke Owner', 'ok');
}

