# Database guide

Read this with `docs/DATABASE_SCHEMA.md` (the generated list of every table and column) and Part 6 of `docs/SYNC_ERP_PLAN.md` (the tables still to be built).

## 1. One store: Postgres

Everything is in PostgreSQL (`DATABASE_URL`). Since Phase 1 (16 November 2026) the fabric stores data is in Postgres too; the Replit key-value store (`@replit/database`) is no longer used by the API and the in-memory copy of every key is gone.

| Area | How the code reaches it |
|---|---|
| Order management, costing, production robot, bundles, shared reference lists, Phase 0 foundation | `pg` pools (each older module opens its own; new code uses `artifacts/api-server/src/lib/pg.ts`) |
| Fabric stores (rolls, history, receivings, deliveries, cut sheets, transfers, discrepancies, claims, prices, settings) | `artifacts/api-server/src/lib/stores/client.ts` (`sql`, `tx`, `nextId`, `docTable`) and the small `*Db` modules beside it (`rolls.ts`, `history.ts`, `receivings.ts`, `transfers.ts`, `discrepancies.ts`, `pricing.ts`, `settings.ts`) plus `lib/jobsDb.ts`, `lib/deliveriesDb.ts`, `lib/claimsDb.ts`. Method names and record shapes are the same as they were over the key-value store |

How the stores tables are built (migration `0002_stores.sql`): each family is a table with the **whole original record in a `data JSONB` column** (so every page and endpoint gets back exactly the shape it always had, whatever fields a real record carries) plus ordinary columns that are copies of the fields filtered, sorted or joined on (`roll_id`, `type`, `loc`, `supplier`, `status`, `created_at` ...). The columns are written by the same code that writes `data`; read the record from `data`, filter and join on the columns. Later phases add columns beside these (item, PO line, warehouse) and never rename or drop. Ids come from `id_counters` (one atomic statement; two people saving at once cannot get the same number).

The data layer waits for the migrations before its first query (`ensureStoresSchema()`), so a request that arrives while the server is still starting waits instead of failing.

To bring data over from a Replit key-value store, see `scripts/migrate-kv-to-pg.mjs` (section 5 below).

## 2. How tables get created

1. **Migrations (new way, from Phase 0).** SQL files in `artifacts/api-server/migrations/`, listed in `artifacts/api-server/src/migrations/index.ts`, applied once each at start-up by `src/lib/migrate.ts` and recorded in `schema_migrations`. All new tables and columns go here.
   - Additive only: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, `CREATE INDEX IF NOT EXISTS`. Never `DROP`, never narrow a type. Replit's Republish shows a migration box that lists dropped tables or columns; it must stay empty.
   - After adding a file: add it to the list in `index.ts`, run `node scripts/dev-sync-all.mjs` (rewrites `scripts/dev-sync-all.sql`, which Wian runs on Replit before Republish), and regenerate the schema doc (section 6).
2. **Older modules** make their own tables with `CREATE TABLE IF NOT EXISTS` when they load and again from `ensureModuleSchemas()` in `src/index.ts`: `om/schemaInit.ts`, `om/controlPanel.ts`, `om/quality.ts`, `om/qms.ts`, `robot/index.ts`, `robot/ext.ts`, `robot/losses.ts`, `robot/bundles.ts`, `costing/index.ts`, `ref/store.ts`. Leave that code as it is. Costing and bundle tables appear only after the module is first used.
3. `scripts/dev-sync*.sql` (the older files) mirror the older tables for the Replit dev database. Do not add to them; use migrations.

Not every table exists on every deployment: the QMS tables (`qms_records`, `qms_inspections`, `qms_seeded`) are only created when `QMS_ENABLED` is true, which it is not in BMA until Phase 6a. `users` and `password_reset_tokens` are legacy and unused (Clerk replaced them).

## 3. Who owns what

