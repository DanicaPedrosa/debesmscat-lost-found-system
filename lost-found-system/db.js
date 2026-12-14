'use strict';
/**
 * db.js — Database bootstrap for the DEBESMSCAT Lost and Found Management System.
 * Creates the SQLite schema and exposes shared helpers (password hashing,
 * activity logging, notifications).
 */
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DATA_DIR = path.join(__dirname, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new Database(path.join(DATA_DIR, 'lostfound.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('admin','staff','student')),
  full_name     TEXT NOT NULL,
  email         TEXT,
  student_no    TEXT,
  department    TEXT,
  active        INTEGER NOT NULL DEFAULT 1,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  expires_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS lost_reports (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  reporter_id  INTEGER NOT NULL REFERENCES users(id),
  category     TEXT NOT NULL,
  item_name    TEXT NOT NULL,
  description  TEXT NOT NULL,
  location     TEXT NOT NULL,
  date_lost    TEXT NOT NULL,
  status       TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','matched','claimed','verified','released','closed')),
  notes        TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at   TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS found_items (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  recorder_id    INTEGER NOT NULL REFERENCES users(id),
  category       TEXT NOT NULL,
  item_name      TEXT NOT NULL,
  description    TEXT NOT NULL,
  location_found TEXT NOT NULL,
  date_found     TEXT NOT NULL,
  status         TEXT NOT NULL DEFAULT 'reported'
                 CHECK (status IN ('reported','matched','claimed','verified','released','unclaimed','disposed')),
  storage_note   TEXT,
  created_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  updated_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS matches (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  lost_report_id INTEGER NOT NULL REFERENCES lost_reports(id),
  found_item_id  INTEGER NOT NULL REFERENCES found_items(id),
  matched_by     INTEGER NOT NULL REFERENCES users(id),
  confidence     TEXT CHECK (confidence IN ('exact','likely','possible')),
  matched_at     TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS claims (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  found_item_id  INTEGER NOT NULL REFERENCES found_items(id),
  claimant_id    INTEGER NOT NULL REFERENCES users(id),
  proof_details  TEXT NOT NULL,
  contact_info   TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  claimed_at     TEXT NOT NULL DEFAULT (datetime('now','localtime')),
  decided_at     TEXT,
  decided_by     INTEGER REFERENCES users(id)
);

CREATE TABLE IF NOT EXISTS status_history (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  entity_type   TEXT NOT NULL CHECK (entity_type IN ('found_item','lost_report','claim')),
  entity_id     INTEGER NOT NULL,
  old_status    TEXT,
  new_status    TEXT NOT NULL,
  changed_by    INTEGER REFERENCES users(id),
  remarks       TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  type       TEXT NOT NULL CHECK (type IN ('match','claim','status','system')),
  title      TEXT NOT NULL,
  message    TEXT NOT NULL,
  link_view  TEXT,
  is_read    INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE TABLE IF NOT EXISTS activity_log (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER REFERENCES users(id),
  username    TEXT,
  role        TEXT,
  action      TEXT NOT NULL,
  entity_type TEXT,
  entity_id   INTEGER,
  details     TEXT,
  ip_address  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now','localtime'))
);

CREATE INDEX IF NOT EXISTS idx_found_status   ON found_items(status);
CREATE INDEX IF NOT EXISTS idx_lost_status    ON lost_reports(status);
CREATE INDEX IF NOT EXISTS idx_notif_user     ON notifications(user_id, is_read);
CREATE INDEX IF NOT EXISTS idx_activity_time  ON activity_log(created_at);
CREATE INDEX IF NOT EXISTS idx_sessions_user  ON sessions(user_id);
`);

/* ---------- password helpers (Node crypto, no external deps) ---------- */
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [salt, hash] = String(stored).split(':');
    const check = crypto.scryptSync(password, salt, 64).toString('hex');
    return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(check, 'hex'));
  } catch {
    return false;
  }
}

/* ---------- domain helpers ---------- */
const CATEGORIES = [
  'Electronics', 'IDs & Documents', 'Bags & Wallets', 'Clothing',
  'Jewelry & Accessories', 'Books & School Supplies', 'Keys',
  'Utensils & Containers', 'Sports Equipment', 'Other'
];

function notify(userId, type, title, message, linkView) {
  if (!userId) return;
  db.prepare(
    'INSERT INTO notifications (user_id, type, title, message, link_view) VALUES (?,?,?,?,?)'
  ).run(userId, type, title, message, linkView || null);
}

function notifyRole(role, type, title, message, linkView, excludeUserId) {
  const rows = db.prepare('SELECT id FROM users WHERE role = ? AND active = 1').all(role);
  for (const r of rows) {
    if (excludeUserId && r.id === excludeUserId) continue;
    notify(r.id, type, title, message, linkView);
  }
}

function recordStatusChange(entityType, entityId, oldStatus, newStatus, changedBy, remarks) {
  db.prepare(
    'INSERT INTO status_history (entity_type, entity_id, old_status, new_status, changed_by, remarks) VALUES (?,?,?,?,?,?)'
  ).run(entityType, entityId, oldStatus, newStatus, changedBy || null, remarks || null);
}

function logActivity(user, action, entityType, entityId, details, ip) {
  db.prepare(
    'INSERT INTO activity_log (user_id, username, role, action, entity_type, entity_id, details, ip_address) VALUES (?,?,?,?,?,?,?,?)'
  ).run(
    user ? user.id : null,
    user ? user.username : null,
    user ? user.role : null,
    action, entityType || null, entityId || null, details || null, ip || null
  );
}

const WORKFLOW = {
  found: ['reported', 'matched', 'claimed', 'verified', 'released', 'unclaimed', 'disposed'],
  // legal transitions for a found item
  foundTransitions: {
    reported:  ['matched', 'unclaimed'],
    matched:   ['claimed', 'unclaimed'],
    claimed:   ['verified', 'unclaimed'],
    verified:  ['released'],
    unclaimed: ['disposed']
  }
};

module.exports = {
  db, hashPassword, verifyPassword, notify, notifyRole,
  recordStatusChange, logActivity, CATEGORIES, WORKFLOW
};