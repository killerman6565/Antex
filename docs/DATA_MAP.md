# Data map: what is captured, where it goes, and what was an island

Written 21 November 2026 after an audit of what the app captures and who reads it. The rule it keeps: **a number is typed once, at the place it happens, and every screen that needs it reads it from there.** If a captured number has no reader, it is an island, and an island is either connected or removed.

## The spine

Everything hangs off one job (`orders.id`). Five threads run through it:

| Thread | Captured at | Read by |
|---|---|---|
| Money | Proposal (Costing), invoices out, bills in, payments, penalties | Job money card, after-costing, receivables and payables, cash cycle, order book |
| Material | Purchase orders, goods received, stock ledger, trims, cut sheets | Job flow, critical path, requisitions, after-costing, supplier scorecard |
| Work | Cutting starts and finishes, bundle scans, hour scores, stoppages, changeovers | Efficiency (one formula), job flow, prediction, cutting flow, End of shift |
| Quality | Receiving checks, in-line defects, bundle rejects, AQL audits | Quality insights, supplier scorecard, cost of poor quality, shipment block |
| Time | Critical path dates | Order list, job flow cards, prediction, handover waits |

## Connections made in this round (21 November 2026)

1. **Bills feed the factory minute rate.** The cost categories in Costing settings are now the same list Bills in allocates to. Average of the last N whole months of allocated bills (before VAT) is shown beside what was typed. It only recommends; a category follows the bills only when ticked. A utility bill also writes the meter reading, a waste bill the waste entry, so utility and waste cost are typed nowhere else.
2. **One minute rate.** It was worked out in four places (the calculator, the loss tree, downtime and quality cost in the browser, after-costing and the daily boards on the server). It is now one endpoint (`/api/costing/rate`) and one function; every consumer reads it, and the server side reads it through `effectiveFactory()`.
3. **The rate reaches the sales side.** Order book shows it as a chip; every job summary now has a money card: quoted value, invoiced, paid, owed, penalties, and what the job earns per standard minute after materials against what a minute costs the factory.
4. **Critical path and the job flow board are one record.** Records (fabric received, cutting finished, bundles on and off a line, goods booked in) date the critical path steps; a critical path date moves the card; moving a card dates the steps it passes. Nothing is typed twice.
5. **Cutting start ends the previous job.** One tap per job. The end is inferred; time taken is compared with an expected time; only a job well over is asked why.
6. **Maintenance spares and customer penalties** now appear as recommendations on the minute rate page when they are paid for and sit in no cost line.

## Islands that were already connected (the first look was too rough)

Supplier quality (roll inspections and visits) already feeds the purchasing scorecard. Customer terms, machines, reasons and planning efficiency already have one home each (Round 3). The stock ledger already equals roll balances.

## Islands still open, with the connection that would close each

| Captured | Read only in | Connection to make | Needs |
|---|---|---|---|
| Direct and indirect wages | Typed in Costing settings | Monthly payroll total into the wages categories | A payroll export (CSV) from whoever runs payroll |
| Machine purchase date | Maintenance | Depreciation category: purchase cost and years of life per machine, monthly total as a recommendation | Cost and life per machine (one import) |
| Sample rounds and outcomes (Styles) | Styles | Date the critical path sample steps from the sample outcome | Nothing: a mapping like the one built today |
| Customer approval of a sample (portal) | Portal | The critical path approval step takes the customer's decision | Nothing |
| Clock file lateness and absence | People | Cost of absence in rand at the minute rate, per line per month | Nothing |
| Needle log | Safety | Broken needle count into quality (a defect cause) | Nothing |
| Training plans | People | Training cost into the minute rate as a category | Cost per session |
| Value chain stage ages | Job flow | Stage times into prediction (replace the lead-time guesses with the factory's own) | Three months of real data |

## Rules for new data

1. Name the reader before adding the field. If nothing will read it, do not ask for it.
2. Capture at the moment it happens, on the screen the person is already using.
3. Prefer a start event to a start and an end: the end is the next start, the shift end, or the next step on the critical path.
4. Anything a bill, a scan or a record can say is never typed.
