# Antex requirements trace

Written 12 December 2026. Read-only check of the built app against everything Antex, the BMA team and the proposal asked for or implied. Nothing in the app was changed.

## How this was done, and how far to trust it

Sources read in full: `ANTEX_SYSTEM_SCOPE.md`, `SITE_VISIT_FINDINGS.md`, `ANTEX_SCOPING.md`, the text and speaker notes of all 24 slides of `Antex_production_system_proposal.pptx`, and the Granola notes for 19 November (app demo), 23 and 27 November (BMA internal and Antex discussion), 1 and 4 December (pricing and site-visit debriefs) and 11 December (the proposal call).

Not read: the full transcripts. Granola's plan does not allow transcript access, so the 11 December call and the site visit are covered only through the notes and through the repo documents written from the site-visit transcript. Where the notes are thin, this file says so. I also did not re-read `FUSION_OPERATIONS_RESEARCH.md`, `NARROW_FABRIC_RESEARCH.md`, `SITE_PHOTO_CATALOGUE.md`, `Antex_changed_slides.pptx` or the simulation seed.

App checks: I read the API code under `artifacts/api-server/src/ax` and the web code under `artifacts/fabric-wms/src/modules/ax`, called the GET endpoints on `127.0.0.1:8091/api/ax` and looked at the Orders and Planning pages on `127.0.0.1:5191`. I did not print a label, press a tablet button or test the hover card, so "Done" means the code and data are there and consistent with the claim, not that it was tried by hand on a device. The data in the running app is sample data.

Status words: **Done** (built and consistent with the ask), **Partial** (built in part, or built but not usable as promised yet), **Missing** (nothing found). "n/a" marks a commercial point the app does not need to implement.

## 1. Things to settle before the deck goes further

These are not build gaps, but they will cause arguments if left.

1. **Setup fee.** Slide 14 says R25,000. The 11 December notes, slide 15 and the maths in its speaker notes, and `CLAUDE.md` say R35,000.
2. **Extra users.** Slide 14 says "R1,000 a year each". The call notes say R1,000 per user per month. Antex needs 40 to 50 users. At R1,000 a month, 40 users cost R6,000 plus 25 times R1,000, which is R31,000 a month or R372,000 a year, three times what Fusion costs. At R1,000 a year it is R72,000 plus R25,000. The proposal needs one figure before Richard Williams reads it. This is the biggest commercial risk I found.
3. **Trial length.** Slide 14 and the call say three months free. The 23 November and 1 December notes say two or six months. The call notes also say no monthly fee while Antex is still on Fusion during the trial. Pick one sentence.
4. **Value of a point.** Slide 15 gives R188,000 a year. The speaker notes for slide 14 still say R570,000 and a 0.13% break-even. The first one matches the maths.
5. **Fusion renewal date.** The call notes say end of February. The earlier calls and the scoping say end of March or early April. The plan to run in parallel depends on which is right.
6. **Closing date.** The call notes say Antex closes Friday 19 December. The scoping documents say 18 December.
7. **Hardware line on slide 14.** It still reads "1 tablet per line supervisor, cutting, plus a spare", which is garment wording. Antex has 13 tablets and a CipherLab handheld.
8. **Slide 16 is empty** in the deck text I extracted (it may be a picture slide; worth a look).

## 2. Requirements by process stage

