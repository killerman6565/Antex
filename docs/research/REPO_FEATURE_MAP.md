# Feature map across the BMA, Argento and Antex code

Written 12 December 2026. Read-only research: no code in any repo was changed. Purpose: decide what Antex (narrow fabric: elastic, braided cord, woven tape) should take from the BMA and Argento systems, and what it should leave.

## 1. How to read this

**Repos**

| Short name | Repo | What it is |
| :--- | :--- | :--- |
| BMA | `C:\Users\WianKellerman\code\BMA-Demo-MMS` (branch `sync-erp`, head 5eae85d) | The broadest build: 19 modules, garment ERP. The best developed version of almost everything below. |
| ARG | `C:\Users\WianKellerman\code\Argento_MMS` | Live client system. Older BMA code (10 November) plus the client's own rounds: fabric store, line balance, customer window, audit read-back. Read only, no data copied here. |
| AX | `C:\Users\WianKellerman\code\Antex` | The Antex app. Started as a copy of BMA at 5eae85d. |

**Paths.** `FE` means `artifacts/fabric-wms/src`. `API` means `artifacts/api-server/src`. `LIB` means `lib/production-calc/src`. Unless a row says ARG, the path is in BMA. **Important for porting:** the Antex repo still holds a full copy of every BMA file at the same path. The garment modules are in the tree but not mounted (`modules/ax/AxApp.tsx` is the only product shell). So "port" for most rows means wiring an existing module into the Antex shell and re-pointing it from sewing lines to `ax_machines`, not copying files between repos.

**Relevance to Antex:** `yes` (use nearly as is), `adapt` (idea is right, the unit or data model changes), `no` (garment only or already covered).

**How this was made, and how far to trust it.** I started from the feature catalogue in `Argento_MMS/docs/feature-catalogue/FEATURE_CATALOGUE.md` (written 21 November, 193 features) and the BMA docs (BUILD_LOG, LEVELS_PLAN, DEPARTMENTS_AND_TABLETS, NEXT_ROUND, IMPROVEMENT_PLAN). I then checked the code trees: page lists per module, API route lists for maintenance, quality, workforce, purchasing, calls, improve, safety, backup, mgmt and portal, and which shared components the Antex shell uses. File names and endpoints below were read from those trees. I did not run any app. Descriptions of behaviour come from the catalogue and code comments, so treat them as "documented", not "tested". The catalogue pre-dates the last three weeks of BMA work, so a few details may have moved.

## 2. What Antex already has (so the gaps are honest)

Source: `docs/ANTEX_APP.md` and the `ax` code. Today, Orders, Order inbox, Planning (Gantt, draft plan, job card, set-up sheet, quote), Tablet (clock number and PIN, four languages, several machines per operator, stops with timer, rejects, waste, start-of-shift and timed checklists), Packing and labels, Finished stock, Dispatch, Raw materials (lots in kg, receive, issue, return, count, shortages), Reports (uptime, lost time in rand, rejects, overproduction, output, heads, run rates), TV floor screens, Masters (13 lists), sample data, CSV and JSON export, a weekly browser-download backup, a Basic and Advanced switch (section 4), and department scoping for users (`ax_user_scope`).

What the Antex shell does **not** use, although the code is sitting in the repo: Ctrl K page finder, help buttons, glossary, field tips, calls bell, offline queue, error and install banners from the old shell, audit log read-back, maintenance, quality, purchasing, people, portal, management health check, report grid with saved views. The grep for `HelpButton`, `CommandPalette`, `CallsBell`, `FieldTip`, `offlineQueue` and `glossary` in `modules/ax` returns nothing.

## 3. Feature inventory by capability

### 3.1 Quality and inspection

| Feature | Where | What it does | In which repo, which is better | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Non-conformance register with corrective action (NCR and CAPA) | `FE/modules/om/components/qms/NcRegister.tsx`, `API/om/qms.ts` (ARG has the same under `API/om/`) | A failed check, reject or audit becomes a logged non-conformance with source, five whys and a verified fix. | Both. BMA wider (receiving and supplier loop feed it). ARG wording matches one client's QMS workbook. | **adapt**. Sources become machine rejects, yarn lot failures and customer complaints. Drop the garment form names. |
| Quality dashboard with "start an A3" on each graph | `FE/modules/om/pages/QualityDashboard.tsx`, `FE/components/StartA3.tsx` | Rejects, reworks and coded defects, each graph can open an A3 problem sheet with the numbers in. | Both. | **adapt**. Reject kg by department and reason is already a weekly Antex paper report. |
| Weekly quality meeting pack and daily quality log | `FE/modules/om/pages/QualityMeeting.tsx` | Month and week figures, reject log, open actions, audit findings. | Both. | **adapt**. Fits the Antex weekly reject chart (target 0.5% on knitted elastic). |
| Cost of poor quality in rand | `FE/modules/om/components/qms/CostOfPoorQuality.tsx` | Scrapped and rejected units at price plus a hidden-cost multiplier. | Both. | **adapt**. Use rejected kg and metres at cost per metre. Needs product prices. |
| AQL sampling that can block a shipment | `LIB/aql.ts`, `API/quality/index.ts` (`/aql/plan`, `/aql`, `/aql/status`), `FE/modules/quality/pages/AqlAudits.tsx` | Lot size gives sample size and accept number. A failed audit blocks despatch until a later pass. | BMA only. | **yes**. Final inspection on a packed lot before dispatch. The maths is unit-agnostic. |
| Defects by name, Pareto and DHU | `API/quality/index.ts` (`/defect-names`, `/reports/pareto`, `/reports/dhu`, `/reports/reject-rate`), `FE/modules/quality/pages/BundleDefects.tsx`, `Insights.tsx` | Defect logged with reason and severity, Pareto and rate reports. | BMA. | **adapt**. DHU (defects per hundred units) becomes defects per 1,000 m. Bundle link goes; a machine and a box label link replaces it. Antex already logs rejects by reason at the tablet. |
| Measurements against spec with tolerance | `FE/modules/quality/pages/Measurements.tsx`, `API/quality/index.ts` (`/measurements`) | Readings against target and tolerance, out-of-tolerance flagged, prints a sheet. | BMA. | **adapt**. Textile equivalents: tape width, weight in g/m, stretch percentage, thickness. The set-up parameters on `ax_products` already hold the targets. |
| Receiving inspection and supplier quality loop | `API/quality/loop.ts`, `FE/components/ReceivingCheck.tsx`, `FE/modules/quality/pages/Receiving.tsx`, `Suppliers.tsx` | Count against delivery note, four-point inspection, weighted supplier score. A failed check opens a supplier NC and a call to the buyer. | BMA. | **adapt**. Yarn: count of cones or beams, kg against delivery note, lot and shade check, moisture or denier if they test. |
| In-line traffic light per line | `API/quality/loop.ts` (`/inline`), `FE/modules/quality/pages/Inline.tsx` | Red, amber or green from defect rate. | BMA. | **adapt**. Per machine from reject rate. |
| First-off and seal-sample approvals, internal audit sheets | `FE/modules/om/components/qms/*`, `FE/lib/qualityForms.ts` | Pass or fail forms where the result is computed from the numbers. | Both. | **adapt**. "First-off" maps to the first 10 metres after a set-up, which Antex wants to measure, not stopwatch. Strong fit. |
| Quality tablet and examining station | `FE/modules/kiosk/tablet/QualityTablet.tsx`, `QualityChecks.tsx`, `QualityFlows.tsx`, `ExaminingTablet.tsx` | Big-button audits and checks, scan, pass or fail. | BMA (ARG has a quality kiosk only). | **adapt**. Grading table (tipping and grading are in the Antex route). |
| Readiness gate before a step | `FE/modules/om/components/critical-path/ReadinessCard.tsx` | Checklist that blocks the next stage until all ready, or an override with a typed reason. | Both. | **adapt**. "Can this job start?" check: yarn allocated, beam ready, set-up sheet printed. |

