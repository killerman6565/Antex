# How the bigger pieces must work

Each design says what it is for, how it behaves, what to store and what not to do. Table and column names are a proposal; keep the behaviour.

## 1. Settings as the one source

Everything typed once, in Settings. Every other page reads it. The map below is the target. "Two homes" means it can be edited in more than one place today and must end with one.

| Fact | Its one home | Who reads it | Today |
|---|---|---|---|
| Weight, speed, unit, piece length, packaging, box quantity, price | Settings, Products | packing, planning, costing, stock, Sage | price is edited in three places |
| Recipe (yarn per 100 m) | Settings, Products, Recipe tab | yarn needs, waste, cost | two editors (`masters.ts` bom, `materials.ts` recipes) |
| Set-up sheet | Settings, Products, Set-up tab. The tablet may update it | tablet, job card | fine |
| Working days, shifts, closed days | Settings, Working time | planning, uptime, shift report, speeds, cost | two number fields, and a calendar nobody reads |
| Targets | Settings, Targets | every report, dashboard, tablet, wall screen | eight typed into pages |
| Reasons (stop, reject, waste) | Settings, Reasons | tablet, reports | edited in two places |
| Minute rate | Settings, Money | lost time, cost, value of a point | rate, machines, minutes and weeks typed apart |
| Warehouses and places | Settings, Stock places | stock, packing, despatch | a plain list of names |
| Words | Settings, Words | menus, tablet, prints | typed into pages |
| Customers, their own codes, Sage account | Settings, Customers | orders, labels, Sage | fine, no Sage code |

A page that shows a setting links to it ("Target 0.5%, change"). A page never has its own copy.

**Every setting change is written to the history** with the old and new value, because a target or rate change moves every report behind it.

## 2. Targets, and what each percentage means

The client asked for this one by name. The answer has two halves: one clear sum for each figure, and a target that fits the department and the product.

### The sums

| Figure | Sum | Notes |
|---|---|---|
| Reject % | running reject kg / kg made | kg made = metres booked x grams a metre. Rejects come out of what the machine made, so they are already inside it. Do not add them again |
| Set-up reject kg | kg rejected before the first good metre | Shown apart and not in the running %. Setting up a new colour always costs something. The fix is fewer or quicker changeovers |
| Rework kg | shown apart | Not a reject until Antex says so |
| Reject kg a week for a machine | reject kg, Monday to Sunday | Today it is "the last 7 days", so it never matches their weekly sheet |
| Yarn waste % | yarn that did not become good product / yarn issued | See "Yarn balance" |
| First pass % | kg packed without reject or rework / kg made | |
| On time in full % | lines sent in full by the due date / lines due | Tolerance from Settings, Targets |

**Coverage is part of the figure.** Metres with no weight are left out of both sides and the page says so: "0.6% on 84% of metres. 12 products have no weight." Under 60% coverage it shows "Cannot say yet" and the list of products to weigh.

### Yarn balance (what the proposal promised)

For jobs **finished** in the period, so issue and return always fall together:

`issued - returned = good product packed + rejects weighed + waste weighed + not explained`

- Yarn waste % = (rejects + waste weighed + not explained) / net issued. Show the parts as one stacked bar.
- "Not explained" is the useful one: yarn that left the store and was never weighed again. Over the target it says which job and which machine.
- Show rand next to kg when the yarn has a price.
- If the balance is negative by more than 2% (more product than yarn), do not show a negative waste. Say "More came out than went in. Check the piece weight or the issue."

### The targets table

```sql
CREATE TABLE ax_targets (
  id SERIAL PRIMARY KEY,
  kind TEXT NOT NULL,             -- uptime_pct | reject_pct | reject_kg_week | setup_reject_kg | waste_pct | first_pass_pct | on_time_pct | attendance_pct | load_pct | changeover_min
  scope TEXT NOT NULL DEFAULT 'factory',   -- factory | dept | group | machine
  scope_key TEXT NOT NULL DEFAULT '',      -- knitting | SH | KM12
  value NUMERIC NOT NULL,
  warn NUMERIC,                   -- the amber line
  basis TEXT NOT NULL DEFAULT '', -- why this number, in words
  est BOOLEAN NOT NULL DEFAULT TRUE,
  from_day DATE NOT NULL DEFAULT CURRENT_DATE,
  set_by TEXT NOT NULL DEFAULT '',
  UNIQUE (kind, scope, scope_key, from_day)
);
```

