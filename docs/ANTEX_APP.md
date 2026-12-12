# Antex production system: what it does, what it assumes, how to run it

Built by BMA for Antex cc, replacing Autodesk Fusion Operations. This is the first full build, made from the 11 December 2026 proposal call and the Fusion exports. It is a working system with sample data, not yet checked on site.

## What is in it

| Area | What it does | Where |
| :--- | :--- | :--- |
| Today | One screen for the MD and back office: open and late orders, machines running or stopped, uptime against 85%, lost time in rand, rejects, stock health, and a "needs attention" list that links to the fix | `/` |
| Order inbox | One list for every order request (the four or five order mailboxes). Paste an email in, or let a forwarding rule post it. Requests waiting more than a day are flagged. Nothing becomes an order until a person confirms the draft | `/inbox` |
| Orders | Fast entry from pre-filled product lists, repeat the last order for a customer, paste-an-email draft, quote of machine time and earliest finish per line, make-to-stock orders. Overview with late and at-risk flags and drill-down by department | `/orders` |
| Planning | Machine Gantt for the whole factory, department buttons next to Add plan, hover card (customer, metres, product, predicted finish, on track or late), colour-coded tiles, dotted draft tiles that department heads approve and reshuffle, prep jobs (warping, winding) ahead of the loom job, queue of unplanned jobs, job card and set-up sheet | `/planning` |
| Tablet | Clock number and PIN sign-in, big colour buttons, English, Afrikaans, Zulu and Sesotho, several machines per operator, two operators on one tablet, start, set-up with measured run speed (replaces the stopwatch), output, stop reasons with a running timer, rejects, waste, checklists, finish | `/tablet` |
| Packing and labels | Weigh-in against the expected weight with tolerance, unique barcode label for each piece (product, quantity, gross and net weight), boxes holding pieces, rejects at packing | `/packing` |
| Finished stock | By customer, product and location: boxes, pieces, metres and value; scan a label; slow-moving flag; move, allocate, void, reprint | `/stock` |
| Dispatch | Load by scanning, delivery note, past notes | `/dispatch` |
| Raw materials | Yarn, spandex, rubber and thread by lot in kilograms: on hand, allocated, available, reorder prompt, receive with label, issue to a job, return, count, shortages for planned jobs, "how many metres can I make with what I hold" | `/materials` |
| Reports | Uptime, lost time Pareto costed at the minute rate, rejects, overproduction, output, heads per machine, run rates, value of one efficiency point | `/reports` |
| Floor screens | Green, amber and red tiles per machine for TV screens, per department or all | `/tv` |
| Masters | Products, machines, departments, routes, packaging, reasons, people, customers, checklists, settings, sample data, exports | `/masters` |

## What came from where

- **Real Antex data, loaded at start-up (idempotent):** 2,554 products, 700 raw materials, 453 customers, 43 workers with clock numbers, the machine list, departments, routes, stop and reject reasons, checklist definitions. Built from the Fusion exports by `scripts/antex/build-data.cjs`. Fusion contact names, phones and emails are not stored.
- **Sample data (labelled, can be cleared):** customers named "Sample customer A to F", 29 orders, runs, stops, rejects, packed stock, raw material lots with a bill of materials, one delivery note. Load and clear in Masters, Admin. Never leave it in the live system.

## Estimates to confirm on site (all marked "est." in the app)

1. Loom head counts per machine (124 machines are listed; the 47 running machines and 2,490 minutes a week are the figures behind the value maths).
2. Packaging tare weights (spool, cone, box, carton).
3. Beam yield and prep minutes for warping and winding.
4. Default run speed per head by product group, until three runs of a product give a measured speed.
5. Plan efficiency (85%), weight tolerance (1.5%), allowance (5%), slow-moving days (60), packing lead time (1 day), buffer (1 day).
6. Sesotho and other tablet translations: written by Claude, not checked by a speaker.

## How the main calculations work

- **Machine time:** metres ÷ (run speed per head × heads) ÷ plan efficiency, laid on the department's working calendar (South African time, working minutes per day, weekends off, public holidays). Measured speeds replace the default after three runs.
- **On track, at risk or late:** predicted finish plus packing lead time and buffer against the due date. No due date shows grey.
- **Draft plan:** greedy fill by due date, same-product jobs grouped on a machine, a job can split across up to four machines, prep jobs placed first. Department heads approve or move jobs: nothing is final until approved.
- **Packing weight check:** target gross weight = metres × piece weight (g/m) + tare. A weight outside tolerance asks the packer to reweigh or confirm.
- **Uptime:** merged run intervals minus stops, over working minutes.
- **Lost time cost:** stopped minutes × the factory minute rate. The rate is R3.342 a minute: the cost base excluding materials (R15,957,470 from Antex's financial benchmark data) divided by the minutes available at 85% efficiency (4,774,824). One efficiency point is 47 machines × 2,490 minutes × 48 weeks × 1% × R3.342 = R187,735 a year. This is the proposal's figure and still rests on Antex's own numbers.

## Order requests from the mailboxes

The proposal promised to look into pulling the four or five order mailboxes into one place. What is built:

- The **Order inbox** holds every request with a draft read from the text (customer, PO, due date, product lines). A clerk confirms the draft on the order form.
- A **forwarding rule** (Outlook rule or Power Automate flow) can post each incoming email to `POST /api/ax/inbox/ingest` with the header `x-inbox-key`. It is off until `AX_INBOX_KEY` is set on the server. Antex's mail system and consent are needed first: this is not built or tested against their mailboxes.
- It does not read mailboxes itself and does not create orders without a person.

## Running it

Local development is in `CLAUDE.md`. Checks:

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
node scripts/antex/check-smoke.mjs
node scripts/antex/check-flow.mjs
```

Both need the API running with sample data loaded. `check-flow.mjs` walks an order from entry through the plan, a tablet run, packing, boxes, dispatch, raw material issue and cancel, with the expected refusals (wrong PIN, start twice, weight out of tolerance, pack too much, issue too much).

## Going live (not done yet)

Nothing is deployed. To put it live:

1. Create the Replit app (or other host) from `github.com/killerman6565/Antex` and add a PostgreSQL database.
2. Set `DATABASE_URL`, the Clerk keys, `DEMO_MODE=0` on the server and `VITE_DEMO_MODE=0` on the web build. Without these the build is open to anyone and everyone is an administrator.
3. Start the server once: the migrations and the master data load by themselves.
4. In Masters, confirm the estimates above and set the label size to the sticker rolls Antex buys.
5. Add users and roles (back office, planner, supervisor, operator, packer, stores, management).
6. Optional: set `AX_INBOX_KEY` for mailbox forwarding.

Anyone with a clock number can set their first PIN at the tablet; a supervisor can reset it in Masters, People. The PIN names who did the work. It is not account security: the tablet itself must be a signed-in device in production.

## Known gaps

- No offline mode on the tablet: a failed save shows a message and keeps the entered values, but does not queue.
- Mailbox reading is not built (see above).
- No link to an accounting system. Delivery notes and stock values stay inside the app.
- Finished stock value uses the price per metre on each product, so it shows only where Antex has supplied a price.
- Reports use the data captured through the tablet: they are only as good as the habit of capturing there.
