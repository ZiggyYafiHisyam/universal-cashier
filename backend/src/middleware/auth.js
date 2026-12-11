/* ====================================================================
   middleware/auth.js — who is calling.

   Tokens are stateless and signed with AUTH_SECRET:
       base64url(payload) + '.' + HMAC-SHA256(payload)
   payload = { role: 'cashier'|'owner', name, staffId?, exp }

   That is deliberately simple — no JWT library, nothing to keep in the
   database, and a restart does not log everyone out. It is NOT strong
   enough for the open internet; see the Security section of the README
   before exposing this beyond the shop's own network.

   Three middlewares:
     attachUser   never refuses — just sets req.user when a valid token
                  is present. Mounted globally so the logs know who did what.
     requireAuth  401 unless someone is logged in.
     requireOwner 403 unless that someone is the owner.
   ==================================================================== */
import crypto from 'node:crypto';
import { config } from '../config.js';
import { ApiError } from '../lib/errors.js';

const b64 = (buf) => Buffer.from(buf).toString('base64url');
const sign = (payload) => crypto.createHmac('sha256', config.auth.secret).update(payload).digest('base64url');

export function issueToken({ role, name, staffId = null }) {
  const payload = b64(JSON.stringify({ role, name, staffId, exp: Date.now() + config.auth.ttlMs }));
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

export function attachUser(req, res, next) {
  req.user = verifyToken(bearer(req));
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
