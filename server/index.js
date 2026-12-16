#!/usr/bin/env node
'use strict';
// NaviGater entrypoint: session, auth, management API, gateway proxy, static SPA.
const express = require('express');
const session = require('express-session');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { getSetting, setSetting, isInstalled } = require('./db');
const { authRouter, requireAuth, csrfGuard } = require('./auth');
const { manageRouter } = require('./manage');
const { createGateway } = require('./gateway');

// CLI flags win over env vars; env wins over defaults.
// Installed runs (inside node_modules) default to 8420; repo-checkout dev runs keep 8080.
const DEFAULT_PORT = isInstalled ? 8420 : 8080;

function usage() {
  console.log(`Usage: navigater [options]

Options:
  -p, --port <n>    port to listen on (default ${DEFAULT_PORT}, or env PORT)
      --host <addr>  bind address (default 127.0.0.1; use 0.0.0.0 to expose on the network)
      --ui-port <n>  serve the web UI on a separate port (proxies /api and /v1 to the main port)
  -h, --help         show this help

Env: PORT, NAVIGATER_DB, NAVIGATER_SECURE=1 (Secure cookies behind TLS)`);
}

function parseArgs(argv) {
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-p' || a === '--port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        console.error(`Invalid port: ${argv[i] === undefined ? '(missing)' : argv[i]}`);
        process.exit(1);
      }
      opts.port = n;
    } else if (a === '--ui-port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        console.error(`Invalid ui-port: ${argv[i] === undefined ? '(missing)' : argv[i]}`);
        process.exit(1);
      }
      opts.uiPort = n;
    } else if (a === '--host') {
      if (argv[i + 1] === undefined) { console.error('--host requires an address'); process.exit(1); }
      opts.host = argv[++i];
    } else if (a === '-h' || a === '--help') {
      usage();
      process.exit(0);
    } else {
      console.error(`Unknown option: ${a}`);
      usage();
      process.exit(1);
    }
  }
  return opts;
}

const args = parseArgs(process.argv.slice(2));
const app = express();
const PORT = args.port || Number(process.env.PORT) || DEFAULT_PORT;
const HOST = args.host || '127.0.0.1';

// Persist a session signing secret across restarts so cookies survive.
if (!getSetting('session_secret')) {
  setSetting('session_secret', crypto.randomBytes(32).toString('hex'));
}

app.disable('x-powered-by');

app.use(
  session({
    name: 'ng.sid',
    secret: getSetting('session_secret'),
    resave: false,
    saveUninitialized: false,
    cookie: {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NAVIGATER_SECURE === '1',
      path: '/',
    },
  })
);

// JSON bodies only for the API — gateway routes must stream raw bodies, never parse them.
app.use('/api', express.json({ limit: '1mb' }));

app.use('/api/auth', authRouter());
app.use('/api/manage', requireAuth, csrfGuard, manageRouter());

app.use('/v1', createGateway());

// Serve the built SPA (web/dist) when present, with history fallback.
const distDir = path.join(__dirname, '..', 'web', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir, { index: false, maxAge: '1h' }));
}

app.use((req, res, next) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return next();
  if (req.path.startsWith('/api') || req.path.startsWith('/v1')) return next();
  const indexFile = path.join(distDir, 'index.html');
  if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
  res.status(404).type('text/plain').send('NaviGater web UI not built. Run: npm run build');
});

app.listen(PORT, HOST, () => {
  console.log(`NaviGater listening on http://localhost:${PORT} (bound to ${HOST})`);
  console.log(`  setup:    http://localhost:${PORT}/setup`);
  console.log(`  gateway:  http://localhost:${PORT}/v1/{service-name}`);
  if (HOST === '0.0.0.0') console.log('  note:     bound to 0.0.0.0 — reachable from the network');
});

// Optional second port serving only the web UI: static SPA plus /api and /v1
// proxied to the main server. Session cookies are not port-scoped, so logins
// and CSRF carry over. The proxy is mounted at root and guarded by path so the
// full /api/... and /v1/... prefixes reach the main server untouched.
const UI_PORT = args.uiPort || 0;
if (UI_PORT && UI_PORT !== PORT) {
  const { createProxyMiddleware } = require('http-proxy-middleware');
  const uiApp = express();
  uiApp.disable('x-powered-by');
  const toMain = createProxyMiddleware({
    target: `http://127.0.0.1:${PORT}`,
    changeOrigin: true,
    xfwd: false,
  });
  uiApp.use((req, res, next) => {
    const p = req.url.split('?')[0];
    if (p.startsWith('/api') || p.startsWith('/v1')) return toMain(req, res, next);
    next();
  });
  if (fs.existsSync(distDir)) {
    uiApp.use(express.static(distDir, { index: false, maxAge: '1h' }));
  }
  uiApp.use((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(404).end();
    const indexFile = path.join(distDir, 'index.html');
    if (fs.existsSync(indexFile)) return res.sendFile(indexFile);
    res.status(404).type('text/plain').send('NaviGater web UI not built. Run: npm run build');
  });
  uiApp.listen(UI_PORT, HOST, () => {
    console.log(`  ui:       http://localhost:${UI_PORT} (web UI on its own port)`);
  });
}