### 3.2 Maintenance and machines

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Machine register with asset number and QR label | `API/maintenance/index.ts` (`/machines`, `/machines/:id`, `/machines/import-register`), `FE/modules/maintenance/pages/Machines.tsx`, `MachinePage.tsx` | Asset numbers, QR that opens the machine page, history, moves. | BMA only. ARG holds a machine list but not these screens. | **yes**. Antex already has `ax_machines`. Re-key by machine code. Bulk register import fits their 124-machine list. |
| Breakdown log with failure modes, closed by the mechanic | `API/maintenance/index.ts` (`/breakdowns`, `/breakdowns/:id/close`), `API/maintenance/care.ts` (`/failure-modes`, `/failure-modes/ranked`, `/breakdowns/:id/classify`), `FE/modules/maintenance/pages/Breakdowns.tsx` | Fault reported, mechanic closes with what was done and parts used. Failure modes ranked. Minutes go into lost time. | BMA only. | **yes**. Antex stops already carry a breakdown reason. Link a breakdown to the stop and the machine. |
| Preventive maintenance schedule by date or running hours | `API/maintenance/index.ts` (`/schedules`, `/services/due`, `/services`), `FE/modules/maintenance/pages/Services.tsx` | Services come due by calendar or by running hours, scanned off when done. | BMA only. | **yes**. Looms and braiders are hours-driven, so the running-hours option is the right one. Antex records run intervals already. |
| Critical spares, parts used on a breakdown | `API/maintenance/care.ts` (`/spares`, `/breakdowns/:id/parts`), `FE/modules/maintenance/pages/MachineActions.tsx` | Spares list with minimum levels, part issued to a breakdown and costed to the machine. | BMA only. | **yes**. Needles, hooks, springs, bobbins and reeds are exactly this. |
| Repeat offenders (machine or operator) | `API/maintenance/care.ts` (`/repeat`), `FE/modules/maintenance/pages/Modes.tsx` | Same machine or same operator again and again, by failure mode. | BMA only. | **yes** |
| Start-of-shift care checks (TPM style) | `API/maintenance/care.ts` (`/checks`, `/check-items`), `FE/modules/maintenance/pages/Care.tsx` | Daily check items per machine type, tick or fail. | BMA. Antex has the same idea in `ax_checklist_defs` (scope `machine`, trigger `setup`, `end` or `timed`). | **yes**. Antex checklist tablet flow already exists. Add failure feeding into a breakdown and history on the machine page. |
| Maintenance budget and KPIs (MTBF style) | `API/maintenance/care.ts` (`/budget`, `/kpis`), `API/maintenance/index.ts` (`/dashboard`) | Spend against budget, breakdown counts, downtime. | BMA. | **adapt**. Mean time between failures per machine is a natural Antex measure. |
| Workshop tablet | `FE/modules/kiosk/tablet/WorkshopTablet.tsx` | Machines waiting oldest first, close a breakdown, scan a machine. | BMA. | **yes** |
| Downtime log and downtime dashboard | `API/robot/downtime.ts`, `FE/modules/maintenance/pages/Downtime.tsx` | Stoppages by reason with running clock, 30-minute rules. | BMA, keyed to sewing lines. | **no**. Antex stops and uptime are already machine-based and better matched (`ax/floor.ts`, `ax/reports.ts`). |
| OEE | `FE/modules/robot/components/LossesSection.tsx`, `TodayOee.tsx`, `production-oee.patch` | Availability x performance x quality, labelled as operator minutes. | BMA, ARG. | **adapt**. Antex needs machine OEE: run minutes against planned, metres against rated metres, good over total. Today it reports uptime, run rates and rejects separately. |
| Safety incidents and near misses | `API/safety/index.ts`, `FE/modules/daily/pages/Safety.tsx`, `FE/modules/kiosk/pages/SafetyReport.tsx` | Incident log with investigation and action, days since last incident. | BMA only. | **yes**. Braiders and looms have guarding risks. |
| Needle and blade log | `API/safety/index.ts` (`/needles`), `FE/modules/daily/pages/Needles.tsx` | Tracks every sharp, a missing piece opens a near miss. | BMA only. | **adapt**. Knitting needles and latch needles are the equivalent. |
| Utilities and energy meters | `API/utilities/index.ts`, `FE/modules/mgmt/pages/Utilities.tsx`, `UtilityCapture.tsx` | Meter readings, usage and cost per unit made. | BMA only. | **adapt**. Electricity per 1,000 m is useful, low priority. |

