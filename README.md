# Universal Cashier

POS for shops (**Store Package**) and rental venues (**Service Package**) — one app, two modes, Bahasa Indonesia UI.
Built on the RAD Playstation operator flow: open a shift with cash counted by denomination → serve customers → stopping a session early needs a reason → bill → close the shift with a denomination count and a required note for any variance → the owner verifies.

This used to be a single `index.html` mockup. It is now a three-part project:

| Part | Where | What it is |
|---|---|---|
| **Frontend** | [frontend/](frontend/) | The app. Plain HTML/CSS/JS, no build step, no framework. |
| **Backend** | [backend/](backend/) | Node + Express API, with logging and audit middleware. |
| **Database** | [backend/data/db.json](backend/data/) | Temporary JSON store — one file, readable, swappable. |

---

## Run it

```bash
npm run install:all     # installs backend deps (express, cors) — once
npm run dev             # starts everything on http://localhost:4000
```

Open **http://localhost:4000**. The backend serves the frontend, so there is one process and one port.

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-restart on save (`node --watch`) |
| `npm start` | Start without watching |
| `npm run reset` | Delete the database → next start re-seeds the demo data |
| `npm run check` | Check the frontend wiring and load order |
| `npm run check:api` | Walk the whole operator flow against the real API |
| `npm test` | Both checks |

**Demo logins**

| Role | Login |
|---|---|
| Cashier Qori / Zeke / Mutya | PIN `1234` / `5678` / `9012` |
| Owner | password `owner123` |

Pick **Store** or **Service** on the login screen. While a shift is open the cashier side is locked to that shift's package — close the shift to switch.

**Other tills and tablets** on the same WiFi: use the `Jaringan http://192.168.x.x:4000` address the server prints on startup. Nothing to configure — they will find the API on the same origin.

**Customer display**: the screen icon in the cashier top bar opens `#display` for a second monitor or tablet.

---

## How a request flows

Worth reading once — after this, every file below has an obvious place.

### 1. The frontend keeps the whole dataset in memory

A POS cannot stop working because the WiFi dropped. So the frontend holds the entire dataset in one global object called **`S`** and renders from that. Every action changes `S` and calls **`save()`**.

`save()` is synchronous and does two things:

```
save()  ->  localStorage          (instant, works offline)
        ->  PUT /api/state        (debounced ~700ms)
```

### 2. The backend owns the truth

```
GET  /api/state   ->  { rev, state }      pull the whole document
PUT  /api/state   <-  { rev, state }      push it back; 409 if rev is stale
```

`rev` is a counter. A till sends the rev it last saw. If the server has moved on, the push is refused, and the till **pulls, merges, and pushes again** — so two cashiers ringing up at the same second never lose each other's sales. The merge rules are in [frontend/js/06-sync.js](frontend/js/06-sync.js) (`mergeDocs`).

### 3. Offline work is queued, not lost

Every state-changing action also calls `queue('tx', id)`, which appends to `S.outbox`. When the connection is back, the outbox is posted to `POST /api/sync/outbox`, which records in the audit trail *when the sale actually happened* versus when it arrived. That is what you want to see after a power cut.

The status pill in the top bar shows which state you are in. **Pengaturan → Status koneksi** forces offline mode for testing.

### 4. Two things are split by device vs. shop

Some settings belong to one screen, not to the shop:

- **Shared** (goes to the server): products, ingredients, prices, staff, brand, transactions, shifts, sessions, logs…
- **Per device** (stays in that browser): theme, light/dark schedule, compact density, product pictures on/off, which package this screen is on, the login session, the outbox.

The two lists are literally two arrays at the top of [frontend/js/06-sync.js](frontend/js/06-sync.js) — `SERVER_KEYS` and `DEVICE_KEYS`. **If you add a field and it syncs when it should not (or vice versa), that is the file.**

### 5. A request through the backend

```
browser
  │
  ├─ 1  cors              allow the till's origin
  ├─ 2  express.json      parse the body (8mb — logos travel as base64)
  ├─ 3  requestId         req.id + req.log, echoed as X-Request-Id
  ├─ 4  requestLog        ── one access-log line, written when the response ends
  ├─ 5  attachUser        Bearer token -> req.user (never refuses)
  ├─ 6  auditLog          ── after a successful change, write the business log
  │
  ├─ 7  /api routes  ->  services  ->  db
  ├─ 8  static frontend
  ├─ 9  notFound          unknown /api path -> JSON 404
  └─ 10 errorHandler      anything thrown -> JSON error
```

