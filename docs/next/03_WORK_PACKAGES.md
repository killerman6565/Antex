# Work packages

One package is one session. Read `00_START_HERE.md` first for the rules and gates. F numbers point at `01_FINDINGS.md`. "Design n" points at `02_DESIGNS.md`. Server files are under `artifacts/api-server/src/ax/`, web files under `artifacts/fabric-wms/src/modules/ax/`.

Each one says **Why**, **Do**, **Trap** and **Proven when**. Next free migration number on 30 December: `0046`.

---

## Wave A. Right figures

### A1. Orders: nothing drops off, late means late, orders can close (M)
**Why:** F02, F03, F04, and the 11 second list.
**Do:**
1. Migration: the six indexes listed under "Speed" in `01_FINDINGS.md`. Add `ax_orders.closed_at` and `close_reason`, with an index on `due` for rows that are not closed and not cancelled.
2. Set `closed_at` when every live line is sent to within the tolerance (new target `close_short_pct`, 2%, est.). Do it in the same transaction as the despatch. Clear it if a note is cancelled or a line is added. Fill it for old orders in the migration.
3. The list filters open or closed **in SQL**, then by status, department and late, with a page size and a total. The 600 limit goes.
4. "Close short" on the order page, for each line or the whole order, with a reason. The order page and the customer's note both say what was not sent.
5. Risk: past the due date and not fully sent is **Late**, whatever the stage. Packed and late reads "Late, packed, waiting to go".
6. Home, Orders and the dashboards all take their late count from one function.

**Trap:** `status=open` is used by Home, Dispatch, the dashboards and OTIF. Search for every `/orders?` call. Drafts of this change that keep a JavaScript filter after the limit have not fixed it.
**Proven when:** F02, F03 and F04 say GONE. On a copy loaded with `volume.sql` the open list answers in under 0.3 s. The late count is the same on Home, Orders, Management and Stock.

Done (30 December): closed orders (`closed_at`) leave the open list in SQL; the list has pages and a total and no 600 limit; "Close short" for a line or an order, with reopen; past the due date and not fully sent is Late, packed included; sent within 2% (Settings, est.) counts as sent. F02, F03, F04 say GONE. On two years of made-up data the open list answers in 0.02 s (was about 11 s). Home, Orders and the dashboards count late from the same list rows. Not proved: how many of Antex's real old orders will need closing short on the day, and cancelling a delivery note (A7).

### A2. One measured speed, on working time (M, bigger model)
**Why:** F05, F19, F32, and the 2 second tablet refresh. Design 6.
**Do:** Write `runMinutes(run, stops, cal)` once, in `production-calc`, with tests for a night, a weekend, a stop across the end of shift and a head stop. Add `ax_speeds` and update it when a job finishes. `loadCtx`, `masters.ts:61`, `/reports/rates`, `/reports/heads` and `costing.ts:122` all use it. Backfill once at start-up if the table is empty. Remove the `operator IS DISTINCT FROM 'history'` special case from costing.
**Trap:** Keep the 30 head-minute floor for short test runs. If A5 is not done yet, use today's `Cal`; A5 will improve the answer without touching this code.
**Proven when:** F05 and F19 say GONE. `/floor/machines` answers in under 0.05 s on a `volume.sql` copy. Search finds one place that works out run time.

Done (30 December): one `runMinutes` sum in production-calc (working minutes less stops, head stops by share), tested for a night, a weekend, a stop across the end of shift and a head stop. Speeds live in `ax_speeds` (middle of the last 10 runs, updated when a job finishes); planner, product page, rates report, heads report, costing and uptime use the one sum. A speed more than twice or half the listed one waits to be accepted. The demo history now sits on its own zero-output job, so costing has no sample rule. F05 and F19 say GONE. `/floor/machines` answers in 0.013 s on two years of data (was about 2.2 s). Not proved: a speed per machine group (design 6 suggests it; kept per product until real runs show it matters).

### A3. A split job never loses metres (S)
**Why:** F01. This one silently loses customer orders.
**Do:** Before drafting again, join parts that a draft made back into their **first** parent, not the nearest one. Do it in one function used by both `draftPlan` and `discardDrafts`. Mark parts made by a draft, so a split the planner made by hand is left alone. Add a guard at the end of both: total metres for each order line before and after must match, or the transaction rolls back with a clear message.
**Trap:** Parts that have started are not drafts any more. Leave them.
**Proven when:** F01 says GONE. Drafting five times gives the same number of jobs as drafting once. A hand-made split survives a discard.

Done (30 December): draft splits are marked (`draft_part`) and joined back into the job they came from, by both draft and discard, with a metres-per-order-line guard that rolls the whole thing back. F01 says GONE; drafting five times gives the same 4 jobs and 120,000 m as once; a split made by hand survives a draft and discard. Not proved: a plan discarded after only some of its jobs were approved, on real data.

### A4. A job keeps the product's own speed when it is placed by hand (S)
**Why:** F06. Drag a job on the board and its finish date changes for no reason.
**Do:** `plan.ts` assign passes the product's own speed to `rateFor`, not `null`. Look next door: split, move, quote and the machine suggestions.
**Proven when:** F06 says GONE. Drafting and placing the same job by hand give the same minutes.

Done (30 December): the speed lookup finds the product's own speed itself, so placing by hand, quoting, suggestions and the planner agree. F06 says GONE. Not proved: nothing further.