### 3.3 People

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Skills matrix (operator by operation, level 0 to 4) | `FE/modules/robot/pages/Skills.tsx`, `FE/modules/robot/components/SkillCircle.tsx`, `SkillsImport.tsx` | Who can do what, with import from a sheet. | Both. | **adapt**. Operation becomes machine type (loom, crochet, braider, warper, winder). Antex lets one operator run several machines, so this matters. |
| Critical skills cover and training plan | `API/workforce/index.ts` (`/critical-skills`, `/training`, `/training/:id/done`), `FE/modules/people/pages/CriticalSkills.tsx`, `Training.tsx` | Operations with fewer than two capable people listed first. A training plan raises levels when done. | BMA only. | **yes** |
| Attendance (roll call) | `FE/modules/robot/pages/RollCall.tsx` | Present, absent, late, leave, training or moved, with minutes missed. | Both. | **yes**. Antex has clock numbers and shifts but no attendance record. |
| Clock file import | `FE/modules/people/pages/ClockImport.tsx` | Imports the time clock file, marks absent or late. | BMA only. | **adapt**. Only if Antex has a clock export. Ask. |
| Where the minutes went / operator minutes | `FE/modules/people/pages/WhereMinutes.tsx`, `OperatorMinutes.tsx`, `API/workforce/index.ts` (`/minutes`) | Every paid minute as producing, outside control, absent, leave, training, unaccounted. | BMA only. | **adapt**. Operator time per machine and per department. |
| Induction and probation checklists | `FE/modules/people/pages/Induction.tsx`, `API/workforce/index.ts` (`/induction`) | Tick lists for new starters. | BMA only. | **yes**, low priority. |
| Team bonus calculator | `FE/modules/people/pages/Bonus.tsx` | Bonus by line and week. Off unless switched on. | BMA only. | **no** for now. Sensitive with operators who are wary of tracking (site visit finding). |
| Birthday and anniversary cake | `FE/components/birthday-callout.tsx` | Names and years of service in the top bar. | All three. | **adapt**, small morale feature. Needs birth dates, which Antex has not supplied. |
| People master with clock number, PIN, language | `API/ax/masters.ts`, `FE/modules/ax/masters/people.tsx` | 43 workers with clock numbers, PIN set at the tablet. | AX. | Already there. |
| User and department management | `FE/pages/user-management.tsx`, `API/routes/users.ts`, `API/lib/permissionMap.ts`, `API/lib/departments.ts` | Create accounts, reset passwords, last-admin protection, 19 roles, departments per user. | BMA and ARG (ARG keeps departments in sign-in metadata). | **yes**. Antex already has `ax_user_scope`. The BMA roles map already includes `ax`, `back_office` and `packer`. A screen to assign roles to a person is still the weak part (catalogue: no screen assigns roles). |

### 3.4 Purchasing and suppliers

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Requisition to purchase order, approve then issue | `API/purchasing/index.ts` (`/pos`, `/pos/:id/approve`, `/issue`, `/cancel`, `/close`), `FE/modules/purchasing/pages/PoList.tsx`, `PoPage.tsx` | Approval, revisions that keep old versions, over-receipt above 10% refused. | BMA only. | **yes**. Yarn purchases are the main spend. Antex has shortages but no order to the supplier. |
| Requirements from the bill of materials | `API/purchasing/requirements.ts`, `FE/modules/purchasing/pages/Requirements.tsx` | Compares BOM x quantity with stock and on order, raises POs. | BMA only. | **adapt**. Antex has `ax_bom` and a materials shortages view (`API/ax/materials.ts` `/shortages`). Raise the PO from that. |
| Goods received with inspection | `API/purchasing/receive.ts`, `afterDelivery.ts`, `FE/components/ReceivingCheck.tsx` | Receive against the PO, optional inspection, photos. | BMA, ARG (older). | **adapt**. Antex receive exists in `materials`. Add PO link and inspection. |
| Advance shipping notices and expected deliveries | `API/purchasing/asn.ts`, `FE/modules/purchasing/pages/Asns.tsx`, `FE/pages/expected.tsx` | Booked deliveries, gate check. | BMA. | **adapt**, low priority. |
| Vendors and supplier scorecard | `API/purchasing/index.ts` (`/vendors`, `/scorecard`), `FE/modules/purchasing/pages/Vendors.tsx`, `FE/pages/scorecard.tsx`, `API/routes/scorecard.ts` | Health score from delivery accuracy, quality pass rate, lead time learned. | Both (BMA wider). | **yes**. Yarn and rubber suppliers. |
| Supplier claims | `API/routes/claims.ts`, `FE/components/claim-dialog.tsx`, `FE/lib/claimEmail.ts` | Claims log, stops double claims, email text for the supplier. | Both. | **yes** |
| Returns to vendor, material sales | `FE/pages/Rtv.tsx`, `MaterialSales.tsx` | Return notes, sell surplus. | BMA. | **adapt**, low priority. |
| Landed cost and sourcing comparison | `API/sop/index.ts` (`compareSourcing`), `FE/modules/finance/pages/Sourcing.tsx` | Two to six options with freight, duty, lead days and terms. | BMA only. | **adapt**. Relevant if yarn is imported. |

### 3.5 Stock, stores and traceability

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Receive by lot with unique labels | `FE/pages/receive.tsx`, `FE/lib/rollLabel.ts`, `FE/components/roll-labels-dialog.tsx` | A line per supplier lot, unique ids, Code 128 and QR labels, scan to confirm on issue. | Both. | **Already built differently** in `API/ax/materials.ts` and `FE/modules/ax/materials/label.ts`. Compare only. |
| Dye lot and shade control | `FE/pages/dye-lots.tsx`, `FE/components/lot-cards.tsx`, `FE/pages/bin-cards.tsx` | Lot cards with swatches, one bin-card line per fabric and dye lot, mixed shades need a manager name. | ARG built it (fabric store round); BMA ported it. | **adapt**. Yarn dye lots matter for colour-matched tape. Add dye lot on yarn lot and warn when a job mixes lots. |
| Bin locations, putaway, bin utilisation | `API/routes/bins.ts`, `FE/components/bin-layout-card.tsx`, `bin-utilisation-card.tsx` | Layout of bins, putaway, utilisation. | Both. | **adapt**. Antex has "location" text; bin layout is not a priority. |
| FIFO and oldest-first issue | `API/lib/jobAlloc.ts` | Allocation picks remnants first then oldest first, whole plies only. | Both. | **adapt**. Oldest yarn lot first, part cones first. Logic fits, units change from plies to cones and kg. |
| Stock take with count sheets and variance | `FE/pages/stocktake.tsx` (count sheets are BMA only) | Count screen with variance, only differences become adjustments. | BMA better. | **yes**. Antex has a count action but no sheet and no approval. |
| Adjustments with approval | `FE/pages/Adjustments.tsx`, `API/stock/ops.ts` | A change does nothing until approved, refused if stock moved since. | BMA only. | **yes** |
| Quarantine for defects | `FE/pages/quarantine.tsx`, `API/lib/quarantine.ts` | Failed items held apart and valued apart. Known gap in BMA: quarantine could still be issued (B2 in LEVELS_PLAN, since fixed per that doc). | Both. | **yes**. Hold a yarn lot or a packed box pending a quality decision. |
| Stock ledger, reconciliation, valuation | `API/stock/ledger.ts`, `FE/pages/Ledger.tsx`, `Reconciliation.tsx`, `Valuation.tsx` | Every movement posts one ledger row, valuation at average cost. | BMA only. | **adapt**. Antex has `ax_mat_txns`. Valuation needs yarn prices. |
| Low-stock and aged-stock dashboard | `FE/pages/dashboard.tsx`, `API/routes/dashboard.ts` | Value by type, minimums, ageing over 90 days. | Both. | **adapt**. Antex has reorder prompt and a slow-moving flag already. |
| Finished-goods kanban with Glenday sieve | `FE/pages/dispatch.tsx`, `FE/components/glenday-sieve.tsx` | Ranks products by cumulative volume: runners, repeaters, strangers; replenishment kanban. | Both. | **yes**. Antex makes to stock for some lines and has 2,554 products. A sieve of which products to hold is a strong fit. |
| Pick lists, shipments with signature, proof of delivery, returns | `API/fg/index.ts`, `FE/modules/fg/pages/*` | Picking across bins, carton scan, signed shipment. | BMA only. | **adapt**. Antex dispatch loads by scanning already; signature and proof of delivery are the gaps. |
| Roll and label thumbnail, photos, attachments | `FE/components/roll-thumb.tsx`, `attachments.tsx`, `uploadPhoto.ts` | Photo upload to storage. | Both. | **yes**, for defect photos. |
| Stores TV | `FE/pages/tv.tsx` | Value-free stock slides for a visible screen. | Both. | **adapt**. Antex floor screens are machine tiles; a stores slide is optional. |
| Lot genealogy (yarn lot to run to finished label) | No page today. Data exists: `ax_mat_txns` (lot to job), `ax_units` (label to job). BMA IMPROVEMENT_PLAN item C7 asks for parent and child lots. | Would answer "which yarn lot is in this box". | Neither has a page. | **yes**, see top 15. |

