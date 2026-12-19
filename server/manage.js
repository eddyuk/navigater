'use strict';
// Management API for authenticated admins: services, API keys, stats, settings.
const express = require('express');
const bcrypt = require('bcryptjs');
const { db, now, getSetting, setSetting, hashKey, generateKey } = require('./db');

const SERVICE_NAME_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/i;

function validTarget(t) {
  try {
    const u = new URL(t);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function isUniqueViolation(err) {
  return err && /UNIQUE constraint failed/i.test(String(err.message));
}

function manageRouter() {
  const r = express.Router();

  // ---------- Dashboard stats ----------
  r.get('/stats', (req, res) => {
    const today = now().slice(0, 10);
    res.json({
      services: db.prepare('SELECT COUNT(*) AS c FROM services').get().c,
      activeKeys: db.prepare('SELECT COUNT(*) AS c FROM api_keys WHERE enabled = 1').get().c,
      requestsToday: db.prepare('SELECT COUNT(*) AS c FROM request_logs WHERE substr(created_at, 1, 10) = ?').get(today).c,
      failedToday: db.prepare('SELECT COUNT(*) AS c FROM request_logs WHERE substr(created_at, 1, 10) = ? AND ok = 0').get(today).c,
    });
  });

  // ---------- Services ----------
  r.get('/services', (req, res) => {
    const rows = db.prepare(`
      SELECT s.id, s.name, s.target_url, s.description, s.enabled, s.created_at,
             (SELECT COUNT(*) FROM api_keys k WHERE k.service_id = s.id) AS key_count
      FROM services s ORDER BY s.name
    `).all();
    res.json(rows.map((row) => ({ ...row, enabled: Boolean(row.enabled) })));
  });

  r.post('/services', (req, res) => {
    const { name, target_url: targetUrl, description = '', enabled = true } = req.body || {};
    if (typeof name !== 'string' || !SERVICE_NAME_RE.test(name)) {
      return res.status(400).json({ error: 'Service name must be URL-safe (letters, digits, . _ -), max 64 chars' });
    }
    if (typeof targetUrl !== 'string' || !validTarget(targetUrl)) {
      return res.status(400).json({ error: 'Target must be a valid http(s) URL' });
    }
    try {
      const info = db.prepare(
        'INSERT INTO services (name, target_url, description, enabled, created_at) VALUES (?, ?, ?, ?, ?)'
      ).run(name, targetUrl, String(description), enabled ? 1 : 0, now());
      res.status(201).json({ id: Number(info.lastInsertRowid) });
    } catch (err) {
      if (isUniqueViolation(err)) return res.status(409).json({ error: `Service "${name}" already exists` });
      throw err;
    }
  });

  r.put('/services/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Service not found' });

    const body = req.body || {};
    const name = body.name !== undefined ? body.name : existing.name;
    const targetUrl = body.target_url !== undefined ? body.target_url : existing.target_url;
    const description = body.description !== undefined ? String(body.description) : existing.description;
    const enabled = body.enabled !== undefined ? (body.enabled ? 1 : 0) : existing.enabled;

    if (typeof name !== 'string' || !SERVICE_NAME_RE.test(name)) {
      return res.status(400).json({ error: 'Service name must be URL-safe (letters, digits, . _ -), max 64 chars' });
    }
    if (typeof targetUrl !== 'string' || !validTarget(targetUrl)) {
      return res.status(400).json({ error: 'Target must be a valid http(s) URL' });
    }
    try {
      db.prepare('UPDATE services SET name = ?, target_url = ?, description = ?, enabled = ? WHERE id = ?')
        .run(name, targetUrl, description, enabled, id);
      res.json({ ok: true });
    } catch (err) {
      if (isUniqueViolation(err)) return res.status(409).json({ error: `Service "${name}" already exists` });
      throw err;
    }
  });

  r.delete('/services/:id', (req, res) => {
    const info = db.prepare('DELETE FROM services WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'Service not found' });
    res.json({ ok: true }); // api_keys cascade-deleted via FK
  });

  // ---------- API keys ----------
  r.get('/keys', (req, res) => {
    const rows = db.prepare(`
      SELECT k.id, k.name, k.service_id, s.name AS service_name, k.enabled, k.expires_at, k.created_at
      FROM api_keys k JOIN services s ON s.id = k.service_id
      ORDER BY s.name, k.name
    `).all();
    res.json(rows.map((row) => ({ ...row, enabled: Boolean(row.enabled) })));
  });

  r.post('/keys', (req, res) => {
    const { name, service_id: serviceId, expires_at: expiresAt } = req.body || {};
    if (typeof name !== 'string' || name.trim().length === 0 || name.length > 64) {
      return res.status(400).json({ error: 'Key name is required (max 64 chars)' });
    }
    const service = db.prepare('SELECT id FROM services WHERE id = ?').get(Number(serviceId));
    if (!service) return res.status(400).json({ error: 'Unknown service' });

    const expires = normalizeExpiry(expiresAt);
    if (expires === INVALID) return res.status(400).json({ error: 'expires_at is not a valid date' });
    const plaintext = generateKey();
    const info = db.prepare(
      'INSERT INTO api_keys (service_id, name, key_hash, enabled, expires_at, created_at) VALUES (?, ?, ?, 1, ?, ?)'
    ).run(service.id, name.trim(), hashKey(plaintext), expires, now());

    // The plaintext key is returned exactly once and never stored.
    res.status(201).json({
      id: Number(info.lastInsertRowid),
      name: name.trim(),
      key: plaintext,
      warning: 'Copy this key now — it is stored hashed and cannot be shown again.',
    });
  });

  r.post('/keys/:id/rotate', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Key not found' });
    const plaintext = generateKey();
    db.prepare('UPDATE api_keys SET key_hash = ? WHERE id = ?').run(hashKey(plaintext), id);
    res.json({
      id,
      key: plaintext,
      warning: 'Key rotated. Copy the new key now — the old one no longer works.',
    });
  });

  r.patch('/keys/:id', (req, res) => {
    const id = Number(req.params.id);
    const existing = db.prepare('SELECT * FROM api_keys WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Key not found' });
    const { enabled } = req.body || {};
    if (typeof enabled !== 'boolean') return res.status(400).json({ error: 'enabled must be a boolean' });
    db.prepare('UPDATE api_keys SET enabled = ? WHERE id = ?').run(enabled ? 1 : 0, id);
    res.json({ ok: true });
  });

  r.delete('/keys/:id', (req, res) => {
    const info = db.prepare('DELETE FROM api_keys WHERE id = ?').run(Number(req.params.id));
    if (info.changes === 0) return res.status(404).json({ error: 'Key not found' });
    res.json({ ok: true });
  });

  // ---------- Gateway request logs ----------
  r.get('/requests', (req, res) => {
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), 500);
    const rows = db.prepare(`
      SELECT l.id, l.service_id, s.name AS service_name, l.method, l.path, l.status, l.ok, l.latency_ms, l.created_at
      FROM request_logs l LEFT JOIN services s ON s.id = l.service_id
      ORDER BY l.id DESC LIMIT ?
    `).all(limit);
    res.json(rows.map((row) => ({ ...row, ok: Boolean(row.ok) })));
  });

  // Clear all gateway request logs (admin-only; CSRF-guarded by the mount).
  r.delete('/requests', (req, res) => {
    const info = db.prepare('DELETE FROM request_logs').run();
    res.json({ ok: true, deleted: info.changes });
  });

  // ---------- Settings ----------
  r.get('/settings', (req, res) => {
    res.json({
      instance_name: getSetting('instance_name', 'NaviGater'),
      public_url: getSetting('public_url', ''),
    });
  });

  r.put('/settings', (req, res) => {
    const { instance_name: instanceName, public_url: publicUrl } = req.body || {};
    if (instanceName !== undefined) {
      if (typeof instanceName !== 'string' || instanceName.trim().length === 0 || instanceName.length > 64) {
        return res.status(400).json({ error: 'Instance name must be 1-64 chars' });
      }
      setSetting('instance_name', instanceName.trim());
    }
    if (publicUrl !== undefined) {
      if (publicUrl !== '' && !validTarget(publicUrl)) {
        return res.status(400).json({ error: 'Public URL must be a valid http(s) URL' });
      }
      setSetting('public_url', String(publicUrl));
    }
    res.json({ ok: true });
  });

  r.post('/password', (req, res) => {
    const { current, next } = req.body || {};
    if (typeof current !== 'string' || typeof next !== 'string' || next.length < 8) {
      return res.status(400).json({ error: `New password must be at least 8 characters` });
    }
    const user = db.prepare('SELECT * FROM users WHERE username = ?').get(req.session.username);
    if (!user || !bcrypt.compareSync(current, user.password_hash)) {
      return res.status(403).json({ error: 'Current password is incorrect' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(bcrypt.hashSync(next, 10), user.id);
    res.json({ ok: true });
  });

  return r;
}

const INVALID = Symbol('invalid');

function normalizeExpiry(value) {
  if (value === undefined || value === null || value === '') return null;
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return INVALID;
  return d.toISOString();
}

module.exports = { manageRouter };