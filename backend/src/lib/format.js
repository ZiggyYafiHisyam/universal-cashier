/* ====================================================================
   lib/format.js — Indonesian formatting, used in audit-log details so
   the owner's Activity Log reads the same as the rest of the app.
   ==================================================================== */
export const rp = (n) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');

export const hm = (t) => {
  const d = new Date(t);
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
};

export const dateTime = (t) => new Date(t).toLocaleString('id-ID', {
  day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export const durText = (ms) => {
  const h = Math.floor(ms / 3_600_000), m = Math.round((ms % 3_600_000) / 60_000);
  return (h ? h + ' j ' : '') + m + ' mnt';
};