One pure function, `pickTarget(rows, kind, { machine, group, dept }, day)`: the closest match wins (machine, then product group, department, factory), newest `from_day` that is not after the day being reported. So last month's report keeps last month's target.

### Setting a target: a page, not a box

Settings, Targets shows for each department what it **really did** over the last 4, 8 and 12 weeks (middle week, best quarter of weeks), next to the target. A button says "Use the best quarter as the target". Until there are 4 full weeks it says "Measuring, week 2 of 4" and shows no red.

It also **checks two targets against each other**. If a kg target and a % target cannot both be met at the machine's real output, it says so in a sentence: "10 kg a week is 7.9% of what KM12 makes. Your % target is 0.5%, which is 0.6 kg. Keep one."

**Do not** ship 0.5%, 10 kg or 3% as if they were agreed. They start as est.

## 3. Cape Town stock and despatch by quantity

The client holds stock at an agent in Cape Town. The agent delivers on manual delivery notes and will not use the system. Antex wants an internal despatch note that adjusts stock by quantity, not by scanned box.

### How it behaves

- There are two **warehouses**: Durban (kept by scan) and Cape Town (kept by quantity). More can be added.
- **Durban to Cape Town**: load the boxes by scanning, as today, and choose "Send to Cape Town" instead of a customer. It prints a transfer note. The boxes leave Durban's stock and the metres or pieces are added to Cape Town's balance for that product.
- **In Cape Town there are no boxes, only a balance for each product.** We do not pretend to know which box the agent handed over.
- **Agent despatch note**: a clerk in Durban types it from the agent's paper or photo. Customer, the agent's own note number, the day the goods left, then product and quantity lines. No scanning. Saving takes the quantity off Cape Town's balance. It should take under a minute for five lines, from the keyboard alone.
- It can be linked to an order, and then the order's lines show as sent. It can also stand alone, for sales off the agent's shelf.
- **Count**: once a month the agent sends a count. Type it next to the balance, see the difference, give a reason, post. The first count is the opening stock.
- **Stock everywhere** shows Total, Durban and Cape Town. "What can I promise?" on a new order looks at both and says where it is.

### Rules

- The same agent note number for the same warehouse is refused the second time, with a link to the first.
- Going below zero is allowed after a confirm, and shows red: "Below zero. A transfer or a count is missing." Refusing it would only stop people capturing.
- The date that counts is the day the goods left, not the day it was typed. Reports use that day.
- A box on quality hold cannot be transferred. That check is there already (`assertNotHeld`).
- Trace: a box sent to Cape Town traces to its transfer note, then says "sold from the Cape Town balance" and lists the notes for that product since that day. That is the honest limit of a stock kept by quantity.
- A wrong note is **cancelled**, never deleted. The number stays, the stock comes back.

### What to store

