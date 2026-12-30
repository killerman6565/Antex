# Antex production system: what it does, what it assumes, how to run it

Built by BMA for Antex cc, replacing Autodesk Fusion Operations. This is the first full build, made from the 11 December 2026 proposal call and the Fusion exports. It is a working system with sample data, not yet checked on site.

## What is in it

| Area | What it does | Where |
| :--- | :--- | :--- |
| Today | One screen for the MD and back office: open and late orders, machines running or stopped, uptime against its target, lost time in rand, rejects, stock health, and a "needs attention" list that links to the fix | `/` |
| Order inbox | One list for every order request (the four or five order mailboxes). Paste an email in, or let a forwarding rule post it. Requests waiting more than a day are flagged. Nothing becomes an order until a person confirms the draft | `/inbox` |
| Orders | Fast entry from pre-filled product lists, repeat the last order for a customer, paste-an-email draft, quote of machine time and earliest finish per line, make-to-stock orders. Overview with late and at-risk flags and drill-down by department | `/orders` |
| Planning | Machine Gantt for the whole factory, department buttons next to Add plan, hover card (customer, metres, product, predicted finish, on track or late), colour-coded tiles, dotted draft tiles that department heads approve and reshuffle, prep jobs (warping, winding) ahead of the loom job, queue of unplanned jobs, job card and set-up sheet | `/planning` |
| Tablet | Badge scan or clock number and PIN sign-in, big colour buttons, English, Afrikaans, Zulu and Sesotho, several machines per operator, two operators on one tablet, start, set-up with measured run speed (replaces the stopwatch), output, stop reasons with a running timer, rejects, waste, checklists, finish | `/tablet` |
| Packing and labels | Weigh-in against the expected weight with tolerance, unique barcode label for each piece (product, quantity, gross and net weight), boxes holding pieces, rejects at packing | `/packing` |
| Finished stock | By customer, product and location: boxes, pieces, metres and value; scan a label; slow-moving flag; move, allocate, void, reprint | `/stock` |
| Dispatch | Load by scanning, delivery note, past notes | `/dispatch` |
| Raw materials | Yarn, spandex, rubber and thread by lot in kilograms: on hand, allocated, available, reorder prompt, receive with label, issue to a job, return, count, shortages for planned jobs, "how many metres can I make with what I hold" | `/materials` |
| Reports | Uptime, lost time Pareto costed at the minute rate, rejects, overproduction, output, heads per machine, run rates, value of one efficiency point | `/reports` |
| Floor screens | Green, amber and red tiles per machine for TV screens, per department or all | `/tv` |
| Masters | Products, machines, departments, routes, packaging, reasons, people, customers, checklists, settings, sample data, exports | `/masters` |

## What came from where

- **Real Antex data, loaded at start-up (idempotent):** 2,554 products, 700 raw materials, 453 customers, 43 workers with clock numbers, the machine list, departments, routes, stop and reject reasons, checklist definitions. Built from the Fusion exports by `scripts/antex/build-data.cjs`. Fusion contact names, phones and emails are not stored.
- **Sample data (labelled, can be cleared):** customers named "Sample customer A to F" and a busy factory worked out from the machines up (see "Sample data that adds up" below). Load and clear in Settings, Admin. Never leave it in the live system.

## Estimates to confirm on site (all marked "est." in the app)

1. Loom head counts per machine (124 machines are listed; the 47 running machines and 2,490 minutes a week are the figures behind the value maths).
2. Packaging tare weights (spool, cone, box, carton).
3. Beam yield and prep minutes for warping and winding.
4. Default run speed per head by product group, until three runs of a product give a measured speed.
5. Plan efficiency (85%), weight tolerance (1.5%), allowance (5%), slow-moving days (60), packing lead time (1 day), buffer (1 day).
6. Sesotho and other tablet translations: written by Claude, not checked by a speaker.

## How the main calculations work

