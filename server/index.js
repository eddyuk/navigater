#!/usr/bin/env node
'use strict';
// `navigater service …` is handled without booting the server (nothing below
// is loaded in that case).
if (process.argv[2] === 'service') {
  require('./service').run(process.argv.slice(3));
  // Top-level return (CommonJS modules are function-wrapped by Node): stops
  // the server boot below from running. Failures exit inside service.js.
  return;
}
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
      --ui-port <n>  serve the web UI + admin API on a separate port (main port becomes gateway-only)
  service <command>  manage the background service: install | uninstall | status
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
const PORT = args.port || Number(process.env.PORT) || DEFAULT_PORT;
const HOST = args.host || '127.0.0.1';
const UI_PORT = args.uiPort || 0;
// Split mode: --ui-port given and different from the main port. The main port
// becomes gateway-only (data plane); the UI port owns the admin plane (session,
// /api, setup, SPA). Without the flag both planes share the one port.
const SPLIT = UI_PORT !== 0 && UI_PORT !== PORT;

// Persist a session signing secret across restarts so cookies survive.
if (!getSetting('session_secret')) {
  setSetting('session_secret', crypto.randomBytes(32).toString('hex'));
}

const distDir = path.join(__dirname, '..', 'web', 'dist');

function sessionMiddleware() {
  return session({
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
  });
}

// Admin plane: session, JSON bodies, auth + management API, static SPA with
// history fallback. Mounted on the UI app in split mode, on the main app
// otherwise. Session cookies are not port-scoped, so the same cookie works
// against either listener.
function mountAdminPlane(app) {
  app.use(sessionMiddleware());

  // JSON bodies only for the API — gateway routes must stream raw bodies, never parse them.
  app.use('/api', express.json({ limit: '1mb' }));

  app.use('/api/auth', authRouter());
  app.use('/api/manage', requireAuth, csrfGuard, manageRouter());

  // Serve the built SPA (web/dist) when present, with history fallback.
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
}

const app = express();
app.disable('x-powered-by');

// Data plane: the gateway. In split mode this is the only thing the main port serves.
app.use('/v1', createGateway());

if (SPLIT) {
  // Main port is gateway-only: anything that is not /v1 gets a 404.
  app.use((req, res) => {
    res.status(404).type('text/plain').send(`NaviGater gateway port — admin UI lives on port ${UI_PORT}`);
  });
} else {
  mountAdminPlane(app);
}

app.listen(PORT, HOST, () => {
  if (SPLIT) {
    console.log(`NaviGater gateway listening on http://localhost:${PORT} (bound to ${HOST})`);
    console.log(`  gateway:  http://localhost:${PORT}/v1/{service-name}`);
  } else {
    console.log(`NaviGater listening on http://localhost:${PORT} (bound to ${HOST})`);
    console.log(`  setup:    http://localhost:${PORT}/setup`);
    console.log(`  gateway:  http://localhost:${PORT}/v1/{service-name}`);
  }
  if (HOST === '0.0.0.0') console.log('  note:     bound to 0.0.0.0 — reachable from the network');
});

if (SPLIT) {
  // Admin plane on its own port: web UI (setup/login/admin) + /api only.
  // No /v1 here — gateway traffic goes straight to the main port.
  const uiApp = express();
  uiApp.disable('x-powered-by');
  mountAdminPlane(uiApp);
  uiApp.listen(UI_PORT, HOST, () => {
    console.log(`  setup:    http://localhost:${UI_PORT}/setup`);
    console.log(`  ui:       http://localhost:${UI_PORT} (web UI + admin API)`);
  });
}