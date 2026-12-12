# Build log

One entry per working session or phase, newest at the bottom. Whoever works next reads the last entry first. Keep each entry to what is true: what was built, what was checked and how, what was not checked, decisions made without asking, anything waiting for Wian.

Entry template:

```
## <date>: <phase or task>
Built:
Checked (and how):
Not checked:
Decisions made without asking (and why):
Waiting for Wian:
Next:
Commit: <short hash>
```

---

## 15 November 2026: Phase 0 (repo prep)

Built: migration runner (`src/lib/migrate.ts`, `migrations/0001_foundation.sql`), shared pg pool, roles and permissions (17 roles, `requirePerm`, `/api/auth/permissions` with roles and perms, `/api/admin/roles`, `/api/admin/user-roles`, `PUT /api/admin/users/:id/roles`), audit helper, document numbers, `/api/reasons`, `/api/attachments`, web `usePerms()`, `<Can>`, `Attachments`, `uploadFile`, menu wording (Jobs, Late jobs, Issue by cut sheet), module `band` field; helper scripts `tc-diff.mjs`, `dev-sync-all.mjs`, `db-doc.mjs`, `local/fetch-natives.mjs`, `local/start-pg.cjs`; documents `SYNC_ERP_PLAN.md`, `HANDOVER.md`, `DATABASE.md`, `DATABASE_SCHEMA.md`; `CLAUDE.md` rewritten.

Checked (and how): on a real local Postgres (in-process, Windows): migration applied once and skipped on restart; new endpoints called with curl and the audit rows read back; permission map by nine unit checks; the existing demo seed (`ref om robot costing`) still runs; the Jobs page showed the new menu wording with the seeded orders (CORRECTION: that browser check was made against the Vite dev server, because a stray dev server kept port 5191 and my production previews silently started on 5192 and 5193; the production build compiled but was first looked at in the browser in the second hand-over rehearsal below); `node scripts/tc-diff.mjs` shows no new errors (baseline 34 API, 46 web).

Not checked: sign-in with real Clerk accounts and the 403 path; file upload to object storage; the stores pages (need Replit key-value store); the Replit build itself.

Decisions made without asking: `reason_codes` is created but the existing reason lists were not moved onto it (done when each module is next touched); `ModuleDef.band` added without regrouping the home grid (four modules only); the progress table lives in `CLAUDE.md`, not the plan; the web build uses a committed `artifacts/fabric-wms/vite.local.config.ts` that proxies `/api` to port 8091 for local checks only.

Waiting for Wian: nothing. Not pushed to GitHub when this entry was written.

Found: the browser calls `/api/om/orders` about 40 times a second on `/om` pages, also on the original code (see HANDOVER section 6, Task 0).

Next: Task 0, then Phase 1 (fabric stores to Postgres).

Commit: 6396cb9 (Phase 0), plus the handover commit that follows it.


## 15 November 2026: hand-over rehearsal

Built: nothing new; tested `docs/HANDOVER.md` section 3 and 4 on a completely fresh clone of `sync-erp` in another folder, with a fresh embedded Postgres (new data folder, new `npm install embedded-postgres`).

Checked (and how): clone, `pnpm@10 install --frozen-lockfile` (1m19s), `scripts/local/fetch-natives.mjs` (added all three), `scripts/local/start-pg.cjs` (fresh init, READY), API build and start (migration applied once on an empty database), `seed-demo.mjs ref om robot costing` (no FAIL lines), `tc-diff.mjs` (no new errors), web build and preview, Jobs page in the browser with 45 seeded orders.

Found and fixed (two faults in the hand-over itself): `start-pg.cjs` required the package by directory path and failed on a fresh install (now resolved by name from the tools folder); `tc-diff.mjs` gave 29 false new errors on a fresh clone because the shared libraries were not compiled (it now runs `tsc --build` first). A third slip, a broken string literal in `start-pg.cjs` from a mangled edit, was caught by the same rehearsal and fixed; all new scripts now pass `node --check`.

Not checked: Mac or Linux; the Replit build.

CORRECTION: the browser check in this first rehearsal was not of the clone's build either (the same stray server held port 5191), and I then deleted the clone only partly while servers still ran. Redone below.

Commit: see git log (the hand-over is the last few commits on `sync-erp`).


## 15 November 2026: hand-over rehearsal, second and clean

Built: nothing new. Stopped every leftover process (checked by port and command line), deleted the first clone completely, made a new clone of `sync-erp` (commit 25817c2) and followed `docs/HANDOVER.md` sections 3 and 4 exactly.

Checked (and how): `pnpm@10 install --frozen-lockfile` (1m13s); `fetch-natives.mjs` added all three; `start-pg.cjs` (fresh data folder, READY); API build, start, `Migration applied` once on the empty database; `seed-demo.mjs ref om robot costing` with no FAIL lines and 45 orders; `tc-diff.mjs` no new errors (34 API, 46 web); web build; preview log said port 5191 and the page loaded `/assets/index-CQ2bTNGg.js` (a production bundle, no Vite dev client); in the browser the menu showed Jobs and Late jobs and the order list loaded; request counts per page measured on this production build (see HANDOVER Task 0).

Found: the `/api/om/orders` request flood exists in the production build (about 250 calls in 6 seconds on `/om`, `/om/orders`, `/om/critical-path`; 79 on `/robot`; none on `/costing`).

Not checked: Mac or Linux; the Replit build; the stores pages.


## 16 November 2026: set-up on a new machine, and Task 0 (orders request flood)

Built: one small fix in `artifacts/fabric-wms/src/modules/om/contexts/AuthContext.tsx`.

Cause of the flood (found by reading the code, then confirmed by measuring before and after): `useAuth()` built a new `user` object on every render. `SyncProvider` lists `user` as a dependency of `syncNow`, so `syncNow` was a new function on every render, which re-ran the effect `[isOnline, user, syncNow]`, which called `syncNow()`, which set state and called `invalidateQueries(["/api/orders"])`, which refetched `/api/orders`, which re-rendered, and so on. The guess in the hand-over (`use-orders.ts`) was not the cause. The fix keeps the same `useAuth()` shape and makes `user` (and the returned object) stable with `useMemo`.