That list is also the order of `app.use()` calls in [backend/src/app.js](backend/src/app.js). Reading that file top to bottom tells you exactly what happens to a request.

---

## Where everything is

### Frontend — [frontend/](frontend/)

No build step. The scripts share one global scope, exactly as the original single file did, so **load order matters**; it is the order of the `<script>` tags in [frontend/index.html](frontend/index.html), and the number prefixes keep it visible. `npm run check` fails if you break it.

**Styles** — [frontend/styles/](frontend/styles/), loaded in order, later files override earlier ones:

| File | Contents |
|---|---|
| [01-tokens.css](frontend/styles/01-tokens.css) | Colour/spacing variables for light + dark, form controls |
| [02-layout.css](frontend/styles/02-layout.css) | Sidebar, topbar, cards, tables, empty states |
| [03-pos.css](frontend/styles/03-pos.css) | Product grid, cart, station cards, bar charts |
| [04-overlays.css](frontend/styles/04-overlays.css) | Modal, toast, tooltip, login screen |
| [05-effects.css](frontend/styles/05-effects.css) | Ambient background, splash, confetti, customer display |
| [06-settings.css](frontend/styles/06-settings.css) | Compact density, brand settings panel |
| [07-print.css](frontend/styles/07-print.css) | 58mm receipt, printed report |
| [08-responsive.css](frontend/styles/08-responsive.css) | Mobile/tablet breakpoints — **keep this last** |

**Scripts** — [frontend/js/](frontend/js/):

| File | Contents | Edit it when… |
|---|---|---|
| [01-config.js](frontend/js/01-config.js) | `API_BASE`, cash denominations, SVG icons | the backend moves host; you want a new icon |
| [02-helpers.js](frontend/js/02-helpers.js) | `rp()`, date/duration formatting, `uid()` | currency or date format changes |
| [03-state.js](frontend/js/03-state.js) | the `S` object, `UI` view-state, accessors, `log()` | — |
| [04-stock.js](frontend/js/04-stock.js) | recipe maths: `stockOf`, `needsOf`, `moveStock` | the recipe rules change |
| [05-api.js](frontend/js/05-api.js) | **the only file that speaks HTTP** | you add an endpoint |
| [06-sync.js](frontend/js/06-sync.js) | `save`, `bootState`, outbox, online/offline, **merge rules** | sync behaviour; which fields sync |
| [07-pricing.js](frontend/js/07-pricing.js) | unit/pack/promo price, totals, transaction codes, happy hour | pricing rules — **mirror it in backend/src/lib/money.js** |
| [08-seed.js](frontend/js/08-seed.js) | demo data + `migrate()` for older saved data | you add a field with a default |
| [09-brand.js](frontend/js/09-brand.js) | brand colour maths, theme styles, presets, fonts | new theme style or preset |
| [10-theme.js](frontend/js/10-theme.js) | light/dark/scheduled, density | — |
| [11-ui-kit.js](frontend/js/11-ui-kit.js) | `toast()`, `modal()`, `celebrate()` | — |
| [12-shell.js](frontend/js/12-shell.js) | `render()`, sidebar, topbar, page router | you add a page — **add it to `NAV` and `renderPage()`** |
| [13-login.js](frontend/js/13-login.js) | login, PIN, open shift, lock screen, auth calls | — |
| [14-pos.js](frontend/js/14-pos.js) | product grid, cart, holds, split bill, discounts | the checkout screen |
| [15-payment.js](frontend/js/15-payment.js) | payment modal, `confirmPayment()`, receipts | payment methods, receipt layout |
| [16-floor.js](frontend/js/16-floor.js) | live stations, sessions, extend/move/stop, session bill | rental rules |
| [17-history.js](frontend/js/17-history.js) | history, reprint, void request | — |
| [18-stock-view.js](frontend/js/18-stock-view.js) | cashier's read-only stock page | — |
| [19-shift-close.js](frontend/js/19-shift-close.js) | close shift, expected vs counted, variance | — |
| [20-owner-dashboard.js](frontend/js/20-owner-dashboard.js) | revenue, charts, best sellers, floor view | — |
| [21-owner-reports.js](frontend/js/21-owner-reports.js) | ranges, CSV export, print/PDF | — |
| [22-owner-products.js](frontend/js/22-owner-products.js) | products & prices, hourly rates, stations | the product editor |
| [23-owner-ingredients.js](frontend/js/23-owner-ingredients.js) | ingredients & recipes | — |
| [24-owner-stock.js](frontend/js/24-owner-stock.js) | restock, stock opname | — |
| [25-owner-admin.js](frontend/js/25-owner-admin.js) | approvals, staff, activity log, settings, **brand editor** | — |
| [26-display.js](frontend/js/26-display.js) | customer display (`#display`) | the second screen |
| [27-tick.js](frontend/js/27-tick.js) | 1s tick: clock, timers, 10-min/overtime alerts | — |
| [28-boot.js](frontend/js/28-boot.js) | **boot sequence — keep last** | startup order |