- **Machine time:** metres ÷ (run speed per head × heads) ÷ plan efficiency, laid on the department's working calendar (South African time, working minutes per day, weekends off, public holidays). Measured speeds replace the default after three runs.
- **On track, at risk or late:** predicted finish plus packing lead time and buffer against the due date. No due date shows grey.
- **Draft plan:** greedy fill by due date, same-product jobs grouped on a machine, a job can split across up to four machines, prep jobs placed first. Department heads approve or move jobs: nothing is final until approved.
- **Packing weight check:** target gross weight = metres × piece weight (g/m) + tare. A weight outside tolerance asks the packer to reweigh or confirm.
- **Uptime:** merged run intervals minus stops, over working minutes.
- **Targets:** all in Settings, Targets (factory, department, machine group or machine). The closest one wins, and the newest that is not after the day being reported, so last month's report keeps last month's target. The starting figures are marked est. until someone agrees them.
- **Lost time cost:** stopped minutes × the factory minute rate. The rate is R3.342 a minute: the cost base excluding materials (R15,957,470 from Antex's financial benchmark data) divided by the minutes available at 85% efficiency (4,774,824). One efficiency point is 47 machines × 2,490 minutes × 48 weeks × 1% × R3.342 = R187,735 a year. This is the proposal's figure and still rests on Antex's own numbers.

## Order requests from the mailboxes

The proposal promised to look into pulling the four or five order mailboxes into one place. What is built:

- The **Order inbox** holds every request with a draft read from the text (customer, PO, due date, product lines). A clerk confirms the draft on the order form.
- A **forwarding rule** (Outlook rule or Power Automate flow) can post each incoming email to `POST /api/ax/inbox/ingest` with the header `x-inbox-key`. It is off until `AX_INBOX_KEY` is set on the server. Antex's mail system and consent are needed first: this is not built or tested against their mailboxes.
- It does not read mailboxes itself and does not create orders without a person.

## Running it

Local development is in `CLAUDE.md`. Checks:

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
node scripts/antex/check-smoke.mjs
node scripts/antex/check-flow.mjs
```

Both need the API running with sample data loaded. `check-flow.mjs` walks an order from entry through the plan, a tablet run, packing, boxes, dispatch, raw material issue and cancel, with the expected refusals (wrong PIN, start twice, weight out of tolerance, pack too much, issue too much).

## Going live (not done yet)

Nothing is deployed. To put it live:

1. Create the Replit app (or other host) from `github.com/killerman6565/Antex` and add a PostgreSQL database.
2. Set `DATABASE_URL`, the Clerk keys, `DEMO_MODE=0` on the server and `VITE_DEMO_MODE=0` on the web build. Without these the build is open to anyone and everyone is an administrator.
3. Start the server once: the migrations and the master data load by themselves.
4. In Masters, confirm the estimates above and set the label size to the sticker rolls Antex buys.
5. Add users and roles (back office, planner, supervisor, operator, packer, stores, management).
6. Optional: set `AX_INBOX_KEY` for mailbox forwarding.

Anyone with a clock number can set their first PIN at the tablet; a supervisor can reset it in Settings, People. The PIN names who did the work. It is not account security: the tablet itself must be a signed-in device in production.

## Known gaps

- No offline mode on the tablet: a failed save shows a message and keeps the entered values, but does not queue.
- Mailbox reading is not built (see above).
- No link to an accounting system. Delivery notes and stock values stay inside the app.
- Finished stock value uses the price per metre on each product, so it shows only where Antex has supplied a price.
- Reports use the data captured through the tablet: they are only as good as the habit of capturing there.

## Round 2 (12 December 2026): what was added

Basic and Advanced mode: a switch in the top bar. Basic is the shortest path from order to dispatch. Advanced shows the extra fields and pages listed in `docs/ANTEX_ROADMAP.md`.

| Area | Added |
| :--- | :--- |
| Quality and traceability | Holds on lots, units, boxes and orders (a held item cannot be issued or dispatched), checks with limits on the tablet, non-conformance reports, customer complaints, inspection plans, trace in both directions (yarn lot to customer, and back) at `/trace` |
| Machine care | Breakdown log, planned services with running hours, spares, repeat-fault insights, machine QR sheet (scan opens the machine on the tablet), calls for help with escalation, planned stops shown on the Gantt |
| Tablet | Offline queue (saves are kept and sent again, safe to repeat), shared tablet with quick operator switch, four languages, set-up checks, stops, rejects, waste, calls |
| Order to dispatch | Customer codes, delivery quote that nets finished stock, dispatch against an order with signature and a still-to-load list, step tracker with late mark, public status link for customers (no sign-in, can be revoked), stock count by scanning, on-time and in-full reporting |
| Materials and money | Dye lot on yarn, incoming inspection, recipes (kg per 100 m) with CSV import, days of cover and reorder, purchase orders and supplier scorecard, stock take with approval, costing (yarn price, cost per metre, quote builder, job cost, margin), waste report, per-machine weekly reject cap on reports |
| Shift and people | Shift report and morning huddle board (TV mode), skills matrix, attendance, roster, Ctrl K finder, help panels, grouped menu with a phone bottom bar |
| Platform | Server backups (`AX_BACKUP_DIR`, nightly, keep 14, `scripts/antex/restore-backup.mjs`), audit read-back |

### Stock places (30 December)
Durban is scanned box by box. A place run by someone else (the agent in Cape Town) is kept by quantity. Boxes leave Durban on a transfer note (Despatch, To Cape Town) and are added to that place's balance for each product. Below nothing is shown in red, not refused: it means a transfer or a count is missing. Places are listed under Settings, Stock places.

### Changeover times (30 December)

The clock runs from a job being finished, with the next one already planned on that machine, to the set-up being signed or the first metres being booked. It splits into waiting (nobody has started the set-up) and setting up. Working minutes only, breakdowns taken out. No next job planned is "no work planned", not a changeover, and the same product again is a restart that is left out of the averages. A "Changeover" stop pressed on the tablet is linked to it, so lost time is not counted twice. The target comes from Settings, Targets (else the department's changeover figure, est.). See Reports, Changeovers.

#### What is missing (30 December)

Settings, What is missing shows how much the app knows about the products on open orders or made in the last 90 days: grams a metre, speed, recipe, tapes across, yarn price, selling price and packaging. Each gap lists the busiest products with a box to type the figure in. Home shows one line until it reaches 90%. A speed counts when somebody typed, confirmed or measured it; "tapes across" counts when somebody changed it or pressed "1 is right". After packs have been weighed, their grams a metre is offered for one-tap accept.

### Paste from Excel (30 December)

Settings, Products (or What is missing), Paste from Excel. Copy the cells with their headings: code, then grams a metre, speed, tapes, price, packaging, piece length, material and kg per 100 m. Yarn prices use material and price per kg. It shows what will change and which lines cannot be used before anything is saved. The last save can be undone; a value somebody has changed since is left alone. It replaces the old CSV import (a CSV file can still be chosen).

### Products sold by the piece (30 December)

Settings, Products, a product's "Sold by" can be The piece, with the length of one piece in cm. Products whose code carries a length ("140CM") are offered in one list to look at and accept; nothing changes before that. Orders are typed in pieces and kept as metres of cord, so planning, yarn need and output work unchanged. Screens and prints show pieces for these products and keep pieces apart from metres. The price is per piece. Ask Antex whether anything is sold by the pair.

### Made from another product (30 December)

Settings, Products, "Made from" links a lace to its braided cord, with the cord used for one piece. Laces whose code is a cut length of a cord on the list are offered to accept in one go. Ordering a linked product raises a second job for the cord, linked to the first and due earlier; the plan will not start the lace before it, and a cord past its date turns the order amber with the reason. The cord job counts in the department's metres but not in the order's made, packed or sent figures. If cord is already on the shelf, cancel the cord job on the plan.

### One home for each fact (30 December)

Products (with their price, speed, weight, unit and what they are made from) are edited under Settings, Products; recipes under Stores, Recipes; yarn prices under Costing, Prices; reasons, targets and settings on their Settings tabs. Each change is written to the history with what it was before, under Settings, Backups and history. `scripts/antex/check-homes.mjs` fails if a second way of editing one of these appears.

### Checks that record a number (30 December)

A check can ask for a figure with a low and a high limit, by product where it differs (Quality, inspection plan). Stretch is asked at Antex's own times. A reading outside the limits is measured a second time before it needs a reason or a hold. The starter limits, recovery included, are est. until Antex gives real ones.

### Labels (30 December)

Labels are 100 x 150 mm unless changed in Settings. A run label prints when the set-up is signed; scanning it at Packing fills everything in but the scale reading. Machine labels (Settings, Machines) open a machine on the tablet. Print again from Packing if the printer drops off. Not yet printed on a real Zebra.

### Sage codes (30 December)

Customers and products hold their Sage code. "Match Sage codes" takes Sage's list, suggests matches and saves only what a person ticks. This is the groundwork for the Sage file, which waits for their import template.

### Fewer requests (30 December)

A page asks for its reads in one request and is sent only what changed. Every part is checked against the person's role exactly as on its own, and prices are still left out for roles without `ax.money`.

### Long lists (30 December)

- Orders shows 50 at a time. The tiles and the route strip are counted over every open order, and Home and the dashboards use the same sum (`orderSummary` in `lib/production-calc`).
- Run rates, job costs and overproduction are shown a page at a time. Their CSV downloads fetch every row.
- Job costs are worked out over the 300 most recent jobs, and the screen says so.

### Does it all add up (30 December)

Settings, Health. Each night after the backup, and whenever "Check now" is pressed: packed against made, order lines against jobs, delivery notes against scanned packs, yarn lots against their history, stock places against their notes, open runs on finished jobs, one head running two jobs at once, and a backup less than 26 hours old. It changes nothing: each line links to the record to look at. Administrators see a line on Home when something does not add up.

### The base system removed (30 December)

The garment modules are gone from the code. What is left beside Antex: sign-in and roles, the whole-database backup (weekly, and it holds the roles and audit trail that the Antex nightly copy does not), and seven shared tables made by `migrations/0000_shared.sql`. A database that ran the base system keeps every old table and row; nothing is dropped, and its old backups still restore with `scripts/restore-backup.mjs`. The last commit with the old code is `f3516aa`.

### Sample data that adds up (30 December)

The sample is made from the machines up (`ax/sampleFactory.ts`), so a client who does the sums in their head gets the same answer as the screen:

- Each machine works the last 20 days its own department worked, on its own calendar, so it is right the day after a shutdown. Run time is working time less stops; metres are run time x speed x heads; kilograms are metres x grams a metre.
- Each machine runs a string of jobs (a few days each) with changeovers between them: about 300 orders, 200 changeovers and 1,900 packs.
- Yarn issued is what went into good product plus rejects plus weighed waste plus a little unexplained (about 2.5% against the 3% target). Rejects run at about 0.5%.
- Now: 78 machines running, 3 stopped with a reason, 1 down, about 28 idle (including the winders and warpers, which the sample does not use). One order is late because its loom is down, two are tight, and one yarn is short for planned work.
- Cape Town holds stock sent from Durban, with two of the agent's notes typed against it.
- It is a picture of the moment it was loaded. Load it (or clear and load again) on the day you show it: left alone for days, open runs make uptime creep up and finish dates move.
- Clearing puts back every product weight, speed, price and stock level the sample filled in. (The earlier loader could wipe a real weight or minimum level on clearing.)

### The tablet, from the operator's side (30 December)

- Sign in by scanning your badge (camera or barcode scanner; no PIN), or by clock number and PIN. Print badges under People. A badge says who did the work, like the PIN: it is not a lock, and a new one stops the old one.
- Your machines come first, then the busy ones, then the idle ones. With none given to you, the screen shows all of them.
- One "Stopped" button. Choosing "Break down" opens the fault list; that stops the machine, marks it down and calls the workshop. The call closes when the machine is marked repaired.
- The reasons used last on that machine are at the top. One-head machines never say "per head". Every figure is keyed on a big pad. "Saved" stays on screen for three seconds.
- `scripts/antex/walk-operator.mjs` taps through an operator's hour: 19 taps, nothing smaller than 48 px.

### The supervisor's morning (30 December)

Shop floor, Morning check: one department at a time, five questions in order. What is late or at risk and why (the breakdown, stop, shortage, hold or plan that is behind it); which machines have nothing lined up; who is not in; what is broken or held, and open calls; what changes over today. Every line has one button to where it is fixed, or marks someone in. "Draft the plan" shows what it would do first (also on the Planning page): the server makes the draft and undoes it, so the preview is exactly what "Make the draft" gives. `scripts/antex/walk-supervisor.mjs` checks it against the planning board.

- Until people have departments (Settings, People), "who is not here" is the whole factory, and says so.

### The owner's page (30 December)

Overview, Management. Three questions: are we delivering on time, are we losing money and where, what needs me today. The last whole week (Monday to Sunday) against the average of the whole weeks before it that have records, up to four. Every figure opens "How this was worked out": the sum, the period, the target and what it covers. It also shows what is held at each stock place kept by quantity (Cape Town). `scripts/antex/walk-owner.mjs` checks each figure against the report it comes from.

- On time: of the orders due last week (with a date, not make-to-stock), those sent in full by that date. A line closed short counts as sent. No target exists for it.
- Rand for stopped time covers only the machines the minute rate is for (the 47 knitting machines, rate est.). Other departments are shown in minutes.
- Until the system has recorded a whole week, the week's figures say "Cannot say".
- A week is judged by the target in force that week. A target changed since then is named beside it.

### Every page opens with its answer (30 December)

- Orders, Planning, Finished stock, Raw materials, Quality and Reports each start with one sentence: what is wrong, or that nothing is. Red is late or short, amber wants attention, green is fine.
- The order route names the department that makes the goods and shows **Set-up**: done when a set-up sheet was signed, waiting when not. It never makes an order late.
- On a phone, tables become cards and stop at 20, with "Show more".
- Report charts are bars in the page itself, so the words stay 12 px or more on any screen.
- `scripts/antex/walk-pages.mjs` checks sizes and sideways scroll on every main page.

### Wall screen and the weekly sheet (30 December)

- The wall screen shows a machine that is between jobs as **Changeover**, with the minutes and the target. Amber while running, red once it is half as long again as the target (the same line at which the tablet asks why). The header counts those over the target.
- Performance, **Weekly sheet**: the six reports Antex types by hand (uptime by machine, rejects in kg, reject % on knitted elastic, yarn waste, packed metres per packer per day, packed metres against capacity) for one week, Monday to Sunday, on one A4 page. It opens on the last whole week. A star marks a figure that misses its target.
- Capacity is our reading of "metres at 100%": planned minutes on each machine at the speed of what it ran that week (or last ran), on all its heads. Under 60% of planned time with a known speed it says "Cannot say". Speeds are estimates until measured.

### Can we take this order? (30 December)

New order, **Check the date** on a line. The line goes into the department's queue, the real planner drafts it (queue, changeovers, splits, warping and winding), the finish plus the pack days is the date it can leave, and the whole draft is rolled back, so nothing is saved. It says whether the due date is met, what comes from finished stock (stock held elsewhere is named, not counted), which machines after how many jobs, yarn that would be short and what is on order, and which waiting jobs it would make late.

### Over-delivery limit for each customer (30 December)

Settings, Customers: "Most they take over an order, %". Empty means they have no rule. With a number, the tablet shows where to stop for the whole order line (split jobs included), and a booking past it says so. The booking is still saved: what was made is what was made.

### Counters against the scale (30 December)

Reports, **Counters** (advanced mode). For each finished job: metres on the machine counter against metres worked out from the scale (net weight packed over grams a metre, plus rejects and waste weighed for the job). Each machine shows the middle figure of its jobs, so one odd job does not move it, and nothing is said on fewer than three. A job with something packed and not weighed is left out and counted. 3% or more is marked Check. A wrong weight a metre on a product shows on every machine that made it, so look there first.

### One dye lot to a job (30 December)

Issuing yarn that would put a second dye lot of the same material on a job asks first ("already has dye lot S1, this adds S2"). Stop takes nothing from stock; Issue it anyway records it. Lots with no dye lot written are not compared.

### Changeover time you could save (30 December)

Planning, advanced mode. For each machine, two waiting jobs next to each other are tried the other way round. The suggestion shows when it saves 30 minutes of changeover or more and no job would finish later than its date allows. Nothing moves by itself: open the job and press Earlier. The minutes are the planner's own (recorded changeovers once there are three of a size, else the figure in Settings).

## Known limits (read before go-live)

- Not tested on hardware: Zebra label printing (ZPL), barcode scanners, real tablets, a real TV, and a phone scan of the QR codes (about 1.3% of QR codes failed one software decoder at level M; the Code 128 barcode is the fallback).
- Zulu and Sesotho tablet wording is a draft, marked "check zu,st". Tablet dates stay in English.
- Order text parser: one product per line, dates as `2026-12-30`, `30/12/2026` or `30 December 2026`. It does not read a mailbox.
- The delivery quote on the order form is "if every machine is free". The planner gives the real finish.
- Group tag on orders is stored only; the planner does not group by it yet.
- Hold checks cover lots, units and orders: a held lot cannot be issued, a held unit or order cannot be dispatched, and a held job or order cannot be started on the tablet. A held machine is not blocked yet.
- The skills check (`/hr/skills/check`) is not yet wired into the tablet or planner.
- Estimates still to confirm with Antex: yarn recipes and prices, beam yield (20,000 m placeholder), waste target (3%), days of cover (21), inspection limits, loom head counts, tare weights.
- Backups are files on the server disk. On a host with a temporary disk, copy them off the machine (the Friday browser backup does this).
- Old garment code from the base system is still in the repository and mounted. It should be removed after the Antex pages are confirmed (see the audit in the session notes).

## Workshop tablet and demo data (added 15 December 2026)

- **Asset care** (Shop floor, Care) now opens on an At a glance tab: breakdowns and hours down, services done against breakdowns, time to repair, time between failures (machine running hours per breakdown), response to maintenance calls, repair cost, the faults that cost most time, machines that keep breaking and the spares below minimum. No budget card yet.

- **Workshop tablet** (`/workshop`, Shop floor menu, Workshop tablet): a full-screen tablet for the maintenance engineer. Four big tiles: Machines waiting (breakdowns still open, with "Fixed, back in service"), Report a breakdown (department, machine, fault, note; the machine is marked down), Service due (overdue and due soon, with Done) and Find a machine (scan or type a code to see its services and breakdowns). English only; reports made while offline are not saved.
- **Settings** is the old Masters page. Menu names: Overview, Orders, Production planning, Shop floor, Quality, Stores and despatch, Performance and costing, People, Settings.
- **Demo data:** loading sample data now also fills suppliers, purchase orders, spares, breakdowns, planned services, calls for help, five days of roster and attendance, skills, quotes, yarn waste and issues, checklist entries, goods-in inspections, shift notes, huddle actions, a factory holiday, a stock count and four order requests in the inbox, on top of the orders and runs described under "Sample data that adds up". Clear sample data removes all of it. Not filled: holds (the quality sample adds one only when a packed unit exists), scans, backups, report schedules and user scopes.

## Tablet look (18 Dec 2026)
The production tablet follows the proposal screens: a green bar (ANTEX badge, screen name, Who are you?, department, language), a My machines list (code, order, status chip, metres today, scan to switch), a machine home (status card with heads running and metres today, four colour tiles Start job / Stop machine / Break down / Book metres, then Set-up sheet, Heads, Rejects, Waste, Checks, Finish job, Call someone, Machine board), icon tiles on the stop screen, per-head metres steppers ("Save hour") and a key/value set-up sheet with Sign off. The left menu has icons again. `metresToday` comes from `GET /floor/machines`. Book metres steps are 5 m; a typed total is under "Type a total or counter reading".

## New order screen (18 Dec 2026)
Follows the proposal appendix: the customer shows "Last order ..." under the name, buttons Repeat last order, Paste from email or Excel and Customer's usual products (the eight products they order most, one tap adds a line with their usual metres, `GET /orders/usual`), a lines table (Product, Description, Metres, Packaging, Department chip), and a footer such as "3 lines: 1 to Weaving, 2 to Braiding. Total 6 867 m." with Send to departments.

## Back-office screens as in the proposal (18 Dec 2026)
- Orders: a chevron header with a count for each step (Orders open, Warping and winding, Machines, Finishing, Packing, Dispatch), a chevron route for each order and a status chip (Late n days, Tight, On time, Planned). The proposal's Set-up step is not tracked as an order step, so it is not in the header.
- Finished stock: two cards, Finished goods by customer (boxes, metres, value, total) and Yarn on hand (kg, days of cover, OK / Order soon / Low).
- Packing: product, packaging, metres, pieces, piece weight, target gross weight banner, Within tolerance result, Print box label and a box label preview.
- Dispatch: scanned against to scan list, progress card, courier card, Scan box and Print delivery note tiles.
- Raw materials: Receive yarn and Issue to machine (suggested kg against issued kg) as two task cards above the existing tabs.
- Performance reports: efficiency by machine against its target, lost time by reason and rejects by day (machine rejects only: set-up rejects are not recorded yet) above every report tab.
Known gaps: no cones column or Scan lot on Receive yarn; the sample data now holds four weeks of run history (about 1,900 runs, with stops and rejects) so the dashboards show 70 to 85% efficiency.

## Dashboards, logo and exit buttons (18 Dec 2026)
- **Dashboards.** Overview has a Management tab (every department side by side: uptime, running machines, open and late orders, lost time, rejects, metres, then plain-language insights). Each module opens on a Dashboard tab (Orders, Shop floor, Quality, Stores and despatch, Performance, People); Production planning keeps the board first and has its Dashboard as the second tab. All read the existing `/api/ax` reports, so there is no new server code. They live in `artifacts/fabric-wms/src/modules/ax/dash/` (`kit.tsx` has the tile, insight list and page frame; one file per dashboard; `Dashboards.tsx` picks one from the `/dash/:mod` address).
- **Logo.** `brand/logo.tsx` draws the three-bar ANTEX CC mark as a vector (redrawn from the box label in the proposal, not from Antex's artwork file; swap the paths when they send it). It is on the side menu, tablet bars, factory-floor screen, customer status page, machine QR sheet, box and run labels, raw material labels, delivery note and packing list, job card, order sheet, quote and purchase order. The Zebra (ZPL) label text still says ANTEX because a vector cannot go in that text.
- **Leaving full-screen modes.** The tablet, workshop tablet and factory-floor screen have a small faint exit icon in the top right corner. It asks "Leave this screen?" before going back to the office screens and signs the operator out. There is no PIN (shortcut: add one if Antex wants tablets locked to the floor).
