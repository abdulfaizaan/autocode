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

## Notes

- Auth is session-token based (demo user seeded on first DB init). The frontend uses a real sign-in screen; bearer token is kept in `localStorage` (no cookies, so no CSRF surface; move to HttpOnly cookies + CSRF if XSS hardening is required).
- Published sites are served at `/published/:siteId` only after publish.
- Generation progress is advanced via `POST /generation-jobs/:id/advance` (read-only status via GET).
