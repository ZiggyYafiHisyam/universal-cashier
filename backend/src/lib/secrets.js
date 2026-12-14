/* ====================================================================
   lib/secrets.js — hashing PINs and the owner password.

   scrypt from node:crypto: slow on purpose, salted per secret, no native
   dependency. Stored as  scrypt$<N>$<salt b64url>$<hash b64url>  so the
   cost can be raised later without breaking existing hashes.

   A cashier PIN is only 4-6 digits, so the hash alone does not make it
   unguessable: the lockout in routes/auth.routes.js (a few wrong tries,
   then a pause) is what actually protects it. The hash protects the
   PINs if the database itself leaks.
   ==================================================================== */
import crypto from 'node:crypto';

const N = 16384;          // CPU/memory cost (2^14) — ~30-60ms on a small server
const KEYLEN = 32;

const scrypt = (plain, salt, n) => new Promise((resolve, reject) => {
  crypto.scrypt(String(plain), salt, KEYLEN, { N: n, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key)));
});

export async function hashSecret(plain) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(plain, salt, N);
  return `scrypt$${N}$${salt.toString('base64url')}$${key.toString('base64url')}`;
}

/* Constant-time. A missing or malformed hash never matches. */
export async function verifySecret(stored, plain) {
  if (typeof stored !== 'string' || plain === undefined || plain === null) return false;
  const [kind, n, salt, hash] = stored.split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const want = Buffer.from(hash, 'base64url');
  const got = await scrypt(plain, Buffer.from(salt, 'base64url'), Number(n) || N);
  return want.length === got.length && crypto.timingSafeEqual(want, got);
}

/* A burned-in dummy so a login for an unknown cashier costs the same time
   as a real one (no "this staff id exists" timing signal). */
let dummy = null;
export async function burnTime(plain) {
  if (!dummy) dummy = await hashSecret('dummy-' + Math.random());
  await verifySecret(dummy, plain);
  return false;
}

export const isValidPin = (pin) => /^\d{4,6}$/.test(String(pin ?? ''));
export const isValidPassword = (pw) => typeof pw === 'string' && pw.length >= 8 && pw.length <= 200;
