'use strict';
// Auth: first-run setup, login/logout, session + CSRF guards.
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, userCount, getSetting, setSetting } = require('./db');
const { version } = require('../package.json');

const USERNAME_RE = /^[a-zA-Z0-9_.-]{3,32}$/;
const MIN_PASSWORD = 8;

function authRouter() {
  const r = express.Router();

  // Public status the SPA uses to decide which view to render.
  r.get('/status', (req, res) => {
    res.json({
      initialized: userCount() > 0,
      authenticated: Boolean(req.session.username),
      username: req.session.username || null,
      csrf: req.session.username ? req.session.csrf : null,
      instanceName: getSetting('instance_name', 'NaviGater'),
      version,
    });
  });

  // One-time setup: only valid while no admin exists (rfp.md: /setup disappears afterwards).
  r.post('/setup', (req, res) => {
    if (userCount() > 0) {
      return res.status(403).json({ error: 'Setup already completed' });
    }
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || !USERNAME_RE.test(username)) {
      return res.status(400).json({ error: 'Username must be 3-32 chars (letters, digits, . _ -)' });
    }
    if (typeof password !== 'string' || password.length < MIN_PASSWORD) {
      return res.status(400).json({ error: `Password must be at least ${MIN_PASSWORD} characters` });
    }
    const hash = bcrypt.hashSync(password, 10);
    db.prepare('INSERT INTO users (username, password_hash, created_at) VALUES (?, ?, ?)')
      .run(username, hash, now());
    loginSession(req, res, username);
  });

  r.post('/login', (req, res) => {
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Missing credentials' });
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
    if (!user || !bcrypt.compareSync(password, user.password_hash)) {
      return res.status(401).json({ error: 'Invalid username or password' });
    }
    loginSession(req, res, username);
  });

  r.post('/logout', (req, res) => {
    req.session.destroy(() => {
      res.clearCookie('ng.sid');
      res.json({ ok: true });
    });
  });

  return r;
}

function loginSession(req, res, username) {
  req.session.username = username;
  req.session.csrf = require('node:crypto').randomBytes(24).toString('hex');
  req.session.save((err) => {
    if (err) return res.status(500).json({ error: 'Session error' });
    res.json({ ok: true, username });
  });
}

function requireAuth(req, res, next) {
  if (!req.session || !req.session.username) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  next();
}

// Double-submit CSRF: mutating /api/manage calls must echo the session token.
function csrfGuard(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD') return next();
  const token = req.headers['x-csrf-token'];
  if (!token || token !== req.session.csrf) {
    return res.status(403).json({ error: 'Invalid CSRF token' });
  }
  next();
}

module.exports = { authRouter, requireAuth, csrfGuard };