| Area | Tables |
|---|---|
| Fabric stores (Phase 1) | `rolls`, `roll_history`, `receivings`, `deliveries`, `cut_sheets` (the cutting jobs, JC-0001), `transfers`, `discrepancies`, `claims`, `fabric_prices`, `stores_settings`, `id_counters`, `warehouses` (MAIN, TRIM, FG, QUAR), `locations` |
| Masters and styles (Phase 2) | `seasons`, `divisions`, `departments`, `categories`, `customers`, `vendors`, `xrefs`, `size_scales`, `size_scale_sizes`, `styles`, `style_colourways`, `skus` (not filled yet), `style_boms`, `style_bom_lines`, `style_spec_points`, `style_spec_values`, `style_samples`, `range_plans`, `price_lists`, `price_list_lines`, `masters_backfill` |
| Jobs (Phase 2) | The `orders` table (the job) gained `customer_id`, `style_id`, `season_id`, `division_id`, `department_id`, `category_id`, `royalty`, `customer_po`, `due_from`, `due_to`, `projected_date`, `production_date`, `actual_date`, `currency`, `ex_rate`, `created_by`, `approved_by`, `approved_at`, `job_status`, `line_ids`, `predicted_completion`, `predicted_at`, `prediction`. New children `order_colourways` and `order_units` (`order_id INTEGER` with a real foreign key and `ON DELETE CASCADE`) |
| Production robot, shift and efficiency (Phase 3) | `robot_config.shift` (JSONB inside the `main` row: patterns, week, holidays, overrides; see `lib/production-calc`), `robot_attendance.minutes_missed`, `robot_dash_daily.present_minutes / off_standard_minutes / shift_minutes / scored_minutes / present_source`, `robot_losses.reviewed`, `robot_downtime` |
| Foundation (Phase 0) | `user_roles, stations, audit_log, attachments, reason_codes, doc_numbers, health_thresholds, schema_migrations` |
| Order management | `orders` and its children: `order_date_changes, cp_steps, cp_template_versions, cp_order_template, critical_path_actuals_v2, cp_step_details, cp_order_details, cp_readiness, cp_readiness_override, cp_attachments, cp_customers, cp_lines, cp_settings`; capacity: `capacity_settings, capacity_history, factory_capacity_settings`; quality: `quality_actions, dc_rejects, audit_findings, job_card_results` |
| Production robot | config and plan: `robot_config, robot_takt, robot_order_plan, robot_balance`; hourly: `robot_scores, robot_targets, robot_daily, robot_quality, robot_hour_reasons`; line day: `robot_run, robot_dash_daily, robot_attendance, robot_losses`; improvement: `actions, a3_reports, s5_audits`; BMA only: `bundle_runs, bundles` |
| Costing | `costing_settings, costing_proposals` (one JSONB document per proposal) |
| Shared reference lists | `ref_data (key, data JSONB)`: customers, garments, lines, machineTypes, operations, operators, skills, skillSpeeds, absenceReasons, machineRegister, birthdays. Web types in `artifacts/fabric-wms/src/lib/ref.ts`, server in `api-server/src/ref/` |

### Jobs, colours and sizes (Phase 2)

Every job has at least one row in `order_colourways` and one in `order_units`. A job made on the old screens has one colourway and one row with size `ALL` that mirrors its single `ordered_quantity`, `cut_quantity` and `dispatched_quantity`; `om/jobs.ts syncJobFromOrder()` keeps it in step after every create or save. A job with real sizes has a row per colour and size, and then the old columns on `orders` are the **sums** of the units (`recomputeOrderTotals()`), so a quantity typed on an old screen for such a job is overwritten by the matrix. Write units only through `PUT /api/om/jobs/:id/units`, which recomputes the totals. `order_units.position` keeps sizes in the order they were typed (S M L XL, not alphabetical; added by migration 0005). Names are linked to ids by `ref/resolve.ts` (`customerIdFor`, `styleIdFor`, `colourwayIdFor`, `vendorIdFor`, `garmentIdFor`, `lineIdFor`; find or make, ignoring case); `backfillMasters()` links existing data once at start-up.

The migration runner makes sure the older `orders` table exists before a migration alters it (`lib/migrate.ts`), because the older modules only make their tables when first used.

## 4. Things that will catch you out

