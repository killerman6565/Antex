# Antex web shell, shared UI and speed pass: review notes

21 December 2026. Branch `antex-lessons-dec-2026`. Nothing committed. The pass ported BMA's generic UI and speed work (from BMA's working tree, wave 2) into the Antex web app and walked the ax module in a browser. It was cut short because the weekly allowance ran out, so part of the walk is not done (last section).

How it was run: own Postgres (port 54385), API (8125) and a production build served on 5225, sample data loaded, `VITE_DEMO_MODE=1`. Browser at 1366 x 768. The audit script walked 29 ax pages in one session and measured console errors, failed API calls, tiny text, contrast, touch size, left-aligned number columns and text clipping. Overlap hits on Dispatch and Settings were false alarms (rows scrolled out of a table's own box). The walk was done after the shared CSS port but before the ax page edits below, so the "after" figures for those edits were not re-measured.

## What changed

| Area | Change |
|---|---|
| Speed | `vite.config.ts`: `clsx` moved out of the charts chunk. `App.tsx`: the 15 garment modules, about 25 garment pages and their background prefetch (the demo build fetched them 3 seconds after load) are no longer imported; only the Antex app, the garment portal and robot TV routes remain. `modules/ax/prefetch.ts`: a menu link fetches its page on hover, focus or touch. Page lazy imports retry. The menu stays put while a page file loads (`page-suspense.tsx`), with a plain message and Try again if the file cannot be fetched. |
| Shared UI | `index.css` (touch 48 px, focus, reduced motion, sticky table head, 24 px checkboxes, tokens), `erp.tsx` (right-aligned number columns, sticky head, sort, loading, empty action), `ui/table.tsx`, `help-tip.tsx` and `field-tip.tsx` (tap-friendly help), `skeleton-rows.tsx`, `confirm.tsx` (shared confirm dialog and undo toast), `tableUtils.ts` with its check, `OfflineBanner`, `error-boundary`, `lazyRetry`, `chunkError`. Copied from BMA, each keeping the Antex file's line endings. |
| Contrast | `--muted-foreground` is `120 10% 38%` (BMA used 41%; 38% also passes on the accent and secondary backgrounds). Status colours for words are darker in `shared.tsx`: on track `#267a50`, at risk `#956400`, no date `#6b6b6b` (late red unchanged). Orders step strip text is white and amber-100. 12 `text-gray-400` uses are `text-muted-foreground`. Brand green `#006600` untouched. |
| Touch | The compact 34 px header applies only to a mouse (`pointer-fine`). 41 hand-set `min-h-[44px]` and `min-h-[40px]` become 48 px on touch. Side menu rows are 48 px. The old `Tip` is now `HelpTip` (24 px mark, 48 px hit area on touch). |
| Small text | 23 uses of 9, 10 and 11 px text are 12 px (`text-xs`). |
| Confirmations | 17 `window.confirm` calls in the ax module (people, order files, status link, stock count, dispatch, inbox, order cancel, new order, PIN reset, purchasing, job panel) use the shared dialog with buttons that name the outcome. `Modal` and the job panel ignore Escape and Tab from inside a confirmation. No `window.prompt` existed. |
| Other | Management table numbers are right-aligned. `toneVs` return type fixed: 4 type errors in `dash/*` that the baseline did not list are gone, so `modules/ax` has zero errors. |

## Numbers

| Measure | Before | After |
|---|---|---|
| First load, gzip (default build, Clerk on) | 326.0 kB | 129.6 kB |
| First load, gzip (`VITE_DEMO_MODE=1` build, measured last) | not built | 143.0 kB |
| Files in the build / total gzip | 257 files / 1,451.9 kB | 67 files / 502.9 kB |
| `vendor-charts` in the first load | yes (110 kB) | no |
| Light token pairs failing contrast | 11 | 0 |
| Touch targets under 48 px, 29 pages (elements counted per page) | 520 on the old 44 px rule | 152 left after the CSS port, before the ax edits (not re-measured) |
| Text nodes under 12 px, 29 pages | 224 | not re-measured |

The dark theme block is unused (nothing sets the `dark` class), so its own failing pairs were left alone.

The repo gate: `node scripts/tc-diff.mjs` gives web 46 errors against a baseline of 46, API 0. It still prints "16 new" for `om/OrderForm.tsx`, which is the same 16 errors with reworded messages (garment code, not touched). `node scripts/run-checks.mjs`: 24 check files, 0 failed (the new one is `tableUtils.check.ts`, 48 checks).

## Findings

Console errors and failed API calls: none on the 29 pages walked.

| # | Page | What was seen | Severity | Class | Fix |
|---|---|---|---|---|---|
| 1 | All | Status words in amber (2.3:1), green (4.4:1) and grey (3.5:1) on white | Medium | SAFE NOW, done | Darker text colours in `shared.tsx` |
| 2 | Orders | Step strip subtitles 3.9 and 4.1:1 on green; strip scrolled sideways at 1366 wide with the last step cut off | Low | SAFE NOW, done (colours, narrower cells); strip fit not looked at again | Check at 1366 and 1024 |
| 3 | Every page | Header buttons, Find, Help, Calls and the scan box were 34 px on a 1024 px touch tablet; tab row 40 px; side menu 47 px | Medium | SAFE NOW, done | See Touch above |
| 4 | Orders, Planning, Reports | 110, 66 and 40 text nodes at 9 to 11 px | Medium | SAFE NOW, done | 12 px. Gantt tiles were not looked at after this; check the tile text still fits |
| 5 | Management | Uptime, Open orders and Rejects columns left-aligned | Low | SAFE NOW, done | Right-aligned |
| 6 | Overview, dashboards | `text-gray-400` zeros and "Pick a product" at 2.6:1 | Low | SAFE NOW, done | Muted foreground |
| 7 | Gantt (Planning) | Job tiles are 8 to 29 px wide because width follows time; a thumb cannot hit them | Medium on a tablet | LATER | A list or card view for touch (a list view exists; offer it as the default under 1100 px wide on touch) |
| 8 | Dispatch, Settings and any long table | A table taller than 70 vh now scrolls in its own box inside a page that also scrolls | Low | NEEDS DECISION | Keep (heading stays in view), or limit the box to pages where the table is the whole page |
| 9 | Customer status link (`/status/:token`) | From the code: with Clerk on, `AuthenticatedRoutes` has no public route for it, so a customer would be sent to sign-in. Not run (no Clerk here) | High if confirmed | NEEDS DECISION | Add a route outside the sign-in check and make sure the API route is public. Needs a production-mode test |
| 10 | Labels (`labels.ts`, `sizeOk`) | Still uses the browser's confirm, once per device per label size. The function is synchronous, so it cannot wait for the shared dialog | Low | LATER | Make `printUnitLabels` async and update its callers |
| 11 | Garment code | `shell/settings.tsx` still has a `window.confirm`; it is no longer mounted. `PortalModule` and `RobotTv` routes are still mounted in `App.tsx` and mean nothing for Antex | Low | NEEDS DECISION | Delete the garment folders, or mount nothing from them |
| 12 | Care | `/care/calls` ended on `/care/overview` in the walk. Not checked whether it is a redirect or a missing tab | Low | NEEDS DECISION | Check `Care.tsx` tabs against the menu entry "Calls" |
| 13 | CSS | Tailwind scans the garment folders, so the stylesheet is 20 kB gzip instead of a little less | Low | LATER | Restrict the sources in `index.css` and compare |
| 14 | `App.tsx` | Several lines of garment routing were removed. They are in git history (`main`) | Info | NEEDS DECISION | Confirm Wian is happy for the dead code to go |

## Not ported, and why

- `TrendChartLazy` and `TrendChart`, `ModuleDashboard`: the ax module draws its charts with CSS and SVG and does not use recharts, so there is nothing to load lazily. The clsx fix alone took the charts file out of the first load.
- `help-button.tsx` lazy help: ax has its own help panel and word list (8 kB raw), so nothing to split.
- `queryClientDefaults.ts`, `sharedPoll.ts`: ax loads through `useLoad` and `usePoll`; only the permissions query uses react-query and it sets its own rules. `App.tsx` got the one-line default (60 seconds, no refetch on focus).
- `shell/prefetch.ts`: replaced by `modules/ax/prefetch.ts` for the ax pages. No kiosk warm-up was added.
- Hub size: no menu group has more than seven entries (Shop floor and Stores and despatch have six). The Settings page tab row was not counted.
- BMA wave 1 and 2 business modules and migrations 0038 and later: not touched.

## Not done (reason: weekly allowance ran out)

- 1024 x 768 touch walk, and a real touch pointer test (the touch figures are computed from the CSS rules, not from a touch device).
- Tablet and floor screens (`/tablet`, `/workshop`, `/tv`), the customer status page, order detail tabs, Settings tabs (12 tabs listed in `ANTEX_APP.md`, not counted), Basic against Advanced behaviour, and the nine tests as a formal pass on each page.
- Looking at the new confirmation dialogs in the browser. They compile and the type check is clean, but no confirm was triggered by hand.
- Re-measuring touch, small text and contrast after the ax edits, and a visual check of the Planning board at 12 px text.
- Production mode (Clerk on) was not run.
