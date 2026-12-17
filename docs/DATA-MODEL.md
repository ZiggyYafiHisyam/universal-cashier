# Data model

The shop is one logical document — what the frontend calls **`S`** and what `GET /api/state` returns as `state` — stored as records:

| Table | Holds |
|---|---|
| `uc_doc` | the small documents: `biz`, `brand`, `rates`, `equip`, `seq`, `auth` (server only) |
| `uc_rows` | one row per record: `coll` (`tx`, `shifts`, `product.store`, `ingredient.service`, …), `id`, `data` (JSONB), `ord`, `ver` |
| `uc_tomb` | deleted record ids, so other devices learn about deletes |
| `uc_meta` | `db_id` (changes on reset), the global `version` |
| `uc_server_log` | the request log written by the middleware |

Readable views for the Neon SQL editor: `v_transactions`, `v_products`, `v_shifts`, `v_staff` (no hashes), `v_activity`.

Locally without `DATABASE_URL`, the same structure lives in one JSON file (`backend/data/db.json`).

The authoritative shapes are in [backend/src/db/schema.js](../backend/src/db/schema.js) and [collections.js](../backend/src/db/collections.js); this file is the prose version.

---

## Shared vs. per device

Two cashiers in one shop share products and prices. They do **not** share "this screen is in dark mode".

**Shared — in the database, synced to every till:**

`v` · `biz` · `brand` · `staff` (names only) · `catalog` · `ingredients` · `stations` · `rates` · `equip` · `sessions` · `tx` · `shifts` · `requests` · `restocks` · `opnames` · `logs` · `held` · `seq`

**Per device — only in that browser's localStorage, never sent:**

| Field | What |
|---|---|
| `pkg` | `store` or `service` — which package this screen is on |
| `theme` | `null` (follow the system) · `light` · `dark` · `auto` (by schedule) |
| `night` | `{ from: '18:00', to: '06:00' }` — when `auto` goes dark |
| `density` | `comfy` or `ringkas` (compact, for small tablets) |
| `showPics` | product photos on the POS tiles |
| `session` | who is logged in on this screen |
| `outbox` | work done offline, waiting to sync |
| `offlineManual` | the forced-offline switch |
| `lastSync` | when this screen last agreed with the server |

**Server only — never sent to any device:** `auth` (owner password hash, token generation, lockout counters) and each cashier's `pinHash`, `gen`, `fails`, `lockUntil`.

The split is at the top of [frontend/js/06-sync.js](../frontend/js/06-sync.js): **`SYNC_COLLS`** / **`SYNC_DOCS`** and **`DEVICE_KEYS`**. Add a field to the wrong one and it will either sync when it should not, or fail to. `db/schema.js` `normalize()` strips the device keys again on the way in, so a buggy client cannot force one into the shop's data.

---

## Ids

`prefix_random7` — `tx_k3f9a2b`, `sh_qiayagu`, `ing_kopi`. Generated on whichever side creates the record ([frontend/js/02-helpers.js](../frontend/js/02-helpers.js) `uid`, [backend/src/lib/ids.js](../backend/src/lib/ids.js) `uid`) and never reused. Products created in the app get `si_…` ids, ingredients `ing_…`, stations `st_…`.

Ids are the merge key. Two tills that both create records offline will not collide, and a merge unions by id — which is why nothing generates sequential ids except transaction codes.

---

## Settings

### `v`
Schema version. `1`. `migrate()` (frontend) and `normalize()` (backend) bring older documents up to it.

### `biz`
`{ store: 'Kopi Senja', service: 'Arena Senja', packages: ['store', 'service'] }` — the business name per package and which packages it uses, chosen in setup step 2 (one or both; changeable in Pengaturan). `packages: []` = not chosen yet. Data saved before this field existed has no `packages` and counts as both. The name is, shown in the sidebar, on receipts and on the splash.

### `auth` — server only
`{ ownerEmail, ownerHash, gen, fails, lockUntil, locks, setupAt }`. `ownerEmail` is the owner's login (lowercase); `ownerHash` is a scrypt hash; empty means the shop has not been set up and `POST /api/setup` is open. `gen` is bumped when the password changes, which revokes every older owner token. Never part of any response.

### `staff`
`{ id, name, active, pkgs }` on devices; on the server also `pinHash` (scrypt), `gen`, `fails`, `lockUntil`. `pkgs` is where the cashier works: `['store']`, `['service']` or both; cashiers saved before it existed have none and count as both. Names are unique across both packages (sales and shifts record the cashier by name). Changed only through `/api/staff`.

