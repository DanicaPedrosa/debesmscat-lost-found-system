'use strict';
/**
 * Workflow routes: matching lost reports to found items, claims,
 * and the status workflow Reported -> Matched -> Claimed -> Verified -> Released
 * (plus Unclaimed / Disposed).
 */
const express = require('express');
const { db, notify, notifyRole, recordStatusChange, logActivity } = require('../db');
const { requireAuth, requireRole } = require('../middleware');

const router = express.Router();
const now = () => new Date().toISOString().slice(0, 19).replace('T', ' ');
const touch = (table, id) =>
  db.prepare(`UPDATE ${table} SET updated_at = ? WHERE id = ?`).run(now(), id);

function setFoundStatus(item, newStatus, user, remarks) {
  const old = item.status;
  db.prepare('UPDATE found_items SET status = ?, updated_at = ? WHERE id = ?').run(newStatus, now(), item.id);
  recordStatusChange('found_item', item.id, old, newStatus, user.id, remarks);
  return old;
}

/* ---------------- MATCHING (staff/admin) ---------------- */

// candidate lost reports for a found item (same category, fuzzy name overlap)
router.get('/matches/candidates/:foundId', requireRole('admin', 'staff'), (req, res) => {
  const found = db.prepare('SELECT * FROM found_items WHERE id = ?').get(req.params.foundId);
  if (!found) return res.status(404).json({ error: 'Found item not found.' });
  const rows = db.prepare(`
    SELECT lr.*, u.full_name AS reporter_name, u.student_no
    FROM lost_reports lr JOIN users u ON u.id = lr.reporter_id
    WHERE lr.status = 'open' AND lr.category = ?
    ORDER BY lr.date_lost DESC LIMIT 50
  `).all(found.category);
  res.json({ found, candidates: rows });
});

router.post('/matches', requireRole('admin', 'staff'), (req, res) => {
  const { lostReportId, foundItemId, confidence } = req.body || {};
  const lost = db.prepare('SELECT * FROM lost_reports WHERE id = ?').get(lostReportId);
  const found = db.prepare('SELECT * FROM found_items WHERE id = ?').get(foundItemId);
  if (!lost) return res.status(404).json({ error: 'Lost report not found.' });
  if (!found) return res.status(404).json({ error: 'Found item not found.' });
  if (lost.status !== 'open') return res.status(400).json({ error: `Lost report is already ${lost.status}.` });
  if (found.status !== 'reported') return res.status(400).json({ error: `Found item is already ${found.status}; only reported items can be matched.` });
  if (lost.category !== found.category) {
    return res.status(400).json({ error: 'Categories must match between the lost report and the found item.' });
  }

  const tx = db.transaction(() => {
    db.prepare('INSERT INTO matches (lost_report_id, found_item_id, matched_by, confidence) VALUES (?,?,?,?)')
      .run(lost.id, found.id, req.user.id, confidence || 'likely');
    setFoundStatus(found, 'matched', req.user.id, `Matched with lost report #${lost.id}`);
    db.prepare("UPDATE lost_reports SET status = 'matched', updated_at = ? WHERE id = ?").run(now(), lost.id);
    recordStatusChange('lost_report', lost.id, 'open', 'matched', req.user.id, `Matched with found item #${found.id}`);
    notify(lost.reporter_id, 'match', 'Possible match found!',
      `Good news: a found item "${found.item_name}" (found at ${found.location_found} on ${found.date_found}) may match your lost report "${lost.item_name}". Please visit the Lost & Found office to verify and claim.`,
      'found-items');
    logActivity(req.user, 'MATCH_ITEMS', 'match', null,
      `Matched lost report #${lost.id} ("${lost.item_name}") with found item #${found.id} ("${found.item_name}")`, req.ip);
  });
  tx();
  res.status(201).json({ ok: true });
});

router.get('/matches', requireRole('admin', 'staff'), (_req, res) => {
  const rows = db.prepare(`
    SELECT m.*, lr.item_name AS lost_name, lr.category, lr.date_lost, lr.reporter_id,
           ru.full_name AS reporter_name, fi.item_name AS found_name, fi.location_found,
           fi.date_found, fi.status AS found_status, mu.full_name AS matched_by_name
    FROM matches m
    JOIN lost_reports lr ON lr.id = m.lost_report_id
    JOIN found_items fi ON fi.id = m.found_item_id
    JOIN users ru ON ru.id = lr.reporter_id
    JOIN users mu ON mu.id = m.matched_by
    ORDER BY m.matched_at DESC
  `).all();
  res.json({ matches: rows });
});

/* ---------------- CLAIMS ---------------- */

