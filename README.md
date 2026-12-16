# Universal Cashier

POS for shops (**Store Package** — cafés, F&B, minimarts) and rental venues (**Service Package** — PlayStation & billiards). One app, two modes, Bahasa Indonesia UI.

Operator flow: open a shift with cash counted by denomination → serve customers → stopping a session early needs a reason → bill (cash or QRIS) → close the shift with a denomination count and a required note for any variance → the owner verifies.

| Part | Where | What it is |
|---|---|---|
| **Frontend** | [frontend/](frontend/) | The app. Plain HTML/CSS/JS, no build step. Works offline. |
| **Backend** | [backend/](backend/) + [api/](api/) | Node + Express API with request-log and audit middleware. Runs as a Vercel function or a plain Node server. |
| **Database** | Neon Postgres | Created automatically on first request. A JSON file stands in locally when no database is set. |

Docs: [API](docs/API.md) · [Architecture](docs/ARCHITECTURE.md) · [Data model](docs/DATA-MODEL.md)

---

## Deploy: Vercel + Neon

1. **Neon** — create a project (region *AWS Asia Pacific (Singapore)*, next to the Vercel function region `sin1`). Copy the **pooled** connection string (host contains `-pooler`). Or add Neon from Vercel's *Storage* tab, which sets `DATABASE_URL` for you.
2. **Vercel** — import the repository. No framework, no build: everything is in [vercel.json](vercel.json).
3. **Environment variables** (Project → Settings → Environment Variables; tick *Preview* to test a branch, *Production* for `main`):

   | Variable | Value |
   |---|---|
   | `DATABASE_URL` | the Neon pooled connection string |
   | `AUTH_SECRET` | 32+ random characters: `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"` |
   | `SETUP_CODE` | any code you choose; asked once on the first screen |

   Everything else is optional — see [.env.example](.env.example).
4. **Redeploy**, then open `https://<deployment>/api/health`. It should say `"ok": true, "store": "postgres"`; if not, `problems` names what is missing. `build.commit` shows which commit is live.
5. Open the app → **Setup pertama**:
   1. *Buat akun Owner*: setup code, email, password.
   2. *Pilih paket*: tick Store, Service or both; a *Nama usaha* field appears under each ticked package → *Lanjutkan*.

   Then add products, cashiers (Staf), stations and the QRIS image (Pengaturan); the dashboard's *Mulai di sini* checklist tracks it. From then on the link opens the normal login — or straight into the app on the owner's device while *Ingat perangkat ini* is valid (30 days).

The tables are created on the first request. Browse them in Neon's SQL editor through the views `v_transactions`, `v_products`, `v_shifts`, `v_staff`, `v_activity`.

**Preview vs production.** A branch deploys as a Preview; if Preview and Production use the same `DATABASE_URL` they share the shop. Give Preview its own Neon branch to keep them apart.

**Wipe and start over:** `DATABASE_URL=… npm run db:reset` (asks you to type `RESET`). Every device notices and returns to the setup screen.

---

## Run locally

```bash
npm install
npm run dev             # http://localhost:4000
```

The Node server serves the frontend too, so it is one process on one port. Without `DATABASE_URL` the data lives in `backend/data/db.json`; with it (in `.env`), the same Postgres code as production runs.

| Command | What it does |
|---|---|
| `npm run dev` | Start with auto-restart (`node --watch`) |
| `npm start` | Start without watching |
| `npm run db:init` | Create the tables (also happens automatically) |
| `npm run db:status` | Database id, version, record counts |
| `npm run db:reset` | Wipe everything — cold start |
| `npm run check` | Frontend wiring, load order, pricing / recipe / sync maths |
| `npm run check:api` | A cold start through the real API on a throwaway database |
| `npm test` | Both checks |

`CHECK_DATABASE_URL=postgres://… npm run check:api` runs the API check on Postgres — **it wipes that database**, so use a test one or a Neon branch.

**Other tills and tablets** on the same WiFi: the server prints a `Jaringan http://192.168.x.x:4000` address. **Customer display**: the screen icon in the cashier top bar opens `#display` for a second monitor in the same browser.

---

## How it works

### Offline-first with delta sync

A POS cannot stop because the WiFi dropped, so each device keeps a working copy of the shop (`S`) in memory and `localStorage`, renders from it, and syncs in the background ([frontend/js/06-sync.js](frontend/js/06-sync.js)):

```
save()  ->  localStorage                                   (instant, offline-safe)
        ->  PATCH /api/state  { base, upsert, remove, set }  (only changed records, debounced)
poll    ->  GET /api/state?since=<version>                   (only what other devices changed)
```

The server is the source of truth. If a record was changed elsewhere since `base`, the push gets **409** with the newer data; the device merges (stock: server + its own delta) and pushes again. Offline, everything keeps working and is sent when the connection returns. Details in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

