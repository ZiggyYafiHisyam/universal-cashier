/* ====================================================================
   Universal Cashier — frontend
   28-boot.js   (loaded last — everything below runs on page load)

   Boot order:
     1. bootState()  pull /api/state, else the local snapshot, else seed()
     2. applyTheme() brand colours + light/dark + density
     3. splash, then either the customer display or the app shell
   ==================================================================== */

function resetDemo() {
  if (!confirm('Hapus semua data dan isi ulang data demo? Data di server juga ditimpa.')) return;
  try { localStorage.removeItem(KEY); } catch (e) {}
  token.set('');
  api.post('/state/reset').catch(() => {}).then(() => location.reload());
}

/* Something went wrong before the UI exists — show it instead of a blank page. */
function bootError(e) {
  console.error('[uc] boot gagal', e);
  document.getElementById('root').innerHTML =
    `<div class="login"><div class="card" style="max-width:420px">
       <h2>Gagal memuat</h2>
       <p class="small muted">${esc(e && e.message || e)}</p>
       <p class="small muted">Periksa apakah backend berjalan (<code>npm run dev</code>), lalu muat ulang.</p>
       <button class="btn primary block mt" onclick="location.reload()">Muat ulang</button>
     </div></div>`;
}

(async function boot() {
  try {
    const source = await bootState();
    console.info('[uc] state dimuat dari:', source);

    applyTheme();
    document.body.insertAdjacentHTML('beforeend',
      `<div id="splash" aria-hidden="true"><div>${logoHTML()}<b>${esc(bizName())}</b></div></div>`);
    setTimeout(() => { const sp = $('splash'); if (sp) { sp.classList.add('out'); setTimeout(() => sp.remove(), 400); } }, 650);

    if (IS_DISPLAY) {
      document.title = 'Layar Pelanggan — ' + bizName();
      try { const last = JSON.parse(localStorage.getItem(DISP_KEY) || 'null'); if (last && last.view !== 'done') dispState = last; } catch (e) {}
      renderDisplay();
      return;
    }

    // a cashier session without an open shift is invalid (shift closed elsewhere)
    if (S.session && S.session.role === 'cashier' && !activeShift()) S.session = null;
    render();
    scheduleFlush();

    // keep this screen in step with other devices while it sits idle
    setInterval(syncPoll, 30000);
  } catch (e) {
    bootError(e);
  }
})();
