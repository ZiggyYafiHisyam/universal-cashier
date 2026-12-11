/* ====================================================================
   db/seed.js — the demo dataset.

   This is a straight port of seed() from the original single-file mockup,
   so a fresh backend comes up with the same 14 days of history, live PS /
   billiard sessions, products, ingredients and recipes the designs show.

   Delete backend/data/db.json and restart to get a clean copy of this.

   Going live for a real shop? Call EMPTY_SHAPE() instead of seedData() in
   db/index.js init(), then add the shop's own products and staff through
   the owner screens or POST /api/products.
   ==================================================================== */
import { uid, pad, dayKey as dkey, startOfDay } from '../lib/ids.js';
import { r100, unitPrice } from '../lib/money.js';

const MIN = 60_000, HOUR = 3_600_000;

/* deterministic PRNG, so the demo history is the same on every machine */
function rng(seed) { return function () { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const hasRecipe = (it) => !!(it && it.recipe && it.recipe.length);

/* An empty dataset with every collection present. Used when db.json holds
   an older/partial document, and as the starting point for a real shop. */
export function EMPTY_SHAPE() {
  return {
    v: 1,
    biz: { store: 'Toko Saya', service: 'Venue Saya' },
    ownerPass: 'owner123',
    brand: defaultBrand(),
    ingredients: { store: [], service: [] },
    staff: [],
    catalog: { store: [], service: [] },
    stations: [],
    rates: { ps: { reguler: 12000, vip: 20000 }, billiard: { reguler: 35000, vip: 50000 } },
    happy: { on: false, start: '10:00', end: '15:00', pct: 20 },
    equip: { ps: { 'Stik': 2 }, billiard: { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 } },
    sessions: [], tx: [], shifts: [], requests: [], logs: [],
    restocks: [], opnames: [], held: [], seq: {},
  };
}

export function seedData() { return seed(); }

function seed() {
  const now = Date.now();
  const s = {
    v: 1, pkg: 'store', theme: null, night: { from: '18:00', to: '06:00' }, density: 'comfy', showPics: true, online: true, lastSync: now,
    biz: { store: 'Kopi & Mart Demo', service: 'Arena PS & Biliar Demo' },
    ownerPass: 'owner123',
    brand: (() => { const b = defaultBrand(); Object.assign(b.store, { color: '#ea580c', style: 'ambient' }); Object.assign(b.service, { color: '#7c3aed', style: 'neon' }); return b; })(), ingredients: { store: [], service: [] },
    staff: [
      { id: 'c1', name: 'Qori', pin: '1234', active: true },
      { id: 'c2', name: 'Zeke', pin: '5678', active: true },
      { id: 'c3', name: 'Mutya', pin: '9012', active: true },
    ],
    catalog: {
      store: [
        ['Kopi Susu Gula Aren', 'Kopi', 18000, 60, 10, 1, ''], ['Americano', 'Kopi', 15000, 70, 10, 1, ''], ['Cappuccino', 'Kopi', 22000, 45, 10, 1, ''], ['Caffe Latte', 'Kopi', 22000, 8, 10, 1, ''],
        ['Teh Tarik', 'Non-Kopi', 15000, 40, 10, 1, ''], ['Matcha Latte', 'Non-Kopi', 24000, 30, 8, 1, ''], ['Coklat', 'Non-Kopi', 20000, 35, 8, 1, ''],
        ['Nasi Goreng', 'Makanan', 25000, 25, 5, 1, ''], ['Mie Goreng', 'Makanan', 20000, 30, 5, 1, ''], ['Roti Bakar', 'Makanan', 15000, 4, 5, 1, ''], ['Kentang Goreng', 'Makanan', 18000, 22, 5, 1, ''],
        ['Chitato 68g', 'Snack', 11000, 24, 6, 0, '8992760221028'], ['Tango Wafer', 'Snack', 9000, 30, 6, 0, '8991102380113'], ['Oreo 133g', 'Snack', 8500, 3, 6, 0, '8992760223015'], ['Kacang Garuda', 'Snack', 7000, 28, 6, 0, '8992775311011'],
        ['Aqua 600ml', 'Minuman', 4000, 96, 24, 0, '8886008101053', 24, 84000], ['Teh Pucuk 350ml', 'Minuman', 4000, 72, 24, 0, '8996001600269', 24, 84000], ['Cimory Yogurt', 'Minuman', 9000, 18, 6, 0, '8993200661473', 0, 0, 10], ['Coca-Cola 330ml', 'Minuman', 7000, 40, 12, 0, '8992761136017'],
        ['Indomie Goreng', 'Kebutuhan', 3500, 120, 40, 0, '089686010947', 40, 120000], ['Gula Pasir 1kg', 'Kebutuhan', 17000, 14, 5, 0, '8998866200011'], ['Minyak Goreng 1L', 'Kebutuhan', 19000, 2, 5, 0, '8993496108010'], ['Tisu 250s', 'Kebutuhan', 12000, 20, 5, 0, '8993053121019'],
      ],
      service: [
        ['Aqua 600ml', 'Minuman', 5000, 48, 12, 0, '8886008101053'], ['Teh Pucuk 350ml', 'Minuman', 5000, 40, 12, 0, '8996001600269'], ['Kopi Sachet', 'Minuman', 6000, 30, 10, 1, ''], ['Es Teh Manis', 'Minuman', 6000, 50, 10, 1, ''], ['Cimory Yogurt', 'Minuman', 10000, 5, 6, 0, '8993200661473'],
        ['Pop Mie', 'Makanan', 9000, 24, 8, 1, '8992388101107'], ['Indomie Rebus Telur', 'Makanan', 14000, 30, 8, 1, ''], ['Roti Bakar', 'Makanan', 15000, 20, 5, 1, ''],
        ["Trick's", 'Snack', 8000, 20, 6, 0, '8992741941204'], ['Kacang Garuda', 'Snack', 7000, 3, 6, 0, '8992775311011'], ['Chitato 68g', 'Snack', 11000, 16, 6, 0, '8992760221028'],
      ],
    },
    stations: [
      ['ps1', 'PS 1', 'ps', 'reguler'], ['ps2', 'PS 2', 'ps', 'reguler'], ['ps3', 'PS 3', 'ps', 'reguler'], ['ps4', 'PS 4', 'ps', 'reguler'],
      ['ps5', 'PS VIP 1', 'ps', 'vip'], ['ps6', 'PS VIP 2', 'ps', 'vip'],
      ['bl1', 'Meja 1', 'billiard', 'reguler'], ['bl2', 'Meja 2', 'billiard', 'reguler'], ['bl3', 'Meja 3', 'billiard', 'reguler'], ['bl4', 'Meja VIP', 'billiard', 'vip'],
    ].map(([id, name, kind, tier]) => ({ id, name, kind, tier, maint: id === 'bl3' })),
    rates: { ps: { reguler: 12000, vip: 20000 }, billiard: { reguler: 35000, vip: 50000 } },
    happy: { on: true, start: '10:00', end: '15:00', pct: 20 },
    equip: { ps: { 'Stik': 2 }, billiard: { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 } },
    sessions: [], tx: [], shifts: [], requests: [], logs: [], restocks: [], opnames: [], outbox: [], held: [], seq: {}, session: null,
  };
  for (const pk of ['store', 'service']) {
    s.catalog[pk] = s.catalog[pk].map((r, i) => ({ id: pk[0] + 'i' + (i + 1), name: r[0], cat: r[1], price: r[2], stock: r[3], min: r[4], fnb: !!r[5], barcode: r[6] || '', packQty: r[7] || 0, packPrice: r[8] || 0, promo: r[9] || 0 }));
  }
  seedIngredients(s); seedEmoji(s);
  // ---- history: 14 days per package, one closed shift per day
  const R = rng(20261202);
  const pick = (a) => a[Math.floor(R() * a.length)];
  const S0 = s; // seed needs nextCode/catalog lookups bound to s
  const code = (method, t, pk) => { const k = dkey(t) + method + pk; S0.seq[k] = (S0.seq[k] || 0) + 1; const d = new Date(t); return (method === 'cash' ? 'CASH' : 'QRIS') + '-' + pad(d.getDate()) + pad(d.getMonth() + 1) + String(d.getFullYear()).slice(2) + '-' + String(S0.seq[k]).padStart(3, '0'); };
  const lp = (it, q) => { const u = r100(it.price * (1 - (it.promo || 0) / 100)); return it.packQty && q >= it.packQty ? Math.floor(q / it.packQty) * it.packPrice + (q % it.packQty) * u : u * q; };
  const cashiers = ['Qori', 'Zeke', 'Mutya'];
  for (let back = 13; back >= 0; back--) {
    const day = startOfDay(now) - back * 86400000;
    for (const pk of ['store', 'service']) {
      const open = day + 8 * HOUR, endCap = back === 0 ? Math.min(now - 10 * MIN, day + 22 * HOUR) : day + 22 * HOUR;
      if (endCap <= open + 20 * MIN) continue;
      const cashier = cashiers[(back + (pk === 'service' ? 1 : 0)) % 3];
      const shiftId = uid('sh');
      const weekend = [0, 6].includes(new Date(day).getDay());
      const n = Math.round((pk === 'store' ? 22 : 12) * (weekend ? 1.35 : 1) * (0.75 + R() * 0.5) * (back === 0 ? Math.max(0.15, (endCap - open) / (14 * HOUR)) : 1));
      const times = Array.from({ length: n }, () => { let h = open + R() * (endCap - open); if (R() < .35) h = Math.min(endCap - MIN, day + (12 + R() * 1.5) * HOUR); if (R() < .3 && pk === 'service') h = Math.min(endCap - MIN, day + (19 + R() * 2.5) * HOUR); return Math.max(open + MIN, Math.min(endCap - MIN, h)); }).sort((a, b) => a - b);
      let cashSum = 0, qrisSum = 0;
      for (const t of times) {
        const lines = []; let minutes = 0, station = null;
        if (pk === 'store') {
          const k = 1 + Math.floor(R() * 3.2);
          for (let j = 0; j < k; j++) { const it = pick(s.catalog.store); const q = R() < .06 && it.packQty ? it.packQty : 1 + Math.floor(R() * 2); const ex = lines.find((l) => l.itemId === it.id); if (ex) ex.qty += q; else lines.push({ itemId: it.id, name: it.name, qty: q, price: unitPrice2(it), mods: '' }); }
          lines.forEach((l) => l.total = lp(s.catalog.store.find((i) => i.id === l.itemId), l.qty));
        } else {
          station = pick(s.stations.filter((x) => x.id !== 'bl3'));
          const hrs = pick([1, 1, 2, 2, 2, 3]); minutes = hrs * 60;
          const rate = s.rates[station.kind][station.tier];
          const hh = s.happy.on && new Date(t).getHours() >= 10 && new Date(t).getHours() < 15 ? .2 : 0;
          lines.push({ name: `Paket ${hrs} jam · ${station.name}`, qty: 1, price: r100(rate * hrs * (1 - hh)), total: r100(rate * hrs * (1 - hh)) });
          const k = Math.floor(R() * 3);
          for (let j = 0; j < k; j++) { const it = pick(s.catalog.service); lines.push({ itemId: it.id, name: it.name, qty: 1, price: it.price, total: it.price }); }
        }
        const sub = lines.reduce((a, l) => a + l.total, 0);
        const disc = R() < .06 ? r100(sub * .1) : 0;
        const method = R() < .55 ? 'cash' : 'qris';
        const total = sub - disc;
        if (method === 'cash') cashSum += total; else qrisSum += total;
        s.tx.push({ id: uid('tx'), code: code(method, t, pk), at: t, pkg: pk, shiftId, cashier, kind: pk === 'store' ? 'sale' : 'rental', lines, sub, disc, total, method, paid: method === 'cash' ? Math.ceil(total / 10000) * 10000 : total, status: 'paid', synced: true, orderType: pk === 'store' ? (R() < .6 ? 'dinein' : 'takeaway') : '', station: station ? station.name : '', minutes });
      }
      const openCash = 300000;
      const variance = back === 0 ? 0 : pick([0, 0, 0, 0, 0, -2000, 5000, -10000]);
      const closeAt = back === 0 ? endCap + MIN : day + 22 * HOUR + 10 * MIN;
      s.shifts.push({ id: shiftId, pkg: pk, cashier, openAt: open - 15 * MIN, openCash, closeAt, cashSales: cashSum, qrisSales: qrisSum, txCount: times.length, expectedCash: openCash + cashSum, countedCash: openCash + cashSum + variance, variance, note: variance ? (variance < 0 ? 'Kembalian kurang teliti saat ramai' : 'Ada uang pas yang tidak diambil kembaliannya') : '', verified: back > 1, verifiedAt: back > 1 ? closeAt + 9 * HOUR : null });
    }
  }
  function unitPrice2(it) { return unitPrice(it); }
  // pending void request for owner
  const lastStore = s.tx.filter((t) => t.pkg === 'store').slice(-1)[0];
  if (lastStore) { lastStore.status = 'void_pending'; s.requests.push({ id: uid('rq'), txId: lastStore.id, type: 'Void', reason: 'Salah input item, pelanggan batal pesan', by: lastStore.cashier, at: lastStore.at + 4 * MIN, status: 'pending', pkg: 'store' }); }
  // live sessions for service package (relative to seed time)
  const mk = (stationId, mode, hours, agoMin, customer, tab, equip) => {
    const st = s.stations.find((x) => x.id === stationId); const startAt = now - agoMin * MIN;
    const hh = s.happy.on && new Date(startAt).getHours() >= 10 && new Date(startAt).getHours() < 15 ? s.happy.pct : 0;
    s.sessions.push({ id: uid('ss'), stationId, mode, hours, startAt, ext: [], rate: s.rates[st.kind][st.tier], hhPct: hh, customer, tab: tab.map(([iid, q]) => { const it = s.catalog.service.find((i) => i.id === iid); return { itemId: iid, name: it.name, price: it.price, qty: q }; }), equipOut: equip, moves: [], by: 'Mutya', warned: {} });
  };
  mk('ps2', 'prepaid', 2, 112, 'Dimas', [['si1', 2]], { 'Stik': 2 });
  mk('ps5', 'open', 0, 47, 'Rafi & teman', [['si6', 1], ['si9', 1]], { 'Stik': 4 });
  mk('bl2', 'prepaid', 1, 66, 'Andre', [], { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 });
  mk('ps4', 'prepaid', 3, 30, '', [], { 'Stik': 2 });
  mk('bl4', 'open', 0, 18, 'Pak Hendra', [['si3', 2]], { 'Stik biliar': 3, 'Set bola': 1, 'Kapur': 2 });
  s.restocks.push({ id: uid('rs'), at: now - 2 * 86400000, pkg: 'store', itemId: 'si16', name: 'Aqua 600ml', qty: 48, supplier: 'CV Tirta Sumbar', cost: 156000, by: 'Owner' });
  s.logs = [
    { id: uid('lg'), at: now - 3 * HOUR, who: 'Owner', action: 'Ubah harga', detail: 'Cappuccino Rp 20.000 → Rp 22.000', pkg: 'store' },
    { id: uid('lg'), at: now - 26 * HOUR, who: 'Owner', action: 'Verifikasi tutup shift', detail: 'Shift Zeke — selisih Rp 0', pkg: 'store' },
    { id: uid('lg'), at: now - 2 * 86400000, who: 'Owner', action: 'Restock', detail: 'Aqua 600ml +48 (CV Tirta Sumbar)', pkg: 'store' },
    { id: uid('lg'), at: now - 50 * MIN, who: 'Mutya', action: 'Pindah stasiun', detail: 'PS 3 → PS VIP 1 (Rafi & teman)', pkg: 'service' },
  ];
  s.tx.sort((a, b) => a.at - b.at);
  return s;
}

export function defaultBrand() {
  const b = () => ({ color: null, color2: null, style: 'ambient', intensity: 60, anim: true, font: 'modern', celebrate: true, logo: '', address: 'Padang · Sumatera Barat', phone: '', social: '', wifi: '', footer: 'Terima kasih 🙏' });
  return { store: b(), service: b() };
}
// demo ingredients + recipes for the Store package's FnB items (matched by name)
export function seedIngredients(s) {
  if (s.ingredients.store.length) return;
  const G = [
    ['kopi', 'Biji kopi', 'gr', 2500, 500, 250], ['susu', 'Susu UHT', 'ml', 12000, 2000, 18], ['aren', 'Gula aren cair', 'ml', 1500, 300, 40],
    ['teh', 'Bubuk teh', 'gr', 800, 150, 120], ['skm', 'Kental manis', 'ml', 2000, 400, 30], ['matcha', 'Matcha bubuk', 'gr', 400, 100, 600],
    ['coklat', 'Coklat bubuk', 'gr', 900, 150, 200], ['cup', 'Cup 16oz + tutup', 'pcs', 300, 50, 900], ['nasi', 'Nasi putih', 'porsi', 40, 10, 3000],
    ['telur', 'Telur', 'butir', 60, 15, 2200], ['mie', 'Mie telur', 'bks', 35, 10, 2500], ['bumbu', 'Bumbu & minyak', 'porsi', 80, 20, 1500],
    ['roti', 'Roti tawar', 'lembar', 9, 10, 800], ['selai', 'Selai & mentega', 'porsi', 50, 10, 2000], ['kentang', 'Kentang beku', 'gr', 4000, 1000, 45],
  ];
  s.ingredients.store = G.map(([k, name, unit, stock, min, cost]) => ({ id: 'ing_' + k, name, unit, stock, min, cost }));
  const RC = {
    'Kopi Susu Gula Aren': { kopi: 18, susu: 150, aren: 30, cup: 1 }, 'Americano': { kopi: 18, cup: 1 }, 'Cappuccino': { kopi: 18, susu: 120, cup: 1 },
    'Caffe Latte': { kopi: 18, susu: 200, cup: 1 }, 'Teh Tarik': { teh: 10, skm: 40, cup: 1 }, 'Matcha Latte': { matcha: 8, susu: 200, cup: 1 },
    'Coklat': { coklat: 25, susu: 200, cup: 1 }, 'Nasi Goreng': { nasi: 1, telur: 1, bumbu: 1 }, 'Mie Goreng': { mie: 1, telur: 1, bumbu: 1 },
    'Roti Bakar': { roti: 2, selai: 1 }, 'Kentang Goreng': { kentang: 150 },
  };
  s.catalog.store.forEach((it) => { const r = RC[it.name]; if (r && !hasRecipe(it)) it.recipe = Object.entries(r).map(([k, qty]) => ({ ingId: 'ing_' + k, qty })); });
}
// product tiles: an emoji per demo product (owners can change it or upload a photo)
const EMOJI = [[/matcha|teh tarik/i, '🍵'], [/kopi|americano|cappuccino|latte|sachet/i, '☕'], [/coklat/i, '🍫'], [/nasi/i, '🍛'], [/indomie rebus/i, '🍲'], [/mie|pop mie|indomie/i, '🍜'], [/roti/i, '🍞'], [/kentang/i, '🍟'],
  [/chitato|trick/i, '🥔'], [/wafer/i, '🧇'], [/oreo/i, '🍪'], [/kacang/i, '🥜'], [/aqua/i, '💧'], [/es teh/i, '🧊'], [/teh pucuk/i, '🧃'], [/yogurt/i, '🥛'], [/cola/i, '🥤'], [/gula/i, '🍚'], [/minyak/i, '🫗'], [/tisu/i, '🧻']];
export function seedEmoji(s) { ['store', 'service'].forEach((pk) => s.catalog[pk].forEach((it) => { if (it.emoji === undefined) { const m = EMOJI.find(([re]) => re.test(it.name)); it.emoji = m ? m[1] : ''; } })); }
// older saved data (before branding / recipes / design options) gets safe defaults
export function migrate(s) {
  if (!s.night) s.night = { from: '18:00', to: '06:00' };
  if (!s.density) s.density = 'comfy';
  if (s.showPics === undefined) s.showPics = true;
  seedEmoji(s);
  if (!s.brand) s.brand = defaultBrand();
  ['store', 'service'].forEach((pk) => { s.brand[pk] = { ...defaultBrand()[pk], ...(s.brand[pk] || {}) }; });
  if (!s.ingredients) { s.ingredients = { store: [], service: [] }; seedIngredients(s); }
}

