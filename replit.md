# Antex production system

The production system BMA is building for Antex cc. Read `CLAUDE.md` first: it holds the rules of this repo. What the app does, what it assumes and how to deploy it are in `docs/ANTEX_APP.md` and `docs/GO_LIVE.md`.

- pnpm monorepo: `artifacts/api-server` (Express 5, Postgres), `artifacts/fabric-wms` (the web app, React and Vite), `lib/production-calc` (the sums, with tests).
- The server applies its database migrations itself at start-up (`artifacts/api-server/migrations`). Migrations only add.
- `artifacts/mockup-sandbox` is Replit's design sandbox and is not part of the app.
