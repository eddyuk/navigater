# AGENTS.md — NaviGater

## Repo status

- Spec-only stage: the only source of truth is `rfp.md` (Product Specification v1). No git repo, no manifests, no code yet.
- When scaffolding begins: `git init` first, then commit. Remote is GitHub (not ADO) — no ADO workflow section yet.
- Verify any claim against `rfp.md`; it is the requirements doc, not suggestions.

## Product in one line

Self-hosted, single-binary/container gateway that exposes local HTTP services at `/g/{service-name}` behind API-key auth. Think "WordPress first-run setup" UX.

## Hard constraints (from rfp.md — do not violate)

- **v1 scope lock:** no OAuth, SAML, multi-user roles, org management, external IdPs. Rate limiting / IP allowlists / audit logging are explicitly *v2*.
- **Secrets:** bcrypt password hashes; API keys stored hashed only (never plaintext). Key format `ng-ak-<16 hex>`.
- **Proxy must stream.** Non-buffered response pass-through is critical for AI workloads (Ollama SSE). This is an MVP acceptance criterion.
- **Gateway auth accepts both** `Authorization: Bearer ng-ak-…` and `X-API-Key`. Validation order is fixed: service exists → service enabled → key exists → key enabled → key not expired.
- **Routing split:** `/setup`, `/login`, `/manage/*` (admin only, `/setup` disappears once an admin exists) vs. `/g/{service-name}` (proxied).
- Service names unique + URL-safe; targets must be valid HTTP/HTTPS URLs.
- SQLite tables: `users`, `services`, `api_keys`, `request_logs`, `settings`.

## Definition of done for v1

The 6-step MVP check at the end of `rfp.md`: install → create admin → add Ollama service → create API key → call Ollama through the gateway → streamed response arrives correctly.

## Planned stack (recommendations in rfp.md, not yet locked)

- Backend: Node.js, Express, `http-proxy-middleware`, `express-session`, bcrypt, SQLite
- Frontend: React, Vite, Tailwind
- Install targets: `npx navigater` and a Docker image on port 8080 with `/data` volume — keep packaging single-artifact, no external service dependencies.