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

export const defaultRates = () => ({ ps: { reguler: 0, vip: 0 }, billiard: { reguler: 0, vip: 0 } });
export const defaultHappy = () => ({ on: false, start: '10:00', end: '15:00', pct: 0 });
export const defaultEquip = () => ({ ps: { 'Stik': 2 }, billiard: { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 } });
export const defaultBiz = () => ({ store: 'Toko Saya', service: 'Venue Saya' });

export function emptyDoc() {
  return {
    v: 1,
    biz: defaultBiz(),
    brand: defaultBrand(),
    rates: defaultRates(),
    happy: defaultHappy(),
    equip: defaultEquip(),
    seq: {},
    auth: {},
    staff: [], stations: [],
    catalog: { store: [], service: [] },
    ingredients: { store: [], service: [] },
    sessions: [], tx: [], shifts: [], requests: [], logs: [], restocks: [], opnames: [], held: [],
  };
}
