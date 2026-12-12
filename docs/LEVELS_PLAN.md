# Levels: the same app, used simply or fully

A plan, 5 December 2026. Nothing here is built yet. It answers the concern Jake and Sean raised: the system can do a great deal, but a factory has to set a lot up before it gets from A to B. It covers the four priority areas (fabric store, trims, production, planning with cutting) and sets the pattern for the rest.

It was written from a full read of those modules in the BMA repo. File references are to `artifacts/` in `BMA-Demo-MMS`.

---

## 1. The idea in one paragraph

Every module keeps all its features switched on. What changes is that **nothing waits for setup**. Level 1 is what a factory can do on its first day with an empty database: type what happened, and the app keeps the record. Level 2 is what the app works out for you once you have told it a few facts (a garment's SMV, a line's crew, a bin layout). Level 3 is where the app checks, enforces and automates (operation breakdowns, skills, scanning, bills of materials, readiness gates). A factory moves up a level by adding data, not by flipping a switch, and it can sit at Level 1 in one module and Level 3 in another.

## 2. Why not a single "advanced" toggle

I considered it and recommend against a global switch:

- **It makes two apps to test and support.** Every page would need a simple and an advanced version, and bugs would hide in whichever one nobody demos.
- **The line is different for every factory.** One runs bundles and scanning but has no BOMs. Another has BOMs for everything but no time studies. A single switch cannot express that.
- **The data already tells us the level.** If a garment has an operation breakdown, balancing is possible. If it has none, the balance step should not appear as an error; it should appear as an invitation.

Two lighter controls do the job a toggle was meant to do:

1. **Rules that are "warn" or "require".** Each enforcement in the app (signatures, scan before issue, PO approval, the readiness gate on cutting) becomes a business rule with two settings. Level 1 factories run on warn, so the app reminds but does not stop them. A factory turns a rule to require when it is ready. This is the only place a factory needs to change a setting to "graduate", and it is one list.
2. **Menus by role.** A storeman sees the store pages and the store tablet. A line supervisor sees the board and the line tablet. Everyone can still reach everything (Ctrl-K finds any page), but the menu is short. Departments already exist in Argento's Clerk metadata, and roles exist in BMA (`lib/permissionMap.ts`). This only needs the menus to use them by default.

The line balance page already has a Simple and an Advanced mode (`modules/robot/pages/LineBalanceLab.tsx:62`, `components/SimpleBalance.tsx`). That is the right pattern **inside** a page: a simple view first, the full view one click away, nothing typed lost when switching. Use it wherever one page has a simple and a full way of doing the same job.

## 3. Six rules for every screen

These apply to all modules, now and later.

1. **A basic path on one screen, with five required fields at most, that works on an empty database.** Everything else is optional, collapsed under "More detail", or filled from a default.
2. **Lists learn from use.** A new supplier, fabric, trim, colour or customer typed on a working screen is added to its list (marked "new, check in Settings"). Settings becomes the place to tidy lists, not to prepare them. Suppliers on fabric receive already work this way (`routes/receivings.ts:53`), and so do items on trims receive.
3. **A missing input gives a sensible default and says so.** For example: "Target from the line's usual output: 60 an hour. Add the garment's SMV to work it out." Never a 0, a blank, a wrong date or a blocked button with no explanation.
4. **Advanced steps appear when their data exists.** When it does not, show one line saying what it would give and how to get it: "Balance this line: add a time study for the garment." Never an error.
5. **Demo data stays in the demo.** A real factory starts with empty lists and structure only.
6. **Every gate is a rule, warn by default.** See section 2.

---

## 4. Problems found that block Level 1 today

B1, B2 and B4 to B8 were fixed on 7 December (not committed). B3 and B9 turned out not to be bugs; see the table.

The research turned these up. Some are bugs, some are defaults that suit the demo but trap a real factory. They come first in the build order because no amount of design helps while they stand.

### Bugs

