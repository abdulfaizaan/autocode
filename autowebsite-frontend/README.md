# Autosite Frontend

Vite + React 19 single-page app for Autosite Studio.

See the root [README.md](../README.md) for setup, environment variables, same-origin proxy architecture, Docker deployment, and testing instructions.

## Notes

- Uses same-origin `HttpOnly` cookie sessions (`credentials: "same-origin"`); no session tokens are stored in `localStorage`.
- Demo login credentials hint is rendered only in development (`import.meta.env.DEV`).
- `npm test`, `npm run lint`, and `npm run build` are verified together by `node scripts/self-check.js` from the repo root.