Checked (and how): production build of the web app in headless Chromium, counting requests to `/api/om/orders` over about 6 seconds. Original code: 669 on `/om`, 683 on `/om/orders`, 723 on `/om/critical-path`. With the fix: 1, 1 and 1. `/robot` and `/costing`: 0 each (the hand-over measured 79 on `/robot` before; it was 0 on this build both before and after, so I cannot say the fix changed that). The Jobs page still lists the seeded orders (24 active, 19 dispatched, 2 cancelled) with the Jobs and Late jobs menu wording and no page errors. `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).

Set-up on this machine (Linux cloud container, Node 22, not Windows): `pnpm@10 install --frozen-lockfile` worked first time. `fetch-natives.mjs` and `start-pg.cjs` were not needed or used: Linux native packages are already kept by the workspace, and the container has PostgreSQL 16 installed, so I started its own cluster (`pg_ctlcluster 16 main start`), set a throwaway local password and created a database `bma`. API build and start: `/api/healthz` ok, `/api/auth/permissions` gives `perms:["*"]`, `Migration applied` once on the empty database and not again after a restart. `seed-demo.mjs ref om robot costing`: no FAIL lines, 45 orders, and a second run also clean.

Not checked: the Replit build; Mac; whether the same fault is in Argento (very likely, the file is shared; not touched, Wian to decide). The fix is BMA only.

Decisions made without asking: the flood fix is in `AuthContext.tsx` rather than in `SyncProvider`, because that is where the unstable value is made; any other user of `useAuth()` benefits too.

Waiting for Wian: Argento probably has the same flood (same `useAuth()`); say if you want the same three-line fix there.

Next: Phase 1 (fabric stores to Postgres).


## 16 November 2026: Phase 1 (fabric stores to Postgres)

Built:
- `migrations/0002_stores.sql`: `rolls`, `roll_history`, `receivings`, `deliveries`, `cut_sheets`, `transfers`, `discrepancies`, `claims`, `fabric_prices`, `stores_settings`, `id_counters`, `warehouses` (seeded MAIN, TRIM, FG, QUAR), `locations`. Registered in `src/migrations/index.ts`; `scripts/dev-sync-all.sql` regenerated.
- `artifacts/api-server/src/lib/stores/` (renamed from `lib/replitdb/`): `client.ts` (`sql`, `tx`, atomic `nextId`, a small `docTable` helper, `ensureStoresSchema()` that waits for the migrations) and the same `*Db` modules with the same method names and record shapes. `lib/jobsDb.ts` and `lib/deliveriesDb.ts` rewritten over SQL; new `lib/claimsDb.ts`. `routes/claims.ts`, `routes/dataExport.ts`, `lib/stockCleanup.ts` and `index.ts` moved off the key-value client. `runMigrations()` now runs once and shares its promise. `@replit/database` removed from the API (`package.json` and `pnpm-lock.yaml`); the root keeps it for the backup and migration scripts.
- `scripts/migrate-kv-to-pg.mjs` (`--dry-run`, `--overwrite`, `--from-file`) and `scripts/local/check-kv-import.mjs`.
- Docs: `DATABASE.md` (sections 1, 3, 5), `DATABASE_SCHEMA.md` regenerated (63 tables), `CLAUDE.md`, `replit.md`.

Checked (and how), all on a local PostgreSQL 16 with no Replit:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Fresh database (schema dropped), API restarted: both migrations applied, then `seed-demo.mjs ref om robot costing mms` ran with no FAIL lines: 58 rolls, 93 history lines, 9 jobs, 6 deliveries, 8 discrepancies, 2 claims, 13 prices, 11 settings. The `mms` seed ran unchanged.
- Table counts equal the `/api/export/all` sheet counts; every stores endpoint and `/api/dashboard/*` answered 200 (`/api/dashboard/metrics` used to be 500 locally).
- All 16 Materials pages opened in headless Chromium against a production build: no page errors, no failed `/api` calls; Issue by cut sheet and Dashboard looked at as screenshots and show the seeded data (24 orders waiting for fabric, holding value R 214 209).
- Write paths: create a receiving of 3 rolls through the real endpoint, then delete it as administrator: rolls, receipt history and the receiving are removed and the route writes its own DELETED history line (rolls back to 58, receivings to 15).
- The new counter: 200 increments over 20 parallel connections gave 200 distinct numbers and a final value of 200.
- `scripts/local/check-kv-import.mjs`: turned the API-written rows back into key-value keys, ran the migration script on that dump (dry run wrote nothing and reported an unknown and a malformed key; first run wrote every row; second run wrote nothing; default run left a changed row alone; `--overwrite` restored it) and compared every column of all 8 tables, plus prices, settings and counters, with the originals: identical.
- `pnpm install --frozen-lockfile` works after the lockfile change; the API bundle builds.
- API tests: `test:role-lock` passes (it needs `DATABASE_URL`). `test:accounts` passes 11 of 12; the one failure (test 12, unauthenticated `/api/dashboard/metrics` returns 200, not 401) fails identically on the untouched previous commit, so it is not from this phase (it looks like the demo layer letting everyone in; not investigated). I did have to fix one thing here: my first version of `stores/client.ts` imported the migrator at the top, which pulled the `.sql` files into the test run and broke it; it now loads the migrator on first use.

Not checked:
- `scripts/migrate-kv-to-pg.mjs` has never read a live Replit key-value store (only exists on Replit). Its transform and write logic is tested as above; the `@replit/database` reading code (list and get in batches) is the same pattern as the old client and was not run.
- The record shapes are still from code, not from real Argento data. The `data` column keeps every field a record has, so unknown fields are not lost; the promoted columns just come out NULL if a field is missing.
- The Replit build, the Replit publish migration box, the Replit dev database.
- Concurrency of two real users on the same roll beyond the row lock in `modify()` (reasoned, not stress tested).

Decisions made without asking (and why):
- Hybrid tables (`data JSONB` plus a few real columns) rather than one column per field. The shapes were never checked against real data and the pages must keep working unchanged; the plan itself keeps nested lists as JSONB. Later phases can promote more fields with ADD COLUMN.
- The cutting jobs table is called `cut_sheets` now (not `jobs`/`cut_jobs`), because a rename in Phase 5c would be non-additive. Job number JC-0001 is in `cut_no`.
- `rolls` did not get `item_id, po_line_id, grv_id, warehouse_id, status, lot` yet: the items and PO tables do not exist until 5a. Plain nullable columns will be added then.
- A duplicate `roll_id` now fails loudly (unique constraint). The key-value store silently overwrote the other roll. Roll ids come from the catalogue generator, so it is not expected.
- Counters are one atomic SQL statement instead of read-then-write, which also removes a race the key-value version had.
- The migration script copies only what is not in Postgres yet unless `--overwrite` is given, so running it late cannot wipe new entries.
- Folder renamed `lib/replitdb` to `lib/stores` (it no longer has anything to do with Replit's store); imports updated everywhere.
- `locations` is filled by the migration script from where the rolls sit; nothing fills it during normal running yet.

Waiting for Wian:
- Before the first publish of this phase, on the Replit Postgres, check that no table already has one of the new names (an old Drizzle push could have made `rolls`, `transfers`, `discrepancies`, `receivings`). This must return no rows:
  `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' AND table_name IN ('rolls','roll_history','receivings','deliveries','cut_sheets','transfers','discrepancies','claims','fabric_prices','stores_settings','id_counters','warehouses','locations');`
  If it returns rows, tell me before pushing; the migration would silently skip creating them.
- If a deployment has real stores data in the key-value store (Argento does; the BMA demo does not), run `node scripts/migrate-kv-to-pg.mjs --dry-run` in the Replit Shell after the API has started once on this code, read the counts, then run it without `--dry-run`.
- Nothing has been pushed to `demo-update`.

Next: Phase 2 (masters, styles, sales, job fields).

Commit: see git log.


## 16 November 2026: Phase 2a (masters, styles, sales and job fields, server side)

Built:
- `migrations/0003_masters.sql` (seasons, divisions, departments, categories, customers, vendors, xrefs, size scales, styles, colourways, skus, BOMs and lines, spec points and values, samples, range plans, price lists and lines, masters_backfill) and `0004_jobs.sql` (job columns on `orders`; `order_colourways`; `order_units`; a colourway and an `ALL` row for every existing job). `lib/migrate.ts` now creates the older `orders` table first (`om/schemaInit ensureSchema`), because the older modules only make their tables when first used and 0004 alters it.
- `ref/resolve.ts`: `customerIdFor`, `vendorIdFor`, `garmentIdFor`, `lineIdFor`, `styleIdFor`, `colourwayIdFor`, `linkOrderToMasters`, and `backfillMasters()` (once at start-up; customers from the shared list, jobs, critical path list and stores; vendors from rolls, receivings and supplier contacts; styles and colourways from the jobs; every job linked).
- `om/jobs.ts`: `syncJobFromOrder` (called from `storage.createOrder` and `updateOrder`), `recomputeOrderTotals`, `GET /api/om/jobs/:id/units`, `PUT /api/om/jobs/:id/units`, `GET /api/om/jobs/:id/summary`.
- `plm/index.ts` (`/api/plm`: organisation lists, size scales, styles, colourways, BOM with draft, approve and next version, specification, samples, range plans) and `sales/index.ts` (`/api/sales`: customers with ship-to and contacts, proposals with a sales status and lost reason, price lists, order book). Permissions `styles.view/edit`, `sales.view/edit`, `jobs.view/edit` (everyone passes in the demo).
- Seed: `scripts/demo/plm.mjs` (organisation, size scales, 17 styles classified, 10 BOMs five approved, 6 specs, samples with overdue ones, range plans, 14 open jobs sized, three with a second colour) and `sales.mjs` (terms, ship-to, contacts, lost reasons, a lost proposal, four price lists). `seed-demo.mjs` order is now ref, om, robot, costing, plm, sales, mms.
- `migrate-kv-to-pg.mjs` clears the backfill flag after an import so vendors are picked up at the next start.

Checked (and how), local PostgreSQL 16, no Replit:
- `tc-diff.mjs`: no new errors (34 API, 46 web). The first version had 15 (Express 5 `req.params` typing and one loose object); fixed in code, baseline untouched.
- Upgrade path: API started on the earlier database with 45 seeded jobs: 0003 and 0004 applied, 45 colourways and 45 `ALL` rows, 7 customers, 17 styles and 35 style colourways (equal to the distinct style names and style-and-colour pairs on the jobs), every job linked.
- Fresh path: schema dropped, API started (all four migrations in order, `orders` created first), `seed-demo.mjs` with all sections: no FAIL lines; a second run skips plm and sales. It first showed one real failure (generated season codes clashed: Winter 2026 and Winter 2027 both gave WINTER20); fixed by building codes from initials and numbers with a number suffix on a clash.
- Job checks (endpoint script, 7 groups): a job made on the old screen has one colourway and an `ALL` row of the same quantity; an old-screen quantity edit is mirrored; a 2 colour by 3 size matrix makes the old totals the sums (1300) and the old colour column "Navy, White"; an old-screen quantity on a sized job is overwritten by the matrix; counts not sent (online) survive a matrix edit; empty, duplicate size, duplicate colour and unknown job are refused; deleting a job leaves no orphan rows. One real bug found and fixed here: `balance = $2 - $4` failed in Postgres (untyped parameters), now cast.
- Styles and Sales checks (endpoint script): lists, duplicates (any case) refused, same style number allowed for another customer, BOM v1 approved then an edit makes draft v2 while v1 keeps its lines, specification with values by size, sample rounds count up, bad status and outcome refused, lost proposal needs a reason (and Other needs a note), price lists, order book.
- Data integrity on the seeded database: 0 jobs whose old totals differ from the sum of their units; 14 sized jobs, 3 with two colours; 0 jobs without a customer or style link.
- `check-kv-import.mjs` extended (clears the backfill flag) and passes.

Not checked:
- No web screens exist yet for any of this, so nothing of 2a has been looked at in a browser.
- The Replit build and the Replit publish migration box. 0004 adds columns to `orders` (all additive, with defaults where needed) and a foreign key from the new child tables to `orders(id)`.
- `requirePerm` 403 paths (demo mode passes everyone).

Decisions made without asking (and why):
- Style numbers are unique per customer, not globally (plan says `style_no UNIQUE`): two customers can both have a "Golfer", and the existing jobs already do.
- Costing proposals keep their status inside the existing JSON; Sales maps it (Draft is an enquiry, Costed and Sent are quoted, Approved is accepted, Rejected is lost) and stores the lost reason in the JSON. No columns were added to `costing_proposals` because that table is made lazily by Costing and a migration cannot rely on it existing.
- BOM lines have `item_id` (empty) plus `item_code` and `description` text until the items catalogue exists (5a); no foreign key.
- The job summary's prediction is only the delivery-date rule (late if the date has passed, at risk if a late reason is recorded, otherwise on track) and says so in its `prediction.note`. The plan wanted the critical-path projection ("method 3"), but that logic lives only in the web code (`modules/om/lib/criticalPath.ts`, date-fns); it moves into the shared calculation package in phase 3 and phase 4b replaces the rule.
- Size matrices on the demo jobs are seeded from `plm.mjs`, not `om.mjs`, because they need the size scales and styles. `om.mjs` is unchanged.
- An old-screen quantity edit on a sized job is overwritten by the matrix rather than refused, so the old screens never get an error; the job page (2b) must make the total read-only for sized jobs.
- `skus` is created but not filled yet; it is filled when sales orders arrive (plan 7a).

Waiting for Wian: nothing new. Not pushed to `demo-update`. The generated `docs/DATABASE_SCHEMA.md` has not been regenerated for 0003 and 0004 yet (done at the end of 2b, from a clean seeded database).

Next: Phase 2b (web): Styles module, Sales module, size matrix on the job page, `JobSummaryCard`, Settings Organisation.


## 16 November 2026: Phase 2b (web: Styles, Sales, job sizes, job summary card) and the end of Phase 2

Built:
- Web modules **Styles** (`modules/styles`: StylesList, StylePage with six tabs, RangePlan, Organisation) and **Sales** (`modules/sales`: OrderBook, Customers, SalesProposals, PriceLists), registered in `shell/modules.ts`, `components/layout.tsx` (nav) and `App.tsx` (lazy, prefetched). They reuse the existing shell, `Layout`, colour tokens and table and card look; shared pieces in `components/erp.tsx` and `lib/erpApi.ts`.
- `lib/techPack.ts`: the tech pack, printed from the style through `openAndPrint` (black and white A4 with the logo): details, colours, BOM with its version, measurements by size, samples, a ruled notes box.
- `components/JobSummaryCard.tsx` (one card for a job, one endpoint, cached for 20 seconds) used as the **planning board hover** (`robot/pages/Plan.tsx`, replacing the plain text tooltip; it appears after a quarter of a second, hides on leave and on drag) and inside `components/JobSizesDialog.tsx` (colours and sizes of a job, opened by a ruler button on each row of the Jobs list; size scale picker, spread evenly, add or remove sizes and colours, totals, save).
- Migration `0005_order_units_position.sql` (sizes keep their typed order), and seed changes: SMV filled from the garment type, three styles with no jobs (development, sampling, dropped), four sized jobs put on the planning board linked to their job.

Checked (and how), local PostgreSQL 16, headless Chromium against a production web build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Fresh database: five migrations applied, `seed-demo.mjs` all seven sections with no FAIL lines; a second run skips plm and sales. Upgrade path: starting the API on a database that already had 45 jobs applied 0003 to 0005 and backfilled them (colourways, units, customers, styles).
- All 8 new pages opened with no page errors and no failed API calls. All 16 Materials pages from phase 1 still open cleanly. `/om`, `/om/orders` and `/om/critical-path` still make 1 orders request in 6 seconds (the flood fix holds).
- Interactive run on the new screens, each change read back from the API: style SMV edited and saved; a BOM line added, saved as draft version 2 while version 1 stayed approved, then approved; a measurement point added; a seal sample requested; the tech pack print window opened and contained the new BOM line and measurement; customer terms edited; a proposal marked lost with a reason; a season added; the planning board hover card appeared on a bar linked to a late job (SS-26-1014, 4 days late, cause Line capacity full, with progress bars and the size table) and went away when the mouse left; the sizes dialog opened from the Jobs list, a size scale was chosen, the total spread evenly and saved, and the job kept its 6 000 units.
- Two bugs found by looking at the result and fixed: sizes showed alphabetically (L M S XL XXL) because I sorted on read (fixed with the position column and migration 0005, checked on the upgrade path); and the first seed marked a style with five live jobs as dropped.
- API tests: `test:role-lock` passes; `test:accounts` 11 of 12 (test 12 fails identically on the untouched earlier commit).

Not checked:
- Mobile and tablet widths, keyboard use, and the print preview in a real printer (the tech pack was only seen as a rendered page).
- The Replit build and the publish migration box (0004 adds columns to `orders` and a foreign key from the new child tables; all additive).
- `requirePerm` 403 paths with real Clerk sign-in; hiding modules by role.
- Whether the hover card also behaves on a touch screen (it uses pointer events; the first tap would show it).

Decisions made without asking (and why):
- Organisation lists (seasons, divisions, departments, categories, size scales) are a page in the Styles module, not a tab in the central Settings page: the central Settings page is a large existing file and the module hub is where people look for them. Easy to link from Settings later.
- The costing proposals list under Sales is read-only plus "mark lost"; making or editing a proposal still happens in Costing (a link is on the page). Moving the proposal pages themselves under Sales would change a working module for no new capability.
- The sizes dialog edits units ordered only; counts that come from the floor are preserved by the server. The old edit form was not changed (see CLAUDE.md, Phase 2 notes).
- Demo plan bars `DEMO-101` to `DEMO-103` have no linked job, so they show no hover card; the four new linked bars do. Linking the old ones would mean inventing jobs.
- Home grid: Styles and Sales are added first (garment order) in the same list; the four-band grouping waits until there are more tiles than fit.

Waiting for Wian:
- The Replit publish steps for Phases 1 and 2 (nothing has been pushed to `demo-update`). When you ask for the deploy: run the SQL block (`scripts/dev-sync-all.sql`), check the migration box is empty, and use the Phase 1 clash check query from the earlier entry first.
- Argento almost certainly has the orders request flood (same `useAuth()`); say if you want the fix there.

Next: Phase 3 (shift calendar and standard-minute efficiency). It needs the exact shift pattern (plan Part 12: Monday to Thursday 510 minutes and the Friday pattern), which is a question for Wian; the plan says seed a sensible default and record it, so I would use 07:00 to 16:00 Monday to Thursday with the existing slot ids s1 to s9 and a short Friday, and say so.

Commit: see git log.


## 16 November 2026: Phase 3 (shift calendar and standard-minute efficiency)

Built:
- **`lib/production-calc`** (new workspace package, `@workspace/production-calc`, pure TypeScript): `shift.ts` (patterns, week, holidays, overrides, `shiftFor`, validation, `migrateLegacySlots`, `defaultShift`), `calendar.ts`, `efficiency.ts` (the one formula), `targets.ts`. 17 unit tests. Wired into the API (esbuild bundles it) and the web app (Vite resolves it) as `workspace:*` dependencies; lockfile changed by 12 lines.
- **Migration `0006_shift_efficiency.sql`**: `robot_attendance.minutes_missed`, five minute columns on `robot_dash_daily`, `robot_losses.reviewed`, table `robot_downtime`. The migration runner now also creates the robot daily tables first (`initExt`, `initLosses`), as it already did for `orders`.
- **Server**: `getConfig()` returns `shift` (fresh database: the starting pattern; existing settings: migrated from the old slot list); `GET/PUT /robot/shift`, `GET /robot/shift/day`; `PUT /robot/config` keeps `slots` and `holidays` derived from the shift; `snapshotLine` rewritten on the package; `snapshotDay`; `POST /robot/ext/rebuild`; the daily target follows the day's slot lengths; roll call accepts `minutesMissed` and re-snapshots the day; lost time saves re-snapshot the line; `downtime.ts` (`/robot/downtime`: start, stop, add afterwards, delete, with the minutes written into End of shift's lost time); `/robot/minutes` and a key-guarded `/robot-public/minutes`; history rows carry `scoredMinutes`; the demo factory builder follows the shift.
- **Web**: Board and TV (headline and gauge colour on standard minutes, gross and units vs target beside it, a Std min column, the day's own hours with their lengths), Enter scores (the day's hours, a target per slot scaled by its length, stoppage buttons with a running clock and an "add one that was not timed" form), End of shift (minutes at work with their source, gross and on-standard, pre-fill banner, "done" only once reviewed), Dashboard (one denominator, goal from the shift minutes, a loss tree table with rand values at the Costing minute rate), History (the day's own hours, percentage over the minutes scored), Settings (Shift patterns editor in place of the slot labels, with "Reset to the starting pattern" and "Apply to the last 90 days"), the printed hourly sheet (rows from the day's pattern, so a Friday prints as a Friday), a **People** module (`/people`: roll call, skills matrix, operator minutes).
- Seed: the shift is set first in `robot.mjs`; three stoppages captured at the line; the robot section ends with a rebuild of the last 60 days.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web). Three of my own slips were caught by it or by reading and fixed: a blanket rename that made `availOf` call itself (infinite loop), the same rename changing visible wording on End of shift, and a route component typing.
- Package: 17 of 17 tests pass (default 510 and 345 minutes, short Friday, holidays and overrides, legacy migration keeps ids and labels, working days across weekends and holidays, present minutes for absent, late and moved, off-standard only for flagged reasons, on-standard never below gross, summed not averaged, slot targets scaled by length).
- Server script (9 groups) on a fresh database: shift 510 and 345; 45 seeded line-days with Fridays at 6 hours and 345 minutes, the rest 9 hours and 510 minutes, none at the weekend; on-standard at least gross on every line-day (28 have off-standard time); **rebuild reproduces every row identically**; a stoppage started and stopped fills End of shift, a duplicate start gives 409, deleting takes it out; a 30 minute power cut for 10 operators takes exactly 300 operator minutes off the line; one operator moved to a line late by 90 minutes gives present = scored minutes minus 90 from the roll call; bad patterns and empty bodies are refused; an edited Friday changes the day lookup and restoring it restores 6.
- Legacy path: a database that already had settings with only the old slot list (07:30, 08:30, 09:30, 10:45) and a holiday kept those labels and ids (the 10:30 to 10:45 gap became a break), and saving the settings page as it is today round-trips cleanly.
- Browser script (10 groups): Enter scores shows the day's hours with a target per slot and the 30 minute last slot, two hours typed and saved; a stoppage started and stopped from the line screen; End of shift still "to do" until saved, then "done", with the pre-fill banner; the Board headline reads "On standard minutes" (present 1440 = 12 operators x 120 minutes scored, 12 off-standard operator minutes) with the last hour labelled 30 min; the loss tree shows rand values; the Settings shift editor edited Friday s6 to 75 minutes, saved, reset to the starting pattern and saved; the hourly sheet printed the pattern's periods with the tea and lunch breaks; a seeded Friday opens in History with six hours; the People pages open; the TV headline reads efficiency on standard minutes and the key-guarded minutes feed answers (wrong key 404).
- Regression: all Phase 1 and 2 checks still pass; 22 of 22 robot, plan and people pages open with no page errors or failed calls (the existing `404 /api/ref/factory-load`, switched off in BMA, is ignored by the script as before); the orders flood is still 1 request in 6 seconds; a fresh seed has no FAIL lines and a second run skips all seven sections; `test:role-lock` still passes.

Not checked:
- Mobile and tablet layouts of the new stoppage buttons and the shift editor, a real printer, the Replit build, the publish migration box (0006 adds columns with defaults and one table; additive).
- The rebuild on a database with years of real history (speed: it works out one line-day at a time).
- 12-hour time inputs clip on a narrow box (widened; checked once in an en-US browser).

Decisions made without asking (and why):
- **The default shift** (plan Part 12 asked Wian for the real pattern; he was not available): Monday to Thursday 07:00 to 16:00 with a 15 minute tea break at 10:00 and a 15 minute lunch at 12:15, which is 510 minutes at work in nine slots (the last is half an hour so the day ends at 16:00); Friday 07:00 to 13:00 with the tea break, 345 minutes in six slots; weekends closed. It is only a starting pattern, editable in Settings, and a database that already has settings keeps its own hours.
- **Fresh versus existing databases**: only a database with no settings row gets the new default; one that has settings is migrated from its old slot list, so a real client's hour labels are never replaced by this guess.
- "Present" falls back to the headcount in Line setup when the roll call does not place anyone on the line, and the row says so (`present_source = run`). Otherwise every demo line would show no efficiency, because the demo roll call records absences, not placements.
- Off-standard lost time is subtracted from the minutes a line is judged on, as decided on 15 November (plan 1.2.2); lost time inside the line's control stays in the denominator. A reason that is not in the Settings list counts as inside the line's control.
- A stoppage captured at the line makes End of shift's row but marks it unreviewed (`reviewed = false`), so the page does not call End of shift done before a supervisor has looked. This added a column to `robot_losses`; I amended migration 0006 for it because that migration had not been pushed anywhere.
- The Board's per-hour percentage compares units with the hourly target scaled by the slot's length, so a half-hour slot is not unfairly short.
- The robot's old "units vs target" figure stays on the Board as a smaller second number, because supervisors know it and it needs no minutes (it works before a line has a run).
- The TV key handling is untouched; I added one read-only `/robot-public/minutes` behind the same key, because the TV could not otherwise show the headline in standard minutes.
- The People module reuses the robot's own pages (roll call, skills) rather than copying them; two links inside them were made absolute (`~/robot/...`) so they work from either module.
- Settings: the shift editor is part of the Production robot settings tab; its Save button is separate from the page's Save because it has its own endpoint and validation.

Waiting for Wian:
- **The real shift pattern** (Monday to Thursday and Friday start, end, break times) so I can replace the starting pattern, then use "Apply to the last 90 days".
- Whether the robot's planning screens (Morning, Setup, Plan, Factory) should now use the shift minutes for their targets and the Order plan calendar (they still use `robot_run.minutes` of 480 and Monday to Friday); I left them so as not to change the plan's day counts under you.
- The Replit publish steps for Phases 1 to 3 (nothing is on `demo-update`): run `scripts/dev-sync-all.sql`, check the migration box is empty, and use the Phase 1 clash-check query first.

Next: Phase 4a (critical path at Sync level: calendars, templates per category, owners and managers, dependencies, working-day lead times, overdue tasks by assignee). The plan flags one non-additive change there (the `cp_steps` primary key), which needs the Replit migration box looked at, so I would stop before pushing that one.

Commit: see git log.


## 16 November 2026: Phase 4 (critical path at Sync level, planning board and prediction)

### 4a: critical path

Built:
- **Migration `0007_critical_path.sql`** (additive): new columns on `cp_steps` (owner role, manager role, calendar, working days, fixed, PPB critical, depends-on step), on `cp_step_details` (assigned to, manager, vendor, completed by, target date, comments), tables `cp_calendars`, `cp_calendar_holidays`, `cp_templates`, `cp_template_steps`; two calendars (South Africa with its public holidays, China) and a Standard template are seeded. New steps (fabric PO, fabric received, trims received, cut sheet issued, examining) are added to the one step list.
- **No primary key change.** The plan flagged `cp_steps` as the one non-additive change. I did not make it: a template is a set of overrides (steps left out, other lead times) on the one list, so the key stays as it was and the Replit migration box has nothing to object to.
- **`lib/production-calc/src/schedule.ts`**: target and projected dates now come from the package (calendar days or working days per step, per calendar). A test proves it gives the same dates as the old calculation for the seeded template.
- Server `om/cpSync.ts`: seeding, `backfillNewSteps` (jobs already past a new step do not suddenly show it overdue), calendars, templates, step owners, assignments, and the reports `/cp-reports/overdue` and `/cp-reports/late-reasons`.
- Web: Job steps (Sync's 14 columns, assign from the screen), Overdue and late reasons, Critical path setup (calendars and holidays, step owners, templates). The OM menu's Critical Path group now lists them. The Underwear category is on the Repeat order template in the demo.

### 4b: prediction and line changes

Built:
- **`lib/production-calc/src/predict.ts`**: `predictCompletion` is the one prediction used by every screen. Method `smv_rate`: the units still to sew x SMV, worked through day by day over the shift calendar at the line's own recent pace (people at work x shift minutes x the efficiency on standard minutes it has actually run at), starting no earlier than the plan bar, today, or when fabric and trims are in plus two working days, then two working days of examining and packing. Method `plan`: a job not on a line yet uses the critical path's projected dispatch date, with low confidence. Each prediction says its method, its confidence (high with three or more recent line-days, medium with one or two, low with none) and, when late, its cause (fabric, trims, rate, capacity). The cause is found by running the prediction again without the materials gates: if that is on time the materials are the cause; else a line running 10% or more below its planned efficiency is the rate; else capacity.
- **Migration `0008_prediction.sql`** (additive): `prediction_log` (every prediction made, with its inputs, so a wrong one can be explained) and `line_changes`.
- Server `om/prediction.ts`: gathers each job's facts (units from the sizes, sewn so far, SMV, the plan bar and its line, the line's last five scored days, fabric and trims from the critical path steps and the job's material date, the line's median changeover), writes `orders.predicted_completion`, `predicted_at`, `prediction`, and records changes in the log. A full run happens at 02:00 SA time each night and from `POST /api/om/predictions/run`. `GET /api/om/jobs-at-risk` (late and at risk, worst first, with cause and the role that should act), `GET /api/om/predictions/:id`, `GET /api/om/predictions/accuracy/summary`. The job summary (`om/jobs.ts`) now carries the real prediction instead of the delivery-date rule, so the planning board hover card and every list agree with it.
- Server `robot/lineChanges.ts`: record a changeover (job from and to, times, minutes lost). The minutes also become one "Style changeover" stoppage, so they reach End of shift without typing twice; editing a change updates that one stoppage and deleting removes it. The median per line feeds the prediction.
- Web: Jobs at risk (OM menu; tiles, the table, an accuracy panel), Line changes (Production robot, Planning), and the job card shows what the date is based on and how sure it is. Seed: nine demo changeovers.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Package: 29 of 29 tests (22 before, 7 new for the prediction: pace over the shift calendar, units already sewn, slower line or fewer people or a changeover moves the date, fabric gate and which cause is named, rate versus capacity, fall back to the critical path, confidence).
- Server script for 4b (6 groups) on a fresh and an upgraded database: jobs at risk sorted worst first with owners; one job's prediction equals the list and the job summary; line change validation, the one stoppage following edits and deletes; a full run logs every job; accuracy says plainly there is nothing to score. The fabric gate was also tried on real data: removing a job's "fabric received" date and giving the material a late date moved the start to the next working days and named fabric as the cause.
- Browser script (3 groups): Jobs at risk rows equal the API, the planning hover card shows "Based on line pace, high confidence", a line change saved from the screen and removed, menu entries. No page errors or failed calls.
- Migrations 0007 and 0008 applied on a fresh database and on an upgrade of an existing one; each applied once.
- Regression: Phase 2 and Phase 4a scripts, 22 of 22 robot, plan and people pages, Phase 3 server and browser scripts on a fresh database. Two failures during a sweep on a reused database were test set-up, not the product: the Phase 3 browser script leaves End of shift "done" and today partly scored (they are not rerunnable on one database), and its TV step needs `ROBOT_TV_KEY=testkey-0123456789abcdef` in the API's environment (I had started the API without it; with it that step passes). One earlier Phase 3 check ("rebuild reproduces every row identical") failed once during a sweep and passed in three later runs; I did not find a cause, so I am recording it as seen once and unexplained.

Not checked:
- Accuracy against real outcomes: a new database has no history to score. The panel will fill in as jobs are dispatched; until then the numbers on screen are predictions only, not proven ones.
- The prediction was built from the demo's lines. Whether it is close on Beaches' or a real client's data is unknown. Pace, people and SMV come from what the robot records, so it is only as good as that data.
- The nightly 02:00 run was not waited for (the timer is a five-minute check); the manual run is the same function.
- The Replit build and the publish migration box (0007 and 0008 are additive: columns with defaults, new tables).

Not built from plan Part 8 and the planning board section (so they are not missing by accident):
- Prediction method 1 (from scanned bundles): arrives with cutting and bundles in Phase 5c.
- The cause "quality" is defined but nothing sets it yet (it needs Phase 6a rework data).
- The per-stage ETAs (cut, online, offline, examined, packed, shipped) are not worked out; only sewn and shipped appear.
- Planning board extras: vendor rows for subcontract work, a styles-to-plan panel, periods, inactive lines, out-of-bounds warnings, offline items, minute-based bars (bars are still in days), and write-back of a dragged bar into the job. The board still works as before, with the better hover card.
- Line changes: "planned start" is stored but not filled from the plan; no screen edits a change after saving it (the API can); the reason is the fixed "Style changeover".

Decisions made without asking (and why):
- Pace = the line's last five scored days, preferring days that ran this job when there are at least two. Fewer days give lower confidence and, with none, the planned efficiency (the line's latest run, else 65%).
- Two working days for fabric and trims to go from received to first sew, and two for examining and packing. These are guesses; they are constants in `om/prediction.ts` (`materialLeadDays`, `finishLeadDays`) and should be settings once Wian gives the real figures.
- "At risk" means predicted to arrive within three days of the delivery date; the Jobs at risk page lets the user change that.
- A changeover is costed as the minutes the whole line stands, at the line's pace, added to the work left.
- A job that is already past its delivery date and has not started is predicted from its plan bar start, not from today, so it shows how late it will be, not zero.

Waiting for Wian: same list as Phase 3 (real shift timetable, whether the Morning, Setup, Plan and Factory screens should move onto the shift calendar, the Replit publish steps for Phases 1 to 4), plus: the real lead times for materials to first sew and for examining and packing.

Next: Phase 5a (items, ledger, purchasing, GRV).

Commit: see git log.


## 16 November 2026: Phase 5a (items, stock ledger, purchasing, GRV)

Built:
- **Migration `0009_purchasing.sql`** (additive): `items`, `material_lots`, `stock_txns` (the ledger, with a check that a row names an item or a SKU) and the view `stock_balance`, `purchase_orders`, `purchase_order_lines`, `vendor_lead_times`; new columns on `rolls` (item, PO line, GRV, warehouse, lot), `deliveries` (PO, booked for, bay, vessel, ETD, ETA) and `receivings` (PO, warehouse, kind, GRV number).
- **The ledger** (`stock/ledger.ts`): every roll movement already writes a roll history line, so the ledger is posted from that one place (`lib/stores/history.ts`) and no screen has to remember it. The quantity posted is the roll's new balance minus what the ledger already holds for it, so the ledger lands on `rolls.remain`; the source roll of a remnant (which changes its balance without a history line) is posted explicitly. On first start every existing roll gets one "opening balance" row and its item (fabric items are the roll's type, found or made by name).
- **Purchasing** (`/api/purchasing`, `purchasing/*.ts`): vendors with a scorecard (on time, quantity accuracy, promised against actual days); POs and production POs (PPO) with lines, VAT at 15%, landed extras, approve then issue, revisions after issue (the old version is kept with a reason), cancel with a reason, close; requirements per job (BOM x units against stock and what is on order) with "raise PO" from ticked lines; ASN booked from a PO (it is an expected delivery that carries the PO, bay, vessel, ETD, ETA); GRV against a PO (fabric becomes rolls with roll IDs at the PO price plus landed extras, trims become a lot with a barcode), more than 10% over the order refused; receiving an ASN at the gate through the stores' own Expected deliveries screen updates the PO (`afterDelivery.ts`). Vendor lead times are kept from the first receipt of each item. Issuing a fabric PO ticks the job's "Fabric PO raised" step; receiving everything for a job ticks "Fabric received" or "Trims received" (so the Phase 4b prediction sees it).
- **Stock** (`/api/stock`): items (add, edit, standard cost, minimum and reorder levels), the ledger (filters, paging), valuation at weighted average cost (finance permission), trim lots with their balance.
- **Web**: a new module **Purchasing** (PO list with filters and CSV, PO page, Requirements, Deliveries booked, Vendors, Vendor scorecard) and, in Materials: Items, Stock ledger, Valuation. Paper: PO (with VAT and a barcode of the PO number), ASN booking slip, requirements sheet.
- Seed `purchasing.mjs` (after `mms`, which provides the fabric catalogue): four fabric and two trim vendors, 16 POs raised from real job requirements (two left waiting for approval), receipts, a part receipt, a booked ASN, a PO past its due date with a revision, and a PPO to a contractor.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (10 groups): after the seed, **every roll's ledger equals its balance** (65 of 65); issue, return, stocktake (signed difference) and remnant each post and keep every roll equal; items (duplicate code, bad kind, negative cost refused); PO validation, totals (goods 5 600.00, landed 250.00, VAT 877.50, total 6 727.50 for the test order), issue refused before approval, a second approval refused (found by the script and fixed), revision after issue, over-receipt refused, GRV rows at 52.50 per metre (50 plus 2.50 landed), a trim lot with its barcode and balance; valuation 52.50 x 100 m = 5 250.00 and the kinds adding up to the total; requirements and raise-PO (fabric and trims refused on one PO); ASN booked and received through the stores gate screen (PO line 118 of 120, rolls tagged, ledger at the PO price); scorecard, vendor validation, filters.
- Browser script (6 groups): Purchasing on the home grid, list and filters, a PO received from the screen, a new PO created, approved and issued, a PO raised from a ticked requirement, ASN list, scorecard, vendor added, items (standard cost edited), ledger (100 per page and kind filter), valuation total equal to the API. No page errors or failed calls.
- Upgrade path: an existing database (58 rolls, 0008 applied) started on this build: 0009 applied once, 41 opening rows (the rolls with stock), 0 rolls differing from their ledger, 12 items, and a second start added nothing.
- Regression on a fresh database: seed has no FAIL lines and a second run skips; Phase 2, 3 server, 4a and 4b server scripts pass; 22 of 22 robot pages; Phase 4a, 4b and 5a browser scripts pass. The Phase 3 browser script's only complaint was `404 /api/ref/factory-load` (the factory loader is switched off in BMA; the other scripts already ignore it).

Not checked or not built:
- The GRV does not have the separate "check" and "put-away" steps; a roll is received into the location typed (default Main). Put-away slip and a picking list in the factory's layout are not built.
- PO **import** (spreadsheet) is not built. PPO lines are by description only: there are no SKUs until Phase 7a.
- Over-receipt tolerance is a fixed 10% in the code (not a setting); VAT is a per-PO rate defaulting to 15.
- Material requirements do not reserve stock between jobs (on hand is shared), and match BOM lines to items by item id, then code, then name.
- A mixed PO (fabric and trims on one order) receives into one GRV and one receiving record; the PO screens keep fabric and trims separate when raised from requirements.
- Permissions: `purchasing.*`, `po.approve`, `stock.receive`, `materials.*` and `finance.view` are on the routes; everyone passes in the demo and the 403 path was not run.
- The seed order puts `purchasing` after `mms` (it needs the fabric catalogue); CLAUDE.md's note that `mms` runs last is no longer exact.
- Trim stock is only visible through Items, Ledger and Valuation until Phase 5b adds the Trims module.

Decisions made without asking:
- One ledger row per balance change and the post from roll history (rather than editing each route): simple to prove, and anything that bypasses history shows up in the reconciliation report (Phase 5d) instead of silently.
- Fabric items are qualities by name (the roll's type already is "quality colour"), not separate items per supplier lot.
- Approval is separate from issue (a PO approved but not issued keeps status "not approved" with the approver shown), because the plan's status list has no "approved".
- Valuation uses the average of what was bought at known prices, falling back to the item's standard cost; rolls received before purchasing existed have no price, so they are valued at the standard cost only if one is set (the screen counts items with neither).

Next: Phase 5b (Trims module).

Commit: see git log.


## 16 November 2026: Phase 5b (Trims module)

Built:
- **Migration `0010_requisitions.sql`** (additive): `requisitions` and `requisition_lines`. They are shared: trims use them now, cutting (5c) will use them for fabric.
- **Server** (`/api/trims`, `trims/index.ts`): trims stock by item and lot (each lot has a label barcode, `TL000017`), lookup by barcode (also from a scanned URL, any case), receiving without a PO (lot, label, GRV number, ledger row), move a lot to a bin, stock take on a lot (the difference is posted to the ledger), requisitions made from a job's bill of materials x units plus an allowance (default 3%) or typed by hand, issue by scanning a label, choosing a lot, or oldest lot first across several lots, returns, close, delete only while nothing has been issued, shortages against jobs due within N days (with the next arrival date), and issued against the bill of materials per job (net of returns).
- **Rules the server enforces**: a label for a different trim than the line is refused; more than the requisition asks for (over 5%) is refused unless "issue more than asked" is ticked; more than is in stock, or on the chosen lot, is refused; returning more than is out is refused.
- **Web**: new module **Trims** (Trims stock with lots, label, move, count and a trim card; Receive; Requisitions and issue with a scan box; Shortages; Trim items, which is the Materials Items page filtered to trims). Paper: trim label (Code 128 and QR, 98 x 60 mm, six to a page), trim card (a bin card per item with blank in and out lines), requisition and issue note with signatures.
- Seed `trims.mjs`: lots received without a PO in bins, minimum levels (every fifth item set above what is on hand so the screen has something to flag), four requisitions from job BOMs, one issued in full, one in part, a return and a stock take with a difference of 12.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (7 groups): every item's on-hand equals its ledger and the sum of its lots; receive validation; label lookup, relocate, stock take (difference -3, a matching count posts nothing); requisition quantities equal BOM x units + 10% for every line; every issue refusal above; oldest-lot-first across two lots; status open, part, picked, and back to part after a return; consumption 120 issued - 15 returned = 105; shortages each equal required minus on hand minus on order.
- The script found a real fault, fixed: making a trim item whose name already existed under another code returned a 500 (`itemIdByCode` now finds the same kind, name and colour first and never returns an empty result), and a negative unit cost is now refused before an item is made.
- Browser script (4 groups): stock page, a lot moved and counted from the screen, a new item and lot received (label and GRV shown), a requisition made from a job, a label typed into the scan box chose its lot and filled the quantity, 1 issued, a label for another trim refused on screen, shortages (30 and 90 days match the API), items filtered to trims, menu. No page errors or failed calls.
- Regression on the seeded database: Phase 2, 4a, 4b and 5a server scripts, 22 of 22 robot pages, Phase 4a, 4b and 5a browser scripts, 29 of 29 package tests all pass.

The Phase 3 rebuild check ("rebuild reproduces every row identical") failed again once in a sweep on a database that had already had other scripts run against it (the extra difference was a `customer` text on one line-day). I then ran Phase 3 on three freshly seeded databases, one straight after the seed, one after the Phase 5b script and one after the Phase 4b script: all three passed. I have still not found the cause. It looks like a line-day whose row has customer text but whose day has no run row, which a rebuild writes back as empty, but I have not proven that. Treat the rebuild as correct for line-days that have a run row, and unproven for the rest.

Not built or not checked:
- Scanning with a real handheld or the camera was not tried: the scan box was driven by typing the barcode and Enter (a handheld scanner types the same way). Printing was not tried on a real printer.
- Trim requisitions are not yet tied to cut sheets (they come in 5c); today they are tied to the job.
- Trim returns go back to a chosen lot or the newest lot of that item; there is no separate "return note" document yet beyond the requisition's own print. Returns to vendor (RTV) are Phase 5d.
- Put-away is the location typed at receiving or the Move button; no put-away slip.
- The Trims shortages use the job's delivery date as the horizon because there are no cut sheets yet.

Decisions made without asking:
- A trims stock "on hand" counts every warehouse except quarantine and finished goods, so a trim bought on a "material" PO (warehouse MAIN) still shows.
- A lot's balance is always worked out from the ledger, never stored, so it cannot drift from it.
- The 5% over-issue tolerance and the 3% requisition allowance are constants in `trims/index.ts` (the allowance can be set per requisition on the screen).

Next: Phase 5c (cutting module: cut sheets, lays, bundles, recuts).

Commit: see git log.


## 16 November 2026: Phase 5c (Cutting module: cut sheets, lays, recuts, bundles)

Built:
- **Migration `0011_cutting.sql`** (additive): `cut_sheets` gains the job link, units, cutting times, cutter and requisition; new tables `cut_sheet_units`, `cut_lays`, `recuts`; the six recut reasons are inserted into `reason_codes` (fabric fault, cutting error, sewing damage, shade, measurement, other).
- **The cut sheet is the existing cutting job** (JC-0001, `cut_sheets`, the Issue by cut sheet screen in Materials). Nothing about it was replaced: the new module reads and writes the same records, so old sheets still work and open in the new screens.
- **Server** (`/api/cutting`, `cutting/index.ts`): a cut sheet made from a job (one fabric line per fabric on the style's bill of materials with its rating and budget metres, the unit breakdown from the job's sizes); units cut by colour and size (perfects plus rejects cannot exceed cut), added straight into the job's units cut and its totals; lays by roll (the roll must have been issued to the sheet, and the metres cannot exceed what was issued); start and finish cutting; a trims requisition tied to the cut sheet; bundles made from the units cut (one run per colour, using the existing bundle tables); recuts with a reason, stage, fabric, minutes and a cost (metres at the roll's cost plus minutes at a rate, or a typed cost); recuts by reason; the cutting board (open sheets in sewing-start order, fabric and trims ready or not); bundles waiting for a line with ageing bands; fabric utilisation (metres per garment against the rating, with the rand value of over-use).
- **Hooks into the old screens** (two small additions to `routes/jobs.ts`): when fabric is issued the job's "Cut sheet issued" step is ticked and a trims requisition is made from the job's bill of materials; when a cut sheet is closed the units cut are rolled into the job. Finishing cutting ticks the job's "Cutting" step.
- **Web**: new module **Cutting** (Cutting board; Cut sheets with "make one from a job"; the cut sheet page with bill of materials, units grid, lays, recuts, bundles, trims link, finish and "Close and reconcile" which takes the metres from the lays and returns what is left of each roll as a remnant; Recuts with a cost Pareto; Bundles waiting; Fabric utilisation). Paper: the cut sheet in the cutters' layout (bill of materials with budget and issue, the unit matrix, a box for the hand calculation), the cutting record and the recut log.
- Seed `cutting.mjs` (after trims): six cut sheets from jobs, the one job whose fabric is fully in stock gets fabric issued, three lays, units cut with a few rejects, finished and closed (reconciliation unaccounted 0 m), bundles of 12 made from it, seven recuts across the reasons.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (8 groups): the seeded closed sheet reconciles (lays add up to the metres used, unaccounted 0), its 6 000 units cut are in the job's units and the bundles add to them, its two job steps are ticked; from-job validation (no job, unknown job, a second open sheet, a job without a BOM) and the new sheet's lines and unit rows equal the BOM and the job; units validation and the per-size roll-up (the other sizes keep what they had); lays refused on a draft or closed sheet, for a roll not issued, with no metres or more than issued, a lay starts cutting, removal, finish; trims requisition once; bundle size 0 and 501 refused, bundles made from the 7 units cut, a second set refused; recut validation, cost arithmetic, totals by reason equal the list, date filter, delete; board order and ready flags; utilisation.
- The script and a later browser run found real faults, fixed: a bundle size of 0 was silently treated as 10; and the first version of the roll-up overwrote a job's whole units-cut with the cut sheets' sum (4 200 became 7) so it now updates only sizes that a cut sheet has recorded.
- Browser script (5 groups): the board and its menu, a cut sheet made from a job on screen, units saved into the job, perfects plus rejects over cut refused on screen, a lay added, removed and added again, a recut logged, cutting finished and the sheet closed from the screen (unaccounted 0), the seeded sheet's bundle run and reconciliation, recuts Pareto and one more logged, bundles waiting and utilisation matching the API. No page errors; the one failed call is the intended 400 for perfects plus rejects.
- Upgrade path: an existing database at 0010 started on this build: 0011 applied once, 6 recut reasons, the five older cut sheets still listed, a restart changed nothing.
- Regression on a fresh database: seed clean and a second run skips all 12 sections; Phase 2, 3, 4a, 4b, 5a and 5b server scripts, 22 of 22 robot pages, the Phase 4a, 4b, 5a and 5b browser scripts, 29 of 29 package tests. The Phase 3 browser script again only complains about the known `404 /api/ref/factory-load`.

Not built or not checked (from plan 5.8 and the Phase 5c row):
- **Bundle events**: no `bundle_events` table and none of the new scan verbs (reject with a reason, split, lost, reissue, subset ticket). Bundles are made from the cut sheet but scanning stays as it was.
- Scan-driven scores, order-progress scans and prediction method 1 (from bundle scans) are not built, so the Phase 4b prediction still uses the pace method.
- Recuts do not reduce or add fabric on the ledger (the metres are in the lays already) and do not add garments to the units; they are a log with a cost.
- Cutting efficiency (garments per cutter hour) is not built. Markers with size ratios and the fabric deal-out by lay are not built (lays record rolls and metres only).
- Roll-up rule: a size without cut sheet units keeps the units cut typed on the older screens. A job with two cut sheets sums them per size.
- Old cut sheets (made on the Issue by cut sheet screen) have no unit breakdown, so they show a note instead of the grid and cannot make bundles.
- Trims requisitions made on issue are tied to the job and sheet; their picking happens in Trims (the board shows them as not ready until picked).
- Printing was not tried on a real printer; the cut sheet layout is my version of the plan's description, not copied from the factory's own sheet.
- Fabric issue is still the older Issue by cut sheet screen (a link from the cut sheet page), not rebuilt.

Decisions made without asking:
- Make-from-job rating = the BOM's fabric metres divided by the job's units, so it already includes the BOM's wastage.
- The recut labour rate defaults to R1.20 a minute when none is typed (a placeholder; it should come from Costing's minute rate).
- The cut sheet closes through the existing close (so its reconciliation and remnant returns behave exactly as before), with the metres taken from the lays.

Next: Phase 5d (returns, RTV, adjustments, transfers, reconciliation).

Commit: see git log.


## 16 November 2026: Phase 5d (returns to vendor, adjustments, transfers, sales, reconciliation)

Built:
- **Migration `0012_stock_operations.sql`** (additive): `rtvs` and `rtv_lines`, `stock_adjustments` and `stock_adjustment_lines`, `warehouse_transfers` and lines, `material_sales` and lines; the adjustment and return reasons are inserted into `reason_codes`.
- **Server** (on `/api/stock`, `stock/ops.ts`): **returns to vendor** (a draft takes nothing off stock; sending posts RTV to the ledger and reduces the roll or lot; the vendor's credit amount and note number are recorded afterwards; draft, sent, credited, closed); **adjustments** of quantity (the counted figure, the difference is worked out), of cost (an approved revaluation becomes the item's cost in the valuation) and from a **stock take** (a count sheet per warehouse; only the differences become lines) with **approval** before anything changes (and a refusal if the roll has moved since the adjustment was made); **transfers between warehouses** (a roll or a whole lot changes warehouse; part of a trim lot becomes a new lot with its own label; the ledger gets TRANSFER_OUT and TRANSFER_IN that cancel, so the balance is unchanged but quarantine stock is counted apart in the valuation); **sales of material** (remnants, surplus fabric or trims to a customer, VAT at 15%, the stock leaves as SALE); and the **ledger reconciliation** (every roll's balance against its ledger, trim lots below zero, with a "correct the ledger" action that needs a reason).
- **Web** (Materials, Stock menu): Adjustments (with the stock take sheet), Warehouse transfers, Returns to vendor, Sell material; Insights: Ledger reconciliation (administrator). Paper: return note, stock take count sheet, sale note. Roll IDs or trim labels can be typed in any case.
- Seed `stockops.mjs` (last): a return sent and credited and one still a draft, a damaged-roll adjustment approved, a stock take waiting for approval with three counts (one matching, one short, one over), a revaluation approved, a transfer of part of a trim lot to the main store, a sale of two remnants. After it the reconciliation shows 67 of 67 rolls matching.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (5 groups): the RTV rules (vendor, reason, "other" without a note, no lines, more than on hand, unknown roll), nothing moves until sent, the posted RTV row, the roll equal to its ledger afterwards, send twice, credit before send and delete after send refused, a trim lot returned; adjustment rules, nothing moves until approved, approval posts ADJ_UNITS, approve twice refused, an adjustment on a roll that moved since is refused, the count sheet makes lines only for differences, a revaluation changes the average cost only on approval; transfer rules, a roll moved to quarantine with a cancelling out and in pair and its balance unchanged, a part-lot move makes a new labelled lot, a whole-lot move changes the warehouse; sale totals (12 m at R20 = R240 + R36 VAT = R276); reconciliation clean after everything, then a roll's balance changed by hand is reported, correcting needs a note, and a second correction is refused.
- Browser script (5 groups): a return made, sent and credited on screen (roll ID typed in lower case); an adjustment made and approved, the count sheet loaded and one short count recorded and approved; a roll transferred to quarantine and a second move refused on screen; a sale with VAT shown; the reconciliation tiles and the new ledger kinds. No page errors.
- Regression on a fresh database: seed clean, a second run skips all 13 sections; Phase 2, 3, 4a, 4b, 5a, 5b server scripts and the Phase 5c server script, 22 of 22 robot pages, Phase 4a, 4b, 5a, 5b, 5c browser scripts, 29 of 29 package tests. The Phase 3 browser script again only complained about `404 /api/ref/factory-load`.

Not built or not checked:
- No four-eyes rule: the person who made an adjustment can approve it (the demo has one user). The approval needs the `stock.adjust` permission, which was not exercised with real roles.
- A cost adjustment overrides the average cost for the whole item from then on; it does not restate earlier ledger rows, and later purchases do not blend back into the average. That is a simplification.
- A stock take in the older Stock Take screen still changes a roll immediately (as before); the new count sheet is the approval route. Both post to the ledger.
- Warehouse transfers move whole rolls only (a roll is not split). Transfers do not need a receiving step at the other end.
- Returns from the floor to stock use the existing Issue/Return screen (roll) and the Trims requisition (trims); there is no separate customer-returns document yet (Phase 7a).
- Sales are not invoiced yet (Phase 7b); no customer master link beyond the typed name.
- Printing was not tried on a real printer.

Decisions made without asking:
- Approval is what changes stock; creating is free. That keeps a mistaken count from changing the books.
- A revaluation is recorded as a ledger row with no quantity and a unit cost, and the valuation uses the latest one in place of the purchase average.

Next: Phase 6a (Quality).

Commit: see git log.


## 16 November 2026: Phase 6a (Quality on, defects on bundles, measurements, AQL audits)

Switched on and scrubbed:
- **`QMS_ENABLED` is now `true`** in both `features.ts` files (they agree). CLAUDE.md said not to do this without Wian because the starter lists came from a real client's workbook. You said go with phase 6, which I took as Wian's go-ahead; I also checked before switching it on. The starter lists (`qmsSeed.ts`) hold generic quality wording only (reason codes, tick-sheets, KPI names, agendas). I found and replaced these real names: the retailer's name on the Inspections screen ("Confirm the level with ... QA SOP", visible to anyone) and in a code comment, "Argento" in three visible texts (the Inspections dialog and the tick-sheets intro) and two comments, and "Ivania's" in two comments. `grep` for the retailer, Argento and Ivania now finds nothing in the quality code. **Not changed, and not part of the quality system:** `om/controlPanel.ts` still has a "Mr Price Sport" loader for a real client's on-order report, and `om/storage.ts` seeds an admin user with a real person's email (both came in with the Argento merge). I left them because they are outside this phase; they should go before the demo is shown outside the company.
- Demo data for the quality system (`scripts/demo/quality.mjs`, after cutting): 15 inspections on five forms over 12 days, 15 non-conformances (some closed with five whys), customer rejects, audit findings and daily log entries.

Built:
- **Migration `0013_quality.sql`** (additive): `bundle_rejects`, `quality_measurements`, `aql_audits`. (The plan's `ALTER qms_inspections` for bundle and line columns was left out: that table is made lazily by the quality code, and the bundle link lives in `bundle_rejects`.)
- **Shared package**: `lib/production-calc/src/aql.ts` (the sample size and accept numbers the inspection form already used, plus the pass rule: no critical defect, majors and minors within their accept numbers). 31 package tests (two new).
- **Server** (`/api/quality`, `quality/index.ts`): defects on a bundle by reason (the reason must be on the quality system's own reason list, "Other" needs a note, the reasons logged cannot exceed the bundle's quantity or, once scanned off the line, its recorded rejects), with severity, where it was found, operator, repaired or scrapped and rework minutes; the Pareto; **DHU** (defects per hundred units examined) by line; defects by operator; reject % by style and customer; **cost of poor quality extended** (scrapped garments, rework minutes at the Costing minute rate, recuts from Cutting, customer rejects); measurements against the style's spec (target and allowed range per size; a reading exactly at the limit is in, anything beyond is out); AQL audits (lot size gives the sample and the numbers allowed; pass or fail by the numbers; **a failed audit blocks shipment until a later audit passes**, shown on the job summary card and available as `GET /api/quality/aql/status` for Phase 7a to use).
- **Web**: a new module **Quality** (`/quality`): Quality insights, Defects on bundles, Measurements (flags a reading out of tolerance as it is typed), AQL audits (the plan shows as the lot size is typed, with a live "would pass or fail"), and a Quality system group that opens the existing Inspections, dashboard and records in Order Management. Paper: measurement sheet from the spec, AQL audit sheet.
- The robot's defect names now come from the quality system's reason codes (the existing code already did this when the system is on), so a defect counted at the end of a shift has the same name as one logged on a bundle.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web). Package: 31 of 31 tests.
- Server script (6 groups): the quality system on and seeded; every defect-on-bundle refusal; Pareto, DHU by line and operator, reject % by style and customer all add up to the defects logged; cost of poor quality lines (scrapped count, rework minutes x R2, recuts equal to Cutting's total, total equals the lines; without a minute rate the rework is minutes only); measurement refusals and the tolerance edge (at the limit in, 0.1 beyond out); AQL plan (1 000 gives code J, sample 80, majors up to 5, minors up to 7), pass at 5 and 7, fail at 6 majors, one critical or 8 minors, a failed audit blocks and shows on the job summary, a later pass clears it.
- Browser script (5 groups): the insights page with its tiles, DHU equal to the API, Pareto, DHU by line and cost of poor quality; a defect logged on screen and marked repaired and an over-large one refused; a measurement entered with the out-of-tolerance flag shown as typed and saved; an AQL audit recorded as FAIL then a passing one clearing the block; the existing inspections, dashboard, records and Settings, Quality pages open with content. No page errors.
- A first run of the insights screenshot showed the DHU line as a raw id; fixed to use the line name from the shared lines list.
- Regression on a fresh database: seed clean, a second run skips all 14 sections; every earlier server script and browser script passes (the Phase 3 browser script again only complains about the known `404 /api/ref/factory-load`).

Not built or not checked (plan 5.10 and the Phase 6a row):
- **Bundle defects are logged on the Quality screen, not from the scan screens**: the off-scan and the examining scan still record only perfects and rejects. A defect-by-reason prompt on those scans is not built.
- DHU per **operator** is not possible honestly: defects are attributed to the operator who sewed the bundle where the examiner entered one, but units examined are recorded per examiner, so only defects are shown by operator and units by examiner (in the API); DHU is by line.
- Measurement capture is on a screen (a tablet works) and prints a sheet, but has no photo and does not feed the "Measurement gap" KPI on the quality dashboard.
- The AQL audit does not yet stop anything because there is no shipment until Phase 7a; it is a flag the job summary shows and an endpoint to check. It has no photo upload or PPO screen (the API accepts a PPO id).
- Customer returns by reason and supplier fabric quality (from receiving inspections) are not added to the new insights page; the receiving inspection still raises its non-conformance as before.
- Cost of poor quality values scrapped garments at the job's selling price, and no job has one yet, so the demo shows R 0,00 for scrapped garments with a note (the unit value can be passed to the API). The customer-reject value needs the same unit value.
- The quality system's own screens were not changed apart from the real names; they are the older Argento screens and still talk about "workbook" and control points in places.

Decisions made without asking:
- Took "go with phase 6" as permission to switch the quality system on (see the top of this entry), and removed the real names I found before doing so.
- Kept the two AQL levels the form already had (2.5 and 4.0); the plan's "AQL level" choice is these two.

Next: Phase 6b (Maintenance).

Commit: see git log.


## 16 November 2026: Phase 6b (Maintenance)

Built:
- **Migration `0014_maintenance.sql`** (additive): `machines`, `breakdowns`, `service_schedule`, `services`, `machine_moves`; nine breakdown reasons in `reason_codes` (kind `downtime`).
- **Server** (`/api/maintenance`, `maintenance/index.ts`): machines with generated asset numbers (MC-0001) and serials (a serial is unique within a type); register, edit, status and **moves between lines** (who and when; a spare put on a line goes into service; off the lines becomes spare); a one-off and an admin endpoint that make machines from the old machine register's counts for types that have none (the register is empty in the demo, so the demo machines are made by the seed); **breakdowns**: reported from the line (machine, what is wrong, who, how many people are affected) which puts the machine in repair and **starts a "Machine breakdown" stoppage on the line**; closed by the mechanic with their name, what was done and a signature, which works out the minutes, puts the machine back in service, closes the stoppage and **writes the minutes into End of shift's lost time** (the same path as a stoppage captured at the line); a breakdown can also be captured from paper afterwards with the time it really happened (up to 90 days back), and that day's lost time is updated; the **preventive service schedule** (by machine type or one machine, interval in days, a checklist), what is due or overdue (worked out from the last service done, else the purchase date), and recording a service with the checklist (a failed item needs a note); and the **downtime dashboard** (breakdowns, minutes down, mean time to repair, by line, type, problem and machine, repeat faults, operator minutes lost, cost at the Costing minute rate, share of available operator minutes, machines in repair now).
- **Web**: a new module **Maintenance** (`/maintenance`): Machines (filters, register, move, a page per machine with its breakdowns, services and moves), Breakdowns (a report form for the line tablet and an open list where the mechanic closes), Service schedule (due and overdue with a tick-list, and the schedules), Downtime dashboard. Enter scores has a **"Machine broke down"** button on each line that opens the report with that line chosen. Paper: breakdown report sheet (blank or filled from a record), service checklist, machine card.
- Seed `maintenance.mjs` (after quality): 29 machines on the demo lines with two spares, a weekly clean and oil and a quarterly full service, 37 services recorded (some left overdue on purpose, one with a failed check), 14 closed breakdowns over three weeks (one machine with a repeat fault) and one open, and a move.

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (6 groups): unique generated asset numbers and the filters; every machine refusal (type, status, line, date, duplicate serial, duplicate asset number), moves and status rules; every breakdown refusal (machine, reason, "other" without a comment, operators, future, over 90 days, not on a line, already open), the stoppage opened and closed, the minutes worked out (40), End of shift lost time equal to the closed breakdown stoppages, a breakdown captured three days later updating that day; schedule rules and the due maths (purchase date + interval when never serviced, then last done + interval), the failed-item note rule, deleting a schedule; the dashboard adding up (by line, type and reason equal the minutes down; cost equals operator minutes x rate; share equals operator minutes over present minutes; the seeded repeat fault listed); the register import (3 owned, 1 in repair, and a second run makes none).
- Browser script (5 groups): machines list equal to the API, a machine registered and moved on screen, a breakdown reported and closed on screen with the close button disabled until the mechanic signs, the "Machine broke down" link opening the report with the line chosen, a service recorded with a failed check refused without a note and saved with one, and the dashboard equal to the API. No page errors.
- Regression on a fresh database: seed clean, a second run skips all 15 sections; every earlier server and browser script passes. **One earlier script needed a change, not the product:** the Phase 3 browser script started a stoppage on the first demo line and then clicked "Stop" without saying which; the maintenance seed leaves a breakdown open on that line, so there are two Stop buttons. I made the script click the "Waiting for work" one. Its only other complaint is still the known `404 /api/ref/factory-load`.

Not built or not checked:
- The "mechanic" role and the operator kiosk (Phase 9) do not exist as separate sign-ins; everyone in the demo can report and close. A real tablet and a real signature pad were not tried: the signature is a typed name.
- A breakdown stoppage is for the operators you say are affected (default 1); it does not stop the whole line unless you say so, and the efficiency formula treats "Machine breakdown" as inside the line's control (the Phase 3 setting), so it lowers the efficiency on standard minutes.
- Closing a breakdown replaces any "Machine breakdown" minutes someone typed by hand in End of shift for that line and day with the sum of the stoppages (the rule from Phase 3). This overwrote the demo's typed machine-breakdown minutes on the days it touched.
- Spare parts (as items of kind spare in Trims) are not linked to breakdowns or services. Services are not tied to hours of use, only days.
- "Machines in repair against what the plan needs" is only the in-repair count by type; the plan has no machine needs per job.
- After-costing's apportioning of downtime minutes to the job is Phase 8.
- Printing was not tried on a real printer.

Decisions made without asking:
- The downtime share of available time uses operator minutes (minutes down x people affected) over the operator minutes present, so it matches the efficiency maths.
- A schedule applies to every machine of its type that is in service, in repair or spare; disposed machines are left out.

Next: Phase 7a (Finished goods, sales orders, despatch).

Commit: see git log.


## 16 November 2026: Phase 7a (Finished goods, sales orders, despatch)

Built:
- **Migration `0015_finished_goods.sql`** (additive): a `grade` column on `stock_txns` (first or second); a unique index on `skus` (style, colour, size); `sales_orders`, `sales_order_lines`, `allocations`, `fg_receipts` and lines, `fg_picks` and lines, `shipments`, `cartons` and `carton_lines`, `fg_returns` and lines; five customer-return reasons in `reason_codes`.
- **SKUs** (`fg/skus.ts`): one per style, colour and size, made on demand from a job's size matrix with a code (STYLE-COLOUR-SIZE) and a barcode (SKU0000001). Price comes from the job's unit price, else the customer's newest price list line for the style.
- **Sales orders** (`sales/orders.ts`, `/api/sales/sales-orders`): made from a job or by hand, status worked out from the lines (open, part allocated, allocated, part shipped, shipped, invoiced; cancelled and closed by hand), allocation against available-to-sell (firsts less allocations, so stock cannot be sold twice), release, cancel, and an **import** that reads a customer's file through their own size, colour and style codes (`xrefs`): all rows are checked first and nothing is made if any fail, one order per PO and ship-to.
- **Finished goods** (`fg/index.ts`, `/api/fg`): receipts from examining, off-line or a contractor (a suggestion from the bundles scanned off the line less what was already received; rejects need a reason that adds up; no more than 110% of the ordered quantity; packed units on the job updated), stock by SKU, grade and bin with a ledger per SKU, **pick lists** split across bins, **cartons packed by scanning** a SKU barcode (refuses a SKU not on the pick or more than was picked), **shipments** for one customer, **shipping needs a signature, is refused while any job on it has a failed AQL audit**, posts the stock off the ledger, updates the order lines, the allocation and the job's dispatched units and marks a fully dispatched job **Dispatched with the date**, delivery with a proof-of-delivery reference, customer returns back into stock with a reason, counts and bin or grade moves with a reason, and a report (stock value and age, on time and in full by customer, returns rate).
- **Web**: a new module **Product stock** (`/fg`): Stock, Receive from the line, Pick and pack (pick, scan station, cartons), Shipments (plan, ship, deliver), Customer returns, Count and move, Report. The Sales module gained **Sales orders** (list, import, order page with allocate, release, make pick) and **Customer codes**. Paper: goods received note, pick list, 100 x 150 mm carton label (barcode and QR), packing list, delivery note with the release signature block, return note, sales order confirmation.
- Seed `fg.mjs` (after quality, so a failed audit exists): one order delivered in full, one half shipped with the rest allocated, one packed with no shipment, one picked with a carton still open, one **planned shipment held by a failed AQL audit**, one allocated not picked, one with nothing made, a customer return, and size codes for a customer.

Also fixed in passing: `GET /api/robot/ext/dash` ordered rows by day only, so rows for the same day came back in an arbitrary order and a rebuild could reshuffle them. It now orders by day and line. **This explains the Phase 3 "rebuild reproduces every row identical" check that failed on reused databases and that I could not explain earlier: the rows were always identical, only their order varied.**

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (58 checks): SKU generation is repeatable with no duplicates; sales order from a job (a second one on the same job refused); receipts refuse over 110%, reject reasons that do not add up and an unknown source; receipt posts firsts and seconds with the bin; allocation equals what is free; a second pick for the same allocation is refused; picking more than asked, an unknown barcode, and packing more than picked are refused; cartons close with weight; a shipment cannot ship unsigned; a failed AQL audit blocks shipping with the audit number in the message and a later passing audit releases it; shipping takes the firsts off, leaves seconds, updates the order (part shipped, then shipped) and marks the job Dispatched with a date; delivery needs a POD reference; delivery note data adds up (cartons, lines, weight 42.5); a customer return and its refusals; counts and transfers (more than is in the bin refused); the import (bad rows listed with nothing imported, then one order per PO with our sizes and the file prices, a duplicate code refused, over-allocating refused, a cancelled order cannot be picked).
- Browser script (9 groups): stock list equals the API and a row opens its ledger; a receipt typed on screen (the save button stays disabled until a reject has a reason) and its note prints; a sales order from a job, allocated, picked, a carton packed by scanning with a bad barcode and an over-pack refused, closed, label prints; a shipment planned from the carton, ship disabled until signed, shipped (stock off), delivered with POD, delivery note and packing list print; the seeded shipment held by a failed AQL audit is refused with the reason and stays planned; a customer return; a stock count; the report; customer codes added and removed and an import with an unknown style listing its problem row. No page errors.
- Regression on a fresh clone of the fully seeded database: seed clean, a second run skips every section; every earlier server and browser script passes. The Phase 3 browser script's only complaint is still the known `404 /api/ref/factory-load`, and it needs `ROBOT_TV_KEY=testkey-0123456789abcdef` set on the API as well as on the script. Four older scripts shell out to `psql` on a database name written into them; I pointed them at the current database for the run.

Not built or not checked (plan 5.11 and the Phase 7a row):
- **Real scanners, label printers and a handheld were not tried**; the pack station takes a barcode typed or from a keyboard-wedge scanner, and prints the label and sheets through the browser.
- No put-away to bins as a separate step (the receipt takes a bin per line), no cycle-count schedule, no pallet level above the carton, no ASN (advance ship notice) or EDI to the customer, no customer-specific carton labels (the layout is one generic label), and no per-DC booking rules.
- Picks are made by the clerk from what is allocated; there is no wave picking. A SKU's stock in a bin is not reserved at pick time except by the allocation.
- **Shipping does not invoice**: `qty_invoiced` stays 0 until Phase 7b. The sales order status "invoiced" cannot be reached yet.
- The on-time figure uses the sales order's required-by date and the latest shipped date; a sales order with no required date counts as on time.
- A job's colour and size matrix decides the SKUs. The demo job "SS-26-1028" has some sizes with a colour and some without, so it shows two SKU families; this comes from the seeded job data, not this phase.
- The old eKanban "Dispatch" page (stock by customer product) is still there and still works on its own data; the plan says to retire it, but it is a visible screen with its own data, so I left it for Wian to decide.
- Permissions strings (`fg.view`, `fg.edit`, `fg.ship`, `sales.*`, `stock.adjust`) are on the routes; everyone passes in the demo, so the 403 path was not run.

Decisions made without asking:
- Stock for a SKU is the same ledger as fabric and trims (rows with `sku_id`, warehouse FG, a grade) rather than a second table.
- Available to sell counts firsts only; seconds are stock but never sold by allocation.
- A receipt may exceed the ordered quantity by up to 10%.
- A customer return can go back as first or second (default second), into bin RETURNS.
- The cost of a SKU is entered by hand (`PUT /api/fg/skus/:id`); the demo seed uses 62% of the selling price so stock has a value.

Next: Phase 7b (CMT operations and invoicing).

Commit: see git log.


## 16 November 2026: Phase 7b (CMT operations and invoicing in and out)

Built:
- **Migration `0016_finance.sql`** (additive): `cmt_operations`, `cmt_movements` with `cmt_movement_lines` and `cmt_movement_items`, `invoices`, `invoice_lines`, `payments`, `finance_settings` (price tolerance 1%, quantity tolerance 0%); six invoice dispute reasons in `reason_codes`.
- **CMT** (`finance/cmt.ts`, `/api/finance/cmt`): an operation is a job sent to a contractor for sew, embroidery, print, wash or full CMT at an agreed rate; issue notes (CMTI-) send cut units by size (at most 110% of the size ordered) and trim lots, return notes (CMTR-) take garments back as perfects and rejects (rejects need reasons that add up, no more than is out), both **signed**; trim lots go off the ledger as `CMT_ISSUE` and come back as `CMT_RETURN`, so **stock at the contractor is on the ledger**; an operation closes only when every unit and every trim is back; a stock-at-contractors report.
- **Invoices out** (`finance/invoices.ts`, `/api/finance`): a tax invoice **from a shipped shipment** (lines from what was in the cartons, the order's prices, VAT 15% by the customer's treatment, due date from their terms, no price means refused, no invoice twice for a shipment, not dated before the shipment), manual invoices for charges with no goods (VAT per line), credit notes (per line, never more than invoiced or than is unpaid), void (not once paid, credited or exported), payments (not more than owing), the sales order line `qty_invoiced` kept up to date and a sales order becomes **invoiced** when everything shipped is invoiced.
- **Bills in** with **matching**: a supplier bill is checked line by line against the purchase order line (received less already invoiced, at the order price); a contractor bill against the CMT operation (perfects returned less already invoiced, at the agreed rate, so rejects are not paid). Beyond the tolerance it is **held as disputed with the reason** (price, rate, quantity, nothing received, other); a line tied to no order is held. Approve (a disputed bill needs a note saying why it is paid anyway), dispute by hand, match again, and **a bill must be approved before it can be paid**. A supplier's invoice number is unique per supplier.
- **Money**: payments in and out; **receivables and payables ageing** (not yet due, 1 to 30, 31 to 60, 61 to 90, over 90 days past due, as at any date, buckets always add up to the total owing); a customer **statement**; a supplier **remittance advice**; an **accounting export** (CSV, credit notes negative, mark as exported); a summary for the overview.
- **Web**: a new module **Invoicing** (`/finance`): Overview, Invoices out (including the shipments waiting to be invoiced), Bills in (capture with pickers from an order or a CMT operation), Match and approve (with the tolerance), Payments, Receivables, Payables, CMT contractors (operations, issue and return forms, stock at contractors), Accounting export. Paper: tax invoice, credit note, statement, remittance advice, CMT issue note, CMT return note.
- Seed `finance.mjs` (after fg): the delivered shipment invoiced and paid with a credit note on it and the part-shipped one left waiting to be invoiced; older invoices for five customers that put receivables in every age band; three CMT operations (one back and closed, one part back, one just sent out with trims); supplier bills (two matched with one approved and paid, one 5% over held, one for a service with no order); contractor bills (one at the agreed rate approved and part paid, one **2% over the agreed rate held with its reason**).

Checked (and how), local PostgreSQL 16, headless Chromium on a production build:
- `node scripts/tc-diff.mjs`: no new errors (34 API, 46 web).
- Server script (99 checks): VAT is 15% of the goods; the due date is the invoice date plus the customer's terms; an invoice dated before the shipment, in the future or twice for one shipment is refused; credit note limits; part then full payment, a paid invoice cannot be paid again, no void with payments; voiding gives the shipment back and takes the quantity off the order lines; ageing puts a 130-day-old invoice in over 90, the others in the right bands, the buckets add up to the total and the total equals the unpaid balance of every open invoice, a later "as at" date moves invoices into older bands; the statement adds up; every CMT refusal (wrong kind of vendor, unknown size, over 110%, unsigned, more than the lot holds, more than is out, reject reasons that do not add up, closing while units are out, cancelling after goods moved); the lot balance and the ledger after issue and return; matching (at the order price matched; 5% over disputed for price; 0.5% over matched inside the 1% tolerance; more than received disputed for quantity; no order disputed; another supplier's PO line disputed; duplicate supplier invoice refused); approval rules; **a contractor bill 2% over the agreed rate is disputed with the rate reason and the 2% in the note**, one at the rate for the perfects is matched, one for the rejects too is disputed; the operation's invoiced and left-to-invoice figures; AP ageing adds up; remittance; the export (credit notes negative, totals equal rows, a CSV with a header row, marking exports once, an exported invoice cannot be voided, only credited).
- Browser script (9 groups): the overview tiles equal the API; one click invoices a shipment and the waiting list empties; an overpayment refused, a part payment, a credit note raised, the tax invoice prints; a bill 5% over is held as "Price higher than the order", the Approve button stays disabled without a note, then it is approved and paid; the seeded contractor bill 2% over shows "Rate higher than agreed"; a CMT operation made, issued (button disabled until signed), close refused while units are out, a return whose button stays disabled until the reject has a reason, notes print, closed, a contractor bill for exactly the perfects is matched; receivables and payables equal the API with a statement and a remittance printing; payments list; the export and its CSV. No page errors.
- Found and fixed while testing: a bill against another supplier's PO line was still counted as invoiced on that line; the CMT return form quietly labelled rejects "Other" when no reason was typed (now the button stays disabled); the action messages showed a generic text instead of the document number (credit note, CMT note).
- Regression on a fresh clone of the fully seeded database: seed clean, a second run skips every section; every earlier server and browser script passes (the Phase 3 browser script still ends on the known `404 /api/ref/factory-load`). The 7a browser script needed one change: a shipped order that has been invoiced is now "invoiced", not "shipped".

Not built or not checked (plan 5.13 and the Phase 7b row):
- **No link to a real accounting package**: the export is a CSV. Its columns (date, document, type, account code, name, reference, net, VAT, gross, VAT code, currency, due date) are a guess at what Sage or Xero will map; nobody has tried to import it.
- **After-costing is Phase 8** (costed against actual per bucket with the cause, job margin, minute rate trend); this phase gives it the invoices and contractor bills to read.
- Contractor bills are matched against a **CMT operation**, not a production purchase order; a PPO can be linked on the operation (`ppo_id`) but nothing reads it. Contractor "rates" are one rate per unit; there is no per-size or per-operation rate card.
- A contractor's returned garments are not received into finished goods automatically: do it as a receipt from the contractor under Product stock.
- Foreign currency: invoices carry a currency but the amounts are not converted; everything shown is rand. No withholding tax or retention.
- Payments are recorded, not made: there is no bank file or bank reconciliation. A payment cannot be undone (raise a credit note or journal outside this system).
- No approvals by amount (one finance approver), and no email or WhatsApp of invoices, statements or remittances: they print.
- Cash committed in purchase orders and the actual-versus-costed minute rate (plan 5.13 insights) are not shown.
- Permission strings (`finance.view`, `finance.edit`, `invoice.issue`, `invoice.match`) are on the routes; everyone passes in the demo, so the 403 path was not run. Printing was not tried on a real printer.

Decisions made without asking:
- Invoices out are issued straight away (no draft step); correct one with a credit note, or void it before it is paid or exported.
- A credit note against an invoice can only be for the unpaid part; refunding money already paid is outside the system.
- Tolerances are two numbers for the whole company (price 1%, quantity 0%), changeable on the Match page.
- A supplier bill with a line tied to no order is held for approval rather than refused, so services (courier, repairs) can be captured and paid with a note.
- Only perfects are paid to a contractor; rejects are returned without payment (the rule is in the matching, not a setting).
- The demo seed leaves one shipped shipment uninvoiced so the "To invoice" tile has something to show.

Next: Phase 8 (after-costing, reports, Today page, Management health check, AI endpoint, Sync import).

Commit: see git log.


## 16 and 17 November 2026: Phase 8 (after-costing, reports, Today, Management, AI endpoint, Sync import)

Built, in four parts:

**8a After-costing and the costing feedback loop.**
- `lib/production-calc/src/costing.ts`: the Costing screen's maths (minute rate, a proposal's buckets and final cost) as a shared pure function, plus `bucketVariance` (costed less actual, with the cause). 33 package tests.
- Migration `0017_reports.sql`: `orders.proposal_id`, `job_costing_snapshots`, `report_views`.
- `finance/aftercost.ts` (`/api/finance/aftercost`): a job's five buckets (fabric, trims, CMT, outwork and other, rejects) costed from its proposal or, failing that, the style's bill of materials; the actuals come from the cut lays at each roll's cost, trims issued to the job less returns, the contractor's bills or the line-days put onto the job at the minute rate, supplier bills on the job's purchase order lines and recuts. **Variance = costed less actual**, each with a cause (fabric and trims split into used more or less than costed and paid more or less; CMT into minutes over standard with the top lost-time reason, or the contractor billing more; rejects into recuts). A bucket with no actual says "No actual captured yet", never a saving. Revenue is the job's invoices less credit notes; margin is on actual cost. Frozen snapshots, a variance report by job, bucket and cause, and **feedback for the next proposal** (metres and minutes per unit from past jobs of the style, shown in the Costing calculator).
- **The costing push now carries the proposal onto the job**: the link, the style's SMV and a bill of materials from the proposal's rows, and the price per unit.
- Web: Invoicing, After-costing (variance page and a job page).

**8b The report framework.** `reports/` (`/api/reports`): 37 reports in a registry (key, module, columns, filters, a function that returns the rows), one router that filters by search text, sorts, groups with subtotals, pages and downloads CSV, and saved views (private or shared). The plan's standard reports (JobMasterTracking with all 34 workbook columns, overdue tasks by assignee, PO and PPO lists, stock on hand and valuation, stock movements, ledger reconciliation, open requisitions, trims shortages, stock at contractors, FG by SKU, ATS, sales order status, shipments, AR and AP aged, unmatched bills, after-costing variance, supplier and contractor scorecards, OTIF) and insight reports (late reasons Pareto, lost time by reason, efficiency by line and by job, SMV check, changeover loss, WIP ageing, fabric utilisation, recut cost by reason, DHU by line, cost of poor quality, downtime by machine, capacity against load for 12 weeks, jobs at risk, prediction accuracy). Where a module already had the calculation the report runs that same code (stock valuation, jobs at risk, prediction accuracy), so the numbers cannot differ. Web: a Reports module with one `ReportGrid` (search, filters, sort by heading, group by, column chooser, paging, CSV, saved views).

**8c Today and Management.** `mgmt/` (`/api/mgmt`): a **health check** of twelve areas (sales, styles, purchasing, materials, trims, cutting, production, quality, maintenance, finished goods, despatch, finance), each with a headline, a colour from `health_thresholds` (lower-is-worse and higher-is-worse measures), a 13-week trend and its top three exceptions; thresholds that can be edited and take effect at once (red must be on the worse side of amber); **Today** tiles for twelve roles, each a count taken from a report and linking to it; and a weekly pack (health, the jobs predicted late, the actions register with overdue first). Web: a Management module (Health check, Today by role, Jobs at risk, Weekly review with a printable pack, Thresholds). **The home page is now Today**; the old Order Management dashboard is still the first page of Order Management.

**8d The AI endpoint and the Sync import.**
- `ai/` (`/api/ai`): a bearer token in `AI_API_TOKEN` (switched off, 503, when it is not set or is under 16 characters; mounted before sign-in like the TV feed), a catalogue of the reports and their columns, run any report, and fetch one thing by its reference (job, PO, sales order, invoice, shipment, style). A job's answer carries **why it is late**: overdue steps and their owners, the late reasons given, each delivery date change with its reason, and the prediction with its cause. Everything runs on a database pool that refuses writes (`/api/ai/health` proves it by trying one); every read is in the audit log.
- `POST /api/om/import/sync-jobs`: the JobMasterTracking file as CSV text or rows (the browser reads XLSX). One row for each job and colour; **idempotent on the job number** (the same file again updates and creates nothing new, and the counts do not move); creates the styles, colours, seasons, divisions and departments, the jobs with units and prices, and writes the fabric PO date and the sewing start and end dates as critical path actuals. **All rows are checked first**; any problem lists its row and nothing is written. Dates as 2026-11-30, 30/11/2026, 30 Nov 2026 or an Excel day number; comma, semicolon or tab separated. `docs/sample-sync-jobs.csv` is a fictional file. Web: Settings, Load data, "Jobs from Sync".
- Seed `reports.mjs` (four shared saved views) and `aftercost.mjs`.

Checked (local PostgreSQL 16, headless Chromium on a production build):
- `node scripts/tc-diff.mjs`: no new errors (the web baseline's wording for 16 existing errors was refreshed: TypeScript prints a type's properties in a different order now that the home page no longer imports Order Management first; the same 46 errors).
- Server scripts: 8a 32 checks (every captured bucket's variance equals costed less actual; fabric, trims, recuts, CMT minutes and revenue each re-derived in SQL; the server's costing maths agrees with the proposals' saved final cost to 1%; the push), 8b 46 (all 37 reports run and return their declared columns; JobMasterTracking has the 34 columns; reports equal the module endpoints: Overdue, Receivables and Payables aged, valuation, jobs at risk, late reasons, OTIF, finished goods, after-costing; lost time and efficiency re-derived in SQL; search, sort, grouping with subtotals, paging, CSV and views), 8c 42 (every card equals its module's number, thresholds change colours, every role's tiles equal their reports), 8d 36 (the sample Sync file; the idempotent reload; a changed file updates; every kind of bad row; the AI endpoint's token, catalogue, read-only proof, reports equal to the report router, a late job's cause and owner, a disabled bill's hold reason, the audit log).
- Browser scripts: Phase 8 (7 groups: Today, health check, thresholds, weekly review and pack, reports with a saved view and CSV, after-costing and the calculator hint) and the Sync import screen.

Not built or not checked:
- **After-costing needs the data to exist.** The demo has actuals for only the jobs I gave them (the boxer job from its cut sheet, trims, recuts and line-days; the golfer job from its proposal). The "other" bucket (outwork and packaging) shows "No actual captured yet" almost everywhere because no bills are tied to a job's purchase order lines. Trims variance has no quantity-or-price split because trims have mixed units.
- The own-sewing actual uses the minutes people were present on the job's line-days. The demo line-days run at about 38 to 50% efficiency, so the CMT bucket shows a large overspend against a costing built at 60%; that is the data, not the maths.
- Health check trends: the last point of each is the week in progress, so it usually dips. Some areas have a count or a value per week rather than a rate (for example orders raised, receipts posted). Absenteeism shows "not measured" because the demo roll call does not place people on lines.
- Reports: CSV only (no XLSX download). Capacity against load is a simple estimate (the last four weeks of earned minutes against the standard minutes still to make). The reports' permission strings are `*.view` of each module; everyone passes in the demo and the 403 path was not run.
- The AI endpoint is not an MCP server (the plan calls that a follow-on). Its read-only pool covers the shared pool only; the older modules' own pools are not covered, though no report writes. The token was only tried with a made-up test value.
- The Sync import: the real Sync file has no Customer column, so the customer must be given for the file (or a Customer column added); Sync's status words are mapped by my guess (Production to On-Line, Delivered to Dispatched). A sized job is left alone (only a colour with a single "ALL" row is updated). No real Sync export was available to try.

Decisions made without asking:
- The home page is Today, with the old Order Management dashboard one click away.
- An after-costing bucket with no actual is left out of the totals rather than counted as a saving.
- Costing is applied to the units cut (the quantity the fabric and trims were spent on), else the ordered quantity.
- Reports read the same functions the modules use (valuation, jobs at risk, prediction accuracy) instead of repeating their SQL.
- The AI endpoint is off unless a token is set, and its token is never stored in the repository.

## 17 November 2026: Phase 9 (kiosk, paper, clock file, polish)

Built:
- **Kiosk** (`/kiosk`, `kiosk/index.ts` `/api/kiosk`): stations (a line, the cutting table, examining, packing, the gate) with an admin screen, and one tablet screen per kind with big buttons and no menus: the **line** tablet (the hour's units with +5 and -5, the stoppage buttons, "a machine broke down", bundle tickets scanned on and off the line with rejects needing a reason, a link to the line board), **cutting** (start and finish a cut sheet), **examining** (perfects and rejects by defect and severity), **packing** (scan garments into a carton, close it with its weight) and the **gate** (sign and release a shipment; a failed AQL audit refuses it). The person at the tablet types their name once and it goes on what they do. A sign-in with only the operator role is **locked to /kiosk** (`ProductRouter` in `App.tsx`). Seed `kiosk.mjs`.
- **Paper**: eleven templates that were missing (roll call, end of shift, downtime log, line change, critical path, sample request, seal card, put-away slip, materials picking list, non-conformance form, pro forma invoice) in `lib/floorForms.ts`, each printable blank or from a record, with a barcode; and a **Paper register** page (Reports, Paper register) listing every sheet in the plan's register, where it prints from and where it is captured back (`lib/paperRegister.ts`). `GET /api/om/job-steps/:orderId` feeds the critical path sheet.
- **Clock file import**: `POST /api/people/clock-import` (also `/api/robot/ext/attendance/clock-import`), and a People page. Employee by name or clock number, date, in and out; no clock record on a day in the file is absent, in after the start (more than two minutes) is late by those minutes; it is written as the roll call is, so the day's efficiency is worked out again; all rows checked first.
- **Polish**: the home page groups the apps into Plan, Make, Move and Money; modules are shown by role (`ModuleDef.roles`; an administrator, the demo and anyone with no role yet see all).

Checked: server script 22 checks (stations, the clock file's late and absent, the same file twice, another set of heading names, every bad row, nothing written); browser script 12 groups (the kiosk screens above end to end against the real endpoints, the stations admin, the grouped home, all 11 missing sheets print blank and 10 print from a record, every capture screen in the register opens, the clock file screen); the role filter by a unit check.

Not built or not checked:
- **The operator lock and the role filter were not run with a real sign-in** (the demo has no roles): `ProductRouter` and `visibleModules` are checked only by a unit check of the filter and by reading. A real tablet, scanner or camera was not tried. The kiosk screens call the ordinary endpoints, so permissions on them are as for any user.
- The line tablet does not ask why an hour came in under target (Enter scores does). A mechanic and a packer kiosk beyond what is listed are not built. The "line board" opens the existing TV page in a new tab.
- Capture-from-paper screens are the existing ones (the register links to them); I did not add a separate screen that looks like each sheet. Print from a record is on the Paper register page for the new sheets, not as a button on every page.
- The roll call sheet lists operators by their home line, and the demo operators have none, so it shows "No line".
- Clock times are read as written (no time zone); a night shift is not handled.

Decisions made without asking:
- A kiosk is a module of its own with its own shell, not the ordinary layout with menus hidden.
- "Late" means more than two minutes after the shift's first slot starts; an operator who is not in the file on a day that is in it is absent.

Next: nothing left in the plan's phases. What remains is in the "Not built" lists above, the real shift timetable and lead times, and the deploy.

Commit: see git log.

## 17 November 2026: round 2, after Wian's answers to the open questions

Wian answered the 30 questions (shift timetable, lead times, hardware, real names, accounting package, currencies, drafts, bill approval, after-costing basis, kiosk sign-in, night shifts, paper capture). This round builds what he asked for.

Built:
- **Dynamic shift timetable** (`lib/production-calc/src/shift.ts`, `robot/components/ShiftEditor.tsx`): any weekday can have its own pattern, weekends included; a pattern can hold up to 24 slots (s1 to s24), so one pattern can be a two-shift or three-shift day; a slot whose end is earlier than its start runs past midnight (22:00 to 06:00), and a night shift belongs to the day it started (`productionDay`, `activeAt`); **rotations** (`Cycle`: a list of days from an anchor date, for example 4 on 4 off or 2 on 2 off) can replace the week for the whole factory or for one line (`LineOverride.cycle`); one-off days and holidays still beat both. Breaks that fall after midnight are handled. The editor has patterns, the week or a rotation, lines with their own timetable, one-off days and a four-week preview. 40 package tests (11 new).
- **Plan, Morning, Huddle, Setup and the order plan calendar now read the shift calendar** (`planCalendar.ts` takes a `WorkCal`, either the shift config or the old list of holiday dates; `dayMinutes()` replaces the flat 480 or 540 for the day's targets). Server demo orders use it too. Enter scores, the Board, End of shift and the line tablet open on the **production day** (after midnight a night shift is still yesterday's, with an hour of grace for End of shift).
- **Business rules** (Settings, Business rules; `appSettings.ts`, `/api/app-settings`, migration `0018_app_settings`): lead times behind the delivery prediction (working days from materials to sewing and from sewing to dispatch, default 2 and 2, now read by `om/prediction.ts`), whether new customer invoices are issued or saved as drafts, the base currency, the accounting package (plain, Sage, Xero) and its account codes, a second approver above an amount for bills, how after-costing compares (units cut, shipped or both) and what it costs own sewing on (present minutes or on-standard minutes). The code holds the defaults and limits, so an empty table behaves as before.
- **Currencies**: `fx_rates` (typed in by hand), `invoices.fx_rate` (kept when the invoice is issued), invoices in another currency are refused until there is a rate, the ageing and summary count rand at the invoice's rate. Settings, Business rules has the rate list.
- **Draft invoices**: `status = draft`, not counted in the ageing or the accounting export, cannot be paid or credited, issued with `POST /api/finance/invoices/:id/finalise` (date and due date set from that day, the rate taken again). Both invoice creators take `status` and `currency`.
- **Accounting export layouts** (`finance/accountingFormats.ts`): Xero and Sage are one row per invoice line with the packages' import headings as far as they are known; plain stays one row per document. A preview shows the columns.
- **After-costing on both bases**: the job reports `compare` (units cut and units shipped against the same actual cost, costing per unit) and the page shows both side by side. The setting can make the main table follow units shipped.
- **Real names out of the code**: the on-order report importer books to a fictional customer, the seeded admin is `admin@demo.example`, the demo user email is example.com, check files and comments use fictional names. (`argento` as a module and file name is internal and was left.)
- **Kiosk**: a supervisor with their own sign-in picks their line once and the tablet remembers it (Change line goes back); the line tablet asks why an hour came in short and keeps the reason against the hour, as Enter scores does.
- **Capture from paper** (`/robot/quick`): hours, rejects and lost time as three blocks that save on their own and keep the rest of the day's record. The Paper register's end-of-shift entry points to it.
- **Demo data**: a `shifts` seed (Saturday overtime, Night shift, Two shifts, one Saturday switched on) and, in `finance`, rates for USD, EUR and GBP, an issued dollar invoice and a euro draft.

Checked: package tests 40; a server script for the shift calendar (20 checks: weekends, a one-off day, a 4 on 4 off factory, a night line on 2 on 2 off, bad input refused, rebuild over a rotation); a server script for the business rules (50 checks: settings limits, lead times reaching the prediction, drafts, rates, the Sage and Xero layouts, second approval, both after-costing bases); two browser scripts (the editor end to end, and Business rules, a draft dollar invoice issued from its page, the export package switch, both bases on after-costing, the kiosk line chooser and short-hour prompt, Capture from paper). A full fresh seed runs with no failed step. The whole earlier regression sweep (every server and browser script from Phase 2 on, on a fresh seeded database) was run again: it found three things I broke and fixed (the plain CSV header must stay unquoted, the aged receivables report and the invoiced-per-week figure must convert dollar invoices to rand and leave drafts out, and the flat slot list for older screens now counts only patterns on the regular timetable, so a spare Night or Two shifts pattern does not widen the old screens) and two tests whose expectations changed on purpose (an end time before the start now means after midnight, so a 07:00 to 06:00 slot is refused for making the pattern longer than 24 hours). After that every script passes except the Phase 3 browser script, which still ends on the known `404 /api/ref/factory-load` call (that loader is off in the demo); its own steps all pass.

Not built or not checked:
- The Sage and Xero columns follow the packages' templates as far as known and were **not tried on a live company**; the tax type names and account codes are guesses to be checked with one invoice.
- The second approver compares the typed "approved by" name with who captured the bill (the demo has one shared sign-in); real sign-in was not tried.
- A rotation is per factory or per line. There is no crew list or roll-up of who is on which crew, and the present minutes still come from the roll call or the headcount in Line setup.
- The nightly snapshot and other jobs that run at a fixed South African clock time were not changed for a night shift beyond reading the shift's own calendar.
- Reports and the health check add up invoices in their own currency; only the ageing and the finance summary convert to rand.
- The line tablet and Capture from paper were driven in a desktop browser only.
- Still guesses: the lead times (now editable), the tolerances, the default shift timetable.

Decisions made without asking:
- A draft customer invoice takes its number when saved; it is the date and the rate that are set when it is issued.
- Bills stay in rand (purchasing is in rand); foreign currency is for invoices out.
- The prediction response carries the lead times it used, so the screen can say what it assumed.

## 17 November 2026: round 3 scoped (no code changed), and the first deploy push

A scope for the next round is in `docs/ROUND3_PLAN.md`. It was written from a measured audit on a full demo seed (response times and database queries per request for 34 endpoints; requests, repeated calls and phone-width layout for 98 pages in a headless browser; counts of duplicated helpers; every place the same setting or master record is stored) and from Wian's direction. Background material he supplied is not in the repository and is not to be named or referred to.

Main findings: six screens loop job by job and run 100 to 1,900 queries per request (fast on 45 demo jobs, a problem at the target scale of 1,300 employees and 30 lines); 163 data loads in the browser have no cache; working time, planning efficiency, headcount, customers, machines, reasons and targets each live in two to four places; no page overflows sideways on a phone but 36% of touch targets are under 30 px; the modules record their own documents more than they pass work to each other.

Wian's decisions on the scope (in the plan's header): garment manufacturers only, the scale target, the operation list on the style, one planning efficiency per line, the call spine, a customer portal (scoped, not first), simple utilities tracking with a carbon figure from utilities only, and no maturity, assessment or evidence page of any kind.

Deploy: at Wian's request `sync-erp` was pushed to `demo-update` (a fast-forward from 59e2ac5; nothing on the live branch was overwritten). This is the first time anything since Phase 0 has gone to the branch Replit runs. The Replit pull, build, publish and migration box are Wian's steps; their result is not known here.

Not done: nothing in the plan is built. The audit numbers are from the demo data volume on a local machine; the row counts for the target scale are arithmetic, not measurements. Nothing was tried on a real phone or tablet.

## 17 November 2026: Wian's review of the published app folded into the plan (no code changed)

Wian deployed (pull, build, publish, seed) and walked through every module. The review is Part 8 of `docs/ROUND3_PLAN.md`, and the phases (Part 9) were reordered around it: R0 make the published app usable, R1 speed, R2 find your way (menu, help on every page, printing), then one home for every fact, daily facts, dashboards, calls, the critical path as the golden thread, the operation bulletin, the planning board, and the rest.

Measured for 8.1 (local copy, a proxy adding 5 ms each way between the app and the database): Today 1.8 s, jobs at risk 1.3 s, health 3.3 s, purchasing requirements 4.2 s, after-costing variance 7.5 s; single-query lists about 0.1 s. One server opened 15 database connections for 16 requests arriving together. This supports, but does not prove, the cause of the slow published app; the Replit deployment logs and the browser network panel have not been seen.

Causes found in the code for other review items: Help exists for 57 pages in the five original modules only; Back is hidden on a module's first page by design; the side menu is not pinned; there is no web app manifest; the Reports catalogue reads the query string once, so "Standard reports" does not filter; the cutting role's Today tile shows trims shortages.


## 17 November 2026: round 3 started (R0, R2, and the R5, R7 and R9 pieces that could be built from the current data)

Commits `297377f` (R0) and `54a6698` (R2) are earlier; this entry also covers what followed.

**R0, the published app.** One connection pool with limits and timeouts (`lib/pg.ts`), a readiness gate so nothing is served while migrations run, start-up work run once under an advisory lock and daily jobs that catch up after a cold start (`lib/once.ts`, migration 0019), set-based loading in place of job-by-job loops (prediction, requirements, after-costing, Today, health, critical-path steps), short caches, and a "did not load, try again" notice in the browser. Query counts per request and budgets are in `docs/PERFORMANCE.md`; `scripts/load/measure.mjs` checks them.

**R2, find your way.** Menu grouped by department and pinned; Back and Help on the first page of every module; help written for every page (`lib/help.ts`, `lib/help2.ts`, checked by `scripts/check-help.mjs`: every route has an entry); order numbers are links (`JobLink`); one print kit; manifest and app-shell cache.

**R5, dashboards.** `mgmt/dash.ts` builds a dashboard per module from the health check's areas (so the number on a module dashboard is the number in the health check), with week on week change, a trend chart with the threshold lines, and exceptions that link to the fix. It sits at the top of the first page of twelve modules and under each role button on Today (management shows the whole health grid, and red counts pulse on management screens only).

**R7, the golden thread (partly).** A job's timeline is derived from records that already exist (`om/thread.ts`, `/api/om/jobs/:id/timeline`, `/api/om/handovers`): no new data entry. A Handover times page lists the average and worst days between departments, with the worst job linked. The measured sub-steps do not sit on the critical path and never make a job late. The job page shows the progress bars, the timeline and every linked document.

**R9, the planning board.** The Production Robot planning board is also a module of its own (`/planning`, in the Planning and buying group), with coloured markers on each bar for fabric short, trims short, approval waiting and a quality hold, and the same problems in words on the hover card (`om/planIssues.ts`, `GET /api/om/plan-issues?orderIds=`).

Checked: the server sweep of 40 scripts passes on fresh clones apart from three tests whose screens changed on purpose (department menu, plain-word thresholds, the department home grid); those three tests were updated and pass. `p11ui` (R2, 10 groups) and the new `p12ui` (dashboards on seven modules, role dashboards, handovers and the job timeline, the planning module with legend, markers and help) pass. The known `factory-load` 404 in `p3ui` is the demo's switched-off loader and is unchanged.

Not done: the rest of R1 (a scale seed with 1,300 employees, paged lists, one shared data client), R3 (one home for facts), R4 (stored daily figures; the dashboards still calculate live, cached for a minute), R6 (the call button and one actions list), R8 (the operation list on a style), R10 to R17. The order progress bar from bundle scans, the planning board's Gantt of every job across all lines and the customer portal are not built. Nothing here has been run on Replit; run `node scripts/dev-sync-all.mjs` output (migration 0019) in the SQL step when deploying.

## 17 November 2026: round 3, R1 and R3 to R17 (everything except the items listed under "Not done")

Built in the order of `docs/ROUND3_PLAN.md`. Every migration is additive (0020 to 0031). A database that starts empty now boots with no errors and seeds with no FAIL lines (the migration runner makes the bundle tables first, and the costing rate read tolerates a missing table). Server checks are in `scripts/checks/` (`r*.mjs`), browser scripts beside them (`p11ui` to `p19ui`, `.cjs`; see the README there).

**R1 speed.** `scripts/load/` makes a site of 30 lines, 1,300 operators, 3,600 jobs and 1,000,000 bundles and measures 24 endpoints against budgets (all met); 18 indexes; stored answers (`lib/snapshot.ts`: a heavy answer is worked out once, kept, refreshed after a write and every ten minutes, and cleared at start-up so a new publish never serves an old shape); paged job list (`GET /om/orders?scope=&paged=1`); a shared load cache in the web app; polling stops when a tab is hidden; GET answers are `private, no-cache`. A 200-session replay had no errors (p95 under 175 ms). Written up in `docs/PERFORMANCE.md`.

**R3 one home for facts.** Reason lists are one table with a Settings screen (`lib/reasons.ts`); planning efficiency is per line (`robot/planning.ts`) and everything that needs a target reads it; costing fields that can be worked out are worked out and marked when a person overrides them; customer terms in one place; machines come from the asset register; Settings is regrouped into seven groups; retailer-named capacity columns were renamed (migration 0021).

**R4 daily facts.** `job_facts`, `kpi_daily`, `bundle_day` (0020) are written by `refreshDailyFacts()`; the health check, dashboards and boards read them; `/api/mgmt/facts`, `/facts/refresh`, `/kpi`.

**R6 calls.** One spine for "something is wrong, someone else must fix it" (`calls/`, 0022): a Raise a call button, a bell, a strip on the boards, an inbox with response times and escalation, one list of everything to do (calls, meeting actions, quality actions, A3). Eleven rules raise calls from the data (job late, step overdue, failed AQL, stock low, disputed bill, repeat breakdown, line under, changeover not ready, low flow, idea unanswered, in-line red, and from R15 a portal update due).

**R7 handover queue.** The next owner of a job is told (`om/thread.ts`), with a Today tile.

**R8 operation bulletin** (0023). The operations of a style with seconds, machine type and skill level; SMV is the sum; machines and skills are checked against the asset register and skills matrix; work instructions show on the line tablet; the line balance reads it.

**R9 planning load.** Demand minutes against available minutes by week (`planLoad`), the planning board Gantt, markers on bars.

**R10 asset care** (0024). Failure modes, machine page opened from a QR label, operator picked from the list, parts cost to the machine, start-of-shift check, critical spares (as trims lots), budget, repeat offenders, running-hours services.

**R11 flow** (0025). WIP by stage, limits per line, bundle verbs (reject, split, lost, reissue, subset ticket), changeover readiness, lead-time map.

**R12 daily management** (0026). Three meeting boards (line, floor, site) built from yesterday's data, standard work for leaders with a tick history, floor walks, the improvement register (action, A3, project, idea), ideas with a 48 hour answer, A3 started from data, waste in rand.

**R13 quality loop** (0027). Receiving checks, supplier and contractor quality, fabric inspection points, automatic non-conformances that need a verified fix, in-line lights, point-of-use standards.

**R14 planning and cash** (0028). Customer projections that orders draw down, a sales and operations page, plan against actual by week, customer penalties, runners and strangers, the cash cycle, a sourcing comparison that puts a rand figure on lead time.

**R15 customer portal** (0029). Off by default, on per customer. A phone-first customer shell (`/portal`) that only calls `/api/portal`: orders with eight stages, the status, date and reason the merchandiser publishes (never the internal prediction), approvals (an approval writes its date on the critical path), questions that raise a call, a packing list, read-only share links that expire and can be revoked (only a hash is stored), a log of who looked at what, a portal-only sign-in lock for customers. `scripts/checks/r15-portal-security.mjs` (42 checks) proves another customer's order, approval and shipment answer "not found", responses carry only allowed keys, no cost or minutes appear, and a revoked or wrong link is not found.

**R16 people, safety, utilities** (0030). People: critical skills cover, a training plan from the gaps (finishing an item raises the level on the skills matrix), induction and probation checklists, where the minutes went (every paid minute in one bucket), an optional team bonus calculator (off). Safety: incidents and near misses (investigate, root cause, action onto the register), a needle and blade log (a missing piece opens a near miss and a call), report from any station tablet, days since the last incident on the site board. Utilities: meters with sub-meters, readings or bill usage, usage and cost against last year, per unit made, by area, outage days, waste by stream, and carbon from utilities only. The emission factors start as placeholders and every carbon figure is flagged until someone marks the factor checked with a source and a date.

**R17 phone and floor** (0031). Rows become cards under 640 px (the shared Table copies its headings into each cell), 44 px touch targets on touch screens, a phone bar (Today, Scan, Calls, Menu), the header trimmed on a phone, an offline queue for the line tablet (hourly score, why an hour was short, stoppages, the start-of-shift check, a safety report): each write carries an Idempotency-Key, the server answers a repeat with its first answer, and a banner says how many entries are waiting. The page no longer reloads itself while offline.

**Leftovers done on the way.** TV board pages eight lines at a time with the best and worst three always shown; a Start an A3 button on each late reason; a warning when a purchase order is issued with no job; customer returns by reason on the quality insights page.

Checked: see the sweep result at the end of this entry. Browser checks were headless Chromium at 1366 px, 820 px (tablet) and 390 px (phone), against a production build.

Not done, or not proved:
- No real phone, tablet, scanner, label printer or camera was used. The offline queue was proved by switching a browser context offline, not on a real tablet losing signal; the service worker already caches the app's files, but a tablet that has never opened a page cannot open it offline.
- The customer portal's production path (sign-in by email against `portal_users`, and the lock that keeps portal users out of factory screens) was only tested in demo mode; the email claim name on the real sign-in is an assumption. Do not switch the portal on for a real customer before that is tried with a real sign-in. A staff member whose email is also in `portal_users` and who has no role is locked to the portal.
- The carbon emission factors are placeholders, not published figures. The utilities page says so until each is marked checked.
- Per-stage ETAs and prediction from scanned bundles; the planning board extras (vendor rows, styles-to-plan panel, periods, inactive lines, out-of-bounds, offline items, minute bars, write-back); defects by operation; OEE by machine; efficiency by operator and by style (units are not recorded per operator); line and day shift override screens; reports as a table-or-chart toggle and Invoicing charts; a goal tree on Today; mechanics in the critical skills cover (mechanics are not in the operator list); 5S findings feeding the actions list.
- JobLink is not on every table that shows an order number, 13 print templates were not consolidated, and the old eKanban Dispatch page is still there (Wian to decide).
- The Replit pull, build, publish and migration box have not been seen for anything after 17 November 2026 midday.

### Final sweep and the efficiency pass (17 November 2026)

**Sweep.** A database that starts empty was built with the whole demo seed (186 steps, no FAIL lines, no start-up error) and used as the template for every run. On fresh clones: all phase scripts 2 to 10 pass, all round 3 server checks pass (r3 30, r4 19, r6 24, r8-r9 14, r10 18, r11 17, r12 22, r13 21, r14 23, r15 42, r16 75, r17 10), and every browser script passes except `p3ui`, which expects a route that only exists when `ARGENTO_LOAD` is set (not a fault).

**Faults found by seeding from empty and fixed.** (1) Migration 0025 failed on an empty database because the bundle tables are made lazily: the runner now makes them first. (2) After-costing, the minute rate on the boards and the waste page read the stored costing settings, not the settings the Costing page shows (stored plus the capacity worked out from lines, calendar and operators). The two could disagree by a few per cent. They now share one function (`effectiveFactory` in `costing/index.ts`). (3) The costing seed skipped saving cost lines because the derived operators number looked like "already entered". (4) The daily section of the seed was skipped when other sections had put items on the register. (5) Seeds now refresh the daily facts before each section, and styles and bulletins are seeded before costing proposals.

**Efficiency pass (no new features).** Measured on the scale database (1,300 operators, 3,600 jobs, 1,000,000 bundles): 39 screens, all inside their budgets (`scripts/load/measure.mjs` now lists the R14 to R16 screens too). The cash cycle did 7 queries per month shown (42 for six months, 76 ms): now 3 queries in all (31 ms). The induction list did one insert per starter: now one statement. Settings: the capable level, the training look-ahead and the induction window are settings (Business rules, People) instead of constants; two new Settings tabs (Meters and carbon, Induction checklist) put the utilities and induction setup where people look for setup; hover explanations for short names (SMV, DHU, AQL, OTIF and so on) on table headings and field labels (`lib/glossary.ts`); the roll call can record minutes missed for a late or moved person.

Portal list: a customer with hundreds of orders downloaded all of them (228 kB). The list now asks for the orders in progress or the shipped ones, at most 100 of each (about 75 kB), so a phone loads what it shows.

## 20 November 2026: round 4 (menu, AI assistant, value chain, backups, stress and hardening)

Asked for by Wian after the first look at the whole system: a less cluttered menu with the open module at the top, an AI chat (administrators only, with a cost notice), a value chain map coloured by time stuck, weekly data backups, and confidence the system holds with up to about 100 users.

**Menu.** The left menu now lists modules only. The pages of the module you are in are tabs across the top. Departments open and close and the menu remembers which. Inside a module only that department is open at first. Ctrl-K, or the box at the top of the menu, finds any page. The open module scrolls to the top of the menu. The menu used to rebuild itself on every render, so it lost its scroll and open sections: fixed. The older browser scripts that looked for sub-pages in the left menu (`p4ui`, `p4bui`, `p11ui`) were changed to use the page finder.

**AI assistant.** `assistant/`: seven read-only tools, a model call to Replit's own AI service (an OpenAI-style chat endpoint with tools, reached through the connection Replit sets for the app when AI Integrations is on; no key to keep), a notice that must be accepted (cost, data leaves the system, can be wrong, administrators only), a monthly limit in rand, tokens and cost recorded for every answer, a screen with starting questions. Tested end to end with a scripted stand-in (34 server checks in `r18`, a browser script `p23ui`). **Not tried against Replit's live AI service** (proved with a scripted model and with a stand-in for the chat endpoint, `r19`), so the model name and the price figures in Settings are placeholders and the first real answers should be checked against the app's Replit credits. The assistant first used a different provider; Wian wanted it on Replit's own AI, so it was changed before any release.

**Value chain.** `chain/`: ten stages from not ordered to shipped, placed from the records (orders placed, fabric and trims received, cut sheets, bundles on a line, goods booked in, shipments); a job with no records behind it is placed by its typed status and coloured by how close its delivery date is. Colour is days in the stage against the days allowed (editable). Delivery is confirmed by a person (drag to Delivered, or a button), which sets the job's actual date and marks its shipments delivered. At scale (3,645 jobs) it answers in about 150 ms.

**Backups.** `backup/`: weekly (Friday 18:00 South African time) and on demand, to object storage when it is set up, otherwise a folder on the server. One consistent snapshot, streamed. The file carries the definition of every table. `scripts/restore-backup.mjs` restores into an empty or existing database and checks every table. Proved: backup, restore into an empty database, identical row counts in all 196 tables, app starts and numbers new records correctly. At 236 MB and 1.7 million rows: about 70 seconds, 9.5 MB, memory flat, app responsive.

**Stress and hardening** (`scripts/load/`). Sessions at 100, 200 and 400 on the 1,300-operator site (results in `docs/OPERATIONS.md`); 200 sessions with a backup running; the database restarted under load (2 failed requests, self-recovered); a 100 second soak with flat memory; 42 screens within budget. `abuse.mjs` sent 427 awkward requests and found: malformed JSON and oversize bodies answered with an HTML page containing stack frames; two endpoints and a report that returned 500 for bad ids or dates; NUL characters crashing database calls. All fixed centrally (one error handler, `fail()` maps database input errors to 400 or 409, NUL refused). Now 0 bad.

Found while seeding: the older sweep scripts and seeds were unaffected; the demo's cash cycle shows an odd figure (over 1,700 days) because the demo has very few supplier bills, which is a data shape, not a fault.

Not done or not proved: the real AI provider; a long soak (hours); Replit's own database backups and plan limits (not checked); object storage for backups on the live app (set `PRIVATE_OBJECT_DIR` to use it); real sign-in roles; real devices. Backups do not include uploaded photos and documents.


## 20 November 2026 (later): tab dropdowns, regrouped modules, bill allocation, bar dashboards, tablet mode

**Tab dropdown that opened nothing.** The menu sat inside the tab strip, which scrolls sideways, so the strip clipped it. It is now drawn on the page itself, placed under the tab, and closes on scroll, resize, Escape or a tap elsewhere (`components/NavTabs.tsx`). `p25ui` opens every dropdown tab of 11 modules and checks the menu is the top element at its own position, and that it stays inside a 390 px phone screen.

**Modules regrouped (nothing removed).** Each module's tabs were cut to a few groups: Planning board has Plan, Capacity, Demand and Review; Invoicing has Money in, Money out, Costs and cash, Payments and export (every rand-value page, including Customer penalties, Waste in rand and Stock valuation, is linked from Costs and cash); Sales, People, Quality, Daily management, Product stock, Production and Order Management were grouped the same way. Pages that existed in two modules (line changes, changeover readiness, work in progress) now have one home (Planning board, Plan). Ctrl-K still finds every page.

**Utilities moved from Management to Maintenance** (`/maintenance/utilities` and `/maintenance/utilities/capture`; the old `/mgmt/utilities` addresses redirect).

**Bills are allocated, so nothing is captured twice** (`migrations/0033_bill_allocation.sql`, `finance/invoices.ts`). A bill line can now be allocated to Utility, Waste removal, Rent and rates, Insurance, Repairs and services, Transport and courier, Professional fees or Other overhead. A utility line asks for the meter, the usage and the billing period and writes the meter reading with its cost in the same step; a waste line writes the waste entry as a cost. An allocated line has no order to check, so it is "matched" and approval is the control. Voiding the bill removes the reading and the waste entry. `GET /api/finance/allocations` gives spend by allocation and month (before VAT) and is shown as tiles on Bills in. Checked by `r20-bill-allocation.mjs` and on screen by `p25ui`.

**Dashboards.** The strip above a module's first page now has call-out tiles that share the row whatever their number, one bar chart of the weeks that were measured (empty leading weeks left out, axis labels short), and Needs attention beside it. Modules whose first page is already a dashboard (Order Management, Invoicing, Quality, Fabric store) show only the chart and Needs attention, so the same figure is not on screen twice.

**Tablet mode.** The kiosk stays a module of its own. Its screens are now built from `modules/kiosk/tablet/ui.tsx`: big picture tiles (an emoji and two or three words), a number pad, a scan panel that never opens the on-screen keyboard unless asked, a full-screen green tick, and a frame with a name button, safety, change station and a big home button. Every screen fits one tablet screen with nothing to scroll; lists too long for one screen are paged with big arrows. Built: the **line** tablet (hour score with a "why was it short" step, stopped and sewing again, machine broke, bundle ON, bundle OFF with good or bad and the reason, changeover start and "up to speed", call someone), **cutting** (pick a cut sheet or scan it, start, finish), **fabric store** (issue fabric to a cut sheet by scanning rolls, and look up a roll), **workshop** for the mechanic (machines waiting, what was done, signed with the name on the tablet) and the **gate** (let it go, signed). New station kinds `store` and `workshop`. Each floor module has a Tablet tab that opens the right station (`?kind=line` and so on; one station opens at once). The older, fuller pages are still there: add `?full=1` to a line, cutting or gate station. `p26ui` checks all of it at 1280x800, 1024x768 and 768x1024.

Not done or not proved here: no real tablet, scanner or glove-wearing hand was tried (only a browser at tablet sizes); packing and examining tablets are still the older screens; the labels are English with a picture, not translated (isiXhosa, isiZulu and Afrikaans would need a native speaker to check the wording); fabric issue refuses anything needing a manager's approval (mixed shades, extra fabric) and says to ask the supervisor; receiving fabric and trims and bundle issue from cutting to the line are not on a tablet yet; camera scanning is not on the new screens (a handheld scanner or typing is). The first run of `p26ui` on a freshly cloned database once stopped waiting for a green tick and the next run passed; the script now says which step if it happens again.


## 21 November 2026: camera scanning, factory minute rate, job flow, languages, data and process maps

**Camera scanning.** One shared reader (`lib/codeReader.ts`): the browser's BarcodeDetector where it exists, otherwise a JavaScript reader (zxing, loaded only when needed), so it works on an iPad's Safari as well. The tablet scan panel has a Camera button; rolls and garments scan one after another with the result shown over the picture. Packing and examining are now tablet screens as well (every station kind is). The fallback was proved by a fake camera filming a QR code in headless Chromium with BarcodeDetector removed (`p27ui`); a real camera, real labels and real light were not tried.

**Factory minute rate** (`costing/rate.ts`, migrations 0033 and 0034 for the allocation). The cost lines in Costing settings are the categories Bills in allocates to. Each category: a typed amount, what the bills say (average of the last N whole months before VAT, N is a setting, default 3), a tick to follow the bills (off by default: bills only recommend), a tick to include it in the rate. Planned rate, measured cost per earned minute at the efficiency really achieved, and the gap. Recommendations are plain sentences (bills differ from typed, a category paid but left out, thin bills, penalties and spares in no line, depreciation and maintenance empty). A new category added on the rate page is in the bill allocation list at once. `effectiveFactory()` carries the bills' amounts so after-costing and the daily boards pick them up; the loss tree, downtime and quality cost read `/api/costing/rate`; the calculator reads `/settings?effective=1`; the settings page never receives them so it cannot save them back. Home: Invoicing, Costs and cash, Factory minute rate. A chip shows it on the Sales order book. `r21` and `p28ui`.

**Job money card** (`finance/jobMoney.ts`): quoted value, invoiced, credited, paid, owed, penalties, standard minutes, what the job earns per standard minute after materials against the cost of a minute. On every job summary.

**Job flow (was Value chain)** (`chain/cplink.ts`, migration 0035). The board and the critical path are one record. Records date the critical path steps (`syncCpFromRecords`, nightly and on demand, never over a typed date, never around the readiness check, a dispatch date needs the quantity); a critical path date places the card; moving a card dates the steps it passes. Each card shows the next step and any overdue step; the Jobs list has a Critical path column. Moving a card forward (Done button or drag) opens a dialog that asks only what those steps need (date, outcome, late reason, dispatched quantity, readiness override) and offers a printed handover slip with a checklist for the next department. New permission `jobs.move`. `r22` and `p28ui`.

**Cutting flow** (migration 0036). A cutting start ends the job still running at the same table (recorded as implied); each job carries an expected time (0.5 minutes a garment, a setting) and a job over by more than 50% (a setting) is asked why, on the tablet when stopped by hand or by the supervisor on Cutting, Flow. Settings: Business rules, Job flow.

**Languages for the tablets** (`lib/i18n.ts`): English, Afrikaans, isiZulu, isiXhosa, chosen per tablet with a 🌐 button; English is the fallback for any phrase without wording. The three African-language texts are a first draft by the model that built them and **must be checked by a first-language speaker who works on a floor before anyone relies on them**. `p29ui`.

**Maps.** `docs/DATA_MAP.md` (what is captured, who reads it, what was an island) and `docs/PROCESS_MAP.md` (the real flow, the rule for how deep to go, how each step is known to be done, the gaps and the smallest capture for each).

Not done or not proved: no real camera, tablet, scanner or printer; the handover slip prints through the browser's print dialog and was not printed; payroll, machine cost and sample outcomes are still not connected (see the data map); Planning board load and Management were not given the minute rate chip; the measured rate uses the scored lines only, so it measures efficiency, not coverage.


## 21 November 2026 (later): the job flow board as the hub

Job flow cards now show a progress bar only where the records give a real number (materials received against ordered, garments cut, garments sewn from bundles off a line, garments packed, garments shipped), and a link to where that stage's work is done and to the job with its money card. Finance has **Jobs and money** (`/finance/jobs-money`, `GET /api/finance/job-money-list`): the same money card as a list, filterable (owed, shipped but not invoiced, below the cost of a minute, penalties). The Ctrl-K search offers "Open job <order number>" when what is typed looks like an order number. `r22` and `p28ui` cover them. Advice given to Wian: keep one record per job with lenses by role (card, list, search) rather than a module per question; payroll stays typed until the first month-end, then two monthly totals (direct and indirect), never per person.


## 21 November 2026 (later still): list order and sort choices

Rule used: work still to do is soonest due first (overdue on top) with finished work last; history is newest first; stock is oldest first (FIFO) because the oldest is issued first. Found and fixed: the fabric stock list sorted roll dates as month/day/year although they are written day/month/year, so oldest-first was wrong for some rolls. New `components/SortSelect.tsx`; sort choices on fabric stock (oldest, newest, **most used fabric first** from `GET /api/rolls/usage`, most and fewest metres left, A to Z), orders (soonest delivery, latest, newest loaded, biggest, order number; finished tabs default to latest first), cut sheets, purchase orders and the job flow cards. Job flow has an Add an order button. Not done: the same choice on every other list (invoices, shipments, history lists already open newest first). `p30ui`.

## 25 November 2026: order numbers in Ctrl-K, Utilities back in Management

Built: (1) The Ctrl-K search now finds orders. Anything typed that has a digit in it (two or more characters) is also searched as an order number, customer or style through `GET /api/om/orders?q=&limit=8` after a 250 ms pause; each order found is listed as "Critical path" and opens `/om/critical-path?order=<id>`. If the search finds nothing and the text looks like a full order number, the old "Open job" entry is still offered. On the critical path page, an order that is dispatched or cancelled now ticks "Include dispatched / cancelled" by itself so it can be shown (`CriticalPath.tsx`), and a search made while already on that page switches the order through the existing `cp-open-order` event (`CommandPalette.tsx`). (2) Utilities moved from Maintenance back to Management: pages `modules/mgmt/pages/Utilities.tsx` and `UtilityCapture.tsx`, a Utilities tab in `mgmt/hubs.ts`, help keys `mgmt:/utilities*`, the Settings link, and redirects from `/maintenance/utilities*` so old links work. This reverses the 20 November decision above. The Management module menu is limited to the `management` role in `shell/modules.ts`, so a mechanic or supervisor no longer sees Utilities in the menu; Wian to say if the Utilities tab should also be reachable for other roles. The `moduleKey === "mgmt"` leaves list in `layout.tsx` now flattens hubs that hold a list of pages.

Checked: `node scripts/tc-diff.mjs` shows no new errors (34 API, 46 web). Production build of the web app, driven in the browser pane against the local seeded database: typing 1007 lists HW-26-1007 and Enter opens its critical path; a search made while on the critical path page switched to the dispatched order SS-26-1014 and ticked the dispatched box; `/maintenance/utilities` redirects to `/mgmt/utilities`, the Management tabs show Utilities, the Maintenance tabs do not, and Ctrl-K lists both Utilities pages under Management. `scripts/checks/p18ui.cjs` was pointed at the new addresses but not re-run.

Not checked: the check scripts were not re-run; the search at scale (the server search is limited to 8 rows but was only tried on the demo order book); a real mechanic or supervisor role.

## 1 December 2026: planning board demo data

- The seed was already relative to the day it runs, so the live demo looked late only because it was seeded in early November. A fresh seed fixes the dates but the planning board still looked poor on it: three running plans with no progress (not tied to an order), overlapping bars, plans for dispatched orders, "Ready to sew" empty.
- New seed section `planboard` (`scripts/demo/planboard.mjs`, runs last): ties the three running demo plans to open orders and to the days already scored, so each shows real progress (line 1 and line 3 on track, line 2 running behind plan); cancels the overlapping and dispatched plans; lines the next orders up one after the other (one finishes after its delivery date); issues fabric for two jobs (one cut and bundled and ready to sew, one started on the cutting table).
- Checked on a clean UTF8 database: seed with no FAIL lines, planning board has no overlaps, one running behind plan, one late against delivery, Ready to sew (2), one cut sheet started. Not checked: the job flow board and the live Replit database (it needs an empty database and a full re-seed to take the new dates).
- `FORCE_PLANBOARD=1` re-runs the section on a database that already has it; the cut sheet steps then fail because the jobs are already issued.
- Seed section `bundleprogress` (runs after planboard, safe to run alone): the job counts the job page, plan hover and order cards read (online, offline, examined, packed) were all zero or inconsistent for the three running orders, because bundle scans do not write them. The section sets a funnel from cut down to packed for each, makes sure each order has a bundle run on its planned line, and creates one if missing. Run on a database that already has the planning board: `node scripts/seed-demo.mjs bundleprogress`.
