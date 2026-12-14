'use strict';
/** Item routes: lost reports and found items (create, list, detail, close). */
const express = require('express');
const { db, CATEGORIES, logActivity, recordStatusChange } = require('../db');
const { requireAuth, requireRole } = require('../middleware');

const router = express.Router();
const today = () => new Date().toISOString().slice(0, 10);

function validItem(body) {
  const errors = [];
  if (!body.category || !CATEGORIES.includes(body.category)) errors.push('A valid category is required.');
  if (!body.itemName || !String(body.itemName).trim()) errors.push('Item name is required.');
  if (!body.description || !String(body.description).trim()) errors.push('Description is required.');
  if (!body.location || !String(body.location).trim()) errors.push('Location is required.');
  if (!body.date || !/^\d{4}-\d{2}-\d{2}$/.test(body.date)) errors.push('A valid date (YYYY-MM-DD) is required.');
  else if (body.date > today()) errors.push('Date cannot be in the future.');
  return errors;
}

/* ---------------- LOST REPORTS ---------------- */

// any authenticated user may report a lost item
router.post('/lost', requireAuth, (req, res) => {
  const b = req.body || {};
  const errors = validItem({ category: b.category, itemName: b.itemName, description: b.description, location: b.location, date: b.dateLost });
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  const info = db.prepare(`
    INSERT INTO lost_reports (reporter_id, category, item_name, description, location, date_lost, notes)
    VALUES (?,?,?,?,?,?,?)
  `).run(req.user.id, b.category, b.itemName.trim(), b.description.trim(), b.location.trim(), b.dateLost, b.notes || null);
  const id = info.lastInsertRowid;
  recordStatusChange('lost_report', id, null, 'open', req.user.id, 'Lost item reported');
  logActivity(req.user, 'CREATE_LOST_REPORT', 'lost_report', id, `Reported lost item "${b.itemName.trim()}" (${b.category}) lost at ${b.location}`, req.ip);
  res.status(201).json({ ok: true, id });
});

router.get('/lost', requireAuth, (req, res) => {
  const mine = req.query.mine === '1';
  let sql = `
    SELECT lr.*, u.full_name AS reporter_name, u.username AS reporter_username, u.student_no,
      (SELECT fi.id FROM matches m JOIN found_items fi ON fi.id = m.found_item_id
        WHERE m.lost_report_id = lr.id LIMIT 1) AS matched_found_id
    FROM lost_reports lr JOIN users u ON u.id = lr.reporter_id`;
  const params = [];
  if (mine || req.user.role === 'student') { sql += ' WHERE lr.reporter_id = ?'; params.push(req.user.id); }
  if (req.query.status) { sql += params.length ? ' AND' : ' WHERE'; sql += ' lr.status = ?'; params.push(req.query.status); }
  sql += ' ORDER BY lr.created_at DESC';
  res.json({ items: db.prepare(sql).all(...params) });
});

router.get('/lost/:id', requireAuth, (req, res) => {
  const row = db.prepare(`
    SELECT lr.*, u.full_name AS reporter_name, u.username AS reporter_username
    FROM lost_reports lr JOIN users u ON u.id = lr.reporter_id WHERE lr.id = ?
  `).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Lost report not found.' });
  if (req.user.role === 'student' && row.reporter_id !== req.user.id) {
    return res.status(403).json({ error: 'You can only view your own lost reports.' });
  }
  const match = db.prepare(`
    SELECT m.id, m.matched_at, fi.*, mu.full_name AS matched_by_name
    FROM matches m JOIN found_items fi ON fi.id = m.found_item_id
    JOIN users mu ON mu.id = m.matched_by WHERE m.lost_report_id = ?
  `).get(row.id) || null;
  res.json({ item: row, match });
});

// staff/admin can close a lost report that was never matched
router.post('/lost/:id/close', requireRole('admin', 'staff'), (req, res) => {
  const item = db.prepare('SELECT * FROM lost_reports WHERE id = ?').get(req.params.id);
  if (!item) return res.status(404).json({ error: 'Lost report not found.' });
  if (item.status !== 'open') return res.status(400).json({ error: `Only open reports can be closed (current status: ${item.status}).` });
  db.prepare("UPDATE lost_reports SET status = 'closed', updated_at = datetime('now','localtime') WHERE id = ?").run(item.id);
  recordStatusChange('lost_report', item.id, 'open', 'closed', req.user.id, req.body && req.body.remarks);
  logActivity(req.user, 'CLOSE_LOST_REPORT', 'lost_report', item.id, `Closed lost report "${item.item_name}"`, req.ip);
  res.json({ ok: true });
});

/* ---------------- FOUND ITEMS ---------------- */

// staff/admin record a found item turned in to the office
router.post('/found', requireRole('admin', 'staff'), (req, res) => {
  const b = req.body || {};
  const errors = validItem({ category: b.category, itemName: b.itemName, description: b.description, location: b.location, date: b.dateFound });
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });

  const info = db.prepare(`
    INSERT INTO found_items (recorder_id, category, item_name, description, location_found, date_found, storage_note)
    VALUES (?,?,?,?,?,?,?)
  `).run(req.user.id, b.category, b.itemName.trim(), b.description.trim(), b.location.trim(), b.dateFound, b.storageNote || null);
  const id = info.lastInsertRowid;
  recordStatusChange('found_item', id, null, 'reported', req.user.id, 'Found item recorded');
  logActivity(req.user, 'CREATE_FOUND_ITEM', 'found_item', id, `Recorded found item "${b.itemName.trim()}" (${b.category}) found at ${b.location}`, req.ip);
  res.status(201).json({ ok: true, id });
});

// all authenticated users can browse found items (students use this to spot their belongings)
router.get('/found', requireAuth, (req, res) => {
  let sql = `
    SELECT fi.*, u.full_name AS recorder_name,
      (SELECT lr.id FROM matches m JOIN lost_reports lr ON lr.id = m.lost_report_id
        WHERE m.found_item_id = fi.id LIMIT 1) AS matched_lost_id
    FROM found_items fi JOIN users u ON u.id = fi.recorder_id`;
  const params = [];
  const where = [];
  if (req.query.status) { where.push('fi.status = ?'); params.push(req.query.status); }
  if (req.query.category) { where.push('fi.category = ?'); params.push(req.query.category); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY fi.created_at DESC';
  res.json({ items: db.prepare(sql).all(...params) });
});

router.get('/found/:id', requireAuth, (req, res) => {
  const row = db.prepare(`
    SELECT fi.*, u.full_name AS recorder_name FROM found_items fi
    JOIN users u ON u.id = fi.recorder_id WHERE fi.id = ?
  `).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Found item not found.' });
  const match = db.prepare(`
    SELECT m.id, m.matched_at, lr.*, ru.full_name AS reporter_name
    FROM matches m JOIN lost_reports lr ON lr.id = m.lost_report_id
    JOIN users ru ON ru.id = lr.reporter_id WHERE m.found_item_id = ?
  `).get(row.id) || null;
  const claims = db.prepare(`
    SELECT c.*, cu.full_name AS claimant_name, cu.username AS claimant_username
    FROM claims c JOIN users cu ON cu.id = c.claimant_id WHERE c.found_item_id = ? ORDER BY c.claimed_at DESC
  `).all(row.id);
  res.json({ item: row, match, claims });
});

router.get('/meta', requireAuth, (_req, res) => {
  res.json({ categories: CATEGORIES });
});

module.exports = router;