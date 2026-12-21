# Secure Foundation Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the app's seeded demo credential, permissive CORS, `localStorage` bearer token, and stale-session UX with validated production config, an HttpOnly `SameSite=Strict` cookie session, strict headers, and fail-closed 401 handling.

**Architecture:** A single same-origin deployment serves the built React SPA and proxies API paths to an Express 5 API. Auth becomes cookie-based: login sets an opaque session cookie over the existing SQLite-backed token store; `requireAuth` reads it from `req.headers.cookie`; a mutation `Origin` check adds CSRF defense-in-depth and the `cors` dependency is removed. Config is validated once at startup and injected into `createApp()` so tests can exercise production behavior.

**Tech Stack:** Node 24 (`node:sqlite`), Express 5, React 19, Vite 8, Node test runner, npm scripts.

**Spec:** `docs/superpowers/specs/2026-12-21-secure-foundation-design.md` — read it before starting.

## Global Constraints

- Node ≥24 required (`node:sqlite`); verified locally on v24.19.0.
- No new dependencies. `cors` is removed from `autosite-api/package.json` and `package-lock.json`.
- Cookie name is exactly `autosite_session`; `HttpOnly`, `SameSite=Strict`, `Path=/`, `Max-Age` = 7 days = `604800000` ms; `Secure` only when `NODE_ENV=production`.
- Env variable names exactly: `NODE_ENV`, `PORT`, `AUTOSITE_DB_PATH`, `PUBLIC_ORIGIN`, `AUTOSITE_OWNER_PASSWORD`. `CORS_ORIGIN` and `AUTOSITE_DEMO_PASSWORD` are deleted.
- Production requires `PUBLIC_ORIGIN` to be an `https://` origin and `AUTOSITE_OWNER_PASSWORD` length ≥16 and not `demo`; otherwise startup throws before listening.
- Every error response uses `{ error: { code, message } }`; every code referenced in this plan is defined in `contracts.js`.
- Same-origin only: the frontend never sends `Authorization` and never touches `localStorage`; every fetch uses `credentials: "same-origin"`.
- Rate-limit thresholds stay at 600/min global and 20/min login; only `trust proxy` changes.
- Run `node scripts/self-check.js` at the end of Tasks 3, 4, 5, and 6.

## Review Focus

These are the inputs and failure modes the spec implies but ordinary happy-path tests miss. Each has a pinned test in the owning task.

1. **Idle session expiry followed by a mutation** — a reasonable user expects to be sent to login, not shown a stale dashboard or "API offline" (`api.js:29`, `App.jsx:118`). Test: Task 5 frontend 401-handler test + Task 3 cookie-less 401 test.
2. **Cross-site form POST carrying a cookie** — a reasonable system must reject it before business logic runs. Test: Task 4 foreign-`Origin` 403 test.
3. **Production start with missing HTTPS origin or weak/default password** — a reasonable operator expects a clear startup failure, not a silently insecure server. Test: Task 1 `loadConfig` cases.
4. **Attacker-controlled `x-request-id`** — a reasonable system must not echo unbounded or header-injection-shaped values into logs/responses. Test: Task 4 invalid-ID test.
5. **Malformed login body and unknown email** — a reasonable client expects the same documented error envelope, not a body with no `message`. Test: Task 3 validation and unknown-email tests.

---

### Task 1: Config module and startup validation

**Files:**
- Create: `autosite-api/config.js`
- Create: `autosite-api/test/config.test.js`

**Interfaces:**
- Consumes: nothing.
- Produces: `loadConfig(env = process.env) -> frozen { nodeEnv, isProduction, port, dbPath, publicOrigin, ownerPassword, secureCookies, sessionMaxAgeMs }`, throwing `Error` with `Invalid configuration:` prefix; singleton `config` used by later tasks.

- [ ] **Step 1: Write the failing test**

