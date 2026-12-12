# Handover: carry on the ERP build on another computer

Written on 15 November 2026 by the session that did Phase 0. This file, `CLAUDE.md`, `docs/SYNC_ERP_PLAN.md`, `docs/DATABASE.md` and `docs/BUILD_LOG.md` are everything a new Claude Code session needs. Nothing important lives only in a chat.

## 0. If you are the Claude Code session reading this

Do this first, in order:

1. Read `CLAUDE.md` (what the repo is, the deploy flow, the demo layer, current state), then this file, then `docs/SYNC_ERP_PLAN.md` (the whole build brief) and `docs/DATABASE.md`. Read the last entries of `docs/BUILD_LOG.md`.
2. Run the set-up in section 3 and prove it works (section 4) before changing any code.
3. Start at section 6 ("Where to start") and work phase by phase.
4. After every meaningful step, commit. After every phase, push, update `docs/BUILD_LOG.md` and the progress table in `CLAUDE.md`.

The person you work for is Wian Kellerman (BMA). The person on this computer is someone who works with Wian (Ivania, who also knows this app) and is likely not available to answer questions, because they are recovering from a medical procedure. So do not stop to ask. Pick the sensible default, write the decision and the reason in `docs/BUILD_LOG.md` under "Decisions made without asking", and carry on. Only stop for the things in section 2 marked STOP.

## 1. What this is and what Wian wants

BMA's factory system (fabric stores, order management with critical path, costing, production robot with roll call, line balance, hourly board, end of shift, OEE, bundles and a planning board) is being built into a **full ERP for a clothing manufacturer**, covering the whole path of a garment: styles, sales, jobs, purchasing, materials, trims, cutting, production, quality, maintenance, finished goods and despatch, invoicing, reports, and a management health-check page. The reference is Sync (iSync Solutions), the industry standard in South Africa: dependable but generic. BMA's version must do everything Sync does, **and** keep and extend what BMA already does better: reasons for everything that goes off process, efficiency in standard minutes, lost time by reason, line balancing and skills, and prediction.

In Wian's own words, the points that should guide every judgement call:

- "Every aspect of the factory must be able to be managed here." No part of the factory should be left to Sync, Excel or paper because nobody thought of it.
- It must **look and feel like the current system** (same shell, colours, menus, print forms), so that someone looking at it thinks it was all built together.
- Every module has the same three things: a **reason captured when something goes off process** (granular input), a **measure** (standard minutes or rands), and a **dashboard** that tracks it, for the operator, the supervisor, middle management and management.
- **Paper and tablet duality:** every capture screen has a printable template (for a factory still on paper) and a capture-from-paper path; with tablets the whole process is paperless.
- A **Management tab** that is a health check of every area, with the key insight from each module.
- The **planning board hover** should show a summary of the whole order (units, client, delivery date, on track or not, progress), not just the tech-pack photo.
- **Bundles, quality per bundle, WIP through the whole order, and a prediction** of when an order will finish, built as one function used everywhere (plan Part 8).
- "Think about your own output." Question the design, find the better way, do not just follow a list. Where this brief is wrong or incomplete, fix it and write down why.
- Do not be blinded by Sync: it is the standard for a reason, but BMA's strength is insight and granularity.

All Wian's decisions are in Part 1.2 of the plan. Do not re-ask them.

## 2. Ground rules

