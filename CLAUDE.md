# BMA Demo MMS: context for Claude Code

Read this first. It is the whole picture of this repo so a new session does not have to rediscover it.

## What this is

The BMA factory system for clothing manufacturers, shown as a sales demo. Today it has fabric stores (MMS), Order Management, Production Robot, Costing and Settings. **It is being built out into a full factory ERP** (styles, sales, purchasing, trims, cutting, quality, maintenance, finished goods, invoicing, reports and a management health check) with reasons, standard-minute measurement and prediction in every module. The whole build brief is `docs/SYNC_ERP_PLAN.md`: read it before any work on that, and work one phase at a time in the order it gives. It opens with no sign-in, every visitor is an administrator and all data is fictional. It is shown to prospective clients (for example Beaches, a Cape Town manufacturer, was shown it on 2 November 2026).

It is a copy of the real client app, **Argento MMS** (GitHub `killerman6565/Argento_MMS`, a private repo), with a thin demo layer on top. **Since 15 November 2026 BMA is the product and Argento is left as it is** (Wian's decision). New work is built here, on the branch `sync-erp`; nothing is ported back to Argento unless Wian asks, and the Argento folder must not be touched. The old rule that the two stay carbon copies, developed in Argento first, is retired, so merging from Argento is no longer routine (see the last section).

Owner and user: Wian Kellerman (BMA). Ivania (Yvania Fakir) also works on this app and built the first End of shift page in the Replit copy.

## Branches and how code reaches the live demo

- GitHub: `killerman6565/BMA-Demo-MMS`. **`demo-update` is the branch the Replit app runs.** `main` is old. **`sync-erp` is the work branch for the ERP build** (cut from `sync-argento` at 59e2ac5, which equals `demo-update` at that point). Commit each phase there; only push to `demo-update` (`git push origin sync-erp:demo-update`) when Wian asks for a deploy, and give him the deploy steps in the format in his memory file `feedback-deploy-steps-format.md`.
- Live: `bma-demo-production-system.replit.app` (a private deployment).
- Flow: commit here, push to `demo-update` (`scripts/push-to-github.ps1`, which pushes the branch you are on to `demo-update` and checks the hashes), then in the Replit Shell run `bash scripts/replit-pull.sh` (it resets Replit to the same branch, installs, builds), then press Republish and read the migration box. It must not list dropped tables or columns.
- Anything done only inside Replit is lost on the reset except what is saved in the branch `backup-before-pull`. Do not edit code in Replit. If Ivania did, have her push it to a side branch first (`git push origin HEAD:some-branch`).
- Push only when Wian says to. Never put passwords, tokens or the production connection string in chat or in files.

## What differs from Argento (the demo layer)

These files are this repo's own. Everything else should match Argento.

- `artifacts/fabric-wms/src/lib/features.ts` and `artifacts/api-server/src/lib/features.ts`: `QMS_ENABLED = true` (switched on 16 November 2026 for Phase 6a, with the real names removed from its text) and `FACTORY_LOAD = false` here. Argento has both `true`. The two copies in this repo must agree.
- `artifacts/fabric-wms/src/lib/brand.ts` and `public/bma-logo.png`: BMA logo and `BRAND_NAME = "BMA"`. Visible text uses `BRAND_NAME`, never a typed company name.
- Demo mode: `lib/demo.ts` (both sides), `lib/session.ts`, `DEMO_MODE` checks in `App.tsx`, `layout.tsx`, `install-app.tsx`, server `app.ts`, `routes/index.ts`, `lib/authorization.ts`, `routes/users.ts`, `om/quality.ts`. `DEMO_MODE=0` and `VITE_DEMO_MODE=0` turn the sign-in back on.
- Colours: green instead of red (`index.css` and a few components).
- Seeding: `scripts/seed-demo.mjs` and `scripts/demo/*.mjs` (one cast of fictional customers, garments, lines and people). `robot/demoLosses.ts` adds demo lost time, quality and the reasons on short hours for the demo lines.
- Demo birthdays: `ref/demoBirthdays.ts` makes a calendar of made-up first names (one a week) the first time the demo asks for birthdays on an empty calendar, so the cake in the top bar always has someone to show.
- **Bundles** (Production Robot, Bundles): BMA only, not in Argento. `robot/bundles.ts` (server), `lib/bundlePrint.ts`, `pages/Bundles.tsx`, `pages/BundleRun.tsx`.
- `scripts/push-to-github.ps1` defaults to `demo-update`.

## What is deliberately not here

- (The QMS is now ON, see Phase 6a. Its starter lists are generic quality wording and were checked for real names; keep it that way when editing them.)
- Argento's real data and documents: `data/argento`, the Argento runbooks and hand-over documents, any real staff, customer or operator names. Never copy these in when syncing. `FACTORY_LOAD` is off because that loader reads `data/argento`.
- If a real client or person name turns up in a file here, replace it with a fictional one (see `scripts/demo/cast.mjs`).

## Bringing in Argento's changes (retired for now)

The steps below were for keeping the two apps identical. Since BMA became the product they are not routine: do not merge from Argento unless Wian asks, and if he does, expect conflicts in every module the ERP build has touched. Kept for reference.

Argento is a remote called `argento` (`git remote add argento https://github.com/killerman6565/Argento_MMS.git`). The last sync is recorded as a merge, so a normal merge now only brings what changed since:

1. `git fetch argento main`, then `git merge argento/main`.
2. Conflicts should only be in the demo layer files above. Resolve to Argento's side except for the demo lines. If a file Argento added mentions a company name, use `BRAND_NAME`.
3. Remove anything Argento added that must not be here (see above): `git rm -r data/argento docs/ARGENTO_* docs/HANDOVER_STEPS.md` and similar.
4. If a shared file now needs a switch (a new QMS entry point), gate it with `QMS_ENABLED` and make the same change in Argento so the two stay identical.
5. Check before pushing: every changed `.ts` and `.tsx` parses, and every import points at a real file and export (the scripts used for this were small Node scripts around the `typescript` package; there is no full type check available locally, so the Replit build is the real test).

The first sync (5 November 2026) used a three-way merge against Argento commit `ec6fadd`, the version the demo was first copied from (29 October). That is why the history now shares a base with Argento.

## Working style Wian expects

Plain language a smart non-expert can read, UK English, no em dashes, short paragraphs, say plainly what is untested. Give evidence for claims and flag uncertainty. Give exact commands for anything Wian has to run, each in its own code block. Do not say something works if it has only been syntax-checked.

## State at 5 November 2026

- Everything in Argento (to commit 5a948c2) is merged here except the QMS. End of shift works as in Argento: lost time by reason as minutes and operators affected, a "Why?" on hours below the green line (Enter scores), quality entered once, OEE on the robot dashboard.
- Bundles and their links to orders, lines and End of shift have only been syntax-checked, not run. Numbering was checked against a real bundle summary: 308 units in size 5-6 in bundles of 10 gives bundles 001 to 031 with 031 holding 8; the next size starts at 032.
- Nothing has been run in Replit yet since the sync. First thing to do on a new session: pull, build, open Production Robot, End of shift and Bundles, and fix what shows.
- Camera scanning for bundles: the Camera button reads the barcode or the QR code on a ticket (it uses the browser's BarcodeDetector, so Chrome or Edge on Android and some desktops; not Safari on an iPad). The QR code is a link, so on an iPad or phone the ordinary camera app opens that bundle in the app instead. Untested on a real device.
- Bundles are now linked: a run can be started from an order (fills style, PO, customer, colour and the cut quantity, which has no size split on the order) and tied to a line (`bundle_runs.line_id`, in `scripts/dev-sync-bundles.sql`). `GET /bundles/day?line=&day=` gives what came off that line that day (SA time); `components/BundleScans.tsx` shows it on End of shift (button fills units checked and rejects) and on Enter scores (cross-check, by hour). The run page checks the order's cut quantity against the run. These are BMA-only edits to `EndOfShift.tsx` and `Entry.tsx` (one import and one element each): keep them when merging from Argento. Still not built: importing jobs from the factory's own planning system (they use Sync and asked about a CSV import).
- `production-oee.patch` and `production-system-src.tar.gz` were leftovers from Replit publish commits; they were removed from git on 29 November 2026 (the code was already in the tree) and are ignored.

## State at 15 November 2026 (ERP build)

- Hand-over for another computer or session: `docs/HANDOVER.md` (read it first). Running log: `docs/BUILD_LOG.md`. Database: `docs/DATABASE.md` and the generated `docs/DATABASE_SCHEMA.md`.
- From 15 November 2026 the build may be continued on another computer by another Claude Code session; the one writer for `sync-erp` is whoever the hand-over says (see `docs/BUILD_LOG.md`).
- Plan: `docs/SYNC_ERP_PLAN.md` (the progress table is at the end of this section; update it at the end of every phase).
- Phases 0 to 9 are all done on `sync-erp` (see the notes after the table). Task 0 (the orders request flood) is fixed.
- Tooling (set up on 15 November 2026): see "Working locally" below.
- Rules for every phase: additive migrations only (`artifacts/api-server/migrations`), keep every existing endpoint shape, a seed step for every new document, a print template and a capture-from-paper path for every capture screen, a reason list for anything that can go off process, and the existing look (reuse `Layout`, hubs, `brand.ts`, `openAndPrint`).

| Phase | Status |
|---|---|
| 0 Repo prep | done |
| 1 Stores to Postgres | done (16 Nov 2026) |
| 2 Masters, styles, sales, job fields | done (16 Nov 2026), apart from the items listed under Phase 2 notes |
| 3 Shift calendar and standard-minute efficiency | done (16 Nov 2026), apart from the items listed under Phase 3 notes |
| 4a Critical path at Sync level | done (16 Nov 2026) |
| 4b Planning board and prediction | done (16 Nov 2026), apart from the items listed under Phase 4 notes |
| 5a Items, ledger, purchasing, GRV | done (16 Nov 2026), apart from the items listed in the build log |
| 5b Trims | done (16 Nov 2026), apart from the items listed in the build log |
| 5c Cutting, bundles, recuts | done (16 Nov 2026), apart from the items listed in the build log (bundle scan verbs and prediction method 1 are not built) |
| 5d Returns, RTV, adjustments | done (16 Nov 2026), apart from the items listed in the build log |
| 6a Quality | done (16 Nov 2026), apart from the items listed in the build log |
| 6b Maintenance | done (16 Nov 2026), apart from the items listed in the build log |
| 7a Finished goods and despatch | done (16 Nov 2026), apart from the items listed in the build log |
| 7b CMT and invoicing | done (16 Nov 2026), apart from the items listed in the build log |
| 8 After-costing, reports, Today, Management, AI, Sync import | done (17 Nov 2026), apart from the items listed in the build log |
| 9 Kiosk and paper completion | done (17 Nov 2026), apart from the items listed in the build log |

### Phase 0 notes (15 November 2026)

Done and checked:
- New migration runner: `artifacts/api-server/src/lib/migrate.ts` applies `artifacts/api-server/migrations/*.sql` once each at start-up (embedded in the bundle by the `.sql` text loader in `build.mjs`; list them in `src/migrations/index.ts`). First file: `0001_foundation.sql` (user_roles, stations, audit_log, attachments, reason_codes, doc_numbers, health_thresholds). `node scripts/dev-sync-all.mjs` rewrites `scripts/dev-sync-all.sql` for the Replit SQL step. Run twice on a real Postgres and on a restart: nothing re-applied.
- `lib/pg.ts` (shared pool, NUMERIC and BIGINT as numbers for that pool only), `lib/permissionMap.ts` (17 roles, permission strings), `lib/userRoles.ts`, `requirePerm(perm)` in `lib/authorization.ts` (passes everyone in the demo), `lib/audit.ts`, `lib/docNumbers.ts` (`nextDocNo("PO")` gives PO-00001), `/api/reasons` (read for anyone, write for admin), `/api/attachments`, `/api/admin/roles`, `/api/admin/user-roles`, `PUT /api/admin/users/:id/roles`; `/api/auth/permissions` now also returns roles, perms and stationId. Web: `usePerms()` and `<Can>` in `lib/permissions.tsx`, `components/attachments.tsx` with `lib/uploadFile.ts`.
- Wording: the Order Management menu says Jobs and Late jobs; the stores page says Issue by cut sheet. Labels only; the data is unchanged.

Not done or only partly done (do these when the module they belong to is built):
- `reason_codes` is created but empty. The existing lists (late reasons, lost time reasons, defect types) still live where they were and are NOT yet read from it. Move each module onto it when that module is next touched.
- Module bands: `ModuleDef.band` is set on the four modules, but the home grid is not yet grouped into Plan, Make, Move, Money. Do that when there are more modules than fit one row.
- `Attachments` is not mounted on any page yet (the job page in Phase 2 will use it). Its API was tested; the upload to object storage was not (no storage locally).
- `requirePerm`, `usePerms` and the roles endpoints were tested in demo mode and by unit checks on the permission map only. The 403 path with real Clerk sign-in has not been run.
- The kiosk (`operator` role, stations) has a table and a role, no screens yet (Phase 9).

Found in Phase 0 and fixed afterwards:
- The browser called `/api/om/orders` about 100 times a second on every `/om` page. Cause: `useAuth()` (`modules/om/contexts/AuthContext.tsx`) built a new user object on every render, which restarted `SyncProvider`'s sync on every render. Fixed 16 November 2026 (about 700 requests in 6 seconds before, 1 after, measured on a production build). Argento almost certainly has the same fault; it was not touched.
- `/api/dashboard/metrics` returned 500 locally because the stores data came from Replit's key-value store. Fixed by Phase 1.

### Phase 1 notes (16 November 2026)

Done and checked:
- The fabric stores data is in Postgres: `migrations/0002_stores.sql` (rolls, roll_history, receivings, deliveries, cut_sheets, transfers, discrepancies, claims, fabric_prices, stores_settings, id_counters, warehouses, locations). Each table keeps the whole record in a `data JSONB` column plus copies of the filtered fields as columns, so every endpoint returns the shape it always did. The layer is `artifacts/api-server/src/lib/stores/` (renamed from `lib/replitdb/`); the `*Db` modules keep their method names; `lib/claimsDb.ts` is new. `@replit/database` is out of the API; the root keeps it for `scripts/backup.js` and `scripts/migrate-kv-to-pg.mjs`.
- On a fresh Postgres with no Replit, `node scripts/seed-demo.mjs ref om robot costing mms` runs with no FAIL lines; all 16 stores pages open with no page errors or failed calls; `/export/all` counts equal the table counts; `scripts/local/check-kv-import.mjs` proves the migration script's column mapping equals what the API writes. Details and what was not checked: `docs/BUILD_LOG.md`.

Not done or not checked:
- `scripts/migrate-kv-to-pg.mjs` has never read a live Replit store (it only exists on Replit). Record shapes are still read from code, not from real Argento data.
- `rolls` does not yet have `item_id`, `po_line_id`, `grv_id`, `warehouse_id`, `status`, `lot` (Phase 5a adds them with the items table). The cutting jobs table `cut_sheets` has only the old document shape; Phase 5c adds its columns.
- The Replit publish migration box was not seen: check it is empty after this phase (see the log for the one risk, an existing table with a clashing name).

### Phase 2 notes (16 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- Server: migrations `0003_masters`, `0004_jobs`, `0005_order_units_position` (the runner makes sure the older `orders` table exists first); `ref/resolve.ts` (name to id, with a one-off `backfillMasters()`); `om/jobs.ts` (units per colour and size, `PUT/GET /api/om/jobs/:id/units`, `GET /api/om/jobs/:id/summary`); routers `/api/plm` (Styles) and `/api/sales`; seed sections `plm` and `sales`. See `docs/DATABASE.md` (Jobs, colours and sizes).
- Web: new modules **Styles** (`/styles`: list, style page with Details, Colours and sizes, Bill of materials, Measurements, Samples, Jobs tabs, printable tech pack, range plan, seasons, sizes and lists) and **Sales** (`/sales`: order book, customers, enquiries and proposals with lost reasons, price lists); `components/JobSummaryCard.tsx` (one card for a job, used as the **planning board hover** in `robot/pages/Plan.tsx`) and `components/JobSizesDialog.tsx` (colours and sizes, opened by the ruler button on every row of the Jobs list); shared pieces in `components/erp.tsx` and `lib/erpApi.ts`.
- Proven on a fresh database (all seven seed sections, no FAIL lines, second run skips), on an upgrade of an existing database, by endpoint check scripts and by driving every new screen in headless Chromium against a production build.

Not done or only partly done:
- Settings, Organisation is a page in the Styles module (`/styles/organisation`), not a tab in the central Settings page. The reason lists (Settings, Reason lists) are still only the API (`/api/reasons`); the lost-quote reasons are made by the seed.
- The job summary's prediction is only a delivery-date rule (late, at risk, on track). The real prediction is phase 4b, in the shared calculation package of phase 3.
- The Jobs page shows the ruler button for sizes; the old edit form for a job still lets someone type an ordered quantity, which the size matrix overwrites on a sized job (the form was not changed to make it read-only).
- The costing push still does not create a style, BOM and sized job (plan phase 8). The Sales order book only shows value where a job's sizes carry a selling price (none do yet), and sales orders by SKU arrive in phase 7a.
- Permissions (`styles.*`, `sales.*`, `jobs.*`) are on the routes but, as everywhere, everyone passes in the demo; the 403 path was not run. `ModuleDef.roles` does not hide the new modules yet.

### Phase 3 notes (16 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- **Shared package `lib/production-calc`** (`@workspace/production-calc`, pure TypeScript, used by the API and the web app, 17 tests: `cd lib/production-calc && npx -y pnpm@10 run test`): `shift.ts` (patterns of hourly slots with start, end and breaks, the week, holidays, overrides, `shiftFor(shift, day, lineId)`, validation, the migration from the old slot list), `calendar.ts` (working days), `efficiency.ts` (the one formula), `targets.ts` (slot targets scaled by slot length).
- **The one efficiency formula:** earned = units x SMV; present = operators at work over the hours scored (roll call, else the headcount in Line setup, flagged as `run`); off-standard = lost operator minutes for reasons flagged outside the line's control; **on standard = earned / (present - off-standard)**, gross = earned / present. Written to `robot_dash_daily` (`present_minutes`, `off_standard_minutes`, `shift_minutes`, `scored_minutes`, `present_source`) by `snapshotLine`, and worked out again for any range by `POST /api/robot/ext/rebuild`.
- **Shift calendar** in `robot_config.shift`: a fresh database gets Monday to Thursday 07:00 to 16:00 (510 minutes, nine slots, tea and lunch breaks) and a short Friday to 13:00 (345 minutes, six slots); a database that already has settings is migrated from its old slot list with nothing changed. `GET/PUT /api/robot/shift`, `GET /api/robot/shift/day`. The old flat `slots` and `holidays` are still served.
- **Downtime at the line** (`robot_downtime`, `/api/robot/downtime`): start and stop buttons on Enter scores; the minutes flow into End of shift's lost time (`robot_losses.reviewed` stays false until a supervisor saves).
- Screens: Board and TV (headline and colours on standard minutes, gross and units beside it, the day's own hours), Enter scores (the day's hours, slot targets, stoppage buttons), End of shift (minutes at work, gross, on standard, pre-fill banner), Dashboard (one denominator, goal from the shift minutes, loss tree with rand value at the Costing minute rate), History (day's own hours), Settings (a Shift patterns editor replaces the slot labels), the printed hourly sheet (rows from the day's pattern), a People module (`/people`: roll call, skills matrix, operator minutes).

Not done or only partly done:
- The default shift is a sensible starting pattern, **not the factory's real timetable** (plan Part 12 asks Wian for it): set it in Settings, Production robot, Shift patterns, then "Apply to the last 90 days".
- Morning, Huddle, Setup (apart from the hourly sheet), Plan and Factory still use the old planning minutes (`robot_run.minutes`, 480 by default) for their targets; the Order plan calendar still reads Monday to Friday plus the holiday list, not `shiftFor`. They were not moved onto the shift calendar.
- Seeded history takes its "present" minutes from the headcount in Line setup (`present_source = run`), because the demo roll call does not place people on lines. `attendance` is exercised by the roll call tests only.
- Line-level shift overrides (`lineOverrides`) and day overrides are supported by the package and the API but have no screen; only patterns, breaks and the week are edited.
- `minutes_missed` is accepted by the roll call API; the Morning and Roll call screens have no field for it yet.
- Downtime does not open a Maintenance breakdown yet (phase 6b); the "operator" kiosk role is phase 9. The TV feed gained one read-only endpoint (`/robot-public/minutes`, same key).
- Efficiency by operator and by style or job (plan 5.9) is not built; the operator page shows balance minutes only.

### Phase 4 notes (16 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- **4a critical path**: migration `0007_critical_path`; one step list with owners, calendars (South Africa, China), working-day lead times and templates per category as overrides (**no primary key change was made**); `lib/production-calc/src/schedule.ts` gives target and projected dates (proven equal to the old calculation); `om/cpSync.ts`; pages Job steps, Overdue and late reasons, Critical path setup under the OM menu's Critical Path group.
- **4b prediction**: `lib/production-calc/src/predict.ts` (29 package tests), migration `0008_prediction` (`prediction_log`, `line_changes`), `om/prediction.ts` (nightly 02:00 SA run, `POST /api/om/predictions/run`, `GET /api/om/jobs-at-risk`, `GET /api/om/predictions/:id`, accuracy summary), the job summary and planning hover card use it, a Jobs at risk page, `robot/lineChanges.ts` and a Line changes page (changeover minutes flow into End of shift as a Style changeover stoppage).

Not done or only partly done:
- Accuracy has not been measured against real outcomes (a new demo has no history). The prediction's lead-time constants (two working days from materials to sewing and two for finishing) are guesses.
- Prediction by scanned bundles (needs 5c), the "quality" cause (needs 6a) and per-stage ETAs are not built.
- Planning board extras from the plan (vendor rows, styles-to-plan panel, periods, inactive lines, out-of-bounds, offline items, minute bars, write-back) are not built.
- The Phase 3 browser script is not rerunnable on one database and its TV step needs `ROBOT_TV_KEY=testkey-0123456789abcdef`; one Phase 3 rebuild check failed once and was not explained.

### Phase 5 notes (16 November 2026)

Done and checked (details per sub-phase in `docs/BUILD_LOG.md`):
- **5a**: items, the stock ledger (`stock_txns`, posted from roll history so ledger equals roll balance), purchasing (POs and PPOs with VAT, approve then issue, revisions, requirements per job, ASN, GRV), vendors and scorecard, valuation. Modules: **Purchasing** (`/purchasing`), plus Items, Stock ledger and Valuation in Materials.
- **5b**: **Trims** (`/trims`): lots with labels, receive, requisitions from a job BOM, issue by scanning, returns, stock take, shortages. Migration `0010_requisitions`.
- **5c**: **Cutting** (`/cutting`) over the existing cut sheets (JC-): made from a job BOM, units cut rolled into the job, lays by roll, recuts with cost, bundles from the cut sheet, cutting board, bundles waiting, fabric utilisation. Migration `0011_cutting`. Two small hooks in `routes/jobs.ts` (issue and close).
- **5d**: returns to vendor, adjustments with approval (quantity, cost, stock take), warehouse transfers, sales of material, ledger reconciliation, all on `/api/stock` (`stock/ops.ts`) with pages in Materials. Migration `0012_stock_operations`.
- Migrations 0009 to 0012. Seed sections `purchasing`, `trims`, `cutting`, `stockops` run after `mms` (the order is in `scripts/seed-demo.mjs`; `mms` no longer runs last).

Not done or only partly done:
- Bundle events and the new scan verbs (reject reasons, split, lost, reissue, subset ticket), scan-driven scores and prediction method 1 (5c); PO import, put-away, a picking list in the factory's layout (5a); no four-eyes rule on adjustments; cost adjustments do not restate history (5d).
- Real handhelds, cameras and printers were not tried; the Replit build and publish migration box have not been run for any of Phases 1 to 5.
- Permissions strings are on every new route but everyone passes in the demo; the 403 path was never run.
- (Explained and fixed in Phase 7a: the Phase 3 rebuild check failed only because `GET /api/robot/ext/dash` had no tie-break in its ORDER BY, so same-day rows came back in a different order after a rebuild. The rows were always identical.)

### Phase 6 notes (16 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- **6a Quality**: the QMS is switched on (`QMS_ENABLED = true`, both copies) after real names were removed from its text; new module **Quality** (`/quality`): insights (Pareto, DHU by line, reject % by style and customer, extended cost of poor quality), defects on bundles, measurements against a style's spec, AQL audits (a failed audit blocks shipment: `GET /api/quality/aql/status`, shown on the job summary card). Shared `lib/production-calc/src/aql.ts`. Migration `0013_quality`.
- **6b Maintenance**: module **Maintenance** (`/maintenance`): machines with asset numbers and moves, breakdowns reported from the line (Enter scores has a "Machine broke down" button) and closed by the mechanic (the minutes go into lost time as "Machine breakdown"), the service schedule, the downtime dashboard. Migration `0014_maintenance`.
- Seed sections `quality` and `maintenance` run after `cutting`.

Not done or only partly done:
- Defects are logged on the Quality screen, not from the bundle scan screens; DHU is by line only (defects by operator are listed but units are not recorded per operator).
- The AQL block has nothing to stop until shipments exist (Phase 7a). Customer returns by reason and supplier fabric quality are not on the new insights page.
- No mechanic or operator kiosk sign-in yet (Phase 9); the signature is a typed name.
- Real names still in code outside the quality system: `om/controlPanel.ts` (a real retailer's on-order loader) and `om/storage.ts` (a real person's email as a seeded admin). Remove before the demo is shown outside the company.

### Phase 7a notes (16 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- Migration `0015_finished_goods`; SKUs (`fg/skus.ts`, one per style, colour and size, made on demand), sales orders and allocation (`sales/orders.ts`, with an import that reads a customer's file through their own codes), finished goods (`fg/index.ts`, `/api/fg`): receipts, stock by SKU, grade and bin on the one ledger, picks, cartons packed by scanning, shipments (signature, **blocked by a failed AQL audit**, marks the job Dispatched), customer returns, counts and moves, a report.
- Web: module **Product stock** (`/fg`), and in Sales: **Sales orders** and **Customer codes**. Seven printed documents in `lib/fgForms.ts`. Seed section `fg` runs after `quality` (and `stockops`).
- 58 server checks and a 9-group browser script pass; every earlier script passes on a fresh seeded clone.

Not done or only partly done:
- No real scanner, label printer or handheld was tried. No put-away step, pallets, ASN or EDI, or customer-specific carton labels.
- Shipping does not invoice yet (`qty_invoiced` stays 0): that is Phase 7b.
- The old eKanban "Dispatch" page (MMS, stock by customer product) is still there; the plan says to retire it, left for Wian to decide.
- Permission strings are on the routes but everyone passes in the demo; the 403 path was not run.

### Phase 7b notes (16 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- Migration `0016_finance`; CMT operations with signed issue and return notes (trim lots on the ledger as stock at the contractor, units by size), invoices out from shipments (VAT 15%, customer terms, credit notes, payments, void), bills in **matched against received quantities and order prices or CMT returns and agreed rates** (out of tolerance is held as disputed with a reason; a bill must be approved before it is paid), receivables and payables ageing, statements, remittance advice, accounting CSV. Server `finance/` (`/api/finance`).
- Web: module **Invoicing** (`/finance`), six printed documents in `lib/financeForms.ts`. Seed section `finance` runs after `fg`.
- 99 server checks and a 9-group browser script pass; every earlier script passes on a fresh seeded clone.

Not done or only partly done:
- No real accounting-package link (CSV only, columns not tried in Sage or Xero), no foreign-currency conversion, no bank file or reconciliation.
- After-costing, job margin and the minute-rate trend are Phase 8.
- Permission strings are on the routes but everyone passes in the demo; the 403 path was not run.

### Phase 8 and 9 notes (17 November 2026)

Done and checked (details in `docs/BUILD_LOG.md`):
- **8** After-costing per job (`finance/aftercost.ts`, costed from the proposal or bill of materials against cut lays, ledger, line-days, bills and recuts, with a cause per bucket), the costing push now carries the proposal onto the job, 37 reports with one grid and saved views (`reports/`, Reports module), the health check, Today by role (now the home page) and the weekly pack (`mgmt/`, Management module), the read-only AI endpoint (`ai/`, needs `AI_API_TOKEN`) and the Sync JobMasterTracking import (`om/syncImport.ts`, sample in `docs/sample-sync-jobs.csv`). Migration `0017_reports`.
- **9** Kiosk stations and one tablet screen per station kind (`modules/kiosk`), the operator lock, eleven more paper templates (`lib/floorForms.ts`) and a Paper register page, the clock file import, role-filtered modules and a home grid by band.
- Server scripts for 8a (32 checks), 8b (46), 8c (42), 8d (36) and 9 (22), and browser scripts for 8, the Sync import and 9, all pass; every earlier script passes on a fresh seeded clone.

Not done or only partly done:
- The operator lock and the role filter have not been run with a real sign-in. Permission strings are on the routes but everyone passes in the demo; the 403 path was never run.
- No real scanner, printer, tablet or Sync file was tried. The AI endpoint was only tried with a made-up token.
- The Replit build and the publish migration box have not been run for any phase. Phases 1 to 9 are only on `sync-erp`.
- Real names still in code: `om/controlPanel.ts` and `om/storage.ts` (see Phase 6 notes). The old eKanban Dispatch page is still there.
- Still guesses: the default shift timetable, the prediction's lead-time constants, the accounting CSV columns, Sync's status mapping.

### Round 2 notes (17 November 2026, after Wian's answers)

Done and checked (details in `docs/BUILD_LOG.md`, the last entry):
- **Shift timetable is dynamic**: per weekday patterns (weekends too), up to 24 slots, shifts past midnight, rotations (4 on 4 off) for the factory or one line, one-off days, a four-week preview in Settings, Production robot. Plan, Morning, Huddle, Setup and the order plan calendar read it (`planCalendar.ts` takes the shift config); night shifts belong to the day they started (`productionDay`).
- **Settings, Business rules** (`appSettings.ts`, `/api/app-settings`, migration 0018): lead times for the prediction, invoice default (issued or draft), base currency and exchange rates, accounting package (plain, Sage, Xero), second approver for big bills, after-costing basis (cut, shipped or both) and rate basis (present or on-standard minutes). Defaults live in code.
- Draft customer invoices, invoices in another currency, Sage and Xero export layouts, after-costing on units cut and shipped side by side.
- Real names are out of the code. Kiosk: a supervisor picks their line once; the line tablet asks why an hour was short. Capture from paper (`/robot/quick`): hours, rejects and lost time as separate blocks.
- Seed sections `shifts` (extra patterns, one Saturday on) and, in `finance`, rates plus a dollar invoice and a euro draft.
- **The plan for what comes next is `docs/ROUND3_PLAN.md`** (scoped 17 November 2026 from a measured audit of the app and Wian's direction). Work its phases R0 to R17 in order, one at a time (Part 9). **R0 comes first: the published app is very slow and loads only part of the data** (Wian's review, Part 8.1, with the measured cause: job-by-job query loops multiplied by the distance to the production database, too many connections and cold starts). R1 is the rest of the speed work (the target is one site with 1,300 employees and 30 lines); R2 is navigation, help on every page and printing; then one home for every fact, daily facts and dashboards before new features. Garment manufacturers only; no mills. Background material Wian supplied for that scope is not in the repository: never name, quote or refer to it, or to any client or person from it, and never build a maturity, assessment or evidence page.
- Earlier note of the direction (Wian, 17 November 2026): `docs/NEXT_ROUND.md`. The aim is for each module to follow how a factory really works (the process, the measurement, the insight) rather than copy Sync; asset care (failure modes, machine QR codes, repeat offenders, critical spares) is the worked example.

Still open: the Sage and Xero columns were not tried on a live company; the operator lock, role filter and second-approver rule have not been run with real sign-in; no real scanner, printer or tablet; everything to this point was pushed to `demo-update` on 17 November 2026 at Wian's request, but the Replit pull, build, publish and migration box are his steps and their result is not known here yet (see R0 in the plan).

### Round 3 notes (17 November 2026: R0 to R17 built)

The whole of `docs/ROUND3_PLAN.md` that could be built without real hardware or real customers is built on `sync-erp`, in the order of the plan; the full account, with what was not proved, is the last entry of `docs/BUILD_LOG.md`. In short:
- **Speed and facts (R0, R1, R3, R4):** one pool and a readiness gate; a scale seed and budgets (`docs/PERFORMANCE.md`); stored answers (`lib/snapshot.ts`) and daily facts tables (`job_facts`, `kpi_daily`, `bundle_day`); one home for reasons, planning efficiency, customer terms and machines; Settings in seven groups.
- **Finding your way (R2):** department menu, pinned, Back and Help on every page (`lib/help.ts`, `lib/help2.ts`; `node scripts/check-help.mjs` must pass), a web app manifest.
- **Making the factory talk (R6, R7):** the calls spine (`calls/`, module `/calls`), the handover queue, the order progress bar.
- **How the work is done (R8 to R13):** operation bulletin on the style, planning load, asset care, flow and bundle verbs, daily management (module `/daily`), the quality loop.
- **Planning, cash and customers (R14, R15):** projections, S&OP, plan against actual, penalties, cash cycle, sourcing (`sop/`); the customer portal (`portal/`, web `/portal`, factory side in Sales, Customer portal and on each job). **Off by default** (`portal.enabled`); read the portal security rules at the top of `portal/index.ts` before changing anything there. A new endpoint under `/api/portal` must build its answer field by field and filter by the customer id.
- **People, safety, utilities (R16):** `workforce/`, `safety/`, `utilities/`; carbon factors are placeholders until someone marks each checked.
- **Phone and floor (R17):** card tables under 640 px, a phone bar, an offline queue (`lib/offlineQueue.ts`) with server-side idempotency (`middlewares/idempotency.ts`). Only writes listed in `QUEUEABLE` may wait; add a path there only if sending it late is safe.
- Migrations 0020 to 0031. Seed sections added to `scripts/seed-demo.mjs`: `bulletin`, `assetcare`, `flow`, `qualityloop`, `daily`, `sop`, `portal`, `workforce`, `safety`, `utilities`. A database that starts empty boots with no errors and seeds with no FAIL lines.
- Checks are in `scripts/checks/` (see its README). Run each on a freshly cloned seeded database. Every costing consumer must read `effectiveFactory()` (costing/index.ts), never the raw `costing_settings` row.

Still open (nothing below is hidden: it was either not built or could not be proved here):
- No real phone, tablet, scanner, label printer or camera has been used. The offline queue was proved by taking a browser offline.
- The portal's production sign-in path and the portal-only lock were not tried with a real sign-in. The Replit pull, build, publish and migration box are Wian's steps and nothing after 17 November midday has been seen there.
- Not built: per-stage ETAs and prediction from scanned bundles; the planning board extras (vendor rows, styles-to-plan panel, periods, inactive lines, out-of-bounds, offline items, minute bars, write-back); defects by operation; OEE by machine; efficiency by operator and by style; line and day shift override screens; a table-or-chart toggle on reports and Invoicing charts; a goal tree on Today; an automatic clean-up of old high-volume rows (scans, attendance) into monthly totals (not needed at this size); mechanics in critical skills cover; 5S findings feeding the actions list; JobLink on every order number; consolidating the 13 print templates. The old eKanban Dispatch page is still there for Wian to decide.
- Emission factors, the default shift timetable, lead-time constants, accounting CSV columns and Sync's status mapping are still guesses.

### Round 4 notes (20 November 2026: menu, assistant, value chain, backups, hardening)

Full account in the last entry of `docs/BUILD_LOG.md`; running the live app and its limits in `docs/OPERATIONS.md`.
- **Menu:** the left menu lists modules only; the module's pages are tabs across the top (`components/NavTabs.tsx`, a tab that holds several pages opens a list); departments open and close and the menu remembers which (localStorage `bma-menu-closed`); inside a module only that department is open at first; the open module scrolls to the top of the menu; Ctrl-K finds any page (`components/CommandPalette.tsx`, built from the same page lists). `HUBS_BY_MODULE` in `layout.tsx` is the one list of a module's pages. `adminOnly` on a module (`shell/modules.ts`) hides it from everyone but administrators.
- **AI assistant** (`assistant/`, a page under Management, `/mgmt/assistant`): administrators only (`requireAdmin`), off until the notice is accepted (`assistant_consent`), read-only tools in `assistant/tools.ts` (add a tool only if it reads), every answer logged with tokens and rand cost (`assistant_usage`), monthly cap in Settings. `ASSISTANT_MOCK=1` runs a scripted stand-in for tests. **Never tried against Replit's live AI service.** It uses Replit AI Integrations (the OpenAI-style variables Replit sets for the app, `AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY`), not Claude or any other provider: Wian's decision. Model name is a Setting. `r19` tests the call path against a stand-in.
- **Value chain** (`chain/`, Planning board, Value chain tab): the stage of each job comes from the records (`om/thread.ts` timelines); a job with no records is placed by its typed status; delivery is the one thing a person confirms (sets `orders.actual_date` and marks shipments delivered). Allowed days per stage are in `value_chain_stages`.
- **Backups** (`backup/`, Settings, Backups, `scripts/restore-backup.mjs`): weekly (Friday 18:00 SA) and on demand, streamed, one consistent snapshot, definitions stored so a restore can make missing tables.
- **Hardening:** one error handler (`app.ts`) so bad input is a 400 or 409 with a plain message and never a stack trace; `fail()` maps database input errors the same way; NUL characters are refused. `scripts/load/abuse.mjs` must stay at 0 bad.
- Migration 0032. Seed sections `chain` and `backup`. Checks: `r18-assistant-chain-backup.mjs` (start the server with `ASSISTANT_MOCK=1` and `BACKUP_DIR`), `p22ui`, `p23ui`.

### Round 5 notes (20 November 2026: tabs, bill allocation, dashboards, tablet mode)

Full account in the last entry of `docs/BUILD_LOG.md`.
- Tabs are grouped per module (`modules/*/hubs.ts`); the dropdown is drawn on the page (portal), not inside the strip. Utilities live in Management (`/mgmt/utilities`; moved back from Maintenance on 25 November 2026, the old `/maintenance/utilities` addresses redirect). Rand-value pages are linked from Invoicing, Costs and cash.
- Bill lines can be allocated (migration 0033): a utility line makes the meter reading and a waste line the waste entry, so the bill is the one place that cost is captured. Void removes them.
- Dashboards: bars, tiles that fill the row, no repeat of the first page's own figures (`OVERVIEW_FIRST` in `layout.tsx`).
- Tablet mode: `modules/kiosk/tablet/`. Build every new floor screen from `ui.tsx` (one screen, no scroll, picture first). `p26ui.cjs` must keep passing at the three tablet sizes. Station kinds now include `store` and `workshop`.

### Round 6 notes (21 November 2026: camera, minute rate, job flow, languages)

Full account in the last entry of `docs/BUILD_LOG.md`; the maps are `docs/DATA_MAP.md` and `docs/PROCESS_MAP.md`.
- **One minute rate:** `costing/rate.ts` (`factoryRate()`, `effectiveFactory()`), `GET /api/costing/rate`. Never work a minute rate out anywhere else. Cost categories are the cost lines; Bills in allocates to them. Bills recommend, they never apply unless a category is ticked to follow them.
- **Job flow (was Value chain)**: the board, the critical path and the records are one thing. Dates from records, a card moved forward asks for what the steps need (`chain/cplink.ts`, `components/JobMoveDialog.tsx`). Do not add a second place to type a step date.
- **Capture rule:** one tap to start, the end is inferred, ask why only when well over (cutting flow is the worked example).
- **Camera:** `lib/codeReader.ts` (BarcodeDetector, else zxing). **Languages:** `lib/i18n.ts`; the African-language wording is a draft until a speaker has checked it.
- Migrations 0033 to 0036. Checks `r20` to `r22`, `p25ui` to `p29ui`.

### Working locally (Windows, no Replit)

The set-up below is scripted now: follow `docs/HANDOVER.md` section 3 (`scripts/local/fetch-natives.mjs`, `scripts/local/start-pg.cjs`, `artifacts/fabric-wms/vite.local.config.ts` is committed). The notes here explain why.

- Install: `npx -y pnpm@10 install --frozen-lockfile` in the repo root (pnpm 9 fails on the lockfile). The workspace overrides remove the non-Linux native packages, so the web build needs three Windows binaries added by hand to `node_modules` (not committed): `@rollup/rollup-win32-x64-msvc@4.59.0`, `lightningcss-win32-x64-msvc@1.31.1` and `@tailwindcss/oxide-win32-x64-msvc@4.2.1`, unpacked into the matching folders under `node_modules/.pnpm/<package>/node_modules/` (`npm pack`, then `tar --force-local -xzf <file> -C <folder> --strip-components=1`).
- Typecheck: `pnpm typecheck` does not pass on the original code (34 API and 46 web errors). Use `node scripts/tc-diff.mjs`: it prints only errors that are new compared with `scripts/typecheck-baseline.json`. Fix errors in the baseline only by fixing the code, then `--update`.
- Database: there is no Postgres on the PC. An in-process one works: `npm install embedded-postgres` in a scratch folder (not the repo), start it on port 54329, then run the API with `DATABASE_URL=postgres://postgres:<any password you set>@127.0.0.1:54329/bma PORT=8091` (`node artifacts/api-server/build.mjs`, then `node artifacts/api-server/dist/index.mjs`). Seed with `API=http://localhost:8091 node scripts/seed-demo.mjs ref om robot costing mms` (the stores seed works on plain Postgres since Phase 1). On a Linux machine with PostgreSQL 16 installed there is no need for `embedded-postgres`: `pg_ctlcluster 16 main start`, set a password for `postgres`, `createdb bma`.
- Browser checks: use a production build, not the Vite dev server (the browser pane once ran out of connections on the dev server). Check the preview log says port 5191: a leftover server on that port makes Vite move to another port without warning. A local-only `artifacts/fabric-wms/vite.local.config.ts` (in `.git/info/exclude`) adds the `/api` proxy to port 8091: `vite build --config vite.local.config.ts` then `vite preview --config vite.local.config.ts` with `PORT=5191`.
- Shell tip: a heredoc that contains an apostrophe in a comment can make the whole command fail in this environment. Keep comments in new files free of apostrophes, or write the file with the editor tool.
