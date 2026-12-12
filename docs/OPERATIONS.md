# Running BMA: setup, backups, capacity and what to watch

For whoever looks after the live app. Written 20 November 2026. Numbers here were measured on a development machine with the database next to the app; the production machine and database are not the same, so treat them as a guide, not a promise.

## Secrets and settings the app reads

| Name | What it does | If it is missing |
|---|---|---|
| `DATABASE_URL` | The Postgres database | The app will not start |
| `AI_INTEGRATIONS_OPENAI_BASE_URL` and `AI_INTEGRATIONS_OPENAI_API_KEY` | Set by Replit for the app when AI Integrations is switched on (Tools, AI Integrations). They connect the AI assistant to Replit's own AI service, billed to the app's Replit credits. Nothing to copy or keep | The assistant page says it is not connected. Nothing else is affected |
| `ASSISTANT_BASE_URL` and `ASSISTANT_API_KEY` | Optional: point the assistant at a different service that takes the same OpenAI-style chat format. Not needed on Replit | Replit's connection is used |
| `PRIVATE_OBJECT_DIR` | The private bucket in Replit Object Storage. Backups are written to its `backups/` folder | Backups are written to a folder on the server instead (see below) |
| `BACKUP_DIR` | Folder for backups when there is no object storage (default `data/backups`) | The default folder |
| `ROBOT_TV_KEY` | Secret in the link for the factory TV board | The TV link is switched off |
| `AI_API_TOKEN` | Bearer token for the read-only data endpoint for outside tools (at least 16 characters) | That endpoint is switched off |

Never put a key in a file or in chat. Keys go in the Replit Secrets tab. Restart the app after changing one.

## The AI assistant

- Administrators only. The server refuses anyone else, and the menu hides it.
- It is off until an administrator accepts the notice on the assistant page (cost, data leaves the system, it can be wrong). It can be turned off again from the same page.
- It can only read: seven read-only tools (what needs attention, top customers, cash, the value chain, the report list, one report, one record). It cannot change anything.
- Cost: every answer records its tokens and an estimated cost in rand (Settings, Business rules, AI assistant). A monthly limit (default R500) stops it. The prices in that group are placeholders for the model chosen. The real cost is taken from the app's Replit AI credits, not the estimate, so watch the credits at first.
- Not yet tried against Replit's live AI service: it was proved end to end with a scripted model (`ASSISTANT_MOCK=1`) and with a stand-in for the service's chat endpoint (`scripts/checks/r19-assistant-provider.mjs`). Two things must be confirmed on Replit: that AI Integrations sets the two variables above for this app, and that the model name in Settings (default `gpt-4.1-mini`) is one Replit offers. If it is not, the assistant says so in plain words and the model can be changed in Settings without a redeploy. The first real question should be asked by an administrator and the credits watched.

## Backups

- A full backup is made every Friday from 18:00 South African time, and on demand (Settings, Backups). The last 8 weekly and 3 by hand are kept.
- A backup is one compressed file holding every table. It does not hold uploaded photos and documents.
- With `PRIVATE_OBJECT_DIR` set the file goes to object storage. Without it the file stays on the server's disk, which is lost when the app is redeployed: download backups from the Backups page now and then and keep a copy somewhere else.
- Measured: a database of 236 MB with 1.7 million rows backed up in about 70 seconds to a 9.5 MB file, with the app's memory flat, and the app answered normally while it ran.
- **Restore** (proved on an empty database: every table's row count matched, and the app started and numbered new records correctly):
  1. Download the backup file.
  2. Stop the app. Point `DATABASE_URL` at the database to restore into.
  3. `node scripts/restore-backup.mjs the-file.ndjson.gz --yes`. It replaces the data, makes any missing table from the definitions stored in the file, rolls back if a table's row count is wrong, and moves the number counters on.
  4. Start the app. Indexes and links are added by the app when it starts.
- Ask Replit what it keeps for the database itself (point-in-time recovery or snapshots) and whether it is on for your plan. That has not been checked here. A backup you can download is a second layer, not a replacement.

## Capacity

Measured with `scripts/load/concurrency.mjs`, a site of 30 lines, 1,300 operators, 3,645 jobs and 1,000,000 bundles. A "session" keeps asking for the board, scores, Today and job lists every second or two, far busier than a person.

| Sessions | Result |
|---|---|
| 100 | every page under about 150 ms at the slow end, no errors |
| 200 | still fast (saving a score about 0.5 s at the slow end), no errors, also with a backup running |
| 400 | saving a score about 2 s at the slow end and the TV feed about 5 s, still no errors |

So about 100 real users is comfortably inside what was measured. Other tests: the database was restarted during a run (2 failed requests out of about 700, the app recovered by itself); 427 awkward requests (malformed JSON, huge bodies, odd characters, bad dates) produced no server errors and no leaked details; memory stayed flat at about 330 MB during a 100 second run at 100 sessions. A run of hours was not done.

What to expect in production: the database is across a network, so every query costs a little more than here. The app was cut down to few queries per screen for this reason (every screen is budgeted at 40 queries or fewer; `scripts/load/measure.mjs` checks 42 screens).

Data size: a year of a 1,300 person site is about 240 MB. Storage is not the constraint. Do not delete old months: invoices and orders are small and are needed for after-costing, customer history and the audit trail, and South African record keeping rules typically ask for 5 to 7 years (check with the accountant).

## Before giving it to a business

Done: stress, restart and awkward-input tests; backups with a proved restore; a full regression run; an empty database boots and seeds cleanly.
Not done, and worth doing with the first customer: real sign-in with real roles (the 403 paths and the customer portal's sign-in have only been tried in demo mode), real tablets, scanners and printers, a longer soak (hours or days), a check of Replit's own database backups and plan limits, and a first real question to the AI assistant.
