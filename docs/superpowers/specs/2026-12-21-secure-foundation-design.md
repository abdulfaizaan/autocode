# Secure Foundation — design spec

**Date:** 2026-12-21
**Sub-project:** #1 of 8 in the production-readiness remediation roadmap
**Status:** Design approved in chat; awaiting written-spec review before implementation planning
**Classification:** Architectural (changes auth interfaces, config, and middleware ordering)

## Context

The audit of commit `2b281fa` found four release-blocking issues that must be closed before any customer deployment:

1. A seeded owner with password `demo` is created on every fresh DB and the credential is displayed in the login UI (`autosite-api/db.js:32-40`, `autosite-api/.env.example:5`, `autowebsite-frontend/src/pages/Login.jsx:42`).
2. With `CORS_ORIGIN` unset, the API reflects any origin (`autosite-api/server.js:30,42`).
3. A 7-day bearer token is stored in browser `localStorage`, so any XSS yields full account takeover (`autosite-api/store.js:10`, `autowebsite-frontend/src/lib/api.js:1-15`).
4. A 401 clears the token but leaves the SPA rendering an authenticated dashboard with an "API offline" message (`autowebsite-frontend/src/lib/api.js:29`, `autowebsite-frontend/src/App.jsx:118,401-403`).

Additional related defects in the touched code: `ERRORS.INVALID_CREDENTIALS` is undefined, producing a 401 body with no `message` (`autosite-api/contracts.js:1-5`, `autosite-api/routes/auth.js:23-29`); the client-supplied `x-request-id` is echoed and logged without validation (`autosite-api/server.js:32-36`); no `trust proxy` is configured although a reverse proxy is required by the chosen topology; and no CSP/HSTS/Permissions-Policy are set.

## User decisions captured

- Deployment is for **real customers**; the full P0–P2 roadmap is in scope, delivered as eight sub-projects.
- This sub-project is **Secure foundation** and is the prerequisite for all others.
- Topology is **same origin**: one public domain serves the built SPA and proxies `/auth`, `/api`, `/generation-jobs`, `/sites`, `/pages`, `/published` to the API.
- Session approach is **A**: HttpOnly `SameSite=Strict` cookie + an `Origin` check on mutations; the `cors` dependency is removed.

## Goals / success criteria

- Production startup refuses to run with unsafe or missing config.
- No session secret is readable by JavaScript in the browser.
- A stale/expired session always returns the user to a login screen; no stale privileged UI.
- No cross-origin browser access to authenticated APIs; cross-site mutation blocked even if a cookie were somehow attached.
- Published HTML and API responses carry a strict CSP and baseline security headers.
- Existing automated checks pass, plus new tests for the behaviors above.

## Non-goals for this sub-project