```js
// autosite-api/test/config.test.js
import { test } from "node:test";
import assert from "node:assert/strict";
import { loadConfig } from "../config.js";

const prodEnv = (overrides = {}) => ({
  NODE_ENV: "production",
  PUBLIC_ORIGIN: "https://app.example.test",
  AUTOSITE_OWNER_PASSWORD: "a-strong-password-1234",
  ...overrides,
});

test("dev config uses safe localhost defaults", () => {
  const config = loadConfig({ NODE_ENV: "test" });
  assert.equal(config.isProduction, false);
  assert.equal(config.secureCookies, false);
  assert.equal(config.publicOrigin, "http://localhost:5173");
  assert.equal(config.ownerPassword, "demo");
  assert.equal(config.sessionMaxAgeMs, 604800000);
});

test("production config rejects missing origin, http origin, and weak password", () => {
  assert.throws(() => loadConfig(prodEnv({ PUBLIC_ORIGIN: undefined })), /PUBLIC_ORIGIN is required/);
  assert.throws(() => loadConfig(prodEnv({ PUBLIC_ORIGIN: "http://app.example.test" })), /must be an https origin/);
  assert.throws(() => loadConfig(prodEnv({ AUTOSITE_OWNER_PASSWORD: "demo" })), /at least 16 characters/);
  assert.throws(() => loadConfig(prodEnv({ PORT: "0" })), /PORT must be a positive integer/);
});

test("valid production config enables secure cookies", () => {
  const config = loadConfig(prodEnv());
  assert.equal(config.isProduction, true);
  assert.equal(config.secureCookies, true);
  assert.equal(config.publicOrigin, "https://app.example.test");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run in `autosite-api`: `npm test`
Expected: FAIL with `ERR_MODULE_NOT_FOUND` for `../config.js`.

- [ ] **Step 3: Write the minimal implementation**

```js
// autosite-api/config.js
import path from "node:path";
import { fileURLToPath } from "node:url";

const defaultDbPath = path.join(path.dirname(fileURLToPath(import.meta.url)), "data", "autosite.db");

export function loadConfig(env = process.env) {
  const nodeEnv = env.NODE_ENV || "development";
  const isProduction = nodeEnv === "production";
  const errors = [];

  const port = Number(env.PORT || "4000");
  if (!Number.isInteger(port) || port <= 0) errors.push("PORT must be a positive integer");

  const publicOrigin = env.PUBLIC_ORIGIN || "http://localhost:5173";
  if (isProduction) {
    if (!env.PUBLIC_ORIGIN) errors.push("PUBLIC_ORIGIN is required in production");
    else if (!/^https:\/\/[^\s/]+$/.test(publicOrigin)) errors.push("PUBLIC_ORIGIN must be an https origin without path in production");
  }

  const ownerPassword = env.AUTOSITE_OWNER_PASSWORD || "demo";
  if (isProduction) {
    if (!env.AUTOSITE_OWNER_PASSWORD) errors.push("AUTOSITE_OWNER_PASSWORD is required in production");
    else if (ownerPassword.length < 16 || ownerPassword === "demo") errors.push("AUTOSITE_OWNER_PASSWORD must be at least 16 characters and not 'demo'");
  }

  if (errors.length) throw new Error(`Invalid configuration:\n- ${errors.join("\n- ")}`);

  return Object.freeze({
    nodeEnv,
    isProduction,
    port,
    dbPath: env.AUTOSITE_DB_PATH || defaultDbPath,
    publicOrigin,
    ownerPassword,
    secureCookies: isProduction,
    sessionMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
  });
}

export const config = loadConfig();
```

- [ ] **Step 4: Run the test to verify it passes**

Run in `autosite-api`: `npm test`
Expected: 15 tests pass (12 existing + 3 new).

- [ ] **Step 5: Commit**

```bash
git add autosite-api/config.js autosite-api/test/config.test.js
git commit -m "feat(api): validate production config at startup"
```

---

### Task 2: Config-driven seed and complete error contract

**Files:**
- Modify: `autosite-api/db.js:9,35,39,78`
- Modify: `autosite-api/contracts.js:1-6`
- Modify: `autosite-api/test/api.test.js:32`

**Interfaces:**
- Consumes: `config` from Task 1 (`config.dbPath`, `config.ownerPassword`).
- Produces: seeded owner password comes from config; error codes `INVALID_CREDENTIALS`, `FORBIDDEN`, `RATE_LIMITED` exist and messages changed to `Session required` / `Invalid session`. Later tasks and tests import these constants.

- [ ] **Step 1: Write the failing test**

Add to `autosite-api/test/api.test.js`, replacing the old missing-token assertion at line 32:

```js
  assert.deepEqual(await res.json(), { error: { code: "UNAUTHORIZED", message: "Session required" } });
