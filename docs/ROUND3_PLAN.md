# Round 3 scope: faster, joined up, and built around how a garment factory really runs

Written 17 November 2026, revised the same day after Wian's answers and again after his review of the published app. This is a scope, not a build. It is meant to be actioned one phase at a time by a later session, in the order given in Part 9. Part 8 is Wian's review of the published app on 17 November 2026 and comes first in priority.

Read first: `CLAUDE.md` (rules), `docs/BUILD_LOG.md` (what exists), `docs/DATABASE.md`. This document replaces `docs/NEXT_ROUND.md` as the plan for what comes next; that file is kept for the decisions it records.

Sources: the code on `sync-erp` measured on a full demo seed (Part 1), and best-practice material and site-visit notes Wian supplied. That material is not in the repository and must stay out of it: **no client or person name, no quotation and no reference to it or to any assessment belongs in the code, the screens, the seed data or these documents.** It was used only to decide which features a manufacturer needs.

Decisions Wian has made (17 November 2026), so they are not asked again:
- **Garment manufacturers first.** Nothing here is designed for mills or other process manufacturers.
- **The scale to build for: 1,300 employees and 20 to 30 sewing lines on one site.** If it holds that, it holds anything smaller.
- Speed and robustness come before features.
- The operation list (with standard minutes and machine per operation) belongs to the **style**, with the garment type as the starting copy.
- **One planning efficiency per line**, suggested from actual results, with an override.
- The call button idea (Part 4) is wanted.
- A **customer portal** is wanted (scoped in 6.5); it does not have to be first.
- **Utilities tracking** is wanted: a simple place to enter usage, by area or meter where the factory has that, with a simple carbon figure worked out from the utilities only.
- Not wanted: HR, payroll, document management, full carbon accounting, and **any maturity, assessment or evidence page of any kind** (BMA has a separate app for that).

The same rules as before apply: work on `sync-erp`, additive migrations only, keep every endpoint shape, fictional demo data, UK English, say plainly what was not tested, and do not push to `demo-update` unless Wian says deploy.

---

## Part 0. The short version

1. **Make the published app usable first** (R0). It was deployed on 17 November 2026. In the Replit preview it works; the published app is very slow and loads only part of the data on many pages. Part 8.1 has the measured cause and the fix.
2. **Speed is not a problem on demo data and will be one at the target scale, for one specific reason.** Almost every endpoint answers in under 16 ms. But six important screens run hundreds of database queries each because they loop job by job (1,922 queries for one page of 45 jobs). Fix the loops, store the daily figures once, then cache.
3. **The same fact is typed in up to four places.** Working time, efficiency, headcount, customers, machines, reasons and targets each live in more than one settings store. Part 3 names the one home for each.
4. **The modules sit side by side more than they talk.** Part 4 proposes one small mechanism, a **call and alert spine**, that lets any screen raise something for another department and measures the response.
5. **Be careful what gets added.** The app already has 17 modules and about 150 screens. Each addition must remove a paper sheet or a double entry, or it should not be built. Part 7 lists what not to build.

---

## Part 1. What was measured

Measured on a production build against a database seeded with the full demo (45 jobs, 90 days of scores, 149 tables), on a local machine.

### 1.1 Server

| Finding | Evidence |
|---|---|
| Most endpoints are fast on demo data | 30 of 34 list and dashboard endpoints answer in 2 to 16 ms |
| Six screens loop job by job (the real scaling risk) | Queries per single request: after-costing variance **1,922**; purchasing requirements **674**; management health **381**; jobs at risk **277**; one job summary card (the planning board hover) **119**; Today (the home page) **109** |
| Responses are compressed and carry an ETag | yes |
| But every ERP endpoint says `Cache-Control: no-store` | set in `lib/authorization.ts`, so a browser can never reuse or revalidate anything |
| Lists return everything | 92 queries use a fixed `LIMIT`; only 2 endpoints take a page or offset. Jobs, rolls, the ledger and invoices send the whole list every time |
| About ten separate database connection pools | `new Pool(` in `lib/pg.ts`, `robot/index.ts`, `om/db.ts`, `costing/index.ts`, `ref/index.ts`, `ref/readthrough.ts`, `ref/startupJob.ts`, `lib/indexes.ts`, `index.ts`. Each can open 10 connections |
| 52 `CREATE TABLE IF NOT EXISTS` statements still run from code at start-up | the older modules (Order Management, Robot, Costing) create their own tables outside the migration runner |
| Foreign-key style columns with no index | about 60, including ones the slow screens filter on: `invoices.order_id`, `stock_txns.order_id`, `recuts.order_id`, `fg_receipts.order_id`, `fg_picks.sales_order_id`, `breakdowns.line_id`, `line_changes.from_order_id` |
| Only one scheduled job exists | the 02:00 prediction run, on an in-process timer |
| The deployment is Replit "autoscale" | `.replit`. Instances can be several at once and can sleep when idle. An in-process timer therefore may run twice or not at all, and an in-memory cache is per instance. See 2.6 |

### 1.2 Browser

| Finding | Evidence |
|---|---|
| Requests per page | median 6, worst 15 (Huddle, Line setup, Enter scores, Production plan). 705 API calls to open all 98 pages once |
| The same endpoint called twice or more within one page load | 123 times across the 98 pages |
| Three ways of fetching data | TanStack Query (95 uses, cached), the `useLoad` hook in `components/erp.tsx` (163 uses, **no cache at all**), and hand-written `useEffect` fetches (most of the Robot pages, no cache). Two separate `QueryClient` objects with different settings |
| `/robot/config` and `/ref` (Settings data, 27 kB) | fetched fresh by nearly every Robot and People page, though they change a few times a year |
| Polling | Board 30 s, stoppages 20 s, quarantine 15 s, bin cards 20 s, the Order Management pending-sync counter every 5 s |
| Service worker | registered, but it deliberately caches nothing, so every visit downloads the app again |
| JavaScript | 3.5 MB in 169 files. The chart library (412 kB) and the Robot module (244 kB) load only when needed, which is right |

### 1.3 Phone (390 px wide)

| Finding | Evidence |
|---|---|
| No page scrolls sideways | 0 of 98 pages; wide tables sit in their own scroll area |
| Touch targets are small | 36% of buttons, links and inputs are under 30 px tall (a finger needs about 44 px) |
| The header crowds | the birthday notice covers the page title on a phone |
| Wide tables are the phone experience | Jobs is 1,223 px wide inside its scroll area, the plan 1,270 px |
| The kiosk screens are the only ones designed for touch | big buttons, one job per screen |

### 1.4 Code

| Finding | Evidence |
|---|---|
| The same small helper written many times | rounding to cents 26 times; number parsing 16; "is this a date" 10; today in South Africa 10; days between 8; money and date formatting 10; add days 5 |
| Print templates | 13 separate files (`*Forms.ts`, `*Print.ts`) each with its own header, table and footer code |
| Very large page files | `Plan.tsx` 829 lines, `CriticalPath.tsx` 700, `ControlPanel.tsx` 684, `Setup.tsx` 553, `Morning.tsx` 525 |
| A real retailer's name is still in a column name | `capacity_settings` (from the original client app) |

### 1.5 What the target scale means in rows

Estimates for one site with 30 lines and 1,300 employees over a year of about 250 working days. They are arithmetic, not measurements; R1 builds the seed that turns them into measurements.

