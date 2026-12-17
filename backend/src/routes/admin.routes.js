/* ====================================================================
   /api/staff, /api/settings, /api/logs — owner administration.

   GET    /api/staff                        (PINs never leave the server)
   POST   /api/staff            owner      { name, pin, active, pkgs }
   PATCH  /api/staff/:id        owner      { name?, pin?, active?, pkgs? }
          pkgs: the packages the cashier works in, e.g. ['store']
   DELETE /api/staff/:id        owner  (refused mid-shift)

   GET    /api/settings                     business name, brand, rate rules, equipment
   PATCH  /api/settings         owner
   PUT    /api/settings/brand/:pkg  owner   colours, logo, receipt info
   PUT    /api/settings/packages    owner   which packages are used + their names
   POST   /api/settings/password    owner   change the owner password and/or email

   GET    /api/logs?pkg=store&q=void&limit=100     the owner's Activity Log
   GET    /api/logs/server?level=&q=&limit=200      the request log (owner)
   ==================================================================== */
import { Router } from 'express';
import { config } from '../config.js';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid } from '../lib/ids.js';
import { hashSecret, verifySecret, isValidPin, isValidPassword } from '../lib/secrets.js';
import { requireOwner, issueToken } from '../middleware/auth.js';
import { requirePackage, pick, requireFields, PACKAGES } from '../db/schema.js';
import { publicStaff, cleanDoc } from '../services/state.service.js';
import { PACKAGE_LIST, isEmail, cleanEmail, normBiz, cleanPkgs, staffPkgs } from '../db/defaults.js';

export const staffRoutes = Router();
export const settingsRoutes = Router();
export const logRoutes = Router();

/* ---------------- staff ---------------- */
/* A PIN is a credential: it is stored hashed, checked by
   POST /api/auth/cashier, and never included in a response. */