### Backend — [backend/](backend/)

```
backend/
├── server.js                  start here: port, LAN address, graceful shutdown
├── scripts/reset-db.js        npm run reset
└── src/
    ├── app.js                 MIDDLEWARE ORDER lives here
    ├── config.js              every knob; the only file that reads process.env
    ├── lib/
    │   ├── logger.js          the leveled logger (console + logs/*.log)
    │   ├── errors.js          ApiError + wrap() for async routes
    │   ├── money.js           pricing — mirror of frontend/js/07-pricing.js
    │   ├── format.js          Rp / date formatting for audit-log text
    │   └── ids.js             uid(), day keys
    ├── db/
    │   ├── index.js           THE DATABASE — in-memory + JSON snapshot
    │   ├── schema.js          what every record looks like + the guards
    │   └── seed.js            demo data (ported from the mockup)
    ├── middleware/
    │   ├── requestId.js       req.id + req.log
    │   ├── requestLog.js      the HTTP access log
    │   ├── auditLog.js        the business audit trail
    │   ├── auth.js            token issue/verify, requireAuth, requireOwner
    │   ├── notFound.js        JSON 404
    │   └── errorHandler.js    JSON errors (must stay last)
    ├── routes/                one file per area; index.js is the contents page
    └── services/              the business rules
        ├── state.service.js     whole-document pull/push + rev
        ├── sales.service.js     create a transaction, void flow
        ├── stock.service.js     recipes, deduct/return
        └── reports.service.js   dashboard numbers, CSV
```

