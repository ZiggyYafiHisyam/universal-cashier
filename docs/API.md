# API reference

Base URL `http://localhost:4000/api` (the port from `.env`). `GET /api` returns this list at runtime.

Everything is JSON. Auth is `Authorization: Bearer <token>` from one of the login endpoints.

**Errors** always look like this:

```json
{ "error": "Selisih bukan Rp 0 — catatan wajib diisi", "status": 400, "reqId": "a1b2c3d4", "details": { "variance": -5000 } }
```

| Status | Means |
|---|---|
| 400 | bad or missing input — `error` is safe to show the user |
| 401 | no token, or it expired |
| 403 | logged in, but not allowed (almost always: needs the owner) |
| 404 | no such record or route |
| 409 | conflicts with the current state (stale revision, shift already closed, stock short) |
| 500 | a bug — `error` is generic, the stack is in the server log under the same `reqId` |

`reqId` matches the `X-Request-Id` response header and the `reqId` field in `backend/logs/app-*.log`, so a report of "it failed at 14:02" can be traced to one request.

---

## Auth

### `POST /api/auth/cashier`
```json
{ "staffId": "c1", "pin": "1234" }
→ { "token": "eyJ…", "staff": { "id": "c1", "name": "Qori" } }
```
401 for a wrong PIN or an inactive cashier. The token carries `{ role: 'cashier', name, staffId }` and lasts `TOKEN_TTL_HOURS` (default 14 — roughly one long shift).

### `POST /api/auth/owner`
```json
{ "password": "owner123" }
→ { "token": "eyJ…" }
```

### `POST /api/auth/logout`
Tokens are stateless, so there is nothing to revoke — the client drops it. The endpoint exists so the logout appears in the audit trail.

### `GET /api/auth/me`
`→ { "user": { "role": "owner", "name": "Owner", "exp": 1796979042102 } }` or `{ "user": null }`.

---

## State — the sync the app runs on

### `GET /api/state`
```json
→ { "rev": 42, "state": { … the whole document … }, "serverTime": 1796979042102 }
```
Device-only settings (theme, density, session, outbox, which package this screen is on) are **not** in here — they live in each browser. See [DATA-MODEL.md](DATA-MODEL.md).

### `PUT /api/state`
```json
{ "rev": 42, "state": { … } }
→ { "rev": 43 }
```
**409** if `rev` is not the server's current revision:
```json
{ "error": "Revisi kedaluwarsa — tarik dulu (GET /api/state) lalu kirim ulang",
  "status": 409, "details": { "yourRev": 42, "serverRev": 44 } }
```
Pass `rev: null` to force the write without the check. Only do that from a tool; a till that skips the check overwrites the other tills' sales.

Unknown and device-only keys are stripped, missing collections are filled in (`db/schema.js` `normalize`).

### `GET /api/state/meta`
Counts without the payload — cheap enough to poll.
```json
→ { "rev": 43, "serverTime": …, "counts": { "tx": 517, "shifts": 28, "openShifts": 1,
     "sessions": 5, "pendingRequests": 1, "products": { "store": 23, "service": 11 }, "logs": 12 } }
```

### `POST /api/state/reset`
Wipes the database and re-seeds the demo data. **Not owner-only** — the demo Reset button uses it. Add `requireOwner` for a real shop.

---

## Sync — the offline outbox

### `POST /api/sync/outbox`
```json
{ "ops": [ { "id": "ob_x7f2a1b", "type": "tx", "ref": "tx_k3f9a2b",
             "at": 1796979042102, "by": "Qori", "pkg": "store" } ] }
→ { "accepted": ["ob_x7f2a1b"], "rev": 43 }
```
The ops are receipts, not commands — the state push just before them already carried the data. What this adds is the audit trail: an op created more than a minute ago is recorded with when it *actually* happened, so after a power cut the owner can see the gap.

Idempotent by op `id`: a till that retries after a timeout is safe. Max 500 ops per call.

### `GET /api/sync/status`
`→ { "rev": 43, "serverTime": …, "opsSeenSinceBoot": 12 }`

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
The cashier is taken from the token, not the body. **409** if that package already has an open shift.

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
→ { "rows": [ { "id": "ps2", "name": "PS 2", "kind": "ps", "tier": "reguler", "maint": false,
                "status": "soon", "rate": 12000,
                "session": { "id": "ss_…", "mode": "prepaid", "hours": 2, "startAt": …,
                             "endAt": …, "customer": "Dimas", "tab": [ … ],
                             "bill": { "timeTotal": 19200, "timeLabel": "Paket 2 j 0 mnt",
                                       "tabTotal": 10000, "total": 29200, "elapsedMs": 6798412 } } } ],
    "rates": { "ps": { "reguler": 12000, "vip": 20000 }, "billiard": { … } },
    "happy": { "on": true, "start": "10:00", "end": "15:00", "pct": 20, "activeNow": false } }
