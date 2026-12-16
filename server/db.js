'use strict';
// SQLite via the Node.js built-in driver (node:sqlite). No native deps.
const { DatabaseSync } = require('node:sqlite');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');

// "Installed" means this code runs from inside node_modules (npm i -g / npx).
// Installed runs keep their DB in the user data dir so it survives package
// updates/reinstalls and never collides with a repo-checkout dev run.
const isInstalled = __dirname.split(path.sep).includes('node_modules');
const defaultDbDir = isInstalled
  ? path.join(process.env.APPDATA || os.homedir(), 'navigater')
  : path.join(__dirname, '..', 'data');
const dbPath = process.env.NAVIGATER_DB || path.join(defaultDbDir, 'navigater.db');
fs.mkdirSync(path.dirname(dbPath), { recursive: true });

const db = new DatabaseSync(dbPath);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  username      TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS services (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  name        TEXT NOT NULL UNIQUE,
  target_url  TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  enabled     INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS api_keys (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  name       TEXT NOT NULL,
  key_hash   TEXT NOT NULL,
  enabled    INTEGER NOT NULL DEFAULT 1,
  expires_at TEXT,
  created_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_api_keys_hash ON api_keys(key_hash);

CREATE TABLE IF NOT EXISTS request_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id INTEGER,
  method     TEXT,
  path       TEXT,
  status     INTEGER,
  ok         INTEGER NOT NULL DEFAULT 0,
  latency_ms INTEGER,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT
);
`);

function now() {
  return new Date().toISOString();
}

function getSetting(key, fallback = null) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

function setSetting(key, value) {
  db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  ).run(key, String(value));
}

function userCount() {
  return db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
}

// API keys: plaintext only ever leaves the server once (at creation/rotation);
// the database stores a SHA-256 hash.
function hashKey(plaintext) {
  return crypto.createHash('sha256').update(plaintext).digest('hex');
}

function generateKey() {
  // ng-ak- + 16 hex chars, per rfp.md
  return 'ng-ak-' + crypto.randomBytes(8).toString('hex');
}

module.exports = { db, now, getSetting, setSetting, userCount, hashKey, generateKey, isInstalled };