### 3.6 Costing and money

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Costing calculator and quote builder | `LIB/costing.ts`, `FE/modules/costing/pages/Calculator.tsx`, `Proposals.tsx`, `API/costing/index.ts` | Cost build-up to a price with markup. Printable proposal. | Both. | **adapt**. Rebuild lines as yarn (kg x price), machine minutes x minute rate, packaging, freight. The garment lines (CMT, SMV, trims) go. |
| Minute rate | `LIB/costing.ts` (`minuteRate`), `API/costing/rate.ts`, `FE/components/MinuteRateChip.tsx`, `FE/modules/finance/pages/MinuteRate.tsx` | Monthly cost over productive minutes. Basic and Advanced levels in ARG. | Both. ARG has the two-level version (every real day, every garment). | **yes**. Antex has a fixed R3.342. Make it editable from cost lines. |
| After-costing (costed against actual) | `API/finance/aftercost.ts`, `FE/modules/finance/pages/AfterCost.tsx`, `AfterCostJob.tsx` | Five buckets, costed against actual, cause for variance. | BMA only. | **adapt**. Yarn kg issued against kg in good product (Antex already derives waste from grams per metre) plus machine minutes. |
| Job money card and margin | `API/finance/jobMoney.ts`, `FE/components/JobMoneyCard.tsx`, `FE/modules/finance/pages/JobsMoney.tsx` | Cost and margin per job. | BMA only. | **adapt**. Antex scope said "no cost data exists". It needs yarn prices first. |
| Invoices, bills, matching, ageing, accounting export | `API/finance/invoices.ts`, `accountingFormats.ts`, `FE/modules/finance/pages/*` | Tax invoice, supplier bill matching, Sage and Xero CSV. | BMA only. | **no**. Antex keeps invoicing in Sage (scope section 9). Keep the CSV export idea only. |
| Cash cycle, S&OP, sales orders | `API/sop/index.ts`, `API/sales/orders.ts` | Days of cash, demand against capacity. | BMA only. | **no**. Orders and plan already cover it. |
| Waste in rand | `API/improve/boards.ts` | Waiting, lost time, rejects, inventory days at the minute rate. | BMA only. | **adapt**. Antex already costs lost time. |

### 3.7 Customer portal and order tracking

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Customer portal | `API/portal/index.ts`, `admin.ts`, `identity.ts`, `lock.ts`, `FE/modules/portal/PortalModule.tsx`, `FE/modules/sales/pages/CustomerPortal.tsx`, `FE/components/PortalPublish.tsx` | Customer sees their own orders with stage, date and a plain reason the planner publishes. Approvals, questions, expiring share links, view audit. Off by default. | BMA is far ahead: about 340 lines of API with approvals, share links and audit. ARG has a smaller `API/customerPortal/` (logic, service, checks) and a "customer window" for staff to see one customer. | **adapt**. Eight garment stages become: received, planned, running, packed, dispatched. Antex gets about 20 orders a day by email, so a status link cuts "where is my order" calls. |
| Customer window (staff view of one customer) | ARG `FE/modules/customer/ClientView.tsx`, `orderCounts.ts` | A staff page showing one customer's orders, stock and capacity. | ARG only. | **adapt**. Useful for back office. |
| Order tracking by stage with late reasons | `FE/modules/om/pages/JobPage.tsx`, `API/om/thread.ts`, `FE/components/JobProgress.tsx` | One page per job with progress and a timeline built from records. | BMA. | **adapt**. Antex has the order detail and job card. A timeline from `ax_events` is partly there. |
| Late reasons with owners and actions | `FE/modules/om/components/critical-path/LateView.tsx` | Shared reason list, owners, weekly Pareto. | Both. | **adapt**. Reasons for late jobs (yarn late, machine down, set-up) with owners. |
| OTIF | `FE/modules/om/pages/OtifReport.tsx` | On time and in full against customer date. | All. | **yes**. Antex has dispatch and due dates, so OTIF is one query. Not built. |
| Change delivery date with a cause | `FE/modules/om/components/orders/DateChangeDialog.tsx` | Reason and who caused it. | Both. | **yes** |
| Critical path (19 steps), templates | `FE/modules/om/pages/CriticalPath.tsx`, `API/om/cpSync.ts` | Dated milestone list per order. | Both. | **no**. Turnaround is 2 to 3 days (scope section 7). |

### 3.7b Orders, planning and shop floor (for completeness)

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Planning Gantt with ripple preview | `FE/modules/robot/pages/Plan.tsx`, `lib/planRipple.ts` | One order at a time per line, drag shows knock-on. | BMA, ARG. | **Replaced** by `modules/ax/planning/Gantt.tsx` (machines, heads, draft tiles). |
| Prediction of real finish | `LIB/predict.ts`, `API/om/prediction.ts` | Learns from actual pace. | BMA. | **Replaced** by measured run speed after three runs (`LIB/antex.ts`). |
| Order inbox, paste an email | AX only (`API/ax/inbox.ts`) | Draft order from text. | AX. | Already there. |
| Planned blockers (holiday, shutdown, maintenance) on the plan | Described in catalogue for a different app (Denim tracker), not in these repos. `LIB/calendar.ts` and `LIB/shift.ts` hold calendars, shifts and rotations. | Grey blocks the plan works around. | Calendar and shifts: BMA (`LIB/shift.ts`: rotations, night shifts) and ARG (`FE/components/factory-calendar-card.tsx`, an editor for holidays and shutdowns). | **yes**. Antex uses weekends off and public holidays. A shutdown and maintenance block editor on the Gantt is missing. |
| Tablet frame, big tiles, numpad, scan panel | `FE/modules/kiosk/tablet/ui.tsx`, `pic.tsx`, `common.tsx`, `SwitchDepartment.tsx` | The shared tablet building blocks. | BMA, ARG. | **Already used** (`modules/ax/floor/ui.tsx`). |
| Kiosk stations and operator-only sign-in | `FE/modules/kiosk/pages/Stations.tsx`, `StationPage.tsx`, `API/kiosk/index.ts` | A tablet tied to one station, locked to the kiosk. | BMA, ARG. | **adapt**. Antex tablets are per department with clock number and PIN. Station lock is a hardening step. |
| Offline queue | `FE/lib/offlineQueue.ts` (60 lines), `API/lib` idempotency, `FE/components/OfflineBanner.tsx` | Tablet keeps writes with no signal, sends in order, server counts each once. | BMA only (ARG installable shell only). | **yes**. Antex lists "no offline mode" as a known gap and the back packing area has no Wi-Fi. |
| Hourly score entry, End of shift | `FE/modules/robot/pages/Entry.tsx`, `EndOfShift.tsx`, `QuickCapture.tsx` | Hourly units, reasons, end of shift totals. | Both. | **adapt**. See 3.9. |

