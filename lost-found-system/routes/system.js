'use strict';
/** System routes: notifications, dashboard stats, reports, activity log, user management. */
const express = require('express');
const { db, hashPassword, logActivity, CATEGORIES } = require('../db');
const { requireAuth, requireRole } = require('../middleware');

const router = express.Router();

/* ---------------- NOTIFICATIONS ---------------- */

router.get('/notifications', requireAuth, (req, res) => {
  const items = db.prepare(
    'SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC, id DESC LIMIT 50'
  ).all(req.user.id);
  const unread = db.prepare(
    'SELECT COUNT(*) AS c FROM notifications WHERE user_id = ? AND is_read = 0'
  ).get(req.user.id).c;
  res.json({ notifications: items, unread });
});

router.post('/notifications/:id/read', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  res.json({ ok: true });
});

router.post('/notifications/read-all', requireAuth, (req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ?').run(req.user.id);
  res.json({ ok: true });
});

/* ---------------- DASHBOARD / REPORTS ---------------- */

router.get('/dashboard', requireAuth, (_req, res) => {
  const counts = {};
  for (const row of db.prepare("SELECT status, COUNT(*) AS c FROM found_items GROUP BY status").all()) counts[row.status] = row.c;
  const lostCounts = {};
  for (const row of db.prepare("SELECT status, COUNT(*) AS c FROM lost_reports GROUP BY status").all()) lostCounts[row.status] = row.c;

  const categories = db.prepare(`
    SELECT category,
      SUM(CASE WHEN source = 'found' THEN n ELSE 0 END) AS found,
      SUM(CASE WHEN source = 'lost' THEN n ELSE 0 END) AS lost
    FROM (
      SELECT category, 'found' AS source, COUNT(*) AS n FROM found_items GROUP BY category
      UNION ALL
      SELECT category, 'lost' AS source, COUNT(*) AS n FROM lost_reports GROUP BY category
    ) GROUP BY category ORDER BY found + lost DESC
  `).all();

  const monthly = db.prepare(`
    SELECT month,
      SUM(found) AS found, SUM(lost) AS lost, SUM(released) AS released
    FROM (
      SELECT substr(date_found, 1, 7) AS month, 1 AS found, 0 AS lost, 0 AS released
        FROM found_items WHERE date_found >= date('now','localtime','-5 months','start of month')
      UNION ALL
      SELECT substr(date_lost, 1, 7), 0, 1, 0
        FROM lost_reports WHERE date_lost >= date('now','localtime','-5 months','start of month')
      UNION ALL
      SELECT substr(updated_at, 1, 7), 0, 0, 1
        FROM found_items WHERE status = 'released'
          AND updated_at >= date('now','localtime','-5 months','start of month')
    ) GROUP BY month ORDER BY month
  `).all();

  const totals = {
    lostReports: db.prepare('SELECT COUNT(*) AS c FROM lost_reports').get().c,
    foundItems: db.prepare('SELECT COUNT(*) AS c FROM found_items').get().c,
    openLost: db.prepare("SELECT COUNT(*) AS c FROM lost_reports WHERE status = 'open'").get().c,
    inCustody: db.prepare("SELECT COUNT(*) AS c FROM found_items WHERE status IN ('reported','matched','claimed','verified')").get().c,
    released: db.prepare("SELECT COUNT(*) AS c FROM found_items WHERE status = 'released'").get().c,
    pendingClaims: db.prepare("SELECT COUNT(*) AS c FROM claims WHERE status = 'pending'").get().c,
    users: db.prepare('SELECT COUNT(*) AS c FROM users WHERE active = 1').get().c
  };

  const avgDays = db.prepare(`
    SELECT AVG(julianday(fi.updated_at) - julianday(fi.date_found)) AS d
    FROM found_items fi WHERE fi.status = 'released'
  `).get().d;

  const recentActivity = db.prepare(`
    SELECT al.*, u.full_name FROM activity_log al LEFT JOIN users u ON u.id = al.user_id
    ORDER BY al.id DESC LIMIT 10
  `).all();

  const recentItems = db.prepare(`
    SELECT 'found' AS kind, id, item_name, category, status, location_found AS location, date_found AS date, created_at
    FROM found_items
    UNION ALL
    SELECT 'lost', id, item_name, category, status, location, date_lost, created_at
    FROM lost_reports
    ORDER BY created_at DESC LIMIT 8
  `).all();

  res.json({
    totals, statusCounts: counts, lostStatusCounts: lostCounts,
    categories, monthly, avgResolutionDays: avgDays ? Math.round(avgDays * 10) / 10 : null,
    recentActivity, recentItems
  });
});

