# GitHub Branch and PR Plan

## Branch lanes

1. `contracts/person-a-b` — merge first. Contains `docs/contracts/autosite-contracts.md`.
2. `engineer-b/contract-stubs` — merge second. Contains `docs/contracts/person-b-stubs.md` and event registry notes.
3. `engineer-a/core-loop` — merge third. Contains the local Express API and React API wiring.

## Pull request bodies

Each PR must include:

- Run instructions for the API and frontend.
- Demo flow: generate → edit/save → SEO fix-all → publish → view published HTML.
- Test output: API tests, frontend lint, frontend build.
- Contract deviations, or an explicit statement that none exist.

## Conflict ownership

- `docs/contracts/autosite-contracts.md`: Person A.
- Event registry: Person B.
- `autowebsite-frontend/src/lib/api.js`: Person A.

## Integration gate

Before the final merge, run:

```bash
node scripts/self-check.js
```

It must pass API tests, frontend lint, and frontend build. If a contract changed, both owners must review the diff before merge.