// a student (or any user) files a claim on a found item
router.post('/claims', requireAuth, (req, res) => {
  const { foundItemId, proofDetails, contactInfo } = req.body || {};
  const found = db.prepare('SELECT * FROM found_items WHERE id = ?').get(foundItemId);
  if (!found) return res.status(404).json({ error: 'Found item not found.' });
  if (!['reported', 'matched'].includes(found.status)) {
    return res.status(400).json({ error: `This item cannot be claimed (current status: ${found.status}).` });
  }
  if (!proofDetails || !String(proofDetails).trim()) {
    return res.status(400).json({ error: 'Please describe proof of ownership.' });
  }
  if (found.recorder_id === req.user.id) {
    return res.status(400).json({ error: 'You cannot claim an item you recorded.' });
  }
  const existing = db.prepare(
    "SELECT id FROM claims WHERE found_item_id = ? AND claimant_id = ? AND status = 'pending'"
  ).get(found.id, req.user.id);
  if (existing) return res.status(400).json({ error: 'You already have a pending claim for this item.' });

  const info = db.prepare(
    'INSERT INTO claims (found_item_id, claimant_id, proof_details, contact_info) VALUES (?,?,?,?)'
  ).run(found.id, req.user.id, proofDetails.trim(), contactInfo || null);

  // item moves to 'claimed' (via matched if needed)
  if (found.status === 'reported') {
    db.prepare("UPDATE found_items SET status = 'claimed', updated_at = ? WHERE id = ?").run(now(), found.id);
    recordStatusChange('found_item', found.id, 'reported', 'claimed', req.user.id, `Direct claim #${info.lastInsertRowid} filed`);
  } else {
    setFoundStatus(found, 'claimed', req.user.id, `Claim #${info.lastInsertRowid} filed`);
  }
  // mirror on the linked lost report
  const m = db.prepare('SELECT lost_report_id FROM matches WHERE found_item_id = ?').get(found.id);
  if (m) {
    const lr = db.prepare('SELECT status FROM lost_reports WHERE id = ?').get(m.lost_report_id);
    if (lr && lr.status === 'matched') {
      db.prepare("UPDATE lost_reports SET status = 'claimed', updated_at = ? WHERE id = ?").run(now(), m.lost_report_id);
      recordStatusChange('lost_report', m.lost_report_id, 'matched', 'claimed', req.user.id, `Claim #${info.lastInsertRowid} filed`);
    }
  }

  notifyRole('staff', 'claim', 'New claim filed',
    `${req.user.full_name} filed a claim on found item "${found.item_name}" (Found #${found.id}). Review and verify ownership.`,
    'claims');
  notifyRole('admin', 'claim', 'New claim filed',
    `${req.user.full_name} filed a claim on found item "${found.item_name}" (Found #${found.id}).`, 'claims');
  logActivity(req.user, 'FILE_CLAIM', 'claim', info.lastInsertRowid,
    `Filed claim on found item #${found.id} ("${found.item_name}")`, req.ip);
  res.status(201).json({ ok: true, id: info.lastInsertRowid });
});

router.get('/claims', requireAuth, (req, res) => {
  let sql = `
    SELECT c.*, fi.item_name, fi.category, fi.status AS item_status, fi.date_found,
           cu.full_name AS claimant_name, cu.username AS claimant_username, cu.student_no
    FROM claims c JOIN found_items fi ON fi.id = c.found_item_id
    JOIN users cu ON cu.id = c.claimant_id`;
  const params = [];
  if (req.user.role === 'student') { sql += ' WHERE c.claimant_id = ?'; params.push(req.user.id); }
  sql += ' ORDER BY c.claimed_at DESC';
  res.json({ claims: db.prepare(sql).all(...params) });
});

// staff/admin approve (verify) or reject a claim
router.post('/claims/:id/decision', requireRole('admin', 'staff'), (req, res) => {
  const { decision, remarks } = req.body || {};
  const claim = db.prepare('SELECT * FROM claims WHERE id = ?').get(req.params.id);
  if (!claim) return res.status(404).json({ error: 'Claim not found.' });
  if (claim.status !== 'pending') return res.status(400).json({ error: `Claim already ${claim.status}.` });
  if (!['approved', 'rejected'].includes(decision)) return res.status(400).json({ error: 'Decision must be approved or rejected.' });

  const found = db.prepare('SELECT * FROM found_items WHERE id = ?').get(claim.found_item_id);
  db.prepare('UPDATE claims SET status = ?, decided_at = ?, decided_by = ? WHERE id = ?')
    .run(decision, now(), req.user.id, claim.id);

  if (decision === 'approved') {
    setFoundStatus(found, 'verified', req.user.id, `Claim #${claim.id} approved. ${remarks || ''}`);
    const m = db.prepare('SELECT lost_report_id FROM matches WHERE found_item_id = ?').get(found.id);
    if (m) {
      const lr = db.prepare('SELECT status FROM lost_reports WHERE id = ?').get(m.lost_report_id);
      if (lr && lr.status === 'claimed') {
        db.prepare("UPDATE lost_reports SET status = 'verified', updated_at = ? WHERE id = ?").run(now(), m.lost_report_id);
        recordStatusChange('lost_report', m.lost_report_id, 'claimed', 'verified', req.user.id, `Claim #${claim.id} approved`);
      }
    }
    notify(claim.claimant_id, 'status', 'Claim approved',
      `Your claim on "${found.item_name}" (Found #${found.id}) has been VERIFIED. Please present valid ID at the Lost & Found office to receive your item.`,
      'claims');
    const lost = m ? db.prepare('SELECT reporter_id, item_name FROM lost_reports WHERE id = ?').get(m.lost_report_id) : null;
    if (lost) notify(lost.reporter_id, 'status', 'Your lost item is verified',
      `The claim on your lost report "${lost.item_name}" has been verified. The item will be released to the verified claimant.`, 'lost-items');
  } else {
    // rejected: roll item back to its pre-claim status
    const backTo = found.status === 'claimed'
      ? (db.prepare('SELECT 1 FROM matches WHERE found_item_id = ?').get(found.id) ? 'matched' : 'reported')
      : found.status;
    if (backTo !== found.status) setFoundStatus(found, backTo, req.user.id, `Claim #${claim.id} rejected. ${remarks || ''}`);
    notify(claim.claimant_id, 'status', 'Claim rejected',
      `Your claim on "${found.item_name}" (Found #${found.id}) was NOT approved. ${remarks || 'Please contact the Lost & Found office for details.'}`, 'claims');
  }
  logActivity(req.user, `CLAIM_${decision.toUpperCase()}`, 'claim', claim.id,
    `${decision === 'approved' ? 'Approved' : 'Rejected'} claim #${claim.id} on found item #${found.id}${remarks ? ': ' + remarks : ''}`, req.ip);
  res.json({ ok: true });
});

