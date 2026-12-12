# Antex app: feature plan with basic and advanced modes

Built from three pieces of research (all in `docs/research/`): a map of what the BMA and Argento systems already have, how narrow-fabric mills actually run, and a trace of every requirement from the transcripts and proposal against the app. Garment-only features (line balancing, cut plans, bundles, size matrices) are left out; the textile equivalents are machines per operator, run speed per head, beam yield, spool and box labels and the product set-up sheet.

## Two modes in every module

Basic is the shortest way from A to B: few fields, good defaults, one screen. Advanced adds the set-up that pays back later (more data captured, more checks, better reports). The switch is in the top bar (per device, Basic by default). Anything shown only in Advanced is wrapped in `<Advanced>` (`modules/ax/mode.tsx`). Basic never hides a step the factory cannot skip.

| Module | Basic (minimum) | Advanced (set up more, get more) |
| :--- | :--- | :--- |
| Orders | Customer, product, metres, due date. Repeat last order. Paste an email | Customer's own product codes, several lines with set-up grouping, delivery quote that nets finished stock, PO attachments, split delivery dates |
| Order inbox | One list, make order from it | Forwarding rule from the mailboxes, duplicate detection |
| Planning | Draft plan, approve, move jobs | Beam and yarn-lot matching, changeover cost, planned stops and maintenance on the board, what-if reshuffle |
| Tablet | Start, stop with a reason, output, finish | Measured set-up, numeric in-process checks with limits, call for help, offline queue, assign machines per shift |
| Quality | Reject with a reason | Inspection plans with limits, hold and release, non-conformance and corrective action, customer complaints, trace from spool to yarn lot |
| Care (maintenance) | Log a breakdown | Failure modes, running-hours and calendar services, spares, repeat offenders, planned versus unplanned downtime |
| Packing and labels | Weigh, print label | Piece-weight run labels, box x of y, QR, label templates per customer, ZPL for Zebra |
| Finished stock and dispatch | Stock list, delivery note | Dispatch against an order with a still-to-load list, count by scanning, customer status link, on-time-in-full |
| Raw materials and purchasing | Receive, issue, count | Dye lot and incoming inspection, yarn recipes per product, days of cover, purchase orders, supplier scorecard, stock take with approval |
| Costing | Minute rate cost of stops | Yarn price per kg, cost per metre, job cost against quote, margin |
| Reports | Today screen and six reports | Shift report and huddle, scheduled reports, export |
| People | Clock numbers and PINs | Skills matrix, attendance, shift roster |
| Admin | Export, Friday backup | Server backup with restore, audit read-back, factory calendar |

## Build order for this round

1. **Quality and traceability** (WP1): trace screen, hold and release, numeric checks, non-conformance and complaints, dye lot field, incoming inspection.
2. **Floor and care** (WP2): breakdown log and services, calls for help with escalation, planned or unplanned stop tag, tablet offline queue, supervisor machine assignment per shift, planned stops on the board.
3. **Order to dispatch** (WP3): dispatch against an order, per-order step tracker, customer codes, label content (QR, box x of y, piece weight, tare, logo), machine QR labels, scan to open, finished-stock count, delivery quote, customer status link, ZPL option.
4. **Materials, purchasing and costing** (WP4): yarn recipes, days of cover, yarn waste report, purchase orders and suppliers with scorecard, stock take with approval, yarn price and cost per metre, job cost and margin.
5. **Platform** (WP5): grouped menu that works on a phone, help buttons and glossary, Ctrl K finder, shift report and huddle, skills and attendance, server backup and audit read-back, Basic and Advanced applied across the existing pages.

## Left out on purpose

Machine sensors and vision defect detection, a full preventive-maintenance scheduler beyond running hours and calendar, imported efficiency or cost benchmarks (the vendor figures are unsourced: use Antex's own 85% and measure a baseline for about eight weeks), garment features.

## Questions only Antex can answer

Does Antex buy yarn by dye lot? Is finishing or dyeing done in-house? What is the real beam yield (the 20,000 m in the app is a placeholder)? What are the stretch and width limits per product? What does the extra-user price mean (per month or per year)?
