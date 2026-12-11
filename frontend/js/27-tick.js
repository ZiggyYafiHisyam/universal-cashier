/* ====================================================================
   Universal Cashier — frontend
   27-tick.js
   1s tick: clock, session timers, 10-min / overtime alerts
   ==================================================================== */

/* =====================================================================
   TICK — clock, live timers, alerts (10 min left / overtime)
   ===================================================================== */
let lastAutoTheme = null;
setInterval(() => {
  paintClock();
  if (S && S.theme === 'auto') { const ct = currentTheme(); if (ct !== lastAutoTheme) { lastAutoTheme = ct; applyTheme(); } }
  if (!S || !S.session || IS_DISPLAY) return;
  if (S.pkg === 'service') {
    let dirty = false;
    S.sessions.forEach((s) => {
      if (s.mode !== 'prepaid' || s.stopAt) return;
      const rem = endAt(s) - Date.now(); const st = S.stations.find((x) => x.id === s.stationId);
      if (rem <= 10 * MIN && rem > 0 && !s.warned.soon) { s.warned.soon = true; dirty = true; if (S.session.role === 'cashier') toast(`${st.name}: sisa 10 menit`, 'warn'); }
      if (rem <= 0 && !s.warned.over) { s.warned.over = true; dirty = true; if (S.session.role === 'cashier') toast(`${st.name}: waktu habis — overtime ditagih per 15 menit`, 'danger'); }
    });
    if (dirty) save();
    if (UI.page === 'floor' || UI.page === 'dash' || modalOpen()) tickFloor();
  }
}, 1000);
