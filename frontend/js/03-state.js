/* ====================================================================
   Universal Cashier — frontend
   03-state.js
   The S state object, UI view-state, accessors, audit log()
   ==================================================================== */

/* ---------------- state ---------------- */
let S;
const UI = { page: null, cat: 'Semua', search: '', cart: [], orderType: 'dinein', table: '', discount: { type: 'pct', val: 0 }, pay: null, range: 'today', rtab: 'tx', stFilter: 'all', histFilter: 'shift', histQ: '', logQ: '', prodQ: '' };


const items = () => S.catalog[S.pkg];
const itemById = (id) => items().find((i) => i.id === id) || S.catalog.store.concat(S.catalog.service).find((i) => i.id === id);
/* Each package is its own business with its own till: one open shift per
   package. A signed-in cashier's shift is the one they opened. */
function activeShift(pk) {
  const ss = S.session;
  if (!pk && ss && ss.role === 'cashier') return S.shifts.find((s) => s.id === ss.shiftId && !s.closeAt) || null;
  const p = pk || S.pkg;
  return S.shifts.find((s) => !s.closeAt && s.pkg === p) || null;
}
/* cashiers who work in a package (no list = saved before packages per cashier = both) */
const staffPkgsOf = (s) => (Array.isArray(s.pkgs) ? s.pkgs : ['store', 'service']);
const staffIn = (pk = S.pkg) => S.staff.filter((s) => staffPkgsOf(s).includes(pk));
const me = () => S.session;
const isOwner = () => S.session && S.session.role === 'owner';
const actor = () => S.session ? (S.session.role === 'owner' ? 'Owner' : S.session.name) : 'Sistem';
const bizName = () => S.biz[S.pkg];
/* Packages this business uses (chosen at setup). [] = not chosen yet. */
const PKG_LABEL = { store: 'Store Package', service: 'Service Package' };
const enabledPkgs = () => (S && S.biz && Array.isArray(S.biz.packages) ? ['store', 'service'].filter((p) => S.biz.packages.includes(p)) : ['store', 'service']);
/* keep this device on a package the business actually uses */
function fixPkg() { const en = enabledPkgs(); if (en.length && !en.includes(S.pkg)) S.pkg = en[0]; }
/* the owner's login email, remembered on this device (never the password) */
const OWNER_EMAIL_KEY = 'uc_owner_email';
const rememberedEmail = () => { try { return localStorage.getItem(OWNER_EMAIL_KEY) || ''; } catch (e) { return ''; } };
const rememberEmail = (e) => { try { e ? localStorage.setItem(OWNER_EMAIL_KEY, e) : localStorage.removeItem(OWNER_EMAIL_KEY); } catch (x) {} };
const brandOf = (pk) => S.brand[pk];
const brand = () => brandOf(S.pkg);
const logoHTML = () => brand().logo ? `<div class="logo img"><img src="${esc(brand().logo)}" alt=""></div>` : `<div class="logo">${esc(bizName().slice(0, 1))}</div>`;

function log(action, detail = '', who = actor()) { S.logs.unshift({ id: uid('lg'), at: Date.now(), who, action, detail, pkg: S.pkg }); if (S.logs.length > 600) S.logs.length = 600; }
