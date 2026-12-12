# Where the BMA factory system stands, and what to do next

A third-party review, 5 December 2026. A plan only: nothing here is built. It was written from the code, the migrations, `docs/SYNC_ERP_PLAN.md`, `docs/PROCESS_MAP.md`, `docs/DATA_MAP.md` and the build log. Where something was not checked it says so.

## The short version

The system is wide and, in places, deep. Twenty modules follow the garment from enquiry to cash, with a stock ledger, reasons on everything, a shared prediction, tablets in four languages and paper templates. For an app built in about six weeks, that breadth is real.

The weakness is not a missing module. Three things will hurt more than any gap in features:

1. **It is becoming three products.** BMA, Argento and soon Antex are separate copies kept in step by hand. Every fix is done two or three times, or not at all. The audit on 29 November already had to "port where the same code exists".
2. **Almost none of it has met a real factory floor.** The build log says, again and again: no real tablet, scanner, label printer or camera. Breadth has outrun proof. A demo that sells and a system a factory runs on are different products.
3. **The foundations were laid while running.** The database is defined in two places, money is added up in floating point, business documents sit in untyped JSON, and type errors are tolerated in CI. None of these is broken today. All of them make the next year slower and riskier.

My recommendation is to slow the breadth and spend the next stretch on one codebase, a floor pilot and the foundations. After that, finish the four places where a real factory loses money that the app only half covers: material consumption, trims kitting, retailer compliance and month-end valuation.

---

## Part A. The approach

### A1. One codebase, many factories (the biggest decision)

**Today:** BMA is the product. Argento is a fork that has diverged (no finance, purchasing, cutting, bundles or portal). Antex is planned as another "separate copy". There is no company or tenant column anywhere in the 37 migrations.

**Problem:** Each client is a fork. Security fixes, such as the department check that Argento still lacks on the server, have to be made by hand in each copy. Features drift. The fourth client will be unmanageable.

**Do instead:** one repository, one deployment per client (a separate database per client is fine and simpler than multi-tenant tables), and the differences held as configuration:
- Module switches per client (the pattern already exists in `lib/features.ts`: `QMS_ENABLED`, `FACTORY_LOAD`). Make it one table, `client_config`, read at start-up.
- Brand (logo, accent colour, name) from config, not code. `brand.ts` already centralises this.
- Client-only code, such as the Mr Price import or Argento's data loader, as optional modules switched on per client.

**Cost:** an L-sized piece of work, once. The order: bring Argento up to BMA's code with its modules switched off, check it against Argento's live data on a copy, then retire the fork.

**Risk:** Argento is live. It needs a dry run on a copy of production and a rollback plan.

### A2. Prove it on the floor before building wider

The system has screens for scanning bundles, printing roll labels, PIN switching on tablets and reading clock files. The log records none of these as tried on hardware. The real failures will be dull ones. Wi-Fi drops in the cutting room. A Zebra printer ignores the browser's print margins. A gloved thumb misses a 44px button. Two tablets queue the same scan offline and replay it twice.

**Do:** a four-week pilot at Argento or Antex on one line and the fabric store, with real tablets, one label printer and one scanner. Measure what matters: scans per hour, failed saves, time to receive a delivery. Fix what breaks before adding modules.

### A3. Depth over breadth

Every module was built to "Sync level" from a feature list. The list says what a system has, not what a factory uses daily. In most factories about five screens carry 80% of the use: receive, issue, scan output, quality reject and despatch. Those five should be polished to perfection. The rest can stay adequate.

---

## Part B. The code and the database

Ordered by risk.

1. **The schema is defined in two places.** There are 37 migration files, and 15 code files still run `CREATE TABLE IF NOT EXISTS` at start-up for 49 tables. A column added in one place and not the other appears in development and not in production, or the reverse. **Fix:** one baseline migration that captures every runtime table as it is now, then delete the runtime DDL. Migrations become the only source.