- **Ids.** `orders.id` is a `SERIAL` integer, but almost every table that points at an order has `order_id TEXT`. Join with `orders.id::text`. New master tables use `TEXT` ids so the ids already in `ref_data` (12 random characters) can be kept; documents use `BIGSERIAL`.
- **Names are the joins.** Customer, garment type, style and line are plain text on orders, rolls, cut jobs and bundle runs. There are no foreign keys to them yet. Phase 2 adds `ref/resolve.ts` and id columns; until then, match names case-insensitively.
- **Dates are mostly `TEXT`** (`yyyy-mm-dd`) in orders and the robot tables, so they sort correctly but cannot be compared as dates without a cast. New tables use `DATE` or `TIMESTAMPTZ`.
- **Numbers.** `NUMERIC` comes back from `pg` as a string. The older modules convert it themselves. `lib/pg.ts` converts `NUMERIC` and `BIGINT` to numbers for its own pool only; never change `pg`'s global parsers.
- **Robot slot ids** (`s1` to `s9`) are part of the key of `robot_scores`. Never renumber them; the shift calendar (Phase 3) must keep the same ids.
- **`robot_config`** is one JSONB row (key `main`). When garments and lines have been unified (`ref/unify.ts`), `getConfig()` ignores the garments and lines stored in it and reads them from `ref_data` through `ref/readthrough.ts`.
- **Critical path** steps are `cp_steps` (a template), per-order dates are `critical_path_actuals_v2`, late reasons and outcomes are `cp_step_details`. Lead times are calendar days. The seed steps are in `om/controlPanel.ts` (`SEED_STEPS`); changes to them must be guarded by a flag in `cp_settings` so they run once.
- **Bundles** (BMA only): `bundle_runs.order_no` links to `orders.order_no` by text only. `bundles.on_line` and `off_line` are ISO timestamp strings (empty string means not yet). The hourly view converts them to South African time in SQL.

## 5. The fabric stores families (moved to Postgres in Phase 1)

The old key-value store held keys `<prefix>:<id>`; `counter:<name>` held the last number used. Each family is now a table (second column below) and each counter a row in `id_counters`. Record shapes below were read from the code, not from a data export, and have **not been checked against real Argento data**: the `data` column keeps whatever a record carries, so nothing is lost if a real record has more fields than listed.

| Prefix | Meaning | Code that reads and writes it | Shape defined in |
|---|---|---|---|
| `roll:` | A fabric roll (key is the roll id). `rollId, type, cat STOCK/CMT/REMNANT, colour, colCode, fabricCat, len, remain, loc, supplier, customer, po, cost, comp, width, gsm, date, notes, isRemnant, sourceRoll, shade, storage_loc, photo path, garmentType`; `id` and `createdAt` | `lib/stores/rolls.ts`, `routes/rolls.ts` | `lib/api-spec/openapi.yaml` (`Roll`), `lib/db/src/schema/rolls.ts` |
| `history:` | One line per stock movement: date, rollId, type (RECEIPT, ISSUE, RETURN, REMNANT, QUALITY, RELOCATE, STOCKTAKE, DELETED, TRANSFER ...), qty, balance, operator, notes. Dates are text such as `02/10/2026, 10:00:00` (see `parseAny` in `routes/reports.ts`) | `lib/stores/history.ts` | `lib/db/src/schema/history.ts` |
| `receiving:` | A receiving (goods received): date, supplier, dn, po, receivedBy, mode, customer, location, counts, QC fields, signatures, CMT and trims fields, link to a delivery | `lib/stores/receivings.ts`, `routes/receivings.ts` | `lib/db/src/schema/receivings.ts` |
| `delivery:` | An expected delivery (`ED-0001`): supplier, delivery note, po, expected date, customer, status, expected roll lines, extra rolls, who received it and the signatures | `lib/deliveriesDb.ts`, `routes/deliveries.ts` | web `src/lib/deliveryTypes.ts` |
| `job:` | A cutting job (`JC-0001`): order number, customer, product, pattern style, delivery date, units, fabric lines (rating, markers, rolls issued), metres planned, issued, used, returns, reconciliation, status DRAFT / ISSUED / CLOSED | `lib/jobsDb.ts`, `routes/jobs.ts`, `lib/jobAlloc.ts` | web `src/lib/jobTypes.ts` |
| `transfer:` | A move of a roll between locations | `lib/stores/transfers.ts`, `routes/transfers.ts` | `lib/db/src/schema/transfers.ts` |
| `discrepancy:` | A stock-take or receiving difference, with its resolution | `lib/stores/discrepancies.ts`, `routes/discrepancies.ts` | `lib/db/src/schema/discrepancies.ts` |
| `claim:` | A supplier claim with its items | `lib/claimsDb.ts`, `routes/claims.ts` | `routes/claims.ts` |
| `price:` | Fabric price by type | `lib/stores/pricing.ts` | `routes/pricing.ts` |
| `settings:<name>` | One document per setting: `fabric-catalogue, products, garment-yields, min-thresholds, bin-layout, bin-old-stock, kanban-defaults, kanban-customers, dispatch-log, supplier-contacts, claim-settings, lot-cards, customers` | `lib/stores/settings.ts`, `routes/yields.ts` | the route files |
| `counter:<name>` | Last id used: `roll, delivery, job, ...` (`nextId()` in `lib/stores/client.ts`, table `id_counters`) | `lib/stores/client.ts` | |