### 2.1 Order intake

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R01 | Orders keyed once, fast, from pre-filled product dropdowns, by the back office or by a department | Proposal call 11 Dec (order creation with product dropdowns); scope 4.2; slide 18 | Done | `/orders/new` (`OrderNew.tsx`), `POST /api/ax/orders`. Product search, lines in metres, each line routed to its department. The "under 2 minutes" target has not been timed with a real user. |
| R02 | Repeat the last order for a customer; usual products per customer | Scope 4.2; slide 18 | Done | `GET /orders/last`, repeat button in `OrderNew.tsx`. |
| R03 | Paste lines from an email or Excel to draft an order | Slide 18; scope 4.2 | Done | `POST /orders/parse`, paste panel in `OrderNew.tsx`. A person confirms the draft. |
| R04 | One place for the four or five order mailboxes, so orders are not missed | Proposal call 11 Dec (Wian to investigate order ingestion); site visit (orders by email and WhatsApp) | Partial | `/inbox` and `POST /inbox/ingest` (key in `AX_INBOX_KEY`) are built. Nothing reads a mailbox. Needs: Antex's mail system, consent, and an Outlook rule or Power Automate flow set up and tested on the real mailboxes. WhatsApp has no route at all (paste only). Effort M. |
| R05 | Back office changes a quantity or date and the floor sees it | Pain point (slide 2 notes: quantity change is re-keyed); call 11 Dec | Done | `PUT /orders/lines/:id` and `PUT /orders/:id`. A job not started follows the new metres; a started job keeps its metres and the change is written to history. Worth a check that linked prep jobs also follow. |
| R06 | Departments key their own orders, back office sees everything | Site visit (supervisors enter their own); slide 17 | Partial | Roles `planner` and `supervisor` hold `ax.edit`; `assertDept` and the `ax_user_scope` table scope them. In the running build everyone is an administrator (`DEMO_MODE`), so the scoping has not been exercised. See R70. |
| R07 | Customer's own product codes remembered on an order | Scoping requirement 4 | Missing | No customer-code field found in the `ax` API or web code. Add a customer product code table and match on it in order entry and paste. Effort S to M. |
| R08 | Make-to-stock orders ("STOCK 31") | Scope 4.2 | Done | `stockOrder` flag in `POST /orders`, status `stock` on packed units. |
| R09 | Order numbering that follows Antex's order, line, split suffixes (-1-1, -2-1) | Scope 4.2; open question 6 | Partial | Orders are `ORD-nnnnn` with line numbers. The meaning of Antex's suffixes is still an open question from the site visit. Ask on site, then mirror. Effort S. |
| R10 | Delivery date quote from run history, stock and machine availability | 27 Nov call (Antex "non-negotiable" list); scoping item 16 | Partial | `GET /plan/quote` returns only minutes on one head (sample call returned 1,961 minutes for 10,000 m). The order form shows machine time and earliest finish per line. It does not net finished stock or check material. Effort M, and it needs several weeks of measured run speeds first. |

### 2.2 Planning

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R11 | Machine Gantt per department replacing the whiteboards, with current job, next job, done | Site visit (whiteboards, red arrow); slides 4, 19, 20 | Done | `/planning`. Screenshot showed the Gantt with colour legend, department buttons, rows per machine. |
| R12 | Colours for on track, at risk, late, draft; hover card with predicted finish and reason | Call 11 Dec (colour-coded risk); slide 19 | Done | Legend visible on screen; `GET /plan/board`. I did not test the hover card itself. |
| R13 | Draft plan that supervisors approve or override | Call 11 Dec; slide 4 | Done | `POST /plan/draft`, `/approve`, `/discard`. Earliest due date first, same product grouped, splits over up to four machines. |
| R14 | Each department plans only its own machines and orders | Slide 20; scope 5.3 | Partial | Department buttons filter the board; `assertDept` guards line edits. Real restriction by login is untested (R70). Effort S once sign-in is live. |
| R15 | Measured run speed replaces the stopwatch | Pain point (stopwatch set-up); site visit | Partial | The tablet set-up records the stopwatch time for the first 10 m and the sample weight (`POST /floor/jobs/:id/setup`); measured speeds replace defaults after three runs (`/reports/rates`). The stopwatch is still used for the first run of each product, but it is now captured. Defaults per department are estimates until Antex confirms. |
| R16 | Planned availability uses the measured figure, not 100% | Slide 4 | Done | `engine.ts` lays jobs using plan efficiency and the working calendar; measured availability feeds the prediction. |
| R17 | Heads and lanes: one machine runs several tapes, planned and stopped per lane | Site visit item 7; scope 4.1, 5.2 | Done | `lanes` switch per department, `lane` and `heads` on jobs and runs, `/reports/heads`. Which looms and braiders stop per head is still to confirm on site. |
| R18 | Several order lines in one machine set-up (several colours of one tape) | Site visit item 8 | Missing | Each order line makes its own job; several jobs can share a machine on different lanes, but there is no single set-up carrying several lines. Add a "run" that groups lines with one set-up sheet and one start. Effort M to L. |
| R19 | Supervisor assigns machines to operators for the shift | Slide 7 and notes | Missing | "My machines" on the tablet is built from the machines the operator is running now (`GET /floor/operator/:clock`). There is no shift assignment. Effort M. |
| R20 | Prep work (warping, winding) planned ahead of the machine job | Call 11 Dec (prepping not tracked); scope 4.3 | Done | Prep jobs per route step; a main job cannot start before its prep jobs finish (`engine.ts`). Beam yield (20,000 m) and prep minutes (120) are marked as estimates. |
| R21 | Beams tracked as items | Call 11 Dec (warping and beam winding not tracked); scope 6 | Partial | Beam tying and beam run-out exist as route steps and stop reasons. No beam stock item or beam identity was found. Add only if Antex wants beam-level traceability. Effort M. |
| R22 | Changeover time shown as lost capacity | Scope 4.3 | Done | `changeoverMin` per department, used in planning; "Changeover" appears as a stop reason in the Pareto. |