```sql
CREATE TABLE ax_warehouses (key TEXT PRIMARY KEY, name TEXT NOT NULL, mode TEXT NOT NULL DEFAULT 'scan', active BOOLEAN NOT NULL DEFAULT TRUE, sort INT NOT NULL DEFAULT 0); -- mode: scan | quantity
CREATE TABLE ax_stock_moves (                     -- quantity warehouses only; Durban's truth stays in ax_units
  id SERIAL PRIMARY KEY, warehouse TEXT NOT NULL REFERENCES ax_warehouses(key), product_code TEXT NOT NULL,
  qty NUMERIC NOT NULL, unit TEXT NOT NULL,       -- plus is in, minus is out
  kind TEXT NOT NULL,                             -- transfer_in | despatch | return | count | cancel
  dispatch_id INT, day DATE NOT NULL, reason TEXT NOT NULL DEFAULT '', who TEXT NOT NULL DEFAULT '', at TIMESTAMPTZ NOT NULL DEFAULT now());
CREATE TABLE ax_dispatch_lines (                  -- every delivery note gets lines, scanned or typed, so Sage and reports read one shape
  id SERIAL PRIMARY KEY, dispatch_id INT NOT NULL, order_id INT, line_id INT, product_code TEXT NOT NULL, qty NUMERIC NOT NULL, unit TEXT NOT NULL, packs INT);
ALTER TABLE ax_dispatches ADD COLUMN kind TEXT NOT NULL DEFAULT 'customer',      -- customer | transfer | agent
  ADD COLUMN warehouse TEXT NOT NULL DEFAULT 'durban', ADD COLUMN their_ref TEXT NOT NULL DEFAULT '', ADD COLUMN left_on DATE, ADD COLUMN cancelled_at TIMESTAMPTZ, ADD COLUMN cancel_reason TEXT NOT NULL DEFAULT '';
CREATE UNIQUE INDEX ON ax_dispatches (warehouse, upper(their_ref)) WHERE their_ref <> '' AND cancelled_at IS NULL;
```

`ax_units.status` gets a new value, `transferred`. **The trap:** about ten queries work out "sent" from `ax_units` with status `dispatched` (order list, step tracker, on time in full, order detail, customer status page, stock check, ready orders). An agent note has no units, so all of them must read one view, `ax_line_sent (line_id, qty, last_day)`, which adds up `ax_dispatch_lines` of notes that are not cancelled. Fill lines for old notes in the migration. Search for `'dispatched'` and replace every one.

**Do not** split boxes, invent first-in-first-out for Cape Town, or give the agent a login.

## 4. Machine changeover time

The client saw this in the webinar. In BMA it times a sewing line from the last bundle of one style to the first of the next. Here it is one machine, from the last good metre of one product to the first good metre of the next.

### What the operator does

Nothing new. The app already sees every moment:

| Moment | Comes from |
|---|---|
| Old job ended | Finish job |
| Set-up started | The setter opens the set-up sheet for the next job, or presses "Start set-up" |
| Set-up done | The set-up is signed, or the first metres are booked, whichever is first |

### What it shows

`Waiting` (old job ended to set-up started) + `Setting up` (started to first good metre) = `Changeover`. Working minutes only, nights and closed days out. Waiting and setting up have different causes: waiting is a planning problem (no setter, no beam, no yarn), setting up is a skill and method problem. Never show only the total.

- **No next job planned is not a changeover.** The clock starts when there is a job to change to. Until then the machine is "No work planned".
- **Same product again** is a restart, not a changeover. It is kept, marked, and left out of the averages.
- A breakdown inside a changeover is taken out of it. The breakdown keeps its own time.
- If the operator pressed Stop with the reason "Changeover", that stop **becomes** the changeover. Never count the minutes twice.
- Over the target by half again, the tablet asks why, with five big reasons.
- Set-up rejects weighed in this time belong to the changeover, so its cost is minutes x minute rate + reject kg x yarn price.

### Targets, and feeding the plan

Changeovers are grouped by size: same product group and width (small), same group (medium), different group (big). The target comes from `ax_targets` (`changeover_min`), starting from today's department figures (knitting 60, weaving 90, others 30, est.). The planner uses the middle value of the last 10 changeovers of that size in that department once there are 3, and today's fixed number until then. The board says which one it used.

### What to store

`ax_changeovers`: machine, lane, heads, from and to job, from and to product, size, ended_at, setup_at, first_good_at, waiting_min, setup_min, target_min, setter, reason, reject_kg, stop_id (the linked stop), source.

**Where people see it:** a "Changeovers" tab in Reports (worst machines, waiting against setting up, trend by week, by setter), a hatched block on the planning board, one line on Home, and the tablet timer. No new menu item.

