/* ====================================================================
   lib/ids.js — ids in the same shape the frontend makes them
   ('tx_k3f9a2b'), so records created by either side look alike.
   ==================================================================== */
import crypto from 'node:crypto';

export const uid = (prefix = 'id') =>
  prefix + '_' + crypto.randomBytes(5).toString('base64url').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 7).padEnd(7, '0');

export const pad = (n) => String(n).padStart(2, '0');

export const dayKey = (t = Date.now()) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

export const startOfDay = (t = Date.now()) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