1. **Repo and branch.** `C:\...\BMA-Demo-MMS` (GitHub `killerman6565/BMA-Demo-MMS`). Work only on branch **`sync-erp`**. Never commit to `main` or `demo-update`. **STOP and tell Wian** before pushing to `demo-update` (that is what the live Replit demo runs).
2. **Never touch the Argento repo** (`Argento_MMS`). BMA is the product; Argento is a client's live app and stays as it is.
3. **Single writer.** While you work, Wian will not commit to `sync-erp`. If he or anyone else needs to change something, they use a side branch. That is what makes the hand-back at the end of the week a plain `git pull`.
4. **No secrets, no real names.** No passwords, tokens or connection strings in any file or commit. The demo must contain only fictional customers, people and companies (see `scripts/demo/cast.mjs`). If a real client or person name appears in a file, replace it.
5. **Do not break what works.** Keep every existing endpoint's request and response shape unless the plan says otherwise. The demo seed (`scripts/seed-demo.mjs`) and the existing pages must keep working after every phase.
6. **Additive database changes only.** New tables and columns go in migration files (`artifacts/api-server/migrations`), never `DROP`. See `docs/DATABASE.md`.
7. **Be honest about what was tested.** Say "type-checked", "ran against local Postgres", "seen in the browser" or "not run", and mean it. Wian's rule: do not say something works if it was only syntax-checked.
8. **Language.** Plain language a smart non-expert can read, UK English, no em dashes, in screen text and docs. South African context (ZAR, VAT 15%).
9. **Do not edit code in Replit.** All code changes come from git.
10. **STOP conditions** (write them in `docs/BUILD_LOG.md` under "Waiting for Wian" and move to other work): anything that needs a push to `demo-update`; anything that spends money or needs a credential; deleting data or tables; a design decision that cannot be undone later and that the plan does not settle; the Replit migration box (not visible to you) is the thing to flag in advance whenever a phase changes an existing table's primary key (plan Phase 4a).

## 3. Set-up on this computer

Tested on Windows 11 with Node 26, including a full rehearsal on a fresh clone (install about 1.5 minutes, then every step below). Not tried on a Mac or Linux: the scripts have a platform table for them, but treat the first run there as untested. The repo's Replit config uses Node 24, so Node 22 or newer should work, but only Node 26 was tried. You need Git and Node. Commands are for a terminal at the repo root.

**3.1 Get the code**

```
git clone https://github.com/killerman6565/BMA-Demo-MMS.git
cd BMA-Demo-MMS
git fetch origin
git checkout sync-erp
git log --oneline -3
```

If the clone asks for a sign-in, the GitHub account on this computer needs access to the repo (Wian can add it, or use `gh auth login`). The branch `sync-erp` exists on GitHub only after Wian has pushed it; if `git checkout sync-erp` fails, ask Wian to push it (his commands are in section 10).

**3.2 Install the packages**

```
npx -y pnpm@10 install --frozen-lockfile
```

Use pnpm 10 (pnpm 9 fails on this lockfile). It takes two to three minutes. If it asks to approve build scripts, you can leave them unapproved.

**3.3 Add the native binaries this computer needs**

The workspace settings remove every non-Linux native package (to keep the Replit install small), so the web build fails on Windows or a Mac with "Cannot find module @rollup/rollup-...". This adds the right ones into `node_modules` only (nothing committed), and is safe to run again:

```
node scripts/local/fetch-natives.mjs
```

**3.4 A local Postgres**

There is none on a normal computer. Either install PostgreSQL 16 and run `createdb bma`, or use the scripted in-process one (no install, no admin rights):

```
mkdir ../bma-local
cd ../bma-local
npm init -y
npm install embedded-postgres
cd ../BMA-Demo-MMS
node scripts/local/start-pg.cjs ../bma-local
```

Leave that terminal open; it prints `READY. Use: DATABASE_URL=...`. The data persists in `../bma-local/pgdata`; delete that folder to start from nothing. If npm warns that install scripts were skipped for `@embedded-postgres/...`, it has worked anyway on the machine this was written on; if it will not start, install PostgreSQL normally instead.

**3.5 Build and start the API (own terminal, rebuild after every server change)**

```
node artifacts/api-server/build.mjs
```

then, with the connection string the Postgres step printed:

- PowerShell: `$env:DATABASE_URL="postgres://postgres:<password>@127.0.0.1:54329/bma"; $env:PORT="8091"; node --enable-source-maps artifacts/api-server/dist/index.mjs`
- bash or zsh: `DATABASE_URL=postgres://postgres:<password>@127.0.0.1:54329/bma PORT=8091 node --enable-source-maps artifacts/api-server/dist/index.mjs`

