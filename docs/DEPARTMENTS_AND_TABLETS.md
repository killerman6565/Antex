# Departments and tablets

One list of who does what, so each department sees only its own work and each floor tablet is a set of big buttons. Written 29 November 2026 for BMA; Argento follows the same map where it has the module.

## The rule for every tablet

- One screen, no scrolling, no typing except a scan. The home screen is a grid of big picture buttons, one per job. Touching a button goes into that job one decision at a time and ends with a green tick (or a red cross and the reason).
- Built only from `modules/kiosk/tablet/ui.tsx` (Tile, TileGrid, PagedTiles, NumPad, ScanPanel, Done, Step) and the icons in `pic.tsx`. Every save carries who is using the tablet. Nothing on a tablet needs a mouse.
- Each tablet reuses the module's own server endpoints. A tablet never has its own copy of a rule.

## Departments

| Department | Desk work (menus) | Tablet | Station kind |
|---|---|---|---|
| Order management and costing | Orders, critical path, jobs at risk, costing proposals, production plan | none | none |
| Fabric store | Fabric stores module: stock, receive, issue, deliveries, returns, stock take | Fabric store | `store` |
| Trims store | Trims module: lots, receive, requisitions, shortages | Trims store | `trims` |
| Cutting | Cutting module: cut sheets, lays, bundles, recuts | Cutting table | `cutting` |
| Production (sewing lines) | Production robot: board, enter scores, End of shift, planning | Line | `line` |
| Quality | Quality module and the quality system in Order Management | Quality inspector (audits and checklists) and Examining table (bundle defects) | `quality`, `examining` |
| Maintenance | Maintenance module: machines, breakdowns, service | Workshop (mechanic) | `workshop` |
| Finished goods and despatch | Product stock, shipments | Packing station, Gate | `packing`, `gate` |
| Management | Everything: health check, Today, reports, settings, users | none | none |

The production plan (the planning board) is visible to everyone.

## What each tablet does

**Fabric store.** Receive a delivery (count, check, sign). Issue fabric to a cut sheet by scanning rolls. Return a roll (back to stock, or a defect to quarantine, or a remnant). Move a roll to a bin. Stock take (count a roll). Find a roll by scanning its label. Print labels (roll labels and bin labels). What is expected today.

**Trims store.** Same shape for trim lots: receive against a purchase order, issue against a requisition by scanning, return, stock take, find a lot by scanning, print lot labels, shortages.

**Cutting.** Pick the cut sheet. Start and stop laying. Start and stop cutting. Say why when a job runs over its expected time. Print the bundle tickets. Report a recut. A sheet waiting for fabric shows as such.

**Line (production).** Hourly output with big buttons, why an hour was short, start and stop a stoppage, report a machine breakdown, bundles on and off the line, quality at the line.

**Quality inspector.** A button for each audit and check: in-line audit, final AQL audit, measurements against the spec, fit and pre-production approvals, receiving checks. Order checklists: pick an order, pick a step, answer each question Pass or Fail. Raise a non-conformance. See what is open.

**Examining table.** Scan a bundle ticket, all good or some bad, how many, what was wrong, how bad.

**Workshop.** Machines waiting (oldest first), close a breakdown with what was done and the parts used, the service due list, report a breakdown, scan a machine.

**Packing and Gate.** Pick, carton by scan and weight, release a shipment.

## Roles and departments (users)

- A user has a role (administrator or standard) and one or more departments. An administrator sees everything. A standard user sees the modules of their departments, plus the production plan.
- Operators have no email: an account is a username and a password. A tablet account can also be tied to one station and then opens straight into it.
- Argento: departments are kept next to the role in Clerk (`publicMetadata.departments`). BMA: departments map onto the roles that already exist (`lib/permissionMap.ts`).

Server enforcement (refusing a request from the wrong department) is separate from this: the menus and tablets are filtered first.
