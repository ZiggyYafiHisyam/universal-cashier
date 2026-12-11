/* ====================================================================
   /api/sessions, /api/stations — the Service package floor.

   GET   /api/stations                      grid + computed status
   POST  /api/stations                      owner: add a station
   PATCH /api/stations/:id                  owner: tier, maintenance

   GET   /api/sessions                      what is running now
   POST  /api/sessions                      start a session on a station
   POST  /api/sessions/:id/extend  { minutes }
   POST  /api/sessions/:id/move    { stationId }
   POST  /api/sessions/:id/tab     { itemId, qty }      snacks on the tab
   POST  /api/sessions/:id/stop    { reason?, equipBack? }
   GET   /api/sessions/:id/bill                         what it costs now
   DELETE /api/sessions/:id                 clear a settled session

   Pricing rule worth knowing: the hourly rate is LOCKED when the session
   starts, happy-hour discount included. Moving a reguler session to a VIP
   station does not reprice it. That is a business decision carried over
   from the mockup — see the README.
   ==================================================================== */
import { Router } from 'express';
import { db } from '../db/index.js';
import { ApiError, wrap } from '../lib/errors.js';
import { uid, pad } from '../lib/ids.js';
import { requireAuth, requireOwner } from '../middleware/auth.js';
import { pick, requireFields, STATION_FIELDS } from '../db/schema.js';
import { r100, quartersFrom } from '../lib/money.js';
import { productById, assertAvailable, moveStock } from '../services/stock.service.js';
import { durText, rp } from '../lib/format.js';

export const sessionRoutes = Router();
export const stationRoutes = Router();

const HOUR = 3_600_000, MIN = 60_000;

const sessionOf = (stationId) => db.data.sessions.find((s) => s.stationId === stationId) || null;
const endAt = (s) => s.startAt + s.hours * HOUR + s.ext.reduce((a, e) => a + e.min * MIN, 0);

function stationStatus(st) {
  if (st.maint) return 'maint';
  const s = sessionOf(st.id);
  if (!s) return 'free';
  if (s.mode === 'open') return 'active';
  const rem = endAt(s) - Date.now();
  return rem <= 0 ? 'over' : rem <= 10 * MIN ? 'soon' : 'active';
}

function isHappy(t = Date.now()) {
  const h = db.data.happy;
  if (!h.on) return false;
  const d = new Date(t), cur = pad(d.getHours()) + ':' + pad(d.getMinutes());
  return cur >= h.start && cur < h.end;
}

/* The bill for a running or stopped session: time + overtime + the tab.
   Overtime and open billing are charged per STARTED 15 minutes. */
export function sessionBill(s, at = Date.now()) {
  const hh = 1 - (s.hhPct || 0) / 100;
  const until = s.stopAt || at;
  let timeTotal = 0, label = '';

  if (s.mode === 'prepaid') {
    const booked = s.hours * HOUR + s.ext.reduce((a, e) => a + e.min * MIN, 0);
    timeTotal = r100(s.rate * (booked / HOUR) * hh);
    label = `Paket ${durText(booked)}`;
    const over = until - (s.startAt + booked);
    if (over > 0) {
      const q = quartersFrom(over);
      timeTotal += r100(s.rate / 4 * q * hh);
      label += ` + overtime ${q}x15 mnt`;
    }
  } else {
    const q = quartersFrom(until - s.startAt);
    timeTotal = r100(s.rate / 4 * q * hh);
    label = `Open billing ${q}x15 mnt`;
  }

  const tab = s.tab.reduce((a, l) => a + l.price * l.qty, 0);
  return { timeTotal, timeLabel: label, tabTotal: tab, total: timeTotal + tab, elapsedMs: until - s.startAt };
}

/* ---------------- stations ---------------- */
stationRoutes.get('/', wrap(async (req, res) => {
  res.json({
    rows: db.data.stations.map((st) => {
      const s = sessionOf(st.id);
      return {
        ...st,
        status: stationStatus(st),
        rate: db.data.rates[st.kind][st.tier],
        session: s ? { ...s, endAt: s.mode === 'prepaid' ? endAt(s) : null, bill: sessionBill(s) } : null,
      };
    }),
    rates: db.data.rates,
    happy: { ...db.data.happy, activeNow: isHappy() },
  });
}));