### 2.3 Set-up

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R23 | One job card and set-up sheet per job, from product parameters, per department | Site visit item 1; slide 5 | Done | `/planning/job/:id` and print route; set-up fields per department in `defaults.ts` (needles, ends, weft, pick, beams, gears, bobbins, colour codes). |
| R24 | Bottom half captured on the tablet: who set up, times, checked by, speeds, sign-off | Slide 5 and notes | Done | `POST /floor/jobs/:id/setup`; sign-off fields in `defaults.ts`. |
| R25 | Timed checklists pop up on the tablet (quality at 9, 12 and 3; stretch four times a day) | Scope 4.5 | Partial | `GET /floor/checklists/due` and entries exist. The sample call returned nothing due, so I could not see the pop-up behave. Test with a real checklist at the right hour. |

### 2.4 Running (tablet)

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R26 | Operator signs in with clock number and a PIN | Site visit; slide 6 | Done | `POST /floor/login`, `/pin`. The PIN names the worker, it is not account security (stated in the docs). |
| R27 | Shared tablets, several machines per operator, two operators on one tablet | Call 11 Dec; slide 7 notes | Done | Tablet home shows "My machines" and "Switch operator"; 10-minute inactivity sign-out. |
| R28 | Start and stop jobs, with the next start ending the previous one on the same heads | Site visit; scope 4.5 | Done | `POST /floor/jobs/:id/start` ends a clashing run on overlapping heads. |
| R29 | Stop reasons from Antex's own list, one tap, timed | Call 11 Dec; slide 8 | Done | `POST /floor/machines/:code/stop`, `/stops/:id/resume`. 10 general reasons plus department ones, seeded from Fusion. |
| R30 | A whole machine stops together, or one head stops while others run | Slide 8 | Done | Stop scope `machine` or `head` in `floor.ts`. |
| R31 | Metres booked per head, hourly | Slide 6, 8 | Done | `POST /floor/jobs/:id/output`. There is no hourly prompt; it relies on the operator. |
| R32 | Guard against "start late, stop early" | Scoping pain point 5 | Partial | The implied-end pattern exists. I found no check that asks why when a job ran well over its expected time, which the scope promised. Effort S. |
| R33 | Tablet in English, Afrikaans, Zulu and Sesotho | Call 11 Dec | Partial | `floor/tabletText.ts` has all four. The file itself says no speaker has checked any of the Zulu, Sesotho or Afrikaans. Get a first-language check. Effort S, external. |
| R34 | Scan the QR on the machine to open its screen | Slide 7 | Partial | The tablet has a "scan or type the machine code" field (keyboard-wedge scanner works). There is no printed machine label with a QR code. See R59. |
| R35 | Screens reshaped for the Zebra handheld (two big buttons across, scan first) | Slide 24 | Missing | Tablet layouts only. Antex's handheld model, screen and browser are still unconfirmed. Effort M after the device is known. |
| R36 | Tablet keeps working when Wi-Fi drops | Not promised; Fusion has no offline mode either; `ANTEX_APP.md` lists it as a known gap | Missing | A failed save keeps the values on screen but does not queue. With 13 tablets and Wi-Fi gaps at the back packing area, this is a likely go-live complaint. Effort M to L. |