2. **Money is added up in floating point.** Columns are mostly correct (`NUMERIC(14,2)` and `(16,2)`). But `lib/pg.ts` converts every NUMERIC to a JavaScript float, and totals are summed in JavaScript. A thousand invoice lines can be a cent out. Two money-like columns are `DOUBLE`. **Fix:** sum money in SQL (`SUM()` on NUMERIC), or in integer cents in JavaScript, and round only for display. Change the two `DOUBLE` columns to `NUMERIC`.

3. **Business documents in untyped JSON.** Costing proposals (`costing_proposals.data JSONB`), robot config and reference data are blobs. Nothing stops a bad field from being saved, and no report can query them easily. The 4 December audit found a proposal can be marked "Approved" by sending one field. **Fix:** move the documents that reports or money read (proposals, config that sets targets) into proper columns. Keep JSON only for true free-form settings.

4. **Names still join tables.** Customers, styles and lines were matched by name, with `ref/resolve.ts` doing find-or-create by name. A customer typed as "Mr Price" and "MRP" becomes two customers, and reports split. **Fix:** finish the move to ids, with a merge tool for duplicates (the "unify" screen is the start of one) and foreign keys on new tables.

5. **Derived counts drift.** The build log (1 December) records that the job counts for online, offline, examined and packed "were all zero or inconsistent". Counters are stored on the order and updated by many paths. **Fix:** treat scans and moves as the source (an append-only production event table, like `stock_txns` is for stock). Compute counts from it, or run a nightly reconcile that reports any count that disagrees with the events.

6. **The type check is allowed to fail.** There are 46 web and 34 API errors as an accepted baseline, and `continue-on-error` in CI. New errors hide in the old ones. **Fix:** clear them over two or three sessions, then make CI fail on any error.

7. **Very little is tested end to end.** There are 14 check files, mostly pure calculations. Nothing walks the main path: order, purchase, receive, cut, scan, pack, invoice. **Fix:** one scripted test through the API on the seeded database, run in CI. It will catch more than fifty unit tests.

8. **Offline tablets and duplicate saves.** There is a service worker and an offline banner. Only some write endpoints use an idempotency key (12 references found). A tablet that queues a bundle scan while offline and replays it can count it twice. **Fix:** a client-made id on every tablet write (scan, output, reject, receive), stored with a unique index, so a replay is a no-op. I did not check which endpoints already have one.

9. **Connection pools.** The plan says one shared pool, but there are three `new Pool` calls. Each pool holds its own connections, and a small hosted Postgres has a low connection limit. **Fix:** everything uses `lib/pg.ts`.

10. **Background jobs in the web process.** Backups, call rules, snapshots and predictions run on `setInterval`. That is fine on one server. With two (a deploy overlap, or scaling) each job runs twice. Advisory locks are used in 22 files, and I did not check that every timer is covered. **Fix:** each timer takes an advisory lock for its run.

11. **Label printing through the browser.** Roll, bin, bundle and carton labels go through the print dialog. On a label printer that is slow and margins shift. **Fix:** send ZPL to the printer, either from a small local print agent or directly to a network printer from the server.

12. **No error tracking.** Errors go to the log only. When a tablet fails at 06:10, nobody knows until someone complains. **Fix:** a hosted error tracker (Sentry has a free tier) on the web and the API, with the user and department attached.

---

## Part C. The factory process: what is missing or shallow

The process map already lists sensible small gaps, such as shrinkage tests, trim-short taps and proof of delivery. This part covers what a factory manager or a retailer's auditor would ask about that the app does not yet answer. Each item says who reads the result, following the data map rule.

### C1. Fabric: consumption is where the money goes

Fabric is usually 50 to 70% of a garment's cost. The app tracks rolls, lots, quarantine, claims and issues well. What it does not close is the loop on consumption.

- **Roll inspection by the four-point system** (points per 100 square metres, pass or fail per roll). This feeds supplier claims and the supplier scorecard. Today there is a quarantine flag but no inspection result.
- **Shade bands within a dye lot.** Rolls of one lot can still differ. The cutter must not mix shades in one lay, so the lay plan needs to know each roll's shade group.
- **Planned versus actual consumption per job.** The costing consumption (metres per garment from the marker) against metres actually issued, minus returns and end bits. This is the single most useful fabric report, and it feeds after-costing and the next quote. Phase 8 mentions after-costing, but not this loop.
- **Marker efficiency** from the CAD system (Gerber, Lectra, Optitex) as an import, not typed by hand.
- **End bits and remnants** valued and offered back to cutting before new rolls are issued.

