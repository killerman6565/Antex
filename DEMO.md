# BMA Demo MMS: how to run and reset the demo

This repo is the BMA sales demo of the full system: Materials (stores), Order Management, Production Robot, Costing and Settings. It opens with no sign-in and every visitor is an administrator. All data is fictional.

Demo mode is on by default. To switch the sign-in back on, set `DEMO_MODE=0` (server) and `VITE_DEMO_MODE=0` (front end) and add the Clerk keys.

## First time on Replit

1. Pull the branch: in the Shell, `git fetch origin && git checkout demo-update` (or merge it into `main`).
2. `pnpm install`
3. `pnpm run typecheck`. Send any errors back before going further.
4. Start the app (Run button). Wait until the API server is up.
5. Seed, once, on an empty database: `node scripts/seed-demo.mjs`
6. Read the output. Every line is `ok` or `FAIL`. A failed step does not stop the rest, so one FAIL does not lose the demo.

To seed only some sections: `node scripts/seed-demo.mjs ref om` (sections: ref, om, robot, costing, mms; this is also the order they run in).

## Seed on the day

Order Management's Quality Meeting page opens on "last Monday to Sunday" as of the day you look at it. Seed on the day of the demo, or the weekend before, so that week has failures to show.

## Resetting

The seed skips any section that already has data. To start again:

- Order Management, Settings, Production Robot, Costing live in PostgreSQL. Run `DROP SCHEMA public CASCADE; CREATE SCHEMA public;` in the Replit database console, restart the app (it recreates the tables), then seed again.
- Materials (stores) live in Replit Database. Clear its keys from the Replit Database tool, then seed again.

## What is where

- `scripts/seed-demo.mjs` runs the sections.
- `scripts/demo/cast.mjs` is the one list of fictional customers, garments, lines and people every section uses.
- `scripts/demo/{ref,om,robot,costing,mms}.mjs` are the sections.
- `scripts/demo/lib.mjs` has the shared helpers.

## End of shift, losses and OEE

- **End of shift** (Production Robot menu) records each line's lost time by reason and the end-of-line quality check (units checked, rejected, reworked, defects by type). Output, operators, minutes and SMV come from Line setup and the hourly scores.
- The Dashboard's **Losses, quality and OEE** section shows OEE, availability, performance and quality, the top lost-time drivers, OEE by line, reject and rework by day, and top defects. It uses only line days that have an End of shift record.
- Lost-time reasons, defect types and the OEE target are in Settings, Production Robot.
- The demo factory fills End of shift for its demo lines automatically (also on a database that was seeded before this was added). Remove demo data takes these records out too.
- OEE here is labour-based for sewing lines: availability x performance x quality in operator minutes, which equals efficiency x quality.

## Known quirks

- Stores history entries and "received this week" totals are stamped with today's date by the server. Roll and delivery dates are backdated correctly.
- The Order Management OTIF Report counts open orders as misses, so its overall figure looks low.
- The Production Robot's Board and TV have no scores for today: enter some live to show the screens working.

## Bundles (BMA only)

- **Production Robot, Bundles** splits a cut order into numbered bundles by size (bundles of 10, a short last bundle per size), prints the tickets (barcode, tear-off ON LINE and OFF LINE stubs), the work bundle summary and the line finishing recon, and takes scans on and off the line with perfects and rejects. A demo run is made the first time the page is opened in demo mode.
- It is not in the Argento app.

## Per-deployment switches

- `src/lib/features.ts` (web) and `src/lib/features.ts` (api-server) switch the QMS and the factory data load. Both are off here. See `CLAUDE.md` for what differs from Argento and how to bring its changes in.