On a fresh database the log shows `Migration applied` for `0001_foundation`. `[cache] load failed ... Only absolute URLs are supported` is expected (no Replit key-value store here). Port 8091 matters: the web preview proxies to it.

**3.6 Fill the demo data (once per database)**

- PowerShell: `$env:API="http://localhost:8091"; node scripts/seed-demo.mjs ref om robot costing`
- bash or zsh: `API=http://localhost:8091 node scripts/seed-demo.mjs ref om robot costing`

Leave out `mms` (fabric stores): it needs the key-value store until Phase 1 is done. Look for `FAIL` lines. To reset, delete `pgdata` or run `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`.

**3.7 Build and serve the web app (own terminal)**

```
cd artifacts/fabric-wms
```

- PowerShell: `$env:NODE_ENV="production"; $env:PORT="5191"; npx -y pnpm@10 exec vite build --config vite.local.config.ts; npx -y pnpm@10 exec vite preview --config vite.local.config.ts`
- bash or zsh: `NODE_ENV=production PORT=5191 npx -y pnpm@10 exec vite build --config vite.local.config.ts && PORT=5191 npx -y pnpm@10 exec vite preview --config vite.local.config.ts`

Open http://localhost:5191. Rebuild after web changes (about 30 seconds). Use this production build for browser checks, not the Vite dev server (`vite` without `build`). The dev server compiles hundreds of files on the first page, and on the machine this was written on the browser once ran out of connections and hung on "Loading" while it was running (the orders request flood in section 6 is part of why). The production build was checked page by page. After a restart, check that the preview log says port 5191: if a stray server already holds that port, Vite quietly moves to 5192 or 5193 and you would be looking at the wrong one.

## 4. Prove the set-up works

Do all of these and note the result in `docs/BUILD_LOG.md` the first time:

1. `node scripts/tc-diff.mjs` prints `No new errors.` (the first run compiles the shared libraries and takes a minute or two) (34 API and 46 web errors are the known baseline; the code does not typecheck clean and never did. Never use `pnpm typecheck` as the gate. See `CLAUDE.md`.)
2. `GET http://localhost:8091/api/healthz` returns `{"status":"ok"}`; `GET /api/auth/permissions` returns `"perms":["*"]` (the demo makes everyone an administrator).
3. The web app at http://localhost:5191/om/orders shows "Jobs" in the menu and about 45 seeded orders.
4. Restart the API: the log must not say `Migration applied` again.

If any of these fail, fix the set-up (and improve this file) before starting a phase.

## 5. How to work, per phase

The plan's Part 9 lists the phases and Part 10 says how to work each. In short:

1. Read the plan section for the module, the files it names, and `docs/DATABASE.md`.
2. Server first: migration file (additive), then endpoints, then a seed step in `scripts/demo/*.mjs` so the demo shows the new documents populated.
3. Then the pages, copying an existing module's shape (`modules/om/OmModule.tsx` plus `hubs.ts`, `Layout`, `lazyRetry`). Match the look of the existing pages. Every capture screen gets a print template through `openAndPrint` (`src/lib/orderForms.ts`), a capture-from-paper path, a reason list where something can go off process, and a dashboard panel for its measure.
4. Build the API, restart it, run the seed on a fresh database (delete `pgdata`, start again, seed), and use the screens in the browser. Run `node scripts/tc-diff.mjs`.
5. Add the migration to `src/migrations/index.ts`, run `node scripts/dev-sync-all.mjs`, regenerate the schema doc (`node scripts/db-doc.mjs`, needs `DATABASE_URL`), commit.
6. Commit with a plain message ending `Co-Authored-By: Claude <noreply@anthropic.com>` (or whatever attribution your own session is told to use), then `git push origin sync-erp`.
7. Update the progress table in `CLAUDE.md` and add a `docs/BUILD_LOG.md` entry: what was built, what was checked and how, what was not checked, decisions made, anything for Wian.

Commit small and often so a usage-limit pause never loses work. Push at least at the end of every phase and at the end of every working session: the push is the backup and is what Wian pulls.

