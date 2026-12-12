# Performance record

How fast the screens are and how many database queries each one makes. Measured with `scripts/load/measure.mjs` (budgets are in that file). Re-run it at the end of every phase and update the tables.

```
API=http://localhost:8091 DB_STATS=1 node scripts/load/measure.mjs
```

## R0 (17 November 2026): the published app was very slow

Cause (found by putting a 10 ms round trip between the app and the database, the distance of a hosted database): screens that ran hundreds of queries one after another, one connection pool per module (about ten, up to 15 connections for one person opening a busy page), no limit on how long a request waits for a connection, and server start-up work that ran at every cold start while requests were already being answered.

What changed: one connection pool with limits (`PG_POOL_MAX` default 10, `PG_CONNECT_TIMEOUT_MS` 8000, `PG_STATEMENT_TIMEOUT_MS` 25000); requests wait for start-up to finish instead of running against half-made tables; the heavy screens fetch all jobs with one query per kind of fact; independent reads run at the same time; start-up backfills run once, under a database lock; scheduled work catches up after a sleep.

Queries per request, on the demo seed (45 jobs), before and after:

| Screen | Before | After |
|---|---|---|
| Today, planner | 122 | 33 |
| Today, management | 383 | 57 |
| Today, buyer | 168 | 13 |
| Today, cutting | 123 | 13 |
| Health check | 275 | 79 (cached 30 s, 12 areas run together) |
| Jobs at risk | 119 | 11 |
| Purchasing requirements | 378 | 10 |
| After-costing variance | 659 | 19 |
| `/ref` (Settings data) | 12 | 9 |

Server time with a 10 ms round trip to the database (the measure that matters for a hosted database), first call after a start:

| Screen | Before | After |
|---|---|---|
| Today (planner) | 1.8 s | 0.40 s |
| Jobs at risk | 1.3 s | 0.30 s |
| Health check | 3.3 s | 0.13 s (shares the cache with Today for management) |
| Purchasing requirements | 4.2 s | 0.08 s |
| After-costing variance | 7.5 s | 0.14 s |

Still to do (see `docs/ROUND3_PLAN.md`): the daily facts (R4) bring Today under 10 queries; paging, indexes and the scale seed (R1).

## R1 (17 November 2026): the scale seed and what it found

`scripts/load/seed-scale.mjs` turns a demo-seeded database into one the size of the target site and runs in about 10 seconds (it writes straight to the database). Default size: 30 lines, 1,300 operators with a year of roll calls (339,000 rows), a year of hourly scores, 600 open and 3,000 closed jobs with sizes, critical-path steps, cut sheets and invoices, a million bundles in 5,900 runs, and stock movements. `--lines 5 --operators 200 --open 60 --closed 300 --bundles 60000 --stock 20000` makes a small factory.

```
DATABASE_URL=... node scripts/load/seed-scale.mjs         # on a copy of a seeded database
API=http://localhost:8091 DB_STATS=1 node scripts/load/measure.mjs
API=http://localhost:8091 node scripts/load/concurrency.mjs --sessions 200 --seconds 40
```

What the scale seed found, and what was done:

| Found | Change |
|---|---|
| The first Today page after a start took 2 s, jobs at risk 1 s, health 0.7 s: each worked its figures out from raw rows | Stored answers (`snapshots`, `lib/snapshot.ts`): a request reads one row; a stale answer is returned at once and refreshed behind; any write on this server makes the next read work it out again after 30 seconds; the nightly run and a 5-minute timer keep them fresh; every answer says when it was worked out. Today is now 0 queries |
| The prediction loaded the critical-path steps of all 3,645 jobs to predict one | Loaded for the jobs asked for only; the single-job summary went from 1.7 s to 70 ms on its first call |
| The job list sent 2.4 MB, and 14 pickers each loaded it | `GET /om/orders?scope=recent|open`, `?q=`, `?limit=`, `?offset=`, `?paged=1` (answers `{ rows, total }`); the pickers use `scope=recent`. The Order Management list still loads every job into its offline store |
| No indexes on the columns the big tables are read by | 18 more indexes in `lib/indexes.ts` (order, invoice, stock and bundle lookups, the audit log, the line-day tables) |
| The skills matrix with 1,300 operators took 60 s to draw (508,000 page elements) | Opens on the first line when a site has more than 150 operators; line, person and machine type filters. Now 17,700 elements and 96 rows |
| Roll call drew all 1,300 people (12,000 elements) | A line filter and 150 rows at a time (1,700 elements) |
| Stored daily facts did not exist | Migration 0020: `job_facts` (one row per job), `kpi_daily` (one row per day, scope and measure), `bundle_day` (bundles per line, job and day, so nothing counts raw scans), written by the nightly run; `GET /api/mgmt/facts` shows when; `POST /api/mgmt/facts/refresh` (administrator) works them out now |

Budgets on the scale seed: all 24 listed screens inside their query and time budgets. Server time was 5 to 120 ms for each; the largest payloads are the job list (2.4 MB uncompressed, all jobs) and the tv feed (745 KB for a year of history, which the Board does not use).

A morning replayed with 200 sessions for 40 seconds (a supervisor per line scoring and reading the board and Today, planners reading jobs, jobs at risk, health and the planning data, two TV feeds), pool of 10:

| Kind | Requests | p50 ms | p95 ms | Errors |
|---|---|---|---|---|
| Board | 1,168 | 5 | 55 | 0 |
| Score (write) | 1,168 | 14 | 83 | 0 |
| Today | 1,168 | 1 | 8 | 0 |
| Jobs list (recent) | 222 | 90 | 174 | 0 |
| Jobs at risk | 222 | 8 | 57 | 0 |
| Health | 222 | 2 | 33 | 0 |
| Planning | 222 | 4 | 41 | 0 |
| Reports index | 222 | 3 | 16 | 0 |

Browser side: one shared cache for what screens load (`lib/loadCache.ts`, behind `useLoad`: going back shows the last answer at once and refreshes it; a save anywhere marks every kept answer stale), polling pauses while a tab is hidden (`lib/visibleInterval.ts`), reads are sent as `Cache-Control: private, no-cache` so the browser checks back with the ETag.

Not done, with the reason: the 52 start-up `CREATE TABLE` statements were not moved into a baseline migration (measured: the whole check takes 40 ms at start, so it is not worth the risk to existing databases); the Order Management job list still loads all jobs into its offline store (paging it means reworking its offline sync); the measure was made on a local machine with no network between the app and the database (R0's 10 ms proxy numbers still apply to the hosted case); a real mid-range tablet was not tried.


## Round R14 to R17 screens (17 November 2026)

Measured on the scale database with `scripts/load/measure.mjs`: all 39 screens within budget. The new ones, in milliseconds and database queries: critical skills 14 ms and 6, training plan 9 and 9, induction 7 and 8, where the minutes went 12 and 3, safety summary 2 and 6, utilities summary 14 and 5, S&OP month 66 and 20, plan against actual 6 and 3, cash cycle 31 and 3 (was 76 and 42), site board 34 and 6. The tablet queue adds no request when there is signal: a queued write is only used when the network call fails.
