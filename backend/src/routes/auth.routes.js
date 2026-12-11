/* ====================================================================
   /api/auth — PIN and password checks.

   POST /api/auth/cashier  { staffId, pin }      -> { token, staff }
   POST /api/auth/owner    { password }          -> { token }
   POST /api/auth/logout                         -> { ok }
   GET  /api/auth/me                             -> { user }

   PINs and the owner password are compared against the plain values in
   the database. That matches the mockup and is fine on a shop LAN; see
   the Security section of the README before putting this on the internet.
   ==================================================================== */
import { Router } from 'express';
import crypto from 'node:crypto';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { issueToken } from '../middleware/auth.js';
import { requireFields } from '../db/schema.js';

export const authRoutes = Router();

/* Compare without leaking length/position through timing. */
function sameSecret(a, b) {
  const A = Buffer.from(String(a ?? ''), 'utf8');
  const B = Buffer.from(String(b ?? ''), 'utf8');
  if (A.length !== B.length) return false;
  return crypto.timingSafeEqual(A, B);
}

authRoutes.post('/cashier', wrap(async (req, res) => {
  requireFields(req.body, ['staffId', 'pin']);
  const st = db.data.staff.find((s) => s.id === req.body.staffId);

  if (!st || !st.active || !sameSecret(st.pin, req.body.pin)) {
    req.log.warn('login kasir gagal', { staffId: req.body.staffId });
    throw ApiError.unauthorized('PIN salah atau kasir tidak aktif');
  }

  res.locals.audit = { action: 'Login kasir', detail: st.name, who: st.name };
  res.json({ token: issueToken({ role: 'cashier', name: st.name, staffId: st.id }), staff: { id: st.id, name: st.name } });
}));

authRoutes.post('/owner', wrap(async (req, res) => {
  requireFields(req.body, ['password']);
  if (!sameSecret(db.data.ownerPass, req.body.password)) {
    req.log.warn('login owner gagal', { ip: req.ip });
    throw ApiError.unauthorized('Password salah');
  }
  res.locals.audit = { action: 'Masuk owner', detail: '', who: 'Owner' };
  res.json({ token: issueToken({ role: 'owner', name: 'Owner' }) });
}));

/* Tokens are stateless, so there is nothing to revoke server-side: the
   client drops it. Kept as an endpoint so the logout is in the audit trail. */
authRoutes.post('/logout', (req, res) => {
  if (req.user) res.locals.audit = { action: 'Keluar', detail: req.user.name, who: req.user.name };
  res.json({ ok: true });
});

authRoutes.get('/me', (req, res) => res.json({ user: req.user || null }));
