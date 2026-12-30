# What is wrong today, with proof

Checked on 30 December 2026 on branch `antex-lessons-dec-2026`, on throwaway databases. "Repeats" means `scripts/antex/repeat-findings.mjs` shows it on demand. Files are under `artifacts/api-server/src/ax/` unless said otherwise.

## The five that matter most

1. **The app does not know Antex's products.** Of 2,554 real products, none has a weight, a speed, a recipe or a price. The 19 that do are sample products. Weight checks, yarn needs, reject %, waste, cost and finish dates all rest on those four facts. On day one, without sample data, a 2 kg reject showed knitting at **50.57%** against a 0.5% target. (C1, C2)
2. **All 47 knitting machines are set to one tape.** The set-up sheet asks for "Ends (tapes across the machine)", but no calculation uses it. If a machine makes 8 tapes at once, metres, speed, yarn and output can be out by 8 times, depending on how operators book. Ask Antex before anything else. (question 1, A8)
3. **Antex's two reject targets cannot both be right.** 10 kg a week and 0.5% only meet if one machine makes 2,000 kg a week. At 10 g a metre, 6 m a minute and 85% uptime, one tape makes about 127 kg a week, so 0.5% is about 0.6 kg, not 10. This is exactly what the client wants to discuss. (B1)
4. **Lost time in rand is probably double what it should be.** The R3.342 a minute was worked out over 47 machines and is charged on 92. If the R15.96m is the whole factory's cost, the true rate is about R1.62. (A9)
5. **After two years of work, a tablet refresh takes over 2 seconds and the orders list 11 seconds.** Both fixes are proven below. (A1, A2)

## Repeats on demand

| No. | What happens | Proof | Where | Fixed by |
|---|---|---|---|---|
| F01 | Drafting the plan twice, then discarding, **loses metres** from a split job | 120,000 m became 52,500 m | `engine.ts` `discardDrafts` puts a split of a split back into a parent it then deletes; `draftPlan` splits again without joining first | A3 |
| F02 | An old open order drops off the open list | Missing once 600 newer orders exist | `orders.ts` list: `LIMIT 600` runs before the open filter | A1 |
| F03 | Overdue, packed, not sent reads "On track" | risk is `on_track` | `orders.ts` list forces it when the stage is packed | A1 |
| F04 | An order sent 1% short never closes | 990 of 1,000 m sent, stage still running | no way to close a customer order short | A1 |
| F05 | Measured speed counts the nights | true 6.00 m a minute, measured 3.14 | `engine.ts` `loadCtx` uses clock time | A2 |
| F06 | Placing a job by hand drops the product's own speed | product 9.9, job got 6 | `plan.ts` assign calls `rateFor(ctx, code, null, dept)` | A4 |
| F07 | The plan runs through closed days | 2 days closed, finish moved 0 days | `ax_calendar` exists, nothing reads it and no page edits it | A5 |
| F08 | Yarn already issued is taken off twice | 15.75 kg issued to a counted job cut free stock by another 15.75 | `materials.ts` `NEED_SQL` ignores what was issued | A6 |
| F09 | Scrapped metres come back as ready to pack | 1,000 m scrapped, 1,000 m ready again | `packing.ts` void changes the unit only and books no reject | A7 |
| F10 | Lost time charged on 92 machines at a 47-machine rate | see above | `machinesCounted` is typed, not counted | A9 |
| F11 | Reject % compares rejects with what was **packed** that week, not made | 500 kg made, report says 0 kg good, so 100% | `reports.ts` rejects | A9, B1 |
| F12 | Metres per head are only written as a note | `lane` is empty | `floor.ts` output; tablet sends the heads as text | A8 |
| F13 | 999,999 m in one booking is accepted | answered 200 | `floor.ts` output | A8 |
| F14 | Cancelling an order leaves its job running | job still `running` with an open run | `orders.ts` PUT | A7 |
| F15 | A pack can be given to an order line for a different product | answered 200 | `packing.ts` allocate never compares the product | A7 |
| F16 | The server takes the same customer PO twice | 201 both times. The order screen does ask, so this is minor | `orders.ts` POST | A7 |
| F17 | Day and night shift reports show the same figures | both 1,056,699 m | `shift.ts` uses the whole day for both | A11 |
| F18 | The shift report cannot count calls for help | always empty | `shift.ts` reads `created_at`, the column is `raised_at`; the error is swallowed | A11 |
| F19 | Job cost charges the machine for nights | 996 minutes worked, 1,938 charged | `costing.ts` `jobCosts` | A2 |
| F20 | A save made with no signal gets the time the signal returned | pressed 40 minutes ago, stored as now | `floor/offline.ts` keeps `at` and never sends it | A8 |
| F21 | The time between two jobs is not recorded | 0 changeovers | nothing exists | B6 |