// CSV export of the found-items register (admin/staff)
router.get('/reports/found-csv', requireRole('admin', 'staff'), (_req, res) => {
  const rows = db.prepare(`
    SELECT fi.id, fi.item_name, fi.category, fi.description, fi.location_found, fi.date_found,
           fi.status, u.full_name AS recorded_by, fi.created_at
    FROM found_items fi JOIN users u ON u.id = fi.recorder_id ORDER BY fi.id
  `).all();
  const esc = (v) => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
  const head = ['ID', 'Item Name', 'Category', 'Description', 'Location Found', 'Date Found', 'Status', 'Recorded By', 'Recorded On'];
  const csv = [head.join(','), ...rows.map(r => [r.id, r.item_name, r.category, r.description, r.location_found, r.date_found, r.status, r.recorded_by, r.created_at].map(esc).join(','))].join('\n');
  logActivity(_req.user, 'EXPORT_REPORT', 'report', null, `Exported found-items CSV (${rows.length} rows)`, _req.ip);
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="found-items-report.csv"');
  res.send(csv);
});

/* ---------------- ACTIVITY LOG / AUDIT TRAIL ---------------- */

router.get('/activity', requireRole('admin', 'staff'), (req, res) => {
  let sql = `
    SELECT al.*, u.full_name FROM activity_log al LEFT JOIN users u ON u.id = al.user_id`;
  const params = [];
  const where = [];
  if (req.query.user) { where.push('al.username = ?'); params.push(req.query.user); }
  if (req.query.action) { where.push('al.action LIKE ?'); params.push(`%${req.query.action}%`); }
  if (where.length) sql += ' WHERE ' + where.join(' AND ');
  sql += ' ORDER BY al.id DESC LIMIT 500';
  res.json({ entries: db.prepare(sql).all(...params) });
});

/* ---------------- USER MANAGEMENT (admin) ---------------- */

router.get('/users', requireRole('admin'), (_req, res) => {
  const rows = db.prepare(`
    SELECT u.id, u.username, u.role, u.full_name, u.email, u.student_no, u.department, u.active, u.created_at,
      (SELECT COUNT(*) FROM lost_reports lr WHERE lr.reporter_id = u.id) AS lost_count,
      (SELECT COUNT(*) FROM claims c WHERE c.claimant_id = u.id) AS claim_count
    FROM users u ORDER BY u.role, u.username
  `).all();
  res.json({ users: rows });
});

router.post('/users', requireRole('admin'), (req, res) => {
  const { username, password, role, fullName, email, studentNo, department } = req.body || {};
  const errors = [];
  if (!username || !/^[a-zA-Z0-9._-]{3,30}$/.test(username)) errors.push('Username must be 3-30 characters (letters, numbers, dots, dashes).');
  if (!password || String(password).length < 6) errors.push('Password must be at least 6 characters.');
  if (!['admin', 'staff', 'student'].includes(role)) errors.push('Role must be admin, staff, or student.');
  if (!fullName || !String(fullName).trim()) errors.push('Full name is required.');
  if (errors.length) return res.status(400).json({ error: errors.join(' ') });
  if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
    return res.status(400).json({ error: 'Username already exists.' });
  }
  const info = db.prepare(
    'INSERT INTO users (username, password_hash, role, full_name, email, student_no, department) VALUES (?,?,?,?,?,?,?)'
  ).run(username, hashPassword(password), role, fullName.trim(), email || null, studentNo || null, department || null);
  logActivity(req.user, 'CREATE_USER', 'user', info.lastInsertRowid, `Created ${role} account "${username}" (${fullName.trim()})`, req.ip);
  res.status(201).json({ ok: true, id: info.lastInsertRowid });
});

router.post('/users/:id/password', requireRole('admin'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  const { password } = req.body || {};
  if (!password || String(password).length < 6) return res.status(400).json({ error: 'New password must be at least 6 characters.' });
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), target.id);
  db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  logActivity(req.user, 'RESET_PASSWORD', 'user', target.id, `Reset password for "${target.username}"`, req.ip);
  res.json({ ok: true });
});

router.post('/users/:id/toggle', requireRole('admin'), (req, res) => {
  const target = db.prepare('SELECT * FROM users WHERE id = ?').get(req.params.id);
  if (!target) return res.status(404).json({ error: 'User not found.' });
  if (target.id === req.user.id) return res.status(400).json({ error: 'You cannot deactivate your own account.' });
  db.prepare('UPDATE users SET active = ? WHERE id = ?').run(target.active ? 0 : 1, target.id);
  if (target.active) db.prepare('DELETE FROM sessions WHERE user_id = ?').run(target.id);
  logActivity(req.user, target.active ? 'DEACTIVATE_USER' : 'ACTIVATE_USER', 'user', target.id,
    `${target.active ? 'Deactivated' : 'Activated'} account "${target.username}"`, req.ip);
  res.json({ ok: true });
});

module.exports = router;