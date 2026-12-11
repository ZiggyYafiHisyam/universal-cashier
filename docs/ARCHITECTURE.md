# Architecture

Why this is built the way it is. Read [README.md](../README.md) first for the file map; this is the reasoning behind it.

---

## The one constraint that shaped everything

**A till must keep selling when the network is down.** Shop WiFi in a Padang café drops, the router reboots, the power flickers. If the POS stops taking money during that, it is not a POS.

That single requirement rules out the normal web-app shape, where the browser is a thin view over a database and every click is a round trip. Instead:

> The frontend holds the entire dataset in memory and renders from it. The network is a background concern, not a dependency.

Everything else follows from that.

### Consequence 1: state lives in `S`

One global object, built by `seed()` or pulled from the server, mutated directly by every action, rendered by `render()`. No store library, no reactive framework — a mutation followed by a re-render of the current page.

```js
function verifyShift(id) {
  const s = S.shifts.find(x => x.id === id);
  s.verified = true; s.verifiedAt = Date.now();
  log('Verifikasi tutup shift', ...);   // audit
  save();                               // localStorage + debounced push
  renderPage();
}
```

That is the whole pattern, repeated about a hundred times. It is not sophisticated, and that is the point: any one of those functions can be read and changed on its own.

### Consequence 2: whole-document sync

Since the frontend already holds everything, the API that fits is not fifty little endpoints — it is two:

```
GET  /api/state   ->  { rev, state }
PUT  /api/state   <-  { rev, state }
```

`rev` is a plain integer, bumped on every change that matters. A till sends the rev it last saw; if the server has moved on, it gets a **409** and reconciles. No per-field timestamps, no CRDTs, no merge logic in fifty places — one merge function, in one file.

The per-resource routes (`/api/products`, `/api/transactions`, …) exist alongside this and are fully implemented. They are the path forward for screens that outgrow whole-document sync, and they write to the same document and bump the same `rev`, so a till notices and pulls. Nothing has to be rewritten to start using them — see "Growing out of it" below.

### Consequence 3: the backend re-prices everything

If the client computes the total, the client can lie. So `POST /api/transactions` ignores the prices it is sent and re-prices every line from the catalogue — pack price, promo, discount, change due. `npm run check:api` asserts this with a request that claims an Aqua 24-pack costs Rp 24, and checks it is billed Rp 84.000.

This means the pricing rules exist twice: [frontend/js/07-pricing.js](../frontend/js/07-pricing.js) for instant feedback at the till, [backend/src/lib/money.js](../backend/src/lib/money.js) for the authority. Duplication is a real cost, and the alternative — a round trip before every price on screen — breaks the one constraint above. Both files say so at the top.

---

## The sync model in detail

### Normal operation

```
cashier taps "Bayar"
  confirmPayment()
    ├─ build the tx, deduct stock, push to S.tx
    ├─ queue('tx', id)        -> S.outbox
    ├─ save()                 -> localStorage NOW
    │                         -> schedulePush() ~700ms
    └─ print receipt, celebrate, re-render        (does not wait for the network)

~700ms later
  pushNow()  ->  PUT /api/state { rev, state }
                   200 -> rev updated, baseline recorded
                   409 -> resolveConflict()
                   network error -> netDown = true, keep the outbox

~900ms later
  flushNow() ->  POST /api/sync/outbox { ops }
                   -> marks each tx synced, clears the outbox,
                      records in the audit trail when it really happened
```

The debounce matters: closing a shift or saving a brand triggers a dozen `save()` calls in a few milliseconds, and they collapse into one push.

### Conflict resolution

Two tills push within the same second. One wins, the other gets a 409. The loser does **pull → merge → push**, with these rules ([frontend/js/06-sync.js](../frontend/js/06-sync.js) `mergeDocs`):

| Data | Rule | Why |
|---|---|---|
| `tx`, `restocks`, `opnames`, `logs` | union by id | append-only; both tills' records are real |
| `shifts` | union, prefer the further-along one (verified > closed > open) | a close must not be undone by a till that still thinks it is open |
| `requests` | union, prefer a decided one over pending | same reasoning for the owner's decision |
| `biz`, `brand`, `rates`, `happy`, `staff`, `ownerPass` | 3-way: ours if we changed it since the baseline, else theirs | an owner editing the brand must not lose it to a cashier's sale |
| `catalog`, `ingredients` (stock levels) | server's levels, then replay our unsent sales' `moves` | see below |
| `seq` | max per key | two tills must not mint the same transaction code |