## Seen, not in the script

| No. | What | Fixed by |
|---|---|---|
| F22 | A wrong delivery note cannot be undone, and goods a customer sends back cannot be booked in | A7 |
| F23 | Knitting has stretch checks at 21:00 and 00:00 and there is a Day A and a Day B shift, but the calendar gives knitting one 498-minute day. Anything made at night counts as no planned time | A5 |
| F24 | Every product is in metres. 308 of the 309 tipped products are cut lengths ("145CM") and look like they sell by the piece | C3 |
| F25 | Tipped laces are made from braided cord, but nothing links the two orders | C4 |
| F26 | Yarn waste % goes negative or blank when returns are booked in a different week from the issue | B2 |
| F27 | The waste target shows only in Advanced mode, though the client asked about it by name | B1 |
| F28 | The proposal promises waste as "issued less used" at the end of a run. The app only counts what the floor writes off | B2 |
| F29 | Two readings of one gap: "5.7 points = R39,601 a week" next to "R187,735 a point a year", which is about R22,000 a week | A9 |
| F30 | Machine count is 110, 92, 47 or 8 depending on the page | A9 |
| F31 | Targets typed into pages: first pass 90/75, on time 90/75, attendance 95/90, load 85, uptime 85, wall screen 10 and 30 minutes | B1 |
| F32 | Three separate sums for how long a job ran (`engine.ts`, `masters.ts:61`, `costing.ts:122`), no two alike, and three different orders of choice for piece weight | A2, A10 |
| F33 | The plan is only worked out again when something changes, so "late" goes stale. This is also why `check-care` fails | A5 |
| F34 | Checks that ask for a value ("record the stretch") only offer OK or Not OK. A spreadsheet header row was loaded as a check | C6 |
| F35 | A job with no yarn issued shows yarn cost R0, so an 88.6% margin | A10 |
| F36 | Manual download says "every table" and gives 19 of 68. The nightly backup is fine: it holds all 68 | D5 |
| F37 | Labels default to 100 x 50 mm. The proposal promised 100 x 150. There is no run label with the piece weight, which Antex called non-negotiable | C7 |
| F38 | One home page makes 13 calls. The orders page loads the full list, then again for each department | D3 |
| F39 | Garment modules nobody uses are still mounted on the server: 27,500 lines of server and 58,300 of web, against 5,300 and 9,800 for Antex. 195 of 263 tables are not Antex's | D2 |
| F40 | The sample data contradicts itself: 90% uptime with 44 of 47 machines idle | E1 |
| F41 | Tablet: idle KM1 comes first, a job is called an "order", "Break down" is both a button and a stop reason, one-head machines show "per head", sign-in takes 8 taps | E2 |
| F42 | The customer status link sits inside the sign-in wrapper. It probably asks a customer to sign in once Clerk is on. Not tested | A12 |

## Speed, measured on two years of work

4,856 orders, 67,000 packs, 60,000 stops, 31,000 runs. Database statistics fresh. Best of three calls, except where shown as one.

| Call | Today | With both fixes |
|---|---|---|
| Orders, open list | 10.9 s | 0.14 s |
| Orders, all | 11.9 s | 0.13 s |
| Tablet refresh (`/floor/machines`, every 8 s) | 2.24 s | 0.008 s |
| Home | 2.28 s | 0.020 s |
| Planning board | 2.16 s | 0.007 s |
| Uptime | 2.29 s | 0.014 s |
| Job costs | 2.35 s | 0.18 s |
| Overproduction (one call) | 4.4 s | 0.014 s |

The two fixes: indexes on `ax_units(line_id)`, `ax_units(dispatch_id)`, `ax_units(packed_at)`, `ax_rejects(line_id)`, `ax_output(at)` and `ax_output(machine, at)`; and reading measured speeds from a small table instead of working them out over every run ever made, on every call. With 13 tablets refreshing every 8 seconds, today's version would not keep up. Limiting the stop search to two days before each run gives the same total in 0.26 s, a useful first step.

## What is good and should be left alone

Orders with paste-from-email and customer codes. The Gantt and draft-then-approve plan. Quality holds, which block start, issue and dispatch properly. The trace from yarn lot to order. The offline queue with safe repeats. The nightly backup and restore. Dispatch by scan, with its warnings. The four-language tablet. Do not rebuild any of these.

## Not tested

No real tablet, scale, Zebra printer, handheld or factory Wi-Fi. No sign-in with Clerk on. No Sage import. No first-language reader has checked the isiZulu, Sesotho or Afrikaans.
