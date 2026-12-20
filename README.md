# NaviGater

[![npm version](https://img.shields.io/npm/v/navigater.svg)](https://www.npmjs.com/package/navigater)

Self-hosted gateway that exposes local HTTP services (Ollama, Open WebUI, Home Assistant, any HTTP service) at `/v1/{service-name}` behind API-key auth. See [`rfp.md`](rfp.md) for the full product spec and [`AGENTS.md`](AGENTS.md) for agent guidance.

## Install

Requires Node.js ≥ 22.13 (uses the built-in `node:sqlite`, no native modules).

```bash
npm install -g navigater
navigater                 # serves API + gateway + UI on http://localhost:8420
```

Start flags (flags win over env vars):

```bash
navigater --port 9090              # different port (or -p 9090)
navigater --host 0.0.0.0           # bind all interfaces — reachable from the network
navigater -p 9090 --host 0.0.0.0  # both
navigater --ui-port 3000           # split: web UI + admin API on 3000, main port becomes gateway-only
navigater --help
```

Defaults: port `8420` when installed via npm (`8080` when run from a repo checkout), host `127.0.0.1` (local only). Env equivalents: `PORT`, `NAVIGATER_DB`, `NAVIGATER_SECURE=1`.

By default one port serves everything (setup, admin API, gateway, UI). With `--ui-port` the two planes separate: the main port serves **only** `/v1/{service}` (anything else gets a 404), while the UI port serves the web UI, `/setup` and the admin `/api`. Point API-key consumers at the main port and browsers at the UI port.

Database location: installed runs store it in the user data dir (`%APPDATA%\navigater\navigater.db` on Windows, `~/navigater/navigater.db` elsewhere), so it survives package updates and never collides with a dev run. Repo-checkout runs use `data/navigater.db`. `NAVIGATER_DB` overrides both.

## Run as a service

Keep NaviGater running in the background — no terminal, starts at boot, restarts if it crashes:

```bash
# Linux (systemd; needs root to write the unit file)
sudo navigater service install --host 0.0.0.0 -p 8420
systemctl status navigater

# Windows (NSSM)
winget install NSSM.NSSM -e   # one-time
navigater service install --host 0.0.0.0 -p 8420
nssm status navigater
```

`install` takes the same flags the server does (`--host`, `-p/--port`, `--ui-port`) and bakes them into the service definition, so the service starts exactly as you specify. The service's database is pinned to the same default path the interactive CLI uses, so there is one database, not two. `navigater service uninstall` removes it; `navigater service status` shows its state.

Linux installs a systemd unit at `/etc/systemd/system/navigater.service` (runs as root — the unit is deliberately simple: `Restart=on-failure`, no hardening). Windows uses [NSSM](https://nssm.cc) as the service wrapper; NSSM is not bundled (single-artifact policy) and must be on your PATH.

Updating: on Windows, `npm install -g navigater` fails with `EBUSY` while the service runs the package — Windows locks a folder a running process has open. Stop it first, install, start it again:

```bat
nssm stop navigater
npm install -g navigater
nssm start navigater
```

On Linux, `sudo systemctl restart navigater` after the npm update.

## Quick start (from a repo checkout)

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

## Calling services through the gateway

Everything after `/v1/<service-name>` is forwarded to the service's target **as-is** — path, method, headers and body — so the target receives exactly the request you would have sent it directly. Two URL shapes, using an Ollama service named `ollama` (target `http://10.100.102.242:11434`):

- **Ollama-native:** `POST http://localhost:8080/v1/ollama/api/chat` — the target receives `/api/chat`.
- **OpenAI-compatible clients:** set the client's base URL to `http://localhost:8080/v1/ollama/v1`; the client's `/chat/completions` call then lands on the target's `/v1/chat/completions`.

Ollama serves `/api/chat` and `/v1/chat/completions`, but *not* `/chat/completions` at the root — a client pointed at `…/v1/ollama` expecting OpenAI-style paths gets the target's own 404. Target responses (including errors) pass through untouched by design.

## Layout

- `server/` — Express 5 API (CommonJS). SQLite via Node's built-in `node:sqlite` (no native deps). `db.js` schema, `auth.js` session/CSRF, `manage.js` admin API, `gateway.js` streaming proxy (`http-proxy-middleware`).
- `web/` — Vite + React SPA (plain CSS, no Tailwind yet). Dev server proxies `/api` and `/v1` to `:8080`.
- `tests/` — `mvp.js` end-to-end check; `fake-target.js` stub upstream.
- `mockup/` — static HTML UI mockups (design reference).
- `data/` — SQLite database for repo-checkout runs (gitignored). Installed runs use the user data dir instead; `NAVIGATER_DB` overrides both.

## Env vars

- `PORT` (default 8420 installed / 8080 from repo checkout), `NAVIGATER_DB` (default: user data dir when installed, `data/navigater.db` from repo checkout), `NAVIGATER_SECURE=1` for Secure cookies behind TLS.

## Known v1 limitations (by design / spec scope)

- Session store is in-memory: restarts log everyone out (session secret is persisted, cookies stay validly signed).
- `request_logs` grows unbounded; pruning is a v2 concern.
- Rate limiting, IP allowlists, audit logging are explicitly v2 per `rfp.md`.