### `brand`
`{ store: Brand, service: Brand }` — each package has its own look.

```js
{
  color:     '#ea580c' | null,   // null = neutral palette from the stylesheet
  color2:    '#06b6d4' | null,   // null = derived from `color`
  style:     'classic' | 'ambient' | 'neon' | 'bold',
  intensity: 60,                 // 0-100, how strong the style reads
  anim:      true,               // drifting background light
  font:      'modern' | 'rounded' | 'condensed' | 'serif' | 'mono',
  celebrate: true,               // confetti on success
  logo:      '',                 // base64 data URL, shrunk to <=256px WebP (<= ~300KB)
  qris:      '',                 // the shop's static QRIS image, PNG <= ~700KB
  address:   'Padang · Sumatera Barat',
  phone:     '', social:  '', wifi: '',
  footer:    'Terima kasih 🙏'
}
```

`color` through `font` drive the whole surface; `address` through `footer` print on the 58mm receipt. One brand colour produces every CSS variable via `themeVars()` ([frontend/js/09-brand.js](../frontend/js/09-brand.js)), which also picks black or white button text for contrast. Status colours (ok / warn / danger) never change with the brand.

The logo shows in the app and on printed reports, not on 58mm receipts — thermal printers make a mess of it. `qris` is shown when the cashier picks QRIS and on the customer display; `GET /api/public` leaves it out to stay small.

### `rates`
`{ hourOff: 5000, maxOff: 2 }` — **not a price list.** Each station carries its own `rate` in Rupiah per hour; this is only the house rule for a longer booking: `hourOff` comes off every hour after the first, at most `maxOff` times.

| booking | at Rp 15.000/hour |
|---|---|
| 1 jam | 15.000 |
| 2 jam | 30.000 − 5.000 = **25.000** |
| 3 jam | 45.000 − 10.000 = **35.000** |
| 4 jam | 60.000 − 10.000 = **50.000** (the cap bites) |

Set `hourOff: 0` for no discount at all. Overtime and open billing ignore the ladder entirely and bill a quarter of the station's hourly rate per started 15 minutes.

Shops set up before stations had their own rate kept a `{ ps, billiard }` table here. The server migrates that on load: each station takes the rate it used to point at, `tier` is dropped, and `hourOff` starts at 0 so nothing is silently discounted (`normalize()` in [backend/src/db/schema.js](../backend/src/db/schema.js)).

### `equip`
`{ ps: { 'Stik': 2 }, billiard: { 'Stik biliar': 2, 'Set bola': 1, 'Kapur': 1 } }` — the checklist template offered when a session starts. The actual counts are copied onto the session as `equipOut`.

### `seq`
`{ '2026-12-11cashstore': 7 }` — per day, per method, per package counters behind the transaction codes. A merge keeps the **highest** value from either side, so two tills cannot mint the same code.

---

## Catalogue

### `catalog` — `{ store: Product[], service: Product[] }`

```js
{
  id:        'si1',
  name:      'Kopi Susu Gula Aren',
  cat:       'Kopi',              // free text; the POS tabs are the distinct values
  price:     18000,
  stock:     60,                  // IGNORED when `recipe` is set
  min:       10,                  // low-stock threshold
  fnb:       true,                // asks hot/iced, sugar, spiciness, notes
  barcode:   '8992760221028',     // USB scanners type it then press Enter
  packQty:   24,                  // 0 = no pack price
  packPrice: 84000,               // the price for a whole packQty
  promo:     10,                  // percent off, 0 = none
  emoji:     '☕',
  img:       'data:image/webp;…', // optional photo, shrunk to 200px
  recipe:    [ { ingId: 'ing_kopi', qty: 18 } ]   // optional
}
```

**`fnb: true`** is why tapping a coffee opens a modal instead of adding it straight to the cart.

**Pack pricing**: at `qty >= packQty` you pay `floor(qty/packQty) * packPrice` plus the remainder at unit price. Aqua ×24 is Rp 84.000; ×25 is Rp 88.000.

**`promo`** is applied to the unit price and rounded to Rp 100. It does not apply to `packPrice`.

**`recipe` changes what `stock` means.** A product with a recipe has no stock of its own:

```
stockOf(product) = min over its ingredients of floor(ingredient.stock / qty_per_portion)
```

Selling it deducts the ingredients. `GET /api/products` reports this as **`sellableStock`** alongside `hpp` (cost of goods from the ingredient costs) and `margin`. The product editor shows all three.