```

Add a new test after it:

```js
test("error contract defines every code this suite asserts", async () => {
  const { ERRORS } = await import("../contracts.js");
  assert.equal(ERRORS.INVALID_CREDENTIALS, "Invalid email or password");
  assert.equal(ERRORS.FORBIDDEN, "Origin not allowed");
  assert.equal(ERRORS.RATE_LIMITED, "Too many requests");
  assert.equal(ERRORS.INTERNAL, "Internal server error");
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run in `autosite-api`: `npm test`
Expected: FAIL on the `Session required` assertion and on undefined `ERRORS.INVALID_CREDENTIALS`.

- [ ] **Step 3: Write the minimal implementation**

In `autosite-api/db.js`:

```js
import { config } from "./config.js";
```

Replace `let dbPath = process.env.AUTOSITE_DB_PATH || defaultPath;` with:

```js
// ponytail: single strong-password owner is a bridge until sub-project #2 adds real provisioning; remove the seed then.
let dbPath = config.dbPath;
```

Replace all three occurrences of `process.env.AUTOSITE_DEMO_PASSWORD || "demo"` (lines 35, 39, 78) with `config.ownerPassword`. Keep `defaultPath` and `openDb(pathname = dbPath)` unchanged.

In `autosite-api/contracts.js`, replace lines 1-6 with:

```js
export const ERRORS = {
  UNAUTHORIZED: "Session required",
  INVALID_TOKEN: "Invalid session",
  VALIDATION: "Request validation failed",
  INVALID_CREDENTIALS: "Invalid email or password",
  FORBIDDEN: "Origin not allowed",
  RATE_LIMITED: "Too many requests",
  INTERNAL: "Internal server error",
  NOT_FOUND: "Resource not found",
};
```

- [ ] **Step 4: Run the test to verify it passes**

Run in `autosite-api`: `npm test`
Expected: 16 tests pass.

- [ ] **Step 5: Commit**

```bash
git add autosite-api/db.js autosite-api/contracts.js autosite-api/test/api.test.js
git commit -m "feat(api): drive seed from config and complete error contract"
```

---

### Task 3: Cookie-based authentication backend

**Files:**
- Modify: `autosite-api/middleware/auth.js`
- Modify: `autosite-api/routes/auth.js`
- Modify: `autosite-api/test/api.test.js:19-23,36-44,64-70,148-152`

**Interfaces:**
- Consumes: `config`, `ERRORS`, `errorResponse`, `store`.
- Produces: `cookieValue(req, name) -> string` exported from `middleware/auth.js`; `requireAuth` now sets `req.sessionToken`; `POST /auth/login` sets `autosite_session` and returns `{ workspace, expiresAt }` with no `token`.

- [ ] **Step 1: Write the failing test**

Replace the login helper in `autosite-api/test/api.test.js` (lines 19-23):

```js
async function login(origin, creds = { email: "owner@autosite.test", password: "demo" }) {
  const res = await fetch(`${origin}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173" },
    body: JSON.stringify(creds),
  });
  const body = await res.json();
  const setCookie = res.headers.get("set-cookie") || "";
  const cookie = setCookie.split(";")[0];
  return { status: res.status, body, setCookie, cookie, headers: { "content-type": "application/json", cookie, origin: "http://localhost:5173" } };
}
```

Replace the token test at lines 36-44:

```js
test("login sets a session cookie and returns workspace", async () => {
  const { server, origin } = listen(createApp());
  const { status, body, setCookie, cookie } = await login(origin);
  assert.equal(status, 200);
  assert.equal(body.token, undefined);
  assert.equal(body.workspace.id, "ws_1");
  assert.match(cookie, /^autosite_session=/);
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /SameSite=Strict/);
  server.close();
});
```

Replace line 67 (logout request) with:

```js
  const out = await fetch(`${origin}/auth/logout`, { method: "POST", headers: { cookie: body.cookie, origin: "http://localhost:5173" } });
