/* ====================================================================
   /api/auth — PIN and password checks.

   POST /api/auth/cashier  { staffId, pin }      -> { token, staff }
   POST /api/auth/owner    { password }          -> { token }
   POST /api/auth/logout                         -> { ok }
   GET  /api/auth/me                             -> { user }

   PINs and the owner password are stored as scrypt hashes
   (lib/secrets.js). A cashier PIN is short, so guessing is stopped by a
   lockout kept in the database: AUTH_MAX_FAILS wrong tries lock that
   account for AUTH_LOCK_MINUTES (doubling on repeat locks, max 1 hour).
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { config } from '../config.js';
import { ApiError, wrap } from '../lib/errors.js';
import { verifySecret, burnTime } from '../lib/secrets.js';
import { issueToken } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rateLimit.js';
import { recordAudit } from '../middleware/auditLog.js';
import { requireFields } from '../db/schema.js';
import { isEmail, cleanEmail, staffPkgs, PACKAGE_LIST } from '../db/defaults.js';

export const authRoutes = Router();
const limiter = rateLimit({ max: 40 });

const minutes = (ms) => Math.max(1, Math.ceil(ms / 60000));

function lockedError(until) {
  const e = new ApiError(429, `Terlalu banyak percobaan salah. Coba lagi ${minutes(until - Date.now())} menit lagi.`);
  return e;
}

/* Count a failure, maybe lock, and SAVE it even though the request fails. */
async function fail(acct, label, who, pkg) {
  acct.fails = (acct.fails || 0) + 1;
  if (acct.fails >= config.auth.maxFails) {
    acct.locks = (acct.locks || 0) + 1;
    const ms = Math.min(config.auth.lockMs * 2 ** (acct.locks - 1), 3600_000);
    acct.lockUntil = Date.now() + ms;
    acct.fails = 0;
    recordAudit({ action: 'Akun dikunci sementara', detail: `${label}: ${config.auth.maxFails}× salah, terkunci ${minutes(ms)} menit`, who, pkg });
  }
  await db.commit();
}

function clearFails(acct) {
  if (acct.fails || acct.lockUntil || acct.locks) { acct.fails = 0; acct.lockUntil = 0; acct.locks = 0; }
}

authRoutes.post('/cashier', limiter, wrap(async (req, res) => {
  requireFields(req.body, ['staffId', 'pin']);
  const st = db.data.staff.find((s) => s.id === req.body.staffId);
  if (!st || st.active === false || !st.pinHash) {
    await burnTime(req.body.pin);
    throw ApiError.unauthorized('PIN salah atau kasir tidak aktif');
  }
  if (st.lockUntil && st.lockUntil > Date.now()) throw lockedError(st.lockUntil);
  if (!(await verifySecret(st.pinHash, String(req.body.pin)))) {
    req.log.warn('login kasir gagal', { staffId: st.id });
    await fail(st, `Kasir ${st.name}`, st.name, req.body.pkg);
    throw ApiError.unauthorized('PIN salah');
  }
  clearFails(st);
  // the app says which package the shift is for: a café cashier does not open the billiard till
  const pkg = req.body.pkg;
  if (pkg !== undefined && (!PACKAGE_LIST.includes(pkg) || !staffPkgs(st).includes(pkg))) {
    throw ApiError.forbidden(`${st.name} tidak terdaftar di ${pkg === 'service' ? 'Service' : 'Store'} Package`);
  }
  res.locals.audit = { action: 'Login kasir', detail: st.name, who: st.name };
  res.json({ token: issueToken({ role: 'cashier', name: st.name, staffId: st.id, gen: st.gen || 0 }), staff: { id: st.id, name: st.name } });
}));

/* { email, password, remember }. A shop set up before owner emails existed
   has no ownerEmail: the first successful login with a valid email
   records it. `remember` keeps this device signed in for
   OWNER_REMEMBER_DAYS instead of TOKEN_TTL_HOURS. */
authRoutes.post('/owner', limiter, wrap(async (req, res) => {
  requireFields(req.body, ['email', 'password']);
  const a = db.data.auth;
  if (!a.ownerHash) throw ApiError.conflict('Toko belum di-setup');
  if (a.lockUntil && a.lockUntil > Date.now()) throw lockedError(a.lockUntil);
  const email = cleanEmail(req.body.email);
  const passOk = await verifySecret(a.ownerHash, String(req.body.password));   // always run: same timing either way
  const emailOk = a.ownerEmail ? email === a.ownerEmail : isEmail(email);
  if (!passOk || !emailOk) {
    req.log.warn('login owner gagal', { ip: req.ip });
    await fail(a, 'Owner', 'Owner', req.body.pkg);
    throw ApiError.unauthorized('Email atau password salah');
  }
  clearFails(a);
  if (!a.ownerEmail) a.ownerEmail = email;
  res.locals.audit = { action: 'Masuk owner', detail: req.body.remember ? 'perangkat diingat' : '', who: 'Owner' };
  const ttlMs = req.body.remember ? config.auth.ownerRememberMs : config.auth.ttlMs;
  res.json({ token: issueToken({ role: 'owner', name: 'Owner', gen: a.gen || 0, ttlMs }), email: a.ownerEmail });
}));

/* Tokens are stateless; the client drops it. Kept as an endpoint so the
   logout is in the audit trail. */
authRoutes.post('/logout', (req, res) => {
  if (req.user) res.locals.audit = { action: 'Keluar', detail: req.user.name, who: req.user.name };
  res.json({ ok: true });
});

authRoutes.get('/me', (req, res) => res.json({ user: req.user || null, email: req.user?.role === 'owner' ? db.data.auth.ownerEmail || '' : undefined }));
