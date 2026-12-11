/* ====================================================================
   Universal Cashier — frontend
   19-shift-close.js
   Close shift: expected vs counted cash, variance note
   ==================================================================== */

/* =====================================================================
   CLOSE SHIFT
   ===================================================================== */
function shiftNumbers(sh) {
  const tx = S.tx.filter((t) => t.shiftId === sh.id);
  const paid = tx.filter((t) => t.status === 'paid' || t.status === 'void_pending');
  const cash = paid.filter((t) => t.method === 'cash').reduce((a, t) => a + t.total, 0);
  const qris = paid.filter((t) => t.method === 'qris').reduce((a, t) => a + t.total, 0);
  const voided = tx.filter((t) => t.status === 'voided');
  const voidCash = voided.filter((t) => t.method === 'cash').reduce((a, t) => a + t.total, 0);
  return { tx, count: paid.length, cash, qris, voided, voidCash, pending: tx.filter((t) => t.status === 'void_pending').length, expected: sh.openCash + cash };
}
function closePage() {
  const sh = activeShift(); const n = shiftNumbers(sh);
  const running = S.pkg === 'service' ? S.sessions.length : 0;
  const held = S.held.filter((h) => h.pkg === S.pkg).length;
  return `<div class="grid g2" style="align-items:start">
    <div class="card">
      <h2>Ringkasan shift ${esc(sh.cashier)}</h2><p class="small muted">Dibuka ${dfull(sh.openAt)}</p>
      <table class="t mt"><tbody>
        <tr><td>Kas awal</td><td class="r money">${rp(sh.openCash)}</td></tr>
        <tr><td>Penjualan tunai</td><td class="r money">${rp(n.cash)}</td></tr>
        <tr><td>Penjualan QRIS <span class="small muted">(tidak masuk laci)</span></td><td class="r money">${rp(n.qris)}</td></tr>
        <tr><td>Jumlah transaksi</td><td class="r num">${n.count}</td></tr>
        <tr><td>Void disetujui</td><td class="r money">${n.voided.length} · ${rp(n.voided.reduce((a, t) => a + t.total, 0))}</td></tr>
        <tr><td><b>Total omset shift</b></td><td class="r"><b class="money">${rp(n.cash + n.qris)}</b></td></tr>
        <tr><td><b>Uang seharusnya di laci</b></td><td class="r"><b class="money">${rp(n.expected)}</b></td></tr>
      </tbody></table>
      ${n.pending ? `<div class="note warn mt small">${n.pending} permintaan void masih menunggu Owner — tetap dihitung sebagai uang masuk sampai disetujui.</div>` : ''}
      ${running ? `<div class="note warn mt small">${running} sesi stasiun masih berjalan. Sesi tetap jalan dan akan ditagih oleh shift berikutnya.</div>` : ''}
      ${held ? `<div class="note warn mt small">${held} pesanan ditahan masih ada dan akan terbawa ke shift berikutnya.</div>` : ''}
    </div>
    <div class="card">
      <h2>Hitung uang di laci</h2><p class="small muted">Masukkan jumlah lembar/keping per pecahan.</p>
      <div class="denoms mt">${denomInputs('c', 'updClose()')}</div>
      <div class="sum mt">
        <div class="row"><span class="muted">Uang dihitung</span><b class="money" id="cTotal">Rp 0</b></div>
        <div class="row"><span class="muted">Seharusnya</span><span class="money">${rp(n.expected)}</span></div>
        <div class="row total"><span>Selisih</span><span class="money" id="cVar">—</span></div>
      </div>
      <div class="field mt hidden" id="varBox"><label class="lbl" for="cNote">Ada selisih — catatan wajib (terlihat Owner)</label><textarea class="in" id="cNote" placeholder="Jelaskan kemungkinan penyebab selisih"></textarea></div>
      <button class="btn primary block lg mt" onclick="doClose()">Tutup Shift</button>
    </div></div>`;
}
function updClose() {
  const sh = activeShift(); const n = shiftNumbers(sh); const c = readDenoms('c').total; const v = c - n.expected;
  $('cTotal').textContent = rp(c); const el = $('cVar'); el.textContent = (v > 0 ? '+' : v < 0 ? '−' : '') + rp(Math.abs(v)); el.style.color = v === 0 ? 'var(--ok)' : 'var(--danger)';
  $('varBox').classList.toggle('hidden', v === 0);
}
function doClose() {
  const sh = activeShift(); const n = shiftNumbers(sh); const { total, map } = readDenoms('c'); const v = total - n.expected;
  if (!total && !confirm('Uang dihitung Rp 0. Yakin?')) return;
  if (v !== 0 && !$('cNote').value.trim()) { toast('Selisih ≠ 0: isi catatan dulu', 'warn'); $('cNote').focus(); return; }
  if (!confirm(`Tutup shift ${sh.cashier}? Selisih ${rp(v)}.`)) return;
  Object.assign(sh, { closeAt: Date.now(), cashSales: n.cash, qrisSales: n.qris, txCount: n.count, expectedCash: n.expected, countedCash: total, denomsClose: map, variance: v, note: v ? $('cNote').value.trim() : '', verified: false });
  log('Tutup shift', `Selisih ${rp(v)} · omset ${rp(n.cash + n.qris)}`); queue('shift', sh.id);
  S.session = null; save(); toast(v ? `Shift ditutup. Selisih ${rp(v)}` : 'Shift ditutup · kas pas, selisih Rp 0 🎉', v ? 'warn' : 'ok'); render();
  if (!v) celebrate(true);
}