### A5. Working time that matches the factory (L, bigger model)
**Why:** F07, F23, F33, and the failing `check-care`. Design 5.
**Do, one session each:**
1. `Cal` takes shifts and special days. Update `workStart`, `addWorkingMinutes`, `workingMinutesBetween` and `placeAroundBlocks`, with tests for a closed Monday, a two-shift day, a shift over midnight, and a shutdown.
2. Settings, Working time: shifts for each department, a year view of closed days, 2027 public holidays loaded, a shutdown as a date range.
3. The plan refreshes itself: when a page asks and the last working-out is over 10 minutes old, work it out again for that department, once, under a lock. Show "Plan worked out 3 min ago".
4. Fix the care check to compare to within a minute, not exactly.

**Trap:** Knitting's 498 minutes and the others' 552 were derived from a cost sheet, not from a shift. Keep them as the starting pattern, marked est. **DECIDE** question 3 for nights.
**Proven when:** F07 says GONE. A job placed on 15 December with a shutdown to 11 January finishes in January. `check-care` is fully green.

Done (30 December): shifts for each department, closed, short and extra days (2027 public holidays loaded) and the shutdown are set under Settings, Working time, and planning, uptime, speeds and job cost read them. The plan works itself out again when a page asks and it is over 10 minutes old. F07 and F33 say GONE; a shutdown to 11 January pushes a 15 December job into January (sum test). Not proved: real shift times for each department (question 3); Knitting still has one 498-minute day until they are given (F23).

### A6. Yarn already issued is not needed again (S)
**Why:** F08. Shortages appear that are not real.
**Do:** Need = recipe need for the metres left, less what has been issued to that job and not used yet, never below zero. One SQL piece used by the list, shortages, capacity and cover.
**Trap:** Used so far = recipe x metres made. A job that got too much yarn must not make another job's need smaller.
**Proven when:** F08 says GONE. Issue all of it: need for that job is 0. Issue half: need is half.

Done (30 December): each open job's need is its recipe for the metres left less yarn already issued to it (or to its warping job) and not used yet, never below zero; the list, shortages, capacity and cover use the one query. F08 says GONE. Not proved: issues booked against an order with no job are not taken off any job.

### A7. Undoing things properly (M)
**Why:** F09, F14, F15, F16, F22.
**Do:**
1. Void asks what happened: **wrong label** (the metres are ready to pack again), **scrapped** (books a packing reject with its weight and reason) or **unpacked** (ready again).
2. Cancelling an order or a line with a running job says so and asks: stop the job, or keep it going for stock. It never leaves a run open.
3. Giving a pack to an order line checks the product. A substitute needs a supervisor and a reason.
4. **Cancel a delivery note** with a reason: number kept, packs back where they were, order open again.
5. **Goods returned**: scan or choose from the delivery note. They come back on quality hold.
6. The server answers 409 on a repeated customer PO unless told to go ahead.

**Trap:** `packing/ready` already takes packing rejects off. If you book a reject **and** keep the void out of the packed total, check the sum once by hand.
**Proven when:** F09, F14, F15 and F16 say GONE. Send, cancel, send again: stock and order are right each time.

Done (30 December): voiding asks what happened (wrong label and unpacked are ready to pack again, scrapped books a packing reject); cancelling work on a machine asks to stop it or keep it running for stock; another product needs a supervisor and a reason; delivery notes can be cancelled (number kept) and goods returned go on quality hold; the server asks about a repeated customer order number. F09, F14, F15 and F16 say GONE; check-undo sends, cancels and sends again. Not proved: the supervisor permission check with real sign-in (no sign-in keys here; A12).

### A8. The tablet books what really happened (M)
**Why:** F12, F13, F20, and finding 2 (tapes across).
**Do:**
1. Send `heads: [{ lane, metres }]` and store one row for each head. The reports for heads read it.
2. A booking is checked against what is possible: minutes since the last booking x speed x heads x 1.5. Over that, ask "That is 40 hours of work in one hour. Is it right?" Over 10 times, refuse. Same for the counter.
3. Every queued action sends when it was pressed and what the tablet's clock said at sending. The server works out the real time from the two, accepts up to 24 hours back, and refuses the future. Let the set-up sheet queue too.
4. Add **tapes across** to the product and the run. Speed is metres of machine a minute. Metres made = machine metres x tapes. Ask for machine metres on the tablet and show both.

**Trap:** Step 4 is **DECIDE** question 1. Build steps 1 to 3 first. Until answered, tapes across is 1 and nothing changes.
**Proven when:** F12, F13 and F20 say GONE. Stop, wait, restart with no signal, then reconnect: the stop is as long as it really was. With 8 tapes across, 100 m on the counter is 800 m made, and the yarn need and reject % follow.

Done (30 December): head figures are stored one row a head; more than 1.5 times what was possible since the last booking is asked about and 10 times is refused; queued saves carry when they were pressed and the tablet clock, up to 24 hours back, and the set-up sheet and checklists queue too; tapes across is a product field (1 unless set), so speed stays metres of machine and metres made are machine metres times tapes. F12, F13 and F20 say GONE; check-tablet. Not proved: question 1 (what operators write down), and the tablet screens on a real tablet.

### A9. One minute rate, one machine count, one reject % (M)
**Why:** F10, F11, F29, F30.
**Do:**
1. The rate is **worked out**, not typed: yearly cost / (machines that count x minutes a week x weeks x efficiency). A tick on each machine says "counts in the rate". Show the sum on the page. Allow one rate for each department.
2. "What a point is worth" and "what the gap costs" use the same sum, shown for the same period.
3. One function gives the number of machines, and each page says what it is counting: "47 knitting machines", "8 running now".
4. Reject % = running reject kg / kg **made** (design 2), with coverage.

**Trap:** Do not halve anybody's rand figure quietly. **DECIDE** question 2 settles the rate. Until then keep R3.342 marked est. and charge it only on the machines it was worked out for. The proposal's R187,735 a point must still come out.
**Proven when:** F10 and F11 say GONE. Point value a week x weeks = point value a year. Knitting reject % on the test data is the same as a sum by hand.

