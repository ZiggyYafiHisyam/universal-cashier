/* ====================================================================
   Universal Cashier — frontend
   15-payment.js
   Payment modal, cash/QRIS, confirmPayment(), receipts
   ==================================================================== */

/* ---------------- payment ---------------- */
function openPayment(ctx) {
  UI.pay = { ...ctx, method: 'cash' };
  paintPayment();
}
function paintPayment() {
  const p = UI.pay; const total = p.total;
  const quick = [...new Set([total, Math.ceil(total / 10000) * 10000, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000])].filter((v) => v >= total).slice(0, 4);
  modal(p.kind === 'rental' ? 'Pembayaran sewa' : 'Pembayaran', `
    <div class="row between"><span class="muted">Total tagihan</span><b class="money" style="font-size:26px">${rp(total)}</b></div>
    ${p.disc ? `<div class="small muted" style="text-align:right">termasuk diskon ${rp(p.disc)}</div>` : ''}
    <div class="seg mt" style="width:100%"><button style="flex:1" class="${p.method === 'cash' ? 'on' : ''}" onclick="UI.pay.method='cash';paintPayment()">Tunai</button><button style="flex:1" class="${p.method === 'qris' ? 'on' : ''}" onclick="UI.pay.method='qris';paintPayment()">QRIS</button></div>
    ${p.method === 'cash' ? `
      <div class="field mt"><label class="lbl" for="recv">Uang diterima</label><input class="in" id="recv" style="height:46px;font-size:18px" inputmode="numeric" autofocus oninput="payCalc()" onkeydown="if(event.key==='Enter')confirmPayment()" value="${p.recv || ''}"></div>
      <div class="row wrap">${quick.map((v) => `<button class="chip" onclick="$('recv').value=${v};payCalc()">${v === total ? 'Uang pas' : rp(v)}</button>`).join('')}</div>
      <div class="row between mt"><span class="muted">Kembalian</span><b class="money" id="change" style="font-size:20px">—</b></div>` : `
      <div class="mt" style="text-align:center">${qrSVG(p.total)}<div class="small muted mt">QRIS statis · nominal harus <b>${rp(total)}</b></div>
      <div class="note mt small" style="text-align:left">Cek notifikasi di aplikasi merchant sebelum konfirmasi. Tetap bisa dipakai saat internet kasir mati.</div></div>`}`,
    `<button class="btn" onclick="closeModal()">Batal</button><button class="btn primary" id="payBtn" onclick="confirmPayment()">${p.method === 'cash' ? 'Selesaikan' : 'Sudah masuk di aplikasi merchant'}</button>`);
  if (p.method === 'cash') payCalc(); else dispPay();
}
function payCalc() { const v = num($('recv').value); UI.pay.recv = v; dispPay(); const ch = v - UI.pay.total; const el = $('change'); el.textContent = v ? (ch >= 0 ? rp(ch) : 'Kurang ' + rp(-ch)) : '—'; el.style.color = v && ch < 0 ? 'var(--danger)' : ''; $('payBtn').disabled = !(v >= UI.pay.total); }
function qrSVG(seedN) {
  const R = rng(seedN + 7), n = 25, c = 160 / n; let cells = '';
  const finder = (x, y) => `<rect x="${x * c}" y="${y * c}" width="${7 * c}" height="${7 * c}" fill="#111"/><rect x="${(x + 1) * c}" y="${(y + 1) * c}" width="${5 * c}" height="${5 * c}" fill="#fff"/><rect x="${(x + 2) * c}" y="${(y + 2) * c}" width="${3 * c}" height="${3 * c}" fill="#111"/>`;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const inF = (x < 8 && y < 8) || (x > n - 9 && y < 8) || (x < 8 && y > n - 9); if (!inF && R() < .48) cells += `<rect x="${x * c}" y="${y * c}" width="${c}" height="${c}" fill="#111"/>`; }
  return `<svg class="qr" viewBox="0 0 160 160" role="img" aria-label="Kode QRIS contoh">${cells}${finder(0, 0)}${finder(n - 7, 0)}${finder(0, n - 7)}</svg>`;
}
function confirmPayment() {
  const p = UI.pay; if (!p) return;
  if (p.method === 'cash' && !(p.recv >= p.total)) { toast('Uang diterima kurang', 'warn'); return; }
  const sh = activeShift();
  // No open shift can happen for real: the shift was closed on another till,
  // or a merge from the server removed it. Refuse rather than write a
  // transaction with no shift to report it under.
  if (!sh) { toast('Tidak ada shift terbuka — buka shift dulu sebelum menerima pembayaran', 'danger'); closeModal(); render(); return; }
  const t = Date.now();
  const tx = { id: uid('tx'), code: nextCode(p.method, t), at: t, pkg: S.pkg, shiftId: sh.id, cashier: S.session.name, kind: p.kind,
    lines: p.lines.map((l) => ({ itemId: l.itemId, name: l.name, qty: l.qty, price: l.itemId ? unitPrice(itemById(l.itemId)) : l.price, total: lineTotal(l), mods: l.mods || '', note: l.note || '', fnb: !!l.fnb })),
    sub: p.sub, disc: p.disc, total: p.total, method: p.method, paid: p.method === 'cash' ? p.recv : p.total, status: 'paid', synced: false,
    orderType: p.kind === 'sale' && items().some((i) => i.fnb) && S.pkg === 'store' ? UI.orderType : '', table: p.kind === 'sale' ? UI.table : '', station: p.station || '', minutes: p.minutes || 0 };
  // automatic stock sync (sale lines only; tab items were deducted when added)
  // recipe items deduct their ingredients; the exact moves are kept so a void returns the same amounts
  if (p.kind === 'sale') { tx.moves = needsOf(tx.lines); moveStock(tx.moves, -1); }
  S.tx.push(tx); queue('tx', tx.id);
  log(p.kind === 'rental' ? 'Selesai sewa' : 'Transaksi', `${tx.code} · ${rp(tx.total)} · ${p.method.toUpperCase()}`);
  if (p.kind === 'sale') {
    if (p.split) { p.lines.forEach((pl) => { const c = UI.cart.find((x) => x.key === pl.key); c.qty -= pl.qty; }); UI.cart = UI.cart.filter((l) => l.qty > 0); }
    else { UI.cart = []; UI.discount = { type: 'pct', val: 0 }; UI.table = ''; }
  }
  if (p.kind === 'rental' && p.sessionId) finishSession(p.sessionId, tx);
  save(); closeModal(); showReceipt(tx.id, p.method === 'cash' ? p.recv - p.total : 0);
  renderPage(); paintSync(); celebrate();
  pushDisplay('done', { total: tx.total, change: p.method === 'cash' ? p.recv - p.total : 0, method: p.method });
  const lows = Object.keys(tx.moves || needsOf(tx.lines)).map(stockRef).filter((r) => r && r.stock <= r.min);
  if (lows.length) setTimeout(() => toast(`Stok menipis: ${[...new Set(lows.map((i) => i.name))].join(', ')}`, 'warn'), 600);
}
function receiptHTML(tx, kitchen = false) {
  const sh = S.shifts.find((s) => s.id === tx.shiftId);
  if (kitchen) {
    const lines = tx.lines.filter((l) => l.fnb);
    return `<div class="receipt"><div class="c"><b>SLIP DAPUR / BAR</b></div><div class="c">${tx.orderType === 'takeaway' ? 'TAKEAWAY' : 'DINE-IN'}${tx.table ? ' · ' + esc(tx.table) : ''}</div><div class="c">${tx.code} · ${hm(tx.at)}</div><hr>
      ${lines.map((l) => `<div><b>${l.qty} × ${esc(l.name)}</b></div>${l.mods ? `<div>&nbsp;&nbsp;- ${esc(l.mods)}</div>` : ''}${l.note ? `<div>&nbsp;&nbsp;* ${esc(l.note)}</div>` : ''}`).join('')}<hr><div class="c">Kasir: ${esc(tx.cashier)}</div></div>`;
  }
  const b = brandOf(tx.pkg);
  return `<div class="receipt">
    ${receiptHead(S.biz[tx.pkg], b)}
    <div class="r"><span>${tx.code}</span><span>${hm(tx.at)}</span></div><div class="r"><span>${new Date(tx.at).toLocaleDateString('id-ID')}</span><span>Kasir: ${esc(tx.cashier)}</span></div>
    ${tx.station ? `<div>Stasiun: ${esc(tx.station)}</div>` : ''}${tx.orderType ? `<div>${tx.orderType === 'takeaway' ? 'Takeaway' : 'Dine-In'}${tx.table ? ' · ' + esc(tx.table) : ''}</div>` : ''}<hr>
    ${tx.lines.map((l) => `<div>${esc(l.name)}${l.mods ? ` <i>(${esc(l.mods)})</i>` : ''}</div><div class="r"><span>&nbsp;&nbsp;${l.qty} × ${(l.price).toLocaleString('id-ID')}</span><span>${l.total.toLocaleString('id-ID')}</span></div>`).join('')}
    <hr><div class="r"><span>Subtotal</span><span>${tx.sub.toLocaleString('id-ID')}</span></div>${tx.disc ? `<div class="r"><span>Diskon</span><span>-${tx.disc.toLocaleString('id-ID')}</span></div>` : ''}
    <div class="r"><b>TOTAL</b><b>${rp(tx.total)}</b></div><div class="r"><span>${tx.method === 'cash' ? 'Tunai' : 'QRIS'}</span><span>${tx.paid.toLocaleString('id-ID')}</span></div>
    ${tx.method === 'cash' ? `<div class="r"><span>Kembali</span><span>${(tx.paid - tx.total).toLocaleString('id-ID')}</span></div>` : ''}
    ${tx.status !== 'paid' ? `<hr><div class="c"><b>${tx.status === 'voided' ? '*** VOID ***' : '*** MENUNGGU VOID ***'}</b></div>` : ''}
    ${receiptFoot(b)}<div class="c" style="font-size:10px">${sh ? 'Shift ' + esc(sh.cashier) : ''} · Universal Cashier</div></div>`;
}
const receiptHead = (name, b) => `<div class="c"><b>${esc(name)}</b></div>${b.address ? `<div class="c">${esc(b.address)}</div>` : ''}${b.phone ? `<div class="c">${esc(b.phone)}</div>` : ''}<hr>`;
const receiptFoot = (b) => `<hr>${b.footer ? `<div class="c">${esc(b.footer)}</div>` : ''}${b.social ? `<div class="c">${esc(b.social)}</div>` : ''}${b.wifi ? `<div class="c">WiFi: ${esc(b.wifi)}</div>` : ''}`;
function showReceipt(txId, change = null) {
  const tx = S.tx.find((t) => t.id === txId);
  const hasK = tx.lines.some((l) => l.fnb) && tx.pkg === 'store';
  modal(change !== null ? 'Transaksi berhasil' : 'Struk ' + tx.code, `
    ${change !== null && tx.method === 'cash' ? `<div class="note" style="text-align:center;margin-bottom:12px">Kembalian <b class="money" style="font-size:22px;display:block;color:var(--text)">${rp(change)}</b></div>` : ''}
    ${receiptHTML(tx)}<p class="small muted" style="text-align:center">${tx.kind === 'sale' ? 'Stok sudah dikurangi otomatis.' : ''} ${tx.synced ? 'Tersinkron ke cloud.' : isOnline() ? 'Menyinkron…' : 'Tersimpan lokal, sinkron saat online.'}</p>`,
    `${hasK ? `<button class="btn" onclick="printHTML(receiptHTML(S.tx.find(t=>t.id==='${tx.id}'),true))">Cetak slip dapur</button>` : ''}<button class="btn" onclick="printHTML(receiptHTML(S.tx.find(t=>t.id==='${tx.id}')))">Cetak struk</button><button class="btn primary" onclick="closeModal()" autofocus>Selesai</button>`);
}
function printHTML(html) { $('print-area').innerHTML = html; window.print(); setTimeout(() => { $('print-area').innerHTML = ''; }, 500); }

