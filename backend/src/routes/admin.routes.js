/* ====================================================================
   /api/staff, /api/settings, /api/logs — owner administration.

   GET    /api/staff                        (PINs never leave the server)
   POST   /api/staff            owner
   PATCH  /api/staff/:id        owner
   DELETE /api/staff/:id        owner  (refused mid-shift)

   GET    /api/settings                     business name, brand, rates, happy hour
   PATCH  /api/settings         owner
   PUT    /api/settings/brand/:pkg  owner   colours, logo, receipt info
   POST   /api/settings/password    owner   change the owner password

   GET    /api/logs?pkg=store&q=void&limit=100     the owner's Activity Log
   GET    /api/logs/server?lines=200               today's HTTP log file
   ==================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { requireOwner } from '../middleware/auth.js';
import { requirePackage, pick, requireFields, PACKAGES, STAFF_FIELDS } from '../db/schema.js';

export const staffRoutes = Router();
export const settingsRoutes = Router();
export const logRoutes = Router();

/* ---------------- staff ---------------- */
/* A PIN is a credential: it is checked by POST /api/auth/cashier and is
   never included in a response, not even for the owner. */
const publicStaff = (s) => ({ id: s.id, name: s.name, active: s.active, hasPin: !!s.pin });

staffRoutes.get('/', wrap(async (req, res) => {
  res.json({
    rows: db.data.staff.map((s) => ({
      ...publicStaff(s),
      onShift: db.data.shifts.some((sh) => !sh.closeAt && sh.cashier === s.name),
    })),
  });
}));

staffRoutes.post('/', requireOwner, wrap(async (req, res) => {
  requireFields(req.body, ['name', 'pin']);
  const pin = String(req.body.pin);
  if (!/^\d{4,6}$/.test(pin)) throw ApiError.badRequest('PIN harus 4-6 angka');
  if (db.data.staff.some((s) => s.name.toLowerCase() === String(req.body.name).toLowerCase())) {
    throw ApiError.conflict('Sudah ada kasir dengan nama itu');
  }
  const st = { id: uid('c'), name: String(req.body.name), pin, active: req.body.active !== false };
  db.write((d) => { d.staff.push(st); });
  res.locals.audit = { action: 'Tambah kasir', detail: st.name };
  res.status(201).json(publicStaff(st));
}));

staffRoutes.patch('/:id', requireOwner, wrap(async (req, res) => {
  const st = db.data.staff.find((s) => s.id === req.params.id);
  if (!st) throw ApiError.notFound('Kasir tidak ditemukan');
  const patch = pick(req.body, STAFF_FIELDS);
  if (patch.pin !== undefined && !/^\d{4,6}$/.test(String(patch.pin))) throw ApiError.badRequest('PIN harus 4-6 angka');
  if (patch.active === false && db.data.shifts.some((sh) => !sh.closeAt && sh.cashier === st.name)) {
    throw ApiError.conflict('Kasir sedang shift — tutup shiftnya dulu');
  }
  db.write(() => { Object.assign(st, patch); });
  res.locals.audit = { action: 'Ubah kasir', detail: `${st.name}${patch.pin ? ' (PIN diganti)' : ''}${patch.active === false ? ' (nonaktif)' : ''}` };
  res.json(publicStaff(st));
}));

staffRoutes.delete('/:id', requireOwner, wrap(async (req, res) => {
  const st = db.data.staff.find((s) => s.id === req.params.id);
  if (!st) throw ApiError.notFound('Kasir tidak ditemukan');
  if (db.data.shifts.some((sh) => !sh.closeAt && sh.cashier === st.name)) {
    throw ApiError.conflict('Kasir sedang shift');
  }
  db.write((d) => { d.staff = d.staff.filter((x) => x.id !== st.id); });
  res.locals.audit = { action: 'Hapus kasir', detail: st.name };
  res.json({ ok: true, id: st.id });
}));

/* ---------------- settings ---------------- */
const SETTING_FIELDS = ['biz', 'rates', 'happy', 'equip'];

settingsRoutes.get('/', wrap(async (req, res) => {
  const d = db.data;
  res.json({ biz: d.biz, brand: d.brand, rates: d.rates, happy: d.happy, equip: d.equip });
}));

