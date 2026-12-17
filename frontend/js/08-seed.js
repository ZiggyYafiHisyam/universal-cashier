/* ====================================================================
   Universal Cashier — frontend
   08-seed.js
   The empty shop a fresh install starts from, brand defaults, and the
   migration of older saved data. There is no demo data: everything is
   entered by the owner after the first-run setup.
   ==================================================================== */

/* The business part mirrors backend/src/db/defaults.js. */
function emptyState() {
  return {
    v: 1,
    biz: { store: 'Toko Saya', service: 'Venue Saya', packages: [] },
    brand: defaultBrand(),
    // not prices — stations carry their own rate; this is the package
    // discount ladder (see 07-pricing.js pkgPrice)
    rates: { hourOff: 5000, maxOff: 2 },
    equip: { ps: { 'Stik': 2 }, billiard: { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 } },
    seq: {},
    staff: [], stations: [],
    catalog: { store: [], service: [] },
    ingredients: { store: [], service: [] },
    sessions: [], tx: [], shifts: [], requests: [], logs: [], restocks: [], opnames: [], held: [],
    // this device only (06-sync.js DEVICE_KEYS)
    pkg: 'store', theme: null, night: { from: '18:00', to: '06:00' }, density: 'comfy', showPics: true,
    offlineManual: false, lastSync: 0, outbox: [], session: null,
  };
}

function defaultBrand() {
  const b = () => ({ color: null, color2: null, style: 'ambient', intensity: 60, anim: true, font: 'modern', celebrate: true, logo: '', qris: '', address: '', phone: '', social: '', wifi: '', footer: 'Terima kasih 🙏' });
  return { store: b(), service: b() };
}

/* A starting emoji for a new product, from its name. The owner can change
   it or upload a photo. */
const EMOJI = [[/matcha|teh tarik/i, '🍵'], [/kopi|americano|cappuccino|latte|espresso|sachet/i, '☕'], [/coklat|chocolate/i, '🍫'], [/nasi/i, '🍛'], [/indomie rebus|soto|bakso/i, '🍲'], [/mie|pop mie|indomie/i, '🍜'], [/roti|toast/i, '🍞'], [/kentang|fries/i, '🍟'],
  [/chitato|trick|keripik/i, '🥔'], [/wafer/i, '🧇'], [/oreo|biskuit|cookie/i, '🍪'], [/kacang/i, '🥜'], [/aqua|air mineral/i, '💧'], [/es teh/i, '🧊'], [/teh/i, '🧃'], [/yogurt|susu/i, '🥛'], [/cola|soda|sprite|fanta/i, '🥤'], [/gula/i, '🍚'], [/minyak/i, '🫗'], [/tisu/i, '🧻'], [/rokok/i, '🚬'], [/es krim|ice cream/i, '🍦']];
const guessEmoji = (name) => { const m = EMOJI.find(([re]) => re.test(name || '')); return m ? m[1] : ''; };

/* Saved data from an older version gets safe defaults. Must not change
   records (that would look like a local edit to sync). */
function migrate(s) {
  if (!s.night) s.night = { from: '18:00', to: '06:00' };
  if (!s.density) s.density = 'comfy';
  if (s.showPics === undefined) s.showPics = true;
  if (!s.brand) s.brand = defaultBrand();
  ['store', 'service'].forEach((pk) => { s.brand[pk] = { ...defaultBrand()[pk], ...(s.brand[pk] || {}) }; });
  if (!s.ingredients) s.ingredients = { store: [], service: [] };
  for (const k of ['staff', 'stations', 'sessions', 'tx', 'shifts', 'requests', 'logs', 'restocks', 'opnames', 'held', 'outbox']) if (!Array.isArray(s[k])) s[k] = [];
  if (!s.catalog) s.catalog = { store: [], service: [] };
  if (!s.seq) s.seq = {};
  delete s.ownerPass;                               // the demo build kept it here
  delete s.happy;                                   // happy hour was removed
  /* Station prices used to live in one `rates` table keyed by kind + tier.
     That doc is deliberately NOT rewritten here: rateRules() reads the old
     shape without throwing, and the server migrates it properly (backend
     db/schema.js). Rewriting it here would look like a local edit and get
     pushed straight over the server's own migration. */
}