**The stock replay is the subtle part.** Every sale stores `moves` — the exact map of what left the shelf, `{ ing_kopi: 36, ing_cup: 2 }`. On a merge we take the server's stock figures (which already include the other till's sales) and re-apply the moves of only the sales the server has not seen. Nothing is double-counted and nothing is lost.

The **baseline** (`snapshot()` of the document at the last point we agreed with the server) is what makes the 3-way settings merge possible. Without it, a merge cannot tell "I changed this" from "they changed this", and the safe-looking choice — take the server's — silently throws away the owner's un-pushed edit.

`npm run check:api` does not cover this (it needs two clients); `tools/` has no test for it either, because driving two browsers is more machinery than it is worth. It was verified by hand: two tills each selling the same item, both sales surviving, stock landing at exactly `before − a − b`.

### Why `rev` is not bumped by the audit log

This bit is easy to get wrong, and did go wrong during development, so it is written down.

`rev` does double duty: "has the document changed?" (for polling) and "is your push still valid?" (optimistic concurrency). The audit trail is appended on nearly every request, *after the response is sent*. If that bumped `rev`, then:

1. a till pushes, gets `rev: 8` back,
2. the same request's audit write bumps the server to 9,
3. the till's next push sends 8 → **409**, forever.

Every till would sit in a permanent conflict loop, and every loop ran a merge, and every merge could revert an un-pushed settings edit. The fix is `db.write(fn, { silent: true })` for audit appends: the entry is stored, `rev` is untouched, and the till picks up the new log lines on its next real pull. See [backend/src/db/index.js](../backend/src/db/index.js).

### Idle polling

Every 30 seconds a till checks `GET /api/state`, and pulls only if `rev` changed — so a second till's price change reaches the floor screen without a refresh. It is deliberately skipped when the device has unsent work, a push is pending, a modal is open, or an input has focus. A poll must never overwrite something that has not reached the server, and must never redraw the screen under the cashier's fingers.

### Offline

`isOnline()` is three things ANDed: the user has not forced offline mode, the last request did not fail, and `navigator.onLine` is not false. Writes never consult it — they always succeed locally. Only pushing consults it.

The frontend also treats a *wrong-shaped* 200 as offline. A captive-portal hotspot answers every request with its own login page, and a static-only deploy answers `/api/state` with `index.html`; feeding either to the app would wipe the local dataset. So `api.pullState()` checks `typeof res.rev === 'number' && res.state.catalog` before anything is believed.

---

## Why these technology choices

**No frontend build step.** The original was one HTML file that worked by opening it. Keeping plain classic scripts means: no `node_modules` to install before you can look at the app, no bundler config to understand, no source maps, and a stack trace points at the actual file and line. The cost is that load order is manual — which is why the script tags are numbered and `npm run check` fails if you break it.

**Classic scripts, not ES modules.** Modules would give real load-order safety. They would also mean every one of the ~250 functions needs an explicit export, every `onclick="tapItem(...)"` in the HTML strings breaks (module scope is not global), and the file cannot be opened over `file://`. The split was mechanical and verified — the CSS is byte-identical to the original after stripping comments, and no declaration was lost — precisely because it did not try to also convert the module system. Converting to ESM later is a contained job: add exports, replace the inline handlers with event delegation.

**Express 4, not 5.** Express 5 auto-catches rejected promises; 4 does not, which is why routes are wrapped in `wrap()`. Express 4 was chosen for the volume of accurate material about it. `wrap()` is three lines and the upgrade is a one-line change in each route file.

**A JSON file, not SQLite.** For one shop with a few tills, a JSON document is enough and has two properties SQLite does not: you can open it in a text editor and see exactly what the shop's data is, and there is nothing to install. The whole storage layer is one file so that replacing it is a contained job rather than a rewrite.

**No JWT library.** The token is `base64url(payload).HMAC-SHA256(payload)` — about fifteen lines using node's `crypto`, with a constant-time signature compare. A JWT library brings algorithm negotiation and a class of vulnerabilities (`alg: none`, confusion between HS256 and RS256) in exchange for features this app does not use. Read the Security section of the README before taking this anywhere public.

