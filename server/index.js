'use strict';
// NaviGater entrypoint: session, auth, management API, gateway proxy, static SPA.
const express = require('express');
const session = require('express-session');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');
const { getSetting, setSetting } = require('./db');
const { authRouter, requireAuth, csrfGuard } = require('./auth');
const { manageRouter } = require('./manage');
const { createGateway } = require('./gateway');

const app = express();
const PORT = Number(process.env.PORT || 8080);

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

app.listen(PORT, () => {
  console.log(`NaviGater listening on http://localhost:${PORT}`);
  console.log(`  setup:    http://localhost:${PORT}/setup`);
  console.log(`  gateway:  http://localhost:${PORT}/v1/{service-name}`);
});