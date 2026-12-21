# Autosite Production-Readiness Audit

**Date:** 2026-12-22  
**Targets Audited:**
- **Committed `main`:** `2acfe67` (clean; **diverged** from `origin/main` at `5e1d0e7`, which merges PR #1 / `autowebsite-ai/`).
- **Committed & Pushed `origin/secure-foundation`:** `d255f1e` (clean working tree in `.worktrees/secure-foundation`).

**Verified Evidence:**
- `node scripts/self-check.js` on `d255f1e`: **20/20 API tests PASS** (`11.19s`), **6/6 frontend tests PASS** (`0.43s`), `oxlint` **0 warnings / 0 errors** (16 files), `vite build` **PASS** (`3.12s`).
- Live browser session verified on `2a0b26b`: zero `500`s, zero `404`s, CRUD `2–7ms`.
- Exact diff `2a0b26b..d255f1e` reviewed (20 files, `+411 / -105`).

---

## SYSTEM OVERVIEW

- **Product Purpose:** AI-powered no-code website builder and automation SaaS ("Autosite"): generate multi-page websites, edit pages/sections/themes/SEO, capture leads, run event-triggered workflows, and publish styled multi-page sites.
- **Primary Users & Roles:** Single workspace owner per account (`users.role` defaults to `'owner'`). **No multi-user team invites, viewer/editor roles, or admin panel exist.**
- **Core Workflows (`origin/secure-foundation` `d255f1e`):**
  1. Register / Login / Logout / Change Password / Export Full JSON / Delete Workspace (with confirmation modal) via `HttpOnly; SameSite=Strict` cookie (`autosite_session`).
  2. Manual site creation or server-side background stub generation (`generationWorker.js` with retries, `failed` status, and `/retry`) polled read-only via `GET /generation-jobs/:id`.
  3. Multi-page Editor (including bidirectional Hero sync between `Design` and `Sections` tabs) + version history + restore.
  4. Read-only live SEO audit, atomic versioned `fix-all`, persisted per-site keywords, publish-gated sitemap/robots badges.
  5. Styled multi-page publishing (`/published/:siteId`, `/:slug`, `/styles.css`, `/sitemap.xml`, `/robots.txt`) with single contact form + honeypot spam protection posting to `POST /public/sites/:siteId/leads`.
  6. Persisted Leads CRUD + workspace-wide status counts; persisted Workflows CRUD + manual `/run` + DB counter trigger on `lead.created` / `site.published`.
- **Stack:** Express `5.3.0`, Node `24` (`node:sqlite` `DatabaseSync`, WAL, migrations v1–v4), React `19.3.1`, Vite `8.4.2`, `lucide-react` `1.89.0`, custom CSS (`App.css`), unused Tailwind `4.3.5`.
- **External Dependencies:** Google Fonts (`Inter`) only. Zero connected AI, SMTP, WhatsApp, billing, S3/CDN, or error-tracking services on `secure-foundation`.
- **Deployment Model:** Same-origin Docker Compose (`api` + `nginxinc/nginx-unprivileged` `web` + persistent SQLite volume). TLS terminator, DNS, backups, and monitoring are **unconfigured**.

---

## EXECUTIVE SUMMARY

### Overall Production Readiness

- **Committed `main` (`2acfe67`):** **`34/100` — Classification: `MVP`** (Do NOT deploy.)
- **Pushed `origin/secure-foundation` (`d255f1e`):** **`81/100` — Classification: `Production Candidate`**

`origin/secure-foundation` (`d255f1e`) closes every prior code-level regression (`F-03`–`F-09`) with clean tests, zero lint warnings, zero `localStorage`/native dialogs, strict CSP/HSTS/`no-store` caching, non-blocking `scrypt` with fast pre-check lockout, atomic transactions, honeypot form capture, and retryable background worker. It is **ready to merge into `main` for staging / invited beta**, **not** yet General Availability (`Production Ready`) until the P0 SaaS/branch/ops gaps below are completed and runtime-verified.

---

## CRITICAL FINDINGS

**ID:** `F-01` | **Severity:** P0 | **Category:** Git / Deployability / AI Core  
**Problem:** `secure-foundation` (`d255f1e`) is **not merged into `main`**, `main` (`2acfe67`) is diverged from `origin/main` (`5e1d0e7` containing PR #1 / `autowebsite-ai/`), and generation still uses deterministic boilerplate (`autosite-api/ai-service-stub.js`).  
**Evidence:** `git branch -vv` shows `main` `ahead 2, behind 3`.  
**Impact:** Deploying `main` ships the vulnerable `34/100` code (`demo` password, permissive CORS, `localStorage` tokens); customers do not get real AI-generated content yet.  
**Recommended Fix:** Merge `secure-foundation` into `main`, reconcile `origin/main` (`autowebsite-ai/`), and replace `ai-service-stub.js` inside `generationWorker.js`.  
**Estimated Effort:** Large

**ID:** `F-02` | **Severity:** P0 | **Category:** SaaS Identity & Real Automations  
**Problem:** Missing email verification, password reset, MFA, team invites/RBAC enforcement (`req.userRole` never checked), billing/plans/quotas, admin console, and real outbound workflow actions (`triggerMatchingWorkflows` only increments `runs` and writes an event).  
**Evidence:** `autosite-api/routes/auth.js`, `autosite-api/store.js` (`triggerMatchingWorkflows`).  
**Impact:** Locked-out users cannot self-recover passwords; unverified signups allow spam accounts; active workflows send no real emails/webhooks.  
**Recommended Fix:** Add SMTP verify/reset flows, `requireRole` middleware, outbound webhook/email action runner (with SSRF protection) + `workflow_runs` table.  
**Estimated Effort:** Large

**ID:** `F-03` | **Severity:** P0 | **Category:** Ops / Unverified Runtime  
**Problem:** No external error tracking (Sentry), alerting, automated backups/restore drill, or runtime verification of Docker/Nginx/TLS/live `npm audit`/E2E.  
**Evidence:** Only manual `cp` backup instructions in README; no Sentry/APM/Prometheus exporter; Docker/Nginx never built/executed in offline sandbox.  
**Impact:** Production outages, silent container misconfigs, or disk loss cannot be detected or safely recovered at 3 AM.  
**Recommended Fix:** Run Docker Compose smoke test + live `npm audit` + Playwright E2E, add Sentry & uptime alerts, automate daily SQLite backups (or migrate to managed Postgres).  
**Estimated Effort:** Medium

**ID:** `F-04` | **Severity:** P1 | **Category:** Database / Legacy Migration & Scale  
**Problem:** Synchronous single-node SQLite (`DatabaseSync`), in-memory rate limits/worker timers, and legacy `CREATE TABLE IF NOT EXISTS` migrations that do not rebuild pre-existing tables for `FOREIGN KEY`/`CHECK` constraints.  
**Evidence:** `autosite-api/db.js`, `autosite-api/rateLimit.js`, `autosite-api/generationWorker.js`.  
**Impact:** Cannot horizontally scale beyond 1 API replica; synchronous `GET /auth/export` loads entire workspace history (including all `page_versions`) into memory on the event loop.  
**Recommended Fix:** Migrate to PostgreSQL + Redis + BullMQ/SQS before multi-replica launch; stream large workspace exports.  
**Estimated Effort:** Large

**ID:** `F-05` | **Severity:** P1 | **Category:** Security / Anti-Spam  
**Problem:** Public contact form (`POST /public/sites/:siteId/leads`) has honeypot + `15/min` per-IP limit, but no CAPTCHA/Turnstile or email verification.  
**Evidence:** `autosite-api/routes/leads.js`.  
**Impact:** Headless bots ignoring/omitting the hidden `website` field can flood a customer's Leads table from distributed IPs.  
**Recommended Fix:** Add optional Cloudflare Turnstile / hCaptcha verification and per-site daily quota.  
**Estimated Effort:** Small

**ID:** `F-06` | **Severity:** P2 | **Category:** Frontend Minor Edge Cases  
**Problem:** `Editor.jsx` `updateSection` reads `sections[index]` from closure instead of inside `setSections` callback; `App.jsx` profile button logs out in 1 click without dropdown; `GET /auth/export`, `GET /api/sites`, and `GET /pages/:pageId/versions` lack streaming/cursor envelopes; `POST /auth/change-password` and `GET /auth/export` are rate-limited per `userId` only.  
**Evidence:** `Editor.jsx`, `App.jsx`, `routes/auth.js`.  
**Impact:** Minor UX friction and concurrency polish items.  
**Recommended Fix:** Address during Phase 2/4 cleanup.  
**Estimated Effort:** Small

---

## P0 — PRODUCTION BLOCKERS

1. Unmerged `secure-foundation` / diverged `main` vs `origin/main` + stubbed AI (`F-01`).
2. Missing email verification, password reset, RBAC enforcement, and real outbound workflow actions (`F-02`).
3. No automated backups/restore drill, Sentry/alerting, or verified Docker/Nginx/live-CVE/E2E runtime (`F-03`).

## P1 — HIGH PRIORITY

1. Single-node sync SQLite (`DatabaseSync`), in-memory rate limits/worker timers, and legacy FK migration rebuild gap (`F-04`).
2. Synchronous unbounded `GET /auth/export` memory/event-loop load on very large workspaces (`F-04`).
3. Headless bot spam protection beyond honeypot on `POST /public/sites/:siteId/leads` (`F-05`).
4. `POST /auth/register` returns `409` on duplicate email (minor email-enumeration trade-off) and lacks verification flow.

## P2 — MEDIUM PRIORITY

- `store.js` (~430 lines) mixes all domains without a service/repository split.
- No `workflow_runs` history table; no `total`/`nextCursor` pagination envelope on sites/versions.
- No `docker-compose.yml` resource limits (`mem_limit`, `cpus`), log rotation, or TLS terminator service.
- CI (`ci.yml`) triggers only on `main` and lacks Docker build, secret scan, SAST, and Playwright E2E jobs.
- `Editor.jsx` closure read in `updateSection`; 1-click profile logout; render-blocking Google Fonts `@import`; no `React.lazy` code splitting.

## P3 — LOW PRIORITY

- Unused `tailwindcss` & `@tailwindcss/vite` (`4.3.5`) in `autowebsite-frontend/package.json`.
- Duplicate CSS rules in `App.css`; mixed `/api/*` vs unprefixed route prefixes (no `/api/v1`); disabled Bell icon; no onboarding tour.

---

## SECURITY FINDINGS

| Severity | Location | Vulnerability | Impact | Fix |
|---|---|---|---|---|
| **P0** | `main` (`2acfe67`) | Default `"demo"` password, permissive CORS, `localStorage` tokens | Full account takeover / XSS theft | Merge `secure-foundation` (`d255f1e`) |
| **P1** | `routes/leads.js` | Honeypot-only anti-spam on public form | Distributed bot lead flooding | Add Turnstile/CAPTCHA + per-site quota |
| **P1** | `routes/auth.js` | No email verification or password reset | Spam signups / unrecoverable accounts | Add SMTP verification & expiring reset tokens |
| **P2** | `routes/auth.js` | `req.userRole` never enforced | Unsafe once non-owner roles are added | Add `requireRole` middleware |
| **P2** | `rateLimit.js` | In-memory limiter per process | Bypassed across multiple replicas | Move to Redis when scaling past 1 node |
| **P2** | `routes/leads.js` | No `Cache-Control: no-store` on `/public` POST responses | Minor proxy hygiene gap | Add `no-store` header |

**Verified Closed:** `scrypt` pre-check DoS (`0–1ms` `429`), `Cache-Control: no-store` on all private routes, 32-hex Nginx `$request_id` preservation, scoped Nginx CSP headers (zero duplicates on proxied routes, CSP on `/assets/`), per-user limiters on `change-password`/`account`/`export`, full `pageVersions` export, worker error logging/retries/`failed` status/`/retry`, single `/contact` form + honeypot + HTML `400`, Hero `Sections` tab sync.  
**Not Verified:** Live `npm audit` CVE scan, DAST/pen-test, Docker/Nginx runtime, TLS config.

---

## ARCHITECTURE FINDINGS

Clean single-node modular monolith on `d255f1e`: `config` (fail-fast), `validation` (strict zero-dep schemas), `rateLimit` (bounded LRU + `isBlocked` peek), `generationWorker` (auto-advance + retry + failure persistence), `store` (atomic `withTransaction`, workspace-scoped SQL, single-query `LEFT JOIN` counts), migrations v1–v4, React 19 SPA (zero `localStorage`, zero native dialogs, `ErrorBoundary`, `AbortController`, `key={siteId}` resets), unprivileged Nginx reverse proxy. Main weaknesses: `store.js` (~430 lines), no `react-router`, in-process timers, and diverged branches.

---

## PERFORMANCE FINDINGS

- **Measured Build (`d255f1e`):** `dist/index.html` `0.40 kB` gzip, CSS `6.18 kB` gzip, JS `89.78 kB` gzip (`3.12s`).
- **Measured API Test Latencies:** Locked login `429` short-circuit **`0ms–1ms`**; async `scrypt` login `69ms–168ms`; CRUD/isolation `1ms–15ms`.
- **Bottlenecks:** Sync `DatabaseSync` on large exports/writes; render-blocking Google Fonts `@import`; no `React.lazy` splitting. Core Web Vitals: **`NOT VERIFIED`**.

---

## SCALABILITY FINDINGS

- **100 users:** *VERIFIED:* 20 API tests + live single-user browser session pass. *LIKELY BOTTLENECK:* Sync workspace export; in-process worker timers.
- **1K users:** *VERIFIED:* None. *LIKELY BOTTLENECK:* SQLite single-writer lock contention, unbounded `page_versions`/`events` growth, no CDN.
- **10K users:** *VERIFIED:* None. *LIKELY BOTTLENECK:* Single-node SQLite, in-memory rate limits/timers block horizontal replicas.
- **100K users:** *VERIFIED:* None. *LIKELY BOTTLENECK:* Requires Postgres + read replicas, Redis, BullMQ/SQS workers, S3/CDN, autoscaling, APM.
- **1M users:** *VERIFIED:* None. *LIKELY BOTTLENECK:* Multi-region edge publishing, tenant partitioning, dedicated event pipeline, WAF/DDoS.

---

## TECHNICAL DEBT

| Item | Impact | Risk | Action |
|---|---|---|---|
| Diverged `main` vs `origin/main` vs `secure-foundation` | Fixes not on `main`; `autowebsite-ai/` unintegrated | High | Merge PR & reconcile branches |
| `store.js` god DAO (~430 lines) | Cross-domain coupling | Medium | Split into domain repos |
| No-op `triggerMatchingWorkflows` | Increments counter only | High | Add webhook/email runner + `workflow_runs` |
| SQLite `DatabaseSync` + in-memory limiters/timers | Single-node ceiling | High | Migrate to Postgres + Redis + queue |
| Unused Tailwind v4 deps / duplicate CSS / no `react-router` | Bloat & friction | Low | Clean up in Phase 4 |

---

## MISSING FUNCTIONALITY

Email verification, password reset, MFA, team invites, RBAC enforcement, billing/plans/subscriptions/quotas, feature flags, admin console, real AI generation (`autowebsite-ai/`), media uploads, custom domains, outbound workflow actions + run history, notification center, automated backups/restore drill, Sentry/alerting.

---

## TEST COVERAGE GAPS

**26 passing automated tests** (20 API + 6 frontend unit) — covering live auto-completing worker, honeypot, single contact form, `no-store`, 32-hex request ID, fast `429` short-circuit, full export, filtered lead counts, job retry, and cross-workspace isolation.  
**Still missing:** Worker crash→retry→`failed` unit test, Playwright E2E, React component tests, Docker/Nginx runtime smoke tests, load/concurrency tests, live `npm audit`.

---

## PRODUCTION CHECKLIST

| Requirement | `main` (`2acfe67`) | `secure-foundation` (`d255f1e`) | Notes |
|---|---|---|---|
| Authentication | FAIL | PASS (core) / FAIL (GA) | Register/login/logout/change/delete/lockout work; missing verify/reset |
| Authorization | FAIL | FAIL | Cross-workspace isolation tested; `req.userRole` unenforced |
| Validation | FAIL | PASS | Strict schemas, hex color, 413, HTML 400 form errors verified |
| Error handling | FAIL | PASS (core) | `ErrorBoundary`, JSON logs, worker retries/`failed`/`/retry` |
| Database | FAIL | PASS (single-node) / FAIL (legacy rebuild) | v4 migrations, FKs/UNIQUE/CHECK/txns on fresh DB |
| API | FAIL | PASS (core) | Real CRUD, `no-store`, metrics, full export; no `/api/v1` |
| Frontend | FAIL | PASS (core) | 0 lint warnings, zero `localStorage`/native dialogs, hero sync, accurate stats |
| Security | FAIL | PASS (staging) / FAIL (GA) | Strong headers, cookies, `no-store`, rate limits; needs CAPTCHA + live CVE |
| Performance | NOT VERIFIED | NOT VERIFIED | Bundles & dev timings measured; no load/CWV tests |
| Scalability | FAIL | FAIL | Single-node SQLite, in-memory limiters/timers |
| Testing | FAIL | PASS (unit/API) / FAIL (E2E) | 26 passing tests; zero E2E/worker-crash/Docker/Nginx tests |
| Monitoring | FAIL | FAIL | `/api/ops/metrics` only; no Sentry/APM/alerts |
| Logging | FAIL | PASS | Structured JSON + `req.originalUrl` + 32-hex/UUID correlation |
| Deployment | FAIL | NOT VERIFIED | Non-root Docker/Nginx/Compose committed; never built/run |
| Backups | FAIL | FAIL | Manual README command only; unautomated |
| Recovery | NOT VERIFIED | NOT VERIFIED | No tested restore/rollback drill |
| Documentation | FAIL | PASS (local/Docker) | Accurate READMEs/env example; no runbooks/SLO docs |
| Accessibility | FAIL | NOT VERIFIED | Modals/ARIA/Escape/`:focus-visible` added; screen reader untested |
| SEO | FAIL | PASS (core) | Styled HTML/CSS, single form, canonical/OG/sitemap/robots, Draft-gated UI |
| Privacy | FAIL | PASS (basic) / FAIL (policy) | Full export/delete/no-store; no privacy policy/retention/consent |
| SaaS isolation | FAIL | PASS (API) | Verified across sites, pages, versions, SEO, leads, workflows |
| Admin controls | FAIL | FAIL | None exist |

---

## REMEDIATION ROADMAP

- **Phase 1 — Merge & Verify Runtime:** Open & merge `origin/secure-foundation` PR into `main`; reconcile `origin/main` (`autowebsite-ai/`); run `docker compose up --build`, live `npm audit`, and Playwright smoke E2E.
- **Phase 2 — GA SaaS & Ops:** Wire real AI generation, SMTP verify/reset, outbound workflow actions + `workflow_runs`, Turnstile/CAPTCHA on public lead form, RBAC middleware, Sentry + uptime alerts, automated daily backups with tested restore.
- **Phase 3 — Scale:** Postgres + Redis + BullMQ/SQS + S3/CDN; split `store.js`; streaming exports.
- **Phase 4 — Long-Term:** Billing/quotas/admin console, custom domains + TLS, `react-router`, `/api/v1`, remove unused Tailwind deps, OpenTelemetry + SLO alerts.

---

## FINAL VERDICT

1. **Safe to deploy to production?** **Staging / invited beta: YES (from `origin/secure-foundation` `d255f1e` after Docker/Nginx smoke test). Public GA on `main`: NO.**
2. **What prevents GA deployment?** Unmerged `secure-foundation` / diverged `origin/main` (`autowebsite-ai/`), stubbed AI, no-op workflows, missing SMTP verify/reset/RBAC, unverified Docker/Nginx/CVE/E2E, zero Sentry/alerts, and unautomated backups.
3. **Three biggest technical risks:** (a) Diverged `main` vs `origin/main` vs `secure-foundation`; (b) single-node sync SQLite + in-process worker timers; (c) synchronous workspace export blocking event loop on huge accounts.
4. **Three biggest security risks:** (a) Vulnerable `main` (`demo`, CORS, `localStorage`); (b) unverified public form spam beyond honeypot; (c) missing email verification/password reset/RBAC enforcement.
5. **Biggest scalability risk:** Single-node synchronous SQLite (`DatabaseSync`) + in-memory rate limits/worker timers blocking horizontal replicas.
6. **Biggest maintainability problem:** Three diverged/unmerged branches plus `store.js` mixing all domains into one ~430-line DAO.
7. **Fix first:** Merge `origin/secure-foundation` PR into `main`, verify `docker compose up` + live `npm audit`, and reconcile `origin/main` (`autowebsite-ai/`).
8. **Can safely wait:** Unused Tailwind removal, CSS dedupe, `/api/v1`, Google Fonts self-hosting, OpenTelemetry, 100K+ scale architecture.
9. **Currently `NOT VERIFIED`:** Docker image builds & `docker compose up`, live `nginx.conf` behavior, live `npm audit` CVE scan, Playwright E2E, screen-reader accessibility, Core Web Vitals, load tests, backup/restore drills.
10. **Required before GA paying customers:** Reconciled `main`, real AI + outbound workflow actions + SMTP verify/reset + RBAC, Turnstile/CAPTCHA on public forms, verified Docker/Nginx/live-CVE/E2E, Sentry/alerts, and automated tested backups/restores.
