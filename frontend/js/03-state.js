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
const activeShift = () => S.shifts.find((s) => !s.closeAt);
const me = () => S.session;
const isOwner = () => S.session && S.session.role === 'owner';
const actor = () => S.session ? (S.session.role === 'owner' ? 'Owner' : S.session.name) : 'Sistem';
const bizName = () => S.biz[S.pkg];
const brandOf = (pk) => S.brand[pk];
const brand = () => brandOf(S.pkg);
const logoHTML = () => brand().logo ? `<div class="logo img"><img src="${esc(brand().logo)}" alt=""></div>` : `<div class="logo">${esc(bizName().slice(0, 1))}</div>`;

function log(action, detail = '', who = actor()) { S.logs.unshift({ id: uid('lg'), at: Date.now(), who, action, detail, pkg: S.pkg }); if (S.logs.length > 600) S.logs.length = 600; }