### 3.8 Calls for help, notifications and andon

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Calls bell and "Raise a call" | `FE/components/CallsBell.tsx`, `RaiseCall.tsx`, `API/calls/index.ts` (`/`, `/count`, `/:id/ack`, `/:id/done`, `/types`) | Bell with open count, amber waiting and red overdue. A call goes to a role and climbs a level if nobody answers in time. | BMA only. | **yes**. This is an andon: operator calls the mechanic, stores or supervisor from the tablet. |
| Automatic rules that raise calls | `API/calls/rules.ts` | Runs every 30 minutes. Raises and closes calls on data: job predicted late, audit failed, stock below minimum, repeat breakdowns, line under target two hours running, unanswered idea, and others. | BMA only. | **adapt**. New rules for Antex: machine stopped longer than N minutes, yarn short for a planned job, reject rate over limit, order waiting a day in the inbox, packing label printer offline. |
| Calls inbox, report and action list | `FE/modules/calls/Inbox.tsx`, `Report.tsx`, `Actions.tsx`, `Types.tsx` | Who called whom, response time. | BMA only. | **yes** |
| Today tiles by role with "ready for you" hand-over | `FE/shell/home.tsx`, `FE/modules/mgmt/pages/Today.tsx`, `API/mgmt/today.ts` | Role pills, tiles open filtered lists, work finished by the previous department shows for the next. | BMA only. | **adapt**. Antex `Home.tsx` is one screen for the MD. Role views (planner, packer, stores) would help the department heads. |
| Browser-only notification bell | Denim app, not in these repos | Alerts stored per browser. | n/a | **no** |
| Email or WhatsApp alerts | Not built anywhere | Needs a sender and a verified domain. | None. | **adapt**, later. WhatsApp is how Antex gets orders, so it will be asked for. |

### 3.9 Daily huddle, shift reports and improvement

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Huddle | `FE/modules/robot/pages/Huddle.tsx` | Ten-minute stand-up: yesterday's result, limits, what is due, scrap, shortages. | Both. | **adapt**. Per department: yesterday's metres against target, stops, rejects, what is due today. All data exists in Antex. |
| End of shift | `FE/modules/robot/pages/EndOfShift.tsx` | Prefilled output, lost time by reason, reject check. Quality typed once. | Both. | **adapt**. A department shift report: metres per machine, stops by reason, rejects, who ran what. Antex has no shift summary page. |
| Start your day (was Morning plan) | `FE/modules/robot/pages/Morning.tsx` | Who is in, what each line makes, who works where. | Both. ARG later version adds balance. | **adapt**. "Who is in, which machines each runs" for multi-machine operators. |
| Daily management boards | `API/improve/boards.ts`, `FE/modules/daily/pages/Boards.tsx` | Line, floor and site boards in order quality, cost, delivery, safety, people. | BMA only. | **adapt** |
| Standard work, floor walks, improvement register, ideas | `API/improve/index.ts`, `FE/modules/daily/pages/Standard.tsx`, `Walk.tsx`, `Improve.tsx`, `Ideas.tsx`, `Waste.tsx` | Tick lists, walks, register, ideas with a 48-hour answer rule. | BMA only. | **adapt**, medium priority. |
| A3 and 5S | `FE/modules/robot/pages/A3.tsx`, `A3Edit.tsx`, `S5.tsx`, `S5Edit.tsx` | Problem sheets with numbers pre-filled, 5S audits compared with last. | All. | **yes** |
| Changeover log and readiness light | `API/robot/lineChanges.ts`, `FE/modules/robot/pages/Changeover.tsx` | Minutes lost on a style change, light for whether the next job is ready. | BMA only. | **yes**. Antex set-up is the big loss (knitting change-over sheet). Needs the machine key. |

### 3.10 Dashboards, KPIs and reports

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Management health check | `API/mgmt/health.ts`, `thresholds`, `FE/modules/mgmt/pages/Health.tsx`, `Thresholds.tsx` | Twelve areas with headline number, colour from editable limits, 13-week trend, top three exceptions. | BMA only. | **adapt**. Antex Home has uptime, lost time, late orders, rejects. The trend and editable limits are missing. |
| Module dashboard strip | `FE/components/ModuleDashboard.tsx`, `TrendChart.tsx` | Collapsible KPI boxes with a red, amber, green dot and change on last week. | BMA only. | **yes** |
| Weekly review pack and risk page | `FE/modules/mgmt/pages/Review.tsx`, `Risk.tsx` | Printable weekly pack, jobs at risk. | BMA only. | **adapt** |
| Jobs at risk | `FE/modules/om/pages/JobsAtRisk.tsx` | Predicted late or near delivery, worst first, with cause. | BMA. | **Covered** by order late and at-risk flags in Antex. |
| One report grid for every list, saved views, CSV | `FE/components/ReportGrid.tsx`, `API/reports/`, `FE/modules/reports/pages/ReportPage.tsx`, `Catalogue.tsx` | Search, sort, group with subtotals, column chooser, saved views, CSV. | BMA only. | **adapt**. Antex reports use their own kit (`modules/ax/reports/kit.tsx`). Grid and saved views would help the MD. |
| Paper register | `FE/modules/reports/pages/PaperRegister.tsx`, `FE/lib/paperRegister.ts` | Lists every sheet the factory prints and where it is captured back. | BMA only. | **yes**. Antex replaces whiteboards and change-over sheets; this tracks what is still on paper. |
| Stored answers and "worked out at" with Refresh | `API/lib/snapshot.ts`, `FE/components/erp.tsx` (`AsAt`) | Slow answers stored and refreshed behind. | BMA only. | **adapt** if Home gets slow with real volume (packed metres reach hundreds of thousands a week). |
| AI assistant (read only) | `FE/modules/assistant/`, `API/assistant/`, `API/ai/` | Chat with seven read-only tools, monthly cap. | BMA only. | **adapt**, optional. |