`lib/db/src/schema/*.ts` are unused Drizzle definitions for roll, history, receiving, transfer and discrepancy tables that match these shapes; use them as a starting point, but check each against real records.

Prefix to table: `roll:` `rolls`; `history:` `roll_history`; `receiving:` `receivings`; `delivery:` `deliveries`; `job:` `cut_sheets` (named for what Phase 5c turns them into; the job number JC-0001 is in column `cut_no`); `transfer:` `transfers`; `discrepancy:` `discrepancies`; `claim:` `claims`; `price:` `fabric_prices`; `settings:<name>` `stores_settings`; `counter:<name>` `id_counters`.

`routes/dataExport.ts` (`/export/all`) now reads the same `*Db` modules as everything else, and `routes/claims.ts` uses `lib/claimsDb.ts`. Nothing in the API reads the key-value store any more.

**Bringing over data from a Replit key-value store** (only needed for a deployment that has real data there, such as Argento; the demo has none):

```
node scripts/migrate-kv-to-pg.mjs --dry-run      # read the store, print counts per family, write nothing
node scripts/migrate-kv-to-pg.mjs                # copy what is not in Postgres yet
node scripts/migrate-kv-to-pg.mjs --overwrite    # also replace records already in Postgres (a redo from scratch)
node scripts/migrate-kv-to-pg.mjs --from-file dump.json   # read a JSON dump from scripts/backup.js instead
```

It must run on Replit (that is the only place the store exists), after the API has started once on the new code so the tables exist. Records already in Postgres are never touched unless `--overwrite` is given, counters never go down, keys in no known family are listed and not copied, and `locations` is filled from where the rolls sit. Its logic is tested by `scripts/local/check-kv-import.mjs` (see `docs/BUILD_LOG.md`); reading the live store has not been run.

## 6. Regenerating the schema document

With the API started once against a Postgres (and ideally after `node scripts/seed-demo.mjs ref om robot costing`):

```
DATABASE_URL=postgres://postgres:<password>@127.0.0.1:54329/bma node scripts/db-doc.mjs
```

This rewrites `docs/DATABASE_SCHEMA.md`. Commit it with any migration.

## 7. The tables still to be built

Part 6 of `docs/SYNC_ERP_PLAN.md` lists them all, by module (organisation and masters, styles, sales, jobs and critical path, shift and efficiency, materials and trims, purchasing, cutting, quality and maintenance, finished goods, CMT and invoicing, reports). Each phase in Part 9 names the tables it creates. Create a table in the phase that first needs it, not before.

### Shift and efficiency (Phase 3)

The hours the factory works are one calendar, `robot_config.shift`, read through `shiftFor(shift, day, lineId)` from `@workspace/production-calc`: patterns (a list of hourly slots s1 to s9, each with a start, an end and the minutes it counts for, plus breaks), the week (which pattern each weekday uses), holidays, and day and line overrides. Slot ids never change because `robot_scores` is keyed by them; a short Friday just has fewer slots. `robot_config.slots` (the old flat list) and `robot_config.holidays` are kept in step with it for older screens and are always derived from it.

