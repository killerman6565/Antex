# Process map: how a garment factory really flows, what the app covers, and the gaps

Written 21 November 2026. It follows one job from enquiry to cash. "Covered" means a screen or a scan exists and was run in a browser; nothing was tried on a real floor.

## How deep to go: the rule

Wian's worry was that tracking each step becomes a burden and each department a black hole. The rule built on 21 November:

1. **One tap per job per department: start.** The end is inferred (the next start at the same place, the end of the shift, or the next step on the critical path). Nobody is asked to stop anything.
2. **An expected time sits beside every measured time.** Cutting is expected to take so many minutes a garment; sewing already has the standard minute value. Slightly over is silent. Well over (a setting, 50% by default) is asked about once, with reason tiles, never a free-text box.
3. **Sub-steps are tiles you may use, never required.** Laying, cutting and bundling can be tapped to refine a job; if nobody taps them nothing is missing. Do not add a required sub-step until the supervisor can name the decision it changes.
4. **The record is the process.** A floor action (scan a roll out, start cutting, scan a bundle on) is the thing that dates the critical path and moves the card. Moving a card by hand is for the steps with no floor action (an approval, a delivery).
5. **Black holes are found by gaps, not by logging.** Time between one department finishing and the next starting is measured (handover waits). A department with long gaps and no starts is visible without anyone logging minutes.

## The flow

| Stage | The real steps | Covered by | Gap | Smallest next capture |
|---|---|---|---|---|
| Enquiry and quote | Enquiry, costing, proposal, customer accepts | Sales enquiries, Costing calculator, proposals, push to order | Customer's own PO is not checked against the proposal | Compare PO quantity and price with the proposal on import (a warning, not a block) |
| Order | Job created, critical path starts | Orders, critical path, job money card | Order change after acceptance has no history | Amendment log on the job (what, who, why) |
| Styles | Tech pack, samples, approvals | Styles, bulletin, measurements | Sample outcome does not date the critical path | Map sample outcome to the sample steps (no new capture) |
| Purchasing | Fabric and trim orders, confirmations | Purchase orders, ASN, goods received, scorecard | Supplier delivery confirmation (a date the supplier commits to) | One field on the PO: confirmed date, and the lead time learns from it |
| Fabric store | Receive, inspect, store, issue | Receiving checks, four-point inspection, bins, stock take, tablet issue by scan | Shrinkage or relaxation test before cutting | A test result on the roll (affects the marker allowance) |
| Trims | Receive, issue to cutting and lines | Trims lots, requisitions, issue by scan | Short trims found at the line, not the store | A "trim short" tile on the line tablet (it already has Call someone) |
| Cutting | Lay, cut, bundle, ticket | Cut sheets, lays, recuts, utilisation, bundle tickets, tablet start and finish, cutting flow | Cut count by size against the order | Size split on the finish tap (only when different from the order) |
| Sewing | Bundles on, operations, bundles off | Hour score, stoppages, bundle scans, changeovers, efficiency on one formula | Per-operation scans are not captured (deliberately) | None until a decision needs it |
| Quality | In-line, examining, final audit | In-line defects, bundle rejects, AQL (blocks shipment), measurements | Defects by operator are listed but units per operator are not recorded | Operator on the reject tile (one tap, already known from the bundle) |
| Finishing | Trim, press, fold | Stage "finishing" on the job flow board | No tablet screen for pressing and trimming | A start tap like cutting: one tile |
| Packing and despatch | Pick, pack, carton, ship, proof of delivery | Product stock, packing and gate tablets, shipments, delivered confirmation | Proof of delivery is a confirmation, not a document | Photo of the signed delivery note on the Delivered move |
| Invoicing and cash | Invoice, payment, ageing | Invoices out and in, matching, payments, receivables, payables, cash cycle | Payroll is not connected | Monthly payroll total import into the wages categories |
| Maintenance | Breakdowns, services, spares | Machines, breakdowns, service schedule, spares on the ledger | Machine cost and life (for depreciation) | Two fields per machine |
| People | Roll call, skills, training | Roll call, clock import, skills matrix, training plan, induction | Overtime is not captured | Hours past the shift end from the clock file (already imported) |
| Utilities | Meters, bills | Meters, readings, utility and waste bills allocated from Bills in | Sub-meters by line are only as good as the readings | None |

## How the system knows a step is done

| Step | Done when | Who does it | What it writes |
|---|---|---|---|
| Fabric received | Goods received note | Fabric store | Critical path `fabrecv`, card to ready to cut |
| Fabric issued | Cut sheet issued by scanning rolls | Fabric store | `cutissue`, cutting starts to count |
| Cutting | Start tapped (ends the previous job at that table); finish tapped or implied | Cutter | Start time, finish, minutes against expected, `s16` |
| Sewing start and end | First bundle on and last bundle off a line | Line tablet | `s17a`, `s17`, hour scores tie to bundles |
| Quality inspection | Final audit passed | Quality | `s19`, unlocks shipment |
| Packed and booked in | Goods received from the line | Packing | `s18`, card to ready to ship |
| Dispatch | Shipment released at the gate | Gate | `s21` (dispatched quantity needed), card to shipped |
| Delivered | A person confirms | Despatch or sales | Job leaves the board, `actual_date` |

## Languages

Done for the tablets (English, Afrikaans, isiZulu, isiXhosa): a dictionary where the English wording is the key and anything untranslated shows in English. The three African-language wordings are a first draft and must be checked by a first-language speaker who works on a factory floor before they are relied on; where the floor says an English word (bundle, ticket) it is kept. For the whole app the mechanism extends the same way, but the real cost is not code: roughly 3,000 phrases across the pages, plus a speaker to check each language, so it is not worth doing for office screens (everyone reading them reads English). A realistic next step is the supervisor's pages (End of shift, Enter scores, Morning plan), a few hundred phrases.