| # | Where | What happens |
|---|---|---|
| B1 | `fabric-wms/src/modules/robot/pages/Entry.tsx:18` | The date check lost its backslashes (`/^d{4}-d{2}-d{2}$/`), so "enter or correct scores" for a past day always opens today. BMA only; Argento's copy is right. |
| B2 | `api-server/src/routes/rolls.ts:149` and `lib/jobAlloc.ts:99` | A roll in quarantine can still be issued to cutting. Nothing checks. |
| B3 | `routes/rolls.ts:176-185` | Not a bug (checked 7 December): returning fabric as "Remnant" writes the metres off by design. The tablet says "Written off as a remnant" and the dashboard and scorecard count remnant write-offs. |
| B4 | `pages/issue.tsx:322` | After a return the message says "New balance set to X m", but the server added X to the balance. |
| B5 | `routes/rolls.ts:152`, `routes/receivings.ts` | The manual-confirmation note on issue, and both signatures on a free receive, are collected by the form and thrown away by the server. |
| B6 | `api-server/src/om/storage.ts:245`, `OrderForm.tsx:78` | A new order defaults to status "On-Line", so Job flow puts it in the Sewing column the moment it is made. |
| B7 | `lib/production-calc/src/predict.ts:96-99` | When a job has no line plan, its prediction comes from the 20-step development path. If that runs past the delivery date the cause shown is "Not enough line capacity", which is wrong. The cause is undated development steps. |
| B8 | `api-server/src/om/prediction.ts:116-118` | The prediction ignores the crew and planning efficiency typed in line setup. It uses only scored days or the last run, so a new line always falls back to the critical path guess. |
| B9 | `requirements.ts:54` (trims) | Not live (checked 7 December): no screen can make a colourway BOM yet. When one is built, decide whether a colourway BOM replaces the all-colour BOM for that colour or adds to it; today the code adds them. |

### Defaults that trap a real factory

| # | Where | What happens |
|---|---|---|
| D1 | `api-server/src/lib/fabricCatalogue.ts:21,33-36` | An empty fabric list returns nine demo fabrics, and saving an empty list brings them back. |
| D2 | `routes/yields.ts:60`, `pages/receive.tsx:257` | Customers default to Karoo, Savanna and Harbour, and fabric receive defaults the customer to "Karoo Outfitters". |
| D3 | `api-server/src/robot/index.ts:30-55` | Until "Make Settings the only list" is run, production uses three built-in lines and four garments with fixed targets. |
| D4 | `om/lib/criticalPath.ts:128-147` | Every job gets a 20-step fashion development path of about 62 days, counted back from delivery. A job due in three weeks shows its early steps overdue the day it is entered. |
| D5 | Morning (65%), Setup (80%), API (100%) | Three different default efficiencies give three different targets for the same line. |
| D6 | Order settings, robot lines, reference lines | There are three line lists, joined by name or by a one-off unify step. A line added in one place may not appear on the planning board. |
| D7 | `fabric-wms/src/modules/robot/lib/balance.ts:113` | Balancing needs a skill level of 1 or more for every operation, even on "Standard" basis. With an empty skills matrix every line says "Cannot run". |

---

## 5. Fabric store

**Goal:** know what fabric we have, where it is, and what went to which job.

### Level 1: record (first day, nothing set up)

| Task | Minimum the person gives | What the app does |
|---|---|---|
| Receive | Supplier, fabric (typed or picked), colour, number of rolls and metres. Optional: lot, location, delivery note | Makes roll ids and labels. Rolls go to "Receiving" if no location is given. A new fabric or supplier joins its list. |
| Find | Search box | Lists rolls, oldest first. |
| Issue | Roll (scan or pick), metres, job or cut order (typed, optional) | Reduces the roll and writes the history. |
| Return | Roll, metres back, reason | Adds the metres back. Remnant makes a remnant roll (fixes B3). |
| Count | Roll and actual metres | Adjusts and records who counted. |

**What blocks it today:**
- **Free receive:** two signatures are required (`receive.tsx:284`) and the server drops them. Pattern is required (`:36-53`) and also dropped. The customer is required and defaults to a demo name. The fabric must already be in the catalogue.
- **Store tablet:** it needs a "store" station set up first (`KioskHome.tsx:33`). It can only issue through a cut sheet (`StoreTablet.tsx:49`), and an extra roll on a delivery must be a catalogue fabric.

**Changes:**
- Signatures become a rule ("Signatures on receive: warn or require", warn by default).
- Pattern and customer become optional, collapsed under "More detail".
- A typed fabric is accepted and added to the catalogue as new.
- The tablet works without a station, as a store tablet by default, and gets free issue.

### Level 2: control (add a bin layout, the fabric list with prices and minimum stock, cut orders)

- **Bins:** a location is required and checked, with putaway, bin utilisation and bin cards.
- **Low stock and valuation:** a price and minimum level per fabric give low-stock alerts and stock value.
- **Expected deliveries:** from a spreadsheet or from purchase orders, with missing rolls and metre differences raised automatically.
- **Cut orders (jobs):** required metres per fabric give allocation suggestions, plus issue by cut order and close with a remnant.
- **Discrepancies:** a list with an owner.