stationRoutes.post('/', requireOwner, wrap(async (req, res) => {
  requireFields(req.body, ['name', 'kind']);
  if (!['ps', 'billiard'].includes(req.body.kind)) throw ApiError.badRequest('kind harus ps atau billiard');
  const st = {
    id: uid(req.body.kind === 'ps' ? 'ps' : 'bl'),
    name: String(req.body.name), kind: req.body.kind,
    tier: req.body.tier === 'vip' ? 'vip' : 'reguler',
    maint: !!req.body.maint,
  };
  db.write((d) => { d.stations.push(st); });
  res.locals.audit = { action: 'Tambah stasiun', detail: st.name, pkg: 'service' };
  res.status(201).json(st);
}));

stationRoutes.patch('/:id', requireOwner, wrap(async (req, res) => {
  const st = db.data.stations.find((x) => x.id === req.params.id);
  if (!st) throw ApiError.notFound('Stasiun tidak ditemukan');
  if (req.body.maint === true && sessionOf(st.id)) throw ApiError.conflict('Stasiun sedang dipakai — hentikan sesi dulu');
  const patch = pick(req.body, STATION_FIELDS);
  db.write(() => { Object.assign(st, patch); });
  res.locals.audit = {
    action: patch.maint !== undefined ? (st.maint ? 'Stasiun perbaikan' : 'Stasiun aktif') : 'Ubah stasiun',
    detail: `${st.name}${patch.tier ? ' -> ' + st.tier : ''}`, pkg: 'service',
  };
  res.json(st);
}));

/* ---------------- sessions ---------------- */
sessionRoutes.get('/', wrap(async (req, res) => {
  res.json({
    rows: db.data.sessions.map((s) => ({
      ...s,
      station: db.data.stations.find((x) => x.id === s.stationId)?.name || s.stationId,
      endAt: s.mode === 'prepaid' ? endAt(s) : null,
      bill: sessionBill(s),
    })),
  });
}));

sessionRoutes.get('/:id/bill', wrap(async (req, res) => {
  const s = db.data.sessions.find((x) => x.id === req.params.id);
  if (!s) throw ApiError.notFound('Sesi tidak ditemukan');
  res.json(sessionBill(s));
}));

sessionRoutes.post('/', requireAuth, wrap(async (req, res) => {
  requireFields(req.body, ['stationId', 'mode']);
  const st = db.data.stations.find((x) => x.id === req.body.stationId);
  if (!st) throw ApiError.notFound('Stasiun tidak ditemukan');
  if (st.maint) throw ApiError.conflict(`${st.name} sedang perbaikan`);
  if (sessionOf(st.id)) throw ApiError.conflict(`${st.name} sudah terpakai`);

  const mode = req.body.mode === 'open' ? 'open' : 'prepaid';
  const hours = mode === 'prepaid' ? Number(req.body.hours || 1) : 0;
  if (mode === 'prepaid' && !(hours > 0)) throw ApiError.badRequest('hours harus lebih dari 0 untuk paket prabayar');

  const s = {
    id: uid('ss'), stationId: st.id, mode, hours,
    startAt: Date.now(), ext: [],
    rate: db.data.rates[st.kind][st.tier],      // locked at start
    hhPct: isHappy() ? db.data.happy.pct : 0,   // locked at start
    customer: req.body.customer || '',
    tab: [],
    equipOut: req.body.equipOut || db.data.equip[st.kind] || {},
    moves: [], by: req.user.name, warned: {},
  };
  db.write((d) => { d.sessions.push(s); });
  res.locals.audit = {
    action: 'Mulai sesi',
    detail: `${st.name} · ${mode === 'open' ? 'Open billing' : hours + ' jam'}${s.hhPct ? ` · Happy Hour -${s.hhPct}%` : ''}`,
    pkg: 'service',
  };
  req.log.info('sesi dimulai', { sessionId: s.id, station: st.name, mode, hours, rate: s.rate, hhPct: s.hhPct });
  res.status(201).json(s);
}));

sessionRoutes.post('/:id/extend', requireAuth, wrap(async (req, res) => {
  const s = db.data.sessions.find((x) => x.id === req.params.id);
  if (!s) throw ApiError.notFound('Sesi tidak ditemukan');
  if (s.mode !== 'prepaid') throw ApiError.badRequest('Open billing tidak perlu diperpanjang');
  const min = Number(req.body.minutes);
  if (!(min > 0)) throw ApiError.badRequest('minutes harus lebih dari 0');

  db.write(() => { s.ext.push({ min, at: Date.now() }); s.warned = {}; });
  const st = db.data.stations.find((x) => x.id === s.stationId);
  res.locals.audit = { action: 'Perpanjang sesi', detail: `${st.name} +${min} mnt`, pkg: 'service' };
  res.json({ ...s, endAt: endAt(s) });
}));

