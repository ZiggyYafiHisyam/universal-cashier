/* ====================================================================
   /api/public, /api/setup — what a screen needs BEFORE anyone logs in.

   GET  /api/public   shop names, brand look, which cashiers can open a
                      shift, which shifts are open, whether the shop has
                      been set up yet. Nothing secret: no PINs, no sales.

   POST /api/setup    first run only: create the owner account.
                      Refused once an owner exists.
                      { code, email, password }  ->  owner token
                      The owner then picks the package(s) and names them
                      (PUT /api/settings/packages); until then
                      biz.packages is [] and the app shows that step.
                      In production `code` must equal SETUP_CODE, so a
                      stranger who finds a fresh deployment first cannot
                      claim it.
   ==================================================================== */
import crypto from 'node:crypto';
import { Router } from 'express';
import { db } from '../db/index.js';
import { config, isProd } from '../config.js';
import { ApiError, wrap } from '../lib/errors.js';
import { hashSecret, isValidPassword } from '../lib/secrets.js';
import { issueToken } from '../middleware/auth.js';
import { isEmail, cleanEmail, staffPkgs } from '../db/defaults.js';
import { rateLimit } from '../middleware/rateLimit.js';

export const publicRoutes = Router();
export const setupRoutes = Router();

const isSetup = () => !!db.data.auth.ownerHash;
const needsCode = () => isProd || !!config.setupCode;

publicRoutes.get('/', (req, res) => {
  const d = db.data;
  // the QRIS image is only needed at the till after login: keep this small
  const brand = Object.fromEntries(Object.entries(d.brand).map(([pk, b]) => [pk, { ...b, qris: undefined }]));
  res.set('Cache-Control', 'no-store');
  res.json({
    dbId: db.dbId,
    version: db.version,
    setup: isSetup(),
    needsCode: !isSetup() && needsCode(),
    biz: d.biz,
    brand,
    staff: d.staff.filter((s) => s.active !== false).map((s) => ({ id: s.id, name: s.name, active: true, hasPin: !!s.pinHash, pkgs: staffPkgs(s) })),
    openShifts: d.shifts.filter((s) => !s.closeAt).map((s) => ({ id: s.id, pkg: s.pkg, cashier: s.cashier, openAt: s.openAt, closeAt: null })),
    historyDays: config.historyDays,
    serverTime: Date.now(),
  });
});

const sameCode = (a, b) => {
  const A = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const B = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(A, B);
};

setupRoutes.post('/', rateLimit({ max: 10 }), wrap(async (req, res) => {
  if (isSetup()) throw ApiError.conflict('Toko ini sudah di-setup. Masuk sebagai Owner.');
  if (needsCode()) {
    if (!config.setupCode) throw new ApiError(503, 'SETUP_CODE belum diisi di environment server');
    if (!sameCode(req.body.code, config.setupCode)) {
      req.log.warn('kode setup salah', { ip: req.ip });
      throw ApiError.unauthorized('Kode setup salah');
    }
  }
  if (!isEmail(req.body.email)) throw ApiError.badRequest('Email tidak valid');
  const password = req.body.password;
  if (!isValidPassword(password)) throw ApiError.badRequest('Password owner minimal 8 karakter');

  const d = db.data;
  d.auth = { ownerEmail: cleanEmail(req.body.email), ownerHash: await hashSecret(password), gen: 0, fails: 0, lockUntil: 0, setupAt: Date.now() };
  d.biz = { ...d.biz, packages: [] };          // chosen in the next step
  res.locals.audit = { action: 'Akun owner dibuat', detail: 'Setup awal', who: 'Owner' };
  req.log.warn('setup awal selesai — owner dibuat', { ip: req.ip });
  res.status(201).json({ token: issueToken({ role: 'owner', name: 'Owner', gen: 0, ttlMs: config.auth.ownerRememberMs }) });
}));
