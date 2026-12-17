# API reference

Base URL: `/api` on the same origin as the app (Vercel: `https://<your-project>.vercel.app/api`, local: `http://localhost:4000/api`). `GET /api` lists the routes at runtime.

Everything is JSON. Except for `health`, `public`, `setup` and the two logins, **every route needs** `Authorization: Bearer <token>`.

**Errors** always look like this:

```json
{ "error": "Selisih bukan Rp 0 — catatan wajib diisi", "status": 400, "reqId": "a1b2c3d4", "details": { "variance": -5000 } }
```

| Status | Means |
|---|---|
| 400 | bad or missing input — `error` is safe to show the user |
| 401 | no token, it expired, or it was revoked (PIN / password changed, cashier deactivated, database replaced) |
| 403 | logged in, but not allowed (almost always: needs the owner) |
| 404 | no such record or route |
| 409 | conflicts with the current state (row changed on another device, shift already closed, stock short, already set up) |
| 429 | too many wrong PINs / passwords (locked for a few minutes) or too many requests from one IP |
| 503 | the server is not configured (`AUTH_SECRET`, `DATABASE_URL`, `SETUP_CODE`) — see `GET /api/health` |
| 500 | a bug — `error` is generic, the details are in the server log under the same `reqId` |

`reqId` matches the `X-Request-Id` response header and the `req_id` column of the server log (`GET /api/logs/server`, table `uc_server_log`).

---

## Before login

### `GET /api/public`
No auth. What the login screen needs, nothing secret:
```json
→ { "dbId": "7f1c…", "version": 42, "setup": true, "needsCode": false,
    "biz": { "store": "Kopi Senja", "service": "Arena Senja", "packages": ["store", "service"] },
    "brand": { "store": { … no qris … }, "service": { … } },
    "staff": [ { "id": "c_…", "name": "Qori", "active": true, "hasPin": true, "pkgs": ["store"] } ],
    "openShifts": [ { "id": "sh_…", "pkg": "store", "cashier": "Qori", "openAt": … } ],
    "historyDays": 62, "serverTime": … }
```
`biz.packages` is `[]` between account creation and the package step. The owner's email is never included. `dbId` changes when the database is wiped (`npm run db:reset`); the app then drops its local copy.

### `POST /api/setup`
First run only. `{ "code": "<SETUP_CODE>", "email": "owner@example.com", "password": "min 8 chars" }` → **201** `{ token }` (an owner token, valid `OWNER_REMEMBER_DAYS`). The business has no package yet (`biz.packages: []`); the app's next step is `PUT /api/settings/packages`. **409** once a shop exists, **401** wrong code, **503** when production has no `SETUP_CODE`. `code` is required in production and whenever `SETUP_CODE` is set.

---

## Auth

PINs and the owner password are stored as scrypt hashes. Tokens are HMAC-signed with `AUTH_SECRET`, last `TOKEN_TTL_HOURS`, and are checked against the database on **every** request, so changing a PIN / the password or deactivating a cashier signs that person's devices out immediately.

After `AUTH_MAX_FAILS` (5) wrong attempts the account is locked for `AUTH_LOCK_MINUTES` (5), doubling each time up to an hour → **429**.

### `POST /api/auth/cashier`
`{ "staffId": "c_…", "pin": "1234", "pkg": "store" }` → `{ token, staff: { id, name } }`. `pkg` (optional) is the package the shift is for: **403** when the cashier does not work in it.

### `POST /api/auth/owner`
`{ "email": "…", "password": "…", "remember": true }` → `{ token, email }`. Email is case-insensitive; a wrong email or password both answer **401** "Email atau password salah". `remember` makes the token last `OWNER_REMEMBER_DAYS` (30) instead of `TOKEN_TTL_HOURS`. A shop set up before owner emails existed records the email used at its first successful login.

### `POST /api/auth/logout`
Stateless: the app forgets its token.

### `GET /api/auth/me`
`→ { user: { role, name, staffId? } | null, email? }` (`email` for the owner only)

---

## State — the sync the app runs on

