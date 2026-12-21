# Autosite

AI-powered no-code website builder (frontend + API).

## Structure

- `autowebsite-frontend/` — Vite/React app
- `autosite-api/` — Express API (Node, SQLite via `node:sqlite`)

## Local development

### API
```bash
cd autosite-api
cp .env.example .env   # optional
npm install
npm run dev
```
API runs on `http://localhost:4000` (health: `/health`).

### Frontend
```bash
cd autowebsite-frontend
npm install
npm run dev
```
Frontend runs on `http://localhost:5173` and proxies `/api`, `/auth`, `/sites`, `/pages`, `/generation-jobs`, `/published` to the API.

## Tests / checks
```bash
node scripts/self-check.js
```

## Environment (API)

See `autosite-api/.env.example`.

- `PORT` — API port (default 4000)
- `CORS_ORIGIN` — allowed origin(s), comma-separated
- `AUTOSITE_DB_PATH` — SQLite DB path (default `autosite-api/data/autosite.db`)
- `AUTOSITE_DEMO_PASSWORD` — password for the seeded demo user

## Docker (API)
```bash
cd autosite-api
docker build -t autosite-api .
docker run --rm -p 4000:4000 -e CORS_ORIGIN=http://localhost:5173 -v autosite-data:/app/data autosite-api
```

## Production config

Set these for a production API process:

- `CORS_ORIGIN=https://app.example.com` — do not leave unset (unset allows any origin in development).
- `AUTOSITE_DEMO_PASSWORD=<strong-password>` — password for the seeded demo account; replace with real user provisioning before public use.
- `AUTOSITE_DB_PATH=/app/data/autosite.db` — mount `/app/data` as a persistent volume (Docker example above).

### Backups (SQLite)

With a single API process stopped or idle, copy the DB and WAL files together:

```bash
cp /app/data/autosite.db /backups/autosite-$(date +%F).db
cp /app/data/autosite.db-wal /backups/autosite-$(date +%F).db-wal 2>/dev/null || true
cp /app/data/autosite.db-shm /backups/autosite-$(date +%F).db-shm 2>/dev/null || true
```

Restore by stopping the API, replacing `autosite.db` (and removing stale `-wal`/`-shm` files), then restarting. Verify with `GET /health` and a login.

## Notes

- Auth is session-token based (demo user seeded on first DB init). The frontend uses a real sign-in screen; bearer token is kept in `localStorage` (no cookies, so no CSRF surface; move to HttpOnly cookies + CSRF if XSS hardening is required).
- Published sites are served at `/published/:siteId` only after publish.
- Generation progress is advanced via `POST /generation-jobs/:id/advance` (read-only status via GET).
- CI runs API/frontend tests, lint, build, and dependency audits.
