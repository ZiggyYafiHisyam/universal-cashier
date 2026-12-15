/* ====================================================================
   Universal Cashier — frontend
   28-boot.js   (loaded last — everything below runs on page load)

   Boot order:
     1. bootState()  ask the server (/api/public, then /api/state with a
                     token); fall back to this device's cache when offline
     2. applyTheme() brand colours + light/dark + density
     3. splash, then setup screen / login / app shell, or the customer
        display (?display=1), which only reads what the till shares
   ==================================================================== */

/* Something went wrong before the UI exists — show it instead of a blank page. */
function bootError(e, offline) {
  if (e) console.error('[uc] boot gagal', e);
  document.getElementById('root').innerHTML =
    `<div class="login"><div class="card" style="max-width:420px;margin:auto">
       <h2>${offline ? 'Tidak tersambung ke server' : 'Gagal memuat'}</h2>
       <p class="small muted">${offline
         ? 'Perangkat ini belum pernah tersambung, jadi belum ada data untuk dipakai offline. Periksa koneksi internet, lalu coba lagi.'
         : esc(e && e.message || e)}</p>
       <button class="btn primary block mt" onclick="location.reload()">Coba lagi</button>
     </div></div>`;
}

(async function boot() {
  try {
    const source = await bootState();
    console.info('[uc] state:', source);

    applyTheme();

    if (IS_DISPLAY) {
      document.title = 'Layar Pelanggan — ' + bizName();
      try { const last = JSON.parse(localStorage.getItem(DISP_KEY) || 'null'); if (last && last.view !== 'done') dispState = last; } catch (e) {}
      renderDisplay();
      return;
    }
    if (source === 'offline') { bootError(null, true); return; }

    if (source !== 'setup') document.body.insertAdjacentHTML('beforeend',
      `<div id="splash" aria-hidden="true"><div>${logoHTML()}<b>${esc(bizName())}</b></div></div>`);
    setTimeout(() => { const sp = $('splash'); if (sp) { sp.classList.add('out'); setTimeout(() => sp.remove(), 400); } }, 650);

    // a cashier session without an open shift is invalid (shift closed elsewhere)
    if (S.session && S.session.role === 'cashier' && !activeShift()) S.session = null;
    fixPkg();
    defaultLoginTab();                  // the owner's own device opens on the Owner tab
    render();
    if (source === 'cache') toast('Offline — memakai data terakhir di perangkat ini', 'warn');
    if (source === 'server' && hasToken()) { pushNow(); scheduleFlush(); }

    // keep this screen in step with other devices while it sits idle
    setInterval(syncPoll, POLL_MS);
  } catch (e) {
    bootError(e);
  }
})();
