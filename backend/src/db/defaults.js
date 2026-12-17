/* ====================================================================
   db/defaults.js — what a brand-new shop starts with.

   Deliberately empty: no products, no staff, no history. The owner fills
   it in after the first-run setup. The only things set are the defaults
   a screen needs to render (brand look, a rental rate table to edit).
   ==================================================================== */

export function defaultBrand() {
  const b = () => ({
    color: null, color2: null, style: 'ambient', intensity: 60, anim: true, font: 'modern', celebrate: true,
    logo: '', qris: '', address: '', phone: '', social: '', wifi: '', footer: 'Terima kasih 🙏',
  });
  return { store: b(), service: b() };
}

/* Rental pricing is per station (`station.rate`). This doc only holds the
   house rule that turns a rate into a package price: Rp off every hour
   after the first, capped. See lib/money.js pkgPrice(). */
export const defaultRates = () => ({ hourOff: 5000, maxOff: 2 });
export const defaultEquip = () => ({ ps: { 'Stik': 2 }, billiard: { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 } });
/* packages: which of the two the owner chose at setup. A brand-new shop
   starts with none (the setup flow asks); a shop set up before this
   field existed has no `packages` and is treated as using both. */
export const PACKAGE_LIST = ['store', 'service'];
export const defaultBiz = () => ({ store: 'Toko Saya', service: 'Venue Saya', packages: [] });
export function normBiz(v, keepPackages) {
  const b = v && typeof v === 'object' ? v : {};
  const name = (x, d) => String(x ?? '').trim().slice(0, 80) || d;
  const packages = Array.isArray(b.packages) ? PACKAGE_LIST.filter((p) => b.packages.includes(p))
    : Array.isArray(keepPackages) ? keepPackages.slice() : PACKAGE_LIST.slice();
  return { store: name(b.store, 'Toko Saya'), service: name(b.service, 'Venue Saya'), packages };
}
/* Which packages a cashier works in. Cashiers saved before this existed
   have no list and count as both (nobody gets locked out by an upgrade). */
export const cleanPkgs = (v) => (Array.isArray(v) ? PACKAGE_LIST.filter((p) => v.includes(p)) : null);
export const staffPkgs = (s) => cleanPkgs(s && s.pkgs) || PACKAGE_LIST.slice();
export const isEmail = (v) => typeof v === 'string' && v.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
export const cleanEmail = (v) => String(v ?? '').trim().toLowerCase();

export function emptyDoc() {
  return {
    v: 1,
    biz: defaultBiz(),
    brand: defaultBrand(),
    rates: defaultRates(),
    equip: defaultEquip(),
    seq: {},
    auth: {},
    staff: [], stations: [],
    catalog: { store: [], service: [] },
    ingredients: { store: [], service: [] },
    sessions: [], tx: [], shifts: [], requests: [], logs: [], restocks: [], opnames: [], held: [],
  };
}