const onShift = (st, pkg) => db.data.shifts.some((sh) => !sh.closeAt && sh.cashier === st.name && (!pkg || sh.pkg === pkg));
const PKG_NAME = { store: 'Store', service: 'Service' };
// { pkgs: ['store'] } -> a non-empty list of known packages, or a 400
function readPkgs(v) {
  const list = cleanPkgs(v);
  if (!list || !list.length) throw ApiError.badRequest('Pilih minimal satu paket untuk kasir ini');
  return list;
}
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
  const pkgs = req.body.pkgs === undefined ? PACKAGE_LIST.filter((p) => db.data.biz.packages.includes(p)) : readPkgs(req.body.pkgs);
  if (!pkgs.length) throw ApiError.badRequest('Pilih minimal satu paket untuk kasir ini');
  const st = { id: uid('c'), name, pkgs, pinHash: await hashSecret(String(req.body.pin)), active: req.body.active !== false, gen: 0 };
  db.data.staff.push(st);
  res.locals.audit = { action: 'Tambah kasir', detail: `${st.name} (${pkgs.map((p) => PKG_NAME[p]).join(' + ')})` };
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
  if (req.body.pkgs !== undefined) {
    const before = staffPkgs(st);
    const next = readPkgs(req.body.pkgs);
    const dropped = before.filter((p) => !next.includes(p));
    const busy = dropped.find((p) => onShift(st, p));
    if (busy) throw ApiError.conflict(`Kasir sedang shift di ${PKG_NAME[busy]} Package — tutup shiftnya dulu`);
    if (before.join() !== next.join() || !Array.isArray(st.pkgs)) {
      st.pkgs = next;
      if (dropped.length) st.gen = (st.gen || 0) + 1;      // signed-in devices of the dropped package log out
      notes.push(`paket ${next.map((p) => PKG_NAME[p]).join(' + ')}`);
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
const SETTING_FIELDS = ['biz', 'rates', 'equip'];

settingsRoutes.get('/', wrap(async (req, res) => {
  const d = db.data;
  res.json({ biz: d.biz, brand: d.brand, rates: d.rates, equip: d.equip });
}));

settingsRoutes.patch('/', requireOwner, wrap(async (req, res) => {
  const patch = pick(req.body, SETTING_FIELDS);
  if (!Object.keys(patch).length) throw ApiError.badRequest('Tidak ada field yang bisa diubah: ' + SETTING_FIELDS.join(', '));
  if (patch.rates) {
    // station prices live on the stations; this doc is only the package
    // discount ladder, so both numbers must be sane before it is stored
    const { hourOff, maxOff } = patch.rates;
    if (hourOff !== undefined && !(Number(hourOff) >= 0)) throw ApiError.badRequest('rates.hourOff harus 0 atau lebih');
    if (maxOff !== undefined && !(Number(maxOff) >= 0 && Number(maxOff) <= 12)) throw ApiError.badRequest('rates.maxOff harus 0-12');
  }
  db.write((d) => { for (const [k, v] of Object.entries(patch)) d[k] = { ...d[k], ...v }; d.biz = normBiz(d.biz, d.biz.packages); });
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

/* Which packages this business uses (the setup's second step, and later
   from Pengaturan). { packages: ['store','service'], names: { store, service } }
   Turning a package off hides it; its data stays. */
settingsRoutes.put('/packages', requireOwner, wrap(async (req, res) => {
  const want = Array.isArray(req.body.packages) ? PACKAGE_LIST.filter((p) => req.body.packages.includes(p)) : [];
  if (!want.length) throw ApiError.badRequest('Pilih minimal satu paket');
  const names = req.body.names || {};
  const biz = { ...db.data.biz };
  for (const p of want) {
    const n = String(names[p] ?? biz[p] ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
    if (!n) throw ApiError.badRequest(`Nama usaha untuk ${p === 'store' ? 'Store' : 'Service'} Package wajib diisi`);
    biz[p] = n;
  }
  const off = (db.data.biz.packages || []).filter((p) => !want.includes(p));
  const busy = off.find((p) => db.data.shifts.some((s) => !s.closeAt && s.pkg === p));
  if (busy) throw ApiError.conflict(`Masih ada shift terbuka di ${busy === 'store' ? 'Store' : 'Service'} Package`);
  biz.packages = want;
  db.data.biz = biz;
  res.locals.audit = { action: 'Atur paket', detail: want.map((p) => `${p === 'store' ? 'Store' : 'Service'}: ${biz[p]}`).join(' · '), who: 'Owner' };
  res.json({ biz });
}));

/* { current, password?, email? } — change the owner password, the login
   email, or both. A new password signs every other owner device out. */
settingsRoutes.post('/password', requireOwner, wrap(async (req, res) => {
  requireFields(req.body, ['current']);
  const a = db.data.auth;
  const wantPass = req.body.password !== undefined && req.body.password !== '';
  const wantEmail = req.body.email !== undefined && cleanEmail(req.body.email) !== (a.ownerEmail || '');
  if (!wantPass && !wantEmail) throw ApiError.badRequest('Tidak ada yang diubah');
  if (!(await verifySecret(a.ownerHash, String(req.body.current)))) throw new ApiError(400, 'Password sekarang salah');
  if (wantPass && !isValidPassword(req.body.password)) throw ApiError.badRequest('Password baru minimal 8 karakter');
  if (wantEmail && !isEmail(req.body.email)) throw ApiError.badRequest('Email tidak valid');
  const notes = [];
  if (wantEmail) { a.ownerEmail = cleanEmail(req.body.email); notes.push('email diganti'); }
  if (wantPass) {
    a.ownerHash = await hashSecret(req.body.password);
    a.gen = (a.gen || 0) + 1;                // every other owner session is logged out
    notes.push('password diganti, sesi owner lain keluar');
  }
  res.locals.audit = { action: 'Ubah akun owner', detail: notes.join(', '), who: 'Owner' };
  req.log.warn('akun owner diubah', { ip: req.ip, email: wantEmail, password: wantPass });
  res.json({ ok: true, email: a.ownerEmail, token: issueToken({ role: 'owner', name: 'Owner', gen: a.gen || 0, ttlMs: config.auth.ownerRememberMs }) });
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
