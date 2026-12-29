'use strict';
// Gateway: /v1/{service-name} → transparent streaming reverse proxy with API-key auth.
const express = require('express');
const { createProxyMiddleware } = require('http-proxy-middleware');
const { db, now, hashKey } = require('./db');

function firstSegment(url) {
  const m = /^\/([^/?#]+)/.exec(url || '');
  return m ? decodeURIComponent(m[1]) : null;
}

function extractKey(req) {
  const auth = req.headers.authorization;
  if (auth && /^Bearer\s+\S+/i.test(auth)) {
    return auth.replace(/^Bearer\s+/i, '').trim();
  }
  const x = req.headers['x-api-key'];
  if (typeof x === 'string' && x.trim()) return x.trim();
  return null;
}

// Validation order is fixed by rfp.md:
// 1. service exists → 2. service enabled → 3. key exists → 4. key enabled → 5. not expired
function validate(req) {
  const name = firstSegment(req.url);
  if (!name) return { ok: false, reason: 'unknown service' };

  const service = db.prepare('SELECT * FROM services WHERE name = ?').get(name);
  if (!service) return { ok: false, reason: 'service not found' };
  if (!service.enabled) return { ok: false, reason: 'service disabled' };

  const plaintext = extractKey(req);
  if (!plaintext) return { ok: false, reason: 'missing API key' };

  const key = db.prepare('SELECT * FROM api_keys WHERE key_hash = ?').get(hashKey(plaintext));
  if (!key) return { ok: false, reason: 'invalid API key' };
  if (key.service_id !== service.id) return { ok: false, reason: 'API key does not belong to this service' };
  if (!key.enabled) return { ok: false, reason: 'API key disabled' };
  if (key.expires_at && key.expires_at <= now()) return { ok: false, reason: 'API key expired' };

  return { ok: true, service };
}

const logRequest = db.prepare(
  'INSERT INTO request_logs (service_id, method, path, status, ok, latency_ms, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
);

function createGateway() {
  // Mounted at app.use('/v1', ...): Express strips the mount prefix, so inside
  // the proxy req.url is "/<service>/rest/of/path". The pathRewrite below drops
  // the first segment, turning /v1/ollama/api/chat into <target>/api/chat.
  const proxy = createProxyMiddleware({
    // hpm v3 resolves dynamic targets via the `router` option (a function),
    // not via a function-form `target`.
    router: (req) => {
      const name = firstSegment(req.url);
      if (!name) return undefined;
      const svc = db.prepare('SELECT target_url FROM services WHERE name = ?').get(name);
      return svc ? svc.target_url : undefined;
    },
    pathRewrite: { '^/[^/]+': '' },
    changeOrigin: true,
    xfwd: false,
    on: {
      proxyRes(proxyRes, req) {
        const latency = Date.now() - (req._ngStart || Date.now());
        const status = proxyRes.statusCode;
        try {
          logRequest.run(req._ngServiceId ?? null, req.method, String(req.originalUrl).slice(0, 500), status, status < 400 ? 1 : 0, latency, now());
        } catch { /* logging must never break the proxy */ }
      },
      error(err, req, res) {
        const latency = Date.now() - (req._ngStart || Date.now());
        try {
          logRequest.run(req._ngServiceId ?? null, req.method, String(req.originalUrl).slice(0, 500), 502, 0, latency, now());
        } catch { /* ignore */ }
        if (res && !res.headersSent) {
          res.status(502).json({ error: 'Target unreachable' });
        } else if (res && res.end) {
          res.end();
        }
      },
    },
  });

  const router = express.Router();
  router.all('/', (req, res) => res.status(401).json({ error: 'unknown service' }));
  router.use((req, res, next) => {
    req._ngStart = Date.now();
    const result = validate(req);
    if (!result.ok) {
      // rfp.md: any validation failure is a 401 Unauthorized.
      return res.status(401).json({ error: 'Unauthorized', reason: result.reason });
    }
    // Capture the service id now: the proxy's pathRewrite drops the service-name
    // segment from req.url, so the log handlers cannot recover it from the URL later.
    req._ngServiceId = result.service.id;
    // Security: these headers authenticate the caller to THIS server, never to
    // the target. Forwarding them would leak the gateway API key — and the admin
    // session cookie when the caller is a browser on the admin origin (cookies
    // are not port-scoped in split mode) — to whatever service is configured.
    // Report: Aldi Pranata (2026-12).
    delete req.headers.authorization;
    delete req.headers['x-api-key'];
    delete req.headers.cookie;
    next();
  });
  router.use(proxy);
  return router;
}

module.exports = { createGateway };