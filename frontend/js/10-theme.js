/* ====================================================================
   Universal Cashier — frontend
   10-theme.js
   Light / dark / scheduled theme + density
   ==================================================================== */

/* ---------------- theme ---------------- */
function isNight(t = new Date()) { const n = S.night || { from: '18:00', to: '06:00' }, c = pad(t.getHours()) + ':' + pad(t.getMinutes()); return n.from > n.to ? (c >= n.from || c < n.to) : (c >= n.from && c < n.to); }
function applyTheme() {
  const t = S.theme === 'auto' ? currentTheme() : S.theme, el = document.documentElement;
  if (t) el.dataset.theme = t; else delete el.dataset.theme;
  el.dataset.density = S.density || 'comfy';
  applyBrand();
}
function currentTheme() { return S.theme === 'auto' ? (isNight() ? 'dark' : 'light') : S.theme || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'); }
function toggleTheme() { S.theme = currentTheme() === 'dark' ? 'light' : 'dark'; save(); applyTheme(); render(); }