/* ---------------- STATUS TRANSITIONS on found items ---------------- */

router.post('/found/:id/status', requireRole('admin', 'staff'), (req, res) => {
  const { status, remarks } = req.body || {};
  const allowed = ['claimed', 'verified', 'released', 'unclaimed', 'disposed'];
  if (!allowed.includes(status)) return res.status(400).json({ error: 'Invalid target status.' });
  const found = db.prepare('SELECT * FROM found_items WHERE id = ?').get(req.params.id);
  if (!found) return res.status(404).json({ error: 'Found item not found.' });

  const legal = {
    claimed: found.status === 'matched' ? ['matched'] : [],
    verified: found.status === 'claimed' ? ['claimed'] : [],
    released: found.status === 'verified' ? ['verified'] : [],
    unclaimed: ['reported', 'matched', 'claimed'].includes(found.status) ? [found.status] : [],
    disposed: found.status === 'unclaimed' ? ['unclaimed'] : []
  }[status] || [];

  if (!legal.includes(found.status)) {
    return res.status(400).json({ error: `Cannot move from "${found.status}" to "${status}". Allowed workflow: reported -> matched -> claimed -> verified -> released (or unclaimed -> disposed).` });
  }

  const releasedTo = (req.body && req.body.releasedTo) || null;
  const old = setFoundStatus(found, status, req.user, remarks || releasedTo ? `${remarks || ''}${releasedTo ? ' Released to: ' + releasedTo : ''}` : null);

  if (status === 'released') {
    const m = db.prepare('SELECT lost_report_id FROM matches WHERE found_item_id = ?').get(found.id);
    if (m) {
      const lr = db.prepare('SELECT status, reporter_id, item_name FROM lost_reports WHERE id = ?').get(m.lost_report_id);
      if (lr && lr.status === 'verified') {
        db.prepare("UPDATE lost_reports SET status = 'released', updated_at = ? WHERE id = ?").run(now(), lr.id);
        recordStatusChange('lost_report', lr.id, 'verified', 'released', req.user.id, `Found item #${found.id} released`);
      }
      notify(lr.reporter_id, 'status', 'Item released',
        `Your lost report "${lr.item_name}" has been closed: the matching item was released.${releasedTo ? ' Released to: ' + releasedTo + '.' : ''}`, 'lost-items');
    }
    const approved = db.prepare("SELECT claimant_id FROM claims WHERE found_item_id = ? AND status = 'approved'").get(found.id);
    if (approved) notify(approved.claimant_id, 'status', 'Item released',
      `"${found.item_name}" (Found #${found.id}) has been released to you. Please keep your claim stub.`, 'claims');
  }

  if (status === 'unclaimed') {
    notifyRole('admin', 'status', 'Item marked unclaimed',
      `Found item "${found.item_name}" (Found #${found.id}) was marked unclaimed and is now awaiting disposal.`, 'found-items');
  }
  if (status === 'disposed') {
    logActivity(req.user, 'DISPOSE_ITEM', 'found_item', found.id, `Disposed of unclaimed item "${found.item_name}" (Found #${found.id})${remarks ? ': ' + remarks : ''}`, req.ip);
  }
  logActivity(req.user, 'STATUS_CHANGE', 'found_item', found.id,
    `Found item "${found.item_name}" (Found #${found.id}) moved ${old} -> ${status}${releasedTo ? ', released to ' + releasedTo : ''}`, req.ip);
  res.json({ ok: true });
});

module.exports = router;