### 3.11 Platform and shell

| Feature | Where | What it does | Repo | Antex |
| :--- | :--- | :--- | :--- | :--- |
| Audit trail (write) | `API/lib/audit.ts` | One row per change: who, what, which record, before and after. | Both. | In tree, partly used. Antex has `ax_events` for orders and jobs only. |
| Audit trail (read back) | ARG `API/audit/index.ts`, ARG `FE/components/audit-card.tsx` | Administrator page filtered by user, action, record. | **ARG only**. BMA writes but has no page. | **yes**. Antex writes the same rows. Small port. |
| Weekly backups on the server | `API/backup/index.ts` (`/list`, `/run`, `/:id/download`), `FE/shell/BackupsSettings.tsx`, ARG `FE/components/backups-card.tsx`, `docs/WEEKLY_BACKUPS.md` | Friday 18:00 full backup, 8 weekly and 3 manual kept, catch-up if the server was asleep, restore script that checks row counts. | Both. ARG has the card with state banner. | **yes**. Antex has only a browser download (`modules/ax/backup.tsx` says so). Client data ownership is a selling point; a server backup is stronger. |
| Data export | `FE/components/data-export-card.tsx`, `API/ax/admin.ts` (`/export`, `/export/:table.csv`, `/export-all.json`) | All tables as CSV and JSON. | Both. | Already there. |
| Imports with preview, backup and undo | `FE/components/factory-data-card.tsx`, `FE/lib/importTemplate.ts`, `API/om/syncImport.ts` | Preview, apply, undo; one bad row writes nothing. | BMA, ARG. | **yes**. Antex bulk product import exists (`/products/bulk`). Undo and preview pattern is the extra. |
| Page finder (Ctrl K) | `FE/components/CommandPalette.tsx` | Typo tolerant search of pages and settings; ARG version also finds orders. | BMA, ARG. | **yes**, needs an Antex page index. Also search for orders, products, customers, machines. |
| Help button on every page, build check | `FE/components/help-button.tsx`, `FE/lib/help.ts` (452 lines), `help2.ts`, `scripts/check-help.mjs` | Dialog per page: purpose, how to, what to look for. A build check fails when a page has no help. | All. | **yes**. Antex pages have none. Write the text in plain English for operators and clerks. |
| Glossary on hover | `FE/lib/glossary.ts` (43 lines), ARG `FE/components/glossary-hints.tsx` | Heading matches a short term and shows its meaning. | BMA. | **adapt**. Replace garment terms with textile ones: ends, picks, heads, lane, beam, gauge, tare, gross, net, denier, OEE, run rate. |
| Field tips | `FE/components/field-tip.tsx`, `help-tip.tsx` | One-line hover or tap explanation. | All. | **yes** |
| Tablet language | `FE/lib/i18n.ts` (BMA, 162 lines, English and Zulu), `FE/modules/ax/floor/tabletText.ts` (Antex, 160 lines, English, Afrikaans, Zulu, Sesotho) | Per-operator language on the tablet. | **AX ahead**. | Already there. Sesotho unchecked by a speaker. |
| Installable app and service worker | `FE/public/sw.js`, `FE/components/install-app.tsx` | Install steps per device, caches built files. | All. | **yes** for tablets. |
| Error boundary, lazy retry, new-version reload | `FE/components/error-boundary.tsx`, `FE/lib/lazyRetry.ts` | "Your data is safe" with try again, retries failed downloads. | BMA, Antex uses `PageBoundary`. | Partly there. |
| Print profiles | `FE/lib/printKit.ts` | A4, A5 and label sizes, menu hidden on paper. | BMA, ARG. | Already used by `modules/ax/labels.ts`. |
| Label size notice and first-print confirmation per device | ARG commit 9ddcad7 (receiving, stock, job close, tablet prints) | Default 100 x 50 mm, a clear notice on every print, the first print on a device confirms the sticker size. | **ARG only**. | **yes**. The Zebra ZD230 and Windows driver risk named in the Antex scope. Small. |
| Save bar fixed to the bottom | ARG `FE/components/save-dock.tsx` (26 lines) | A bar appears on any card with unsaved changes. | ARG only. | **yes** for Masters. Trivial. |
| Screen size control | `FE/components/display-size.tsx` | 60% to 200% text scaling. | All. | **yes** for TV and older eyes. |
| Rows become cards on phones | `FE/components/erp.tsx` `Table` | Under 640 px tables turn into cards. | BMA. | Via shared `Table`. |
| Per-app features file and brand file | `FE/lib/features.ts`, `API/lib/features.ts`, `FE/lib/brand.ts` | Switch features by deployment. | All. | Already there. |
| Tidy up data (rename a customer everywhere) | ARG `FE/pages/tidy-up.tsx` | Renames a customer on orders and stock. | ARG only. | **adapt**. Antex has 453 customers loaded from an export with likely duplicates. |
| Slow-start and load protections | `API/lib/readiness.ts`, `API/lib/gzipJson.ts`, `API/lib/indexes.ts`, `scripts/load/` | Hold requests during start-up, budgeted queries per screen. | BMA. | Already in the tree. |
| Demo data tools, sample load | `FE/modules/robot/pages/DemoTools.tsx`, `API/ax/sample.ts` | Demo factory and clear. | BMA, AX. | AX has its own labelled sample. |

### 3.12 Garment-only features (not relevant, with textile equivalents)