### 2.5 Stops, rejects and waste

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R37 | Lost time ranked by reason and costed at the minute rate | Slide 12; call 11 Dec (lost-time Pareto) | Done | `GET /reports/lost-time` (Pareto, by machine, by department, cost at R3.342 a minute). |
| R38 | Rejects captured at the machine and at packing, in kg, with a reason | Site visit item 6; slide 21 | Done | `POST /floor/rejects` (stage field), packing rejects converted to metres with piece weight. |
| R39 | Reject reasons chosen from a list by department | Site visit item 6 ("by department") | Partial | 14 reject reasons and 6 waste categories exist, all marked for every department. Antex's reasons (wavey, double yarn, missing rubber and so on) are there. Add department tagging so a braider is not shown knitting faults. Effort S. |
| R40 | Machine reject versus set-up reject split | Slide 12 and 21 notes | Done | `stage` is carried in `ax_rejects` and the report returns `byStage`. |
| R41 | Reject report in kg by department, machine, reason, with reject % on knitted elastic against 0.5% | Site visit item 11; slide 13 | Done | `GET /reports/rejects` returns byDept (with pct and the 0.5% target for knitting), byReason, byMachine. |
| R42 | Weekly cap of 10 kg per machine | Slide 13 | Partial | The cap is applied per department over seven days, not per machine. Change the weekly query to group by machine. Effort S. |
| R43 | Yarn waste in kg by department and category (beam row, weft, warping, bobbins, cords) | Site visit item 11; slide 13 | Partial | Waste is captured (`POST /floor/waste`, `ax_waste`). No report reads it, so the weekly yarn waste sheet is not replaced. Add a report tab. Effort S. |
| R44 | Rejects and waste replace the weekly sheet Spare types by hand, errors included | Call 11 Dec (current state) | Partial | Rejects yes (R41). Yarn waste not (R43). Rework is deliberately left out until Antex says how it is handled. |