| Data | Per day | Per year | Note |
|---|---|---|---|
| Hourly scores | 30 lines x 9 hours = 270 | about 68,000 | small |
| Roll call | 1,300 rows | about 325,000 | the biggest people table |
| Bundles (10 garments each) | 30,000 to 45,000 units = 3,000 to 4,500 bundles | 0.75 to 1.1 million | the biggest table by far |
| Bundle scans (on, off, reject, examining, packing) | 10,000 to 20,000 | 2.5 to 5 million | must be indexed by line and day and summarised daily |
| Jobs | | 2,000 to 4,000, with 300 to 600 open at once | the job-by-job loops scale with the open ones |
| Stock movements | 500 to 1,500 | 125,000 to 375,000 | |
| Audit log | several thousand | over a million | needs paging and archiving |
| People using it at once | | 150 to 250 sessions | 30 line tablets, about 30 other stations, 30 or more supervisors, 60 to 100 office users, managers on phones |
| Peak | | every line saves a score within the same few minutes each hour, and the roll call lands in the first 30 minutes of the shift | design for bursts of about 50 requests a second |

---

## Part 2. Speed and robustness: what to do, in order of value

The principle: **work each figure out once, when the data behind it changes, and let everyone read the stored answer.** Most of what dashboards show changes hourly (scores) or daily (everything else).

### 2.0 A scale seed and budgets (do this first)

- `scripts/load/seed-scale.mjs`: writes straight to the database (not through the API, which would take hours) to make a site of the size in 1.5: 30 lines, 1,300 operators with a year of roll calls, 600 open and 3,000 closed jobs with sizes, a year of scores, a million bundles with scans, stock movements, invoices. Fictional names from the existing cast, generated. A flag sets the size, so the same script makes a 5-line factory.
- `scripts/load/measure.mjs`: for a fixed list of endpoints and pages, records server time, queries per request, payload size and the slowest SQL statements, and prints a table. Commit the table for the demo seed and the scale seed in `docs/PERFORMANCE.md` and rerun it at the end of every phase.
- A simple concurrency run (200 sessions replaying a morning: roll call, scores on the hour, boards polling) to find connection-pool and lock problems.
- Budgets on the scale seed: no request over 30 queries; the home page under 10; server time under 300 ms for any screen a floor role uses and under 1 second for any report; a list never sends more than 200 rows without being asked; at most 20 database connections per instance.

### 2.1 Replace the job-by-job loops with set-based queries

For each of the six screens in 1.1, rewrite the function so it fetches for all jobs at once (one query per fact, grouped by `order_id`) and joins in memory.

- `finance/aftercost.ts`: add `afterCostMany(orderIds)`; `afterCost(id)` calls it with one id. The variance page, the feedback page, the report and the AI endpoint use the many version.
- `purchasing` requirements, `mgmt/health.ts`, `mgmt/today.ts`, `om/prediction.ts` (`jobsAtRiskData`), `om/jobs.ts` (the summary card): the same pattern.
- Add a per-request query counter (wrap `query` in `lib/pg.ts` using the AsyncLocalStorage already there), expose it in a response header outside production, and fail the measure script when a listed endpoint exceeds its budget.

### 2.2 Store the daily facts

Two new tables, filled by a scheduled job and refreshed for one job or one line-day when its data changes:

- `job_facts` (one row per job): units ordered, cut, sewn, packed, shipped, invoiced; costed and actual per bucket; predicted date, cause and days late; materials readiness; quality (rejects, AQL state); current stage and the days in it. The job summary card, jobs at risk, after-costing lists, the job master report, Today, the health check and the customer portal read this.
- `kpi_daily` (one row per day, per scope, per metric): scope is factory, line, customer or department. Efficiency, OEE, on time in full, absenteeism, rejects, downtime minutes, WIP by stage, stock value, receivables. Trend charts, the health check's 13-week series and the weekly pack read this.
- `bundle_day` (one row per line, job and day): bundles and units on, off, rejected. At a million bundles a year no screen should count raw scans.

`robot_dash_daily` already works this way for line-days; extend the idea, do not replace it. Rules: every snapshot row stores `computed_at`; every screen that reads one shows "as at 02:00 today" with a Refresh for people allowed to rebuild; a write to a job marks its `job_facts` row stale and it is recomputed within a minute.

### 2.3 Cache by how often the data changes

| Class | Examples | Browser freshness | Server |
|---|---|---|---|
| Masters | Settings data, robot config, shift calendar, lookups, reason lists, permissions | 1 hour, refreshed when Settings saves | cached, keyed by a version number that every Settings write bumps (the number lives in the database so every instance sees it) |
| Daily facts | health, weekly pack, after-costing, valuation, trend charts, reports | until the next snapshot | read from `kpi_daily` and `job_facts` |
| Working documents | jobs, POs, cut sheets, invoices, stock | 30 to 60 seconds, refetch on focus | plain queries, paged |
| Live floor | scores, stoppages, calls, the Board and TV | 15 to 30 seconds while the page is visible | plain queries on indexed columns |

Concrete changes:
- **One `QueryClient`** for the whole app (merge the Order Management one into the App one).
- **Make `useLoad` a thin wrapper over `useQuery`** with a key built from the request path. That gives 163 call sites a cache without touching them. Then move the Robot pages' hand-written fetches onto shared hooks: `useRobotConfig()`, `useRef()`, `useDay(date)`, `useShift()`.
- Change `no-store` to `private, no-cache` on read endpoints so the browser revalidates with the ETag and gets a 304 with no body. Keep `no-store` on sign-in, permissions and exports.
- **Pause polling when the tab is hidden** and stop the 5-second pending-sync poll when nothing is pending.
- **Let the service worker cache the app shell** (hashed JavaScript and CSS for ever; `index.html` network-first). Phones on poor signal then open at once.
- **The Board and TV for 30 lines**: one request for the whole board (it already is), server time independent of history, and a layout that pages or scrolls 30 lines on a television.

### 2.4 Lists and big tables

- Add `limit`, `offset` and a search term to the list endpoints for jobs, rolls, ledger, invoices, purchase orders, bundles, operators and audit log, returning `{ rows, total }` under a new query flag so old callers keep their shape. Screens open on open work and the last 90 days, with "show older".
- Add the missing indexes in one migration, checked with `EXPLAIN` on the scale seed.
- Screens that list people (roll call, skills matrix, operator minutes) must work with 1,300 names: group by line or team, search, and never render all rows at once. The skills matrix (1,300 people by dozens of operations) needs a filtered view by line and by operation, not one grid.
- Retention: page and index `audit_log`, `prediction_log`, `roll_history`, `stock_txns` and bundle scans by date; archive audit rows older than two years to a second table.

### 2.5 Plumbing

- One connection pool: every module imports the pool from `lib/pg.ts`; `max` from an environment variable with a safe default.
- Move the 52 start-up `CREATE TABLE` statements into a baseline migration (`IF NOT EXISTS`, so existing databases are untouched) and delete them from the modules.
- Saving a score or a scan must be one short transaction and must not trigger a full recompute in the request; the snapshot refresh is queued.

### 2.6 Scheduled work on a deployment that sleeps and scales

Because the deployment is autoscale: every scheduled task (predictions, snapshots, rule-raised calls) must (a) take a database advisory lock so only one instance runs it, (b) record when it last ran in a table, and (c) **catch up**: on start-up and then every few minutes, run whatever is overdue. A task must never depend on an instance being awake at 02:00. If Wian moves the deployment to a reserved machine later, this still works.

### 2.7 Redundant code

- A shared package `lib/common` (or extend `production-calc`) with the date, money, number and CSV helpers; replace the local copies module by module, each change checked by that module's existing script.
- One print kit: a single `printDocument({ title, meta, tables, signatures })` that the 13 template files call.
- Split the five largest pages into a data hook plus smaller components, only when a page is being changed for another reason.

### 2.8 Phone and tablet

Decide by role; do not make every screen a phone screen.

- **Floor roles (supervisor, mechanic, storeman, cutter, checker, packer, gate)**: phone and tablet first: one task per screen, 44 px targets, numeric keypad inputs, camera scan.
- **Office roles (planner, buyer, merchandiser, finance)**: desktop first, must not break on a tablet.
- **Managers**: Today, the meeting boards, calls and approvals must be excellent on a phone.

