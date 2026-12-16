# NaviGater - Product Specification v1

## Vision

NaviGater is a lightweight self-hosted gateway that allows users to securely expose local services through API-key protected endpoints.

The primary goal is simplicity:

1. Install in one command
2. Complete first-time setup
3. Add a service
4. Generate API keys
5. Access the service externally

The product should feel like WordPress' first-run setup experience combined with a lightweight API gateway.

---

# Core Principles

- Self-hosted
- Single binary/container
- No external dependencies
- Minimal configuration
- SQLite by default
- Easy installation
- API-key based access
- Generic (not AI specific)

Supported targets may include:

- Ollama
- Open WebUI
- Home Assistant
- Internal APIs
- Custom web services
- Any HTTP service

---

# Installation

## Option 1

```bash
npx navigater
```

## Option 2

```bash
docker run -d \
  -p 8080:8080 \
  -v navigater-data:/data \
  navigater/navigater
```

---

# Application Structure

The application contains three user-facing views:

## 1. Setup

Shown only when no admin account exists.

URL:

```text
/setup
```

Fields:

```text
Username
Password
Confirm Password
```

Actions:

```text
Create Administrator
```

Behavior:

- Creates initial administrator account
- Stores password hash
- Marks installation as initialized
- Redirects to login

After successful setup, `/setup` becomes unavailable.

---

## 2. Login

URL:

```text
/login
```

Fields:

```text
Username
Password
```

Behavior:

- Creates authenticated session
- Redirects to dashboard

---

## 3. Management

URL:

```text
/manage
```

Authenticated users only.

Sections:

```text
Dashboard
Services
API Keys
Settings
```

---

# Routing Model

## Management Endpoint

```text
/manage/*
```

Examples:

```text
/manage
/manage/services
/manage/keys
/manage/settings
```

Used exclusively for administration.

---

## Gateway Endpoint

```text
/v1/{service-name}
```

Examples:

```text
/v1/ollama
/v1/openwebui
/v1/myapi
```

Requests received on gateway routes are proxied to configured targets.

---

# Service Management

Users can register services.

Fields:

```text
Service Name
Target URL
Description
Enabled
```

Example:

```text
Name: ollama
Target: http://192.168.1.20:11434
```

Generated Gateway:

```text
https://example.com/v1/ollama
```

Rules:

- Service names must be unique
- Service names are URL-safe
- Targets must be valid HTTP/HTTPS URLs

---

# API Key Management

Keys belong to services.

Format:

```text
ng-ak-xxxxxxxxxxxxxxxxxxxxxxxx
```

Examples:

```text
ng-ak-f84c8f0d1ae94f58
ng-ak-a3d80bf1f33c4b28
```

Each key contains:

```text
ID
Name
Created Date
Enabled
Expiration Date (optional)
```

Examples:

```text
Production
Development
CI/CD
Mobile App
```

Operations:

```text
Create
Disable
Enable
Delete
Rotate
```

---

# Authentication

Gateway requests require:

```http
Authorization: Bearer ng-ak-xxxxxxxx
```

Alternative support:

```http
X-API-Key: ng-ak-xxxxxxxx
```

Validation order:

1. Service exists
2. Service enabled
3. API key exists
4. API key enabled
5. API key not expired

If validation fails:

```http
401 Unauthorized
```

---

# Proxy Behavior

NaviGater should function as a transparent reverse proxy.

Example:

Client:

```http
POST /v1/ollama/api/chat
```

Forwarded to:

```http
POST http://192.168.1.20:11434/api/chat
```

Forward:

- Method
- Headers
- Query parameters
- Request body

Return:

- Status code
- Headers
- Response body

Streaming responses must be supported.

This requirement is critical for AI workloads.

---

# Dashboard

Display:

```text
Registered Services
Active Keys
Requests Today
Failed Requests
```

Initial implementation can use simple counters.

---

# Settings

Initial settings:

```text
Instance Name
Public URL
Change Password
```

Future settings may be added later.

---

# Data Storage

Use SQLite.

Tables:

```text
users
services
api_keys
request_logs
settings
```

Passwords must use:

```text
bcrypt
```

Never store plaintext passwords.

Never store plaintext API keys.

Store only hashes.

---

# Security Requirements

Mandatory:

- BCrypt password hashing
- Secure session cookies
- CSRF protection
- API key hashing
- Input validation
- Request size limits

Do not implement:

- OAuth
- SAML
- Multi-user roles
- Organization management
- External identity providers

These are out of scope for v1.

---

# Future Versions

Potential v2 features:

- Rate limiting
- IP allowlists
- Key expiration policies
- Key usage statistics
- Multiple administrators
- Audit logging
- Service groups
- Webhooks
- OpenAPI import
- HTTPS certificate management

---

# Technology Recommendations

Backend:

```text
Node.js
Express
SQLite
```

Frontend:

```text
React
Vite
Tailwind
```

Proxy:

```text
http-proxy-middleware
```

Authentication:

```text
bcrypt
express-session
```

Database:

```text
SQLite
```

---

# MVP Success Criteria

A user can:

1. Install NaviGater
2. Create an admin account
3. Add an Ollama service
4. Create an API key
5. Call Ollama externally through NaviGater using the generated API key
6. Receive streamed responses correctly

If these six actions succeed, v1 is complete.