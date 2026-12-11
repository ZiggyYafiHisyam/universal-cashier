/* ====================================================================
   services/state.service.js — the whole-document sync the app runs on.

   The frontend keeps the entire dataset in memory (object `S`) because
   the POS has to work with the network down. So instead of a hundred
   little endpoints, it pulls the document on boot and pushes it back
   after each change:

       GET  /api/state   -> { rev, state }
       PUT  /api/state   <- { rev, state }   409 if rev is stale

   `rev` is a plain counter. A till sends the rev it last saw; if the
   server has moved on, the push is rejected and the till pulls first.
   That is enough for one shop with a few tills, and it means no merge
   logic anywhere.

   Moving a screen to per-resource endpoints later? Nothing here has to
   change — the resource routes write to the same document and bump the
   same rev, so a till notices and pulls.
   ==================================================================== */
import { db } from '../db/index.js';
import { normalize } from '../db/schema.js';
import { ApiError } from '../lib/errors.js';
import { log } from '../lib/logger.js';

export function getState() {
  return { rev: db.rev, state: db.data, serverTime: Date.now() };
}

export function replaceState({ state, rev }) {
  if (!state || typeof state !== 'object') throw ApiError.badRequest('state harus berupa objek');

  // A client that pushes a document built on an older revision would wipe
  // out whatever happened in between. Make it pull and retry instead.
  if (rev !== undefined && rev !== null && Number(rev) !== db.rev) {
    throw ApiError.conflict('Revisi kedaluwarsa — tarik dulu (GET /api/state) lalu kirim ulang', {
      yourRev: Number(rev), serverRev: db.rev,
    });
  }

  const next = normalize(state);
  const newRev = db.replace(next);
  log.debug('state diganti', { rev: newRev, tx: next.tx.length, shifts: next.shifts.length });
  return { rev: newRev };
}

export function resetState() {
  const rev = db.reset();
  return { rev, state: db.data };
}

/* Summary used by GET /api/state/meta — cheap to call, handy for a health
   dashboard or for checking a till is actually in sync. */
export function stateMeta() {
  const d = db.data;
  return {
    rev: db.rev,
    serverTime: Date.now(),
    counts: {
      tx: d.tx.length,
      shifts: d.shifts.length,
      openShifts: d.shifts.filter((s) => !s.closeAt).length,
      sessions: d.sessions.length,
      pendingRequests: d.requests.filter((r) => r.status === 'pending').length,
      products: { store: d.catalog.store.length, service: d.catalog.service.length },
      logs: d.logs.length,
    },
  };
}
