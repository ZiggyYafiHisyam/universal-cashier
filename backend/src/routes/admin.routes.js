/* ====================================================================
   /api/staff, /api/settings, /api/logs — owner administration.

   GET    /api/staff                        (PINs never leave the server)
   POST   /api/staff            owner      { name, pin, active }
   PATCH  /api/staff/:id        owner      { name?, pin?, active? }
   DELETE /api/staff/:id        owner  (refused mid-shift)

   GET    /api/settings                     business name, brand, rates, happy hour
   PATCH  /api/settings         owner
   PUT    /api/settings/brand/:pkg  owner   colours, logo, receipt info
   POST   /api/settings/password    owner   change the owner password

   GET    /api/logs?pkg=store&q=void&limit=100     the owner's Activity Log
   GET    /api/logs/server?level=&q=&limit=200      the request log (owner)
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { hashSecret, verifySecret, isValidPin, isValidPassword } from '../lib/secrets.js';
import { requireOwner, issueToken } from '../middleware/auth.js';
import { requirePackage, pick, requireFields, PACKAGES } from '../db/schema.js';
import { publicStaff, cleanDoc } from '../services/state.service.js';

export const staffRoutes = Router();
export const settingsRoutes = Router();
export const logRoutes = Router();

/* ---------------- staff ---------------- */
/* A PIN is a credential: it is stored hashed, checked by
   POST /api/auth/cashier, and never included in a response. */
const onShift = (st) => db.data.shifts.some((sh) => !sh.closeAt && sh.cashier === st.name);
const cleanName = (v) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, 40);
const nameTaken = (name, exceptId) => db.data.staff.some((s) => s.id !== exceptId && s.name.toLowerCase() === name.toLowerCase());

staffRoutes.get('/', wrap(async (req, res) => {
  res.json({ rows: db.data.staff.map((s) => ({ ...publicStaff(s), onShift: onShift(s) })) });
}));

staffRoutes.post('/', requireOwner, wrap(async (req, res) => {
  requireFields(req.body, ['name', 'pin']);
  const name = cleanName(req.body.name);
  if (!name) throw ApiError.badRequest('Nama wajib diisi');
  if (!isValidPin(req.body.pin)) throw ApiError.badRequest('PIN harus 4-6 angka');
  if (nameTaken(name)) throw ApiError.conflict('Sudah ada kasir dengan nama itu');
  const st = { id: uid('c'), name, pinHash: await hashSecret(String(req.body.pin)), active: req.body.active !== false, gen: 0 };
  db.data.staff.push(st);
  res.locals.audit = { action: 'Tambah kasir', detail: st.name };
  res.status(201).json(publicStaff(st));
}));

staffRoutes.patch('/:id', requireOwner, wrap(async (req, res) => {
  const st = db.data.staff.find((s) => s.id === req.params.id);
  if (!st) throw ApiError.notFound('Kasir tidak ditemukan');
  const notes = [];
  if (req.body.name !== undefined) {
    const name = cleanName(req.body.name);
    if (!name) throw ApiError.badRequest('Nama wajib diisi');
    if (name !== st.name) {
      if (onShift(st)) throw ApiError.conflict('Kasir sedang shift — nama tidak bisa diubah');
      if (nameTaken(name, st.id)) throw ApiError.conflict('Sudah ada kasir dengan nama itu');
      notes.push(`nama ${st.name} → ${name}`);
      st.name = name;
    }
  }
  if (req.body.pin !== undefined && req.body.pin !== '') {
    if (!isValidPin(req.body.pin)) throw ApiError.badRequest('PIN harus 4-6 angka');
    st.pinHash = await hashSecret(String(req.body.pin));
    st.gen = (st.gen || 0) + 1;            // logs out every device using the old PIN
    st.fails = 0; st.lockUntil = 0; st.locks = 0;
    notes.push('PIN diganti');
  }
  if (req.body.active !== undefined && !!req.body.active !== (st.active !== false)) {
    if (!req.body.active && onShift(st)) throw ApiError.conflict('Kasir sedang shift — tutup shiftnya dulu');
    st.active = !!req.body.active;
    if (!st.active) st.gen = (st.gen || 0) + 1;
    notes.push(st.active ? 'diaktifkan' : 'dinonaktifkan');
  }
  res.locals.audit = { action: 'Ubah kasir', detail: `${st.name}${notes.length ? ' (' + notes.join(', ') + ')' : ''}` };
  res.json(publicStaff(st));
}));

staffRoutes.delete('/:id', requireOwner, wrap(async (req, res) => {
  const st = db.data.staff.find((s) => s.id === req.params.id);
  if (!st) throw ApiError.notFound('Kasir tidak ditemukan');
  if (onShift(st)) throw ApiError.conflict('Kasir sedang shift');
  db.data.staff = db.data.staff.filter((x) => x.id !== st.id);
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
  // same checks as a synced brand doc (image type and size)
  const next = cleanDoc('brand', { ...db.data.brand, [pkg]: { ...db.data.brand[pkg], ...req.body } });
  db.write((d) => { d.brand[pkg] = next[pkg]; });
  res.locals.audit = { action: 'Ubah brand', detail: `Paket ${pkg}`, pkg };
  res.json(db.data.brand[pkg]);
}));

settingsRoutes.post('/password', requireOwner, wrap(async (req, res) => {
  requireFields(req.body, ['current', 'password']);
  const a = db.data.auth;
  if (!(await verifySecret(a.ownerHash, String(req.body.current)))) throw new ApiError(400, 'Password lama salah');
  if (!isValidPassword(req.body.password)) throw ApiError.badRequest('Password baru minimal 8 karakter');
  a.ownerHash = await hashSecret(req.body.password);
  a.gen = (a.gen || 0) + 1;                  // every other owner session is logged out
  res.locals.audit = { action: 'Ganti password owner', detail: 'Sesi owner lain otomatis keluar', who: 'Owner' };
  req.log.warn('password owner diganti', { ip: req.ip });
  res.json({ ok: true, token: issueToken({ role: 'owner', name: 'Owner', gen: a.gen }) });
}));

/* ---------------- logs ----------------
   Two different logs, see middleware/auditLog.js for why.
   /api/logs         business activity, from the database
   /api/logs/server  technical request log, from the database          */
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
  const level = ['info', 'warn', 'error'].includes(req.query.level) ? req.query.level : '';
  const rows = await db.readServerLogs({
    limit: Math.min(parseInt(req.query.limit, 10) || 200, 1000),
    level,
    q: String(req.query.q || '').slice(0, 100),
    before: parseInt(req.query.before, 10) || null,
  });
  res.json({ rows });
}));
