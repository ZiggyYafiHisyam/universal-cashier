/* ====================================================================
   Universal Cashier — frontend
   11-ui-kit.js
   toast(), modal(), celebrate()
   ==================================================================== */

/* ---------------- toast & modal ---------------- */
function toast(msg, kind = '') {
  const el = document.createElement('div'); el.className = 'toast ' + kind; el.textContent = msg;
  const box = $('toasts'); box.appendChild(el); while (box.children.length > 3) box.firstChild.remove(); setTimeout(() => { el.style.opacity = '0'; el.style.transition = 'opacity .3s'; }, 3200); setTimeout(() => el.remove(), 3600);
}
function modal(title, body, foot = '', wide = false) {
  const again = modalOpen();
  $('modal-root').innerHTML = `<div class="overlay${again ? ' noanim' : ''}" onmousedown="if(event.target===this)closeModal()"><div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    <div class="modal-h"><h2>${title}</h2><button class="btn ghost icon" onclick="closeModal()" aria-label="Tutup">${ic('x')}</button></div>
    <div class="modal-b">${body}</div>${foot ? `<div class="modal-f">${foot}</div>` : ''}</div></div>`;
  const f = $('modal-root').querySelector('[autofocus]'); if (f) setTimeout(() => f.focus(), 30);
}
function closeModal() { const wasPay = !!UI.pay; $('modal-root').innerHTML = ''; UI.pay = null; if (wasPay) dispCart(); }
// confetti burst + glow pulse in the brand colors (skipped when the brand turns it off or reduced motion is on)
function celebrate(big = false) {
  if (S.brand && brand().celebrate === false) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cs = getComputedStyle(document.documentElement), cols = [cs.getPropertyValue('--accent'), cs.getPropertyValue('--accent-2'), cs.getPropertyValue('--ok'), '#ffffff'].map((c) => c.trim()).filter(Boolean);
  const box = document.createElement('div'); box.className = 'confetti'; box.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < (big ? 46 : 30); i++) { const a = Math.random() * Math.PI * 2, d = (big ? 180 : 130) + Math.random() * 160;
    box.insertAdjacentHTML('beforeend', `<i style="background:${cols[i % cols.length]};--x:${Math.cos(a) * d}px;--y:${Math.sin(a) * d + 120}px;--r:${Math.random() * 720 - 360}deg;--d:${Math.random() * 0.12}s"></i>`); }
  document.body.appendChild(box); setTimeout(() => box.remove(), 1700);
  const m = document.querySelector('#modal-root .modal'); if (m) m.classList.add('pulse');
}
const modalOpen = () => !!$('modal-root').innerHTML;
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && modalOpen()) closeModal(); });

/* chart tooltip */
document.addEventListener('mousemove', (e) => {
  const t = e.target.closest && e.target.closest('[data-tip]'); const tip = $('tip');
  if (!t) { tip.style.opacity = 0; return; }
  tip.textContent = t.dataset.tip; tip.style.opacity = 1;
  const x = Math.min(e.clientX + 12, innerWidth - tip.offsetWidth - 8); tip.style.left = x + 'px'; tip.style.top = (e.clientY - 34) + 'px';
});