Changes: a card layout for the main lists under 640 px (job, PO, invoice, breakdown as stacked cards with the three facts that matter and one action); larger shared button and input heights on touch devices (`components/erp.tsx`, `index.css`); the birthday notice out of the header on small screens; a bottom bar on phones with Today, Scan, Calls and Menu; an **offline queue for the kiosk and line-tablet screens** (Order Management already has one), because a tablet that loses a score on a floor with poor signal is worse than paper. Test on a real mid-range Android tablet and phone: none of this has been tried on a device.

---

## Part 3. One home for every fact (Settings and master data)

Each row is a place where "entered once, read everywhere" is now broken.

| Fact | Where it lives today | The one home | What then reads it |
|---|---|---|---|
| **Working time** (hours, days, holidays, shutdowns) | (1) the shift timetable; (2) Costing settings: hours per day, days per month, hours per week, public holidays, shutdown days, short-time days, weekdays in year; (3) each line's "minutes per day" in Settings, Lines; (4) the critical path's South Africa calendar holidays | **The shift timetable** | Costing capacity and the minute rate derive hours and days from it. Line minutes become a read-only figure from the line's timetable. The critical path's factory calendar reads the same holiday list (supplier-country calendars stay separate) |
| **Planning efficiency** | (1) each line's efficiency in Settings, Lines; (2) Costing settings efficiency; (3) the efficiency typed in Line setup each day; (4) what the line actually achieved | **One planning efficiency per line** (decided): suggested from the last four weeks' actual on-standard efficiency, with an override by an administrator or planner that records who, when and why, and a review date | Costing minute rate, the order plan, the prediction, line targets. Show "planned 65%, actual 52% for six weeks" as a prompt to change it |
| **Headcount** | (1) the operators list; (2) each line's operators number; (3) Costing settings operators; (4) the roll call | **The operators list plus the roll call** | Costing capacity uses active operators; a line's planning headcount is its usual crew from recent roll calls |
| **Customers** | (1) Settings customers (`ref_data`); (2) the `customers` table (terms, VAT, currency); (3) Order Management's own `cp_customers`; (4) free text on each job | **The `customers` table**, edited in Settings, Customer list with the commercial fields on the same card | Everything. The other two become read-through views; the job's text is filled from the id |
| **Suppliers** | (1) the `vendors` table; (2) supplier as text on fabric receipts and rolls | **`vendors`** | Receipts pick a vendor; old text is matched once |
| **Garment type and style** | Garment types in Settings (SMV, hourly target, price) and styles (SMV, bill of materials). The time study belongs to the garment type | **Both, with a defined link** (decided): the garment type is the family and holds the benchmark; the style inherits until it has its own | See 3.1 |
| **Machines** | (1) machine types and counts per line typed in Settings; (2) the asset register in Maintenance | **The asset register** | Settings shows counts as a summary of the register. Line balancing checks the machines actually on the line and not in repair |
| **Reason lists** | Lost time and defect types in the Robot settings; late reasons in Order Management settings; absence reasons in `ref_data`; six kinds in `reason_codes`; the quality system's own codes | **`reason_codes`**, with one Settings screen (Reason lists), a kind per list and flags per reason (outside the line's control, owning department) | Every pick list. Noted as not done in Phase 0 and still open |
| **Targets and thresholds** | Board colour bands and OEE target in Robot settings; `health_thresholds`; Order Management targets; tolerances in `finance_settings`; rules in `app_settings` | **One Settings group, "Targets and rules"**, stored in `health_thresholds` and `app_settings` | Boards, health check, the rule-raised calls in Part 4 |
| **Lead times** | Critical path templates (working days per step) and the two prediction lead times added in round 2 | **The critical path template** | The prediction reads "materials to sewing" and "sewing to dispatch" from the job's template and falls back to the two settings only when a job has no template |
| **People facts** | Start dates and birthdays on operators; clock numbers, leave and training days elsewhere or absent | **The People module** | Roll call, capacity, skills |

Settings layout, so it stays segmented rather than one long list: **Who we deal with** (customers, suppliers, contractors), **What we make** (garment types, styles and operations, fabrics, items), **Where and when we work** (lines, machines, stores and bins, shift timetable, stations, meters), **Who works here** (operators, skills, roles and sign-ins), **How we measure** (targets and rules, reason lists, quality sheets), **Money** (costing, business rules, exchange rates), **Data** (load, export). Bring the pages that drifted out back in: Styles Organisation, Critical path setup, Management thresholds, Kiosk stations.

### 3.1 The operation bulletin per style

Give each style a list of operations with the standard minutes and the machine type each needs, copied from its garment type's benchmark and then edited. One list then drives:

- the style's SMV (the sum), so costing, targets and efficiency use the same number;
- line balancing for the day (which reads the garment type today);
- the machines the line needs for the next style, checked against the asset register (changeover readiness, 6.2);
- the skills the line needs, checked against the skills matrix and the roll call;
- defects by operation and operator performance by operation;
- the CMT cost in a costing proposal;
- the work instruction and approved-sample photo shown on the tablet for that operation.

This is the same pattern as roll call, balance, scores, taken one step up and one step down the chain.

---

## Part 4. The call and alert spine

Something happens in one department that another must act on, and today that is a phone message or a walk across the floor. Build one small thing and reuse it everywhere.

**A call** has: what (a type), where (line, station, machine, job, document), who raised it, when, who it is for (a role, optionally a named person), a state (raised, acknowledged, done), the timestamps, and a link back to the screen that fixes it.

