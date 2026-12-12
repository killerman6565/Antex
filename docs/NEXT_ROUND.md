# Next round: make every module follow how a factory really works

**Superseded as the plan by `docs/ROUND3_PLAN.md`** (17 November 2026), which scopes this direction into phases. Kept for the decisions recorded under "Things already decided".

Written 17 November 2026 from what Wian said after Phase 9. Read `docs/SYNC_ERP_PLAN.md` for the original build, `docs/BUILD_LOG.md` for what exists, and `CLAUDE.md` for the rules.

## The idea

Sync is a good ERP and a good foundation for getting a product through a factory, but it does not recognise the manufacturing process: how people plan, how they measure, how the work really moves. Bundling is the example. Sync puts a job into production and takes it out. What actually happens is that the cutting room splits the job into bundles of 10 garments, and the bundles move, wait, get rejected, get split and come back. The system should follow that, which is what the bundle scans in Phase 5c began to do.

Do that for every module: **model the real process, measure it at the point it happens, and give an insight layer on top** (why it went wrong, who or what keeps showing up, what to do next). More analytics, more support for the person doing the job, a better process in each module.

## Worked example: asset care (Maintenance)

What Wian described, in his words reduced to a list:

1. **A QR code or barcode on every machine.** Scanning it opens that machine: its history, its next service, its spares.
2. **A mechanic scans the machine in and reports the fault**: which machine, what failed (from a failure-mode list), and who the operator was.
3. **Repeat offenders**: the same operator again and again, or the same machine again and again. Show both, by failure mode, by machine type, by line.
4. **Failure mode analysis** and a **logbook** per machine (every breakdown, service, move and part used).
5. **Preventative maintenance schedule** driven by the machine's barcode: due by date or by running hours, scanned off when done.
6. **Critical spares**: upload the list of critical spares with minimum levels, issue a spare to a breakdown (it is costed to the machine and the job), see stock levels and who is using what.

What exists now (Phase 6b): machines with asset numbers and moves, breakdowns reported from the line tablet and closed by the mechanic (minutes go into lost time), a service schedule, a downtime dashboard. The spares, the QR labels, the failure-mode list with analysis, the operator link and the repeat-offender views are the gap. Spares should reuse the items and the one stock ledger (a spare is an item of kind `spare`), so issuing one to a breakdown is a ledger transaction.

## The same treatment for the other modules (suggestions to confirm with Wian)

- **Cutting and bundles**: scan verbs on bundles (on, off, reject, split, lost, reissue, subset ticket), prediction by scanned bundles (method 1), where a bundle is held up.
- **Quality**: defects logged from the bundle scan, by operator and by operation, with the fix loop; supplier fabric quality and customer returns by reason on the insight page.
- **Planning**: the planning board extras still not built (vendor rows, styles to plan, periods, out-of-bounds, minute bars, write-back), and the prediction measured against real outcomes once there are some.
- **Purchasing and stores**: put-away, a picking list in the factory's layout, supplier performance on the insight page.
- **People**: efficiency by operator and by style, absenteeism measured, crews on a rotation (who is on which crew).
- **Finance**: foreign currency through the reports, bank file and reconciliation, a real accounting package link once the package is chosen.

## Things already decided (so they are not asked again)

- Hardware: generic Android tablets are the likely floor device, Zebra scanners are being looked at but nothing is chosen. Everything must work with a camera (QR and barcode) and with a keyboard-wedge scanner. Do not depend on one device.
- Accounting: Sage and Xero both, and the export layout must be easy to change.
- Currency: rand mainly, conversion with typed-in rates is enough.
- Invoices: draft or straight away is a setting (default straight away).
- eKanban Dispatch page: keep it; it is for replenishment orders.
- Names and data in the demo are all fictional.
- Shifts: every factory differs. Weekends, two or more shifts, 2 on 2 off, 4 on 4 off and night shifts must all be possible (they are, see the shift editor).
- Showcase: an internal showing on Thursday 20 November 2026 is low pressure; Wian wants the product fully developed, not rushed.

## Suggested order

1. Deploy what exists (Wian pulls it in Replit), read the migration box, fix what the real build shows.
2. Remove redundancy and join things up (a review pass over the whole code for duplicated helpers, the three places that format money and dates, the two ways of reading the shift calendar, and so on).
3. Asset care as described above.
4. The insight layer per module.