**Copy the idea, not the code** from BMA `artifacts/api-server/src/robot/lineChanges.ts` and `lib/lineFacts.ts` (`changeoverMedians`: last 10, middle value). Line changes there are typed in; here they come from the tablet.

## 5. Working time

One `Cal` object for each department, built from Settings, Working time: shifts (start, end, breaks, which weekdays) and special days from `ax_calendar` (`closed`, `short`, `extra`). Every sum that uses time goes through it: planning, uptime, speeds, job cost, shift reports, changeovers, running hours for services.

- Department shift patterns: one shift or two, each with its own times. Ask Antex which departments run nights (question 3).
- South African public holidays for 2027 are loaded as closed: 1 January, 22 March (for Sunday 21), 26 March, 29 March, 27 April, 1 May, 16 June, 9 August, 24 September, 16 December, 25 December, 27 December (for Sunday 26). A holiday worked is changed to `extra` in one click.
- The factory shutdown is a date range.
- Work done on a closed day still counts as output. Uptime for that day says "worked on a closed day" and does not go over 100%.

## 6. Measured speed

`ax_speeds (product_code, machine_group, runs, metres, head_min, m_per_min, updated_at)`, updated when a job finishes, for that product only. Working minutes less stops, times heads. The middle value of the last 10 runs, so one bad booking cannot move it. `loadCtx` reads this table and nothing else. The product page and costing read the same row.

A measured speed more than twice or less than half the product's own is not used until someone accepts it, and appears on the "Check these" list.

## 7. The Sage file

Start with a **file**, one way, that Antex imports. Do not promise a live link.

- What goes: delivery notes with their lines, for invoicing. Later: finished stock quantities, which is what they asked for most.
- **First find out** which Sage (Pastel Partner, Evolution, or Sage Accounting online), which version, and get their own import template and one real example. The BMA "sage" layout is Sage 50 UK. It is the wrong one for South Africa. Do not copy it.
- The columns are a **map in Settings**: Sage's column name, which of our fields fills it, a fixed text or a date format. A new layout is a new map, not new code.
- Customers get a Sage account code, products a Sage item code. Load both from Sage's own lists by CSV and suggest matches by name for a person to accept.
- Before the file is made, a "Not ready" list: no Sage code, no price, wrong unit. The rest can still go.
- Each note is marked with the batch it went in. It can never go twice by accident. "Send again" is a deliberate step with a reason. A cancelled note that has already gone is shown in red so someone raises the credit note in Sage.
- Worth copying from BMA: `finance/accountingPushPure.ts` for the "never send twice" key and the "preview equals what is sent" rule.

## 8. How ready is the data

One page in Settings, and one line on Home until it reaches 90%: **"The app knows 62% of what it needs."** It counts only products on open orders and products run in the last 90 days, busiest first. Nobody will ever fill in 2,554.

| Fact | Without it | Quickest way to get it |
|---|---|---|
| Piece weight | no weight check, no reject %, no yarn need | cut and weigh one sample at set-up, or accept the weight the first pack gave |
| Speed | finish dates are a guess | the 10 m stopwatch at set-up, then measured |
| Recipe | no yarn need, no yarn balance | paste from Excel, or copy from a like product |
| Tapes across | output and speed can be out several times over | one number on the set-up sheet |
| Yarn price, selling price | no cost, no stock value | paste from Sage |
| Packaging and tare | wrong net weight | weigh each empty once |

**Learn from work already done:** a 250 m roll that weighs 1.955 kg net says 7.82 g a metre. Suggest it. After three packs within 3% of each other, offer one-tap accept.

Pattern to copy: BMA `mgmt/knowledgeScore.ts` (pure and tested) and `mgmt/knowledge.ts`.

## 9. Words

One file, `words.ts`, holds the 25 or so words Antex may want to change, and Settings, Words can override each. Menus, headings, tablet and prints use it. Start with the list in `04_MEETING_AND_DECISIONS.md`. The client writes "despatch"; the app says "dispatch" 190 times and "despatch" once. Use theirs on screen. Leave database and address names alone.
