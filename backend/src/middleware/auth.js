/* ====================================================================
   middleware/auth.js — who is calling.

   Tokens are stateless and signed with AUTH_SECRET:
       base64url(payload) + '.' + HMAC-SHA256(payload)
   payload = { role: 'cashier'|'owner', name, staffId?, gen, db, exp }

   No JWT library and no session table, but a token is still checked
   against the database on every request (attachUser):
     db   the database id — a wiped database invalidates every token
     gen  the owner's / cashier's generation counter, bumped when the
          password or PIN changes or a cashier is deactivated, so old
          tokens stop working at once
   AUTH_SECRET must be a long random string in production (config.js
   refuses to run without one).

   Three middlewares:
     attachUser   never refuses — just sets req.user when a valid token
                  is present. Mounted globally so the logs know who did what.
     requireAuth  401 unless someone is logged in.
     requireOwner 403 unless that someone is the owner.
   ==================================================================== */
import crypto from 'node:crypto';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';
import { db } from '../db/index.js';

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', config.auth.secret).update(payload).digest('base64url');

export function issueToken({ role, name, staffId = null, gen = 0, ttlMs = config.auth.ttlMs }) {
  const payload = b64(JSON.stringify({ role, name, staffId, gen, db: db.dbId, exp: Date.now() + ttlMs }));
  return `${payload}.${sign(payload)}`;
}

export function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const dot = token.lastIndexOf('.');
  if (dot < 1) return null;
  const payload = token.slice(0, dot);
  const mac = token.slice(dot + 1);
  const expected = sign(payload);
  // constant-time compare, so the signature cannot be guessed byte by byte
  if (mac.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(mac), Buffer.from(expected))) return null;
  try {
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    if (!claims.exp || claims.exp < Date.now()) return null;
    return claims;
  } catch (e) {
    return null;
  }
}

function bearer(req) {
  const h = req.get('Authorization') || '';
  return h.startsWith('Bearer ') ? h.slice(7).trim() : '';
}

/* Is this (signature-valid) token still good against the current data? */
function stillValid(claims) {
  if (!claims || claims.db !== db.dbId) return null;
  if (claims.role === 'owner') {
    return (claims.gen || 0) === (db.data.auth.gen || 0) && db.data.auth.ownerHash ? claims : null;
  }
  if (claims.role === 'cashier') {
    const st = db.data.staff.find((s) => s.id === claims.staffId);
    if (!st || !st.active || (claims.gen || 0) !== (st.gen || 0)) return null;
    return { ...claims, name: st.name };          // a rename shows up at once
  }
  return null;
}

export function attachUser(req, res, next) {
  req.user = db.loaded ? stillValid(verifyToken(bearer(req))) : null;
  next();
}

export function requireAuth(req, res, next) {
  if (!req.user) return next(ApiError.unauthorized());
  next();
}

export function requireOwner(req, res, next) {
  if (!req.user) return next(ApiError.unauthorized());
  if (req.user.role !== 'owner') return next(ApiError.forbidden('Hanya Owner yang boleh melakukan ini'));
  next();
}
