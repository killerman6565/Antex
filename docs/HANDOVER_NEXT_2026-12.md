# Antex: what is done and what comes next (handover, 21 Dec 2026)

This file is the whole brief. The session that wrote it had a memory you do not have, so everything you need is here or in the files it names.

## Read first

1. `CLAUDE.md` (the whole picture and how to run it locally), then `docs/ANTEX_APP.md`.
2. `docs/REVIEW_ANTEX_2026-12.md` (18 server findings) and `docs/REVIEW_ANTEX_WALK_2026-12.md` (14 web findings, 6 fixed, 5 need a decision, 3 later).
3. The method came from the BMA review, if the BMA repo is on the machine: `BMA-Demo-MMS/docs/REVIEW_2026-12-20.md`, `docs/UI_RULES.md`, `docs/PERF_PLAN.md`. Antex shares most files with BMA's committed history (commit 5eae85d) but must not receive BMA's big new modules (Company hub, finance depth, retailer profiles, cost of complexity, ramp-up).

## Rules that cannot be bent

- Antex is a prospect build. The client has not agreed to it yet. Keep changes small and reversible, with no schema change unless the finding says so.
- Antex's own local Postgres runs on port 54340: leave it alone and never write to it. Use your own throwaway database (ports 54401 for Postgres, 8141 for the API, 5241 for the web preview).
- The seed data holds real worker and customer names. Never copy them into another repo or any document outside this one. No secrets in files.
- Do not commit, push or deploy unless Wian says so in plain words.
- Work on branch `antex-lessons-dec-2026` (from `main` at 180d299). Do not switch to `main`.
- Never copy a change into Argento (`Argento_MMS`): it is live.
- UK English. No em dashes. Plain words. Sentence-case headings. Estimates stay marked "est." (see `CLAUDE.md`).
- Keep each file's own line endings. Smallest complete change. Non-trivial logic gets an assert-style check that `scripts/run-checks.mjs` picks up.

## State when this was written (all uncommitted on the branch)

- Server: South African dates in plan, quality, costing, purchasing and admin; settings values checked on write (bad value gives 400) with one minute-rate reader; `/costing/products` batched (30 to 12 ms); the planning context loaded once in the shift, TV and home routes; order cancel and line change in one transaction; dispatch and allocate take only units still in stock; job start refused when the job or its order is on hold (`docs/ANTEX_APP.md` updated); `/dashboard/metrics` made cheap. 127 of 137 GET responses were identical before and after. API typecheck 0 errors.
- Web: first load 326.0 to 129.6 kB gzip, 11 failing contrast pairs to 0, touch targets under 48 px 520 to 152 over 29 pages, 17 `window.confirm` replaced by the shared dialog (`components/confirm.tsx`), skeleton and chunk-error helpers added. Web typecheck 46 errors, same as baseline, none in `modules/ax`. `node scripts/run-checks.mjs` gives 24 files, 0 failed. (`tc-diff` prints "16 new" for `om/OrderForm`: the same errors with reworded messages.)

## A. Not finished (do these first)

1. **The browser walk stopped early.** Still to walk, with the throwaway database and Antex's own sample data: 1024x768 touch on every ax page; the tablet, workshop and TV screens; Basic against Advanced on each page; the new confirm dialogs by hand; touch targets re-measured after the later ax edits; the Planning board at 12 px text.
2. **Ten GET responses were not diffed** before and after the server fixes: `/calls`, `/care`, `/tv`, `/reports/tv` and `/costing/jobs` (4 bytes different). Probably open runs and calls moving with time. Show that, or find the cause.
3. **The dispatch and allocate guard** was not tested under real concurrency (two requests at once for the last unit).
4. **The customer status link may require sign-in when Clerk is on.** Found by reading the code only. Run it with Clerk on and fix if so, because a customer must be able to open their link.
5. **Not reviewed:** `hr.ts`, `care.ts`, `calls.ts`, the seed and sample code (skimmed only). `scripts/antex/check-*.mjs` were not run. `labels.ts` still uses the browser confirm because the print function is synchronous.

## B. Decisions only Wian can make

The 5 NEEDS DECISION rows in `docs/REVIEW_ANTEX_WALK_2026-12.md` and any NEEDS DECISION rows in `docs/REVIEW_ANTEX_2026-12.md`. Ask him, quoting the row. The behaviour changes in the server state above (job start refused on hold, dispatch only from stock) are worth mentioning to him before the client sees them.

## C. Then

Work through the SAFE NOW rows left in the server review, then the LATER rows only if Wian asks. Update both review documents as you go, and report what you proved, what you did not, and any risk, in plain words.
