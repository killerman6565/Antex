# Antex web pages: build brief

You are building some of the web pages of the Antex production system. The server side is finished and tested; the shell, routes, shared helpers and one empty placeholder page per route exist. You replace the placeholder pages you own with working ones.

## The product in one paragraph

Antex cc (KwaZulu-Natal) makes elastic, braided cord and woven tape in five departments: knitting, weaving, braiding, school cord and decor. It is replacing Autodesk Fusion Operations with this system, built by BMA. Orders (in metres) come from back office or the departments, become jobs on machines on a planning board, are run from tablets at the machines, are packed and labelled with unique barcodes, go into finished stock, and are dispatched. Raw material (yarn, spandex, rubber, thread) is kept by lot in kilograms. Dashboards show uptime against the 85% target, lost time per reason costed at the minute rate (R3.342 a minute), rejects, overproduction and more. The people who use it: back office clerks (orders), department supervisors (planning), operators on tablets (many are not strong readers: big colour buttons, few words, English, Afrikaans, Zulu, Sesotho), packers, the stores manager, the MD (Richard) looking at dashboards, and TV screens on the factory floor.

What the MD asked for in the 11 December call, which the pages must meet: orders entered in under 2 minutes (Fusion takes 30) using pre-populated product lists and dropdowns, with a repeat-last-order option; one place for orders instead of four or five email inboxes; a production plan Gantt for the whole factory with a button for each department; hover over a tile for customer, metres, product, predicted finish and on track or late; colour-coded tiles; a draft plan (dotted tiles) that department heads approve and reshuffle; the set-up sheet digitised and pushed to the tablet; the stopwatch for the first 10 metres replaced by a measured run speed; one operator running several machines; stop reasons with a running timer and an operator restart; rejects and reworks captured at the machine or packing; detailed labels (product, quantity, gross and net weight, unique barcode); finished goods by customer (boxes, metres, value) and raw material by yarn type (kg available against allocated, reorder prompt); overproduction reports; an order overview for back office with drill-down by department; a TV mode with green, amber and red; two operators sharing one tablet with separate logins (clock number); keep it simple ("strip it back").

## Where things are

- Repo: `C:\Users\WianKellerman\code\Antex` (pnpm monorepo). Web app: `artifacts/fabric-wms/src`. Your pages: `artifacts/fabric-wms/src/modules/ax/pages/*.tsx` (and any folder you make next to them, named for your area).
- Shared, do not edit (ask for what you need in your report instead): `modules/ax/shared.tsx` (formatting, `useLookups`, `usePoll`, `DeptButtons`, `RiskPill`, `Stat`, `useQueryParam`, `axApi`, `send`), `modules/ax/types.ts`, `modules/ax/AxApp.tsx` (shell and routes), `components/erp.tsx` (`PageHead, Btn, Card, Notice, Field, inputCls, Table, Badge, useLoad, fmtMoney, fmtDate`), `lib/erpApi.ts`, `lib/printKit.ts`, `lib/orderForms.ts` (`openAndPrint`), `lib/code128.ts` (`code128Svg`), `lib/qr.ts`.
- The API: `artifacts/api-server/src/ax/*.ts`. Read the router files for the endpoints you use (they are short and commented). Mounted at `/api/ax`; the web calls it with `axApi("/path")` and `axApi("/path", send("POST", body))`. Responses and error messages are plain English; show `e.message` to the person.
- Pure calculations (weights, planning status, uptime) you may import: `@workspace/production-calc/antex`.
- Old garment modules under `modules/` (om, cutting, fg and so on) are unused leftovers. Look at them only for style; do not import from them, except shared components listed above.

## Running it

An API is running on `http://127.0.0.1:8091` against a local Postgres with Antex's real masters (2,554 products, 124 machines, 43 people, 700 raw materials, 453 customers) plus sample data (customers named "Sample customer A to F", 29 orders, runs, stops, rejects, packed stock, raw material lots). A Vite dev server with hot reload is on `http://127.0.0.1:5191` (it proxies `/api`). Do not stop or restart either. Do not call `/admin/sample/clear` or `/admin/sample/load`. You may create and change data to test (use the Sample customers); keep it modest.

To look at your page use the browser tools (`mcp__Claude_Browser__*`): open your own tab with `tabs_create`, navigate to `http://127.0.0.1:5191/<route>`, take screenshots at desktop width (around 1400 px) and for tablet/phone pages at 768 px with `resize_window`, then reset to `desktop`. Close your tab when done. Other people are using the same browser pane, so never close tabs you did not open.

Type-check (takes about 30 seconds; the repo has older errors, only fix errors in your own files):

```
cd C:\Users\WianKellerman\code\Antex\artifacts\fabric-wms
node ../../node_modules/typescript/lib/tsc.js -p tsconfig.json --noEmit --pretty false | findstr "modules/ax"
```

Do not run `git` commands that change anything. Do not commit. Do not edit files you do not own. Do not add npm packages.

## Style and rules

- Plain English a smart non-expert understands. UK spelling (colour, organise, metre, programme). No em dashes anywhere (use a colon, a comma or a full stop). Sentence case for headings and buttons. Avoid: robust, seamless, leverage, delve, unlock, streamline, "in today's". Numbers: metres as `1 250 m` style via `fmtM`, rand as `R 12 345` via `fmtRand`, times in South African time via the helpers.
- Use Tailwind classes like the rest of the app (`rounded border border-gray-200 bg-white p-3`). Primary colour is the theme's `primary` (green). Risk colours are one meaning everywhere: green on track, amber at risk, red late, grey no due date (`RISK_COLOUR`). Always pair a colour with a word or icon.
- Accessibility: every input has a label, buttons are real buttons, focus is visible, colour is never the only signal, dialogs trap focus and close on Escape. Tablet and packing screens: touch targets at least 56 px high, large type, one task per screen.
- Keep each page responsive (desktop first for back office and planning, tablet first for the tablet, packing and TV pages).
- Empty, loading and error states for every list and form. Disable buttons while saving. Confirm before anything destructive (cancel, void). Server errors with `needsConfirm` (HTTP 409) should ask the person to confirm and resend with the flag the message names (`confirm: true` or `force: true`).
- Simple code: small components, no new abstractions you do not need. Comment only the why. If something is a shortcut, say so in a one-line comment (`shortcut: <limit>, <when to upgrade>`).
- Anything on screen that is an estimate (head counts, packaging weights, beam yield, default speeds) is marked "est." in the data; show that.
- The pages are for real use on Monday: handle bad input and slow networks sensibly, not just the happy path.

## What to hand back

A short report: the files you made, what you verified (type-check clean for your files; pages opened in the browser; which write actions you exercised), what is incomplete or unclear, and any API change you need (name the endpoint and the exact change). Do not claim something works unless you saw it work.