**If you hit a usage limit:** nothing is lost. The next session starts at section 0 of this file, reads the last entry of `docs/BUILD_LOG.md`, runs `git status` and `git log --oneline -10`, and carries on. Write the BUILD_LOG entry before the limit if you can feel it coming.

## 6. Where to start

**Task 0 (small, do first): the orders request flood.** Opening `/om` or `/om/critical-path` makes the browser call `/api/om/orders` about 40 times a second. Measured on the Vite dev server with and without Phase 0's web changes (same result), and on the production build of the current code: about 250 calls in 6 seconds on `/om`, `/om/orders` and `/om/critical-path` (250 is the browser's record limit, so the true rate is higher), 79 on `/robot`, none on `/costing`. A production build of the code before Phase 0 was not measured, but nothing in Phase 0 touches orders, so it very likely affects the live demo and Argento too. Where to look (a guess, not confirmed): `artifacts/fabric-wms/src/modules/om/hooks/use-orders.ts`, where `useOrders` calls `refreshOrdersFromServer()` from inside its query function and that writes the result back into the module query client. Other candidates are components that call `refetch` while rendering, and the connectivity and sync providers in `modules/om/lib`. A quick way to find the caller: in the browser console wrap `window.fetch` so that each call to `/api/om/orders` records `new Error().stack`, reload, and count by caller. Measure it first in the browser (count `/api/om/orders` entries in `performance.getEntriesByType("resource")` over a few seconds), find the real cause, fix it in BMA only, and note it for Wian so he can decide about Argento. Keep the fix small.

**Phase 1: fabric stores to Postgres** (plan Part 9, Part 6.6). This is the first big one and it unlocks running the whole app locally. What is known already:

- All stores data goes through `artifacts/api-server/src/lib/replitdb/client.ts` (six functions) and the small `*Db` modules (`lib/replitdb/rolls.ts, history.ts, receivings.ts, transfers.ts, discrepancies.ts, pricing.ts, settings.ts`, `lib/jobsDb.ts`, `lib/deliveriesDb.ts`). Only `routes/claims.ts` and `routes/dataExport.ts` use the client directly; give claims a `claimsDb` and move the export onto the tables.
- Keep each `*Db` module's exported method names and the record shapes the routes and pages expect, so the stores pages keep working unchanged. Nested lists (roll lines on a delivery, fabric lines and markers on a cut sheet) stay JSONB columns for now.
- Record shapes and key families are in `docs/DATABASE.md` section 5. They were read from code, not from a data export: check them.
- Write `scripts/migrate-kv-to-pg.mjs` (reads every key with `@replit/database`, upserts into the tables, sets sequences, prints counts per family, has `--dry-run`). It can only run on Replit, so it cannot be tested here: test its logic against a small fake export, and say so.
- The demo has no important data in the key-value store: after this phase, `node scripts/seed-demo.mjs` (including `mms`) must run on a fresh Postgres with no Replit at all. That is the proof the phase is done.
- Remove the `@replit/database` dependency from the API only after the demo seed passes end to end on Postgres.

Then continue down the plan: Phase 2 (masters, styles, sales, job fields), Phase 3 (shift calendar and standard-minute efficiency), 4a, 4b, 5a to 5d, 6a, 6b, 7a, 7b, 8, 9. Do them in order; the dependencies are real (plan Part 9 table).

**Pace.** The aim is to get as far down the list as possible this week, with each phase finished and checked before the next starts. A finished and verified smaller phase beats a half-built larger one.

## 7. Known issues and traps

- `pnpm typecheck` does not pass on the original code. Use `node scripts/tc-diff.mjs`. Do not "fix" baseline errors in passing unless it is in a file you are already changing; if you fix some, run `node scripts/tc-diff.mjs --update` in the same commit.
- Stores pages and `/api/dashboard/metrics` fail locally until Phase 1 (no key-value store). Expected.
- The Vite dev server hangs the browser; use the production build (3.7).
- The orders request flood (Task 0).
- A shell heredoc containing an apostrophe in a comment can make a whole command fail in some environments; keep comments in new files free of apostrophes or write files with the editor tool.
- `.gitattributes`/line endings: Git on Windows warns "LF will be replaced by CRLF". Ignore it.
- The Replit publish migration box lists dropped tables or columns; it must stay empty. Never drop anything.
- Phase 0 left some things deliberately unfinished (reason lists not moved onto `reason_codes`, home grid not yet in bands, the attachments component not mounted anywhere, the roles and 403 path not tested with real Clerk sign-in, kiosk screens). They are listed in `CLAUDE.md` under "Phase 0 notes" with the phase each belongs to.