settingsRoutes.patch('/', requireOwner, wrap(async (req, res) => {
  const patch = pick(req.body, SETTING_FIELDS);
  if (!Object.keys(patch).length) throw ApiError.badRequest('Tidak ada field yang bisa diubah: ' + SETTING_FIELDS.join(', '));
  if (patch.happy) {
    const h = patch.happy;
    if (h.pct !== undefined && (h.pct < 0 || h.pct > 100)) throw ApiError.badRequest('happy.pct harus 0-100');
    if (h.start && !/^\d{2}:\d{2}$/.test(h.start)) throw ApiError.badRequest('happy.start harus HH:MM');
    if (h.end && !/^\d{2}:\d{2}$/.test(h.end)) throw ApiError.badRequest('happy.end harus HH:MM');
  }
  db.write((d) => { for (const [k, v] of Object.entries(patch)) d[k] = { ...d[k], ...v }; });
  res.locals.audit = { action: 'Ubah pengaturan', detail: Object.keys(patch).join(', ') };
  res.json(pick(db.data, SETTING_FIELDS));
}));

/* Brand is per package: Store and Service each keep their own colours,
   logo and receipt footer. */
settingsRoutes.put('/brand/:pkg', requireOwner, wrap(async (req, res) => {
  const pkg = requirePackage(req.params.pkg);
  if (!req.body || typeof req.body !== 'object') throw ApiError.badRequest('Body brand tidak valid');
  // a base64 logo can be large; keep it inside something sane
  if (req.body.logo && String(req.body.logo).length > 400_000) throw ApiError.badRequest('Logo terlalu besar (maks ~300KB setelah diperkecil)');
  db.write((d) => { d.brand[pkg] = { ...d.brand[pkg], ...req.body }; });
  res.locals.audit = { action: 'Ubah brand', detail: `Paket ${pkg}`, pkg };
  res.json(db.data.brand[pkg]);
}));

settingsRoutes.post('/password', requireOwner, wrap(async (req, res) => {
  requireFields(req.body, ['password']);
  const next = String(req.body.password);
  if (next.length < 6) throw ApiError.badRequest('Password minimal 6 karakter');
  db.write((d) => { d.ownerPass = next; });
  res.locals.audit = { action: 'Ganti password owner', detail: '' };
  req.log.warn('password owner diganti', { ip: req.ip });
  res.json({ ok: true });
}));

/* ---------------- logs ----------------
   Two different logs, see middleware/auditLog.js for why.
   /api/logs         business activity, from the database
   /api/logs/server  technical HTTP log, from backend/logs/*.log         */
logRoutes.get('/', wrap(async (req, res) => {
  let rows = db.data.logs;
  if (req.query.pkg && PACKAGES.includes(req.query.pkg)) rows = rows.filter((l) => l.pkg === req.query.pkg);
  if (req.query.who) rows = rows.filter((l) => l.who === req.query.who);
  if (req.query.q) {
    const q = String(req.query.q).toLowerCase();
    rows = rows.filter((l) => l.action.toLowerCase().includes(q) || String(l.detail).toLowerCase().includes(q) || l.who.toLowerCase().includes(q));
  }
  const limit = Math.min(parseInt(req.query.limit, 10) || 100, 600);
  res.json({ total: rows.length, limit, rows: rows.slice(0, limit) });
}));

logRoutes.get('/server', requireOwner, wrap(async (req, res) => {
  const day = String(req.query.day || new Date().toISOString().slice(0, 10));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw ApiError.badRequest('day harus YYYY-MM-DD');
  const file = path.join(config.log.dir, `app-${day}.log`);
  if (!fs.existsSync(file)) throw ApiError.notFound(`Tidak ada log untuk ${day}`);

  const lines = Math.min(parseInt(req.query.lines, 10) || 200, 2000);
  const all = fs.readFileSync(file, 'utf8').trim().split('\n');
  const tail = all.slice(-lines).map((l) => { try { return JSON.parse(l); } catch (e) { return { raw: l }; } });
  res.json({ day, file: path.basename(file), totalLines: all.length, rows: tail });
}));
