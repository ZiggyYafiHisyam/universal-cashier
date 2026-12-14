/* ====================================================================
   Universal Cashier — frontend
   26-display.js
   Customer display (index.html#display on a 2nd screen)
   ==================================================================== */

/* =====================================================================
   CUSTOMER DISPLAY — open index.html#display on a second screen/tablet.
   The cashier window writes the current view to localStorage (uc_disp);
   the display window listens for 'storage' events. Read-only: it never saves.
   ===================================================================== */
const DISP_KEY = 'uc_disp';
const IS_DISPLAY = location.hash === '#display';
let dispState = { view: 'idle' }, dispTimer = null;
function pushDisplay(view, data = {}) { if (IS_DISPLAY) return; try { localStorage.setItem(DISP_KEY, JSON.stringify({ view, pkg: S.pkg, at: Date.now(), ...data })); } catch (e) {} }
function dispCart() {
  if (!S.session || S.session.role !== 'cashier') return;
  if (!UI.cart.length) { pushDisplay('idle'); return; }
  const t = totals(UI.cart, UI.discount);
  pushDisplay('cart', { lines: UI.cart.map((l) => { const it = itemById(l.itemId); return { name: l.name, mods: l.mods || '', qty: l.qty, total: lineTotal(l), emoji: it?.emoji || '' }; }), sub: t.sub, disc: t.disc, total: t.total });
}
function dispPay() { const p = UI.pay; if (!p) return; pushDisplay('pay', { method: p.method, total: p.total, recv: p.recv || 0, lines: p.lines.map((l) => ({ name: l.name, qty: l.qty, total: l.total ?? lineTotal(l) })) }); }
function openDisplay() {
  const w = window.open(location.href.split('#')[0] + '#display', 'uc_display', 'popup,width=1100,height=680');
  if (!w) { toast('Pop-up diblokir. Izinkan pop-up, atau buka alamat ini + #display di layar kedua.', 'warn'); return; }
  setTimeout(dispCart, 400); toast('Layar pelanggan dibuka. Seret ke layar kedua / tablet.', 'ok');
}
function renderDisplay() {
  const m = dispState; if (m.pkg && S.catalog[m.pkg]) S.pkg = m.pkg; // brand of the cashier's package (not saved)
  applyTheme(); const b = brand();
  const head = `<header class="disp-h">${logoHTML()}<div><b>${esc(bizName())}</b><div class="small muted">${esc(b.address || '')}</div></div><div class="grow"></div><span class="clock" id="clock"></span></header>`;
  const foot = `<footer class="disp-f"><span>${esc([b.social, b.phone].filter(Boolean).join(' · '))}</span><span>${b.wifi ? 'WiFi: ' + esc(b.wifi) : ''}</span></footer>`;
  let body = '';
  if (m.view === 'cart') body = `<div class="disp-cart"><div class="card"><h2 class="mb">Pesanan Anda</h2>${m.lines.map((l) => `<div class="disp-line"><span>${l.emoji ? l.emoji + ' ' : ''}${l.qty} × ${esc(l.name)}${l.mods ? `<div class="small muted">${esc(l.mods)}</div>` : ''}</span><b class="money">${rp(l.total)}</b></div>`).join('')}</div>
      <div class="card"><div class="muted">Subtotal</div><div class="money" style="font-size:22px">${rp(m.sub)}</div>${m.disc ? `<div class="muted mt">Diskon</div><div class="money" style="font-size:22px;color:var(--ok)">− ${rp(m.disc)}</div>` : ''}<div class="muted mt2">Total</div><div class="disp-tot money fill-text">${rp(m.total)}</div></div></div>`;
  else if (m.view === 'pay') body = `<div style="text-align:center"><div class="muted" style="font-size:20px">Total pembayaran</div><div class="disp-big money fill-text">${rp(m.total)}</div>
      ${m.method === 'qris' ? `<div class="mt2">${b.qris ? `<img class="qr" src="${esc(b.qris)}" alt="QRIS">` : ''}</div><div class="mt" style="font-size:18px">Scan QRIS · nominal <b>${rp(m.total)}</b></div>` : `<div class="mt2" style="font-size:22px">Tunai${m.recv ? ` · diterima <b class="money">${rp(m.recv)}</b>${m.recv >= m.total ? ` · kembali <b class="money">${rp(m.recv - m.total)}</b>` : ''}` : ''}</div>`}</div>`;
  else if (m.view === 'done') body = `<div style="text-align:center"><div class="disp-check">${ic('check', 60)}</div><div class="disp-big fill-text">Terima kasih!</div>${m.change > 0 ? `<div class="mt2" style="font-size:24px">Kembalian <b class="money">${rp(m.change)}</b></div>` : ''}${b.footer && !/^terima kasih/i.test(b.footer) ? `<div class="muted mt" style="font-size:18px">${esc(b.footer)}</div>` : ''}</div>`;
  else { const promo = items().filter((i) => i.promo || i.packQty).concat(items().filter((i) => i.emoji)).filter((i, k, a) => a.indexOf(i) === k && stockOf(i) > 0).slice(0, 6);
    body = `<div><div class="disp-big fill-text">Selamat datang 👋</div><div class="muted" style="font-size:22px;margin-top:8px">${S.pkg === 'service' ? 'Main PS & biliar, pesan snack di kasir.' : 'Silakan pesan di kasir.'}</div>
      ${promo.length ? `<div class="disp-promo">${promo.map((i) => `<div class="card">${i.img ? `<img src="${esc(i.img)}" alt="" style="width:100%;height:110px;object-fit:cover;border-radius:12px">` : `<div class="em">${i.emoji || '🛍️'}</div>`}<b>${esc(i.name)}</b><span class="money">${i.promo ? `<s class="faint">${rp(i.price)}</s> ` : ''}${rp(unitPrice(i))}</span>${i.promo ? `<span class="badge info">Promo -${i.promo}%</span>` : i.packQty ? `<span class="badge">${i.packQty} = ${rp(i.packPrice)}</span>` : ''}</div>`).join('')}</div>` : ''}</div>`; }
  $('root').innerHTML = `<div class="disp">${head}<main class="disp-b">${body}</main>${foot}</div>`;
  paintClock();
  clearTimeout(dispTimer); if (m.view === 'done') { celebrate(true); dispTimer = setTimeout(() => { dispState = { view: 'idle', pkg: m.pkg }; renderDisplay(); }, 7000); }
}
if (IS_DISPLAY) window.addEventListener('storage', (e) => {
  if (e.key === DISP_KEY && e.newValue) { try { dispState = JSON.parse(e.newValue); renderDisplay(); } catch (x) {} }
  if (e.key === KEY && e.newValue) { try { const pk = S.pkg; S = JSON.parse(e.newValue); migrate(S); S.pkg = pk; renderDisplay(); } catch (x) {} } // brand/menu changes
});

