# Architecture

Why this is built the way it is. Read [README.md](../README.md) first for the file map; this is the reasoning behind it.

---

## The one constraint that shaped everything

**A till must keep selling when the network is down.** Shop WiFi drops, the router reboots, the power flickers. If the POS stops taking money during that, it is not a POS.

So the browser is not a thin view over the database. Each device keeps a **working copy** of the shop in memory (`S`, also saved to `localStorage`), renders from it, and syncs with the server in the background. The **server and its Postgres database are the source of truth**; the copy on a device is a cache plus whatever it has not sent yet.

### State lives in `S`

One global object, pulled from the server, mutated directly by every action, rendered by `render()`:

```js
function verifyShift(id) {
  const s = S.shifts.find(x => x.id === id);
  s.verified = true; s.verifiedAt = Date.now();
  log('Verifikasi tutup shift', ...);   // activity log
  save();                               // localStorage + debounced push
  renderPage();
}
```

That pattern repeats about a hundred times. Every action ends in `save()`; nothing else in the app knows about the network.

---

## The sync model

### Records, not one document

The server stores the shop as **records**: one database row per product, transaction, shift, … (`uc_rows`, keyed by collection + id) plus a few small documents (`biz`, `brand`, `rates`, `happy`, `equip`, `seq`, `auth` in `uc_doc`). Every write bumps a global `version`, and each row remembers the version it was last written at. Deletes leave a tombstone (`uc_tomb`) so other devices learn about them.

### What a device does

[frontend/js/06-sync.js](../frontend/js/06-sync.js) keeps `SY`: the server `version` it last saw, and a hash of every record as the server last had it. Then:

| When | It does |
|---|---|
| `save()` (debounced 700 ms) | **push**: hash every record, send only the ones that differ (`PATCH /api/state { base, upsert, remove, set }`) |
| every `POLL_MS` (20 s), on focus, on reconnect | **pull**: `GET /api/state?since=<version>` → only what changed elsewhere |
| login, boot | full pull if it has nothing yet, else the same delta pull |

A sale is therefore a few hundred bytes on the wire, not the whole shop.

### Conflicts

The push carries `base` (the version the device last saw). For each row it sends, the server checks whether someone else wrote that row after `base`. If so: **409** with the conflicting rows and everything changed since `base`. The device merges and pushes again (up to five times):

- **stock**: `server stock + (my stock − stock when I last synced)` — two tills selling the same item offline both count;
- **shifts / void requests / transactions**: the record further along wins (closed beats open, decided beats pending, voided beats paid);
- otherwise the server's copy, with this device's change re-applied on top.

The activity log is append-only and the receipt counter (`seq`) merges by maximum, so those never conflict.

### What a cashier may send

The server, not the UI, decides ([services/state.service.js](../backend/src/services/state.service.js) `applyPush`). From a cashier it accepts: stock levels (not prices or names), a station's maintenance flag, shifts (never `verified`), void requests (always `pending`), transactions (never `voided`), sessions, held orders, restocks/opnames, and new activity-log lines. Staff, PINs and the owner password cannot be pushed at all — they go through `/api/staff` and `/api/settings/password`, are hashed, and never come back.

### Offline