### `ingredients` — `{ store: Ingredient[], service: Ingredient[] }`

```js
{ id: 'ing_kopi', name: 'Biji kopi', unit: 'gr', stock: 2500, min: 500, cost: 250 }
```

`cost` is Rupiah **per unit**, which is what makes HPP and margin work. Deleting an ingredient a recipe uses is refused, naming the products.

### `stations` — service package only

```js
{ id: 'ps2', name: 'PS 2', kind: 'ps' | 'billiard', rate: 15000, img: '', maint: false }
```

`rate` is this station's own price in Rupiah per hour, `0` until the owner sets it — a VIP room is just a station with a bigger number, which is why there is no tier. `img` is an optional photo (a data URL, shrunk to 200px, shown on the floor grid and in the rate editor). `maint: true` takes it off the floor. Status is never stored — it is computed from whether a session is on it and how much time is left (`free` · `active` · `soon` ≤10 min · `over` · `maint`).

---

## Operations

### `tx` — every sale and rental bill

```js
{
  id:     'tx_k3f9a2b',
  code:   'CASH-111226-004',        // CASH|QRIS - DDMMYY - daily counter
  at:     1796979042102,
  pkg:    'store',
  shiftId:'sh_qiayagu',
  cashier:'Qori',
  kind:   'sale' | 'rental',
  lines: [ { itemId: 'si1',         // absent on a rental/manual line
             name:  'Kopi Susu Gula Aren',
             qty:   2,
             price: 18000,          // unit price at the time of sale
             total: 36000,          // after pack price and promo
             mods:  'Hot, less sugar',
             note:  '',
             fnb:   true } ],
  sub:    36000,                    // sum of line totals
  disc:   0,                        // transaction-level discount, in Rupiah
  total:  36000,
  method: 'cash' | 'qris',
  paid:   50000,                    // cash handed over; equals total for QRIS
  status: 'paid' | 'void_pending' | 'voided',
  synced: true,                     // has it reached the server
  orderType: 'dinein' | 'takeaway' | '',
  table:  '4',
  station:'PS 2',                   // rentals
  minutes: 120,                     // rentals
  moves:  { ing_kopi: 36, ing_susu: 300, ing_cup: 2 }
}
```

**`lines[].price` and `total` are frozen at the time of sale.** Changing a price later does not rewrite history, which is why an old receipt reprints correctly.

**`moves` is the important one.** It is exactly what left the shelf, by stock id — ingredients for a recipe product, the product itself otherwise. Three things depend on it:

1. an approved void returns precisely this, even if the recipe changed since;
2. a conflict merge replays it onto another till's stock figures without double-counting;
3. the low-stock toast after a sale knows what to check.

**Voided transactions are excluded from every report** and from the expected-cash figure at shift close.

### `shifts`

```js
{
  id: 'sh_qiayagu', pkg: 'store', cashier: 'Qori',
  openAt: …,  openCash: 300000,  denomsOpen: { '50000': 2, '20000': 5, … },
  closeAt: … | null,              // null = still open
  cashSales: 336000, qrisSales: 128000, txCount: 23,
  expectedCash: 636000,           // openCash + cash sales
  countedCash:  636000,           // what was physically counted
  denomsClose:  { … },
  variance: 0,                    // counted - expected
  note: '',                       // REQUIRED when variance != 0
  verified: false, verifiedAt: null
}
```

`closeAt === null` is the definition of the open shift; there is at most one per package. The denomination maps are kept so a disputed count can be re-examined note by note.

`expectedCash` is computed server-side from the shift's own transactions — a till cannot assert it.

### `sessions` — rentals in progress

```js
{
  id: 'ss_…', stationId: 'ps2',
  mode: 'prepaid' | 'open',
  hours: 2,                        // 0 for open billing
  startAt: …,
  ext: [ { min: 30, at: … } ],     // extensions
  rate:     15000,                 // the station's Rp/hour, LOCKED at start
  pkgPrice: 35000,                 // what the package costs, LOCKED at start (0 for open billing)
  customer: 'Dimas',
  tab: [ { itemId: 'si3', name: 'Kopi Sachet', price: 6000, qty: 2 } ],
  equipOut: { 'Stik': 2 },         // handed out
  equipBack: { 'Stik': 2 },        // returned, set on stop
  moves: [ { from: 'ps3', to: 'ps5', at: … } ],   // station moves
  by: 'Mutya',
  warned: { soon: true, over: false },            // so an alert fires once
  stopAt: … , stopReason: 'Pelanggan pulang'      // set on stop
}
```