Account lifecycle and RBAC (#2), transactional mutations / FK constraints / UUID IDs / migrations / backups (#3), durable generation worker and API pagination/validation hardening (#4), frontend hosting / docker-compose / TLS proxy / CI scans (#5), observability stack (#6), backend-backed Leads/Workflows and accessibility (#7), scale/Postgres/CDN (#8). Rate-limit *thresholds* remain unchanged; only `trust proxy` is corrected here because the reverse proxy is part of the chosen topology.

---

## Detailed design

### 1. Configuration — new `autosite-api/config.js`

A pure `loadConfig(env = process.env)` function returns a frozen config object and throws a descriptive `Error` listing every invalid or missing required value. The CLI entry calls `loadConfig()` before `createApp(config)` and before `listen()`, so a misconfigured production process never accepts traffic. `createApp(config = loadConfig())` accepts an injected config so tests can exercise production cookie flags and fail-fast behavior without spawning a child process.

| Variable | Dev/test default | Production rule |
|---|---|---|
| `NODE_ENV` | `development` | any; `production` enables hardening |
| `PORT` | `4000` | numeric, positive |
| `AUTOSITE_DB_PATH` | `./data/autosite.db` | any writable path |
| `PUBLIC_ORIGIN` | `http://localhost:5173` | **required**, must begin `https://`, no trailing slash/path |
| `AUTOSITE_OWNER_PASSWORD` | `demo` | **required**, length ≥ 16 and not `demo` |

`CORS_ORIGIN` and `AUTOSITE_DEMO_PASSWORD` are removed from `.env.example` and documentation. `loadConfig` is unit-testable without touching real env.

### 2. Seed — `autosite-api/db.js`

- Dev/test: behavior unchanged (seed `ws_1` / `owner@autosite.test` with `AUTOSITE_OWNER_PASSWORD` default `demo`).
- Production: seed the single owner only with the explicitly supplied strong password. If config validation passed, the seed is safe; if no strong password was supplied, startup already failed.
- Add a `ponytail:` comment naming the ceiling: one strong-password owner is a deliberate bridge until sub-project #2 introduces real provisioning; upgrade path is to remove the seed entirely.

### 3. Session and CSRF — `routes/auth.js`, `middleware/auth.js`

- `POST /auth/login`: on success, call `store.createSession(user)` exactly as today, then set cookie `autosite_session` with `{ httpOnly: true, secure: NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 7 days }`. Response body is `{ workspace, expiresAt }` — **no token field**.
- `requireAuth`: read the cookie from `req.headers.cookie` with a small local `cookieValue(req, name)` helper (split on `;`, split first `=`, `decodeURIComponent` guarded by try/catch). Pass the value to the unchanged `store.getSession`. Missing cookie → `401 UNAUTHORIZED`; unknown/expired → `401 INVALID_TOKEN`. No Bearer parsing remains.
- `POST /auth/logout`: delete the session if a cookie was supplied, clear the cookie, return `{ ok: true }` (idempotent logout is intentional).
- **Mutation origin check** in `server.js`: for `POST`, `PUT`, `PATCH`, `DELETE`, if `req.get("origin")` is present and not equal to `config.publicOrigin`, respond `403 { error: { code: "FORBIDDEN", message: "Origin not allowed" } }`. Missing `Origin` is allowed for non-browser clients and tests. `SameSite=Strict` is the primary CSRF defense; this is defense-in-depth only.
- Session storage is unchanged: 32-byte hex token, SHA-256 at rest, 7-day TTL, lazy expiry deletion. No schema change.

### 4. Middleware order and headers — `autosite-api/server.js`

Order: `app.set("trust proxy", 1)` → `app.disable("x-powered-by")` → global rate limit → request-ID/header middleware → mutation origin check → `express.json({ limit: "256kb" })` → routes → 404 → error handler.

- Remove `import cors` and `app.use(cors(...))`; remove `cors` from `package.json` and regenerate `package-lock.json`.
- Request ID: accept client `x-request-id` only if it matches a UUID pattern and is ≤64 chars; otherwise generate with `randomUUID()`. Keep echoing it in the response header and in the structured log line.
- Global headers on all API responses:
  - `x-content-type-options: nosniff`
  - `x-frame-options: DENY`
  - `referrer-policy: no-referrer`
  - `content-security-policy: default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'` (verified against `routes/pages.js:80-90`: the published HTML emits no scripts, styles, or images, so no source allowlist is needed)
  - `permissions-policy: camera=(), microphone=(), geolocation=(), payment=()`
  - `strict-transport-security: max-age=31536000; includeSubDomains` (production only)
- The CSP is safe for the API's JSON responses and for the published HTML emitted by `routes/pages.js:80-90` (no scripts, styles, or images). The SPA's own CSP is set by the reverse proxy in sub-project #5 and must allow the built Vite assets; this spec does not change `index.html`.
- `/health` and all business routes are unchanged.

### 5. Frontend — `autowebsite-frontend/src`

- `lib/api.js`: remove `TOKEN_KEY` and all `localStorage` access. Remove `authHeaders()`. Every `fetch` uses `credentials: "same-origin"` and never sets `Authorization`. Add `onUnauthorized(handler)` (module-level single handler) and call it on any non-login `401` before throwing. Remove `hasToken()`. `login()` POSTs credentials and returns `{ workspace, expiresAt }`; `logout()` POSTs then clears local state. Keep the existing `loginPromise` double-submit guard.
- `App.jsx`: replace the `api.hasToken()` conditional with an unconditional `api.me()` call on mount. Register `api.onUnauthorized(...)` once; the handler sets `authenticated=false`, clears dashboard/websites state, and surfaces a "session expired — please sign in again" message. This removes the stale-authenticated-UI path.
- `pages/Login.jsx`: render the seeded-credential hint only when `import.meta.env.DEV` is true.
- `contracts.js`: define `INVALID_CREDENTIALS` with a human-readable message so the 401 envelope has `message`.

### 6. Tests

- `autosite-api/test/api.test.js`: change the login helper to capture `set-cookie` and return a `cookie` string; authenticated requests send `Cookie` and, for mutations, `Origin: http://localhost:5173`. New cases:
  1. login response body has no `token` field;
  2. cookie attributes include `HttpOnly` and `SameSite=Strict` (and `Secure` when started with production config);
  3. request without cookie → 401;
  4. mutation with foreign `Origin` → 403, mutation with no `Origin` → allowed;
  5. invalid `x-request-id` is replaced by a UUID in the response header;
  6. `/published/:id` carries the CSP header;
  7. `loadConfig` fails on missing `PUBLIC_ORIGIN`, non-HTTPS production origin, short/default owner password.
- `autowebsite-frontend/test/api.test.js` (new, Node test runner + mocked `fetch`): no `localStorage` is read or written by `api`; a 401 invokes the registered unauthorized handler.
- Existing checks must still pass: `node scripts/self-check.js`, `npm run lint`, `npm run build`, `npm audit --omit=dev` in both packages.

### 7. Documentation

- `autosite-api/.env.example`: `NODE_ENV`, `PORT`, `AUTOSITE_DB_PATH`, `PUBLIC_ORIGIN`, `AUTOSITE_OWNER_PASSWORD` with safe dev values and a comment that production requires HTTPS origin and a strong password.
- Root `README.md`: new env table, same-origin deployment assumption, cookie auth and CSRF rationale, removal of the CORS variable, one-time re-login requirement for existing `localStorage` users.
- `autowebsite-frontend/README.md`: point to root README; note that the demo hint is dev-only.

---

## Data flow

1. **Login:** browser `POST /auth/login` `{email,password}` (no Authorization) → rate limit → uniform 401/400 on failure → on success `store.createSession` → `Set-Cookie: autosite_session=…; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=604800` → `{workspace, expiresAt}` → SPA sets `authenticated=true`.
2. **Authenticated request:** browser sends cookie automatically (same-origin fetch with `credentials: "same-origin"`) → `requireAuth` parses cookie → `store.getSession` → sets `req.workspaceId`/`req.userId` → route runs.
3. **Mutation:** same as above plus `Origin` check → mismatch returns 403 before business logic.
4. **Expired/invalid session:** `requireAuth` 401 → `api.request` invokes `onUnauthorized` → App clears auth state and shows Login. No stale dashboard.
5. **Logout:** `POST /auth/logout` → delete session + clear cookie → SPA clears state.

## Risks / trade-offs

- **One-time re-login:** existing `localStorage` tokens are ignored after deploy. Documented; no data migration.
- **`Secure` cookie requires HTTPS:** production config enforces `PUBLIC_ORIGIN=https://…`; the reverse proxy (sub-project #5) must terminate TLS. Until then, production cannot be exercised locally without an HTTPS tunnel.
- **Single strong-password owner remains** until #2. Accepted as a documented bridge, not a final SaaS identity model.
- **`SameSite=Strict` on external deep links:** the initial static HTML fetch omits the cookie, but the SPA's subsequent same-origin `/auth/me` fetch includes it; no login flicker in practice.
- **In-memory rate limits remain** multi-process-unsafe; `trust proxy` fixes IP identification but not horizontal scaling. Tracked in #4/#5.

## Verification plan

- Automated: `node scripts/self-check.js` (API 12+ tests, frontend tests, lint, build), `npm audit --omit=dev` both packages.
- Manual production-config smoke: start API with `NODE_ENV=production`, `PUBLIC_ORIGIN=https://app.example.test`, strong owner password; confirm cookie flags, CSP/HSTS headers, 403 on foreign Origin, and fail-fast with missing config.
- NOT VERIFIED in this spec: real browser behavior, screen readers, TLS terminator config, hosted deployment, load tests.

## Rollback

Revert the sub-project commits. No schema or data migration is involved; SQLite files remain compatible. The only user-visible rollback effect is that cookie-based sessions stop working and users re-login with the previous Bearer flow once the old code is restored.