Each device keeps a full working copy and exchanges **only what changed**. See [ARCHITECTURE.md](ARCHITECTURE.md#the-sync-model).

### `GET /api/state`
`→ { full: true, dbId, version, state: { biz, brand, rates, …, catalog, tx, … }, historyDays }` — transactions of the last `HISTORY_DAYS` days (plus any still waiting for a void decision). No hashes, no PINs.

### `GET /api/state?since=42&dbId=…`
`→ { full: false, dbId, version, set: { biz: … }, rows: { "product.store": [ … ] }, removed: { "held": ["h_…"] } }`
Falls back to `full: true` when `since` is older than the tombstones kept.

### `PATCH /api/state`
```json
{ "base": 42, "dbId": "7f1c…",
  "set":    { "seq": { "CASH-141226": 3 } },
  "upsert": { "tx": [ { … } ], "product.store": [ { "id": "si_…", "stock": 47, … } ] },
  "remove": { "held": ["h_…"] } }
```
→ **200** `{ ok, ignored, version, …changes since base }` or **409** `{ conflicts: [ { coll, id } ], …changes since base }` when a row was changed elsewhere after `base`. The app merges (stock: server + its own delta) and sends again. **409** with `reset: true` means `dbId` no longer matches (database replaced).

What a **cashier** may send is filtered on the server: product / ingredient **stock only**, station `maint` only, shifts without `verified`, void requests always `pending`, transactions never `voided`, the activity log write-once, and nothing in `staff`, `biz`, `brand`, `rates`, `equip`. The owner may send everything except staff (→ `/api/staff`).

### `GET /api/state/meta`
`→ { dbId, version, setup, counts }` — cheap check.

There is deliberately no "replace everything" and no reset over HTTP.

---

## Sync — the offline outbox

### `POST /api/sync/outbox`
`{ "ops": [ { "id": "ob_…", "type": "tx", "ref": "tx_…", "at": …, "by": "Qori", "pkg": "store" } ] }` — receipts of actions done offline (the data itself travels with `PATCH /api/state`). Ops older than a minute land in the activity log with their real time. Idempotent per op id.

### `GET /api/sync/status`
`→ { version, dbId, serverTime }`

---

## Products

### `GET /api/products?pkg=store`
`pkg` is required (`store` or `service`). Optional: `cat`, `q` (name or barcode), `barcode`, `low=true`.

```json
→ { "pkg": "store",
    "categories": ["Kopi", "Non-Kopi", "Makanan", "Snack", "Minuman", "Kebutuhan"],
    "total": 1,
    "rows": [ { "id": "si1", "name": "Kopi Susu Gula Aren", "cat": "Kopi",
                "price": 18000, "stock": 60, "min": 10, "fnb": true,
                "packQty": 0, "packPrice": 0, "promo": 0, "emoji": "☕",
                "recipe": [ { "ingId": "ing_kopi", "qty": 18 }, … ],
                "sellableStock": 50, "hasRecipe": true, "hpp": 9300, "margin": 48 } ] }
```

`sellableStock` is the number you want, not `stock`: for a recipe product it is how many portions the ingredients allow. `hpp` is cost of goods, `margin` a percentage.

### `GET /api/products/:id`
One product, same shape. Accepts an id from either package.

### `POST /api/products?pkg=store` — owner
```json
{ "name": "Kopi Gula Aren", "cat": "Kopi", "price": 18000, "stock": 0, "min": 10,
  "fnb": true, "barcode": "", "packQty": 0, "packPrice": 0, "promo": 0, "emoji": "☕",
  "recipe": [ { "ingId": "ing_kopi", "qty": 18 }, { "ingId": "ing_cup", "qty": 1 } ] }
→ 201 the created product
```
`name` and `price` are required. Any field not in `PRODUCT_FIELDS` ([db/schema.js](../backend/src/db/schema.js)) is dropped — that list is where you add one.

### `PATCH /api/products/:id` — owner
Send only what changes. A price change is written to the audit trail as `Cappuccino harga 20000 → 22000`.

### `DELETE /api/products/:id` — owner
Transaction history keeps the product name, so old receipts still read correctly.

---

## Ingredients

### `GET /api/ingredients?pkg=store`
```json
→ { "pkg": "store", "total": 15,
    "rows": [ { "id": "ing_kopi", "name": "Biji kopi", "unit": "gr", "stock": 2500,
                "min": 500, "cost": 250, "low": false,
                "usedBy": ["Kopi Susu Gula Aren", "Americano", "Cappuccino", "Caffe Latte"] } ] }
```
`cost` is Rp per unit. `usedBy` is which products' recipes reference it.

### `POST /api/ingredients?pkg=store` — owner
`{ "name": "Biji kopi", "unit": "gr", "stock": 2500, "min": 500, "cost": 250 }` — `name` and `unit` required.

### `PATCH /api/ingredients/:id` — owner

### `DELETE /api/ingredients/:id` — owner
**409** if a recipe uses it, naming the products — a recipe pointing at a deleted ingredient would make its product silently unsellable:
```json
{ "error": "Bahan dipakai resep: Kopi Susu Gula Aren, Americano", "status": 409,
  "details": { "products": ["si1", "si2"] } }
```

---

## Transactions

### `GET /api/transactions`
Filters: `pkg`, `range` (`today` | `7d` | `30d` | a number of days), `shiftId`, `status`, `method`, `q` (code, cashier or item name), `limit` (≤500, default 50), `offset`. Newest first.

`→ { "total": 517, "limit": 50, "offset": 0, "rows": [ … ] }`

### `GET /api/transactions/:id`
Accepts the id **or** the code (`CASH-111226-004`).

### `POST /api/transactions` — any logged-in user
```json
{ "pkg": "store", "kind": "sale", "method": "cash", "paid": 50000,
  "lines": [ { "itemId": "si1", "qty": 2, "mods": "Hot, less sugar", "note": "" } ],
  "disc": { "type": "pct", "val": 10 },
  "orderType": "dinein", "table": "4" }
→ 201 { "tx": { … }, "change": 14000 }
```

What the server does, and what it ignores:

- **Re-prices every line from the catalogue.** A `price` sent for a line with an `itemId` is ignored: pack price, promo and rounding are applied server-side. Claim an Aqua 24-pack costs Rp 24 and you will be billed Rp 84.000.
- **A line without `itemId`** is a rental or manual line, so its `price` *is* taken as given — but `name` and a non-negative numeric `price` are required.
- **Checks the stock** and refuses with **409** and what is short:
  ```json
  { "error": "Stok tidak cukup: Biji kopi", "status": 409,
    "details": { "short": [ { "id": "ing_kopi", "name": "Biji kopi", "available": 20, "needed": 36 } ] } }
  ```
- **Deducts the stock** and records exactly what moved on `tx.moves`, so an approved void returns the same amounts even if the recipe changed since.
- **Refuses cash under the total** with 400.
- **Requires an open shift** for the package (or an explicit `shiftId`), and refuses a closed one.
- `kind: "rental"` skips the stock work — a session's snacks were deducted when they went on the tab.

### `POST /api/transactions/:id/void-request` — cashier
```json
{ "type": "Void", "reason": "Salah input item, pelanggan batal pesan" }
→ 201 { "id": "rq_…", "txId": "tx_…", "type": "Void", "status": "pending", … }
```
`reason` is required. The transaction moves to `void_pending`. `type` is `Void` or `Refund`. 409 if the transaction is not `paid`.

---

## Void / refund decisions

### `GET /api/requests`
Filters: `pkg`, `status` (`pending` | `approved` | `rejected`). Each row includes its full `tx`.

### `POST /api/requests/:id/decide` — **owner only**
```json
{ "approve": true }
→ { "request": { "status": "approved", "decidedBy": "Owner", "decidedAt": … }, "tx": { "status": "voided" } }
```
This endpoint is the reason the void flow exists: a cashier gets **403** here, however the UI is reached. On approval a sale's `moves` are returned to stock. 409 on a second decision.

---

## Shifts

### `GET /api/shifts`
Filters: `pkg`, `open=true`, `verified=false` (closed but not yet verified — the owner's queue). An open shift includes live figures:

```json
{ "id": "sh_…", "cashier": "Qori", "openAt": …, "openCash": 300000, "closeAt": null,
  "live": { "cash": 336000, "qris": 128000, "count": 23, "expected": 636000 } }
```

### `GET /api/shifts/:id`
Adds `tx`: every transaction in the shift, oldest first.

### `POST /api/shifts`
```json
{ "pkg": "store", "openCash": 300000, "denomsOpen": { "50000": 2, "20000": 5, … } }
→ 201 the shift
```
The cashier is taken from the token, not the body. **403** if the cashier does not work in that package; **409** if that package already has an open shift. Each package has its own shift, so the shop and the venue can both be open at once.

### `POST /api/shifts/:id/close`
```json
{ "countedCash": 636000, "denomsClose": { … }, "note": "" }
→ the closed shift with cashSales, qrisSales, txCount, expectedCash, countedCash, variance, note
```
**The rule from the RAD flow:** a variance other than Rp 0 requires a note, or **400**:
```json
{ "error": "Selisih bukan Rp 0 — catatan wajib diisi", "status": 400,
  "details": { "variance": -5000, "expected": 636000, "counted": 631000 } }
```
Expected cash is computed server-side as `openCash + cash sales of this shift` (voided sales excluded) — the client cannot assert it. A non-zero variance is logged at `warn`.

### `POST /api/shifts/:id/verify` — **owner only**
409 if not closed, or already verified.

---

## Stations and sessions

### `GET /api/stations`
```json
→ { "rows": [ { "id": "ps2", "name": "PS 2", "kind": "ps", "rate": 15000, "img": "", "maint": false,
                "status": "soon",
                "packages": [ { "hours": 1, "price": 15000 }, { "hours": 2, "price": 25000 },
                              { "hours": 3, "price": 35000 } ],
                "session": { "id": "ss_…", "mode": "prepaid", "hours": 2, "startAt": …,
                             "endAt": …, "customer": "Dimas", "tab": [ … ],
                             "bill": { "timeTotal": 25000, "timeLabel": "Paket 2 j 0 mnt",
                                       "tabTotal": 10000, "total": 35000, "elapsedMs": 6798412 } } } ],
    "rates": { "hourOff": 5000, "maxOff": 2 } }
```
`status` is computed: `free` · `active` · `soon` (≤10 min left) · `over` (overtime) · `maint`.

Each station carries its own `rate` in Rp per hour — a VIP room is a station
with a bigger number, which is why there is no tier. `packages` is what the
floor quotes for 1–3 hours: `rates.hourOff` comes off every hour after the
first, at most `rates.maxOff` times. At Rp 15.000/hour with the defaults,
3 hours is Rp 45.000 − Rp 10.000 = **Rp 35.000**.

### `POST /api/stations` — owner
`{ "name": "PS 7", "kind": "ps", "rate": 15000 }` — `kind` is `ps` or `billiard`; `rate` defaults to 0 (unpriced).

### `PATCH /api/stations/:id` — owner
Change `name`, `rate`, `img` or `maint`. **400** if `rate` is negative. **409** if you try to mark a station under maintenance while a session is running on it.

### `GET /api/sessions`
Everything running, each with its station name, `endAt` and live `bill`.

### `GET /api/sessions/:id/bill`
What it costs right now: the package price locked at the start, plus any extension pro-rata on the locked hourly rate, plus overtime per started 15 minutes. Open billing is per started 15 minutes throughout. The tab is added on top.

### `POST /api/sessions`
```json
{ "stationId": "ps1", "mode": "prepaid", "hours": 2, "customer": "Dimas",
  "equipOut": { "Stik": 2 } }
→ 201 the session
```
**Both the hourly rate and the package price it produced are locked at this moment** and stored on the session as `rate` and `pkgPrice`. Raising the station's price, or moving the customer to a dearer station, never reprices a game in progress — the new rate applies to the next booking. 409 if the station is busy or under maintenance. `mode: "open"` ignores `hours` and sets `pkgPrice` to 0.

### `POST /api/sessions/:id/extend`
`{ "minutes": 30 }` — prepaid only; resets the 10-minute and overtime warnings.

### `POST /api/sessions/:id/move`
`{ "stationId": "ps5" }` — the timer and the rate carry over unchanged. 409 if the target is busy or under maintenance.

### `POST /api/sessions/:id/tab`
`{ "itemId": "si3", "qty": 2 }` → `{ "tab": [ … ], "bill": { … } }`

Tab items leave the shelf **now**, not at checkout, so the stock check happens here (409 if short). They are already deducted by the time the rental bill is posted.

### `POST /api/sessions/:id/stop`
```json
{ "reason": "Pelanggan pulang", "equipBack": { "Stik": 2 } }
→ { "session": { … }, "bill": { … }, "early": true }
```
Stopping a prepaid package before its time is up **requires a reason** — it is money the customer already handed over for time they will not use:
```json
{ "error": "Paket dihentikan lebih awal — alasan wajib diisi", "status": 400,
  "details": { "remainingMs": 2201017 } }
```
This only marks the session. Settle it with `POST /api/transactions` (`kind: "rental"`), then:

### `DELETE /api/sessions/:id`
Takes the settled session off the floor.

---

## Stock

### `GET /api/stock?pkg=store`
Products and ingredients with `status` (`aman` | `menipis` | `habis`). `countable: false` marks a recipe product — count its ingredients, not it.

### `GET /api/stock/low?pkg=store`
Only what needs ordering, products and ingredients together.

### `POST /api/stock/restock` — owner
```json
{ "pkg": "store", "itemId": "ing_kopi", "qty": 1000, "supplier": "CV Tirta Sumbar", "cost": 250000 }
→ 201 { "restock": { … }, "stock": 3464 }
```
`itemId` can be a plain product or an ingredient. **400** for a recipe product — restock its ingredients.

### `GET /api/stock/restocks?pkg=store`
Purchase history, newest first.

### `POST /api/stock/opname` — owner
```json
{ "pkg": "store", "items": [ { "itemId": "ing_kopi", "counted": 3000 } ], "note": "" }
→ 201 { "id": "op_…", "at": …, "by": "Owner",
        "items": [ { "itemId": "ing_kopi", "name": "Biji kopi",
                     "system": 3464, "counted": 3000, "diff": -464 } ] }
```
The counted figure becomes the new stock, and the difference is kept on record — the point of counting is the discrepancy, not a quiet correction. Any mismatch is logged at `warn`.

### `GET /api/stock/opnames?pkg=store`

---

## Staff

### `GET /api/staff`
```json
→ { "rows": [ { "id": "c_…", "name": "Qori", "active": true, "hasPin": true, "pkgs": ["store"], "onShift": false } ] }
```
**PINs never leave the server** (they are stored as hashes). `hasPin` is as close as it gets. `pkgs` = the packages the cashier works in: the app lists them, and lets them open a shift, only there.

### `POST /api/staff` — owner
`{ "name": "Rina", "pin": "4321", "active": true, "pkgs": ["service"] }` — PIN 4–6 digits; names are unique across both packages (**409**); `pkgs` defaults to every package the business uses, and an empty list → **400**.

### `PATCH /api/staff/:id` — owner
Change `name`, `pin` (blank = keep), `active` or `pkgs`. A new PIN, deactivation or a removed package signs that cashier's devices out. **409** renaming / deactivating mid-shift, or removing the package they have a shift open in.

### `DELETE /api/staff/:id` — owner
**409** mid-shift. Their past transactions stay.

---

## Settings

The app saves these through `PATCH /api/state` like everything else; these routes are for scripts.

### `GET /api/settings`
`→ { biz, brand, rates, equip }`

### `PATCH /api/settings` — owner
Accepts `biz`, `rates`, `equip`; each is merged, not replaced. `rates` is **not** a price list — station prices live on the stations. It is only the package discount rule: **400** if `hourOff` is negative or `maxOff` is outside 0–12.
```json
{ "rates": { "hourOff": 5000, "maxOff": 2 } }
```

### `PUT /api/settings/brand/:pkg` — owner
Colour, logo, QRIS image and receipt info for one package. Images are data URLs: logo ≤ ~300KB, QRIS ≤ ~700KB.

### `PUT /api/settings/packages` — owner
`{ "packages": ["store", "service"], "names": { "store": "Kopi Senja", "service": "Arena Senja" } }` → `{ biz }`. At least one package, each with a name. Turning a package off hides it (its data stays); **409** while it has an open shift.

### `POST /api/settings/password` — owner
`{ "current": "…", "password"?: "min 8 chars", "email"?: "…" }` → `{ ok, email, token }`. Changes the password, the login email, or both. A new password signs every other owner session out; use the returned token.

---

## Logs

Two different logs:

### `GET /api/logs` — the business activity log
Filters: `pkg`, `who`, `q`, `limit` (≤600). Newest first; this is the owner's Activity Log screen.
```json
→ { "total": 124, "limit": 100,
    "rows": [ { "id": "lg_…", "at": …, "who": "Owner", "action": "Void disetujui",
                "detail": "QRIS-111226-003 · Rp 84.000", "pkg": "store" } ] }
```

### `GET /api/logs/server` — the request log (middleware) — **owner only**
`?level=warn|error&q=text&limit=200&before=<id>`. Written by the request-log middleware to the database (`uc_server_log`, kept `LOG_KEEP_DAYS`): every write, every failure, and slow requests; chatty reads are skipped. Bodies are redacted (`pin`, `password`, `current`, `code`, `token`).
```json
→ { "rows": [ { "id": 812, "at": …, "level": "warn", "method": "POST", "path": "/api/auth/cashier",
                "status": 401, "ms": 84.2, "who": null, "ip": "…", "req_id": "3c7c34d1", "msg": "PIN salah" } ] }
```
Locally the same lines also go to the console and `backend/logs/app-<day>.log`.

---

## Reports — **owner only** (the whole router)

### `GET /api/reports/summary?pkg=store&range=today`
```json
→ { "pkg": "store", "range": "today", "revenue": 1284000, "txCount": 31, "average": 41419,
    "byMethod": { "cash": 712000, "qris": 572000 },
    "vsYesterday": { "revenue": 1103500, "txCount": 27 },
    "lowStock": [ { "kind": "ingredient", "id": "ing_susu", "name": "Susu UHT",
                    "stock": 400, "min": 2000, "unit": "ml" } ],
    "openShift": { … }, "pendingRequests": 1 }
```
`vsYesterday` compares the *same window* of yesterday, so at 11am it is yesterday up to 11am, not yesterday's whole day.

### `GET /api/reports/daily?pkg=store&days=7`
One row per day (≤90): `{ day, at, revenue, txCount }`.

### `GET /api/reports/hourly?pkg=store`
24 rows for today: `{ hour, revenue, txCount }`.

### `GET /api/reports/best-sellers?pkg=store&range=7d&limit=10`
By quantity, then revenue: `{ itemId, name, qty, revenue }`.

### `GET /api/reports/export?pkg=store&range=30d`
A `.csv` download, one row per transaction line: `kode; waktu; kasir; jenis; item; qty; harga; subtotal; diskon_transaksi; total_transaksi; metode; stasiun; meja`.

Semicolon-separated with a UTF-8 BOM, which is what Excel on an Indonesian locale expects. `&format=json` returns the same rows as JSON.

Voided transactions are excluded from every report.

---

## Health

### `GET /api/health`
No auth. **200** when configured and the database answers, **503** otherwise:
```json
→ { "ok": true, "env": "production", "vercel": true, "store": "postgres", "problems": [],
    "serverTime": …, "build": { "commit": "934e6a6", "branch": "main", "target": "production" },
    "db": { "ok": true, "version": 42, "latencyMs": 9 } }
```
`problems` names missing environment variables. `build` (Vercel only) says which commit and branch is answering — if it is not the commit you just pushed, the domain still points at an older deployment. Open it right after deploying.

---

## Trying it from the terminal

```bash
B=http://localhost:4000/api

# log in as the owner and keep the token
OT=$(curl -s -X POST $B/auth/owner -H 'Content-Type: application/json' \
      -d '{"password":"your-owner-password"}' | node -pe "JSON.parse(require('fs').readFileSync(0)).token")

curl -s "$B/reports/summary?pkg=store&range=7d" -H "Authorization: Bearer $OT"
curl -s "$B/state/meta" -H "Authorization: Bearer $OT"
curl -s "$B/reports/export?pkg=store&range=7d" -H "Authorization: Bearer $OT" -o laporan.csv
```

`npm run check:api` ([tools/check-backend.mjs](../tools/check-backend.mjs)) walks a cold start through all of this against a throwaway database and is the most complete worked example.