When a request fails at the network level, the app flips to offline, keeps working on `S`, and keeps everything it changed. A probe (`GET /api/public`) every poll decides when the server is back; then it pushes, pulls, and sends the outbox (receipts of what was done offline, so the owner's activity log shows the real time).

**Signing in offline.** A cashier who has signed in *online* on this device can unlock it offline with their PIN while their token is still valid (`TOKEN_TTL_HOURS`). The device keeps that token and a salted PBKDF2 hash of the PIN (never the PIN). Nobody else can sign in offline, and the owner always needs a connection.

**Database replaced.** Every answer carries `dbId`. If it changes (`npm run db:reset`, a new Neon branch), devices drop their local copy and start clean rather than pushing old data into the new database.

### What stays on one device

Theme, density, chosen package, the current session and the outbox are per device and never sent (`DEVICE_KEYS`). Transactions older than `HISTORY_DAYS` (62) stay in the database for reports and exports but are not loaded onto tills.

---

## The backend

### Storage

[backend/src/db/](../backend/src/db/) has two stores with the same interface:

| | used when | |
|---|---|---|
| [stores/pg.js](../backend/src/db/stores/pg.js) | `DATABASE_URL` is set (Neon, any Postgres) | creates its tables and views on first use |
| [stores/file.js](../backend/src/db/stores/file.js) | no `DATABASE_URL` (local development, tests) | one JSON file, atomic writes |

[db/index.js](../backend/src/db/index.js) loads a **working set** into memory (all settings and catalogue, the last `HISTORY_DAYS` of transactions, the last 600 log lines) and gives routes a plain object, `db.data`, to read and change. At the end of a request it diffs `db.data` against what it loaded and writes only the changed rows, in **one transaction** that locks `uc_meta` and checks each row's version. A serverless function can be one of several instances, so every request first catches up with writes made elsewhere (`ready()`: a cheap delta query).

### Request lifecycle

```
PATCH /api/state
 │
 1 requestId        req.id, req.log, X-Request-Id header
 2 requestLog       times the request; writes the log line on finish
 3 cors             only when CORS_ORIGIN is set (same origin on Vercel)
 4 compression, express.json (4 MB — Vercel's limit is 4.5)
 5 /api/health      (no database session)
 6 configCheck      503 if AUTH_SECRET / DATABASE_URL are missing in production
 7 dbSession        one request at a time per instance; db.ready() before,
                    commit (or roll back on error) before the answer is sent,
                    activity-log entry + request-log line saved in the same go
 8 attachUser       Bearer token -> req.user, re-checked against the database
 9 public / setup / auth routes
10 requireAuth      everything below needs a token
11 routes -> services -> db.data
```

Two things to notice. **The commit happens before the response is sent**, because a Vercel function is frozen the moment it answers; anything "after" would be lost. And **the request log is persisted to Postgres** (`uc_server_log`), because there are no log files on Vercel — the owner reads it under *Log Aktivitas → Log server*.

Errors: a route throws, `wrap()` passes it to `errorHandler`, which turns it into JSON. An `ApiError` is a refusal we chose and its message is shown as-is. Anything else is a bug: logged with its stack, and the client is told only "Kesalahan server".

### Auth

- PINs and the owner password: scrypt hashes ([lib/secrets.js](../backend/src/lib/secrets.js)).
- Tokens: `base64url(payload).HMAC-SHA256` with `AUTH_SECRET`, no JWT library. The payload carries the database id and a *generation* number; bumping the generation (PIN or password changed, cashier deactivated) revokes every older token at the next request.
- Lockout after `AUTH_MAX_FAILS` wrong attempts, stored in the database so it holds across serverless instances; plus a per-IP rate limit.
- First run: `POST /api/setup` creates the owner. In production it needs `SETUP_CODE`, so whoever finds a fresh URL first cannot claim the shop.

---

## Where the business rules live

Rules are enforced on the server, because the UI is not a security boundary:

| Rule | Enforced in |
|---|---|
| A cashier cannot approve a void — only the owner decides | `requireOwner` on `/api/requests/:id/decide`; `applyPush` refuses `voided` from a cashier |
| Only the owner verifies a shift close | `requireOwner` on `/api/shifts/:id/verify`; `applyPush` strips `verified` |
| A cashier cannot change prices, products or settings | `applyPush` (stock only) |
| A cash variance at close requires a note | `shifts.routes.js` |
| Stopping a prepaid package early requires a reason | `sessions.routes.js` |
| The session rate is locked at start, happy hour included | `sessions.routes.js` |
| A recipe product's stock comes from its ingredients | `stock.service.js` `stockOf` |
| An approved void returns exactly what the sale took | `sales.service.js`, using the stored `moves` |
| `POST /api/transactions` re-prices every line from the catalogue | `sales.service.js` |
| PINs and hashes never appear in a response | `publicStaff`, `clientState` |

The pricing rules exist twice: [frontend/js/07-pricing.js](../frontend/js/07-pricing.js) for the till (it must price offline) and [backend/src/lib/money.js](../backend/src/lib/money.js) for the REST routes. A sale made at the till travels through the sync, so its total is the till's; the owner's reports and shift closes are where a wrong total would show.

`npm run check:api` asserts every rule above, including the refusals.

---

## Why these technology choices

**No frontend build step.** Plain classic scripts: nothing to install to look at the app, and a stack trace points at the real file and line. The cost is manual load order — the script tags are numbered and `npm run check` fails if you break it.

**Express 4 + `pg`, nothing else.** Four runtime dependencies. Express 4 needs `wrap()` for async errors; that is three lines.

**Postgres rows holding JSON.** Each record is a JSONB value, so the app's shapes can grow without migrations, while the database still gives transactions, per-row versions and SQL. Readable views (`v_transactions`, `v_products`, `v_shifts`, `v_staff`, `v_activity`) make the data browsable in Neon's SQL editor.

**Vercel + Neon.** Static files from Vercel's CDN, the API as one serverless function, Postgres over Neon's pooled connection. `api/index.js` is the whole adapter: it exports the same Express app `backend/server.js` runs locally.

---

## Limits worth knowing

- **Receipt numbers** (`CASH-141226-007`) come from a per-device counter merged by maximum. Two tills selling the same minute while both offline can print the same number; the transaction ids stay unique.
- **The working set is per serverless instance**: a cold start loads the last `HISTORY_DAYS` of transactions. Fine for one shop for years; a chain of stores would want real queries per screen (the REST routes are the seam).
- **One shop per database.** Several branches would mean a branch id on every record.

---

## Testing

| Command | Covers |
|---|---|
| `npm run check` | Load order, every screen's functions exist, demo code gone, pricing / recipe / theme maths, the sync merge |
| `npm run check:api` | A cold start end to end on the real app and a throwaway database: setup, staff, sales, voids, shifts, sessions, delta sync and conflicts, lockout, token revocation, the request log |
| `CHECK_DATABASE_URL=postgres://… npm run check:api` | The same on Postgres. **Wipes that database** — use a test database or a Neon branch |

Neither needs a browser or a dev dependency. The browser flow (setup → staff → product → cashier sale → offline unlock and sale → reconnect and sync) was driven with Playwright during development.
