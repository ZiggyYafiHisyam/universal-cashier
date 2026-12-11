# Universal Cashier — Frontend Mockup v0.1

A working frontend mockup of the **Universal Cashier for Shops** PRD (by Zeke). It reuses the RAD Playstation operator flow: open a shift with cash counted by denomination → serve customers → stopping a session early requires a reason → bill → close the shift with a denomination count and a required note for any variance → the owner verifies.

- **One `index.html` file**, plain HTML/CSS/JS with no build step and no dependencies.
- **No backend yet.** Everything is stored in `localStorage` (key `uc_v01`).
- UI language: Bahasa Indonesia. Neutral palette with light and dark modes (follows the system setting, can be toggled).

## Demo logins

| Role | Login |
|---|---|
| Cashier Qori / Zeke / Mutya | PIN `1234` / `5678` / `9012` |
| Owner | password `owner123` |

Choose **Store** or **Service** directly on the login screen (above the Kasir/Owner tabs). While a shift is open, the cashier side is locked to that shift's package — close the shift first to switch.
To reset the demo data, go to Owner → Pengaturan → **Reset data demo**.

## Deploy to Vercel

**Option A — GitHub (recommended)**
1. Push this folder to a new repo (or a `cashier-mockup` branch).
2. In Vercel, choose New Project → Import the repo.
3. Set **Framework Preset: Other**. Leave Build Command and Output Directory empty, and set Root Directory to this folder.
4. Deploy.

**Option B — CLI**
```bash
npm i -g vercel
cd universal-cashier
vercel        # preview
vercel --prod # production
```

`vercel.json` already includes: an SPA rewrite to `index.html`, `no-cache` on `index.html` so new versions show up immediately, and basic security headers.

Running locally: `npx serve .`, or just open `index.html` directly.

## What already works

**Cashier: Store Package**
- Product grid with categories, plus search or barcode lookup (USB scanners type and then press Enter, so the input already works with them)
- FnB variants (hot/iced, sugar level, spiciness, notes) and Dine-In/Takeaway with a table number
- Pack/wholesale pricing (e.g. Aqua 24 = Rp 84.000) and per-item promos
- Discounts by % or by Rp
- **Hold** an order, and **split payment** per item or split evenly between two people
- Cash payment with change calculation and quick amounts, or static QRIS with manual confirmation
- Receipt and kitchen-slip printing (58mm, via the browser's print dialog)
- Stock is deducted automatically and a low-stock alert appears

**Cashier: Service Package**
- Station grid (PS & billiards) with statuses: Tersedia, Aktif, Hampir habis (≤10 min), Overtime, Perbaikan
- Prepaid packages (1/2/3 h countdown) or Open billing (stopwatch); overtime and open billing are charged per started 15 minutes
- Regular vs VIP rates, and a Happy Hour discount (locked in at the session's start time)
- Snack/drink tab on a running station, either from the session detail or from the "Kasir Snack" page
- **Extend** (+30 min / +1 h) and **move station** with the timer still running
- Equipment checklist (controllers, cues, ball set, chalk) when a session starts and ends; a shortfall requires a note
- Stopping a package early requires a reason (logged); the combined bill can take a discount
- Alert toasts at 10 minutes left and on overtime

**Shared**
- Shift opening with cash counted by denomination; locking the screen keeps the shift running
- Shift close: expected vs counted cash, the variance, and a note that is **required** when the variance isn't 0
- History with reprint and **void/refund requests** (the cashier can't void a sale themselves)
- Online/offline simulation: transactions go into an outbox and sync when the connection is back

**Owner**
- Dashboard: today's revenue (vs the same time yesterday), transactions, 7-day and hourly charts, payment mix, best sellers, low stock, read-only floor view, recent shift closes
- Reports (today / 7 / 30 days): transactions, shift closes with **Verify**, restock & stock opname; **Excel (CSV) export** and **Print/PDF**
- Products & prices (pack price, promo, barcode, FnB flag); hourly rates, Happy Hour, stations (tier and repair status)
- Restock (supplier, purchase price) and stock opname (physical count → difference is logged)
- Approve or reject voids/refunds (stock is returned when approved)
- Staff (cashier PINs, active/inactive), role access matrix, owner password
- Activity log for every important action
- Business name, JSON backup, theme (packages are switched on the login screen)
- **Brand per package** (Pengaturan → Brand): primary color (swatches or hex), logo upload, and receipt info (address, phone/WA, socials, WiFi password, closing message), with a live light/dark preview and a receipt preview. Store and Service each keep their own brand.
  - One brand color drives the accent: text on buttons is set to black or white automatically for contrast, and dark mode uses the same color, lightened when needed. Status colors (ok/warn/danger) never change.
  - Logos are resized in the browser (≤256px, WebP) to stay well inside the localStorage limit. They show in the app and on printed reports, not on 58mm receipts.
- **Theme styles** (part of the brand): Klasik (accents only), **Ambient** (brand-tinted background, frosted-glass cards, slow drifting color light), **Neon** (deep tinted background, glowing edges and buttons, light grid, gradient numbers, station cards glow by status) and **Gradien** (sidebar and buttons filled with the brand gradient). Each has light and dark versions; the second color is automatic or picked, with an intensity slider and a background-animation switch. Everything is CSS variables computed in `themeVars()`.
- **Quick presets** (Kafe hangat, Gaming malam, Minimarket bersih, Biliar klasik, Pastel manis, Teknis) set color, style, intensity and font in one tap.
- **Font pairs** (Modern, Bulat, Ringkas, Elegan, Teknis): system font stacks only, so they work offline; the exact face depends on what the device has installed.
- **Customer display**: the screen icon in the cashier top bar opens `index.html#display` (a second monitor or tablet in the same browser). It shows a welcome screen with promos, the live cart, the total + QRIS during payment, and a thank-you with change. It syncs through `localStorage` and never writes data.
- **Product emoji or photo** on POS tiles (photos are resized to 200px in the browser); demo products get emojis.
- **Polish**: brand splash on load, branded empty states, confetti + glow when a payment succeeds or a shift closes with zero variance (switchable, respects reduced motion).
- **Per-device display settings**: theme mode incl. **Jadwal** (automatic dark between set hours), **Ringkas** compact density for small tablets, and showing product pictures on/off.
- **Ingredients & recipes** (Store package, Owner → Bahan Baku): raw ingredients with unit, stock, low-stock threshold and cost per unit; a product can have a recipe (ingredient × quantity per portion).
  - A recipe product's stock is computed from its ingredients; selling it deducts the ingredients, and an approved void returns exactly what was deducted (stored on the transaction as `moves`).
  - The product editor shows HPP (cost of goods), margin and how many portions the stock allows. Ingredients are restocked and counted in Stok & Opname; low ingredients show on the dashboard and in reports.

## Notes for the backend later

- The functions that change state (`confirmPayment`, `startSession`, `doClose`, `decide`, `doRestock`, `saveOpname`, ...) all call `save()` + `queue()`. Replace these with API calls, and keep the outbox for offline mode.
- The data model follows RAD's: `shifts`, `tx` (+ `lines`), `sessions`, `stations`, `requests` (void/refund), `restocks`, `opnames`, `logs` (audit).
- The session's rate is **locked at start** (including Happy Hour and moves between tiers). This is a business decision — confirm it with the client.
- Out of scope, following PRD v1: multi-branch, loyalty/membership app, IoT TV/light control, tax. (Ingredient recipes were added after v1 for the Store package.)
- Saved data from before branding/recipes is migrated on load (`migrate()`): default brands are added and the demo ingredients/recipes are seeded.
