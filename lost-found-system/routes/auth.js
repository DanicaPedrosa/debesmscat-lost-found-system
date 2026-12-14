'use strict';
/** Authentication routes: login, logout, current user. */
const express = require('express');
const { db, verifyPassword, logActivity } = require('../db');
const {
  requireAuth, createSession, destroySession, setSessionCookie,
  clearSessionCookie, cleanExpired
} = require('../middleware');

const router = express.Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }
  cleanExpired();
  const user = db.prepare('SELECT * FROM users WHERE username = ?').get(String(username).trim());
  if (!user || !verifyPassword(password, user.password_hash)) {
    logActivity(null, 'LOGIN_FAILED', 'user', null, `Failed login attempt for "${username}"`, req.ip);
    return res.status(401).json({ error: 'Invalid username or password.' });
  }
  if (!user.active) return res.status(403).json({ error: 'Account is deactivated. Contact the administrator.' });

  const token = createSession(user.id);
  setSessionCookie(res, token);
  logActivity(user, 'LOGIN', 'user', user.id, `${user.role} logged in`, req.ip);
  res.json({
    user: {
      id: user.id, username: user.username, role: user.role,
      fullName: user.full_name, email: user.email,
      studentNo: user.student_no, department: user.department
    }
  });
});

router.post('/logout', (req, res) => {
  if (req.user) logActivity(req.user, 'LOGOUT', 'user', req.user.id, `${req.user.role} logged out`, req.ip);
  destroySession(req.sessionToken);
  clearSessionCookie(res);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  const u = req.user;
  res.json({
    user: {
      id: u.id, username: u.username, role: u.role, fullName: u.full_name,
      email: u.email, studentNo: u.student_no, department: u.department
    }
  });
});

module.exports = router;