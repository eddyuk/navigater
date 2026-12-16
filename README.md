# NaviGater

Self-hosted gateway that exposes local HTTP services (Ollama, Open WebUI, Home Assistant, any HTTP service) at `/v1/{service-name}` behind API-key auth. See [`rfp.md`](rfp.md) for the full product spec and [`AGENTS.md`](AGENTS.md) for agent guidance.

## Quick start

```bat
dev-start.bat   :: installs deps, builds UI if needed, serves on http://localhost:8080, opens browser
dev-stop.bat    :: kills whatever listens on 8080/5173
```

Or manually:

```bash
npm install
npm run build        # builds web/ (Vite) into web/dist
npm start            # serves API + gateway + built UI on :8080
npm run test:mvp     # end-to-end check of the full rfp.md MVP flow
```

First visit to `http://localhost:8080` shows the one-time setup screen; create the admin, add a service, create a key, then call `http://localhost:8080/v1/<service>/...` with `Authorization: Bearer ng-ak-…` or `X-API-Key`.

## Layout

- `server/` — Express 5 API (CommonJS). SQLite via Node's built-in `node:sqlite` (no native deps). `db.js` schema, `auth.js` session/CSRF, `manage.js` admin API, `gateway.js` streaming proxy (`http-proxy-middleware`).
- `web/` — Vite + React SPA (plain CSS, no Tailwind yet). Dev server proxies `/api` and `/v1` to `:8080`.
- `tests/` — `mvp.js` end-to-end check; `fake-target.js` stub upstream.
- `mockup/` — static HTML UI mockups (design reference).
- `data/` — SQLite database (gitignored). Override with `NAVIGATER_DB`.

## Env vars

- `PORT` (default 8080), `NAVIGATER_DB` (default `data/navigater.db`), `NAVIGATER_SECURE=1` for Secure cookies behind TLS.

## Known v1 limitations (by design / spec scope)

- Session store is in-memory: restarts log everyone out (session secret is persisted, cookies stay validly signed).
- `request_logs` grows unbounded; pruning is a v2 concern.
- Rate limiting, IP allowlists, audit logging are explicitly v2 per `rfp.md`.