**What a cashier's device may change** is decided on the server: stock, sales, shifts, sessions, void *requests* — never prices, products, settings, staff, approvals or shift verification.

### Logins

- The **owner** signs in with email + password, **cashiers** with a 4–6 digit PIN. The owner's device remembers the email and, with *Ingat perangkat ini*, stays signed in for `OWNER_REMEMBER_DAYS` (30); it opens on the Owner tab.
- Packages: only the ones chosen at setup show up; the owner switches between two with the badge in the top bar and changes the choice in Pengaturan → Paket usaha. Both are checked by the server and stored as scrypt hashes; the app never sees them.
- 5 wrong attempts lock the account for 5 minutes (doubling up to an hour).
- Changing a PIN or the password, or deactivating a cashier, signs that person out everywhere.
- **Offline:** a cashier who signed in online on a device can unlock that device offline with their PIN while their login is still valid (14 h). The owner always needs a connection.

### A request through the backend

```
browser
  ├─ requestId          req.id + req.log, echoed as X-Request-Id
  ├─ requestLog         one log line per request (console, file locally, database)
  ├─ cors               only if CORS_ORIGIN is set
  ├─ compression, json
  ├─ /api/health        no database session
  ├─ configCheck        503 if AUTH_SECRET / DATABASE_URL are missing in production
  ├─ dbSession          load → route → commit (or roll back) → respond
  ├─ attachUser         Bearer token → req.user, re-checked against the database
  ├─ /api/public, /api/setup, /api/auth
  ├─ requireAuth        everything below needs a login
  ├─ /api/state, /api/staff, /api/reports, …   routes → services → db
  ├─ static frontend    (local server only; Vercel serves it from the CDN)
  ├─ notFound           JSON 404
  └─ errorHandler       anything thrown → JSON error
```

That is the order of [backend/src/app.js](backend/src/app.js) and [backend/src/routes/index.js](backend/src/routes/index.js).

### The two logs

| | Request log (middleware) | Activity log |
|---|---|---|
| Written by | [middleware/requestLog.js](backend/src/middleware/requestLog.js) | [middleware/auditLog.js](backend/src/middleware/auditLog.js) + the app's `log()` |
| Stored in | `uc_server_log` (+ console; + `backend/logs/` locally) | `logs` records |
| Looks like | `PATCH /api/state 200 12ms reqId=9f3a who=cashier:Qori` | `Qori · Transaksi · CASH-111226-004 · Rp 46.000` |
| For | debugging | the owner: "who changed this?" |
| Seen in | Owner → Log Aktivitas → **Log server**, `GET /api/logs/server` | Owner → Log Aktivitas |

Writes and failures are always kept; chatty reads (sync polls, health) only when they fail. PINs, passwords and the setup code are redacted. `LOG_LEVEL`, `LOG_TO_DB`, `LOG_KEEP_DAYS` in [.env.example](.env.example).

To record something in the activity log from a route:

```js
res.locals.audit = { action: 'Ubah harga', detail: 'Cappuccino Rp 20.000 → Rp 22.000', pkg: 'store' };
```

It is saved in the same database transaction as the change, and only if the request succeeds.

---

## Where everything is

### Frontend — [frontend/](frontend/)

The scripts share one global scope, so **load order matters**: it is the order of the `<script>` tags in [frontend/index.html](frontend/index.html), and the number prefixes keep it visible. `npm run check` fails if you break it.

| File | Contents |
|---|---|
| [01-config.js](frontend/js/01-config.js) | `API_BASE`, storage keys, poll interval, version, icons |
| [02-helpers.js](frontend/js/02-helpers.js) | `rp()`, dates, `uid()` |
| [03-state.js](frontend/js/03-state.js) | `S`, `UI`, accessors, `log()` |
| [04-stock.js](frontend/js/04-stock.js) | recipe maths: `stockOf`, `needsOf`, `moveStock` |
| [05-api.js](frontend/js/05-api.js) | **the only file that speaks HTTP** |
| [06-sync.js](frontend/js/06-sync.js) | boot, push / pull, merge rules, offline, outbox |
| [07-pricing.js](frontend/js/07-pricing.js) | unit / pack / promo price, totals, receipt codes — **mirror in backend/src/lib/money.js** |
| [08-seed.js](frontend/js/08-seed.js) | the empty shop, brand defaults, emoji guesses, `migrate()` |
| [09-brand.js](frontend/js/09-brand.js) · [10-theme.js](frontend/js/10-theme.js) | brand colours, styles, light / dark |
| [11-ui-kit.js](frontend/js/11-ui-kit.js) | `toast()`, `modal()`, `celebrate()` |
| [12-shell.js](frontend/js/12-shell.js) | `render()`, sidebar, topbar, page router |
| [13-login.js](frontend/js/13-login.js) | first-run setup, login, offline unlock, open shift |
| [14-pos.js](frontend/js/14-pos.js) … [19-shift-close.js](frontend/js/19-shift-close.js) | cashier screens: POS, payment (QRIS), floor, history, stock, close shift |
| [20-owner-dashboard.js](frontend/js/20-owner-dashboard.js) … [25-owner-admin.js](frontend/js/25-owner-admin.js) | owner screens: dashboard, reports, products, ingredients, stock, approvals, staff, logs, settings |
| [26-display.js](frontend/js/26-display.js) | customer display (`#display`) |
| [27-tick.js](frontend/js/27-tick.js) | 1 s tick: clock, timers, alerts |
| [28-boot.js](frontend/js/28-boot.js) | **boot sequence — keep last** |