```

Replace lines 148-152 (invalid token test) with:

```js
test("invalid session cookie is rejected", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/api/dashboard/summary`, { headers: { cookie: "autosite_session=wrong-token" } });
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: { code: "INVALID_TOKEN", message: "Invalid session" } });
  server.close();
});
```

Append these two tests (Review Focus #5):

```js
test("malformed login body returns validation error", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://localhost:5173" },
    body: JSON.stringify({ email: 42 }),
  });
  assert.equal(res.status, 400);
  assert.deepEqual(await res.json(), { error: { code: "VALIDATION", message: "Request validation failed" } });
  server.close();
});

test("unknown email returns the same 401 envelope", async () => {
  const { server, origin } = listen(createApp());
  const { status, body } = await login(origin, { email: "nobody@example.test", password: "demo" });
  assert.equal(status, 401);
  assert.deepEqual(body, { error: { code: "INVALID_CREDENTIALS", message: "Invalid email or password" } });
  server.close();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run in `autosite-api`: `npm test`
Expected: FAIL — login body still has `token`, no `Set-Cookie`, and malformed/unknown-email assertions mismatch.

- [ ] **Step 3: Write the minimal implementation**

Replace `autosite-api/middleware/auth.js` with:

```js
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";

export function cookieValue(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key === name) {
      const value = rest.join("=");
      try { return decodeURIComponent(value); } catch { return value; }
    }
  }
  return "";
}

export function requireAuth(req, res, next) {
  const token = cookieValue(req, "autosite_session");
  if (!token) return res.status(401).json(errorResponse("UNAUTHORIZED", ERRORS.UNAUTHORIZED));
  const session = store.getSession(token);
  if (!session) return res.status(401).json(errorResponse("INVALID_TOKEN", ERRORS.INVALID_TOKEN));
  req.workspaceId = session.workspaceId;
  req.userId = session.userId;
  req.sessionToken = token;
  next();
}
```

Replace `autosite-api/routes/auth.js` with:

```js
import { Router } from "express";
import { ERRORS, errorResponse } from "../contracts.js";
import { store } from "../store.js";
import { requireAuth, cookieValue } from "../middleware/auth.js";
import { config } from "../config.js";

export const authRouter = Router();
const COOKIE = "autosite_session";
function cookieOptions(req) {
  const appConfig = req.app.locals.appConfig || config;
  return { httpOnly: true, secure: appConfig.secureCookies, sameSite: "strict", path: "/" };
}

// ponytail: in-memory per-IP login limiter for single-node MVP; replace with shared store when scaled horizontally.
const attempts = new Map();
function rateLimit(req, res, next) {
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = attempts.get(key) || { count: 0, reset: now + 60_000 };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + 60_000; }
  entry.count += 1;
  attempts.set(key, entry);
  if (entry.count > 20) return res.status(429).json(errorResponse("RATE_LIMITED", ERRORS.RATE_LIMITED));
  next();
}

authRouter.post("/login", rateLimit, (req, res) => {
  const { email, password } = req.body || {};
  if (typeof email !== "string" || typeof password !== "string") {
    return res.status(400).json(errorResponse("VALIDATION", ERRORS.VALIDATION));
  }
  const user = store.verifyLogin(email, password);
  if (!user) {
    return res.status(401).json(errorResponse("INVALID_CREDENTIALS", ERRORS.INVALID_CREDENTIALS));
  }
  const session = store.createSession(user);
  const workspace = store.getWorkspace(user.workspaceId);
  res.cookie(COOKIE, session.token, { ...cookieOptions(req), maxAge: config.sessionMaxAgeMs });
  return res.json({ workspace, expiresAt: session.expiresAt });
});

authRouter.get("/me", requireAuth, (req, res) => {
  res.json({ userId: req.userId, workspaceId: req.workspaceId });
});