```
`status` is computed: `free` · `active` · `soon` (≤10 min left) · `over` (overtime) · `maint`.

### `POST /api/stations` — owner
`{ "name": "PS 7", "kind": "ps", "tier": "reguler" }` — `kind` is `ps` or `billiard`.

### `PATCH /api/stations/:id` — owner
Change `tier` or `maint`. **409** if you try to mark a station under maintenance while a session is running on it.

### `GET /api/sessions`
Everything running, each with its station name, `endAt` and live `bill`.

### `GET /api/sessions/:id/bill`
What it costs right now. Prepaid is the booked time plus overtime per started 15 minutes; open billing is per started 15 minutes throughout; the tab is added on top.

### `POST /api/sessions`
```json
{ "stationId": "ps1", "mode": "prepaid", "hours": 2, "customer": "Dimas",
  "equipOut": { "Stik": 2 } }
→ 201 the session
```
**The rate and happy-hour discount are locked at this moment** and stored on the session. Moving to a VIP station later does not reprice it. 409 if the station is busy or under maintenance. `mode: "open"` ignores `hours`.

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
→ { "rows": [ { "id": "c1", "name": "Qori", "active": true, "hasPin": true, "onShift": false } ] }
```
**PINs are never returned**, not even to the owner. `hasPin` is as close as it gets.

### `POST /api/staff` — owner
`{ "name": "Rina", "pin": "4321", "active": true }` — PIN must be 4–6 digits; duplicate names are refused.

### `PATCH /api/staff/:id` — owner
Change `name`, `pin` or `active`. **409** when deactivating a cashier who is mid-shift.

### `DELETE /api/staff/:id` — owner
**409** mid-shift.

---

## Settings

### `GET /api/settings`
`→ { biz, brand, rates, happy, equip }`

### `PATCH /api/settings` — owner
Accepts `biz`, `rates`, `happy`, `equip`; each is merged, not replaced.
```json
{ "happy": { "on": true, "start": "10:00", "end": "15:00", "pct": 20 },
  "rates": { "ps": { "reguler": 13000, "vip": 21000 } } }
```
`happy.pct` must be 0–100 and the times `HH:MM`.

### `PUT /api/settings/brand/:pkg` — owner
Colour, logo and receipt info for one package. The logo is a base64 data URL (the frontend shrinks it to ≤256px WebP first); anything over ~300KB is refused.

### `POST /api/settings/password` — owner
`{ "password": "something-longer" }` — minimum 6 characters. Logged at `warn`.

---

## Logs

Two different logs — see the README section on this.

### `GET /api/logs` — the business audit trail
Filters: `pkg`, `who`, `q`, `limit` (≤600). Newest first; this is the owner's Activity Log screen.
```json
→ { "total": 124, "limit": 100,
    "rows": [ { "id": "lg_…", "at": …, "who": "Owner", "action": "Void disetujui",
                "detail": "QRIS-111226-003 · Rp 84.000 · stok dikembalikan", "pkg": "store" } ] }
```

### `GET /api/logs/server` — the HTTP log — **owner only**
`?day=2026-12-11&lines=200` (default today, ≤2000 lines) — reads `backend/logs/app-<day>.log` from the end.
```json
→ { "day": "2026-12-11", "file": "app-2026-12-11.log", "totalLines": 1842,
    "rows": [ { "t": "2026-12-11T08:53:53.325Z", "level": "info",
                "msg": "POST /api/transactions 201 12.4ms", "reqId": "3c7c34d1",
                "who": "cashier:Qori", "ip": "192.168.1.22" } ] }
```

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
No auth. `{ ok, env, uptimeSec, rev, serverTime, counts: { … } }`.

---

## Trying it from the terminal

```bash
B=http://localhost:4000/api

# log in as the owner and keep the token
OT=$(curl -s -X POST $B/auth/owner -H 'Content-Type: application/json' \
      -d '{"password":"owner123"}' | python -c "import sys,json;print(json.load(sys.stdin)['token'])")

curl -s "$B/reports/summary?pkg=store&range=7d" -H "Authorization: Bearer $OT"
curl -s "$B/products?pkg=store&q=kopi"
curl -s "$B/stations" | python -m json.tool | head -40
curl -s "$B/reports/export?pkg=store&range=7d" -H "Authorization: Bearer $OT" -o laporan.csv
```

`npm run check:api` ([tools/check-backend.mjs](../tools/check-backend.mjs)) walks all of this against a throwaway database and is the most complete worked example of the flow.
