# Checks for round 3

Server checks (`r*.mjs`) call the API only. Browser checks (`p*.cjs`) drive headless Chromium against a production build of the web app. Neither is a unit test of a function: each needs a running API on a seeded database.

Run one server check (after `node scripts/seed-demo.mjs` has filled the sections it needs):

```bash
API=http://localhost:8091 node scripts/checks/r16-people-safety-utilities.mjs
```

Run one browser check (the web preview on port 5191 proxies `/api` to 8091; see `docs/HANDOVER.md` section 3 for the build and the local config):

```bash
NODE_PATH=/opt/node-tools/node_modules node scripts/checks/p18ui.cjs
```

| File | Proves |
|---|---|
| `r3-one-home.mjs` | reason lists, planning efficiency, derived costing fields, customer terms |
| `r4-facts.mjs` | daily facts tables and stored answers |
| `r6-calls.mjs` | the calls spine, rules, escalation, response times |
| `r8-r9-bulletin-load.mjs` | operation bulletin, SMV from the bulletin, load against capacity |
| `r10-asset-care.mjs` | failure modes, repeat offenders, spares, services |
| `r11-flow.mjs` | WIP, limits, bundle verbs, changeover readiness |
| `r12-daily.mjs` | boards, standard work, floor walks, register, ideas, waste |
| `r13-quality-loop.mjs` | receiving checks, supplier quality, non-conformances, in-line lights |
| `r14-planning-cash.mjs` | projections, S&OP, plan against actual, penalties, cash cycle, sourcing |
| `r15-portal-security.mjs` | the customer portal: nothing crosses between customers, nothing internal leaks, share links |
| `r16-people-safety-utilities.mjs` | critical skills, training, induction, minutes, bonus, incidents, needles, utilities, waste, carbon |
| `r17-idempotency.mjs` | a keyed write is done once |
| `r18-assistant-chain-backup.mjs` | the AI assistant (server started with `ASSISTANT_MOCK=1`), the value chain map, backups (server started with `BACKUP_DIR`) |
| `../load/abuse.mjs` | 427 awkward requests produce no server error and no leaked details |
| `r19-assistant-provider.mjs` | the assistant's real call path against a stand-in for Replit's AI service (start the server with `ASSISTANT_BASE_URL` and `ASSISTANT_API_KEY`) |
| `r20-bill-allocation.mjs` | a bill line allocated to a utility makes the meter reading, a waste bill makes the waste entry, an overhead bill is tallied, voiding removes the reading and the waste |
| `p25ui.cjs` | every dropdown tab of every module opens on top and works (also on a phone), tab counts per module, Utilities in Maintenance with the old address redirecting, a utility bill captured on screen fills the meter, dashboard tiles fill the row |
| `p26ui.cjs` | the floor tablets fit one screen with nothing to scroll at three tablet sizes, and the line, workshop, cutting, store and gate flows work by tapping |
| `r21-minute-rate.mjs` | the factory minute rate: bills allocated to cost categories recommend, a tick makes a category follow them, one answer for every consumer, a new category appears in the Bills in list |
| `r22-job-flow.mjs` | job flow and the critical path in step: move plan and move (dates the steps, board follows), dates from records never overwrite a typed date, cutting start ends the previous job, the job money card |
| `p27ui.cjs` | camera scanning with a fake camera film of a QR code (make it with `qrcode` and `ffmpeg` into a .y4m, set CAMERA_FILE and CAMERA_CODE), with BarcodeDetector removed so the JavaScript reader is the one tested |
| `p28ui.cjs` | Job flow board (Done button, dialog, critical path lines on cards), cutting flow, factory minute rate page, allocation list, orders list column, minute rate chip, cutting tablet |
| `p29ui.cjs` | tablet languages: picker, Afrikaans, isiZulu and isiXhosa drafts, kept on the tablet, still one screen |
| `p30ui.cjs` | list order and sort choices: stock oldest first (read day/month/year) and most used first, orders soonest delivery, cut sheets and purchase orders soonest due, job flow cards, Add an order |
| `p11ui` to `p24ui` | the screens of R2 and R6 to R17 at laptop, tablet and phone widths |

Order matters inside some files: a check that creates an incident today changes "days since the last incident" for the next one, so run each file on a freshly cloned database. The earlier phase scripts (`phases/`, from `phase2-api` to `phase10-shift`, and the older browser scripts) were written for the local set-up of the time: they expect the API on port 8091, the web preview on 5191 and a database called `bma7a_run` (a copy of a seeded database made for each run). Edit those names at the top of a file if yours differ. Two are known to fail for reasons that are not faults in the app: `phase10-rules` asserts the old template-based lead times, and `p3ui` expects a route that only exists when `ARGENTO_LOAD` is set and a half-hour last slot that the Friday timetable does not have (it fails on a Friday).