authRouter.post("/logout", (req, res) => {
  const token = cookieValue(req, COOKIE);
  if (token) store.deleteSession(token);
  res.clearCookie(COOKIE, cookieOptions(req));
  res.json({ ok: true });
});
```

- [ ] **Step 4: Run the tests to verify they pass**

Run in `autosite-api`: `npm test`
Expected: 18 tests pass.

- [ ] **Step 5: Commit**

```bash
git add autosite-api/middleware/auth.js autosite-api/routes/auth.js autosite-api/test/api.test.js
git commit -m "feat(api): switch authentication to HttpOnly session cookies"
```

---

### Task 4: Server hardening and dependency removal

**Files:**
- Modify: `autosite-api/server.js`
- Modify: `autosite-api/package.json`, `autosite-api/package-lock.json`
- Modify: `autosite-api/test/api.test.js`

**Interfaces:**
- Consumes: `config`, `ERRORS`, `errorResponse`, all routers from earlier code.
- Produces: `createApp(appConfig = config)` accepting an injected config; global headers; mutation `Origin` enforcement; regenerated invalid request IDs.

- [ ] **Step 1: Write the failing test**

Append to `autosite-api/test/api.test.js` (import `loadConfig` at the top alongside the other dynamic imports):

```js
const { loadConfig } = await import("../config.js");
```

```js
test("foreign Origin is rejected on mutations", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/generation-jobs`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "http://evil.example" },
    body: JSON.stringify({ prompt: "x" }),
  });
  assert.equal(res.status, 403);
  assert.deepEqual(await res.json(), { error: { code: "FORBIDDEN", message: "Origin not allowed" } });
  server.close();
});

test("invalid request id is regenerated", async () => {
  const { server, origin } = listen(createApp());
  const res = await fetch(`${origin}/health`, { headers: { "x-request-id": "not-a-uuid" } });
  assert.match(res.headers.get("x-request-id"), /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
  server.close();
});

test("production config sets HSTS, CSP and Secure cookie", async () => {
  const prod = loadConfig({ NODE_ENV: "production", PUBLIC_ORIGIN: "https://app.example.test", AUTOSITE_OWNER_PASSWORD: "a-strong-password-1234" });
  const { server, origin } = listen(createApp(prod));
  const health = await fetch(`${origin}/health`);
  assert.equal(health.headers.get("strict-transport-security"), "max-age=31536000; includeSubDomains");
  assert.equal(health.headers.get("content-security-policy"), "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  // DB was seeded in dev mode, so the dev password is still the stored credential.
  const loginRes = await fetch(`${origin}/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://app.example.test" },
    body: JSON.stringify({ email: "owner@autosite.test", password: "demo" }),
  });
  assert.match(loginRes.headers.get("set-cookie"), /Secure/);
  server.close();
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run in `autosite-api`: `npm test`
Expected: FAIL — 403 not returned, request id echoed, no HSTS/CSP, cookie not Secure.

- [ ] **Step 3: Write the minimal implementation**

Replace `autosite-api/server.js` with:

```js
import express from "express";
import { randomUUID } from "node:crypto";
import { pathToFileURL } from "node:url";
import { authRouter } from "./routes/auth.js";
import { requireAuth } from "./middleware/auth.js";
import { generationRouter } from "./routes/generation.js";
import { pagesRouter, pageVersionsRouter, publishedRouter } from "./routes/pages.js";
import { dashboardRouter, sitesRouter } from "./routes/dashboard.js";
import { seoRouter } from "./routes/seo.js";
import { config } from "./config.js";
import { ERRORS, errorResponse } from "./contracts.js";

// ponytail: in-memory global per-IP limiter for single-node MVP; replace with shared store when scaled horizontally.
const globalAttempts = new Map();
function globalRateLimit(req, res, next) {
  if (req.path === "/health") return next();
  const key = req.ip || "unknown";
  const now = Date.now();
  const entry = globalAttempts.get(key) || { count: 0, reset: now + 60_000 };
  if (now > entry.reset) { entry.count = 0; entry.reset = now + 60_000; }
  entry.count += 1;
  globalAttempts.set(key, entry);
  if (entry.count > 600) return res.status(429).json(errorResponse("RATE_LIMITED", ERRORS.RATE_LIMITED));
  next();
}

const MUTATIONS = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const REQUEST_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createApp(appConfig = config) {
  const app = express();
  app.locals.appConfig = appConfig;
  app.set("trust proxy", 1);
  app.disable("x-powered-by");
  app.use(globalRateLimit);
  app.use((req, res, next) => {
    const requested = req.get("x-request-id");
    const id = requested && requested.length <= 64 && REQUEST_ID.test(requested) ? requested : randomUUID();
    req.requestId = id;
    const started = Date.now();
    res.on("finish", () => console.log(JSON.stringify({ requestId: id, method: req.method, path: req.path, status: res.statusCode, ms: Date.now() - started })));
    res.setHeader("x-request-id", id);
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("x-frame-options", "DENY");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("content-security-policy", "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
    res.setHeader("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
    if (appConfig.isProduction) res.setHeader("strict-transport-security", "max-age=31536000; includeSubDomains");
    next();
  });
  app.use((req, res, next) => {
    if (MUTATIONS.has(req.method)) {
      const origin = req.get("origin");
      if (origin && origin !== appConfig.publicOrigin) return res.status(403).json(errorResponse("FORBIDDEN", ERRORS.FORBIDDEN));
    }
    next();
  });
  app.use(express.json({ limit: "256kb" }));
  app.get("/health", (_req, res) => res.json({ ok: true }));
  app.use("/auth", authRouter);
  app.use("/generation-jobs", requireAuth, generationRouter);
  app.use("/api/dashboard", requireAuth, dashboardRouter);
  app.use("/api/sites", requireAuth, sitesRouter);
  app.use("/sites", requireAuth, pagesRouter);
  app.use("/pages", requireAuth, pageVersionsRouter);
  app.use("/sites", requireAuth, seoRouter);
  app.use("/published", publishedRouter);
  app.use((_req, res) => {
    res.status(404).json(errorResponse("NOT_FOUND", ERRORS.NOT_FOUND));
  });
  app.use((err, _req, res, _next) => {
    if (err?.type === "entity.parse.failed") {
      return res.status(400).json(errorResponse("VALIDATION", ERRORS.VALIDATION));
    }
    console.error(err);
    res.status(500).json(errorResponse("INTERNAL", ERRORS.INTERNAL));
  });
  return app;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = createApp(config).listen(config.port, () => console.log(`Autosite API on http://localhost:${config.port}`));
  const shutdown = () => server.close(() => process.exit(0));
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
```

Remove the dependency in `autosite-api` by running:

```bash
npm uninstall cors
```

- [ ] **Step 4: Run the tests to verify they pass**

Run in `autosite-api`: `npm test`, then from the repo root: `node scripts/self-check.js`
Expected: 21 API tests pass; self-check passes.

- [ ] **Step 5: Commit**

```bash
git add autosite-api/server.js autosite-api/package.json autosite-api/package-lock.json autosite-api/test/api.test.js
git commit -m "feat(api): harden headers, origin checks and request ids; drop cors"
```

---

### Task 5: Frontend cookie client and fail-closed auth state

**Files:**
- Modify: `autowebsite-frontend/src/lib/api.js`
- Modify: `autowebsite-frontend/src/App.jsx`
- Modify: `autowebsite-frontend/src/pages/Login.jsx`
- Create: `autowebsite-frontend/test/api.test.js`

**Interfaces:**
- Consumes: cookie session from Tasks 3–4 (login returns `{ workspace, expiresAt }`, no token).
- Produces: `api.onUnauthorized(handler)`; `api` has no `hasToken`; `Login` accepts an optional `message` prop.

- [ ] **Step 1: Write the failing test**

```js
// autowebsite-frontend/test/api.test.js
import { test } from "node:test";
import assert from "node:assert/strict";