### C2. Trims: requirement, reservation, kitting

Trims is the newest module and the most likely to stop a line, because a missing label or zip halts sewing just as surely as missing fabric.

- **Requirement by size and colour from the BOM**, with a wastage percentage per item (for example 3% on buttons, 0% on main labels). Check that the BOM explosion multiplies by the size breakdown, not only the total.
- **Reservation (allocation) per job.** Stock that is free versus stock already promised to a job. Without it, two jobs plan on the same box of zips.
- **Kitting.** A trims kit per job or per bundle, packed and signed out before the job goes to the line. The planning board's "Ready to sew" should mean fabric cut and trims kit complete. That is the clearest single readiness rule.
- **Trim cards.** Approved trim card per style (photo and sign-off) before bulk.
- **Minimum order quantities and supplier lead times**, so purchasing orders trims early enough and accepts the overrun.

### C3. Sewing and people: what South African factories actually run on

- **Piece rates and production bonuses.** Many SA factories pay a bonus above the bargaining council minimum, from efficiency. The app already measures earned standard minutes per operator and line. Turning that into a bonus calculation, exported to payroll, closes the loop the data map calls the payroll island, and it is a reason operators want the tablets to be right.
- **Bargaining council compliance** (NBCCMI: minimum wages by area and grade, short time, levies). A report, not a payroll system. Check with a client what they are audited on before building.
- **Absenteeism cost** at the minute rate per line. The data map already lists this as an open island needing no new capture.
- **Operator skill and line balancing together.** The skills matrix exists. Balancing should suggest who goes where from skills and absence on the day.

### C4. Quality and retailer compliance

SA retailers (Mr Price, Pepkor, TFG, Woolworths, Truworths) audit suppliers. Much of what they ask for is documents with dates, not inspection data.

- **A compliance register per style:** lab test reports, fit approvals, pre-production sample (PPS) sign-off, gold seal, each with a status and an expiry. It blocks shipment when it is missing, the same way AQL already does.
- **Factory-level certificates:** social audit, fire, first aid, with expiry reminders on the Management page.
- **Customer-specific AQL levels and defect lists** per retailer.

### C5. Packing and despatch for retailers

- **Pack types:** solid packs and ratio packs (for example 1 S, 2 M, 2 L, 1 XL per carton), with carton contents worked out from the order.
- **Barcodes and tickets:** EAN or GTIN per SKU, price tickets, care labels. Check that a SKU barcode exists before packing starts.
- **Advance shipping notice (ASN)** and carton labels in the retailer's format. Several SA retailers take electronic ASNs. The Mr Price order import shows the pattern; generalise it into one "retailer connector" shape (import orders, export ASN, read chargebacks), one per retailer.
- **Distribution centre booking slots** and chargebacks for late or short deliveries, feeding OTIF and the job money card (penalties already exist there).

### C6. Finance: month end, not just invoices

Invoicing in and out, payments, AR, AP and an accounting CSV exist. What a factory accountant needs at month end is missing:

- **Stock valuation:** raw materials, work in progress (by stage, at cost to that stage) and finished goods, at month end. This is the number on the balance sheet. The ledger (`stock_txns`) makes it possible; WIP needs the stage of each job, which the job flow board already knows.
- **Standard against actual cost per job:** fabric (from C1), labour (earned against paid minutes), overhead (the minute rate). The after-costing in Phase 8 should be this.
- **A direct link to the accounting system** (Sage, Xero) instead of a CSV, once a client confirms which one they use.
- **Landed cost for imported fabric:** freight, duty, clearing and exchange rate on the GRV, so stock is valued at the true cost. FX rates already exist.
- **Cash forecast from the order book:** when invoices will be raised (from predicted ship dates) and when they will be paid (customer terms exist). It is cheap to build from data already held, and owners value it.

