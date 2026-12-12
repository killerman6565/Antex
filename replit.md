# Argento MMS

## Project Overview

Full-stack Materials Management System for Argento, a single-site garment manufacturer. Forked from BMA's Fabric WMS template (originally built for BMA Verulam, a multi-site client). Built as a pnpm workspace monorepo with React+Vite frontend and Express API backend, storing MMS data in Replit Database and Order Management, Costing, Production Robot and shared reference data in PostgreSQL (see Stack).

Argento has one physical site, at Isithebe. Multi-site features inherited from the Verulam template (location badges, transfers between sites, CMT fabric) are being phased out — see the change log at the bottom of this file for status.

## Application Features

- **Dashboard**: Real-time metrics, charts by location and fabric type, recent activity feed
- **Stock Inventory**: Searchable, filterable table of all rolls with status/category/location badges; **delete roll** button (red trash icon, confirmation dialog) removes roll and logs a DELETED history entry
- **Receive Fabric**: Multi-roll intake form with QC inspection section and photo upload
- **Issue / Return**: Scan roll ID, issue metres to production, return balance, create remnants
- **Transfers**: Move rolls between locations with a log (inherited from the multi-site Verulam template; to be removed in Phase 2)
- **Discrepancies**: Raise and resolve variance reports
- **Transaction History**: Immutable ledger with colour-coded transaction types
- **Receiving Register**: Record of all intake sessions
- **Print Label**: Generate printable bin cards (A4 portrait, window.print())
- **Pricing**: Set price-per-metre by fabric type (localStorage `fabric-wms-prices`)
- **Stock Take**: Physical count interface

## Brand / Design

- Argento red primary (`hsl(0 47% 35%)`) — swapped from the Verulam template's forest green; see `index.css` for the full palette
- Fonts: Poppins (headings), Inter (body), JetBrains Mono (codes/IDs)
- No logo on file yet — sidebar brand mark is a plain icon plus "ARGENTO" / "MMS" text
- Location badges (Verulam/Durban/Inkomazi) are being removed — Argento is single-site. Not yet done in the backend/data layer, only in the header badge and sidebar
- Category badges: STOCK (green), CMT (blue), REMNANT (purple) — semantic status colours, left as-is, not part of the brand palette
- Status badges: OK (green), LOW (amber), OUT (red) — semantic, left as-is

## Roll ID Format

`{TypeCode}{ColourCode}{Length}` e.g. `FLWH100` (Fleece/White/100m). Remnants: `FLWH100-REM1`.

## Date Format in DB

History, transfer, discrepancy dates stored as `DD/MM/YYYY HH:MM:SS` strings. Use `parseDate()` / `formatDate()` / `formatDateTime()` from `artifacts/fabric-wms/src/lib/utils.ts` for display.

## Stack

- **Monorepo tool**: pnpm workspaces
- **Node.js version**: 24
- **Package manager**: pnpm
- **TypeScript version**: 5.9
- **API framework**: Express 5
- **Database, MMS**: Postgres (since Phase 1, 16 November 2026; it used to be the Replit key-value store). Data layer: `artifacts/api-server/src/lib/stores/`, tables from `migrations/0002_stores.sql`.
- **Database, other modules**: Order Management (`src/om`), Costing (`src/costing`), Production Robot (`src/robot`) and shared reference data (`src/ref`) use PostgreSQL through `DATABASE_URL`, each with its own `pg` pool. Tables are created at run time, with `scripts/dev-sync*.sql` for the development database. `lib/db` (Drizzle) exists in the workspace but the API server does not import it.
- **Validation**: Zod (`zod/v4`), `drizzle-zod`
- **API codegen**: Orval (from OpenAPI spec)
- **Build**: esbuild (CJS bundle)

## Structure

```text
artifacts-monorepo/
├── artifacts/              # Deployable applications
│   └── api-server/         # Express API server
├── lib/                    # Shared libraries
│   ├── api-spec/           # OpenAPI spec + Orval codegen config
│   ├── api-client-react/   # Generated React Query hooks
│   ├── api-zod/            # Generated Zod schemas from OpenAPI
│   └── db/                 # Drizzle ORM schema + DB connection
├── scripts/                # Utility scripts (single workspace package)
│   └── src/                # Individual .ts scripts, run via `pnpm --filter @workspace/scripts run <script>`
├── pnpm-workspace.yaml     # pnpm workspace (artifacts/*, lib/*, lib/integrations/*, scripts)
├── tsconfig.base.json      # Shared TS options (composite, bundler resolution, es2022)
├── tsconfig.json           # Root TS project references
└── package.json            # Root package with hoisted devDeps
```

## TypeScript & Composite Projects

Every package extends `tsconfig.base.json` which sets `composite: true`. The root `tsconfig.json` lists all packages as project references. This means:

- **Always typecheck from the root** — run `pnpm run typecheck` (which runs `tsc --build --emitDeclarationOnly`). This builds the full dependency graph so that cross-package imports resolve correctly. Running `tsc` inside a single package will fail if its dependencies haven't been built yet.
- **`emitDeclarationOnly`** — we only emit `.d.ts` files during typecheck; actual JS bundling is handled by esbuild/tsx/vite...etc, not `tsc`.
- **Project references** — when package A depends on package B, A's `tsconfig.json` must list B in its `references` array. `tsc --build` uses this to determine build order and skip up-to-date packages.