**Routes** are thin: they check input and call a service. **Services** hold the rules. **db/** is the only thing that knows data is in a JSON file.

---

## The two logs (different things, easy to confuse)

| | HTTP log | Audit trail |
|---|---|---|
| Written by | [middleware/requestLog.js](backend/src/middleware/requestLog.js) | [middleware/auditLog.js](backend/src/middleware/auditLog.js) |
| Goes to | `backend/logs/app-YYYY-MM-DD.log` + console | the `logs` collection in the database |
| Looks like | `POST /api/transactions 201 12ms reqId=9f3a who=cashier:Qori` | `Qori · Transaksi · CASH-111226-004 · Rp 46.000 · CASH` |
| For | you, debugging | the shop owner, answering "who changed this?" |
| Seen in | the terminal, or `GET /api/logs/server` | Owner → Log Aktivitas |

**To record something in the audit trail from a route**, set `res.locals.audit` and the middleware writes it after the response is sent — the cashier never waits for it:

```js
res.locals.audit = { action: 'Ubah harga', detail: 'Cappuccino Rp 20.000 → Rp 22.000', pkg: 'store' };
```

Nothing is recorded for a failed request, so the trail only ever holds things that actually happened.

**Log level** is `LOG_LEVEL` in `.env`. `debug` also shows the health checks and the 30-second sync polls, which are demoted so they do not bury real traffic (`config.log.quietPaths`). `LOG_BODIES=true` logs request bodies while debugging — PINs and passwords are redacted either way.

---

## The temporary database

[backend/src/db/index.js](backend/src/db/index.js) keeps everything in one JS object and snapshots it to `backend/data/db.json` after each write — written to a `.tmp` file and renamed, so a crash cannot leave a half-written file. Deleting `db.json` starts fresh from the seed.

**It is enough for** one shop, a handful of tills, a few thousand transactions a month. No install, no migrations, and you can open the data in a text editor.

**Replace it when** you need multiple branches or genuinely concurrent writers. Then rewrite *that one file* against SQLite or Postgres and keep the collection API:

```js
db.collection('tx').find(t => t.pkg === 'store')
db.collection('tx').insert({ ... })
db.write(data => { ... })      // bumps rev, schedules a snapshot
```

Nothing outside `db/` knows how the data is stored.

---

## Common edits

**Add a product field** (say, a supplier code)
1. `backend/src/db/schema.js` → add it to `PRODUCT_FIELDS` (anything not listed is dropped, by design)
2. `frontend/js/22-owner-products.js` → `editProduct()` for the input, `saveProduct()` to read it
3. `frontend/js/08-seed.js` → `migrate()` if existing saved data needs a default

**Add an endpoint**
1. `backend/src/routes/<area>.routes.js` → the route; put the rule in a service
2. `backend/src/routes/index.js` → mount it, and add it to the `GET /api` list
3. `frontend/js/05-api.js` → a named helper, so no other frontend file does `fetch`
4. `docs/API.md` → one line

**Add a page**
1. New `frontend/js/NN-my-page.js` with a `myPage()` returning HTML
2. `frontend/index.html` → a `<script>` tag in the right position
3. `frontend/js/12-shell.js` → add to `NAV` and `renderPage()`
4. `npm run check` → confirms the load order still works

**Change a price rule**
Change it in **both** `frontend/js/07-pricing.js` and `backend/src/lib/money.js`. The frontend prices the cart so the cashier sees a total instantly; the backend re-prices on `POST /api/transactions` so a stale or tampered client cannot set its own total. `npm run check:api` asserts they agree.

**Go live for a real shop** (no demo data)
In `backend/src/db/index.js` `init()`, call `normalize(EMPTY_SHAPE())` instead of `normalize(seedData())`, delete `backend/data/db.json`, then add the shop's own products and staff through the owner screens.

---

## Configuration

Copy `.env.example` to `.env`. Every value is read in [backend/src/config.js](backend/src/config.js) and nowhere else.

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `4000` | |
| `HOST` | `0.0.0.0` | `0.0.0.0` so other devices on the WiFi can reach it |
| `DB_FILE` | `data/db.json` | relative to `backend/` |
| `DB_FLUSH_MS` | `400` | debounce before snapshotting to disk |
| `LOG_LEVEL` | `info` | `debug` \| `info` \| `warn` \| `error` |
| `LOG_TO_FILE` | `true` | also write `backend/logs/*.log` |
| `LOG_BODIES` | `false` | log request bodies (noisy) |
| `AUTH_SECRET` | dev value | **change this** — signs the session tokens |
| `TOKEN_TTL_HOURS` | `14` | roughly one long shift |
| `CORS_ORIGIN` | `*` | comma-separated list, or `*` |
| `SERVE_FRONTEND` | `true` | set `false` to run the API alone |

To host the frontend separately (e.g. a tablet loading it from elsewhere), uncomment the `window.UC_API_BASE` line in `frontend/index.html`.

---

## Security — read before exposing this beyond the shop's WiFi

This is built for a shop LAN. Four things are deliberately simple and are **not** safe on the open internet:

1. **PINs and the owner password are stored in plain text** in the database, as the mockup did. The comparison is constant-time, and PINs never appear in any API response — but a leaked `db.json` leaks every credential. They are also in each till's `localStorage` snapshot, so anyone with devtools on a till can read them. Hash them (bcrypt/argon2) before going public, and note that doing so means reworking the offline fallback below, since a browser cannot verify a hash it is not given.
2. **Login falls back to the local copy whenever the API cannot answer.** Only an explicit `401` counts as a wrong credential; a 404, 500, 502 or a dead network all fall through to checking `S.staff` / `S.ownerPass` in the browser. This is deliberate — a till that will not open because the API is down is worse than useless — and it is not a bypass, since the same PIN is still required. But it does mean an attacker who can break the API downgrades auth to the browser's cached copy.
3. **Tokens are signed, not encrypted, and cannot be revoked** before they expire. Change `AUTH_SECRET` from its default; that is what makes them forgeable otherwise.
4. **`POST /api/state/reset` wipes the database** and is not owner-only, because the demo Reset button uses it. Add `requireOwner` to it for a real shop ([backend/src/routes/state.routes.js](backend/src/routes/state.routes.js)).

Also: `PUT /api/state` lets any logged-in till replace the whole document. That is what makes offline-first work, and it is fine when every till belongs to you. It is not a model to expose to the public.

---

## What works

**Cashier — Store Package**
Product grid with categories, search and barcode lookup (USB scanners type then press Enter) · FnB variants (hot/iced, sugar, spiciness, notes) and Dine-In/Takeaway with a table number · pack/wholesale pricing (Aqua 24 = Rp 84.000) and per-item promos · discounts by % or Rp · **hold** an order and **split payment** per item or evenly · cash with change calculation and quick amounts, or static QRIS with manual confirmation · receipt and kitchen-slip printing (58mm) · automatic stock deduction with a low-stock alert

**Cashier — Service Package**
Station grid (PS & billiards) with statuses Tersedia / Aktif / Hampir habis (≤10 min) / Overtime / Perbaikan · prepaid packages (1/2/3 h countdown) or open billing (stopwatch), both charged per started 15 minutes once past the package · regular vs VIP rates and a Happy Hour discount locked in at the session's start · snack tab on a running station · **extend** (+30 min / +1 h) and **move station** with the timer running · equipment checklist on start and end, with a note required for a shortfall · stopping a package early requires a reason · alerts at 10 minutes left and on overtime

**Shared**
Shift open with cash counted by denomination; locking the screen keeps the shift running · shift close showing expected vs counted cash, the variance, and a note **required** when the variance is not 0 · history with reprint and void/refund requests (a cashier cannot void a sale themselves) · offline queue that syncs when the connection returns

**Owner**
Dashboard: today's revenue vs the same time yesterday, transactions, 7-day and hourly charts, payment mix, best sellers, low stock, read-only floor view, recent shift closes · reports (today / 7 / 30 days) with shift closes to **Verify**, restock and opname, CSV export and print/PDF · products & prices, hourly rates, Happy Hour, stations · restock and stock opname · approve or reject voids (stock returns on approval) · staff PINs, role matrix, owner password · activity log · JSON backup

**Branding** — per package: primary colour, logo, receipt info, and theme styles **Klasik / Ambient / Neon / Gradien** each with light and dark, an intensity slider and a background-animation switch · quick presets (Kafe hangat, Gaming malam, Minimarket bersih, Biliar klasik, Pastel manis, Teknis) · font pairs using system stacks only, so they work offline · one brand colour drives the accent and text contrast is picked automatically; status colours never change

**Ingredients & recipes** (Store) — raw ingredients with unit, stock, threshold and cost · a product can have a recipe, and then its stock is computed from its ingredients: selling it deducts them, and an approved void returns exactly what was deducted (stored on the transaction as `moves`) · the product editor shows HPP, margin and how many portions the stock allows

**Polish** — brand splash, branded empty states, confetti on a successful payment and on a zero-variance shift close (switchable, respects reduced motion) · per-device theme mode including a dark **Jadwal** between set hours, **Ringkas** compact density, product pictures on/off · customer display on a second screen

---

## Known limits

- **Stock can go slightly negative across tills while offline.** Two tills selling the last item at the same time will both allow it; the merge keeps both sales and the figure lands where it lands. The server refuses it (`POST /api/transactions` checks), but offline sales bypass that by design — a POS that refuses to sell because the WiFi is down is worse. The stock opname screen is how a real shop fixes the drift.
- **A session's rate is locked at its start**, happy hour included, so moving a regular session to a VIP station does not reprice it. This is a business decision inherited from the mockup — confirm it with the client.
- **`PUT /api/state` sends the whole document.** At a few thousand transactions that is a few hundred KB per push, which is fine on a LAN. Past roughly a year of history, move the busy screens onto the per-resource routes (they already exist and are documented) and trim what `SERVER_KEYS` sends.
- **Out of scope**, per PRD v1: multi-branch, loyalty/membership, IoT TV and light control, tax. (Ingredient recipes were added after v1 for the Store package.)

## Deploying

The app now needs Node running, so a static host alone is not enough. Any small VPS, a Raspberry Pi in the shop, or the shop's own PC works:

```bash
npm run install:all
NODE_ENV=production AUTH_SECRET=something-long npm start
```

Put it behind nginx or Caddy for TLS if it leaves the LAN, and read the Security section first. Back up `backend/data/db.json` — that file is the shop's books.

### Vercel — demo only

`vercel.json` publishes `frontend/` as static files (`outputDirectory: "frontend"`, no build step, no framework). **There is no backend there**, so `/api/...` falls through to `index.html`, the frontend's response-shape check rejects that, and the app drops to the demo data bundled in the browser. Useful for showing the design; useless as a real till, and anything "saved" on it lives only in that visitor's browser.

Two reasons not to put the backend on Vercel: the database is a file on disk, and serverless filesystems are ephemeral and per-instance — the shop's books would vanish between requests and disagree with each other.

Note `vercel.json` is schema-validated and **rejects any key it does not define** — including a `"//"` comment, which fails the deployment before the build with a link to the project-configuration docs. Check changes against the schema before pushing:

```bash
curl -sL https://openapi.vercel.sh/vercel.json -o /tmp/vschema.json
python -c "import json;from jsonschema import Draft4Validator as V; \
  print(list(V(json.load(open('/tmp/vschema.json'))).iter_errors(json.load(open('vercel.json')))) or 'VALID')"
```

## Further reading

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — why it is built this way, and the sync model in detail
- [docs/API.md](docs/API.md) — every endpoint with an example
- [docs/DATA-MODEL.md](docs/DATA-MODEL.md) — every record, field by field