sessionRoutes.post('/:id/move', requireAuth, wrap(async (req, res) => {
  const s = db.data.sessions.find((x) => x.id === req.params.id);
  if (!s) throw ApiError.notFound('Sesi tidak ditemukan');
  const to = db.data.stations.find((x) => x.id === req.body.stationId);
  if (!to) throw ApiError.notFound('Stasiun tujuan tidak ditemukan');
  if (to.maint) throw ApiError.conflict(`${to.name} sedang perbaikan`);
  if (sessionOf(to.id)) throw ApiError.conflict(`${to.name} sudah terpakai`);

  const from = db.data.stations.find((x) => x.id === s.stationId);
  // the rate stays as it was — moving tiers does not reprice (see the header)
  db.write(() => { s.moves.push({ from: s.stationId, to: to.id, at: Date.now() }); s.stationId = to.id; });
  res.locals.audit = { action: 'Pindah stasiun', detail: `${from.name} -> ${to.name}${s.customer ? ` (${s.customer})` : ''}`, pkg: 'service' };
  res.json(s);
}));

sessionRoutes.post('/:id/tab', requireAuth, wrap(async (req, res) => {
  const s = db.data.sessions.find((x) => x.id === req.params.id);
  if (!s) throw ApiError.notFound('Sesi tidak ditemukan');
  const it = productById(req.body.itemId);
  if (!it) throw ApiError.notFound('Produk tidak ditemukan');
  const qty = Number(req.body.qty || 1);
  if (!(qty > 0)) throw ApiError.badRequest('qty harus lebih dari 0');

  // tab items leave the shelf now, not at checkout
  const moves = assertAvailable([{ itemId: it.id, qty }]);
  moveStock(moves, -1);

  db.write(() => {
    const line = s.tab.find((l) => l.itemId === it.id);
    if (line) line.qty += qty;
    else s.tab.push({ itemId: it.id, name: it.name, price: it.price, qty });
  });

  const st = db.data.stations.find((x) => x.id === s.stationId);
  res.locals.audit = { action: 'Tambah tab', detail: `${st.name} · ${it.name} x${qty}`, pkg: 'service' };
  res.json({ tab: s.tab, bill: sessionBill(s) });
}));

/* Stopping only marks the session. The bill is settled with
   POST /api/transactions (kind: 'rental'), then DELETE the session. */
sessionRoutes.post('/:id/stop', requireAuth, wrap(async (req, res) => {
  const s = db.data.sessions.find((x) => x.id === req.params.id);
  if (!s) throw ApiError.notFound('Sesi tidak ditemukan');

  const early = s.mode === 'prepaid' && Date.now() < endAt(s);
  const reason = String(req.body.reason || '').trim();
  // stopping a paid-for package early must be explained — it is money the
  // customer handed over for time they will not use
  if (early && !reason) {
    throw ApiError.badRequest('Paket dihentikan lebih awal — alasan wajib diisi', { remainingMs: endAt(s) - Date.now() });
  }

  db.write(() => {
    s.stopAt = Date.now();
    if (reason) s.stopReason = reason;
    if (req.body.equipBack) s.equipBack = req.body.equipBack;
  });

  const st = db.data.stations.find((x) => x.id === s.stationId);
  const bill = sessionBill(s);
  res.locals.audit = {
    action: early ? 'Hentikan paket lebih awal' : 'Hentikan sesi',
    detail: `${st.name} · ${rp(bill.total)}${reason ? ` · ${reason}` : ''}`, pkg: 'service',
  };
  res.json({ session: s, bill, early });
}));

sessionRoutes.delete('/:id', requireAuth, wrap(async (req, res) => {
  const s = db.data.sessions.find((x) => x.id === req.params.id);
  if (!s) throw ApiError.notFound('Sesi tidak ditemukan');
  db.write((d) => { d.sessions = d.sessions.filter((x) => x.id !== s.id); });
  res.json({ ok: true, id: s.id });
}));