`robot_dash_daily` holds the minutes behind each line-day's efficiency. `present_source` says where the present figure came from: `attendance` (the roll call placed people on the line), `run` (the headcount in Line setup) or empty (a row from before Phase 3, worked out the old way until rebuilt with `POST /api/robot/ext/rebuild`). The formula and its definitions are at the top of `lib/production-calc/src/efficiency.ts`. `robot_downtime` rows with an end time add up per reason into `robot_losses.lost` and `detail`; a `robot_losses` row made only by stoppages has `reviewed = false` until a supervisor saves End of shift.

### Critical path and prediction (Phase 4)

The critical path is one step list (`cp_steps`) whose rows now carry an owner role, a manager role, a calendar (`cp_calendars` with `cp_calendar_holidays`) and whether lead times count working days. A template (`cp_templates` with `cp_template_steps`) is only a set of overrides on that list (a step left out, another lead time); the job's category picks the template. Dates are worked out by `schedule.ts` in `@workspace/production-calc`, never in SQL. `cp_step_details` holds the per-job assignment, manager, comments and target date.

`prediction_log` has one row each time a job's prediction changed (and one per job per night): the date, the method, the confidence, the cause and the inputs, so a wrong prediction can be explained afterwards and accuracy measured against `orders.dispatched_date`. The latest prediction is also on the job: `orders.predicted_completion`, `predicted_at`, `prediction`. `line_changes` records changeovers (job from and to, times, minutes lost); each one with minutes also has a `robot_downtime` row whose note starts "Line change #id", which carries the minutes into End of shift.


### Stock, purchasing, cutting (Phase 5)

`stock_txns` is the one ledger: a signed quantity per row with its kind (GRV_IN, ISSUE, RETURN, STOCKTAKE, ADJ_UNITS, ADJ_COST, RTV, SALE, TRANSFER_OUT, TRANSFER_IN, REMNANT_IN, REMNANT_OUT, QUARANTINE_IN, WRITE_OFF), the roll or the trim lot, the warehouse, the document that caused it (`doc_type`, `doc_id`) and the job. Fabric rolls keep `rolls.remain`; a roll's history line posts its ledger row (`lib/stores/history.ts` calls `stock/ledger.ts`), so the ledger equals `remain`. Trim and spare stock is `material_lots`, whose balance is only ever the sum of its ledger rows. `GET /api/stock/reconciliation` shows any roll where the two differ.

Documents: `purchase_orders` and lines (PO- and PPO- numbers from `doc_numbers`), `requisitions` and lines (REQ-), `rtvs` (RTV-), `stock_adjustments` (ADJ-), `warehouse_transfers` (TRF-), `material_sales` (MS-), `recuts`, `cut_lays`, `cut_sheet_units`. The cut sheet itself is still the older `cut_sheets` table (JC-0001) with its whole record in `data`; the new columns beside it (job, times, requisition) are written by the cutting module.


### Finished goods, sales orders and despatch (Phase 7a)

A **SKU** is one style, colour and size (`skus`, with a unique index on style, colourway and size). The code reads STYLE-COLOUR-SIZE and the barcode comes from the `SKU` numbering (SKU0000001 with the dash removed). SKUs are made on demand from a job's colour and size matrix (`POST /api/fg/skus/generate`, or when a sales order or receipt needs them); selling price comes from the job's unit price, else the customer's newest price list line for the style; cost price is set by hand (`PUT /api/fg/skus/:id`).

Finished goods stock is **the same ledger** as fabric and trims: a `stock_txns` row with `sku_id` set, `warehouse_id = 'FG'`, the **grade** (new column `grade`: `first` or `second`) and the bin in `location`. Kinds used: FG_IN (receipt), FG_SHIP, FG_RETURN (customer return), FG_ADJ (count), and TRANSFER_OUT / TRANSFER_IN (bin or grade moves). Stock on hand for a SKU is the sum of its rows; **available to sell (ATS)** is firsts on hand less what is in `allocations`. Rejects are counted on the receipt but never become stock.