| Garment feature | Where | Antex verdict and equivalent |
| :--- | :--- | :--- |
| Line balance (simple and advanced), centre table, seating plan | BMA `FE/modules/robot/pages/LineBalanceLab.tsx`, `Balance.tsx`, `components/SimpleBalance.tsx`, `SeatingPlan.tsx`; ARG adds `CentreDiagram.tsx`, `CentreTablePanel.tsx` | **no**. Machine-paced, not people-paced. Equivalent: how many machines one operator can run, by product group (a "machines per operator" balance). That is a small page, not a port. |
| Operation bulletin, SMV, benchmark times, takt times | `FE/modules/styles/pages/Bulletin.tsx`, `API/robot/benchmark.ts`, `FE/modules/robot/pages/Takt.tsx` | **no**. Equivalent: run speed per head by product group, already measured. |
| Factory balance, efficiency on standard minutes | `LIB/efficiency.ts`, `FE/modules/robot/lib/factoryBalance.ts` | **no**. Equivalent: machine OEE (see 3.2). |
| Cut plans, cut sheets, lay plan, fabric utilisation, recuts | `API/cutting/index.ts`, `FE/modules/cutting/*`, `FE/lib/layPlan.ts` | **no**. Equivalent: yarn utilisation, kg issued against kg in good product, beam yield. |
| Bundles, bundle tickets and scans | `API/robot/bundles.ts`, `FE/modules/robot/pages/BundleRun.tsx` | **no**. Equivalent: spool, roll or box label scan (Antex has it). |
| Size matrices, job sizes, styles with versioned BOM by size, tech packs, range plan | `API/plm/index.ts`, `FE/modules/styles/*`, `FE/components/JobSizesDialog.tsx` | **no**. Equivalent: product set-up parameters (needles, ends, picks, beam count, stretch), versioned. This is the machine set-up sheet Antex asked for and `ax_products` partly holds. Versioning of the sheet is a gap. |
| Trims requisitions and kitting | `API/trims/index.ts`, `FE/modules/trims/*` | **adapt only the pattern**. Packaging, elastic tips, thread and cores are consumables issued the same way. |
| CMT and contractor operations | `API/finance/cmt.ts`, `FE/modules/finance/pages/CmtOps.tsx` | **adapt**. Tipping or outwork sent to a subcontractor with signed issue and return notes. Ask if Antex outsources. |
| Capacity by customer per month, customer projections, penalties, runners and strangers | `FE/modules/om/pages/CapacityView.tsx`, `FE/modules/planning/Projections.tsx`, `Penalties.tsx`, `StyleMix.tsx` | **adapt**. Capacity by department in metres and customer forecast are useful. Penalties no. |
| Value chain map | `API/chain/index.ts`, `FE/modules/planning/ValueChain.tsx` | **no** for MVP. |
| Mr Price style weekly upload, retail customer spec upload | ARG `FE/modules/om/MrPriceUpload.tsx` | **no**. Client-specific. |

## 4. Simple and advanced display modes: exactly how they work

There are three separate mechanisms. Only the first is a global switch, and Antex already has it.

**A. Antex Basic and Advanced (global, per device). In use.** File `FE/modules/ax/mode.tsx`.
- `ModeProvider` wraps the whole Antex app. It holds `mode` as `"basic"` or `"advanced"` and saves the choice in `localStorage` under the key `ax.mode`. Default is basic, so a new person sees the short way first.
- It listens to the browser `storage` event, so two tabs on one device stay in step. It is per device, not per user.
- `<Advanced otherwise={...}>children</Advanced>` renders the children only in advanced mode, or the `otherwise` content in basic. Pages wrap the extra fields and panels in it.
- `ModeToggle` is a switch button in the top bar (`role="switch"`, shows "Basic" or "Advanced", with a tooltip).
- Current use: the grep finds the component defined in `mode.tsx` and almost no `<Advanced>` wrappers in the pages, so the mechanism exists and the pages do not yet use it. Wrapping is the work.

**B. BMA and ARG line balance: Simple and Advanced inside one page.** `FE/modules/robot/pages/LineBalanceLab.tsx`.
- Local state `labMode` is `"simple"` or `"advanced"`, with the simple view first (line 62). A two-button segmented control at line 180.
- Both views stay mounted. The simple panel (`SimpleBalance`) is hidden with a CSS class when Advanced is chosen (line 258), so what was typed in Simple is still there when switching back. Nothing is lost.
- The two modes share one calculation. Simple asks for people per operation. Advanced asks for named people and skill levels. Skills are also off by default as a factory setting in ARG.
- ARG has the same pattern in the minute rate (Basic and Advanced levels).

**C. The "levels" design in `BMA-Demo-MMS/docs/LEVELS_PLAN.md` (planned, partly built).** BMA decided against a single global switch and chose six rules for every screen: a basic path on one screen with five required fields at most that works on an empty database; lists that learn from use; a sensible default with a plain note when an input is missing; advanced steps that appear when their data exists, with one line saying how to get it; demo data stays in the demo; every gate is a business rule with "warn" or "require", warn by default. Level 1 is record, level 2 is control, level 3 is enforce and automate.

**Recommendation for Antex.** Keep the A switch for showing or hiding fields. Add the C rule "warn or require" for gates (weight tolerance, scan before issue, PO approval) so a department can start on warn. Use the B pattern (both views mounted, state kept) for any page with a short and a full way of doing the same job, such as the order form and the planning job panel.

## 5. The 15 highest-value features Antex does not yet have

Ranked by value to Antex for what it told us it wants (replace whiteboards and paper, one place for orders, measure uptime and lost time, strip it back). Effort: S is under a week, M is one to three weeks, L is more than three. Estimates assume the garment code is re-keyed, not rewritten, and are guesses.