Styles are in [frontend/styles/](frontend/styles/), loaded in order; `08-responsive.css` stays last.

### Backend — [backend/](backend/)

```
api/index.js                   the Vercel function: exports the Express app
backend/
├── server.js                  local server: port, LAN address, shutdown
├── scripts/db.js              npm run db:init | db:status | db:reset
└── src/
    ├── app.js                 middleware order
    ├── config.js              every setting; the only file that reads process.env
    ├── lib/                   logger, errors, money (pricing), secrets (hashing), ids
    ├── db/
    │   ├── index.js           working set in memory, diff + commit per request
    │   ├── stores/pg.js       Postgres / Neon (tables, views, transactions)
    │   ├── stores/file.js     the JSON file stand-in
    │   ├── collections.js     which collections and documents exist
    │   ├── schema.js          record shapes and guards
    │   └── defaults.js        what a new shop starts with (nothing)
    ├── middleware/            requestId, requestLog, auditLog, dbSession,
    │                          configCheck, auth, rateLimit, notFound, errorHandler
    ├── routes/                one file per area; index.js is the contents page
    └── services/              the business rules: state (sync), sales, stock, reports
```

Routes check input and call a service; services hold the rules; only `db/` knows where data is stored.

---

## Common edits

**Add a product field** — `backend/src/db/schema.js` `PRODUCT_FIELDS` (unlisted fields are dropped), then `frontend/js/22-owner-products.js` `editProduct()` / `saveProduct()`, and `08-seed.js` `migrate()` if old data needs a default.

**Add an endpoint** — the route in `backend/src/routes/<area>.routes.js` with its rule in a service; mount it in `routes/index.js`; a named helper in `frontend/js/05-api.js`; a line in `docs/API.md`.

**Add a page** — a new `frontend/js/NN-page.js`, its `<script>` tag in `index.html`, an entry in `NAV` and `renderPage()` in `12-shell.js`, then `npm run check`.

**Change a price rule** — in **both** `frontend/js/07-pricing.js` and `backend/src/lib/money.js`.

---

## Configuration

All variables, with comments: [.env.example](.env.example). Locally, copy it to `.env`. Read only in [backend/src/config.js](backend/src/config.js).

| Variable | Needed | Notes |
|---|---|---|
| `DATABASE_URL` | Vercel | Neon pooled connection string (`POSTGRES_URL` also works) |
| `AUTH_SECRET` | production | ≥ 32 characters; changing it signs everyone out |
| `SETUP_CODE` | production | asked once at first-run setup |
| `HISTORY_DAYS` | | days of sales each till keeps (62) |
| `TOKEN_TTL_HOURS` | | login lifetime, also the offline window (14) |
| `OWNER_REMEMBER_DAYS` | | owner "Ingat perangkat ini" login (30) |
| `AUTH_MAX_FAILS`, `AUTH_LOCK_MINUTES` | | lockout (5, 5) |
| `LOG_LEVEL`, `LOG_TO_DB`, `LOG_KEEP_DAYS`, `LOG_BODIES` | | request log |
| `CORS_ORIGIN` | | only if the frontend is on another domain |

Locally, `NODE_ENV` defaults to development: no setup code is needed and a missing `AUTH_SECRET` gets a random one per start (so logins do not survive a restart — set one in `.env` if that annoys you).

---

## Security notes

- Secrets are hashed (scrypt), never sent to a device, and redacted from logs. Tokens are revocable and bound to the database they were issued for.
- The first visitor of an empty deployment becomes the owner — that is what `SETUP_CODE` protects. Set it before sharing the URL.
- `X-Robots-Tag: noindex` and the usual security headers are set in `vercel.json`.
- A sale made at a till is priced by the till (it has to work offline). Cashiers cannot change prices or approve voids, and the owner sees every sale, void request and shift variance — that is the control, not the total in the request.

## Known limits

- Receipt numbers come from a per-device counter: two tills selling in the same minute while **both** offline can print the same number (transaction ids stay unique).
- Sales older than `HISTORY_DAYS` are kept in the database and in exports but not loaded onto tills.
- One shop per database.