### Level 3: enforce and automate (add scanning, inspection, BOMs)

- **Scanning:** a scan is required on issue (rule set to require). The manual route stays only with a reason.
- **Inspection:** a receiving inspection, roll quarantine with non-conformance (and quarantine blocking issue, B2), and supplier claims.
- **Shade control:** lot cards with swatches, and a manager approval for mixed shades.
- **Cut sheets from the BOM:** issue by cut sheet, and consumption reconciliation.
- **Reconciliation:** ledger reconciliation and valuation.

All of these exist today. The work is making Level 1 possible, not building Level 3.

---

## 6. Trims

**Goal:** know what trims are in, give them to lines or jobs, and see what will run short.

### Level 1

| Task | Minimum | What the app does |
|---|---|---|
| Receive | Item (typed or picked), quantity. Optional: supplier, lot, cost | Makes the item if new and prints lot labels. **Exists** (`/trims/receive`). |
| Give out | Item, quantity, to whom: a line, a job or a person (typed) | Reduces stock and records where it went. **Missing on every screen.** |
| What's left | Nothing | Stock by item. **Exists** (`/trims`). |
| Count | Item and actual quantity | Adjusts, including items with no lot. Today the count only works on an existing lot. |

**What blocks it today:** the only way to issue is a requisition, and the screen only makes one from a job whose style has a BOM line matching the item by spelling (`Requisitions.tsx:28`, `trims/index.ts:152-162`). The API already accepts a typed requisition with no job (`trims/index.ts:163-168`). **The smallest useful change in this whole plan** is a "Give out" screen and tablet tile over that endpoint, as one step: pick the item, type the quantity, say where it goes, done. The tablet also needs a receive without a PO, which exists on the web only.

### Level 2 (add minimum and reorder levels, suppliers, a simple trim list per job)

- **Low stock:** minimum and reorder levels per item give a low-stock list and a reorder suggestion.
- **Trim list per job without a BOM:** a short typed list of items and quantities per garment on the job itself. Shortages work from it. This is the bridge for factories that will never maintain BOMs. The planner types "zip 1, main label 1, care label 1, buttons 6" once on the job.
- **Purchase orders:** approval becomes a rule (warn by default). Today it is always required (`purchasing/index.ts:292`). Receive against the PO.
- **Units:** "box of 100" bought and issued singly. There is no unit conversion today (units are free text), so this needs a pack size field on the item.

### Level 3 (add style BOMs)

- **Requirements from the BOM:** quantities exploded by size and colour, with wastage. This exists, but size breaks can only be set through the API, and BOM lines are free text, matched to items by spelling. It needs an item picker in the BOM editor (`StylePage.tsx:159`). It also uses the latest BOM whether approved or not (`requirements.ts:18`), so BOM approval should matter when its rule is set to require.
- **Automatic requisitions** when a cut sheet is issued. This exists (`cutting/index.ts:281`).
- **Reservation per job:** stock promised to one job is not counted for another. This does not exist, so two jobs can rely on the same box of zips. It needs an allocation table.
- **Kitting:** a trims kit per job is packed and signed out, and the job counts as "trims ready". The planning board uses this for "ready to sew".
- **Scanning:** lot labels scanned on issue. This exists.

---

## 7. Production

**Goal:** each line knows its target, records what it made each hour, and records why an hour was short.

### Level 1 (lines exist, a target per line)

| Task | Minimum | What the app does |
|---|---|---|
| Lines | A name for each line | That is all. |
| Today's target | Units an hour per line, typed once and kept until changed | The board shows green, amber and red against it. |
| Hourly count | Units each hour, on the board, the tablet or from paper | Totals, the day's progress and the dashboard. |
| Short hour | A reason from a short list (optional at this level) | Lost time by reason. |
| End of shift | Nothing required; rejects optional | Closes the day. |

The basic loop already works with the default shift times (`production-calc/src/shift.ts:194`) once lines exist. **What gets in the way:** the line list problem (D3 and D6), and a missing target giving blank efficiency instead of asking for one. The front door is also wrong: the menu leads to "Start your lines", a four-step flow built for time studies and skills.

**Change:** the daily page opens with one simple panel per line: who is in (a number, or names if operators exist), what it is making (an order or a garment, optional) and the target an hour. The target is pre-filled from the last day and shows where it came from. The four-step flow becomes the Level 3 view of the same page, in the LineBalanceLab pattern.