### C7. Textiles (Antex): a different kind of manufacturing

Garments are discrete: pieces, sizes, standard minutes, bundles. Textiles (spinning, knitting, weaving, dyeing, finishing) is process manufacturing: kilograms and metres, batches, machine hours, yields, recipes and lot genealogy (this fabric lot came from these yarn lots and was dyed in this batch).

The current data model is built around the garment order with sizes. Stretching it to textiles by adding fields will make both worse. **Do instead:** a small shared core that both use:
- **Work order** with a routing (a list of operations, each on a machine or a line), and a unit of measure per operation.
- **Lots with parent and child links** (genealogy), so a fabric defect traces back to the yarn lot and forward to every garment.
- **Recipes** (dye or chemical) as versioned bills of materials.

Garment jobs become one type of work order, and knitting or dyeing batches another. This is the second-biggest decision after A1, and it should be designed before Antex code is written, not after.

---

## Part D. How the modules should talk to each other

The modules mostly read each other's tables directly. That works at this size, but it hides who depends on whom. Three rules would make it clearer:

1. **Events, not cross-writes.** When cutting finishes a bundle, cutting records "bundle cut". Production, the job flow board and prediction read that event; cutting never updates their tables. The stock ledger already works this way. Extend it to production events (see B5).
2. **One readiness question per job.** "Can this job start sewing?" is answered in one place, from fabric cut, trims kitted, PPS approved and line booked. The planning board, the Today page, the job page and the management health check all ask that one function, as the plan already does for the prediction date.
3. **Every number has one owner.** The data map's rule ("typed once, at the place it happens") is right. Write the owner of each key figure (OTIF, efficiency, DHU, cost per minute) into `DATA_MAP.md`, so two modules never calculate it differently.

---

## Part E. Suggested order

| # | Work | Why first | Size |
|---|---|---|---|
| 1 | Server permission check by department (Argento), plus its test | Open security gap on live data | S |
| 2 | One baseline migration, remove runtime DDL; one pool | Every later change depends on one schema source | M |
| 3 | Clear the type errors, CI fails on new ones; one end-to-end API test | Stops silent regressions | M |
| 4 | Idempotency keys on tablet writes; error tracking | Needed before a floor pilot | S |
| 5 | Floor pilot, four weeks, one line and the store, real hardware, ZPL labels | Proves the five core screens | M plus time on site |
| 6 | One codebase: Argento onto BMA with config, retire the fork | Stops triple maintenance before Antex | L |
| 7 | Design the work order, routing and lot core for Antex | Must come before any textile code | M (design) |
| 8 | Fabric consumption loop and four-point inspection (C1) | The biggest cost line in a garment | M |
| 9 | Trims reservation and kitting, readiness rule (C2, D2) | Most common line stoppage | M |
| 10 | Month-end stock valuation and standard against actual cost (C6) | What the owner and auditor ask for | L |
| 11 | Retailer connector shape, compliance register, pack types and ASN (C4, C5) | What retailers audit and pay against | L |
| 12 | Bonus calculation to payroll, absence cost (C3) | Closes the payroll island; gives operators a reason to use tablets | M |

Items 1 to 4 are about a week of focused work. Item 5 needs a client's agreement. Items 6 and 7 are the decisions to make with clients before more modules.

## Open questions for Wian

1. Will clients share one codebase with per-client configuration (A1), or is a separate copy a commercial requirement for any of them?
2. Which client, Argento or Antex, will host a floor pilot, and on which line?
3. Which accounting system and payroll provider do the clients use?
4. Which retailers matter most for the first connector?
5. For Antex: which processes are in scope (knitting, dyeing, finishing), and is the unit kilograms, metres or both?

## Not checked

Every claim about the database comes from the migrations and a code search, not a running database. I did not read the Phase 5 to 8 modules (purchasing, trims, cutting, finished goods, finance) line by line, so some items in Part C may be partly built. Check each against the code before planning work on it. SA regulatory points (bargaining council, retailer ASN formats) are from general knowledge and need confirming with a client.