function installLocalStorageSpy() {
  const touched = [];
  globalThis.localStorage = {
    getItem(key) { touched.push(key); return null; },
    setItem(key) { touched.push(key); },
    removeItem(key) { touched.push(key); },
  };
  return touched;
}

test("api client uses cookies and never touches localStorage", async () => {
  const touched = installLocalStorageSpy();
  globalThis.fetch = async (path, options) => {
    assert.equal(path, "/auth/me");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.headers?.authorization, undefined);
    return new Response(JSON.stringify({ userId: "u_1" }), { status: 200, headers: { "content-type": "application/json" } });
  };
  const { api } = await import("../src/lib/api.js?cookies=1");
  await api.me();
  assert.deepEqual(touched, []);
});

test("401 invokes the registered unauthorized handler", async () => {
  installLocalStorageSpy();
  globalThis.fetch = async () => new Response(
    JSON.stringify({ error: { code: "UNAUTHORIZED", message: "Session required" } }),
    { status: 401, headers: { "content-type": "application/json" } },
  );
  const { api } = await import("../src/lib/api.js?cookies=2");
  let calls = 0;
  api.onUnauthorized(() => { calls += 1; });
  await assert.rejects(() => api.me());
  assert.equal(calls, 1);
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run in `autowebsite-frontend`: `npm test`
Expected: FAIL — the current client reads `localStorage`, sends `Authorization`, and has no `onUnauthorized`.

- [ ] **Step 3: Write the minimal implementation**

Replace `autowebsite-frontend/src/lib/api.js` with:

```js
let unauthorizedHandler = () => {};
let loginPromise;

async function request(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    credentials: "same-origin",
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
  const contentType = response.headers.get("content-type") || "";
  const body = contentType.includes("json") ? await response.json() : await response.text();
  if (!response.ok) {
    const error = body?.error || { code: "REQUEST_FAILED", message: `Request failed (${response.status})` };
    if (response.status === 401 && path !== "/auth/login") unauthorizedHandler();
    throw error;
  }
  return body;
}

async function login(credentials) {
  if (!credentials?.email || !credentials?.password) throw { code: "VALIDATION", message: "Email and password are required" };
  if (!loginPromise) {
    loginPromise = request("/auth/login", { method: "POST", body: JSON.stringify(credentials) })
      .finally(() => { loginPromise = undefined; });
  }
  return loginPromise;
}

async function logout() {
  try { await request("/auth/logout", { method: "POST" }); } catch {}
}

export const api = {
  onUnauthorized: (handler) => { unauthorizedHandler = typeof handler === "function" ? handler : () => {}; },
  login,
  logout,
  me: () => request("/auth/me"),
  summary: () => request("/api/dashboard/summary"),
  sites: () => request("/api/sites"),
  createSite: (payload) => request("/api/sites", { method: "POST", body: JSON.stringify(payload) }),
  updateSite: (siteId, payload) => request(`/api/sites/${siteId}`, { method: "PATCH", body: JSON.stringify(payload) }),
  deleteSite: (siteId) => request(`/api/sites/${siteId}`, { method: "DELETE" }),
  createJob: (payload) => request("/generation-jobs", { method: "POST", body: JSON.stringify(payload) }),
  getJob: (id) => request(`/generation-jobs/${id}`),
  advanceJob: (id) => request(`/generation-jobs/${id}/advance`, { method: "POST" }),
  getSitePages: (siteId) => request(`/sites/${siteId}/pages`),
  savePage: (siteId, pageId, payload) => request(`/sites/${siteId}/pages/${pageId}`, { method: "PUT", body: JSON.stringify(payload) }),
  getVersions: (pageId) => request(`/pages/${pageId}/versions`),
  restoreVersion: (siteId, pageId, version) => request(`/sites/${siteId}/pages/${pageId}/restore/${version}`, { method: "POST" }),
  publish: (siteId) => request(`/sites/${siteId}/publish`, { method: "POST" }),
  getPublishedHtml: (siteId) => request(`/published/${siteId}`),
  getSeoReport: (siteId) => request(`/sites/${siteId}/seo/report`),
  fixSeo: (siteId) => request(`/sites/${siteId}/seo/fix-all`, { method: "POST" }),
  isApiError: (error) => Boolean(error?.code && error?.message),
};
```

In `autowebsite-frontend/src/App.jsx`, add state next to `authChecking`:

```js
  const [authMessage, setAuthMessage] = useState("");
```

Replace the auth bootstrap `useEffect` block (currently calls `api.hasToken()`) with:

```js
  useEffect(() => {
    const syncPage = () => setActive(pageFromLocation());
    window.addEventListener("popstate", syncPage);
    let booting = true;
    api.onUnauthorized(() => {
      if (booting) return;
      setAuthenticated(false);
      setWebsites([]);
      setAuthMessage("Your session expired. Please sign in again.");
    });
    api.me()
      .then(() => { setAuthenticated(true); loadDashboard(); })
      .catch(() => setAuthenticated(false))
      .finally(() => { booting = false; setAuthChecking(false); });
    return () => window.removeEventListener("popstate", syncPage);
  }, []);
```

Replace the login render line with:

```js
  if (!authenticated) return <Login message={authMessage} onSuccess={() => { setAuthenticated(true); setAuthMessage(""); loadDashboard(); }} />;
```

In `autowebsite-frontend/src/pages/Login.jsx`, change the signature to `function Login({ onSuccess, message }) {`, add immediately above the submit button:

```js
        {message && <p className="login-error" role="alert">{message}</p>}
```

and change the demo hint line to:

```js
        {import.meta.env.DEV && <p className="login-hint">Fresh installs seed a demo user: owner@autosite.test / demo</p>}
```

- [ ] **Step 4: Run tests, lint and build to verify they pass**

Run in `autowebsite-frontend`: `npm test`, `npm run lint`, `npm run build`
Expected: 4 frontend tests pass, lint exits 0, build succeeds.

- [ ] **Step 5: Commit**

```bash
git add autowebsite-frontend/src/lib/api.js autowebsite-frontend/src/App.jsx autowebsite-frontend/src/pages/Login.jsx autowebsite-frontend/test/api.test.js
git commit -m "feat(web): use cookie sessions and fail closed on expired auth"
```

---

### Task 6: Deployment documentation and final verification

**Files:**
- Modify: `autosite-api/.env.example`
- Modify: `README.md`
- Modify: `autowebsite-frontend/README.md`

**Interfaces:**
- Consumes: final behavior from Tasks 1–5.
- Produces: accurate operator documentation; no reference to `CORS_ORIGIN`, `AUTOSITE_DEMO_PASSWORD`, or `localStorage` tokens remains.

- [ ] **Step 1: Write the failing check**

Add a repository-level check script invocation to the verification run (no new file): from repo root run:

```bash
rg -ni "cors_origin|autosite_demo_password|bearer token is kept in|autosite_token" README.md autowebsite-frontend/README.md autosite-api/.env.example
```

Expected before this task: matches remain in all three files.

- [ ] **Step 2: Run the check to verify it fails**

Run the command above. Expected: matches found.

- [ ] **Step 3: Write the documentation**

Replace `autosite-api/.env.example` with:

```dotenv
# Autosite API
NODE_ENV=development
PORT=4000
PUBLIC_ORIGIN=http://localhost:5173
AUTOSITE_DB_PATH=./data/autosite.db
AUTOSITE_OWNER_PASSWORD=demo
```

In root `README.md`, replace the `## Production config` intro block with:

```md
## Production config

The SPA and API are served from **one public origin**: the reverse proxy serves the built SPA and forwards `/auth`, `/api`, `/generation-jobs`, `/sites`, `/pages`, and `/published` to the API. Cookies are `HttpOnly`, `Secure`, and `SameSite=Strict`; there is no CORS configuration and no token in browser storage.

Set these for the API process:

- `NODE_ENV=production` — enables strict validation, `Secure` cookies, and HSTS.
- `PUBLIC_ORIGIN=https://app.example.com` — required; must be HTTPS with no path. Mutations with a different `Origin` are rejected.
- `AUTOSITE_OWNER_PASSWORD=<strong-password>` — required; at least 16 characters. Seeds one owner until real account provisioning ships; change it before public use.
- `AUTOSITE_DB_PATH=/app/data/autosite.db` — mount `/app/data` as a persistent volume (Docker example above).

Startup fails immediately if `PUBLIC_ORIGIN` or `AUTOSITE_OWNER_PASSWORD` is missing or unsafe.
```

Replace the auth note in `## Notes` with:

```md
- Auth is an HttpOnly `SameSite=Strict` session cookie backed by the existing SQLite session table (7-day expiry, SHA-256 token hash). No bearer token is stored in the browser; a 401 sends the user back to sign-in. Existing `localStorage` sessions are ignored once, so users sign in again after this upgrade.
```

In `autowebsite-frontend/README.md`, add at the top:

```md
See the root `README.md` for configuration, production deployment, and backup instructions. The sign-in hint for the seeded demo account is shown only in development builds; set `AUTOSITE_OWNER_PASSWORD` in production.
```

- [ ] **Step 4: Run the check and full verification**

Run in repo root:

```bash
rg -ni "cors_origin|autosite_demo_password|bearer token is kept in|autosite_token" README.md autowebsite-frontend/README.md autosite-api/.env.example
node scripts/self-check.js
npm audit --omit=dev --prefix autosite-api
npm audit --omit=dev --prefix autowebsite-frontend
```

Expected: no matches from `rg`; self-check passes; both audits report 0 vulnerabilities.

- [ ] **Step 5: Commit and push**

```bash
git add autosite-api/.env.example README.md autowebsite-frontend/README.md
git commit -m "docs: document cookie auth, same-origin deployment and production env"
git push origin main
```

---

## Self-review checklist (completed by plan author)

- **Spec coverage:** config validation → Task 1; dev-only/strong seed → Task 2; cookie session + CSRF + no token in response → Task 3; headers/CSP/HSTS/trust proxy/request-id/cors removal → Task 4; frontend client + 401 handling + DEV-only hint → Task 5; env/docs → Task 6; tests for all of the above → Tasks 1–5; scope boundaries documented in spec and untouched.
- **Placeholder scan:** no TBD/TODO/"add validation" steps; every code step contains the full snippet to write.
- **Type consistency:** `config`/`loadConfig` signatures match across Tasks 1–4; `createApp(appConfig = config)` used in Tasks 3–4; `api.onUnauthorized` used in Tasks 5; `cookieValue` exported in Task 3 and consumed by `routes/auth.js` in the same task.
- **Review Focus:** all five listed failure modes have pinned tests in Tasks 1, 3, 4, and 5.