Done (30 December): the rate is worked out from the yearly cost, the machines ticked "counts in the rate", their working time, weeks and efficiency (R3.342 on 47 knitting machines, R187,735 a point). A machine that is not ticked has lost minutes and no rand, and a department with no rate has no machine cost ("Cannot say"). A department can have its own yearly cost, and all its machines can be ticked at once. Reject % is running kg over kg made, with set-up and rework apart and coverage shown; the weekly cap is Monday to Sunday. F10, F11, F29, F30 say GONE. Not proved: question 2 (whether R15.96m is knitting only), so the knitting ticks are an assumption.

### A10. One weight, one cost, and "cannot say" (S)
**Why:** F32, F35.
**Do:** `weightFor(job, line, product)` in one place: this run's sample, then the order line, then the product. Costs, reject %, packing, labels and yarn use it. A job with a recipe and no issue uses the recipe's yarn cost, marked est. With no recipe the margin reads "Cannot say: no recipe".
**Proven when:** the same roll shows the same weight a metre on the tablet, packing, label and report. No screen shows a margin without a yarn cost.

Done (30 December): one order of choice for the weight a metre (the run's sample or a figure set on the job, then the order line, then the product) on the job card, tablet, packing and reports; jobs no longer copy a weight until one is measured. A job with no yarn issued is costed from the recipe and marked est.; with no recipe or no price it says "Cannot say" and shows no margin. Also fixed two faults seen on the way: the sample booked yarn issues with a plus sign, and metres printed as "m m". F32 and F35 say GONE. Not proved: the sum against a real roll on a real scale.

### A11. The shift report counts its own shift (S)
**Why:** F17, F18.
**Do:** Use the shift's own start and end from A5. Read `raised_at`. Remove the empty catch, and show "Could not be read" if a part fails. Search for other `catch { ... = null }` in `ax/`.
**Proven when:** F17 and F18 say GONE. Day + night = the whole day.

Done (30 December): a reporting day runs 24 hours from the first shift's start; day and night split it with nothing counted twice (one shift: night starts 12 hours on). Help calls are read from raised_at. A part that cannot be read says so and the report cannot be signed until it can; the other silent catches were narrowed or logged. F17 and F18 say GONE. Not proved: with a night shift actually typed into Settings on a real floor.

### A12. A dry run with sign-in on (M)
**Why:** F42, and nobody has ever run this with `DEMO_MODE=0`.
**Do:** Run it with Clerk test keys. Walk each role. Move the customer status page outside the sign-in wrapper. Check that a supervisor for knitting cannot plan weaving, that a packer cannot see prices or costs, and that a signed-out call to every `/api/ax` route is refused. Write a script that lists every route and its permission.
**Trap:** The older garment routes are still mounted. Test that they refuse too, until D2 removes them.
**Proven when:** a table of route by role is in `docs/`, checked by script, with no surprises.

Done (30 December): sign-in was switched on against a stand-in for Clerk (our own signing key and account list). All 285 Antex routes refuse a signed-out caller and an account with no role; no role reaches a route it lacks; packing, tablet, stores, despatch and look-only are sent no price or cost; a knitting supervisor cannot plan weaving; the older routes refuse signed-out callers. The customer status page now opens with no sign-in. Added because nothing existed: Settings, Sign-ins (accounts, roles, departments). `docs/ROLE_ACCESS.md` is the table. Not proved: the sign-in screens and the Sign-ins screen against real Clerk keys.

---

## Wave B. What the client asked for

### B1. Targets in Settings (M)
**Why:** the client's email, F27, F31. Design 2.
**Do:** `ax_targets`, `pickTarget` with tests, the Targets page with "what you really did", and the check that two targets agree. Replace every typed-in target (search the web module for 85, 90, 75, 95, and `reports.ts` for the wall screen's 10 and 30 minutes). Move the old settings into the table, all marked est. Put yarn waste in Basic mode.
**Trap:** last month's report must keep last month's target.
**Proven when:** change knitting's reject target once, and the tablet, report, dashboard and Home all show it. A search finds no target typed into a page.

Done (30 December): all targets live in one table (`ax_targets`), edited on Settings, Targets (in Basic mode), with the record of the last 4, 8 and 12 weeks beside them, a best quarter button, and the two-targets-disagree sentence. `pickTarget` and `judge` are in production-calc with tests. Reports, dashboards, Home, the wall screen and the tablet read them; a changed target counts from today, so earlier periods keep theirs. The yarn waste report is now a Basic report. `check-targets.mjs` (20 checks) is in the gate. Not proved: the starting figures are not agreed with Antex (all marked est.); the Zulu and Sesotho tablet words are unchecked; the yarn waste record is only as good as the waste weighed, and the sample data has more waste than issued in some weeks (E1).

### B2. Yarn balance (M)
**Why:** F26, F28. The proposal promises "issued less used" at the end of a run. Design 2.
**Do:** At finish, the tablet asks the setter to weigh what is left and return it. Reports, Yarn waste shows the balance by department, job and material, in kg and rand, with "not explained" first. `reports.ts` waste and `materials.ts` waste become one.
**Trap:** count only finished jobs. Never show a negative %.
**Proven when:** 100 kg issued, 10 returned, 85 packed, 2 rejected, 1 of waste weighed gives 5.6% waste with 2 kg not explained.

Done (30 December): finishing a job on the tablet lists what was issued and books the weighed leftovers. Reports, Yarn waste is now the balance (issued less returned = good packed + rejects + waste + not explained) by department, job and yarn, with rand where priced; the two old waste reports are one. `check-yarn.mjs` walks the worked example to 5.6% and 2 kg not explained. A job only counts once its order line is finished and packed, because packs belong to the line. Not proved: the split of not explained between yarns is by weight (est.); waste weighed with no job cannot be given to one; the sample data has too few issues to say much (E1); the Zulu and Sesotho words are unchecked.

### B3. Warehouses and sending stock to Cape Town (M, bigger model)
**Why:** the client's email. Design 3.
**Do:** The migration, the `ax_line_sent` view, and replace every `'dispatched'` sum with it. Settings, Stock places. "Send to Cape Town" on Dispatch with a transfer note. Stock shows Total, Durban, Cape Town.
**Trap:** do the view first, with no change in behaviour, and get every check green before adding warehouses.
**Proven when:** scan 3 boxes to Cape Town: Durban down, Cape Town up, total the same, value the same. A held box is refused.

Done (30 December): every note now has lines and the one view `ax_line_sent` is the only place "sent" is worked out (backfilled, old and new sums matched). Settings, Stock places; Despatch, To Cape Town with a transfer note; Stock shows each place and a total that does not change when goods move; cancelling or bringing boxes back reverses the moves. `check-places.mjs` proves the four points above, including a held box being refused. Not proved: the printed transfer note on paper; the sample-data clear with a transfer on it.

### B4. The agent's despatch note, by quantity (M)
**Why:** the client's email. Design 3.
**Do:** Dispatch, "Agent note": customer, their note number, day it left, lines, optional order. Tab and Enter are enough. Prints an internal note. Cancel works as in A7.
**Trap:** pieces and metres (C3) in one table. Always store the unit.
**Proven when:** five lines typed in under a minute. Stock is down by exactly that. The linked order closes. The same note number again is refused with a link to the first.

Done (30 December): Despatch, Type an agent note (`/dispatch/agent`): customer, their number, day it left, lines, optional order; Enter on a quantity starts the next line. The order closes, the same number is refused with a link, below nothing asks first, goods brought back and cancel reverse it, and tracing a box lists the notes that took its product. `check-agent.mjs` (20 checks) and a keyboard run of five lines. Not proved: that a person types five lines in under a minute (only a script has); the printed note on paper.

### B5. The agent's count (S)
**Do:** Type the count beside the balance, see the difference in metres and rand, give a reason, a supervisor posts it. The first count is the opening stock. Print a blank count sheet to email to the agent.
**Proven when:** the balance equals the count, and the history shows who posted it and why.

Done (30 December): Finished stock, Count Cape Town: balance beside the count with the difference in metres and rand, reason required, posted by a supervisor or above, history with who and why, blank (blind) count sheet. `check-agent.mjs` shows the balance equals the count. Not proved: the printed sheet on paper.

### B6. Changeover times (L)
**Why:** the client's email, F21. Design 4.
**Do, one session each:**
1. `ax_changeovers`, filled by finish, set-up and first output. Pure function for waiting, setting up and size, with tests.
2. The tablet: a timer from "Job finished" to "First good metre", "Start set-up" and a reason when it runs over.
3. Reports, Changeovers tab, and a hatched block on the board. (bigger model)

**Trap:** no next job is not a changeover. Take nights and breakdowns out. A "Changeover" stop becomes the changeover and is not counted twice in lost time.
**Proven when:** F21 says GONE. Finish at 14:00, set-up at 14:20, first metre at 15:05 gives 20 + 45 = 65. The same over a night gives working minutes only. Lost time does not go up when the operator also pressed Stop.

Done (30 December): `ax_changeovers`, filled by finish, start, the set-up sheet and the first metres. The tablet shows the clock with Start set-up, and asks why past one and a half times the target (five reasons, editable under Reasons). Reports, Changeovers tab; a hatched strip on the board; a Home tile. F21 says GONE; `check-changeover.mjs` (18 checks) and calculation tests cover 20 + 45 = 65, the night, breakdowns and the Changeover stop. Not proved: with an operator on a real machine; a loom with two jobs on different heads has no end-to-end check; the new tablet words in Afrikaans, isiZulu and Sesotho need a first-language reader.

### B7. The plan learns from real changeovers (S)
**Why:** 60 and 90 minutes are guesses, on every job in the plan.
**Do:** `changeoverFor(from, to, dept)`: middle of the last 10 of that size once there are 3, else the target. The job panel says "Changeover 45 min, from the last 8".
**Proven when:** after three 40 minute changeovers the next similar job is planned with 40.

Done (30 December): the planner uses the middle of the last ten changeovers of the same size in the department once there are three, else the target or the department figure; the job panel says which. `check-changeover.mjs`: after three of 40 minutes the next is planned with 40 and the board leaves that gap. Not proved: with real history.

### B8. Antex's own words (S) DECIDE question 8
**Do:** `words.ts` and Settings, Words (design 9). Change "Dispatch" to "Despatch" on screen now. The rest waits for the meeting.
**Trap:** four tablet languages. A changed word needs all four, and a first-language reader.
**Proven when:** change "Reject" to "Scrap" once, and the menu, tablet, report and print all follow.

Done (30 December): "Dispatch" reads "Despatch" on screen and in messages; addresses and database names are unchanged. `lib/words.ts` with Settings, Words overrides 12 words on menus, headings, buttons, table heads, the English tablet and print headings. Seen in the browser: Reject changed to Scrap on the tablet, report, quality page and Home. Not proved: every sentence inside a page follows (only the shared parts do); the other tablet languages keep their own words and need a first-language reader; which words Antex wants (question 8).

---

## Wave C. Real data in

### C1. "The app knows 62% of what it needs" (M)
**Why:** finding 1. Design 8. The most valuable page before a pilot.
**Do:** the score, the busiest-first list for each missing fact with the box to type it in right there, and one line on Home until 90%.
**Proven when:** on Antex's real lists with no sample data it reads close to 0% and lists the right products. Fill one in and it moves.

Done (30 December): Settings, What is missing, with a box to type each figure in, and one line on Home until 90%. Checked with sample data cleared and an order for four real products: close to 0%, busiest first, and it moves as each fact is typed. A speed or "tapes across" now counts only when somebody changed or confirmed it. Not proved: the three-packs suggestion on real weights; with no orders yet it says there is nothing to check (no Fusion production history was imported).

### C2. Paste it in from Excel (M)
**Do:** one paste box for weight, speed, tapes across, price, packaging, piece length and recipe. Shows what it understood, what changes from what, and which lines it could not match, before saving. Accept the weight learnt from packs with one tap. Undo the last import.
**Trap:** decimal commas, "2,5" and "1 000". BMA's `lib/production-calc/src/show.ts` `readNumber` already handles them. `POST /products/bulk` reports the number asked for, not the number changed. Fix that.
**Proven when:** 200 lines paste in, 3 bad ones are named, undo puts everything back.

Done (30 December): one paste box (Settings, Products and What is missing) replaces the CSV import. Checked: 200 lines with 3 bad ones named, decimal commas and "1 000", nothing saved until Save, undo puts everything back and leaves what was changed since. Bulk change now reports what really changed. Not proved: a paste from their own Excel file.

### C3. Products sold by the piece (M) DECIDE question 4
**Why:** F24. 308 tipped products. Orders, labels, stock and Sage would all be wrong.
**Do:** `unit` is `m` or `each` (the column allows it already). Add `piece_len_cm`, read from the code ("145CM") as a suggestion for a person to accept. Order, pack, stock and price in pieces. Work out cord metres as pieces x length. Weight check in grams a piece.
**Trap:** every sum that adds metres across products. Show pieces and metres apart. Never add them.
**Proven when:** order 1,000 laces of 145 cm: the label says pieces, the cord need says 1,450 m plus allowance.

Done (30 December): Settings, Products, "Sold by the piece" and the length of a piece. Nothing changes until a person accepts: the codes that carry a length are offered to be looked at. Orders, order pages, job card, packing, labels, stock, despatch notes, the Cape Town note and count work in pieces; the plan, yarn and output stay in metres of cord; pieces and metres are never added together. Checked: 1,000 laces of 145 cm give 1,450 m of yarn need, the label says pieces, and rand use the price per piece. Not proved: a real label on their printer, and whether they sell by the piece or the pair (question 4; a pair would need its own setting).

### C4. Made from another product (M)
**Why:** F25.
**Do:** a "made from" line on the product (cord, and how much). Ordering laces makes the cord job in braiding too, linked and due first. The order's steps show both.
**Proven when:** late cord turns the lace order amber, and says why.

Done (30 December): a product can be "made from" a cord (Settings, Products; 267 laces whose code matches a cord are offered to look at and accept). Ordering one raises the cord job, due a packing lead and a day earlier, and the plan starts the lace after it. Changing quantity or date, cancelling and closing short carry the cord job along. The order shows a Cord step; a late cord turns the order amber and names the job. Checked: all of the above on sample data. Not proved: how much cord one lace really takes (starts at the piece length), and that cord is never taken from stock instead of braided (if it is, cancel the cord job). Factory output counts cord and lace as two operations, so both appear in braiding's metres.

### C5. One home for each fact (M)
**Why:** the owner's main request. Design 1.
**Do:** close the second editor for recipes, prices and reasons. Turn the old place into a link. Every setting change goes to the history. Delete settings that nothing reads.
**Proven when:** a script lists each fact and the routes that write it, and every fact has one.

Done (30 December): `scripts/antex/check-homes.mjs` lists each fact (product figures, recipe, yarn price, reasons, settings, targets), where it is edited and every route that writes it, and fails if another appears. Removed: the second recipe route and the second reason route (the "planned stop" tick is now on Settings, Reasons). The recipe is still edited under Stores, Recipes, where the stock controller works, with a link from the product in Settings. Every change to a setting, list, machine, person or price is now in the history with old and new values. No setting was found that nothing reads. Still without a screen: the two tool-call escalation times (callEscalateMin1 and 2).

### C6. Checks that record a number (S)
**Why:** F34. Stretch is the measure of elastic.
**Do:** a check can ask for a number with a low and a high limit, by product where it differs (stretch %, recovery %, width in mm, grams a metre). Out of limits asks for a second reading, then offers a hold. Remove the header row that was loaded as a check. The drawcord check does not belong on a knitting machine.
**Proven when:** a stretch of 60% against 80 to 100 turns red on the tablet and shows in Quality with its trend.

Done (30 December): the timed "Machine stretch" check now asks for the number, at Antex's own times (9:00, 12:00, 21:00, midnight), with the limits for the product or department. Outside the limits it asks for a second reading, then for a reason or a hold. Recovery % added for knitting and weaving. The header row is deleted and the drawcord check moved to braiding. Tablet checks and the trend now show in Basic mode. Checked: 60% against 80 to 100 turns red, opens a problem report and shows in Quality. Not proved: the real limits (all starter limits are est. until Antex gives theirs), and the new tablet words in Afrikaans, Zulu and Sotho need a first-language reader.

### C7. Labels as promised (M)
**Why:** F37.
**Do:** 100 x 150 mm is the default. **Run label**: product, job, machine, grams a metre and a QR code, printed at set-up sign-off. Packing scans it and the weight and target fill in. Machine labels with a QR code. A yarn lot can be received by scanning.
**Trap:** Zebra ZD230 printers dropped off the network under Fusion for three months. Print through the browser first, test on the real printer, and keep a "print again" list.
**Proven when:** scan a run label at packing and nothing needs typing except the scale reading. **Not proved until a real Zebra has printed it.**

Done (30 December): 100 x 150 mm is the default, on existing data too. The run label (product, job, machine, grams a metre, QR) prints from the set-up sheet once signed and from the job card. Scanning it at Packing opens the line with packaging, metres, weight a metre and target weight filled in, so only the scale reading is keyed. Machine labels open that machine when scanned. Receive raw material takes a scan of the material code or of a lot label. Packing has "Print a label again" for the last 12. Checked: the three 100 x 150 layouts render without overflow in the browser. Not proved: a real Zebra ZD230 (neither browser printing nor ZPL has been printed), and scanning with their scanner.

### C8. Sage codes (S)
**Do:** `sage_code` on customers and products. Load Sage's lists by CSV, suggest matches by name, a person accepts.
**Proven when:** 453 customers match in one sitting, and the unmatched are listed.

Done (30 December): Settings, Customers and Products have "Match Sage codes": paste or load Sage's list, ticked matches for the same code or name, unticked ones for names that are only alike, one save, and the unmatched listed and downloadable. Checked on all 459 customer records against a made-up Sage list with legal endings, capitals, slips and gaps: 410 same name, 40 offered as alike, 450 of 450 suggestions right, 9 listed as unmatched, under a tenth of a second. Not proved: against their real Sage export (the column names and how their names differ are unknown).

### C9. The Sage file (M) DECIDE question 6
**Design 7.** Do not start without their template and one real example.
**Proven when:** Antex imports one real delivery note into a test company in their Sage. Nothing less counts.

Not built (30 December), on purpose: we do not have their Sage import template or an example file (question 6), and a made-up layout would only look finished.

---

## Wave D. Smaller and quicker

### D1. Gates that tell the truth (S)
**Why:** `tc-diff` fails on nothing, so people learn to ignore it.
**Do:** sort the members of printed types before comparing. One command, `node scripts/antex/check-all.mjs`, that makes a throwaway database, starts the API, runs every Antex check at once and stops it all. Look at BMA `scripts/ci/run-server-checks.mjs`.
**Proven when:** green on a clean tree, red when one plus becomes a minus.

Done (30 December): `node scripts/antex/check-all.mjs` runs the types, sums, small checks and every API check on throwaway databases, all green in under a minute. The type gate now sorts object members, so it no longer fails on print order; API baseline is 0 errors. The drifting care check (A5 step 4) is fixed. Not proved: that a changed sign turns it red (the sum tests cover the pure sums).

### D2. Take the garment system out (L, bigger model)
**Why:** F39. 85,000 lines, 195 tables and a 5.3 MB server file that Antex does not use, but that can still break and still answers calls.
**Do, one session each:**
1. Tag the repo. Unmount every route that is not Antex's or shared. Walk the app.
2. Move what `ax` borrows into its own folders. Server: `authorization`, `demo`, `docNumbers`, `logger`, `pg`, `tabletPin`, `purchasing/util`. Web: `components/erp`, `confirm`, `orderForms`, `permissions`, `printKit`, `code128`, `qr`, `help-tip`, `error-boundary`, `skeleton-rows`, `page-suspense`, `lazyRetry`, `erpApi`, `brand`. Delete the rest.
3. One new starting migration for new databases with only the tables in use. Databases that exist keep theirs.
4. Delete docs that describe the garment system.

**Trap:** user accounts, roles, idempotency and backups are shared. Keep them. Never drop a table on a database that holds real work.
**Proven when:** every check is green on a new **and** on an old database, and the server file is under 2 MB.

Done (30 December): about 102,000 lines gone. All gates green on a new database and on one seeded by the old build (272 tables, nothing dropped). A normal start reads 1.8 MB (index file 87 kB; the 442 kB of product masters only on a first start; 2.2 MB in all); `check-all` now fails above 2 MB. The server is minified with source maps. One starting migration, `0000_shared.sql`, plus the Antex ones. The CI type check now fails the build. The state before is commit `f3516aa` (GitHub would not take a tag). Not proved: a republish on Replit with real Clerk sign-in.

### D3. Fewer calls (M)
**Why:** F38.
**Do:** Home gets one call. The order page's department counts come with the list, not from five more lists. Lists, settings and permissions are fetched once at sign-in, kept, and checked with an ETag. The tablet asks "what changed since" rather than the whole floor.
**Proven when:** Home is 3 calls or fewer. The orders page is 2 or fewer. An idle tablet moves less than 1 kB a refresh.

Done (30 December): reads made at the same moment go as one request (`/api/ax/batch`), each part behind its own permission; a part that has not changed comes back empty. Single reads are answered 304. Department figures come with the order list. Measured: Home 16 calls to 2, Orders 14 to 2, idle tablet about 16 kB to about 300 bytes a refresh (2 kB when something changed). The tablet checks the hash rather than asking "what changed since". Not proved: on their factory Wi-Fi.

### D4. Lists send only what the screen shows (S)
**Do:** paging and named columns for orders, products, job costs (156 kB on two years) and speeds (439 kB).
**Proven when:** no list call is over 40 kB on a `volume.sql` copy.

Done (30 December): measured on every screen against two years of made-up work, the largest list is now 39 kB (lookups and materials). Before: orders for the dashboard 626 kB, speeds 521 kB, job costs 162 kB, order list 66 kB, overproduction 55 kB, setup gaps 45 kB. Orders, speeds, job costs and overproduction are paged; tiles, Home and dashboards read a server summary. Fixed on the way: overproduction counted only the first 200 lines; Home's late-order links opened every open order. Not proved: with their real order volume.

### D5. A nightly "does it all add up" (M)
**Why:** the best protection against another list like `01_FINDINGS.md`.
**Do:** after the backup, check: packed is not more than made by more than the tolerance. Metres on each order line = the sum of its jobs. Sent = the delivery lines. Yarn on hand = its ledger. Cape Town balance = its moves. No run is open on a finished job. No machine is over 100% uptime. The last backup is under 26 hours old. Settings, Health shows the list with links. The manual download gives all tables, not 19.
**Proven when:** break each one by hand in a throwaway copy, and it is named by the morning.

Done (30 December): eight sums, run nightly after the backup and on a button (Settings, Health), with a line on Home for administrators. `scripts/antex/check-health.mjs` breaks each one and sees it named. The full download now has every table. Uptime cannot pass 100% from data alone (overlaps are merged), so that check also looks for one head running two jobs at once. The check found two faults in the sample data (yarn issued but not taken off its lot; history laid over real runs), both fixed. Not proved: the 02:00 run on the hosted server.

### D6. One year on (S)
**Do:** archive nothing. Confirm that all Antex pages stay under 0.5 s on two years of data and keep it that way: add a speed check to `check-all` using `volume.sql`.
**Proven when:** removing an index turns it red.

Done (30 December): `check-volume` loads two years into a copy and fails on a read over 500 ms, a list that sends more than 16 kB (or holds over 128 kB of text, or goes uncompressed) or more than 160 database round trips. (The size rule first measured uncompressed text at 40 kB. With the busy sample of E1 the plan board is 95 kB of text but 11 kB sent, so it now measures what is sent.) Dropping the packed-units index turns it red. Fixed: recipes 2.4 s (one query per product), job costs 589 round trips to 18. Nothing is archived. Not proved: speed on the hosted database, which adds delay to each round trip.

---

## Wave E. Look and feel

Use BMA's `docs/UI_RULES.md` and `docs/next-level/02_LOOK_AND_FEEL.md`. The rules that matter here: every page opens with its answer in a sentence. One main button. Colour only means status, and brand green never means "fine". Four text sizes, nothing under 12 px. Touch controls of 48 px on the floor. The first row of data shows without scrolling.

### E1. Demo data that adds up (M) before the January meeting
**Why:** F40. The client will do the sums in their head.
**Do:** rebuild the sample from the machines up: shift minutes x uptime x speed = metres, metres x weight = kg, rejects and waste as a believable share. Four weeks ending on the **last working day**, so it is right the day after a shutdown. Include Cape Town stock, two agent notes, a dozen changeovers, one late order with a clear reason, and one yarn shortage.
**Trap:** sample rows stay labelled, and clearing them still works.
**Proven when:** D5's checks pass on it. Uptime, metres and rand agree on Home, Management, Reports and the wall screen.

Done (30 December): the sample is built from each machine's own working hours (`ax/sampleFactory.ts`). All eight nightly checks pass on it; uptime, metres and lost time agree across Home, Management, Reports and the wall screen (the wall screen's figure is today's and now says so). One late order (its loom is down), one short yarn, Cape Town stock with two agent notes, about 200 changeovers. Clearing leaves only the real masters. Fixed on the way: clearing could wipe a real product weight or material minimum; the scanned run label could miss its line once more than 300 lines existed; make-to-stock orders counted as missing a date. Not proved: that the speeds, weights and calendars behind the figures match Antex's factory (they are estimates until measured); the Management "Metres" figure overflows its box (E4).

### E2. The tablet, from the operator's side (M)
**Do:** my machine first, then running, then the rest. "Job", not "order". One "Stopped" button. Choosing "Breakdown" there also calls the workshop, so nobody presses two. No "per head" on a one-head machine. Badge scan to sign in, PIN as the spare way. The last three reasons used on this machine come first. Big number pad everywhere. "Saved" stays on screen long enough to be seen.
**Proven when:** the operator script below takes 25 taps or fewer, and works with gloves on.

Done (30 December): the operator script is `scripts/antex/walk-operator.mjs` (sign in by badge, open my machine, stop and restart, book metres, reject, waste, finish; then a breakdown and its repair). It takes 19 taps, everything tapped is at least 48 px, "Saved" shows after each save and the workshop is called by the breakdown. Not proved: with real gloves on a real tablet, a real barcode scanner, or the new isiZulu, Sesotho and Afrikaans words (first drafts). The badge is not account security.

### E3. The supervisor's morning (M)
**Do:** the department page answers five questions in this order: what is late and why, which machines have nothing next, who is not here, what broke or is on hold, what must change over today. Each line has one button that fixes it. "Draft the plan" shows what would change before it changes anything.
**Proven when:** the supervisor script takes under three minutes.

Done (30 December): Shop floor, Morning check. `scripts/antex/walk-supervisor.mjs` shows its late count and idle machines agree with the planning board, every late line has a reason and a fix, and drafting changes nothing until "Make the draft". Not proved: the three minutes, which needs a real supervisor with their own department.

### E4. The owner's page (M)
**Do:** Management becomes one page: **Are we delivering on time? Are we losing money, and where? What needs me today?** Each figure opens "How this was worked out" with the sum, the period, the target and the coverage. Last week against the four weeks before.
**Proven when:** every figure on it can be redone by hand from its panel.

Done (30 December): Overview, Management is now that one page, with a panel on each figure. `scripts/antex/walk-owner.mjs` shows each figure agrees with the report it comes from and the sums add up, at 1400 and 390 px. The old "Metres, 7 days" tile that overflowed is gone. Not proved: that the owner finds these the right questions, and the rand figures, which rest on an estimated minute rate and on sample lot prices.

### E5. Every page opens with its answer (M)
**Do:** the shared page head on orders, planning, stock, materials, quality and reports. Chart text of 12 px or more (40 are smaller today). On a phone, tables become cards and stop at 20 rows with "Show more" (the rejects page is 13,000 px tall today). Order steps carry department names and the **Set-up** step the proposal showed, not "Main". "PO PO89648" loses one PO.
**Proven when:** walked at 1400, 1024 and 390 px, with no sideways scroll and no control under 40 px.

Done (30 December): `scripts/antex/walk-pages.mjs` walks 39 pages at 1400, 1024 and 390 px in Basic and Advanced: no sideways scroll, nothing to press under 40 px below 1100 px wide, no text under 12 px, no list showing more than 20 cards at once on a phone. The same run over the order, job card, despatch note, settings, tablet and wall screen pages is clean. Orders, planning, finished stock, raw materials, quality and reports open with their answer in a sentence. Not proved: the 40 px rule on a 1400 px desktop (mouse sizes are kept there), the printed pages, and that the sentences are the ones Antex would choose.

### E6. Wall screen and prints (S)
**Do:** the wall screen shows changeovers running over, and its limits come from Targets. The weekly report prints on one page, the way Antex's own Friday sheet looks, so it can replace it on day one.
**Proven when:** the printed page sits next to their sheet and nothing they use is missing.

Done (30 December): the wall screen shows a changeover on its tile, red once it is half as long again as the target in Settings, Targets (`scripts/antex/check-changeover.mjs`), and "Stopped 30+ min" is gone. Performance, Weekly sheet prints the six reports the proposal lists on one A4 page with the sample data; `check-smoke.mjs` shows its figures are the same as the Reports tabs. Not proved: we have not seen their typed sheet, so nobody has laid the two side by side. Ask for a copy (question 9).

---

## Wave F. Worth talking about

Pick these after the pilot has two weeks of real data. None needs a new module.

Done (30 December): F2. New order, "Check the date" puts the line in the queue, runs the real planner and rolls it back: earliest date it can leave, whether the due date is met, what comes from stock, the machines and jobs ahead, yarn that is short, and which waiting jobs it would push late (`check-orders.mjs`). Not proved: the dates themselves, which rest on estimated speeds and pack days. F8. Settings, Customers has "Most they take over an order, %". The tablet shows the metre to stop at for the whole order line and says so when a booking passes it; empty means no rule and nothing changes. Not proved: which customers take what (question 11). The under-delivery side is unchanged (one tolerance for everybody). F3. Reports, Counters (advanced) puts each machine's counter against the scale over finished jobs, and says nothing on fewer than three. 3% or more is marked Check. Not proved: on their real counters and weights; the sample data shows about 2% and no machine flagged. F6, the dye lot half: issuing a second dye lot to a job is asked about first (`check-yarn.mjs`); oldest lot first and "one dye lot" were already there. The age warning is not built: it needs their shelf life for rubber and spandex (question 12). F1. Planning (advanced) lists machines where two waiting jobs would be better the other way round, with the minutes saved, and only when no job gets later than it may be; it moves nothing (`check-changeover.mjs`). It looks at neighbouring pairs, not the whole queue, and knows size and family, not colour. Not proved: whether the changeover minutes are right (they are the usual figure until enough are recorded). F4 and F5 are not built: F4 (several colours in one set-up) needs Antex to show how they set it up, F5 (beams as items) needs new data that nobody records yet. F7 was already there (Planning, "Who runs which machines this shift"; the tablet puts "my machines" first).

| No. | What | Why it fits an elastics factory |
|---|---|---|
| F1 | **Better order on a machine.** Suggest a swap: "Run white before black and save 95 minutes of changeover." | Uses B6. BMA `sequence.ts` has the search |
| F2 | **Can we take this order?** A date with its reason, from stock in both warehouses, yarn, the queue and changeovers | Antex called a delivery date quote non-negotiable |
| F3 | **Counter drift.** "KM12's counter reads 4% high", from metres by weight against metres by counter | Their counters are out of calibration, and elastic is measured under tension |
| F4 | **Several colours, one set-up.** Run them as one group with one changeover | Antex asked for it (R18) |
| F5 | **Beams as items.** Metres left on a beam, and which jobs share it | Today one guess of 20,000 m covers every product |
| F6 | **Dye lot and age warnings.** One lot to a job, oldest rubber and spandex first | Shade complaints. Rubber ages on the shelf |
| F7 | **Who runs which machines today** | Asked for (R19). Makes "my machine first" exact |
| F8 | **Over and under for each customer.** Some take 10% over, some take none | Turns overproduction from a report into a stop at the right metre |

---

## Three scripts to walk after every wave

Do them on a throwaway copy with the demo data. Write down the taps and the time.

**Operator, 1024 x 768, touch.** Sign in. Open my machine. Start the next job. Fill in the set-up, weigh the sample, time 10 m. Book metres. Stop with a reason, restart. Weigh a reject. Turn Wi-Fi off, book metres, stop, wait two minutes, restart, turn Wi-Fi on. Finish. *Every time and metre must match what you did.*

**Supervisor, 1024 x 768 and 1400.** What is late and why? Which machine has nothing next? Draft the plan, look at what changes, approve. Move one job by hand. Close a day. Split a job, draft again. Re-code an "Other" stop. Put a pack on hold and try to send it. *No order line may gain or lose a metre.*

**Owner, 1400 and phone.** Are we on time? What did last week's stops cost? Which department wastes most yarn, in rand? What is in Cape Town, and what is it worth? Change the reject target and find it on three other pages. Send an agent note from the phone. *Redo three figures by hand from "How this was worked out".*
