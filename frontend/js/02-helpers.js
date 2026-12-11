/* ====================================================================
   Universal Cashier — frontend
   02-helpers.js
   Formatting + small utilities (Rp, dates, ids, durations)
   ==================================================================== */

/* ---------------- helpers ---------------- */
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const rp = (n) => 'Rp ' + Math.round(n || 0).toLocaleString('id-ID');
const rpk = (n) => n >= 1e6 ? 'Rp ' + (n / 1e6).toLocaleString('id-ID', { maximumFractionDigits: 1 }) + ' jt' : n >= 1e3 ? 'Rp ' + Math.round(n / 1e3) + 'rb' : rp(n);
const num = (v) => parseInt(String(v ?? '').replace(/\D/g, ''), 10) || 0;
const dec = (v) => { const n = parseFloat(String(v ?? '').replace(/[^\d.,-]/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
const fq = (n) => (Math.round((n || 0) * 100) / 100).toLocaleString('id-ID', { maximumFractionDigits: 2 });
const uid = (p = 'id') => p + '_' + Math.random().toString(36).slice(2, 9);
const pad = (n) => String(n).padStart(2, '0');
const hm = (t) => { const d = new Date(t); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
const dkey = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); };
const dshort = (t) => new Date(t).toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
const dfull = (t) => new Date(t).toLocaleDateString('id-ID', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) + ' ' + hm(t);
const dur = (ms) => { const neg = ms < 0; ms = Math.abs(ms); const h = Math.floor(ms / HOUR), m = Math.floor(ms % HOUR / MIN), s = Math.floor(ms % MIN / 1000); return (neg ? '+' : '') + (h ? h + ':' + pad(m) : m) + ':' + pad(s); };
const durText = (ms) => { const h = Math.floor(ms / HOUR), m = Math.round(ms % HOUR / MIN); return (h ? h + ' j ' : '') + m + ' mnt'; };
const r100 = (n) => Math.round(n / 100) * 100;
const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