### Level 2 (add SMV per garment and crew per line)

- **Calculated target:** operators × 60 × efficiency ÷ SMV, shown with its working. One default efficiency everywhere (D5), set once in Settings.
- **Roll call:** only exceptions are marked, since everyone else counts as present on their home line (`ext.ts:231`).
- **Standard-minute efficiency:** earned against paid minutes, lost time by reason with "outside the line's control", and rejects.
- **A trap to remove:** if a roll call exists for the day but the line has no SMV on its run, earned minutes are 0 and the board headline switches to 0% (`calc.ts:45-48`, `Board.tsx:95`). Fall back to units against target until an SMV exists.

### Level 3 (add operation breakdowns, skills, bundles)

- **Line balance:** start with Simple, people per operation, which needs no names or skills. Then Advanced, named people and skills.
  - Today Simple mode saves nothing to the server. Wire its output to the day's target, so a factory that only knows "how many people on each operation" gets a balanced target without a skills matrix.
  - Treat a missing skill as standard pace, not zero (D7).
- **Factory allocation:** people moved between lines from skills and absence.
- **Bundles and scanning:** progress per job from scans instead of hourly counts.
- **Downtime and OEE:** a downtime timer and OEE.
- **Time study** with benchmark times. The automatic hourly target from a time study is the pace with one person on each operation (`api-server/src/robot/timeStudy.ts:40`). Label it so, because a line with two people on the slowest operation runs faster.

---

## 8. Planning and cutting

**Goal:** know which job runs on which line and when, whether it will be late, and what is cut.

### Level 1

| Task | Minimum | What the app does |
|---|---|---|
| Add a job | Customer, order number, quantity, delivery date | Status "Not started". A short default path: materials in, cut, sew, pack, dispatch. |
| Put it on a line | Drag or pick a line and a start day. Daily output typed, or taken from the line's usual output | A bar on the board. |
| Progress | Hourly counts against the job, or a tap on "Cut", "Sewn", "Packed" on Job flow | The bar fills. The card moves. |
| Will it be late? | Nothing | Bar end against delivery date, in plain words. |
| Cut | Job and quantity cut (by size optional) | Dates the cut step and moves the card. |

**What blocks it today:**
- **Default status:** "On-Line" for every new job (B6).
- **Default critical path:** the 20-step development path is applied to every job (D4). Templates only apply through a style's category, which jobs made on the order form never have (`cpSync.ts:149`).
- **Prediction:** wrong cause (B7), and line setup ignored (B8).
- **Line choice:** the order form's lines are never read by the board (`storage.ts:253`, `Plan.tsx:300`). The board never writes planned dates back to the order.
- **Cutting:** you cannot make a cut sheet without a style BOM with a fabric line (`cutting/index.ts:102`). Lays, start and finish require fabric issued to the sheet (`:154,194,211`). The readiness gate on leaving cutting (`controlPanel.ts:728`) blocks unless a checklist is complete or overridden.

**Changes:**
- **Two default paths.** "Production" (the five steps above) for jobs with no category, and "Development" (the full path) as a template chosen per customer or category. A factory that does its own development picks Development as its default once.
- **Line setup in planning:** the planning board and prediction read the line's crew and planning efficiency from line setup, and the bar's dates are written back to the order.
- **Simple cut:** a "Cut done" action on the job: quantity, sizes optional, fabric used optional. The cut sheet with lays and issued rolls stays as Level 3.
- **Readiness gate:** becomes a rule, warn by default.

### Level 2 (add SMV and crew, sizes, materials steps)

- **Bar length from minutes:** quantity × SMV ÷ (crew × shift minutes × efficiency), using the real shift calendar, including short Fridays. Today every working day counts as a full day (`planCalendar.ts:72-78`).
- **Load against capacity per week:** use the same SMV source as the board. Today the board uses the garment's SMV and the capacity view the style's (`robot/planning.ts:47`).
- **Material readiness:** "fabric received" and "trims received" as gates on the bar (warn).
- **Prediction from the line's pace** once a job is on the board.
- **Size breakdown** on jobs, with cut by size against ordered.

### Level 3 (add styles with BOMs, templates, readiness checklists)

- **Critical path templates** by category with owners and calendars, readiness checklists, outcomes and resubmissions.
- **Planning automation:** draft plan, push-back previews and history multipliers.
- **Cut sheets** with BOM snapshot, lays by roll, metres, recuts with reasons, and bundles.
- **"Ready to sew"** from fabric cut, the trims kit complete and PPS approved: one function, used by the board, Today and Job flow.
- **Prediction tracking:** the prediction log and accuracy report.

