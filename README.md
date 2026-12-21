# Autosite

AI-powered no-code website builder (frontend + API).

## Structure

- `autowebsite-frontend/` — Vite/React SPA + Nginx reverse proxy config
- `autosite-api/` — Express 5 API (Node 24, SQLite via `node:sqlite`)
- `docker-compose.yml` — Same-origin stack (Nginx SPA proxy + API + persistent SQLite volume)

## Local development

### API
```bash
cd autosite-api
cp .env.example .env   # optional in dev
npm install
npm run dev
```
API runs on `http://localhost:4000` (health: `/health`, verifies SQLite connectivity).

### Frontend
```bash
cd autowebsite-frontend
npm install
npm run dev
```
Frontend runs on `http://localhost:5173` and proxies `/api`, `/auth`, `/sites`, `/pages`, `/generation-jobs`, `/published` to the API on the same origin.

## Tests / checks
```bash
node scripts/self-check.js
```

## Environment (API)

See `autosite-api/.env.example`.

| Variable | Dev/Test Default | Production Rule |
|---|---|---|
| `NODE_ENV` | `development` | `production` enables strict checks, `Secure` cookies, and HSTS |
| `PORT` | `4000` | Positive integer |
| `PUBLIC_ORIGIN` | `http://localhost:5173` | **Required**, must begin with `https://`, no path/trailing slash |
| `AUTOSITE_DB_PATH` | `./data/autosite.db` | Persistent writable SQLite path |
| `AUTOSITE_OWNER_PASSWORD` | `demo` | **Required**, at least 16 chars and not `demo` |

Startup fails fast before listening if production config is missing or invalid.

## Same-origin Docker deployment

```bash
export PUBLIC_ORIGIN=https://app.example.com
export AUTOSITE_OWNER_PASSWORD='<strong-random-password-16+>'
docker compose up --build -d
```

Place a TLS terminator (Caddy, Traefik, cloud load balancer, or host Nginx) in front of port `8080` so HTTPS matches `PUBLIC_ORIGIN`.

## Backups (SQLite)

With the API stopped or idle, copy the DB and WAL files together:

```bash
cp /app/data/autosite.db /backups/autosite-$(date +%F).db
cp /app/data/autosite.db-wal /backups/autosite-$(date +%F).db-wal 2>/dev/null || true
cp /app/data/autosite.db-shm /backups/autosite-$(date +%F).db-shm 2>/dev/null || true
```

Restore by stopping the API, replacing `autosite.db` (and removing stale `-wal`/`-shm` files), then restarting. Verify with `GET /health` and a login.

## Auth & security model

- Sessions use an opaque 256-bit token stored hashed (SHA-256) in SQLite and delivered via an `HttpOnly`, `SameSite=Strict` (`Secure` in production) cookie named `autosite_session`.
- No session token is exposed in JSON responses or readable by browser JavaScript.
- State-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) verify the `Origin` header matches `PUBLIC_ORIGIN` when present (`403` on mismatch).
- Note: upgrading from earlier `localStorage` bearer-token builds requires a one-time re-login.
- CI runs API/frontend tests, lint, build, and dependency audits.
