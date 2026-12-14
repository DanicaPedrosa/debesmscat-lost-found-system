'use strict';
/** Auth middleware + role guards + session helpers (cookie based, sessions in SQLite). */
const crypto = require('crypto');
const { db } = require('./db');

const SESSION_DAYS = 7;

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > -1) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function createSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const expires = new Date(Date.now() + SESSION_DAYS * 24 * 3600 * 1000)
    .toISOString().replace('T', ' ').slice(0, 19);
  db.prepare('INSERT INTO sessions (token, user_id, expires_at) VALUES (?,?,?)').run(token, userId, expires);
  return token;
}

function destroySession(token) {
  if (token) db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

function cleanExpired() {
  db.prepare("DELETE FROM sessions WHERE expires_at < datetime('now','localtime')").run();
}

/** Attaches req.user when a valid session cookie exists. */
function attachUser(req, _res, next) {
  req.sessionToken = parseCookies(req.headers.cookie).sid || null;
  req.user = null;
  if (req.sessionToken) {
    const row = db.prepare(`
      SELECT u.id, u.username, u.role, u.full_name, u.email, u.student_no, u.department, u.active
      FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token = ? AND s.expires_at > datetime('now','localtime') AND u.active = 1
    `).get(req.sessionToken);
    if (row) req.user = row;
  }
  next();
}

/** Requires an authenticated user. */
function requireAuth(req, res, next) {
  if (!req.user) return res.status(401).json({ error: 'Not authenticated. Please log in.' });
  next();
}

/** Requires one of the given roles, e.g. requireRole('admin') or requireRole('admin','staff'). */
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Not authenticated. Please log in.' });
    if (!roles.includes(req.user.role)) {
      return res.status(403).json({ error: `Forbidden: this action requires ${roles.join(' or ')} access.` });
    }
    next();
  };
}

function setSessionCookie(res, token) {
  res.setHeader('Set-Cookie', `sid=${token}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}`);
}
function clearSessionCookie(res) {
  res.setHeader('Set-Cookie', 'sid=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0');
}

module.exports = {
  attachUser, requireAuth, requireRole,
  createSession, destroySession, setSessionCookie, clearSessionCookie, cleanExpired
};