---

## 9. Making the level visible

A small page in Settings, "How you use the app", one row per module:

| Module | You are at | What you have | Next step and what it gives you |
|---|---|---|---|
| Production | Level 1 | 4 lines with targets | Add SMV for your 6 garments: targets worked out from crew, and efficiency in standard minutes |
| Fabric store | Level 2 | Bins, 18 fabrics with prices | Turn on "scan before issue": every issue checked against the roll |
| Trims | Level 1 | 42 items | Add minimum levels: a low-stock list each morning |
| Planning | Level 1 | 12 jobs on the board | Add crew to your lines: bars sized from minutes |

It is worked out from the data (counts of garments with SMV, lines with crew, items with minimums, rules on require), not stored. It replaces the "Load data" message ("everything that has to be loaded before the apps are useful"), which is exactly the message Jake and Sean's concern is about. Each "next step" links to the place where that data is entered.

The same idea, smaller, belongs on each module's home page: one line at the top such as "Add SMV for Golf shirt to see efficiency", shown only to managers.

---

## 10. The rest of the app, briefly

The same three levels, to apply when each module is next touched:

| Module | Level 1 | Level 2 | Level 3 |
|---|---|---|---|
| Quality | Rejects and reworks counted at end of shift | Defect reasons, DHU by line, inspections | AQL that blocks shipment, measurements, operator defects, cost of poor quality |
| Purchasing | A PO is a typed list sent to a supplier | Approval, receive against PO, lead times | POs raised from requirements, ASN, landed cost |
| Finished goods and despatch | Packed and shipped quantity per job | Cartons, delivery notes, proof of delivery | Scan-pack, ratio packs, ASN to the retailer |
| Maintenance | A breakdown logged with the line and minutes | Machine register, services due | Machine cost and life, downtime analysis |
| People | Operators by name | Roll call, skills matrix | Clock-file import, training, induction |
| Costing | Price per garment typed | Minute rate from cost lines | After-costing against actual |

---

## 11. Build order

| Phase | Work | Size | Result |
|---|---|---|---|
| 1 | Fix B1 to B9. Start a real factory with empty lists (D1 to D3). One default efficiency (D5). One line list (D6). Missing skill means standard (D7) | M | Nothing misleads a new factory |
| 2 | Level 1 paths: trims Give out (web and tablet), fabric receive with optional fields and learned lists, free issue on the store tablet, simple Cut done, short default critical path, status "Not started" | M | First day works in every priority module |
| 3 | Rules as warn or require in Business rules: signatures, scan on issue, PO approval, cutting readiness, BOM approval, over-issue and over-receipt limits, mixed shades | S | Factories graduate by changing a rule |
| 4 | Production daily page with the simple panel first. Simple balance saves a target. Prediction and planning read line setup. Plan writes back to the order | M | Production and planning connect at Level 2 |
| 5 | Trim list per job without a BOM, pack sizes, BOM item picker, reservation and kitting | L | Trims reach Level 3 properly |
| 6 | "How you use the app" page and the one-line hints. Menus by role | S | People can see where they are and what comes next |

Phases 1 and 2 are where Jake and Sean will see the difference. Phase 3 is what lets a factory move up without the app getting in its way. It is small because it mostly turns existing checks into settings.

## 12. Questions to settle with Jake and Sean

1. Are warn-by-default gates acceptable for a real client, or should some (signatures on receive, perhaps) always be required for audit?
2. Should the short "Production" path be the default for every new client, with "Development" chosen by those who do their own samples?
3. Is a typed trim list per job (Level 2) worth building for factories that will not keep BOMs, or should those factories stay at Level 1 for trims?
4. For the morning page: is "target per line, typed" enough as Level 1, or do supervisors expect the app to work out a target from day one?
5. Menus by role: which roles do the first clients actually have on the floor?

## Not checked

The research read the code; it did not run the app or test on hardware. These were not opened: the fabric store's Items, Adjustments, Warehouse transfers, Returns to vendor, Valuation and Reconciliation pages; production's Plan, Factory, Skills, Huddle and Dashboard in full; the older `om/pages/CuttingPlan.tsx`; `stock/ops.ts` transfers and `purchasing/asn.ts`. B9 (trims double count) was read in code and not tested. Argento was only checked for B1.
