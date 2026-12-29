'use strict';
// End-to-end MVP check: the six acceptance steps from rfp.md, run against a
// throwaway NaviGater instance (temp DB, own ports). Usage: npm run test:mvp
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const { startTarget } = require('./fake-target.js');

const PORT = 18090;
const TARGET_PORT = 18091;
const UI_PORT = 18092;
const BASE = `http://127.0.0.1:${PORT}`;
const UIBASE = `http://127.0.0.1:${UI_PORT}`;
const DB = path.join(__dirname, 'tmp-mvp.db');

let cookie = null;
let csrf = null;
const results = [];

function check(name, ok, detail) {
  results.push({ name, ok: Boolean(ok), detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? ` — ${detail}` : ''}`);
}

function collectCookies(res) {
  const set = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
  if (set.length) cookie = set.map((c) => c.split(';')[0]).join('; ');
}

async function call(method, url, body, extraHeaders = {}) {
  const headers = { ...extraHeaders };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (cookie) headers.Cookie = cookie;
  if (csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf;
  // Split mode (--ui-port): the admin API lives on the UI port, the gateway
  // stays on the main port. Route by prefix.
  const base = url.startsWith('/api') ? UIBASE : BASE;
  const res = await fetch(`${base}${url}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  collectCookies(res);
  let data = null;
  const ct = res.headers.get('content-type') || '';
  if (ct.includes('application/json')) data = await res.json();
  return { status: res.status, data };
}

async function waitForServer(timeoutMs = 20000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${UIBASE}/api/auth/status`);
      if (res.ok) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

(async () => {
  for (const f of [DB, `${DB}-wal`, `${DB}-shm`]) {
    if (fs.existsSync(f)) fs.rmSync(f);
  }

  const target = await startTarget(TARGET_PORT);
  const server = spawn(process.execPath, [path.join(__dirname, '..', 'server', 'index.js'), '--ui-port', String(UI_PORT)], {
    env: { ...process.env, PORT: String(PORT), NAVIGATER_DB: DB },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

  try {
    if (!(await waitForServer())) throw new Error('server did not start');

    // Step 1/2: first-run setup creates the admin.
    let r = await call('GET', '/api/auth/status');
    check('status reports uninitialized', r.status === 200 && r.data.initialized === false, JSON.stringify(r.data));

    // Split mode: the UI port serves the admin API itself; the main port does not.
    const uiStatus = await fetch(`${UIBASE}/api/auth/status`);
    const uiStatusData = uiStatus.headers.get('content-type')?.includes('application/json') ? await uiStatus.json() : null;
    check('UI port serves /api', uiStatus.status === 200 && uiStatusData && uiStatusData.initialized === false, `status=${uiStatus.status}`);

    const mainApi = await fetch(`${BASE}/api/auth/status`);
    check('main port rejects /api in split mode (404)', mainApi.status === 404, `status=${mainApi.status}`);

    r = await call('POST', '/api/auth/setup', { username: 'admin', password: 'correct-horse-battery' });
    check('setup creates admin', r.status === 200 && r.data.ok === true, JSON.stringify(r.data));

    r = await call('GET', '/api/auth/status');
    csrf = r.data.csrf;
    check('session authenticated after setup', r.data.authenticated === true && Boolean(csrf), JSON.stringify(r.data));

    r = await call('POST', '/api/auth/setup', { username: 'admin2', password: 'correct-horse-battery' });
    check('setup is closed after init (403)', r.status === 403, `status=${r.status}`);

    // CSRF guard
    const savedCsrf = csrf;
    csrf = null;
    r = await call('POST', '/api/manage/services', { name: 'ollama', target_url: 'http://x' });
    check('mutating API rejects missing CSRF', r.status === 403, `status=${r.status}`);
    csrf = savedCsrf;

    // Step 3: register the Ollama service.
    r = await call('POST', '/api/manage/services', {
      name: 'ollama',
      target_url: `http://127.0.0.1:${TARGET_PORT}`,
      description: 'MVP test service',
    });
    check('service created', r.status === 201 && r.data.id > 0, JSON.stringify(r.data));
    const serviceId = r.data.id;

    r = await call('POST', '/api/manage/services', { name: 'ollama', target_url: 'http://x' });
    check('duplicate service name rejected (409)', r.status === 409, `status=${r.status}`);

    r = await call('POST', '/api/manage/services', { name: 'bad name!', target_url: 'http://x' });
    check('invalid service name rejected (400)', r.status === 400, `status=${r.status}`);

    // Step 4: create an API key.
    r = await call('POST', '/api/manage/keys', { name: 'MVP', service_id: serviceId });
    check('key created with ng-ak format', r.status === 201 && /^ng-ak-[0-9a-f]{16}$/.test(r.data.key || ''), JSON.stringify(r.data));
    const key = r.data.key;

    // Step 5: call the service externally through the gateway.
    r = await call('GET', '/v1/ollama/hello?a=1', undefined, { Authorization: `Bearer ${key}` });
    check('gateway Bearer auth passes through', r.status === 200 && r.data && r.data.path === '/hello', JSON.stringify(r.data));

    // Security (report: Aldi Pranata, issue #29): the gateway must strip the
    // caller's auth headers before proxying — the target must NOT see the API
    // key or the admin session cookie (call() attaches the cookie automatically).
    r = await call('GET', '/v1/ollama/hello?a=1', undefined, { Authorization: `Bearer ${key}`, 'X-API-Key': key });
    check(
      'gateway strips authorization/x-api-key/cookie before proxying',
      r.status === 200 && r.data && r.data.sawAuthorization === false && r.data.sawApiKey === false && r.data.sawCookie === false,
      JSON.stringify(r.data)
    );

    // Split mode: the UI port does NOT carry gateway traffic — /v1 lives on the main port only.
    const uiGw = await fetch(`${UIBASE}/v1/ollama/hello?a=1`, { headers: { Authorization: `Bearer ${key}` } });
    check('UI port rejects /v1 in split mode (404)', uiGw.status === 404, `status=${uiGw.status}`);

    const badKey = 'ng-ak-0000000000000000';
    r = await call('GET', '/v1/ollama/hello', undefined, { Authorization: `Bearer ${badKey}` });
    check('invalid key → 401', r.status === 401, `status=${r.status}`);

    r = await call('GET', '/v1/ollama/hello', undefined, { 'X-API-Key': key });
    check('X-API-Key header accepted', r.status === 200, `status=${r.status}`);

    r = await call('GET', '/v1/nosuchservice/hello', undefined, { Authorization: `Bearer ${key}` });
    check('unknown service → 401', r.status === 401, `status=${r.status}`);

    // Body + query passthrough (POST)
    r = await call('POST', '/v1/ollama/post-echo', { hello: 'world', n: 42 }, { Authorization: `Bearer ${key}` });
    check('POST body forwarded intact', r.status === 200 && r.data && r.data.length > 0, JSON.stringify(r.data));

    // Step 6: streaming must arrive incrementally, not buffered to the end.
    const t0 = Date.now();
    const arrivalTimes = [];
    let streamed = '';
    const res = await fetch(`${BASE}/v1/ollama/slow-stream`, { headers: { Authorization: `Bearer ${key}` } });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      arrivalTimes.push(Date.now() - t0);
      streamed += decoder.decode(value, { stream: true });
    }
    const distinct = [...new Set(arrivalTimes)];
    check(
      'streamed response arrives incrementally',
      res.status === 200 && streamed.includes('chunk-0') && streamed.includes('chunk-4') && distinct.length >= 3,
      `status=${res.status} arrivals=${JSON.stringify(arrivalTimes)}`
    );

    // Expiration + disable are enforced (validation order).
    r = await call('POST', '/api/manage/keys', { name: 'expired', service_id: serviceId, expires_at: '2020-01-01' });
    check('expired key created', r.status === 201, JSON.stringify(r.data));
    const expiredKeyId = r.data && r.data.id;
    const expiredKey = r.data && r.data.key;
    r = await call('GET', '/v1/ollama/hello', undefined, { Authorization: `Bearer ${expiredKey}` });
    check('expired key → 401', r.status === 401, `status=${r.status}`);

    r = await call('PATCH', `/api/manage/keys/${expiredKeyId}`, { enabled: false });
    check('key disable works', r.status === 200, JSON.stringify(r.data));
    r = await call('GET', '/v1/ollama/hello', undefined, { Authorization: `Bearer ${key}` });
    check('enabled key still works after other key disabled', r.status === 200, `status=${r.status}`);

    r = await call('PUT', `/api/manage/services/${serviceId}`, { enabled: false });
    check('service disable works', r.status === 200, JSON.stringify(r.data));
    r = await call('GET', '/v1/ollama/hello', undefined, { Authorization: `Bearer ${key}` });
    check('disabled service → 401', r.status === 401, `status=${r.status}`);
    await call('PUT', `/api/manage/services/${serviceId}`, { enabled: true });

    // A genuinely proxied failure (target down) must surface as 502 and be logged.
    r = await call('POST', '/api/manage/services', { name: 'dead', target_url: 'http://127.0.0.1:1' });
    check('dead service created', r.status === 201, JSON.stringify(r.data));
    const deadId = r.data.id;
    r = await call('POST', '/api/manage/keys', { name: 'dead-key', service_id: deadId });
    check('dead-service key created', r.status === 201, JSON.stringify(r.data));
    r = await call('GET', '/v1/dead/hello', undefined, { Authorization: `Bearer ${r.data.key}` });
    check('dead target → 502', r.status === 502, `status=${r.status}`);

    // Dashboard stats reflect activity, including the failed proxy attempt.
    r = await call('GET', '/api/manage/stats');
    check(
      'stats count services/keys/requests/failures',
      r.status === 200 && r.data.services === 2 && r.data.requestsToday >= 5 && r.data.failedToday >= 1,
      JSON.stringify(r.data)
    );
    await call('DELETE', `/api/manage/services/${deadId}`);

    // Request log endpoint exposes individual gateway requests.
    r = await call('GET', '/api/manage/requests?limit=5');
    check(
      'request log endpoint lists gateway requests',
      r.status === 200 && Array.isArray(r.data) && r.data.length >= 1 && r.data.some((x) => x.ok === false),
      JSON.stringify(r.data)
    );

    // Clearing request logs empties the table (admin-only + CSRF covered above).
    r = await call('DELETE', '/api/manage/requests');
    check('request logs cleared', r.status === 200 && r.data && r.data.ok === true && r.data.deleted >= 1, JSON.stringify(r.data));
    r = await call('GET', '/api/manage/requests?limit=5');
    check('request logs empty after clear', r.status === 200 && Array.isArray(r.data) && r.data.length === 0, JSON.stringify(r.data));

    // Settings + password change.
    r = await call('PUT', '/api/manage/settings', { instance_name: 'TestGate', public_url: 'https://example.com' });
    check('settings saved', r.status === 200, JSON.stringify(r.data));
    r = await call('GET', '/api/auth/status');
    check('instance name visible in status', r.data.instanceName === 'TestGate', JSON.stringify(r.data));

    r = await call('POST', '/api/manage/password', { current: 'wrong-password', next: 'newsecret123' });
    check('password change rejects wrong current', r.status === 403, `status=${r.status}`);
    r = await call('POST', '/api/manage/password', { current: 'correct-horse-battery', next: 'newsecret123' });
    check('password change works', r.status === 200, JSON.stringify(r.data));

    r = await call('POST', '/api/auth/login', { username: 'admin', password: 'newsecret123' });
    check('login with new password works', r.status === 200, JSON.stringify(r.data));
    r = await call('GET', '/api/auth/status');
    csrf = r.data.csrf;

    r = await call('POST', '/api/auth/logout');
    check('logout works', r.status === 200, JSON.stringify(r.data));
    r = await call('GET', '/api/manage/stats');
    check('manage API locked after logout', r.status === 401, `status=${r.status}`);
  } catch (err) {
    check('unexpected error', false, err.message);
  } finally {
    server.kill();
    target.close();
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
})();