- **Raise**: one tap from the screen where the problem is seen. First types: machine down (half built already: the line tablet opens a breakdown), no work or waiting for cut work, short of trims, quality hold, need the supervisor, materials not arrived, sample or approval waiting.
- **Receive**: a Calls inbox filtered by role, a count in the top bar, the Today tiles, a strip on the TV board. Phone push notices are a later option (they need HTTPS, an installed app and the user's permission, and have not been tried); the inbox and TV come first.
- **Measure**: time to acknowledge and time to resolve, by type and by department. This gives each department a response figure without anyone filling in a form.
- **Escalate**: a call not acknowledged within its limit (a setting per type) shows to the next level.
- **Chain**: closing a call writes the right record. Machine down closes into the breakdown and the lost minutes (exists). "Short of trims" opens a shortage against the job and shows on the buyer's Today. "Quality hold" opens a non-conformance. "Waiting for cut work" shows on the cutting board.

Also raise calls **from data, not people**: a job predicted late, a critical path step overdue, a failed AQL audit, stock below minimum, a bill disputed, a machine with a third breakdown this month, a line two hours under target with no reason given. A small set of rules checked hourly and nightly against "Targets and rules", run as scheduled work under the rules in 2.6.

At the target scale: calls are indexed by role and state, the inbox shows open calls only, and closed calls are summarised into `kpi_daily`.

---

## Part 5. Features by area

**Have** is what exists. **Add** is the smallest addition worth building. Sizes: S is days, M is a week or two, L is more.

### Product range and stock
- **Have**: after-costing margin per job; sales by customer; stock value.
- **Add**: a **runner, repeater, stranger report** (S): styles ranked by volume, order frequency, margin and efficiency lost to changeovers, to show the long tail that costs more than it earns. **WIP by stage** (M, see 6.1). Stock days and slow movers by item class (S).

### Daily management
- **Have**: the Robot's Huddle page for a line; the health check; the Board and TV; actions.
- **Add**: **tiered meeting boards** for the line, the department and the site (M, see 6.3). A **goal tree** (S): each company target broken into department and line targets, shown on Today. A TV rotation per department (S). **One improvement register** (S): every A3, project and idea in one list with owner, due date, measure and saving.

### Leading the floor
- **Add**: **standard work for leaders** as a daily, weekly and monthly checklist per role with a tick history (S). A **floor walk** record: three observations, an action, a photo, feeding the actions list (S). Nothing else here is a software problem.

### Problem solving and improvement
- **Have**: A3 pages; actions.
- **Add**: **start an A3 from the data** (S): a button on any Pareto bar, repeat breakdown, late reason or defect that opens an A3 with the numbers filled in and later shows whether the number moved. **Ideas** (S): anyone submits from a tablet or a QR code, a supervisor answers within a set time, the state is visible; measure response time, not volume.

### Process and flow
- **Have**: critical path dates; time studies, balance, skills; eKanban for customer products; lost time, rejects, recuts, fabric utilisation.
- **Add**: a **lead-time map** per job and on average (M): time in each stage and waiting between stages, from data already captured. The operation bulletin per style (3.1). **WIP limits between departments** (M, see 6.1). **One waste view** (S): waiting, defects, stock made ahead of call-off, inventory days and lead-time waiting, each in rand, from figures the system already has.

### Asset care
- **Have**: machine register with asset numbers and moves; breakdowns from the line tablet closed by the mechanic; a service schedule; a downtime dashboard; OEE by line.
- **Add**:
  - **Machine page by QR code** (S): scan the label and see the logbook (every breakdown, service, move and part), the setup sheet and a photo for the current style.
  - **Mechanic scans the machine to report and close a fault** (S), choosing a failure mode and the operator from the operators list (the breakdown has a free-text operator today).
  - **Operator start-of-shift check** (S): three to five ticks per machine type on the line tablet; an exception raises a call.
  - **Preventive maintenance by calendar or running hours** (M): tasks per machine type, scanned off when done, adherence percentage.
  - **Spares** (M): items of kind spare on the one stock ledger with minimum and maximum, a critical flag, issued to a breakdown or service so parts and mechanic time cost to the machine; who used what; stock below minimum raises a call.
  - **Maintenance budget against actual** (S); **planned against breakdown hours**, time between failures, time to repair and response time from the call (S).
  - **Failure mode analysis from the data** (M): a failure-mode list per machine type (symptom, cause, fix). Frequency and downtime come from breakdowns automatically; the mechanic adds severity and how detectable it is; the ranked list proposes a maintenance task or a spare to stock.
  - **Repeat offenders** (S): the same machine, the same operator, the same failure mode.
  - OEE by machine for machine-paced work such as automatic cutters and embroidery (M).

### Quality
- **Have**: the quality system (inspections, non-conformance register, meeting agenda, scorecard, cost of poor quality); AQL audits that block shipment; defects on bundles; measurements against spec.
- **Add**: **standards at the point of use** (S): the approved sample photo, known faults and measurement points for the style and operation, on the line tablet and at examining. **Work instructions per operation** (S): a photo or short clip and three key points on the operation bulletin. **Run charts and capability** on measurement points and reject rate per line (S). **Close the loop** (M): a failed audit, a customer return or a supplier fault opens a non-conformance automatically; each needs a corrective action with an owner and a check that it worked; time to detect and time to correct are measured. **In-line traffic light** (S): defects found at the line check against a limit turn the operation amber or red and raise a call. A register of mistake-proofing devices per operation (S, low priority). **Merge the Quality module and the quality system inside Order Management into one menu** (S).

### People
- **Have**: operators, roll call, skills matrix, clock file import, operator minutes.
- **Add**: **critical skills cover** (S): every operation and role with fewer than two capable people, mechanics and specialist machinists first. A **training plan from the gaps** (S): the skills the next four weeks of work need against who has them. **Induction and probation checklist** per new operator with review dates (S). **Where the minutes went** (S): every operator minute as producing, absent, in training or unaccounted. Skills by operation with performance feeding the level (M, after 3.1). An optional **team bonus calculator** on on-standard efficiency by line and week, off by default because pay rules are sensitive (S).

### Capacity and changeovers
- **Have**: line changes with minutes lost; the plan in days; the Takt page.
- **Add**: **changeover readiness** (M, see 6.2). **Capacity in standard minutes** (M): demand minutes by week from jobs and projections against available minutes from the shift timetable and planning efficiency. Takt on the Board and tablet from customer demand with the actual cycle beside it (S).

### Planning and customers
- **Have**: the order plan, prediction, jobs at risk, the on-time report, late reasons, sales orders.
- **Add**: **plan against actual by week** (S). **Customer penalties** recorded against the job and reconciled with the late reason (S). A **monthly sales and operations page** (M): demand (orders plus customer projections), capacity in minutes, materials cover, cash tied up in stock, and the decisions taken. **Projections and call-offs** (M): a customer's forecast by month that orders draw down, with the rule that nothing is bought without an order or a projection. The **customer portal** (6.5).

### Suppliers and contractors
- **Have**: vendor scorecard (delivery, price); claims; CMT operations.
- **Add**: **quality on the scorecard** (S to M): fabric inspection points per roll, shade and width, certificates received; a weighted score; claims and deductions linked. A visit and action log per supplier (S). **CMT contractors**: a weekly quality visit record and their own scorecard (S). Response figures between departments come from the call spine.

### Utilities, waste and a simple carbon figure
- **Add** (S to M, see 6.4): meters by utility and area, monthly or more frequent readings, usage per unit produced, cost, a simple carbon figure from the utilities only, and waste by stream and weight. Power and water outages stay a lost-time reason, linked to the day.

### Safety and workplace
- **Have**: 5S audits in the Robot.
- **Add**: 5S findings feed the one actions list (S). **Incidents and near misses** (S): report from any tablet, investigation, action, days since the last incident on the board; committee meeting actions in the actions list; a needle and blade control log where the customer requires it.

---

## Part 6. The joined-up pieces

### 6.1 Flow: WIP by stage from scans already made

Put what is already recorded on one line of stages (issued to cutting, cut, bundled and waiting, on the line, sewn, examined, packed, shipped) and show for each job and each line: units in each stage, how long they have been there, and the days of work in front of each line at its current pace.

Then add limits: a minimum and maximum of cut work per line. Below minimum raises a call to cutting; above maximum tells cutting to stop feeding that line. That is a pull signal without cards.

Finish the bundle verbs noted as unbuilt in Phase 5c (reject with reason, split, lost, reissue), since this view depends on them; prediction by scanned bundles follows. At the target scale this reads `bundle_day`, never raw scans.

### 6.2 Changeover readiness

When the plan says a line changes style tomorrow, the system can answer "is the line ready?":

- machines: the next style's operation bulletin against the machines on the line in the asset register, less any in repair;
- people: the skills needed against the skills matrix and the usual crew;
- materials: trims requisitioned and issued, cut work bundled and waiting;
- approvals: sample sealed, measurements approved, the critical path steps before sewing done;
- standards: the approved sample and work instructions present.

Show a traffic light per line for the next change, raise calls for what is missing the day before, and time the change in two parts (prepared beforehand, done while stopped). The minutes lost already flow into End of shift.

### 6.3 Tiered daily meetings built by the system

Three boards, each one screen, built from the data of the day before, in the order quality, cost, delivery, safety, people:

- **Level 1, the line** (supervisor, five minutes): yesterday against target, top lost-time reason, rejects, who is absent and the cover, today's target, next style readiness, open calls.
- **Level 2, the department or floor** (manager, ten minutes): lines against plan, WIP and material shortages, breakdowns and maintenance due, quality holds, late critical path steps by owner, open actions. With 30 lines this shows exceptions first, not 30 rows.
- **Level 3, the site** (executive): on time in full and jobs at risk, efficiency and OEE trend, cost of poor quality, cash in stock and receivables, the top three problems with owners.

Each board has the same **one actions list** underneath: merge the Robot's actions, quality actions, A3 actions, 5S findings and meeting actions into one table with a source field. An action raised at level 1 can be escalated to level 2. The Robot's Huddle page becomes the level 1 board.

These three boards are the supervisor, middle-management and executive views: the same data at three depths, with nothing extra to capture.

### 6.4 Utilities, waste and carbon

Keep it simple and optional.

- **Meters** (Settings, Where and when we work): name, utility (electricity, water, gas, diesel, coal, steam or other), unit, area or department it serves (optional), and whether it is a main meter or a sub-meter under one. A factory with one municipal bill has one meter per utility; a factory that tracks by area adds sub-meters.
- **Readings**: enter either a meter reading or the usage for a period (a month by default; weekly or daily allowed), with the cost from the bill. Usage is worked out from readings; a reading lower than the last asks whether the meter was replaced. Import from a spreadsheet for history. Generator diesel is litres bought or used.
- **What it shows**: usage and cost by month against the same month last year; per unit produced and per standard minute earned (from `kpi_daily`); by area where sub-meters exist, with the unmetered remainder; days of power or water outage beside it (from the lost-time reasons).
- **Carbon**: usage times an emission factor per utility, summed, shown per month and per unit produced. The factors are settings with a source note and a date. Electricity from the South African grid starts at about 1 kg of carbon dioxide equivalent per kWh as a placeholder that **must be checked against the current published figure** before anyone quotes it; diesel, gas, coal and water get their own. It is labelled "from utilities only". No supplier, transport or product footprints.
- **Waste**: streams (fabric off-cuts, cardboard, plastic, general) by weight per month, with sold, recycled or dumped, and income or cost.

One page in the Management module, one capture screen, a seed with a year of readings for three meters.

### 6.5 Customer portal

**Purpose**: a customer sees their own orders and nothing else: where each order is, when it is expected, what is waiting on them, and the paperwork once it ships. It should cut "where is my order" calls and get approvals back faster.

**What a customer sees**
- **My orders**: their order number, style, quantity, the agreed delivery date, a stage shown as a simple line (confirmed, materials in, cutting, sewing, finishing, packed, shipped, delivered), and a status of on track, at risk or late with the expected date.
- **One order**: quantities by colour and size ordered, packed and shipped; the stage line with the dates passed; shipments with the delivery note and packing list to download; photos the factory chooses to share (the sealed sample).
- **Waiting on you**: approvals the customer owes (sample, lab dip, size set, artwork, trims) with the date needed and the effect of being late. Customers approve or comment here, which records the date on the critical path step.
- **Ask about this order**: a message that becomes a call for the merchandiser (Part 4), with the reply shown in the portal. No general chat.
- **Optional, switched on per customer**: stock held for them and a call-off request (the existing eKanban view of stock by customer product); statements and invoices; later, their projections (the planning phase).

**What a customer never sees**: other customers, costs, margins, efficiency, line names, suppliers, internal reasons or notes, people's names, or anything not on the allow-list below.

**The expected date is published, not raw.** The internal prediction can move daily and names internal causes. The portal shows the last date and status the merchandiser confirmed, with a plain reason from a short customer-facing list (waiting for your approval, material delay, production delay, quality check). A setting per customer can publish the prediction automatically after it has been stable for a number of days; the default is manual. A job that becomes at risk internally and is not yet published raises a call to the merchandiser to update the customer.

**Security design** (the part that must be right)
- A separate router, `/api/portal`, with its own serialisers that build each response from an **allow-list** of fields. It never reuses an internal endpoint or returns a database row.
- Every query is bound to the session's customer id on the server; a request for another customer's order returns not found.
- Sign-in: portal users are sign-ins with a `customer` role tied to one customer (extend `user_roles` with `customer_id`). The `customer` role is refused by every other router and locked to `/portal` in the browser, the same way the operator role is locked to the kiosk. In demo mode a "view as customer" picker stands in for the sign-in.
- Optional **share link** for a customer without a sign-in: a long random token for one order or one customer, read-only, expiring, revocable, and off by default.
- Rate limiting, an audit row for every portal view and download, no caching of portal responses in shared caches, and files served through short-lived links.
- The portal is **off by default** (a business rule), and each customer is switched on individually with the list of what they may see.

**How it is fed**: it reads `job_facts` and shipments, so it adds no load to the working screens and works at the target scale. Customer-facing stage names map from the internal stages in one place.

**Screens**: sign-in, My orders, order page, Waiting on you, messages; and on the factory side a Portal tab on the customer card (who has access, what they see, the publish setting) and a "Publish to customer" control on the job. Phone-first: buyers will open it from an email on a phone.

**Not in the first version**: order entry by customers, price information, EDI, multiple companies per sign-in, branding per customer.

**Test before it is shown to anyone**: a script that signs in as customer A and tries every portal endpoint with customer B's ids, every internal endpoint, and the share link after it is revoked. All must fail. This has to be run with real sign-in, not demo mode.

### 6.6 The order through the month, the week and the day

| When | Who | What happens | Where it is captured once | Gap to close |
|---|---|---|---|---|
| Monthly | Sales, planner, buyer, finance | Customers confirm orders and projections; capacity checked; materials ordered against orders and projections; prices from costing | Projections (new), sales orders, capacity in minutes (new), purchase orders | Sales and operations page; projections; capacity in minutes |
| Weekly | Planner, merchandiser, buyer | Jobs placed on lines; critical path chased; materials readiness; contractor loads; customers updated | Order plan, critical path, requirements, portal publish (new) | One readiness light per job on the plan |
| Daily, before the shift | Stores, cutting, supervisor | Fabric and trims issued; cut work bundled; roll call; balance; targets | Requisitions, cut sheets, bundles, roll call, balance | WIP cover per line; changeover readiness |
| Daily, during | Supervisor, operators, mechanic, checker | Hourly units, stoppages, breakdowns, defects | Line tablet, bundle scans, calls (new) | Calls; defects at the scan; standards on the tablet |
| Daily, end | Supervisor, manager | Lost time and quality reviewed; tomorrow prepared | End of shift | It should be confirmation, not entry: pre-fill everything from scans and calls |
| On completion | Examining, packing, despatch, finance | Audit, pack, ship, invoice | AQL, cartons, shipments, invoices | Already joined |
| After | Finance, sales, management | After-costing, margin, feedback to costing | After-costing | Feed the planning efficiency and the price list |

Handovers to watch, because this is where information gets lost: sales to planning (dates promised without capacity), buying to stores (trims short on the day), cutting to sewing (bundles waiting or not), sewing to quality (faults found late), production to despatch (stock finished and waiting weeks for call-off, tying up cash), and factory to customer (approvals waiting, status asked for by phone).

---

## Part 7. What not to build, and what to be critical of

- **Do not add modules** beyond the portal. Add to Today, the three boards, Calls and the existing modules. The role filter (untested with real sign-in) matters more than any new screen.
- **Do not build**: document management, HR, payroll, 360 reviews, a learning system, full carbon accounting, anything for mills, or any maturity, assessment or evidence page.
- **Failure mode analysis as a form will not be filled in.** Build it from breakdown data.
- **Every new capture must replace paper or a double entry.** If a supervisor has to type something the system could have known from a scan, a call or a setting, the design is wrong. End of shift should shrink.
- **The prediction and the efficiency figures are only as good as roll call and scan discipline.** Show data completeness (hours scored, bundles scanned, roll call done) beside every figure that depends on it.
- **What we built that should be questioned**: the after-costing sewing bucket looks like a large overspend on demo data and will confuse a first-time viewer; the AI endpoint has no user yet; a job's ordered quantity can be typed on the job form and is then overwritten by the size matrix; Styles and Garment types confuse people until 3.1 is done; there are two quality areas.
- **The portal is a risk before it is a feature.** It is the only part of the system open to people outside the company. Build it after the role lock has been proven with real sign-in in R0, and do not switch it on for a real customer until the test in 6.5 passes.

---

## Part 8. Review of the published app (Wian, 17 November 2026)

Wian pulled the code, seeded it, published it and walked through every module. Overall he was very positive (cutting, fabric utilisation, quality insights, maintenance, after-costing and jobs at risk were singled out), and the main problem is that **the published app is close to unusable**. Everything below is from that walk-through. Where the cause was found in the code it is stated; where it was not, it says so.

### 8.1 The published app is slow and loads only part of the data

**What he saw**: in the Replit development preview every page loads with its data (not fast, but it loads). On the published app many pages load only half their data and everything is very slow.

**What was measured** (on a local copy, 17 November 2026):
- With a delay of 5 ms each way put between the app and the database (a 10 ms round trip, a normal distance between a cloud server and a cloud database), the same endpoints that take a few milliseconds next to the database took: Today (the home page) **1.8 s**, the planning board hover card **0.5 s**, jobs at risk **1.3 s**, the health check **3.3 s**, purchasing requirements **4.2 s**, after-costing variance **7.5 s**. Lists that run one query (jobs, robot settings) stayed near 0.1 s. A larger distance makes it proportionally worse: these screens run hundreds of queries one after another, and each one waits for the round trip.
- One app server opened **15 database connections** to answer 16 requests that arrived together (one person opening a busy page sends 6 to 15). There are about ten separate connection pools in the code, none with a time limit for waiting on a connection, so when the database runs out of connections a request waits until the browser or Replit's proxy gives up. That shows as a page with some boxes filled and some empty.
- Every time an app server starts it runs 52 `CREATE TABLE IF NOT EXISTS` statements, index checks and one-off data fixes before it is fully settled. The deployment is set to **Autoscale** in `.replit`, which starts servers when traffic arrives and stops them when idle, so a visitor after a quiet spell waits for a cold start, and several servers can each open their own set of connections.

**Most likely cause**: the job-by-job loops (Part 1.1) plus the distance to the production database, made worse by too many connections and cold starts. This is consistent with what he saw but **has not been confirmed on Replit**: the deployment logs and the failed requests in the browser need to be read (R0, step 1).

**What to do** (R0, in this order):
1. Read the facts on Replit: the deployment type, machine size and maximum number of servers (Deployments, Settings); the deployment logs for errors such as "too many clients", "timeout", "connection terminated" or "ECONNRESET"; and, on a slow page, the browser's network panel (F12, Network) for the red requests and their status codes (500, 502, 503 or 504).
2. Rewrite the six screens and Today as set-based queries (2.1). This is the largest single gain and was already the first speed item.
3. One connection pool for the whole server with a limit (10 by default, from an environment variable), a time limit for waiting on a connection (5 s) and a statement time limit (20 s), so a problem fails quickly with a clear message instead of hanging.
4. Take start-up work off the cold start: the 52 table statements into a baseline migration; one-off fixes run once, marked done in the database, under an advisory lock; the health check answers "ready" only when migrations are applied.
5. In the browser: retry once on 502, 503 and 504, and show "This part did not load. Try again" with a button instead of an empty box. Never show a half-filled page as if it were complete.
6. On Replit, Wian's decision: a **Reserved VM** deployment (always on, one server) suits a demo that must open fast every time; Autoscale is cheaper but cold-starts. If Autoscale stays, set the minimum number of servers to one if Replit offers it. Also check whether the production database address is the pooled one.

**Done when**: on the published app, every page loads all its data on the first try, the home page in under 2 seconds, and no request over 3 seconds, checked on a laptop and a phone.

### 8.2 Finding your way around

| What he saw | Cause, where found | What to do |
|---|---|---|
| The Back button disappears on a module's first page, then returns on others | By design in `components/layout.tsx`: Back is hidden on a module's first page | Back on every page. On a module's first page it goes to Today |
| The Help button is on the home page and the old modules but disappears in Purchasing and the other new modules | `lib/help.ts` has help for 57 pages in the five original modules only (costing, home, MMS, Order Management, Production Robot); the button hides itself where there is no entry | **Help for every page** (about 100 more). Each entry: what the page is for, what is on it, how to use it step by step, what to look for (the insight), and the words used. Written from the code, checked against the screen. A check script fails if any route has no help |
| Too many modules in one long list; Order Management far down | The menu order is the order modules were built | Group the left menu under headings (Plan, Make, Move, Money, See) with the modules most used first in each, Order Management in the top five, and show only a role's modules by default. Rename **MMS to Fabric store**. See question 1 in 8.11 |
| When a long page is scrolled the left menu scrolls away | The side menu is not pinned (`aside` in `layout.tsx` has no sticky position) | Pin the side menu and the top bar; only the page area scrolls |
| Order numbers on some pages cannot be clicked | Each page renders numbers its own way | One `JobLink` component used everywhere an order or job number appears, opening the job; server responses carry the job id beside the number |
| Field names are not explained | The Settings tab has hover explanations (`components/field-tip.tsx`); the ERP pages do not | Hover explanations on field labels and column headings across the ERP pages, from the same help registry |
| "Standard reports" in the Reports menu does not filter | `Catalogue.tsx` reads the query string once from `window.location`; moving between `/?group=standard` and `/` does not re-render | Read the query with the router's search hook |
| The Thresholds page has names that mean nothing to him | Metric keys are shown as they are stored | Plain names, a one-line explanation, the unit and an example for every threshold, grouped by area |
| "Download as an app" only makes a desktop shortcut | There is no web app manifest (only a service worker and a theme colour), so browsers install it as a plain shortcut | Add a manifest (name, icons, standalone window, start page). Chrome and Edge then install it as its own app window in the Start menu; Edge offers "Pin to taskbar" in the install dialog. A web page cannot pin itself to the taskbar; the help text says how in two clicks |
| How does the phone version work? | | It is the same app; the layout adapts by itself to the screen. There is no separate mobile version or button. Part 2.8 covers making the floor and manager screens properly usable on a phone |

### 8.3 Today and dashboards by role

| What he saw | What to do |
|---|---|
| Today by role is liked | Keep it, remember each person's role choice |
| Cutting shows "trims short for jobs due in 7 days", the trims role shows 7 and 30 days, and the figures are the same | My choice, in `mgmt/today.ts`. Cutting does not need trims. Cutting's tiles become fabric waiting to be issued, cut sheets waiting, cut work waiting per line and recuts; trims stays with the trims and supervisor roles. Every tile says its window in the same way |
| The "All apps" grid below is the same for everyone | When a role is chosen, show **that role's dashboard** below the call-outs: the charts and lists for everything that role touches, then shortcuts to that role's pages. All apps stays behind one link |
| Wants a full dashboard per role with automatic call-outs (trends, performance, things to know) | **Role dashboards** for planner, merchandiser, buyer, stores, cutting, supervisor, quality, mechanic, warehouse, finance and management: call-outs at the top (each with the change against last week and an up or down arrow, coloured by whether that is good), then charts, then exceptions with links. Built on the daily facts (2.2) so they open fast |
| The robot colours (red, amber, green) are liked; should red flash? | Suggested: a slow pulse for red only on the TV board and only on a tile that turned red today; nothing flashes on working screens (flashing everywhere tires people and is hard for some to look at). See question 4 |

### 8.4 Charts and insight

| What he saw | What to do |
|---|---|
| Health check: liked, but the charts are too small to see a trend | Larger charts (at least 240 px high), the target as a line, 13 weeks by default with 26 and 52 to choose, and a call-out per card: "this week 64%, up 3 points on last week, better than the 4-week average" |
| Each module should open on a dashboard (for example Cutting: the KPIs, then the work) | **Every module's first page is its dashboard**: four to six KPIs with trend, one or two charts, and the exceptions that need action, each linking to the page that fixes it. The work pages stay in the menu. This also shows whether a function deserves its own module |
| Invoicing overview should be charts and trends, not only tiles | Receivables and payables by age over time, invoiced and paid per week, days to get paid and days to pay as monthly trends, the cash conversion cycle (8.6) |
| Reports: keep the reports, but more visual; perhaps the insight reports as dashboards | Each report can show as a table or a chart (a toggle). The Reports home gets a row of buttons (Jobs, Production, Quality, Stock, People, Money) each opening a dashboard of the insight reports for that area |

Chart rules for all of the above: one chart library (the one already loaded), the same colours for the same meaning everywhere, every chart clickable through to the rows behind it, the "as at" time shown, and data completeness shown where a figure depends on capture (hours scored, bundles scanned).

KPIs per module dashboard (first draft; to be checked with Wian before R5):

| Module | KPIs | Charts | Exceptions |
|---|---|---|---|
| Order Management | jobs on time, at risk, late; critical path steps overdue | on time in full by week; late reasons Pareto | overdue steps by owner |
| Planning board | load against capacity by week; jobs not planned | load by line and week | jobs whose plan ends after delivery |
| Styles | styles in development by stage; samples waiting | | samples overdue |
| Sales | order intake, open order value, quote win rate | intake by week by customer | orders with no job |
| Purchasing | open PO value, late POs, supplier on-time | on-time by supplier | POs overdue, unmatched receipts |
| Fabric store and Trims | stock value, stock days, shortages, receiving accuracy | stock value by week; slow movers | short for jobs in 14 days |
| Cutting | units cut against plan, fabric utilisation, recuts, cut work in front of each line | utilisation by week | lines short of cut work |
| Production Robot | on-standard efficiency, OEE, lost minutes by reason, absenteeism | efficiency by line by week | lines under target, hours with no reason |
| Quality | DHU, reject %, AQL pass rate, cost of poor quality | Pareto of defects; DHU by line | failed audits, open non-conformances |
| Maintenance | breakdowns, minutes down, response and repair time, PM adherence | downtime by machine type | machines down now, repeat machines |
| Product stock | units in stock, waiting for call-off, shipped on time | stock by age | stock older than 30 days |
| Invoicing | receivables, payables, days to get paid and to pay, cash cycle | ageing over time | over 60 days, disputed bills |
| People | present, absent, skills cover, training gaps | absenteeism by week | roles with fewer than two capable people |

### 8.5 The planning board (Gantt)

**What he wants**: the order plan as its own module that opens straight on the Gantt chart, fully worked out; problems shown in colour without hiding the bar; a rich hover card with the style photo, delivery date, quantity, garment type and any issue.

Today the plan lives in Production Robot, Planning, Order plan, with a draft plan and flags.

What to build (R9):
- **Planning board** as a module of its own in the top five of the menu, opening on the board. Order Management and the Robot link to it.
- Rows are lines (grouped by line type); bars are jobs, as long as their standard minutes divided by the line's capacity per day (headcount from the roll call, the planning efficiency, the shift timetable), so a 30-line factory's capacity is real.
- Shaded non-working days from the shift timetable; a today line; zoom by day, week and month; filter by customer, style, garment type.
- **The bar's fill shows status** (planned, running, done); **coloured markers on the bar show issues**, several at once, each with its own colour and icon: late against delivery (red), materials not ready by the start (amber), trims short, skills gap on the line for the style's operations (purple), machines missing for the style (purple), approval or sample outstanding (blue), quality hold (red outline). The delivery date shows as a mark on the bar's row.
- **Hover card**: the style photo (from the style's image), job number, customer and PO, style and garment type, quantity, SMV and standard minutes, planned start and end, delivery date and days to spare or late, predicted finish, materials and approvals readiness, and the list of issues with a link to each. Click opens the job.
- A **load row** under each line group: standard minutes planned against available per week, red where over.
- Unplanned jobs in a side panel to drag on; drag to move with the existing ripple of the jobs behind; a "suggest a plan" button (the existing draft plan) that respects skills, machines and materials.
- Photos depend on style images being uploaded; file upload to Replit's storage has **never been tested** and is part of R0.

### 8.6 The critical path as the golden thread

**What he wants**: the critical path is the one source of truth for where every job is; when someone does something in any module, the job's critical path shows it, the next person knows, and the time each handover takes is measured, even for steps that do not have a deadline.

Today the critical path steps are mostly ticked by hand (dates typed), and the modules record their own documents beside it.

What to build (R7):
- **Automatic stamps**: each of these events stamps the job's step (or sub-step) with the date, time and who did it, with no typing: purchase order issued for fabric; fabric received; trims received in full; fabric issued to cutting; trims picked; trims issued to the line; first and last cut; first bundle on the line; last bundle off the line; examining done; AQL passed; packed; shipped; invoiced.
- **Sub-steps**: tracked steps that sit inside a critical path step, with an expected date (an offset from the step before) but no deadline of their own, so a job is never late because of a sub-step; they are there to measure. A typed date still wins if someone overrides, and the override is shown.
- **Handover times**: for each pair of consecutive steps, the time from one being done to the next being done, by department and by person, averaged by week. This is the measure of how smoothly work moves between departments.
- **The next owner is told**: when a step is stamped, the next step's owner gets a call (Part 4) if the step is on the critical path, or the job simply moves on their list if it is a sub-step.
- One job page shows the whole thread: the steps, the stamps, who and when, what is next and who has it.

### 8.7 Finance: cash and the true cost of sourcing

**What he raised**: the days to get paid and days to pay should be worked out the way a balance sheet would (receivables and payables against sales and purchases, with inventory); and a way to see the true cost of a material, where a cheaper import can cost more once the time it ties up cash is counted.

What to build (R14):
- **Cash conversion cycle**, monthly and as a trend: days to get paid (receivables divided by sales per day), days of stock (stock value divided by cost of sales per day), days to pay (payables divided by purchases per day), and the cycle (stock days plus days to get paid less days to pay). Shown on the Invoicing dashboard and the site board.
- **Sourcing comparison** (a calculator, per material, two or more options side by side): price in its currency at the exchange rate, freight, duty, other landed costs, lead time, the days of stock that lead time forces you to hold, the supplier's payment terms against the customer's, the cost of money (a business rule, a yearly rate), and the supplier's quality score. Result: the landed cost and the finance cost per metre and per garment, and which option is cheaper in total. An option can be saved onto a costing proposal.
- Sizes and rates are settings; nothing here is posted to the books.

### 8.8 Trims receiving

**What he raised**: receiving could include a quality check and allocation to a customer or job, so how well receiving is done can be measured.

What to build (R13): on receipt, the count against the delivery note and the PO; a quick inspection (sample size, pass or fail, defects found); allocation to a job or a customer; the time from arrival at the gate to booked in and to put away. Measured by supplier and by receiver: accuracy, inspection failures, time to book in. A failed inspection opens a supplier non-conformance and a call to the buyer. The same for fabric receiving.

### 8.9 Printing

**What he saw**: printed documents and labels do not fit the page (Trims runs over the page), and at least one prints on the top third of a page and wastes the rest.

What to do (R2): the single print kit (2.7) with page profiles: A4 portrait and landscape, A5, and label sizes (100 x 150 mm, 100 x 50 mm, 50 x 25 mm), plus "n labels per A4 sheet" for plain-paper printing. Each template declares its profile; short documents print on A5 or two to an A4 sheet; bundle tickets and labels print several to a sheet; wide tables shrink to fit the width. A check script prints every template to PDF in a headless browser and fails if a page runs over or is less than half used. Real label printers have not been tried and need Wian's printer models.

### 8.10 Smaller items

- **Styles**: hover explanations on field names (8.2). The range plan appears to be view-only, while the other style pages edit (see question 6). The organisation lists (seasons, divisions, sizes) move to Settings as Part 3 already says.
- **Sales, Customers**: he does not like how payment terms and open sales are shown there (see question 5).
- **Product stock, Invoicing and others**: he does not yet know what every page does; the help text (8.2) is the answer, and the module dashboards make the purpose of each module visible.
- **Install as an app**: covered in 8.2.

### 8.11 Wian's answers (17 November 2026, second message)

These replace the questions that stood here.

1. **Menu**: grouped by department, not reduced. A tab per department (Trims, Cutting, Production, Management, Sales and the rest), laid out in six groups: Overview (Management, Reports), Commercial (Sales, Styles, Costing), Planning and buying (Order Management, Purchasing), Stores (Fabric store, Trims), Factory (Cutting, Production, Quality, Maintenance, People) and Despatch and money (Product stock, Invoicing). Built in R2: the whole list is in the pinned side menu on every page and the current department opens to show its own pages.
2. **Role dashboards**: they sit under the role buttons on Today (the roles that also show on the Management page). Choose a role and the dashboard for that role is below the call-outs. All twelve roles, built in R5.
3. **Critical path**: production start and production end stay the steps on the critical path. Everything added since (trims picked, fabric issued, first cut, bundles on and off, and so on) are **sub-steps**: measured, with an expected date, shown on the job's thread, never able to make a job late on their own (R7).
4. **Order progression** (new): a bar for each job, from cut to dispatched, filled from the bundle scans, with a simple prediction of when it comes off the line. For the merchandiser first, and simple enough to show a customer later in the portal. The job page has it from R2.
5. **Red flashing**: for the management screens only, so people know where to look: a red card or tile that turned red recently pulses slowly; nothing flashes on working screens (R5).
6. **Customers page in Sales**: he likes it as it is; nothing to change.
7. **Range plan**: becomes a planning tool, as its own sub-tab beside the view: targets per category and season that the styles fill (R14, or earlier if quick).
8. **True cost**: use judgment, not a major feature: the sourcing comparison in R14 with the cost of money as a business rule (default the prime lending rate, editable) and freight and duty as a percentage per supplier.
9. **Printers**: assume a label printer and an A4 printer and design every document for one of them. Built in R2 (print kit with an A4 profile, an A5 two-to-a-sheet profile and label profiles of 100 x 150, 100 x 50 and 50 x 25 mm, and every label also printable several to an A4 sheet).
10. **Mobile**: it is the same app; it adapts by itself. No separate version.
11. **Install**: a shortcut is fine; the Install button (also in the demo now) explains pin to taskbar.
12. Everything above goes into the demo app, and the whole plan is to be built.

---

## Part 9. Phases for the build

Each phase ends as before: commit to `sync-erp`, update `docs/BUILD_LOG.md` and `CLAUDE.md`, regenerate the schema document and `scripts/dev-sync-all.sql`, a seed step for anything new, an honest "not tested" list, and from R1 on the measure script's table in `docs/PERFORMANCE.md`. Run the existing regression scripts after every phase. Every new page gets its help entry and hover explanations in the same phase.

| Phase | What | Size | Done when |
|---|---|---|---|
| **R0 Make the published app usable** | 8.1 in full: read the Replit logs and failed requests; set-based queries for the six heavy screens and Today; one pool with limits and time limits; start-up work off the cold start; retry and "did not load" in the browser; the deployment type. Then real sign-in in three roles (administrator, supervisor, operator at a station), a phone and a tablet, and a file upload | M | 8.1's "done when" on the published app; the role lock seen working; the list of real-device problems written down |
| **R1 Speed foundations** | The rest of Part 2: the scale seed, measure script and budgets (2.0); indexes and paged lists (2.4); baseline migration (2.5); scheduled work that catches up (2.6); one QueryClient, `useLoad` over `useQuery`, cache headers, polling pause, app-shell cache (2.3) | M to L | On the scale seed (30 lines, 1,300 operators, 600 open jobs) every budget in 2.0 is met or the misses are listed with a reason |
| **R2 Find your way** | 8.2 and 8.9: the grouped and ordered menu, Fabric store renamed, pinned menu, Back and Help on every page, help written for every page, hover explanations, `JobLink` everywhere, the Standard reports fix, thresholds in plain words, the manifest, the print kit with page profiles and its check script; Today's role tiles corrected (8.3) | M | A check script finds no route without help and no order number that is not a link; every template prints within its page |
| **R3 One home for every fact** | Part 3 | M to L | Each fact in the Part 3 table is editable in exactly one place and a check script proves the readers agree |
| **R4 Daily facts** | 2.2 | M | The home page runs under 10 queries on the scale seed; figures equal the live calculation in a comparison script |
| **R5 Dashboards** | 8.3 and 8.4: every module's first page is its dashboard; role dashboards on Today; larger health charts with week-on-week call-outs; Invoicing charts; reports as table or chart and the area dashboards | M to L | Every module opens on a dashboard read from the daily facts in under 1 second |
| **R6 Calls and the one actions list** | Part 4 | M | A line tablet raises "short of trims", it appears for the trims role, closing it records the shortage, and the times show on a department report |
| **R7 Golden thread** | 8.6: automatic stamps, sub-steps, handover times, the next owner told, the job thread page | M | Issuing trims stamps the job's step with who and when, and the handover time between departments shows by week |
| **R8 Operation bulletin per style** | 3.1; work instructions and the approved sample on the tablet; defects by operation | M | A style's SMV is the sum of its bulletin; balance, costing and targets use it |
| **R9 Planning board** | 8.5 | L | The board opens as its own module; each issue type shows as its own marker; the hover card shows the photo and the facts; load against capacity shows per week |
| **R10 Asset care** | Asset care in Part 5 | M to L | A mechanic can scan a machine, close a breakdown with a failure mode, an operator and a part; the planned against breakdown ratio, repeat lists and ranked failure modes show |
| **R11 Flow** | 6.1 WIP by stage and limits; the unbuilt bundle verbs; 6.2 changeover readiness; the lead-time map | L | Days of cut work per line show and raise a call below minimum; tomorrow's change shows ready or not with reasons |
| **R12 Tiered boards** | 6.3; standard work for leaders and floor walks; improvement register and ideas; start an A3 from the data | M | Each board builds itself from yesterday; an action escalates a level |
| **R13 Quality loop, receiving and suppliers** | Automatic non-conformances and corrective actions, in-line traffic light, run charts; 8.8 receiving with inspection, allocation and timing; fabric inspection points and supplier quality on the scorecard; contractor visits; one quality menu | M | A failed audit opens a non-conformance that cannot close without a verified action; receiving accuracy shows by supplier |
| **R14 Planning, S&OP and cash** | Capacity in minutes, projections and call-offs, the sales and operations page, plan against actual, customer penalties, runner-repeater-stranger; 8.7 cash conversion cycle and sourcing comparison | L | A month's demand against capacity shows by week; two sourcing options compare on total cost |
| **R15 Customer portal** | 6.5 | M to L | The cross-customer test passes with real sign-in; a demo customer sees their orders, approves a sample and sends a question that becomes a call |
| **R16 People, safety, utilities** | Critical skills cover, training plan, induction checklist, where the minutes went, optional bonus calculator; incidents and near misses; 6.4 utilities, waste and the simple carbon figure | M | Each is one screen reading existing data plus one small capture |
| **R17 Phone and floor polish** | 2.8 card lists, touch sizes, bottom bar, offline queue for kiosk screens, tested on real devices | M | A supervisor can run a shift from a phone; a tablet that loses signal keeps its entries |

Order matters: R0 before anything, because a demo that does not load cannot be shown. R1 before features, because every feature after it must meet the budgets from the day it is written. R2 early because it is what every user feels first and it is mostly small changes. R3 and R4 before the dashboards, which read the daily facts. R6 before R7, R10, R11, R13 and R15, which raise and close calls. R8 before R9, R10 and R11, which read the bulletin. The offline queue in R17 moves up to before any factory pilot.

### Still open (none block R0 to R2)

1. Phone push notices for calls: the plan builds the inbox and TV first and leaves push for later. Say if it is wanted sooner.
2. The bonus calculator is scoped as optional and off by default. Say if it should be dropped.
3. Portal sign-in: named sign-ins per customer contact (the plan's default) or share links only?
4. The emission factors for the carbon figure need a source Wian is happy to quote.
5. The questions from the review in 8.11.
