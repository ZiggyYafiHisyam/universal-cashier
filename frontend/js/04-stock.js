/* ====================================================================
   Universal Cashier — frontend
   04-stock.js
   Stock maths: products, ingredients, recipes
   ==================================================================== */

/* ---------------- stock: products, ingredients, recipes ---------------- */
// A product with a recipe has no stock of its own: its stock is how many
// portions its ingredients allow, and selling it deducts the ingredients.
const ings = (pk = S.pkg) => S.ingredients[pk];
const ingById = (id) => S.ingredients.store.concat(S.ingredients.service).find((g) => g.id === id);
const stockRef = (id) => ingById(id) || itemById(id);
const hasRecipe = (it) => !!(it && it.recipe && it.recipe.length);
function stockOf(it) {
  if (!it) return 0;
  if (!hasRecipe(it)) return it.stock;
  return Math.max(0, Math.min(...it.recipe.map((r) => { const g = ingById(r.ingId); return g && r.qty > 0 ? Math.floor(g.stock / r.qty + 1e-9) : 0; })));
}
const recipeCost = (recipe) => recipe.reduce((a, r) => { const g = ingById(r.ingId); return a + (g ? (g.cost || 0) * r.qty : 0); }, 0);
// lines → { stockRefId: qty } (ingredient ids for recipe items, item ids otherwise)
function needsOf(lines) {
  const m = {};
  lines.forEach((l) => { const it = itemById(l.itemId); if (!it) return;
    if (hasRecipe(it)) it.recipe.forEach((r) => { m[r.ingId] = (m[r.ingId] || 0) + r.qty * l.qty; });
    else m[it.id] = (m[it.id] || 0) + l.qty; });
  return m;
}
function moveStock(moves, sign) { Object.entries(moves).forEach(([k, q]) => { const r = stockRef(k); if (r) r.stock = Math.max(0, Math.round((r.stock + sign * q) * 1000) / 1000); }); }
function canAdd(it, extra = 1) { const m = needsOf([...UI.cart, { itemId: it.id, qty: extra }]); return Object.entries(m).every(([k, q]) => { const r = stockRef(k); return r && q <= r.stock + 1e-9; }); }
// low-stock list: plain products + ingredients (recipe products follow their ingredients)
const lowList = () => items().filter((i) => !hasRecipe(i) && i.stock <= i.min).map((i) => ({ name: i.name, stock: i.stock, min: i.min, unit: '' }))
  .concat(ings().filter((g) => g.stock <= g.min).map((g) => ({ name: g.name, stock: g.stock, min: g.min, unit: g.unit })));