Documents (numbers from `doc_numbers`): `sales_orders` (SO-) with `sales_order_lines` (ordered, allocated, picked, shipped, invoiced quantities, price, the customer's own SKU), `allocations`, `fg_receipts` (GRN-) with lines (firsts, seconds, rejects with reasons), `fg_picks` (PK-) with lines by bin, `cartons` (CT-, barcode) with `carton_lines`, `shipments` (SH-), `fg_returns` (RET-) with lines. A sales order's status is worked out from its lines each time: open, part_allocated, allocated, part_shipped, shipped, invoiced (cancelled and closed are set by hand). Customer returns use the `return` reasons in `reason_codes`.

What a shipment does when it ships: refuses if any job on it has a failed AQL audit (`aqlStatus`), posts FG_SHIP per picked line from the bin it was picked from, adds to `sales_order_lines.qty_shipped`, releases the matching allocation, adds to the job's `order_units.dispatched`, and when every ordered unit of a job is dispatched sets `orders.status = 'Dispatched'` and `dispatched_date` (which the on-time and in-full figures read). `xrefs` holds what a customer calls our sizes, colours and styles, used by the sales order import.


### CMT operations and invoicing (Phase 7b)

**CMT** (`cmt_operations`, CMT-): one job sent to one contractor (a vendor of kind CMT, outwork or service) for one operation at an agreed rate per unit. `cmt_movements` are the issue notes (CMTI-) and return notes (CMTR-), each signed; `cmt_movement_lines` carry units by size (an issue has `qty`; a return has `perfects`, `rejects` and the reject reasons); `cmt_movement_items` carry trim lots sent and returned. What is out at the contractor is issued less returned: by size for units, by lot for materials. Materials are on the **same ledger**: an issue posts `CMT_ISSUE` (negative, with `counterparty_type = 'vendor'` and the contractor's id) against the lot, a return posts `CMT_RETURN`, so a lot's balance falls while it is at the contractor and "stock at contractors" is the unreturned part. Cut units are not stock, so units out are only in the movement lines.

**Invoices** (`invoices`, `invoice_lines`, `payments`): one table for both directions. `direction` is `out` (to customers) or `in` (from suppliers); `kind` is `customer`, `customer_credit`, `vendor`, `vendor_credit` or `contractor`. A credit note has positive amounts, `against_id` pointing at the invoice it reduces, and lines whose `credits_line_id` names the invoice line credited. Balance of an invoice = total less payments less credit notes against it; credit notes themselves are never paid. Numbers: INV-, CN-, BILL- (our own number for a supplier bill; the supplier's number is `reference`, unique per supplier), PAY-. VAT is per line (`S15` 15%, `Z0`, `EX`); a customer invoice takes its code from the customer's `vat_treatment`.

Status: invoices out are `issued`, `part_paid`, `paid` or `void`. Bills in start as `matched` or `disputed` (set by the matching on capture), then `approved` (the only state a payment is accepted in), `part_paid`, `paid` or `void`. A bill held as disputed carries `dispute_reason_id` (from `reason_codes` kind `invoice_dispute`) and `dispute_note`; approving a disputed bill needs a note and keeps the original reason and note beside it.

**Matching** compares each bill line with `exp_qty` and `exp_price` (stored on the line): a supplier line against its purchase order line (received less already invoiced, at the order price), a contractor line against its CMT operation (perfects returned less already invoiced, at the agreed rate, so rejects are not paid). Quantity over, or price over by more than the tolerance in `finance_settings` (`price_tolerance_pct` default 1, `qty_tolerance_pct` default 0), makes the bill disputed; a line tied to nothing is disputed as "nothing received against it". `purchase_order_lines.qty_invoiced` and the sales order lines' `qty_invoiced` are kept by invoicing and reversed on void. Exporting marks `invoices.exported_at` and `accounting_ref`; an exported invoice can only be credited, not voided.


### After-costing, reports and saved views (Phase 8)

`orders.proposal_id` (new column) is the costing proposal a job was priced from; the Costing push sets it and gives the style a bill of materials from the proposal's rows (when the style has none), its SMV, and the proposal's price on the job's unit rows. `job_costing_snapshots (order_id, at, taken_by, note, data JSONB)` holds a frozen after-costing result. After-costing itself is not stored: it is worked out from the cut lays (metres at each roll's cost), the stock ledger (trims issued to the job less returned), the line-days put onto the job (`robot_run.order_id`, present minutes at the Costing minute rate) or the contractor's bills, supplier bills on the job's purchase order lines, and recuts, against the proposal (or the style's bill of materials and SMV).

`report_views (report_key, name, owner, shared, state JSONB)` are saved views of a report (filters, search, sort, grouping, hidden columns); private to the owner unless shared. The reports themselves are code (`reports/standard.ts`, `reports/insights.ts`): nothing is stored for them.

The AI endpoint and the reports read through a second pool whose connections refuse writes (`default_transaction_read_only`), selected with `readOnly()` in `lib/pg.ts`. Queries made through the older modules' own pools are not covered. `audit()` always writes through the normal pool so reads are logged.

### Kiosk stations (Phase 9)

`stations` (made in Phase 0) now has an API: a station is a sewing line, the cutting table, examining, packing or the gate. A tablet signs in with the `operator` role and a `user_roles.station_id`; the app locks that sign-in to `/kiosk`. The clock file import writes `robot_attendance` exactly as the roll call does (status, `minutes_missed`, note "Clock file").

## Business rules, exchange rates and draft invoices (migration 0018)

`app_settings` (key, JSONB value, updated_at): one row per business rule. The code (`artifacts/api-server/src/appSettings.ts`) holds each rule's default, limits and wording, so a missing row means the default. Rules: `lead.materialDays`, `lead.finishDays`, `invoice.defaultStatus`, `finance.baseCurrency`, `accounting.format`, `accounting.salesAccount`, `accounting.purchasesAccount`, `bill.secondApprovalOver`, `aftercost.basis`, `aftercost.rateBasis`.

`fx_rates` (currency, rate to the base currency, as_of): the current rate for each currency, typed in by hand. `invoices.fx_rate` keeps the rate in force when the invoice was issued (1 for the base currency). Customer invoices can now be `draft` (not in the ageing, the accounting export or payments until issued).

The shift calendar (`robot_config`, key `main`, `shift`) gained `cycle` (a rotation for the factory) and `lineOverrides[line].cycle`; slots can have a `shift` name, ids up to `s24`, and an end earlier than the start means after midnight. No table changed for this.


## Round 3 tables (migrations 0020 to 0031)

The full column list is in the generated `docs/DATABASE_SCHEMA.md`. What each migration adds and why:

| Migration | Adds | Notes |
|---|---|---|
| 0020 daily facts | `job_facts`, `kpi_daily`, `bundle_day` | Written by `refreshDailyFacts()` at start-up, nightly and after a write; read by the health check, dashboards and boards. Stored answers (`lib/snapshot.ts`) are in memory, not a table. |
| 0021 | renames the retailer-named capacity columns | No data lost. |
| 0022 calls | `calls`, `call_types` | One spine for raise, acknowledge, resolve, escalate. A rule-raised call has `source = 'rule'` and a key so it is closed when the data recovers. |
| 0023 operation bulletin | `style_operations` | The sum of seconds is the style's SMV (`smv_source = 'bulletin'`). |
| 0024 asset care | failure modes, machine checks, spares links, service rules | Parts cost is posted to the machine. |
| 0025 flow | line limits, bundle status, split and reissue columns on `bundles`, changeover readiness | Alters `bundles` (made by `robot/bundles.ts`; the migration runner makes it first on an empty database). |
| 0026 improvement | `improvements`, `leader_standard`, `leader_checks`, `floor_walks`, `action_levels` | `improvements` is the one register: action, A3, project, idea. |
| 0027 quality loop | receiving checks, supplier and contractor visits, fabric inspection points, in-line checks, point-of-use standards | An automatic non-conformance needs a verified fix before it closes. |
| 0028 planning and cash | `customer_projections`, S&OP decisions, penalties, landed-cost settings, saved sourcing comparisons | |
| 0029 portal | `portal_access`, `portal_users`, `portal_publish`, `portal_approvals`, `portal_messages`, `portal_share_links`, `portal_audit` | A share link is stored as a hash only. What the customer sees is `portal_publish`, never the internal prediction. |
| 0030 people, safety, utilities | `training_plans`, `induction_template`, `induction_items`, `incidents`, `needle_log`, `meters`, `meter_readings`, `emission_factors`, `waste_entries` | Emission factors are inserted as unchecked placeholders. Skills themselves stay in `ref_data` (`skills`, `operators`, `operations`). |
| 0031 idempotency | `idempotency_keys` | An answer is kept for a week. Used by the tablet offline queue. |