## Root Scripts

- `pnpm run build` — runs `typecheck` first, then recursively runs `build` in all packages that define it
- `pnpm run typecheck` — runs `tsc --build --emitDeclarationOnly` using project references

## Packages

### `artifacts/api-server` (`@workspace/api-server`)

Express 5 API server. Routes live in `src/routes/` and use `@workspace/api-zod` for request and response validation and `@workspace/db` for persistence.

- Entry: `src/index.ts` — reads `PORT`, starts Express
- App setup: `src/app.ts` — mounts CORS, JSON/urlencoded parsing, routes at `/api`
- Routes: `src/routes/index.ts` mounts sub-routers; `src/routes/health.ts` exposes `GET /health` (full path: `/api/health`)
- Depends on: `@workspace/db`, `@workspace/api-zod`
- `pnpm --filter @workspace/api-server run dev` — run the dev server
- `pnpm --filter @workspace/api-server run build` — production esbuild bundle (`dist/index.cjs`)
- Build bundles an allowlist of deps (express, cors, pg, drizzle-orm, zod, etc.) and externalizes the rest

### `lib/db` (`@workspace/db`)

Database layer using Drizzle ORM with PostgreSQL. Exports a Drizzle client instance and schema models.

- `src/index.ts` — creates a `Pool` + Drizzle instance, exports schema
- `src/schema/index.ts` — barrel re-export of all models
- `src/schema/<modelname>.ts` — table definitions with `drizzle-zod` insert schemas (no models definitions exist right now)
- `drizzle.config.ts` — Drizzle Kit config (requires `DATABASE_URL`, automatically provided by Replit)
- Exports: `.` (pool, db, schema), `./schema` (schema only)

Production migrations are handled by Replit when publishing. In development, we just use `pnpm --filter @workspace/db run push`, and we fallback to `pnpm --filter @workspace/db run push-force`.

### `lib/api-spec` (`@workspace/api-spec`)

Owns the OpenAPI 3.1 spec (`openapi.yaml`) and the Orval config (`orval.config.ts`). Running codegen produces output into two sibling packages:

1. `lib/api-client-react/src/generated/` — React Query hooks + fetch client
2. `lib/api-zod/src/generated/` — Zod schemas

Run codegen: `pnpm --filter @workspace/api-spec run codegen`

### `lib/api-zod` (`@workspace/api-zod`)

Generated Zod schemas from the OpenAPI spec (e.g. `HealthCheckResponse`). Used by `api-server` for response validation.

### `lib/api-client-react` (`@workspace/api-client-react`)

Generated React Query hooks and fetch client from the OpenAPI spec (e.g. `useHealthCheck`, `healthCheck`).

### `scripts` (`@workspace/scripts`)

Utility scripts package. Each script is a `.ts` file in `src/` with a corresponding npm script in `package.json`. Run scripts via `pnpm --filter @workspace/scripts run <script>`. Scripts can import any workspace package (e.g., `@workspace/db`) by adding it as a dependency in `scripts/package.json`.

## Argento changeover — status

**Phase 1 — branding (done)**
- Theme hue swapped green to red across `index.css` (light and dark mode)
- `dashboard.tsx`: GARMENT_COLORS, LOCATION_COLORS, and chart fallback fills recoloured
- `layout.tsx`: sidebar/nav active-state green to red, header gradient green to red, "BMA" / "Fabric WMS" labels to "ARGENTO" / "MMS", the "VERULAM" header badge removed
- Semantic status colours (OK/LOW/OUT, PASS/FAIL, gain/loss in stock take) deliberately left untouched

**Phase 2 — not started**
- Remove Transfers and CMT Fabric entirely (nav, routes, pages, backend)
- Remove remaining location fields/filters from Stock, Receive, and the dashboard's by-location views
- Fabric master data: fixed fabric type list, dye lot field (1-10), dye-lot-aware issuing logic
- Simplify roll fields to fabric name / metres / dye lot
- Customer field on orders: Mr Price / Isuzu / Hesto only

**Phase 3 — not started**
- New finished-goods kanban replenishment module (bays, cards, RAG status, per-customer dashboard view)
- Quality scorecard
- Real sign-in (single Admin role for now)
- Fabric pricing list update

**Known leftovers**
- `seed-data/rolls.json` and the other files in `seed-data/` are still Verulam's sample data and need replacing with Argento's real stock.
- `artifacts/fabric-wms/src/pages/issue.tsx` still references the Verulam, Durban and Umkomaas locations.
- `scripts/prepare-seed-data.js` is a one-off converter for a Supabase export from another client (Nkosi). Not used by Argento; delete once the seed data is replaced.
- `pnpm-lock.yaml` still holds orphaned `@supabase/supabase-js` entries. Run `pnpm install` in Replit and commit the refreshed lockfile.

Full spec: see Argento_MMS_spec.md (delivered separately, not yet committed to this repo).
