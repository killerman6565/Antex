# Antex production system: context for Claude Code

Read this first. It is the whole picture so a new session does not have to rediscover it.

## What this is

The production system BMA is building for **Antex cc** (KwaZulu-Natal: elastic, braided cord, woven tape) to replace Autodesk Fusion Operations. Proposal presented 11 December 2026 (R6,000 a month up to 15 users, R1,000 per extra user, R35,000 once-off setup, 3-month free trial, R800 an hour for extra features, SaaS: BMA owns the software, Antex owns its data). Owner: Wian Kellerman (BMA).

It was started from the BMA production system (BMA-Demo-MMS, branch `sync-erp`, commit 5eae85d). The Antex code is the `ax` module. The garment modules were removed on 30 December (the last commit that has them is `f3516aa`). What is shared with the base system: sign-in and roles (`routes/users.ts`, `lib/`), the whole-database backup (`backup/`) and the few tables in `migrations/0000_shared.sql`. A database that ran the base system keeps its old tables; nothing is dropped.

## Where things are

- API: `artifacts/api-server/src/ax/` mounted at `/api/ax` (masters, orders, plan, engine, floor, packing, materials, reports, admin, sample, seed, defaults, util). Tables `ax_*` in `artifacts/api-server/migrations/0038_antex.sql`.
- Web: `artifacts/fabric-wms/src/modules/ax/` (AxApp shell and routes, shared.tsx helpers, pages/). Client for the API: `axApi` in `src/lib/erpApi.ts`.
- Pure calculations (weights, planning status, uptime, working calendar): `lib/production-calc/src/antex.ts`, tests in `lib/production-calc/test/antex.test.ts`.
- Real masters from Fusion exports (2,554 products, 700 raw materials, 453 customers, 43 people, checklists) are bundled JSON in `artifacts/api-server/src/ax/data/` and are loaded at start-up by `ax/seed.ts` (idempotent). `scripts/antex/build-data.cjs` rebuilds them from the Fusion workbooks.
- More: `docs/ANTEX_APP.md` (what the app does, assumptions, deploy), `docs/BUILD_LOG_ANTEX.md`.

## Rules for this repo

- Estimates must be marked "est." and confirmed on site: loom head counts, packaging tare weights, beam yield, prep minutes, default speeds, machine count (47) and the minute rate basis (R3.342).
- Contact names, phones and emails from Fusion are deliberately not stored (customer names only). Real worker names are in the seed data: keep the repo private.
- No secrets in files. The local dev database string is a throwaway.
- Sample data is labelled "sample" and can be loaded and cleared in Settings, Admin. Never mix it with real data.
- UK English, no em dashes, plain words, sentence-case headings in everything people read.
- Argento (`Argento_MMS`) is live: never copy changes into it from here.

## Running it locally (Windows, pnpm not on the bash path)

- Database: Postgres, connection in `DATABASE_URL` (the local one is `postgres://postgres:postgres@127.0.0.1:54340/bma`).
- API: `cd artifacts/api-server; node build.mjs`, then `DATABASE_URL=... PORT=8091 DEMO_MODE=1 node --enable-source-maps dist/index.mjs`.
- Web: `cd artifacts/fabric-wms; node node_modules/vite/bin/vite.js --config vite.local.config.ts --port 5191` (proxies `/api` to 8091).
- Type-check: `node node_modules/typescript/lib/tsc.js --build` at the root, then `-p tsconfig.json --noEmit` in each artifact. There are no type errors; keep it so.
- Every check at once: `node scripts/antex/check-all.mjs` (needs a local Postgres). `AX_BASE_DB=<database>` runs it on top of an existing database instead of an empty one.
- Tests: `node --test` in `lib/production-calc` (needs the built libs), and `docs/ANTEX_APP.md` lists the end-to-end flow check.

## Sign-in

`DEMO_MODE=1` (default) is open: everyone is an administrator. Who can reach what with sign-in on is in `docs/ROLE_ACCESS.md`, written and checked by `scripts/antex/check-access.mjs`; prices and costs leave the API only for roles with `ax.money` (`ax/money.ts`). Production: build the web with `VITE_DEMO_MODE=0` and run the API with `DEMO_MODE=0`, with Clerk keys set. Tablet operators sign in with a clock number and a 4-digit PIN (it attributes work to a person; it is not account security).

## Where things are (round 2)

- Product plan, Basic and Advanced by module: `docs/ANTEX_ROADMAP.md`. Behaviour and known limits: `docs/ANTEX_APP.md`. Deploy steps: `docs/GO_LIVE.md`. Research: `docs/research/`.
- Mode switch: `modules/ax/mode.tsx` (`useMode`, `<Advanced otherwise=...>`).
- Holds: `ax/holds.ts` (`assertNotHeld`). Add it wherever something is issued, started or dispatched.
- Checks: `scripts/antex/check-*.mjs` against a running API (`AX_API=http://127.0.0.1:PORT`).
