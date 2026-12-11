/* ====================================================================
   /api/products, /api/ingredients — the catalogue.

   GET    /api/products?pkg=store          list (with sellable stock + HPP)
   GET    /api/products/:id
   POST   /api/products?pkg=store          owner
   PATCH  /api/products/:id                owner
   DELETE /api/products/:id                owner  (history keeps the name)

   GET    /api/ingredients?pkg=store
   POST   /api/ingredients?pkg=store       owner
   PATCH  /api/ingredients/:id             owner
   DELETE /api/ingredients/:id             owner  (refused if a recipe uses it)

   `pkg` is required on list/create because Store and Service keep
   separate catalogues.
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { requireOwner } from '../middleware/auth.js';
import { requirePackage, pick, numberFields, requireFields, PRODUCT_FIELDS, INGREDIENT_FIELDS } from '../db/schema.js';
import { productById, ingredientById, productView, productsOf, ingredientsOf, stockOf } from '../services/stock.service.js';

export const productRoutes = Router();
export const ingredientRoutes = Router();

const pkgOf = (req) => requirePackage(req.query.pkg || req.body.pkg);
/* which package list does this id live in? */
const pkgOfProduct = (id) => ['store', 'service'].find((pk) => productsOf(pk).some((i) => i.id === id));
const pkgOfIngredient = (id) => ['store', 'service'].find((pk) => ingredientsOf(pk).some((g) => g.id === id));

/* ---------------- products ---------------- */
productRoutes.get('/', wrap(async (req, res) => {
  const pkg = pkgOf(req);
  let rows = productsOf(pkg);
  if (req.query.cat && req.query.cat !== 'Semua') rows = rows.filter((i) => i.cat === req.query.cat);
  if (req.query.q) {
    const q = String(req.query.q).toLowerCase();
    rows = rows.filter((i) => i.name.toLowerCase().includes(q) || (i.barcode || '').includes(q));
  }
  if (req.query.barcode) rows = rows.filter((i) => i.barcode === req.query.barcode);
  if (req.query.low === 'true') rows = rows.filter((i) => stockOf(i) <= i.min);

  res.json({
    pkg,
    categories: [...new Set(productsOf(pkg).map((i) => i.cat))],
    total: rows.length,
    rows: rows.map(productView),
  });
}));

productRoutes.get('/:id', wrap(async (req, res) => {
  const it = productById(req.params.id);
  if (!it) throw ApiError.notFound('Produk tidak ditemukan');
  res.json(productView(it));
}));

productRoutes.post('/', requireOwner, wrap(async (req, res) => {
  const pkg = pkgOf(req);
  requireFields(req.body, ['name', 'price']);
  const body = numberFields(pick(req.body, PRODUCT_FIELDS), ['price', 'stock', 'min', 'packQty', 'packPrice', 'promo']);
  const it = {
    id: uid(pkg[0] + 'i'),
    name: String(body.name), cat: body.cat || 'Lain-lain',
    price: body.price, stock: body.stock ?? 0, min: body.min ?? 0,
    fnb: !!body.fnb, barcode: body.barcode || '',
    packQty: body.packQty || 0, packPrice: body.packPrice || 0, promo: body.promo || 0,
    emoji: body.emoji ?? '', ...(body.img ? { img: body.img } : {}),
    ...(Array.isArray(body.recipe) && body.recipe.length ? { recipe: body.recipe } : {}),
  };
  db.write((d) => { d.catalog[pkg].push(it); });
  res.locals.audit = { action: 'Tambah produk', detail: it.name, pkg };
  res.status(201).json(productView(it));
}));

productRoutes.patch('/:id', requireOwner, wrap(async (req, res) => {
  const it = productById(req.params.id);
  if (!it) throw ApiError.notFound('Produk tidak ditemukan');
  const patch = numberFields(pick(req.body, PRODUCT_FIELDS), ['price', 'stock', 'min', 'packQty', 'packPrice', 'promo']);
  const before = { price: it.price, stock: it.stock };
  db.write(() => { Object.assign(it, patch); });
  res.locals.audit = {
    action: 'Ubah produk',
    detail: `${it.name}${patch.price !== undefined && patch.price !== before.price ? ` harga ${before.price} → ${it.price}` : ''}`,
    pkg: pkgOfProduct(it.id),
  };
  res.json(productView(it));
}));

productRoutes.delete('/:id', requireOwner, wrap(async (req, res) => {
  const pkg = pkgOfProduct(req.params.id);
  if (!pkg) throw ApiError.notFound('Produk tidak ditemukan');
  const it = productById(req.params.id);
  db.write((d) => { d.catalog[pkg] = d.catalog[pkg].filter((x) => x.id !== req.params.id); });
  res.locals.audit = { action: 'Hapus produk', detail: it.name, pkg };
  res.json({ ok: true, id: req.params.id });
}));

/* ---------------- ingredients ---------------- */
ingredientRoutes.get('/', wrap(async (req, res) => {
  const pkg = pkgOf(req);
  const rows = ingredientsOf(pkg).map((g) => ({
    ...g,
    low: g.stock <= g.min,
    usedBy: productsOf(pkg).filter((i) => (i.recipe || []).some((r) => r.ingId === g.id)).map((i) => i.name),
  }));
  res.json({ pkg, total: rows.length, rows });
}));

ingredientRoutes.post('/', requireOwner, wrap(async (req, res) => {
  const pkg = pkgOf(req);
  requireFields(req.body, ['name', 'unit']);
  const body = numberFields(pick(req.body, INGREDIENT_FIELDS), ['stock', 'min', 'cost']);
  const g = { id: uid('ing'), name: String(body.name), unit: String(body.unit), stock: body.stock ?? 0, min: body.min ?? 0, cost: body.cost ?? 0 };
  db.write((d) => { d.ingredients[pkg].push(g); });
  res.locals.audit = { action: 'Tambah bahan', detail: g.name, pkg };
  res.status(201).json(g);
}));

ingredientRoutes.patch('/:id', requireOwner, wrap(async (req, res) => {
  const g = ingredientById(req.params.id);
  if (!g) throw ApiError.notFound('Bahan tidak ditemukan');
  const patch = numberFields(pick(req.body, INGREDIENT_FIELDS), ['stock', 'min', 'cost']);
  db.write(() => { Object.assign(g, patch); });
  res.locals.audit = { action: 'Ubah bahan', detail: g.name, pkg: pkgOfIngredient(g.id) };
  res.json(g);
}));

ingredientRoutes.delete('/:id', requireOwner, wrap(async (req, res) => {
  const pkg = pkgOfIngredient(req.params.id);
  if (!pkg) throw ApiError.notFound('Bahan tidak ditemukan');
  const g = ingredientById(req.params.id);

  // a recipe pointing at a deleted ingredient would make that product
  // unsellable with no way to see why, so refuse and name the products
  const used = productsOf(pkg).filter((i) => (i.recipe || []).some((r) => r.ingId === g.id));
  if (used.length) throw ApiError.conflict(`Bahan dipakai resep: ${used.map((i) => i.name).join(', ')}`, { products: used.map((i) => i.id) });

  db.write((d) => { d.ingredients[pkg] = d.ingredients[pkg].filter((x) => x.id !== g.id); });
  res.locals.audit = { action: 'Hapus bahan', detail: g.name, pkg };
  res.json({ ok: true, id: g.id });
}));
