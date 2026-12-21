# Antex server review, December 2026

Scope: `artifacts/api-server/src/ax/**` and `lib/production-calc/src/antex.ts`, read against the bug classes in the BMA review of 20 December. Branch `antex-lessons-dec-2026`. No real worker or customer names appear here.

Severity: breaks / wrong answer / hurts / polish. Status: SAFE NOW (small, no decision needed) / NEEDS DECISION / LATER.

## Fixed on this branch (not findings)

- Overdue flag on jobs used the UTC day (`plan.ts`): now the South African day.
- Dates against `CURRENT_DATE` or `$1::date` on timestamps (`costing.ts` prices and margin, `purchasing.ts` scorecard, `quality.ts` NCR overdue and complaint date): now South African midnight.
- `/costing/products` ran two queries per product: now two in total. `/inbox` duplicate check ran two queries per row: now two in total. `/shift/huddle`, `/tv`, `/home` load the planning context once, not once per department or twice.
- Order cancel, line change: written in one transaction (half-written risk).
- Dispatch: a unit still in stock is the only one that can go on a note, so a second note cannot take it. Allocate: same guard, and a cancelled order or line is refused. `/dispatch/ready-orders`: the "has stock ready" filter now runs before the 200-row limit.
- Checklist slots: today's entries only (yesterday's late answer no longer hides today's slot).
- Job start: refused when the job or its order is on quality hold (CLAUDE.md asks for this; `docs/ANTEX_APP.md` updated).
- `PUT /settings/:key`: value checked against the shape of its default (check file `ax/settings.check.ts`). One reader for the minute rate (`minuteRateOf` in `ax/util.ts`) replaces three.
- `/dashboard/metrics`: three SQL aggregates, ported from BMA (same response shape).
- Public status link hit counter: pruned.

## Findings, not fixed

