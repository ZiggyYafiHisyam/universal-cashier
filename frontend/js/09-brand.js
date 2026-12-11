/* ====================================================================
   Universal Cashier — frontend
   09-brand.js
   Brand colour maths and theme styles (Klasik/Ambient/Neon/Gradien)
   ==================================================================== */

/* ---------------- brand colors ---------------- */
const hex2rgb = (h) => { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map((c) => c + c).join(''); const n = parseInt(h, 16); return [n >> 16 & 255, n >> 8 & 255, n & 255]; };
const rgb2hex = (a) => '#' + a.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('');
const mixHex = (a, b, t) => { const A = hex2rgb(a), B = hex2rgb(b); return rgb2hex(A.map((v, i) => v + (B[i] - v) * t)); };
const lum = (h) => { const [r, g, b] = hex2rgb(h).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
const normHex = (h) => { h = String(h || '').trim(); if (!h.startsWith('#')) h = '#' + h; if (!/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(h)) return null; return rgb2hex(hex2rgb(h)); };
const NEUTRAL = { light: { accent: '#2a2a28', text: '#fafaf8', hover: '#40403d', soft: '#ebebe8' }, dark: { accent: '#e9e9e6', text: '#161615', hover: '#d4d4d0', soft: '#2c2c2a' } };
// one brand color → the accent set for light or dark mode
function brandVars(color, dark) {
  if (!color) return { ...NEUTRAL[dark ? 'dark' : 'light'], adjusted: false, faint: false };
  const surf = dark ? '#1d1d1c' : '#ffffff';
  let accent = color, t = 0;
  if (dark) while (contrast(accent, surf) < 3 && t < 0.9) { t += 0.05; accent = mixHex(color, '#ffffff', t); }
  const text = contrast(accent, '#ffffff') >= contrast(accent, '#161615') ? '#ffffff' : '#161615';
  const hover = dark ? mixHex(accent, '#ffffff', 0.14) : mixHex(accent, '#000000', 0.12);
  const soft = mixHex(surf, accent, dark ? 0.22 : 0.12);
  return { accent, text, hover, soft, adjusted: t > 0, faint: !dark && contrast(color, surf) < 1.5 };
}
/* ---------------- theme styles: one brand color → the whole surface system ----------------
   classic  accents only (neutral background)
   ambient  brand-tinted neutrals, glass cards, slow drifting color light behind the app
   neon     deep tinted background, glowing borders/buttons, light grid, gradient numbers
   bold     sidebar + buttons filled with the brand gradient
   Light/dark is still the user's choice; every style has both. */
const STYLES = [['classic', 'Klasik', 'Aksen saja'], ['ambient', 'Ambient', 'Cahaya lembut, kartu kaca'], ['neon', 'Neon', 'Garis & cahaya menyala'], ['bold', 'Gradien', 'Sidebar penuh warna']];
const BASE = {
  light: { bg: '#f3f3f1', surface: '#ffffff', s2: '#f7f7f5', s3: '#ebebe8', border: '#e1e1dd', bs: '#cfcfca', text: '#1c1c1a', muted: '#6a6a65', faint: '#9a9a94' },
  dark: { bg: '#141413', surface: '#1d1d1c', s2: '#232322', s3: '#2c2c2a', border: '#30302e', bs: '#3e3e3b', text: '#ececea', muted: '#a2a29c', faint: '#72726d' },
  neon: { bg: '#09090d', surface: '#121218', s2: '#17171f', s3: '#21212b', border: '#2a2a36', bs: '#3a3a48', text: '#eeeef2', muted: '#a3a3b2', faint: '#6e6e7c' },
};
function rgb2hsl([r, g, b]) { r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h /= 6; } return [h, s, l]; }
function hsl2rgb([h, s, l]) { if (!s) return [l * 255, l * 255, l * 255]; const f = (p, q, t) => { t = (t + 1) % 1; return t < 1 / 6 ? p + (q - p) * 6 * t : t < 1 / 2 ? q : t < 2 / 3 ? p + (q - p) * (2 / 3 - t) * 6 : p; };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q; return [f(p, q, h + 1 / 3) * 255, f(p, q, h) * 255, f(p, q, h - 1 / 3) * 255]; }
// automatic second color: hue +40°, then pulled to the same brightness so one text color fits both ends of a gradient
function autoSecond(hex) {
  const [h, s, l] = rgb2hsl(hex2rgb(hex)), target = lum(hex);
  // try +40° and −40°; skip the yellow-olive band (goes muddy when darkened), prefer the closer brightness
  const cands = [40, -40].map((d) => (h + d / 360 + 1) % 1).map((hh) => ({ hh, x: rgb2hex(hsl2rgb([hh, s, l])) }))
    .map((c) => ({ ...c, bad: c.hh > 45 / 360 && c.hh < 80 / 360, gap: Math.abs(Math.log((lum(c.x) + 0.05) / (target + 0.05))) }))
    .sort((p, q) => (p.bad - q.bad) || (p.gap - q.gap));
  let x = cands[0].x;
  for (let i = 0; i < 20 && lum(x) > target * 1.12 + 0.005; i++) x = mixHex(x, '#000000', 0.06);
  for (let i = 0; i < 20 && lum(x) < target / 1.12 - 0.005; i++) x = mixHex(x, '#ffffff', 0.06);
  return x;
}
const cm = (c, p) => `color-mix(in srgb, ${c} ${Math.round(p)}%, transparent)`;
const brightFor = (x, surf) => { let t = 0, y = x; while (contrast(y, surf) < 3 && t < 0.9) { t += 0.05; y = mixHex(x, '#ffffff', t); } return y; };
function themeVars(b, dark) {
  const style = b.color ? (b.style || 'ambient') : 'classic';
  const k = Math.max(0, Math.min(100, b.intensity ?? 60)) / 100;
  const base = BASE[style === 'neon' && dark ? 'neon' : dark ? 'dark' : 'light'];
  const v = brandVars(b.color, dark), a = v.accent;
  const raw2 = b.color ? (b.color2 || autoSecond(b.color)) : a;
  const a2 = dark && b.color ? brightFor(raw2, base.surface) : raw2;
  const tint = (x, amt) => style === 'classic' ? x : mixHex(x, a, amt * k);
  const n = { bg: tint(base.bg, dark ? 0.16 : 0.13), surface: tint(base.surface, dark ? 0.06 : 0.025), s2: tint(base.s2, 0.06), s3: tint(base.s3, 0.12), border: tint(base.border, 0.18), bs: tint(base.bs, 0.2) };
  const soft = style === 'classic' ? v.soft : mixHex(n.surface, a, dark ? 0.24 : 0.14);
  const gradOk = contrast(a2, v.text) >= 3;
  const grad = gradOk ? `linear-gradient(120deg, ${a}, ${a2})` : a;
  const gradH = gradOk ? `linear-gradient(120deg, ${v.hover}, ${dark ? mixHex(a2, '#ffffff', 0.14) : mixHex(a2, '#000000', 0.12)})` : v.hover;
  const fillOk = contrast(a, n.surface) >= 3 && contrast(a2, n.surface) >= 3;
  const textFill = `linear-gradient(${base.text}, ${base.text})`;
  const o = {
    '--bg': n.bg, '--surface': n.surface, '--surface-2': n.s2, '--surface-3': n.s3, '--border': n.border, '--border-strong': n.bs,
    '--text': base.text, '--muted': base.muted, '--faint': base.faint,
    '--accent': a, '--accent-2': a2, '--accent-text': v.text, '--accent-hover': v.hover, '--accent-soft': soft,
    '--card-bg': n.surface, '--card-border': n.border, '--card-shadow': 'none', '--bf': 'none',
    '--side-bg': n.surface, '--side-fg': base.text, '--side-muted': base.muted, '--side-on-bg': soft, '--side-on-fg': base.text, '--side-border': n.border, '--nav-on-shadow': 'none',
    '--top-bg': cm(n.bg, 85), '--primary-bg': a, '--primary-hover': v.hover, '--primary-shadow': 'none',
    '--glow': '0 0 0 transparent', '--st-glow': '0 0 0', '--timer-shadow': 'none', '--title-fill': textFill,
    '--amb-1': a, '--amb-2': a2, '--amb-3': mixHex(a, a2, 0.5), '--amb-op': '0', '--grid-op': '0', '--grid-c': cm(a, 30),
    '--amb-anim': b.anim === false ? 'paused' : 'running',
  };
  if (style !== 'classic') { o['--series-1'] = a; o['--series-2'] = a2; }
  if (style === 'ambient') Object.assign(o, {
    '--card-bg': cm(n.surface, dark ? 68 : 70), '--bf': 'blur(18px) saturate(1.4)', '--card-border': cm(n.border, 85),
    '--card-shadow': `0 1px 2px rgba(0,0,0,.04), 0 10px 32px ${cm(a, 6 + 10 * k)}`,
    '--side-bg': cm(n.surface, 55), '--side-border': cm(n.border, 70), '--top-bg': cm(n.bg, 45),
    '--primary-bg': grad, '--primary-hover': gradH, '--primary-shadow': `0 6px 18px ${cm(a, 22 + 16 * k)}`,
    '--amb-op': (dark ? 0.18 + 0.42 * k : 0.2 + 0.5 * k).toFixed(2),
  });
  if (style === 'neon') Object.assign(o, {
    '--card-bg': cm(n.surface, 80), '--bf': 'blur(10px)', '--card-border': cm(a, 20 + 30 * k),
    '--card-shadow': `0 0 0 1px ${cm(a, 6)}, 0 0 ${14 + 22 * k}px ${cm(a, 8 + 18 * k)}`,
    '--side-bg': cm(n.surface, 72), '--side-border': cm(a, 30 + 20 * k), '--side-on-bg': cm(a, dark ? 16 : 12), '--side-on-fg': dark ? a : base.text, '--nav-on-shadow': `inset 3px 0 0 ${a}, 0 0 16px ${cm(a, 25)}`,
    '--top-bg': cm(n.bg, 60), '--primary-bg': grad, '--primary-hover': gradH, '--primary-shadow': `0 0 ${12 + 18 * k}px ${cm(a, 45 + 20 * k)}`,
    '--glow': `0 0 ${14 + 20 * k}px ${cm(a, 40)}`, '--st-glow': `0 0 ${12 + 20 * k}px`, '--timer-shadow': dark ? `0 0 14px ${cm(a, 55)}` : 'none',
    '--title-fill': fillOk ? `linear-gradient(90deg, ${a}, ${a2})` : textFill,
    '--amb-op': (dark ? 0.2 + 0.4 * k : 0.15 + 0.3 * k).toFixed(2), '--grid-op': (dark ? 0.35 + 0.45 * k : 0.25 + 0.35 * k).toFixed(2), '--grid-c': cm(a, dark ? 22 : 18),
  });
  if (style === 'bold') {
    const s1 = dark ? mixHex(b.color, '#000000', 0.3) : b.color, s2 = dark ? mixHex(raw2, '#000000', 0.3) : raw2;
    const fg = contrast(s1, '#ffffff') >= contrast(s1, '#161615') ? '#ffffff' : '#161615';
    Object.assign(o, {
      '--side-bg': `linear-gradient(170deg, ${s1}, ${s2})`, '--side-fg': fg, '--side-muted': cm(fg, 75), '--side-on-bg': cm(fg, 18), '--side-on-fg': fg, '--side-border': 'transparent',
      '--primary-bg': grad, '--primary-hover': gradH, '--primary-shadow': `0 4px 14px ${cm(a, 25)}`,
      '--card-shadow': `0 1px 2px rgba(0,0,0,.04), 0 8px 24px ${cm(a, 6 + 8 * k)}`, '--top-bg': cm(n.bg, 80),
      '--title-fill': fillOk ? `linear-gradient(90deg, ${a}, ${a2})` : textFill, '--amb-op': (0.1 + 0.25 * k).toFixed(2),
    });
  }
  return o;
}
// font pairs: [heading, body]. System/offline stacks only (no web-font downloads), so the
// exact face depends on what the device has; every stack falls back to a clean sans.
const SANS = 'ui-sans-serif,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif';
const ROUND = 'ui-rounded,"SF Pro Rounded","Nunito","Quicksand","Varela Round","Arial Rounded MT Bold",' + SANS;
const FONTS = {
  modern: ['Modern', SANS, SANS], rounded: ['Bulat', ROUND, ROUND],
  condensed: ['Ringkas', '"Roboto Condensed","Bahnschrift SemiCondensed","Arial Narrow","Helvetica Neue",sans-serif-condensed,' + SANS, SANS],
  serif: ['Elegan', 'ui-serif,"Iowan Old Style","Palatino Linotype",Palatino,"Book Antiqua",Georgia,serif', SANS],
  mono: ['Teknis', 'ui-monospace,"JetBrains Mono","Cascadia Mono","SF Mono",Menlo,Consolas,monospace', SANS],
};
const fontVars = (b) => { const f = FONTS[b.font] || FONTS.modern; return { '--font-head': f[1], '--font-body': f[2] }; };
const PRESETS = [
  ['Kafe hangat', { color: '#b45309', color2: null, style: 'ambient', intensity: 55, font: 'rounded' }],
  ['Gaming malam', { color: '#7c3aed', color2: '#06b6d4', style: 'neon', intensity: 80, font: 'condensed' }],
  ['Minimarket bersih', { color: '#16a34a', color2: null, style: 'bold', intensity: 40, font: 'modern' }],
  ['Biliar klasik', { color: '#0f766e', color2: '#b45309', style: 'bold', intensity: 55, font: 'serif' }],
  ['Pastel manis', { color: '#db2777', color2: null, style: 'ambient', intensity: 35, font: 'rounded' }],
  ['Teknis', { color: '#0ea5e9', color2: null, style: 'neon', intensity: 50, font: 'mono' }],
];
const varsCSS = (o) => Object.entries(o).map(([k, x]) => k + ':' + x).join(';');
let BRAND_SET = [];
function applyBrand() {
  const st = document.documentElement.style;
  BRAND_SET.forEach((p) => st.removeProperty(p)); BRAND_SET = [];
  if (!S.brand) return;
  const vars = { ...fontVars(brand()), ...(brand().color ? themeVars(brand(), currentTheme() === 'dark') : {}) }; // no color: neutral classic from the stylesheet
  Object.entries(vars).forEach(([p, x]) => { st.setProperty(p, x); BRAND_SET.push(p); });
}
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (S && !S.theme) applyBrand(); });

