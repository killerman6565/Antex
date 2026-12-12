# Antex build brief, round 2 (read after docs/antex-web-brief.md)

Read `docs/antex-web-brief.md` first (product, style, rules, hand-back format) and `docs/ANTEX_ROADMAP.md` and `CLAUDE.md`. This round adds server work, so the rules for running things change. Several builders work at once in the same source tree, each in a separate area.

## Your own sandbox (do not use the shared API or database)

Each builder gets a number N (1 to 5), given in your prompt. Use only these:
- Database `ax_wpN` on the local Postgres (`postgres://postgres:postgres@127.0.0.1:54340/ax_wpN`). Create it once with a node script that connects to `.../postgres` and runs `CREATE DATABASE ax_wpN` (use `pg` from `artifacts/api-server/node_modules`). If you change a migration after it ran, drop and recreate your database (never edit the shared `bma` database, and never touch another builder's).
- API on port `810N` built to its own folder: `cd artifacts/api-server; DIST_DIR=dist-wpN node build.mjs` then `DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54340/ax_wpN PORT=810N DEMO_MODE=1 node --enable-source-maps dist-wpN/index.mjs` (run it in the background with output to a log file in your scratch folder and read the log). Start-up creates the tables and loads the Antex masters; then load sample data once with `POST http://127.0.0.1:810N/api/ax/admin/sample/load`.
- Web dev server on port `520N` (hot reload): `cd artifacts/fabric-wms; API_PORT=810N node node_modules/vite/bin/vite.js --config vite.local.config.ts --host 127.0.0.1 --port 520N` in the background. Open `http://127.0.0.1:520N/` in the browser tools (your own tab; close it when done). The other builders edit other files in the same tree, so a page of theirs may break for a moment: ignore it unless it is yours. Write each file in one complete write so the tree always compiles.
- Stop only the processes you started (by process id), and stop them at the end. Delete your database at the end too.
- `pnpm` is not on the path. Type-check with `node node_modules/typescript/lib/tsc.js ...` from `artifacts/api-server` and `artifacts/fabric-wms` (`-p tsconfig.json --noEmit --pretty false`) and filter the output to your own files; run `node node_modules/typescript/lib/tsc.js --build` at the repo root once first if you see "not built" errors.

## What you may edit

- Your own new files (listed in your prompt).
- The existing pages your prompt hands you, to add Basic and Advanced modes and your features. Everyone else's files are off limits. If you need a change in a file you do not own, put it in your hand-back.
- Pre-registered for you, already wired: API routers `ax/quality.ts` (/quality), `care.ts` (/care), `calls.ts` (/calls), `purchasing.ts` (/purchasing), `costing.ts` (/costing), `shift.ts` (/shift), `hr.ts` (/hr); migrations `0040_antex_quality`, `0041_antex_care`, `0042_antex_purchasing`, `0043_antex_costing`, `0044_antex_shift_hr`, `0045_antex_orders_dispatch` (placeholder `SELECT 1;`: replace the contents of the ones you own; tables prefixed `ax_`; `CREATE TABLE IF NOT EXISTS` and `ADD COLUMN IF NOT EXISTS` only, additive, no drops); web pages `pages/Quality.tsx`, `Trace.tsx`, `Care.tsx`, `Purchasing.tsx`, `Costing.tsx`, `Shift.tsx`, `People.tsx` already routed in `AxApp.tsx` (`/quality/:tab?`, `/trace/:code?`, `/care/:tab?`, `/purchasing/:tab?`, `/costing/:tab?`, `/shift/:tab?`, `/people/:tab?`). Do not edit `AxApp.tsx`, `ax/index.ts` or `migrations/index.ts` unless your prompt says so (the platform builder owns the menu in `AxApp.tsx`).
- If you need a new table for something not in the pre-registered list, put it in your own migration file.

## Server conventions (copy the existing `ax` files)

Read `ax/orders.ts`, `ax/packing.ts` and `ax/util.ts` first. Router per area; `requirePerm("ax.view")` for reads and `ax.edit`, `ax.floor`, `ax.pack`, `ax.stock`, `ax.plan`, `ax.admin` for writes as fits; `query`/`withTx` from `../lib/pg` (DATE columns come back as `YYYY-MM-DD` text, NUMERIC and BIGINT as numbers); `text, num, int, bool, fail, bad, missing, actor, event, settings, nextDocNo` from `./util` and `../lib/docNumbers`; plain-English error messages; validate every input at the API (trust nothing from the browser); anything that reads then writes goes in `withTx` with `FOR UPDATE` where two people could clash; `event(kind, who, text, ids)` writes the audit trail. New settings go in `ax/defaults.ts` `SETTINGS` (append only). New permissions: reuse the existing `ax.*` ones. DEMO_MODE passes every permission, so also reason about a non-admin yourself.
Pure calculations that need a test go in `lib/production-calc/src/antex.ts` with a test in `lib/production-calc/test/antex.test.ts` (run with `node ../../node_modules/tsx/dist/cli.mjs --test test/antex.test.ts` from `lib/production-calc`; append only).

## Basic and advanced

`modules/ax/mode.tsx` gives `useMode()` and `<Advanced otherwise={...}>`. Basic is the shortest way from A to B with defaults filled in. Advanced adds the extra fields, checks and reports. The factory must never need Advanced to complete a basic job, and a thing started in Advanced must still display sensibly in Basic. Every page you own should work in both, and your hand-back says what each mode shows.

## Done means

Type-check clean for your files, API tested with real calls (including refusals and bad input), pages used in the browser at desktop width and at 390 px wide (phone) and 1024 x 768 (tablet), each write action exercised once, an end-to-end flow script for your area added as `scripts/antex/check-<area>.mjs` (same style as `check-flow.mjs`, uses `AX_API`), and your sandbox cleaned up. Report plainly what you did not exercise.
