/* ====================================================================
   services/stock.service.js — the recipe/stock rules.

   Mirrors frontend/js/04-stock.js. The two must agree, because the
   frontend greys out a product it cannot make and the backend refuses a
   sale it cannot cover.

   The rule, in one sentence: a product with a recipe has no stock of its
   own — its stock is the number of portions its ingredients allow, and
   selling it deducts the ingredients instead of the product.
   ==================================================================== */
import { db } from '../db/index.js';
import { PACKAGES } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';

const data = () => db.data;

export const productsOf = (pkg) => data().catalog[pkg] || [];
export const ingredientsOf = (pkg) => data().ingredients[pkg] || [];

export const productById = (id) =>
  PACKAGES.flatMap((pk) => productsOf(pk)).find((i) => i.id === id) || null;

export const ingredientById = (id) =>
  PACKAGES.flatMap((pk) => ingredientsOf(pk)).find((g) => g.id === id) || null;

/* Either an ingredient or a plain product — whatever the id points at.
   `moves` on a transaction is keyed by these ids. */
export const stockRef = (id) => ingredientById(id) || productById(id);

export const hasRecipe = (it) => !!(it && it.recipe && it.recipe.length);

/* How many of `it` can be made right now. */
export function stockOf(it) {
  if (!it) return 0;
  if (!hasRecipe(it)) return it.stock;
  return Math.max(0, Math.min(...it.recipe.map((r) => {
    const g = ingredientById(r.ingId);
    return g && r.qty > 0 ? Math.floor(g.stock / r.qty + 1e-9) : 0;
  })));
}

/* Cost of goods for a recipe (HPP). */
export const recipeCost = (recipe = []) =>
  recipe.reduce((a, r) => { const g = ingredientById(r.ingId); return a + (g ? (g.cost || 0) * r.qty : 0); }, 0);

/* What a set of order lines consumes:  { stockRefId: qty }
   Recipe products expand into their ingredients; everything else counts
   as itself. This is what gets stored on the transaction as `moves`, so an
   approved void returns exactly what the sale took. */
export function needsOf(lines) {
  const need = {};
  for (const l of lines) {
    if (!l.itemId) continue;                       // a rental line has no stock
    const it = productById(l.itemId);
    if (!it) continue;
    if (hasRecipe(it)) {
      for (const r of it.recipe) need[r.ingId] = (need[r.ingId] || 0) + r.qty * l.qty;
    } else {
      need[l.itemId] = (need[l.itemId] || 0) + l.qty;
    }
  }
  return need;
}

/* sign -1 deducts, +1 returns. Rounded to 3 decimals so grams/ml stay tidy. */
export function moveStock(moves, sign) {
  db.write(() => {
    for (const [id, qty] of Object.entries(moves)) {
      const r = stockRef(id);
      if (r) r.stock = Math.max(0, Math.round((r.stock + sign * qty) * 1000) / 1000);
    }
  });
}

/* Throws if the order cannot be covered. Call this BEFORE taking payment. */
export function assertAvailable(lines) {
  const need = needsOf(lines);
  const short = [];
  for (const [id, qty] of Object.entries(need)) {
    const r = stockRef(id);
    if (!r) { short.push({ id, name: id, available: 0, needed: qty }); continue; }
    if (qty > r.stock + 1e-9) short.push({ id, name: r.name, available: r.stock, needed: qty });
  }
  if (short.length) {
    throw ApiError.conflict('Stok tidak cukup: ' + short.map((s) => s.name).join(', '), { short });
  }
  return need;
}

/* Everything at or below its low-stock threshold, for the dashboard. */
export function lowStock(pkg) {
  const products = productsOf(pkg)
    .filter((i) => !hasRecipe(i) && i.stock <= i.min)
    .map((i) => ({ kind: 'product', id: i.id, name: i.name, stock: i.stock, min: i.min, unit: '' }));
  const ings = ingredientsOf(pkg)
    .filter((g) => g.stock <= g.min)
    .map((g) => ({ kind: 'ingredient', id: g.id, name: g.name, stock: g.stock, min: g.min, unit: g.unit }));
  return [...products, ...ings];
}

/* A product as the POS needs to see it: real sellable stock + cost info. */
export function productView(it) {
  const recipe = hasRecipe(it);
  return {
    ...it,
    sellableStock: stockOf(it),
    hasRecipe: recipe,
    hpp: recipe ? recipeCost(it.recipe) : null,
    margin: recipe && it.price ? Math.round((1 - recipeCost(it.recipe) / it.price) * 100) : null,
  };
}
