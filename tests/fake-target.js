'use strict';
// Minimal fake upstream used by tests/mvp.js: echoes requests and streams chunks.
const http = require('node:http');

function startTarget(port) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${port}`);

    if (url.pathname === '/hello') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      // saw* flags let tests/mvp.js prove the gateway strips client auth headers
      // (authorization / x-api-key / cookie) before proxying.
      res.end(JSON.stringify({
        method: req.method,
        path: url.pathname,
        query: Object.fromEntries(url.searchParams),
        sawAuthorization: Boolean(req.headers.authorization),
        sawApiKey: Boolean(req.headers['x-api-key']),
        sawCookie: Boolean(req.headers.cookie),
      }));
      return;
    }

    if (url.pathname === '/post-echo') {
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = Buffer.concat(chunks);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ length: body.length, head: body.toString('utf8').slice(0, 200) }));
      });
      return;
    }

    if (url.pathname === '/slow-stream') {
      res.writeHead(200, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-cache' });
      let i = 0;
      const timer = setInterval(() => {
        res.write(`chunk-${i}\n`);
        i += 1;
        if (i >= 5) {
          clearInterval(timer);
          res.end();
        }
      }, 150);
      req.on('close', () => clearInterval(timer));
      return;
    }

    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end('not found');
  });

  return new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve(server));
  });
}

module.exports = { startTarget };

if (require.main === module) {
  const port = Number(process.argv[2] || 18081);
  startTarget(port).then(() => console.log(`fake target listening on http://127.0.0.1:${port}`));
}