| # | Where | Class | Severity | Finding and proposed fix | Status |
|---|---|---|---|---|---|
| 1 | `ax/orders.ts` list (`LIMIT 600 ORDER BY created_at DESC`, status and late filters applied in JS) | Silent cut | wrong answer at scale | Old open or late orders beyond the newest 600 vanish from the list. Move the filters into SQL. The line query also has about nine correlated subqueries per line. | NEEDS DECISION |
| 2 | `ax/costing.ts` `jobCosts` `LIMIT 300` | Silent cut | wrong answer at scale | `/costing/margin` (90 days by customer) counts only the latest 300 finished jobs. Aggregate in SQL or raise with a warning. | LATER |
| 3 | `ax/packing.ts` READY_SQL (line, then job, then product), `ax/floor.ts` rejects (job, then product), job card (job, then product) | Same number, different answers | wrong answer | Piece weight is resolved in three orders. Pick one order and share it. | NEEDS DECISION |
| 4 | `ax/reports.ts` `lostReport.annualCost` (cost x 365 / days) against `pointValue` (`weeksPerYear` setting, 48) | Same number, different answers | wrong answer | Annual cost bases disagree by about 8%. Use the setting in both. | NEEDS DECISION |
| 5 | `ax/reports.ts` `/home` (`target: 85` fixed), `/tv` (first department's target for the factory), `planEfficiencyPct` setting | Same number, different answers | wrong answer | Three sources for the uptime target. Use the setting for the factory and `target_eff` per department. | NEEDS DECISION |
| 6 | `ax/defaults.ts` `minuteRate` (R3.342, no `est`), web Home tile and costing pages | Estimate not marked | polish | CLAUDE.md wants "est." and confirmation on site. The figure comes from Antex's benchmark, so it may be fine as a sourced figure: decide, then add `est: true` or leave. Saving a new rate from the web also leaves the old `basis` text next to it. Web files belong to the other agent. | NEEDS DECISION |
| 7 | `ax/engine.ts` `draftPlan` | Order of operations | wrong answer | Re-drafting turns draft jobs back to queued but does not merge split child jobs into the parent (only `discardDrafts` does), so repeated drafts multiply split jobs. `pickMachine` has dead code (`H > 1 && !best`). | LATER |
| 8 | `ax/orders.ts` order cancel | Order of operations | hurts | A running job is left running when its order is cancelled. Decide whether to stop it or warn. | NEEDS DECISION |
| 9 | `ax/packing.ts` allocate | Validation | wrong answer | A unit can be allocated to a line of a different product. Add a product match check. | NEEDS DECISION |
| 10 | `ax/packing.ts` dispatch | Race | polish | Holds are checked before the transaction, not inside it: a hold placed in the same second can be missed. Re-check in the transaction. | SAFE NOW |
| 11 | `ax/quality.ts` `PUT /lots/:id/dye-lot` | Missing history | hurts | Changes a traceability field with no history line. Add `event(...)`. Nothing in the web calls it. | SAFE NOW |
| 12 | Endpoints with no web caller: `GET /orders/groups` (only `scripts/antex/check-orders.mjs`), `PUT /quality/lots/:id/dye-lot`, `POST /plan/recalc` | Dead endpoint | polish | Static grep of web code against routes. `POST /inbox/ingest` is for the mailbox rule, by design. Remove or wire up. | LATER |
| 13 | `ax/orders.ts`, `ax/packing.ts`, `ax/floor.ts` writes | Validation | hurts | No upper bounds on quantities and kg: a huge number gives a numeric overflow error (shown as a 400, not a crash). Reject reasons and waste categories are free text, not checked against the masters. `QUOTE-<date>` is not unique. | LATER |
| 14 | `ax/orders.ts` `publicStatus` | Error handling | polish | The catch block swallows errors without logging. | SAFE NOW |
| 15 | `ax/packing.ts` `/finished/summary` `lastOut` | Speed | hurts at scale | Scans every dispatched unit on each call. Add a limit or an index later. | LATER |
| 16 | `ax/admin.ts` CSV export of `ax_dispatches` (`SELECT *`) | Data exposure | polish | Includes the base64 signature and signed copy. Leave them out of the CSV. | SAFE NOW |
| 17 | `ax/engine.ts` `loadCtx` | Speed | hurts at scale | The measured-speed query runs on every call, including each tablet poll of `/floor/machines`. A short cache (10 s) would help once run history grows. Not slow on the sample data (about 7 ms). | LATER |
| 18 | Garment backend still running in Antex (`dailyFacts.ts`, `lib/quarantine.ts`, `routes/jobs.ts`, `routes/rolls.ts`, `chain/index.ts`, `portal/index.ts`) | Date as UTC | polish | Several `toISOString().slice(0,10)` uses as "today". Not used by the Antex screens. BMA's `to_char` fixes for `mgmt/index.ts` and `portal/admin.ts` were not needed: Antex's `lib/pg.ts` already returns DATE columns as plain text. | LATER |

## Not done, with the reason

- BMA slow-request log (`lib/slowLog.ts`, `app.ts`): observability, not a fix. Skipped.
- LineTablet and `layout.tsx`: Antex has no `useLevel` anywhere, and its ax screens do not use `layout.tsx`. Nothing to change. The shell badge poll in `modules/ax/platform/Nav.tsx` (other agent's file) calls `/inbox?status=new` and `/quality/overview`: the inbox call is now cheap, so no lean badge route was added.
- Review of `hr.ts`, `care.ts`, `calls.ts`, the first half of `quality.ts` and the seed and sample files was only a skim (write guards and routes). Every write route checked has a write permission except the three view-only POSTs that do not write (`/costing/quote` without save, `/orders/parse`, `/packing/calc`) and the tablet login routes, by design.
- The concurrent dispatch guard inside the transaction was not proven under real concurrency (the second call was stopped by the earlier status check). The code path is simple and reviewed, not stress-tested.
- Timings: single runs on a small sample set, so only `/costing/products` (30 to 12 ms) shows a clear gain. The "after" server was freshly started, so most other timings are cold-start noise.