---

## Request lifecycle

```
PUT /api/state
 │
 1 cors                  preflight / origin check
 2 express.json          body -> req.body (8mb: logos are base64 data URLs)
 3 requestId             req.id, req.log, X-Request-Id header
 4 requestLog            registers a res.on('finish') hook — logs later
 5 attachUser            Bearer -> req.user, or null; never refuses
 6 auditLog              registers a res.on('finish') hook — audits later
 7 routes/state.routes   -> services/state.service -> db
   └─ res.json(...)
 ───── response sent ─────
 4' requestLog hook      "PUT /api/state 200 3.1ms reqId=… who=cashier:Qori"
 6' auditLog hook        writes res.locals.audit to the logs collection
```

Two things to notice. **The log line is written on `finish`**, which is the only way it can include the status and duration. And **the audit write happens after the response**, so the cashier is never waiting on it; if it fails, it is logged and the sale still stands.

Errors take the same path: a route throws, `wrap()` passes it to `next()`, and `errorHandler` turns it into JSON. An `ApiError` is a refusal we chose and its message is shown as-is. Anything else is a bug: logged with its stack, and the client is told only "Kesalahan server" so an internal path never leaks.

---

## Where the business rules actually live

Rules are enforced in services, not in the UI, because the UI is not a security boundary. The ones worth knowing:

| Rule | Enforced in |
|---|---|
| A cashier cannot void their own sale — only the owner decides | `requireOwner` on `POST /api/requests/:id/decide` |
| Only the owner verifies a shift close | `requireOwner` on `POST /api/shifts/:id/verify` |
| A cash variance at close requires a note | `shifts.routes.js` close handler |
| Stopping a prepaid package early requires a reason | `sessions.routes.js` stop handler |
| One open shift per package | `shifts.routes.js` create handler |
| The session rate is locked at start, happy hour included | `sessions.routes.js` create handler |
| Overtime and open billing bill per *started* 15 minutes | `money.js` `quartersFrom` + `sessionBill` |
| A recipe product's stock comes from its ingredients | `stock.service.js` `stockOf` |
| An approved void returns exactly what the sale took | `sales.service.js` using the stored `moves` |
| A product's price and pack price come from the catalogue, never the client | `sales.service.js` `createTransaction` |
| An ingredient cannot be deleted while a recipe uses it | `catalog.routes.js` delete handler |
| PINs never appear in a response | `admin.routes.js` `publicStaff` |

`npm run check:api` asserts every one of these, including the refusals. That is the file to read to see what the system guarantees.

---

## Growing out of it

In rough order of when it will matter:

**The pushes get big.** A year of history is a few MB per push. Fix: move the hot screens to the per-resource routes that already exist — the POS posts `POST /api/transactions` instead of relying on the state push; history reads `GET /api/transactions?range=30d`. Then trim `SERVER_KEYS` so `tx` is no longer pushed at all. The routes and the frontend `api.*` helpers are already there; this is screen-by-screen work with no architectural change.

**More than one branch.** `rev` assumes a single authoritative document. Multi-branch means a branch id on every record and per-branch revisions — the point at which the JSON store should become Postgres. The collection API in `db/index.js` is the seam.

**Real concurrency.** The JSON store serialises writes through one process, which is why it is consistent. Several server processes would need real transactions. Same answer: `db/index.js` is the only file that changes.

**Public exposure.** Hash the PINs, make the tokens revocable, lock down `/api/state/reset`, and stop letting a client replace the whole document. See the README's Security section.

---

## Testing

| Command | Covers |
|---|---|
| `npm run check` | Load order, every screen's functions exist, pricing/recipe/theme maths |
| `npm run check:api` | The whole operator flow against the real app on a throwaway database, including every refusal above |

`npm run check` does not render anything, so it catches broken wiring, not broken layout. `npm run check:api` spins up the real Express app on a spare port with its own database file and deletes it afterwards — your data is untouched. Neither needs a browser or any dev dependency.

The UI itself was driven through Chrome DevTools Protocol during development: boot from the server, owner login, all nine owner pages rendering, a cashier shift, a sale through the payment modal, an offline sale queuing and syncing on reconnect, and the customer display following the cart. That harness was throwaway; the two `npm` checks are what is maintained.