### 2.6 Packing and labels

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R45 | Target weight from piece weight, tare and metres; tolerance check | 27 Nov call (non-negotiable); scope 4.6; slide 9 | Done | `POST /packing/calc`, `/packing/units`; default tolerance 1.5%; out of range asks the packer to reweigh or confirm. |
| R46 | Count mode: type the gross weight, the system gives metres | Scope 4.6 item 7 | Done | `metresFromGross` in `packing.ts`. |
| R47 | Unique barcode per spool, roll and box | Site visit item 3 (the worst Fusion fault) | Done | Label numbers `AX-nnnnnn` from a document counter; Code 128. |
| R48 | Metres per label set on the day, with a default per packaging type | Site visit item 4 | Done | Packaging table with default metres; packer edits per run. |
| R49 | Tare weights per packaging type, admin only, as a dropdown | Site visit item 2 | Partial | Packaging master exists (spool 45 g, roll 25 g, box 150 g and so on). Values are placeholders marked "est." until Antex weighs them. |
| R50 | Several small units into one big box, box label with its children | Site visit item 5; slide 9 | Done | `POST /packing/box`; label lists the pieces and total metres. |
| R51 | Label carries product, metres, gross, net, order, machine, packer, date | Site visit; slide 9 | Done | `labels.ts` (`oneLabel`). Customer is also printed. |
| R52 | Label also carries box number of total, piece weight, tare, QR code and the Antex logo | Slide 9 ("Added" list) | Missing | `labels.ts` prints none of these. Customer, order and machine are on it. Add the five items to the 100 x 150 and 100 x 50 layouts. Effort S. |
| R53 | Default 100 x 50 mm with other sizes, and a confirmation of sticker size per device | Argento carry-over; `ANTEX_APP.md` | Done | `LABEL_SIZES`, `labelSizeConfirmed` in `labels.ts`. |
| R54 | A piece-weight label per production run that packers scan (the Dynatrim way) | 27 Nov call (non-negotiable); scope 2 | Missing | Piece weight is stored per line and per set-up, but there is no printed run label to scan at packing. Packers pick the line from a list instead. Add a run label with piece weight and machine, and a scan field on the packing screen. Effort M. |
| R55 | Labels for received yarn, finished stock and dispatch | Call 11 Dec ("detailed labels for received inventory, stock and dispatch") | Partial | Lot label with barcode for raw material (`materials/label.ts`) and the unit label for finished stock exist. There is no dispatch or truck-load label. Effort S. |
| R56 | Machine label for a spool or beam with the same logo and barcode | Slide 9; slide 7 | Missing | Nothing found. Needed for R34 as well. Effort S to M. |
| R57 | Printing that works from the tablets and on the Zebra ZD230 (Fusion's three-month failure) | 19 Nov and 27 Nov calls; site visit open item | Missing | Printing is the browser print dialog only; no ZPL, no relay, and the printer has not been tried. Plan is printing from a PC at each packing area. Do the printer test first thing on site; if the ZD230 stays off the network, add a print helper. Effort S on site, M if a helper is needed. |

### 2.7 Stock

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R58 | Raw materials (yarn, spandex, rubber, thread) in kg by lot and location; receive, issue, return, count | 19 Nov call; call 11 Dec; scope 4.7 | Done | `/materials` routes: `receive`, `issue`, `return`, `count`; 700 materials loaded. |
| R59 | Allocation per order and issue suggestion from metres, grams per metre and allowance | Pain point (yarn allocation in Excel); slide 22 | Done | `/materials/capacity`, `/materials/job/:id`, 5% allowance setting. Needs a bill of materials per product: `/materials/shortages` says only products with a BOM can be checked, and the sample call listed one product as unchecked. See R62. |
| R60 | Low-stock flags and min/max levels on raw material | Call 11 Dec; 27 Nov call (lean maximums) | Done | Reorder and maximum fields in `Materials.tsx`; "Low" and "Short for the plan" counters. |
| R61 | Days of cover on yarn | Slide 11 | Missing | No cover figure in `materials.ts` or `Materials.tsx`. Divide kg on hand by the recent daily use. Effort S. |
| R62 | Yarn needed per order (bill of materials per product) | Scoping item 17; call 11 Dec ("overproduction reports confirmed feasible") | Partial | BOM tables and editing exist (`PUT /products/:code/bom`), but real products carry none yet. Antex or BMA must load yarn recipes per product. Effort M (mostly data). |
| R63 | Overproduction report | Call 11 Dec | Done | `GET /reports/overproduction` (ordered, made, packed, over %). |
| R64 | Finished stock by customer, product and location; scan a label; slow-moving flag | Call 11 Dec; slide 11 | Done | `/stock`, `GET /finished/summary`, `/units/scan/:label`. |
| R65 | Minimum and maximum on made-to-stock products | 27 Nov call | Done | `minStockM`, `maxStockM` on the product master, shown in the stock "Level" column. |
| R66 | Finished stock count (stocktake) by scanning labels | Scope 6.1 table | Missing | Only raw materials have `count`. Add a scan-based count by location. Effort M. |
| R67 | Two-level products (tipped laces from braided cord, decor from components) | Scope 3 point 2, 5.5 | Missing | No parent and child product link; the scope accepted treating the cord as a separate order for the first release. Effort M (3 to 4 days per the scope). |
| R68 | Valuation of finished goods | Slide 11 notes (basis still to agree) | Partial | Value uses `pricePerM` on the product, so it appears only where a price was supplied. Agree selling price or cost, then load prices. |

### 2.8 Dispatch

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R69 | Scan boxes onto a delivery, print delivery note and packing list, stock falls | Slide 23; 27 Nov call (Dynatrim picking list) | Done | `POST /dispatch`, `/dispatch` page, `printDeliveryNote`, `printPackingList`. A box takes its children with it. |
| R70 | Dispatch against an order, showing what is still to load before the truck leaves | Slide 23 ("a short or wrong box shows before the truck leaves") | Missing | `POST /dispatch` takes scanned labels only and one customer at a time. The page does not compare against an order. Add an order picker with a still-to-load list. Effort M. |
| R71 | Invoicing and the DSV manifest stay outside the system | Site visit; scope 9 | n/a | Out of scope by agreement. |
| R72 | Dispatch pick tie-in with Sage stock | 27 Nov call (Sage stock sync is the priority future link, "leave a door") | Missing | No export beyond table CSVs. Deferred in the scope; keep as a later item. Effort S to M. |

### 2.9 Reporting and dashboards

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R73 | An MD view: open and late orders, machines running, uptime, lost time in rand, rejects, stock health, needs attention | Call 11 Dec; 19 Nov (remote oversight) | Done | `/` and `GET /home`. |
| R74 | Uptime by machine and department against 85% | Slide 12, 13 | Done | `GET /reports/uptime`. |
| R75 | Packed metres per packer per day | Site visit item 11; slide 13 | Done | `GET /reports/output` returns packers by day. |
| R76 | Packed metres against capacity ("metres at 100%") | Site visit item 11; slide 13 | Missing | No capacity figure in the output report, and the meaning of "metres at 100%" is still an open question. Define it with Antex, then add a capacity line. Effort M. |
| R77 | Per-order step tracker showing where each order is and where it is late | Slide 10 | Partial | `/orders` shows one stage and one risk per order and department progress percentages. There is no row of steps (warping, set-up, machine, packing, dispatch) with a red step. Effort M. |
| R78 | Dashboards for finished goods by customer, per-order analysis, lost-time Pareto | Call 11 Dec | Partial | Customer summary and Pareto exist; per-order detail exists in `OrderDetail`. No cross-order analysis view. Effort M. |
| R79 | Value of one efficiency point, with the proposal's maths | Slides 15 and notes | Done | `GET /reports/value`: R3.342 a minute, R187,735 a point. |
| R80 | Reports can be exported | Data ownership | Done | `GET /admin/export/:table.csv`, `/admin/export-all.json`. |

### 2.10 TV screens

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R81 | Factory TV with live tiles linked to tablet input | Call 11 Dec (endorsed) | Done | `/tv` and `/tv/:dept`, `GET /reports/tv`, green, amber and red tiles per machine with KPIs, refreshed by polling. Needs a physical test on a real TV and a screen that stays awake. |

### 2.11 Admin, users, hosting and data

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R82 | A login for every user: 40 now, up to 50 | Call 11 Dec; site visit item 12 (one Fusion seat) | Partial | No seat limit in the code and 43 people are loaded. In production the web app needs Clerk keys and `DEMO_MODE=0` (not done); roles beyond the Argento set may need adding. Effort S to M. |
| R83 | The system is live and reachable (dev site link over the holiday, sign before year end) | Call 11 Dec (Richard open to dev site links) | Missing | `ANTEX_APP.md` states nothing is deployed. Create the host, database and keys, set the label size, confirm estimates. Effort S. |
| R84 | Antex owns its data, with automatic local backups | Call 11 Dec | Partial | Full export exists. The "automatic" backup is a browser download to one administrator's Downloads folder on the first visit each Friday (`backup.tsx`). Nothing is scheduled on the server and there is no restore screen. Add a scheduled server-side dump and an off-site copy. Effort M. |
| R85 | Masters from Fusion: products, machines, customers, workers, checklists, routes | Site visit; scope section 1 | Done | 2,554 products (3,254 minus 700 raw materials), 700 raw materials, 453 customers, 43 workers; nine routes. Machine list shows 110 in the app against about 130 in the Fusion export; check the difference. |
| R86 | Clean-up of duplicate machines and old versus new product codes | Scope 5.7; site visit (E436 versus SM436) | Partial | `scripts/antex/build-data.cjs` builds the load; the master code format is still an open question. Confirm which codes are live with Antex. Effort S to M. |
| R87 | Department-scoped permissions and Antex wording | Scope section 6 | Partial | `ax.*` permissions and `ax_user_scope` exist; navigation shows only Masters conditionally. Test with real logins. |
| R88 | A basic and an advanced mode so new users see the short way first | Built ahead of the ask | Done | `mode.tsx`. |

### 2.12 Commercial and hardware terms that touch the product

| ID | Requirement | Source | Status | Evidence and what to build |
|---|---|---|---|---|
| R89 | R35,000 setup (or R25,000, see section 1), R6,000 a month for up to 15 users, extra users at R1,000 | Call 11 Dec; slide 14 | n/a | The app has no billing. The 40 to 50 user need means the user line must be fixed in the proposal. |
| R90 | Three-month free trial, no monthly fee while Antex is still on Fusion | Call 11 Dec | n/a | Commercial only. |
| R91 | Extra features at R800 an hour, delivered within 30 days | Call 11 Dec | n/a | Commercial only; the gap list below is the first backlog. |
| R92 | BMA keeps the software, Antex keeps its data | Call 11 Dec | Partial | See R84 for the backup half. |
| R93 | Wi-Fi across the factory and in the back packing area; a printer that stays on the network; PCs at packing | Site visit; scope 5.8 | Missing | Hardware and network, on Antex. The packing area has no Wi-Fi and the ZD230 drops off the network; neither is fixed. Needs a site visit. |
| R94 | One packing PC with a Zebra ZD230 in each packing area (a second printer at the back) | Site visit findings 1 | Missing | Not confirmed or tested. |

## 3. Pain points from the site visit, and whether each is solved

| Pain point | Where it came from | Solved? | Why |
|---|---|---|---|
| Label problems: same barcode on many labels, fixed standard quantity, missing information from the old Dynatrim label | Site visit; 19 and 27 Nov calls | Mostly | Unique numbers, metres per unit set on the day, gross and net, order, machine and packer are on the label (R45 to R51). Still missing: piece weight, tare, QR, box number of total (R52), the scannable run label (R54) and a proven printer (R57). |
| Printing fails from tablets, works from PC | 19 and 27 Nov calls | Not yet | Browser printing from a PC is the plan; untested on the ZD230 (R57). |
| Order entry takes 30 minutes, one login, bursts of 10 orders an hour | Site visit; call 11 Dec | Yes, on paper | Quick entry, repeat last, paste, inbox, more logins (R01 to R04, R82). Needs a timed trial. |
| Order changes by back office must be re-keyed and do not reach the floor | Slide 2 notes | Yes | R05. |
| Orders arriving at four or five addresses and being missed | Call 11 Dec | Partly | Inbox and ingest are built; the mailboxes are not connected (R04). |
| Stopwatch set-up for the first 10 metres | Call 11 Dec | Partly | Still timed by hand, but typed into the tablet and used for planning (R15). |
| Paper set-up sheet; manual changeover forms | Site visit; 27 Nov call | Yes | R23, R24. |
| Planning on whiteboards and a calculator, dates by hand | Site visit | Yes | Gantt, draft plan, per-department boards (R11 to R14). Dates are only as good as the run speeds, which are defaults until three runs exist. |
| Fusion planning left at a 15-day lead time | Call 11 Dec | Yes | Predicted finish from run speed and the working calendar. |
| Prep (warping, winding, beams) not tracked | Call 11 Dec | Mostly | Prep jobs exist and gate the main job (R20); beams are not items (R21). |
| Manual reject and waste reports, with admitted errors | Call 11 Dec | Partly | Rejects replaced (R41). Yarn waste captured but not reported (R43). |
| Weekly KPI sheets typed by hand (uptime, rejects, waste, packed metres, capacity) | Site visit item 11 | Mostly | Four of six reports exist; yarn waste report and capacity are missing (R43, R76). |
| Yarn allocation in one person's Excel sheet | Call 11 Dec; site visit | Mostly | Stock, allocation and issue are built (R58, R59). Yarn recipes per product are not loaded yet (R62). |
| "Nobody knows what is in finished stock" | Scope section 2 | Yes | Unit labels and stock by customer and location (R64). No scan-based count yet (R66). |
| Only one back-office licence, shared tablet logins, wrong per-person data | 19 Nov call; site visit | Yes in design | Clock number and PIN per worker, no seat cost (R26, R27). Production sign-in not switched on (R82, R83). |
| Start late, stop early | 27 Nov call | Partly | R32. |
| Support is overseas | 19 and 27 Nov calls | Commercial | Covered by the subscription and R800 an hour (R91); no product work. |
| Fusion dashboard empty, no analytics | 1 Dec debrief | Yes | R37, R73 to R79. |
| Meter counters out of calibration; weight is the trusted measure | 19 Nov call | Yes | Packing is weight-based (R45). Output booked at the machine is manual, cross-checked by packing. |
| Tipping depends on one person | 19 Nov call | Not addressed | Out of scope; two-level products are also missing (R67). |
| Operators wary of being tracked | Scope 5.9 | Design choice | Machine-first tiles, reasons not blame. Needs training time on site. |

## 4. Promised follow-ups and open items

| ID | Follow-up | Owner and source | Status |
|---|---|---|---|
| R95 | Send the proposal deck to Richard Williams with the appendix | Wian, call 11 Dec | Not visible from here; settle the section 1 numbers first. |
| R96 | Investigate order ingestion from email | Wian, call 11 Dec | Partial (R04). |
| R97 | Revise the proposal for 40 to 50 users | BMA, call 11 Dec | Open (section 1, item 2). |
| R98 | Sign before year end and pencil in January dates | Both, call 11 Dec | Open. |
| R99 | BMA dev site link or updates over the closure | Wian, call 11 Dec | Blocked until the app is hosted (R83). |
| R100 | On-site time during operations to finish module details | BMA, call 11 Dec | Open: printer test, tare weights, loom heads, beam yield, run speeds, handheld model. |
| R101 | Export of the 10 to 12 Fusion flows | Antex, site visit | Replaced by the nine routes built from the Fusion product data; sign-off on the routes still needed. |
| R102 | Which scanners and printers Antex owns; whether the Zebra drops off the network | Site visit open items | Open (R57, R93). |
| R103 | Real minutes per shift and night shift times; master product code format; "metres at 100%" | Site visit open items | Open (R76, R86). |
| R104 | Native-speaker check of Zulu, Sesotho and Afrikaans | `tabletText.ts` | Open (R33). |
| R105 | Fusion parallel run and switch-off before renewal | Scope; call 11 Dec | Date conflict (section 1, item 5). |

## 5. Top 20 gaps, in priority order

Effort: S is one to two days, M is three to five, L is six or more. Order is by what would hurt most at go-live, then by how cheap the fix is.

| # | Gap | Requirement ids | Effort |
|---|---|---|---|
| 1 | Host the app with real sign-in and department scoping; leave sample data out | R82, R83, R87, R14, R06 | S to M |
| 2 | Prove label printing on the ZD230 from the packing PC, and from a tablet; decide on a print helper if it fails | R57, R93, R94 | S on site, M if a helper is needed |
| 3 | Fix the proposal numbers: setup fee, extra-user pricing (R31,000 a month trap), trial length, renewal date | Section 1 | S |
| 4 | Finish the label content promised on slide 9: QR, box number of total, piece weight, tare, logo | R52 | S |
| 5 | Dispatch against an order with a still-to-load list | R70 | M |
| 6 | Tablet offline queue for failed saves | R36 | M to L |
| 7 | Yarn recipes loaded per product so requirement and waste figures work | R62, R59 | M (mostly data) |
| 8 | Yarn waste report by department and category | R43, R44 | S |
| 9 | Machine QR labels and scan-to-open | R56, R34 | S to M |
| 10 | Scannable piece-weight run label at packing | R54 | M |
| 11 | Supervisor assigns machines to operators per shift | R19 | M |
| 12 | Scheduled server backup with off-site copy and a restore path | R84, R92 | M |
| 13 | Packed metres against capacity report, after defining "metres at 100%" | R76 | M |
| 14 | Reject reasons tagged by department; weekly cap per machine | R39, R42 | S |
| 15 | Mailbox connection for the four or five order addresses | R04, R96 | M |
| 16 | Per-order step tracker with red late step | R77 | M |
| 17 | Several order lines in one set-up | R18 | M to L |
| 18 | Customer's own product codes | R07 | S to M |
| 19 | Finished-stock count by scanning, and days of cover on yarn | R66, R61 | M and S |
| 20 | Native-speaker check of the tablet translations | R33, R104 | S (external) |

Next in line if time allows: delivery-date quote that nets stock (R10), two-level products (R67), handheld layouts (R35), "ask why" on over-long jobs (R32), Sage stock export (R72), beam items (R21).