| # | Feature | Why it matters to Antex | Effort | Reuse and port |
| :-: | :--- | :--- | :-: | :--- |
| 1 | Machine care: machine page with QR, breakdown log with failure modes and parts, service schedule by calendar or running hours, spares, repeat offenders | Uptime is the headline number. Antex logs stops with a reason but nothing records what was fixed, what part it used or when the next service is due. | L | `API/maintenance/index.ts`, `care.ts`; `FE/modules/maintenance/pages/*`; `FE/modules/kiosk/tablet/WorkshopTablet.tsx`. Re-key `line_id` to `ax_machines.code`. Link a breakdown to an `ax_stops` row. Running hours come from `ax_runs`. |
| 2 | Calls for help with escalation (andon), plus automatic rules | An operator with several machines cannot walk to the supervisor. A call that climbs a level when nobody answers fixes this. | M | `API/calls/*`, `FE/components/CallsBell.tsx`, `RaiseCall.tsx`, `FE/modules/calls/*`. Add a "Call" tile to `modules/ax/pages/Tablet.tsx`. Write new rules for machine stopped over N minutes and yarn short. |
| 3 | Offline queue for tablets | Known gap in `ANTEX_APP.md`. The back packing area has no Wi-Fi. A failed save today is only kept on screen. | S | `FE/lib/offlineQueue.ts` (60 lines), `API` idempotency middleware (already mounted, `app.use("/api", idempotency)`), `FE/components/OfflineBanner.tsx`. Route `axApi` writes from the tablet through the queue. |
| 4 | Quality checks: first-off after set-up, in-line and final checks, non-conformance with corrective action | Rejects are captured by reason but nothing makes anyone act. The set-up sheet has checks with signatures on paper. | M to L | `API/quality/*`, `API/om/qms.ts`, `FE/modules/om/components/qms/NcRegister.tsx`, `LIB/aql.ts`, `FE/modules/kiosk/tablet/QualityTablet.tsx`. Replace garment forms with textile checks (width, g/m, stretch). |
| 5 | Help button, glossary, field tips, Ctrl K finder | The tablet is simple, but office pages (planning, masters, materials) have no help. Adoption by clerks and supervisors depends on it. | S to M | `FE/components/help-button.tsx`, `FE/lib/help.ts`, `glossary.ts`, `field-tip.tsx`, `CommandPalette.tsx`. Mostly writing Antex text. Add the build check `scripts/check-help.mjs` so no page ships without help. |
| 6 | Department shift report and huddle | Replaces the whiteboard meeting. Antex captures all the data. No page shows "yesterday, this shift, per department" in one view. | M | `FE/modules/robot/pages/Huddle.tsx`, `EndOfShift.tsx` as layout. Data from `API/ax/reports.ts`. Print for the board. |
| 7 | Skills matrix and attendance (roll call) | One operator runs several machines and two share a tablet. Knowing who can run a braider versus a loom, and who is in today, drives planning. | M | `FE/modules/robot/pages/Skills.tsx`, `RollCall.tsx`, `API/workforce/index.ts`. Replace operation with machine type. |
| 8 | Yarn lot traceability page | "Which yarn lot is in this box" is the first question after a customer complaint. The links exist (`ax_mat_txns` to job, `ax_units` to job) but no page joins them. | M | New page over existing tables. Borrow `FE/components/lot-cards.tsx` and `FE/pages/dye-lots.tsx` for lot and dye lot cards. IMPROVEMENT_PLAN C7 describes parent and child lots. |
| 9 | Purchase orders from shortages, with goods received check and supplier scorecard | Yarn is the biggest spend. Antex sees shortages but cannot raise or track the order or score the supplier. | M | `API/purchasing/*`, `FE/modules/purchasing/pages/*`, `API/routes/scorecard.ts`, `claims.ts`. Feed from `API/ax/materials.ts` `/shortages`. |
| 10 | Stock take sheets, adjustments with approval and quarantine hold | The materials module has "count" but no sheet, no approval and no way to hold a bad lot or box. Counts drive trust in the numbers. | M | `FE/pages/stocktake.tsx`, `Adjustments.tsx`, `API/stock/ops.ts`, `API/lib/quarantine.ts`, `API/lib/jobAlloc.ts` (oldest first). |
| 11 | Management health check and Today by role, with editable colour limits and trend | The MD wants uptime, lost time and late orders at a glance. Antex Home has the numbers, not the trend, owner or limits. | M | `API/mgmt/health.ts`, `today.ts`, `FE/components/ModuleDashboard.tsx`, `TrendChart.tsx`, `FE/modules/mgmt/pages/Thresholds.tsx`. |
| 12 | Job and order costing with margin (yarn, machine minutes, packaging) | Delivers on the proposal's "R3.342 a minute" value. The scope doc says no cost data exists, so this depends on getting yarn prices. | M | `LIB/costing.ts`, `API/costing/*`, `API/finance/aftercost.ts`, `jobMoney.ts`, `FE/components/MinuteRateChip.tsx`. Replace garment cost lines. Make the minute rate editable (ARG two-level version). |
| 13 | Customer status link (portal) and OTIF | About 20 order emails a day and a mailbox of "where is my order". A read-only status link per customer and OTIF on dispatch cuts that. | M | `API/portal/*`, `FE/modules/portal/PortalModule.tsx`, `FE/modules/om/pages/OtifReport.tsx`. Begin with share links (`/share-links`) and five stages. |
| 14 | Audit log read-back and server-side weekly backup | Client data ownership is part of the offer. The log is written but cannot be read. The current backup needs a person to open the app on a Friday. | S | ARG `API/audit/index.ts` and `FE/components/audit-card.tsx` (read only for this work), `API/backup/index.ts`, `FE/shell/BackupsSettings.tsx`, `docs/WEEKLY_BACKUPS.md`. |
| 15 | Planned stops on the Gantt (shutdowns, maintenance blocks, holiday editor) | Plans run on weekends off and public holidays only. A planned service or a shutdown week is not on the board, so the predicted finish is wrong. | S to M | `LIB/calendar.ts`, `LIB/shift.ts` (night shifts and rotations), ARG `FE/components/factory-calendar-card.tsx` (141 lines). Link to item 1 so a service due creates a block. |

**Close behind (not in the top 15):** safety incidents and near-miss log (S, `API/safety/index.ts`), A3 and 5S (S to M), changeover log (M, strong for set-up time), label size confirmation per device (S, ARG commit 9ddcad7), save bar fixed to the bottom (S, ARG `save-dock.tsx`), report grid with saved views (M), Glenday sieve for finished stock (S), machine OEE (M), shop-floor "machines per operator" balance (S to M), set-up sheet versioning (M).

## 6. Things to watch before porting

1. **Backslash and array traps.** The memory notes name backslashes lost in regular expressions (BMA hit it in `Entry.tsx`, LEVELS_PLAN B1, and ARG hit it in bulk dispatch), Drizzle array handling and UTF-8 in Windows PowerShell. Check every ported file for `/^d{4}-d{2}-d{2}$/` style damage.
2. **Re-keying is the real cost.** BMA maintenance, calls and quality key on `line_id` and `order_id`. Antex keys on `ax_machines.code`, `ax_orders` and `ax_jobs`. Do not mount BMA routes as they are: they read BMA tables.
3. **Two shells.** The old BMA shell (`FE/components/layout.tsx`, `NavTabs.tsx`) is not used by Antex. Anything in it (palette, calls bell, birthday, display size, install button) has to be mounted into `modules/ax/AxApp.tsx` `Shell`.
4. **Estimates still on site.** Anything costed in rand rests on the unconfirmed minute rate basis and yarn prices (CLAUDE.md rules).
5. **Live Argento.** Argento is live with real data. Read its audit, backup, label and calendar code for patterns only. Never copy changes into it from this repo.
6. **The catalogue is a snapshot.** It is dated 21 November. BMA has since gained the fabric store round, Antex tablets for each department and the levels and improvement plans. Open `docs/BUILD_LOG.md` before relying on a row.
7. **Operators are wary of being tracked** (site visit finding). Skills, attendance and bonus features need to be introduced as help for the operator, with the supervisor and MD, before they appear.

## 7. What I did not check

- I did not run any of the three apps, so behaviour is from code and docs, not from use.
- I did not read all 212 BMA page files line by line. Row descriptions come from the catalogue, route lists and file names. Where a row says "per catalogue" in spirit (for example the Glenday sieve and cash cycle) I did not re-open the file.
- I did not open `BUILD_LOG.md` for BMA in full (873 lines), so some work from the last week may be missing from this map.
- I did not read ARG's `ROUND5_LOG.md` or `QMS_AND_ROADMAP.md` beyond headings and the first section. The QMS wording in ARG is built around one client's workbook.
- The exact count of `<Advanced>` wrappers in Antex pages came from one grep (one match, in `mode.tsx`). If pages use another wrapper pattern the count will differ.
- Effort sizes are guesses. They assume the existing BMA module can be re-keyed with small changes, which I have not tried for maintenance or quality.
