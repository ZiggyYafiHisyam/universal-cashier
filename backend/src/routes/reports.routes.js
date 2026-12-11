/* ====================================================================
   /api/reports — the owner's numbers.

   GET /api/reports/summary?pkg=store&range=today
   GET /api/reports/daily?pkg=store&days=7          bar chart
   GET /api/reports/hourly?pkg=store                today by hour
   GET /api/reports/best-sellers?pkg=store&range=7d&limit=10
   GET /api/reports/export?pkg=store&range=30d&format=csv   downloads a file

   range: today | 7d | 30d | a number of days.
   Everything is computed on the fly from `tx`; see services/reports.service.js.
   ==================================================================== */
import { Router } from 'express';
import { wrap } from '../lib/errors.js';
import { requireOwner } from '../middleware/auth.js';
import { summary, daily, hourly, bestSellers, exportRows, toCSV } from '../services/reports.service.js';

export const reportRoutes = Router();

/* The dashboard is owner-only, like the screens that show it. */
reportRoutes.use(requireOwner);

reportRoutes.get('/summary', wrap(async (req, res) => {
  res.json(summary(req.query.pkg, req.query.range || 'today'));
}));

reportRoutes.get('/daily', wrap(async (req, res) => {
  const days = Math.min(Math.max(parseInt(req.query.days, 10) || 7, 1), 90);
  res.json({ pkg: req.query.pkg, days, rows: daily(req.query.pkg, days) });
}));

reportRoutes.get('/hourly', wrap(async (req, res) => {
  res.json({ pkg: req.query.pkg, rows: hourly(req.query.pkg) });
}));

reportRoutes.get('/best-sellers', wrap(async (req, res) => {
  const limit = Math.min(parseInt(req.query.limit, 10) || 10, 100);
  res.json({ pkg: req.query.pkg, range: req.query.range || 'today', rows: bestSellers(req.query.pkg, req.query.range || 'today', limit) });
}));

reportRoutes.get('/export', wrap(async (req, res) => {
  const pkg = req.query.pkg, range = req.query.range || 'today';
  const rows = exportRows(pkg, range);

  if (req.query.format === 'json') return res.json({ pkg, range, total: rows.length, rows });

  // Excel on an Indonesian locale expects ';' separators and a BOM for UTF-8
  const csv = '﻿' + toCSV(rows);
  res.set('Content-Type', 'text/csv; charset=utf-8');
  res.set('Content-Disposition', `attachment; filename="laporan-${pkg}-${range}.csv"`);
  res.send(csv);
}));