## 8. What is already built (Phase 0, commit 6396cb9)

Migration runner and `0001_foundation` (user_roles, stations, audit_log, attachments, reason_codes, doc_numbers, health_thresholds); shared pool (`lib/pg.ts`); 17 roles and permission strings (`lib/permissionMap.ts`), `requirePerm`, roles endpoints, `/api/auth/permissions` with roles and perms; audit helper; `nextDocNo("PO")`; `/api/reasons`; `/api/attachments`; web `usePerms()` and `<Can>`; `Attachments` component and `uploadFile`; menu wording Jobs, Late jobs, Issue by cut sheet; module `band` field; `scripts/tc-diff.mjs`, `scripts/dev-sync-all.mjs`, `scripts/db-doc.mjs`, `scripts/local/fetch-natives.mjs`, `scripts/local/start-pg.cjs`.

## 9. Hand-back at the end of the week

When Wian asks for the work back (or at the end of the week, whichever is first), before stopping:

1. Everything committed; `git status` clean.
2. `node scripts/tc-diff.mjs` reports no new errors.
3. The API seeds cleanly on a fresh database (`FAIL` lines: none, or each one explained).
4. `CLAUDE.md` progress table and "State" section are current; `docs/BUILD_LOG.md` has a final entry listing: phases done, phases partly done and exactly where they stopped, what was checked and how, what was not checked, decisions made without asking, anything waiting for Wian.
5. `docs/DATABASE_SCHEMA.md` regenerated; `scripts/dev-sync-all.sql` regenerated.
6. `git push origin sync-erp`, and send Wian the final commit hash (`git rev-parse --short HEAD`).

## 10. Wian: what to run

**Before she starts (once), on your computer**, to put the branch on GitHub:

```
Set-Location C:\Users\WianKellerman\code\BMA-Demo-MMS
git status
git branch --show-current
git push origin sync-erp
git fetch origin
git rev-parse sync-erp
git rev-parse origin/sync-erp
```

`git status` must say the working tree is clean and the branch must be `sync-erp`. The last two lines must print the same code. This does not touch `demo-update`, so the live demo is unaffected. Then make sure her GitHub account can read and write the repo (Settings, Collaborators), and send her `docs/HANDOVER.md` (or just the repo link: it is in the repo) and the paste-in prompt below.

**The first prompt to paste into her Claude Code** (in a terminal at the cloned repo folder):

> Read docs/HANDOVER.md first and follow it exactly, then CLAUDE.md, docs/SYNC_ERP_PLAN.md, docs/DATABASE.md and the end of docs/BUILD_LOG.md. Do the set-up in section 3 and prove it in section 4 before changing code. Then do Task 0, then Phase 1 and carry on down the plan, one phase at a time, committing and pushing to the branch sync-erp as the hand-over file says. Do not ask me questions: choose a sensible default and record it in docs/BUILD_LOG.md. Never push to demo-update or main and never touch the Argento repo.

**At the end of the week, to bring it back:**

```
Set-Location C:\Users\WianKellerman\code\BMA-Demo-MMS
git status
git fetch origin
git checkout sync-erp
git pull origin sync-erp
git log --oneline -15
node scripts/tc-diff.mjs
```

The log must show her commits on top of `6396cb9`. Then read the last entry in `docs/BUILD_LOG.md`. To put it on the live demo, say so, and the deploy steps (push to `demo-update`, Replit pull, SQL block, migration box, after-republish checks) are given in the usual format.

If you need to change something while she is working, do it on a side branch (`git checkout -b wian-fixes`) and tell her session to merge it, so `sync-erp` only ever has one writer.
