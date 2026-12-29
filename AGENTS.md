# AGENTS.md — NaviGater

## GitHub workflow — HARD RULE

- **All GitHub interactions go through the `github` MCP server (devbot account) only.** Never `git push`, never direct API/HTTPS calls from the shell. **Exception (Eddy-approved 2026-12-20):** `gh` (logged in as eddyuk) is allowed for **Releases/tags only** — the MCP server has no release tooling. Use `gh release create <tag> --target <full-sha> --title ... --notes-file ...`; short SHAs are rejected with HTTP 422, always pass the full SHA. Releases exist for v1.0.8, v1.0.9, v1.0.10. **Second exception (Eddy-approved 2026-12-20):** `gh repo edit` for repo settings (About homepage/topics) — the MCP server has no settings tooling. Package **visibility** has no API at all (verified against the full Packages REST doc: list/get/delete/restore only) — it is UI-only; Eddy flips it by hand. **Third exception (Eddy-approved 2026-12-29):** PVR toggle via `gh api --method PUT repos/eddyuk/navigater/private-vulnerability-reporting` (PUT only — PATCH/POST are 404, GET works) — enabled 2026-12-29.
- `main` is protected (no direct push). Every change lands via branch → PR → merge, all through MCP: `create_branch`, `push_files`, `create_pull_request`, `merge_pull_request`.
- **`push_files` stores `content` verbatim as raw text — never base64.** `get_file_contents` also returns raw text. Verifying a push by comparing read-back to your own payload is a tautology; verify against a known SHA-256 of the intended content (PR #8 corruption lesson).
- Local git is for history, building and testing only. The remote is updated exclusively by MCP.
- Repo: `eddyuk/navigater` (public).

## Agent commands (Eddy → me)

- **"merged"** → I run: `git checkout main`, `git pull` (sync local main with origin), then delete the local work branch(es) used for that PR. Report the result in one line.

## Repo status

- Implemented MVP: npm workspaces monorepo (`server/` Express 5 + `web/` Vite React). Git repo on `main`; remote `origin` = github.com/eddyuk/navigater.
- Source of truth for requirements is still `rfp.md`.
- Verify any claim against `rfp.md`; it is the requirements doc, not suggestions.

## Commands

- `npm install` — installs both workspaces (root, from repo root).
- `npm run build` — builds `web/` (Vite) into `web/dist`; server serves it when present.
- `npm start` — runs the API + gateway + built UI on `:8080` (`node server/index.js`).
- `npm run test:mvp` — end-to-end check of the full MVP flow against a throwaway instance (temp DB, ports 18090/18091). Run after any gateway/auth change.
- `dev-start.bat` / `dev-stop.bat` — Windows convenience: start (install → build → serve → open browser) and stop (kills listeners on 8080/5173).
- Env: `PORT`, `NAVIGATER_DB`, `NAVIGATER_SECURE=1` (Secure cookies behind TLS).
- `navigater [--port <n>] [--host <addr>] [--ui-port <n>] [--help]` — the published CLI (`bin` → `server/index.js`, shebang). Flags win over env; default bind is `127.0.0.1` (use `--host 0.0.0.0` for network access). Default port: `8420` when running from node_modules (installed), `8080` from a repo checkout; same detection picks the DB default (`%APPDATA%\navigater` or `~/navigater` when installed, repo `data/` otherwise). `--ui-port` splits the planes: the main port becomes gateway-only (anything but `/v1` gets a 404), while the UI port serves the SPA + setup + admin `/api` (session cookies are not port-scoped). `navigater service install|uninstall|status` (`server/service.js`) registers the platform service: systemd on Linux (needs root), NSSM on Windows (NSSM must be on PATH, e.g. `winget install NSSM.NSSM`); start flags passed to install are baked into the service definition, and the service's `NAVIGATER_DB` is pinned to the same default path the interactive CLI uses. Root `package.json` is the publishable artifact (`files`: server/, web/dist/, README.md; `prepublishOnly` builds the UI).
- Publish flow: bump root version → merge to `main` → GitHub Actions (`.github/workflows/npm-publish.yml`) runs a CodeQL scan first, then a **zero-open-alerts gate** (publish job fails while any code-scanning alert is open — dismissed alerts carry a reason), then `npm ci` + `test:mvp` + `npm publish` via npm trusted publishing (OIDC — no NPM_TOKEN secret; the workflow upgrades the npm CLI in-place because trusted publishing needs ≥ 11.5.1 and Node 22 ships npm 10; `prepublishOnly` builds the UI). The bump-every-change rule is the dedupe guard: npm rejects a version that already exists. Manual `npm publish` (maintainer’s login) also works; `navigater` is claimed on npm. The same workflow also creates the matching GitHub release (tag `v<version>`, idempotent: skips when the tag exists) and publishes `@eddyuk/navigater` to GitHub Packages (npm.pkg.github.com) — GitHub forces the scope to equal the owner; the first publish creates the package private; flip it public once in package settings (UI-only — there is no API for visibility).
- **Version rule:** every change bumps the root `package.json` version (patch — last digit). Current: `1.0.21`.

## Architecture facts

- SQLite uses Node's built-in `node:sqlite` (DatabaseSync) — no native modules; schema auto-creates on boot in `server/db.js`.
- Gateway validation order (rfp.md-fixed) lives in `server/gateway.js::validate`; API keys are matched by SHA-256 hash, plaintext returned once at creation/rotation only.
- CSRF is double-submit: session holds a token, mutating `/api/manage` calls require the `X-CSRF-Token` header.
- Proxy path rewrite: `/v1/<service>/rest` → `<target>/rest` (first segment stripped) via `pathRewrite` in `server/gateway.js`.
- Frontend has no router library: `App.jsx` switches views on `/api/auth/status` (`initialized` → Setup, unauthenticated → Login, else admin shell).
- Gateway request logs live in `request_logs`; surfaced via `GET /api/manage/requests` and the UI "Requests" page (auto-refreshes). Auth 401s are intentionally not logged.
- `web/` uses plain CSS (`web/src/styles.css`), not Tailwind — deliberate to keep deps minimal.
- Security scanners (2026-12-29, issue #31): `.github/dependabot.yml` (npm + github-actions, weekly — config on the default branch also enables Dependabot alerts) and `.github/workflows/codeql.yml` (CodeQL javascript-typescript; push/PR to main + weekly cron). Code-scanning findings land under the repo's Security tab.

## Product in one line

Self-hosted, single-binary/container gateway that exposes local HTTP services at `/v1/{service-name}` behind API-key auth. Think "WordPress first-run setup" UX.

## Hard constraints (from rfp.md — do not violate)

- **v1 scope lock:** no OAuth, SAML, multi-user roles, org management, external IdPs. Rate limiting / IP allowlists / audit logging are explicitly *v2*.
- **Secrets:** bcrypt password hashes; API keys stored hashed only (never plaintext). Key format `ng-ak-<16 hex>`.
- **Proxy must stream.** Non-buffered response pass-through is critical for AI workloads (Ollama SSE). This is an MVP acceptance criterion.
- **Gateway auth accepts both** `Authorization: Bearer ng-ak-…` and `X-API-Key`. Validation order is fixed: service exists → service enabled → key exists → key enabled → not expired.
- **Routing split:** `/setup`, `/login`, `/manage/*` (admin only, `/setup` disappears once an admin exists) vs. `/v1/{service-name}` (proxied).
- Service names unique + URL-safe; targets must be valid HTTP/HTTPS URLs.
- SQLite tables: `users`, `services`, `api_keys`, `request_logs`, `settings`.

## Definition of done for v1

The 6-step MVP check at the end of `rfp.md`: install → create admin → add Ollama service → create API key → call Ollama through the gateway → streamed response arrives correctly.

## Planned stack (recommendations in rfp.md, not yet locked)

- Backend: Node.js, Express, `http-proxy-middleware`, `express-session`, bcrypt, SQLite
- Frontend: React, Vite, Tailwind
- Install targets: `npx navigater` and a Docker image on port 8080 with `/data` volume — keep packaging single-artifact, no external service dependencies.