A session is **deleted** once its bill is paid — the record of it is the resulting `tx`. So `sessions` is only ever "what is on the floor right now", which is why the floor view is cheap.

`rate` and `pkgPrice` being copied here, not looked up, is what locks the price at the start. Raising a station's rate mid-game, or moving the customer to a dearer station, does not reprice a session already running — the new rate applies to the next booking.

**Billing** (`sessionBill`, in both [frontend/js/16-floor.js](../frontend/js/16-floor.js) and [backend/src/routes/sessions.routes.js](../backend/src/routes/sessions.routes.js)):

- prepaid: the locked `pkgPrice`, plus each extension pro-rata on the locked hourly rate (an extension is extra time, not a longer package, so it gets no ladder discount), plus overtime per **started** 15 minutes
- open billing: per **started** 15 minutes from `startAt`
- plus the tab at the prices recorded on it

Note `tab` items were already deducted from stock when added, so the rental `tx` does not deduct them again.

### `requests` — void and refund

```js
{ id: 'rq_…', txId: 'tx_…', type: 'Void' | 'Refund', reason: 'Salah input item',
  by: 'Qori', at: …, status: 'pending' | 'approved' | 'rejected',
  pkg: 'store', decidedBy: 'Owner', decidedAt: … }
```

A cashier creates it; **only the owner can decide it**. Approving returns the stock. A merge prefers a decided request over a pending one, so an owner's decision cannot be undone by a till that had not heard about it.

### `restocks`

```js
{ id: 'rs_…', at: …, pkg: 'store', itemId: 'ing_kopi', name: 'Biji kopi',
  qty: 1000, supplier: 'CV Tirta Sumbar', cost: 250000, by: 'Owner' }
```

`cost` is the total purchase price, not per unit — it is what was paid the supplier.

### `opnames` — physical counts

```js
{ id: 'op_…', at: …, pkg: 'store', by: 'Owner', note: '',
  items: [ { itemId: 'ing_kopi', name: 'Biji kopi',
             system: 3464, counted: 3000, diff: -464 } ] }
```

The counted figure becomes the new stock **and** the difference is written down. Counting exists to surface the discrepancy, not to quietly erase it — so `system` is kept alongside `counted`.

### `logs` — the audit trail

```js
{ id: 'lg_…', at: …, who: 'Owner', action: 'Void disetujui',
  detail: 'QRIS-111226-003 · Rp 84.000 · stok dikembalikan', pkg: 'store' }
```

Newest first. Devices and the server's working set keep the latest 600; the database keeps all of them. This is the owner's Activity Log screen. It is **not** the request log — that one is `uc_server_log` (`GET /api/logs/server`).

Appended from the frontend by `log()` and from the backend by `recordAudit()` (via `res.locals.audit`). Lines are write-once: nobody can edit or delete them through the API.

### `held` — parked orders

```js
{ id: 'hd_…', at: …, pkg: 'store', cart: [ … ], discount: { … }, table: '4', by: 'Qori' }
```

The POS "Hold" button, for the customer who wanders off to pick another drink. Shared, so another till can resume it.

---

## Reading the numbers

Three conventions worth knowing before you touch the maths:

**Money is integer Rupiah.** No cents, no floats. Prices derived from a percentage are rounded to Rp 100 (`r100`), because nobody hands over Rp 37 in change. The rounding happens at the unit price, then quantities multiply — so the line total is always a clean number.

**Times are `Date.now()` milliseconds.** Stored raw, formatted at the edge. No timezone is recorded: the shop, the till and the server are in the same room.

**Quantities can be fractional.** 18 grams of coffee, 150ml of milk. Stock arithmetic rounds to 3 decimals (`Math.round(x * 1000) / 1000`) to keep floating-point drift out of the figures, and comparisons use a `1e-9` epsilon so "exactly enough" does not read as "short".

---

## Cold start and reset

A new database is empty: no products, staff, stations or history — no demo data at all. The first visitor sees *Setup pertama*: step 1 creates the owner account (setup code, email, password), step 2 picks Store, Service or both and names each; the owner then adds products, cashiers and stations, and the dashboard's *Mulai di sini* checklist tracks what is left.

To wipe a shop and start over:

```bash
DATABASE_URL=postgres://… npm run db:reset     # asks you to type RESET
```

It empties every table and gives the database a new `db_id`; every device notices on its next sync, drops its local copy and shows the setup screen. `npm run db:status` shows the version and record counts.
