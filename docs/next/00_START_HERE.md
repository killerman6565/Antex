# Antex: the next level. Start here

Written 30 December 2026 from a full read of the Antex code, the proposal, the client's email and the BMA system, and from using the app as an operator, a supervisor and the owner. Planned by the bigger model so that Sonnet can build it one package at a time.

**The short version.** The app is wide and it works: every page opens, 7 check scripts pass almost completely, and nothing crashes. The weakness is underneath. Several headline figures are wrong, the app has never been tried on Antex's real lists without sample data, and it slows to a crawl after about two years of work. So the order is: make the figures right, build the client's four requests, get the real data in, then polish.

| File | What it is |
|---|---|
| `00_START_HERE.md` | How to run this plan, the rules, the order |
| `01_FINDINGS.md` | What is wrong today, with proof, and which package fixes it |
| `02_DESIGNS.md` | How the bigger pieces must work. Read the design a package points at |
| `03_WORK_PACKAGES.md` | What to build, in order. One package is one session |
| `04_MEETING_AND_DECISIONS.md` | For the owner: questions for Antex, decisions, demo script |

Two tools came with the plan:

- `scripts/antex/repeat-findings.mjs` repeats 21 faults on a throwaway copy in about a second and prints STILL THERE or GONE. On 30 December all 21 said STILL THERE.
- `scripts/antex/volume.sql` fills a throwaway copy with two years of work, for speed tests.

## Before Sonnet starts (owner, five minutes)

1. **Make the GitHub repo private.** `killerman6565/antex` is public today. It holds staff names with clock numbers, 453 customer names and the product list. On GitHub: Settings, General, Danger zone, Change visibility. Do not push this plan before that is done.
2. Say which branch is the real one. This plan was written against `antex-lessons-dec-2026` (837db3f), which is one commit ahead of `main`.
3. Read `04_MEETING_AND_DECISIONS.md`. Packages marked **DECIDE** wait for an answer there. All the others can start.

## What to paste into Sonnet

One package is one session. Paste this and change the number:

> Read `CLAUDE.md`, then `docs/next/00_START_HERE.md`, then package **A1** in `docs/next/03_WORK_PACKAGES.md` (only that package) and the design it points at in `docs/next/02_DESIGNS.md`. First repeat the fault on a throwaway copy and show me. Then write the check that fails, make the smallest change that turns it green, look next door for the same fault, and run the gates. If the code does not look the way the package says, stop and tell me. Do not start another package. Do not push or deploy unless I say so.

## Rules for every package

1. **See it fail first.** Line numbers were right on 30 December. If a fault cannot be repeated, write that under the package and move on.
2. **One package, one commit**, with the package number first: `A1 An old open order never drops off the list`.
3. **Database changes only add.** New numbered files from `0046`. Never edit an old migration.
4. **One sum, one place.** Any calculation goes in `lib/production-calc/src/antex.ts` with a test. If you find a second copy of a sum, the package is not finished until it is gone.
5. **"Cannot say" beats a wrong number.** If a weight, price, recipe or speed is missing, the screen says what is missing and links to where it is typed. It never shows 0, 100% or a guess that looks measured.
6. **Settings owns lists and targets.** No target, limit or list may be typed into a page.
7. **Never let sample rules leak into real sums.** No `if sample` in a calculation.
8. Basic mode must show everything the client asked for. Advanced mode adds detail. It never hides a promise.
9. UK English, plain words, no em dashes, sentence-case headings, estimates marked "est.".
10. No real worker or customer name in a test, a screenshot or a document. Use Sample customer A to F.
11. When it is finished write one line under the package: `Done (date): what was proved. Not proved: ...`

## The gates

Run these before every commit. All must pass.

```
node node_modules/typescript/lib/tsc.js --build
cd lib/production-calc && node node_modules/tsx/dist/cli.mjs --test test/*.test.ts
node scripts/run-checks.mjs
for each scripts/antex/check-*.mjs with AX_API pointing at a running API on a throwaway copy
AX_THROWAWAY=1 AX_API=... DATABASE_URL=... node scripts/antex/repeat-findings.mjs
```

Then open every page you changed at 1400, 1024 x 768 and 390 px wide.

Two gates give false alarms today: `check-care` fails on "the plan goes back" and `scripts/tc-diff.mjs` lists 16 "new errors" that are only a different print order in an unused garment page. A5 and D1 fix them. Until then, those two and nothing else may be red.

## The order at a glance

| Wave | What Antex has at the end | Packages |
|---|---|---|
| **A. Right figures** | Every number on screen is true, or says it cannot say | A1 to A12 |
| **B. What the client asked for** | Targets that make sense, Cape Town stock, machine changeover times, their own words | B1 to B8 |
| **C. Real data in** | The app knows Antex's products well enough to be trusted, and Sage gets a file | C1 to C9 |
| **D. Smaller and quicker** | Far less code, fewer calls, a nightly check that everything adds up | D1 to D6 |
| **E. Look and feel** | Each role opens the app on its own answer | E1 to E6 |
| **F. Worth talking about** | Pick after the pilot starts | F1 to F8 |

Sizes: **S** is one small change. **M** is several files. **L** must be split into its numbered steps, one session each.

**If you only do ten:** A1, A2, A3, A4, A9, B1, B3, B4, B6, C1.

### The road to the January meeting

Antex opens again on 12 January. Show them their own requests working, on figures that hold up. In this order:

1. A1, A3, A4, A7, A9 (figures that would embarrass us in the room)
2. B1, B3, B4, B6 (their email, working)
3. E1 (demo data that adds up), then a dry run with the script in `04_MEETING_AND_DECISIONS.md`

Leave everything else until after the meeting. Their answers will change B2, B8, C3 and C9.

### The road to a pilot in one department

Start with **knitting**. A1 to A11, B1, B2, C1, C2, C6, C7, then ten working days on the floor with one real tablet, one scale and one Zebra printer. No new features in those ten days, only repairs.

## How to check what Sonnet did (two minutes)

Did you see the check fail first? Read only the changed lines and look for four things: a caught error that turns into an empty list, a second copy of a sum, a limit that has gone, a target typed into a page. Then change one plus to a minus by hand and watch the check go red.

**Use the bigger model again for:** A2, A5, B3, B6 step 3, D2. The rest is written so Sonnet can do it alone.
