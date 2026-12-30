# Who can reach what

Written by `scripts/antex/check-access.mjs --write`, which tries every route with sign-in on. Do not edit by hand.

An account with no role can open nothing. "x" means that role is let in. Administrator is set in the sign-in service; the other roles on the Sign-ins screen.
A planner or supervisor can also be limited to departments: they can look everywhere and change only their own.
Prices and costs are sent only to roles with `ax.money`: Administrator, Management, Planner, Supervisor, Back office.

| Route | Needs | Administrator | Management | Planner | Supervisor | Back office | Stores | Despatch | Packing | Tablet | Look only |
|---|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| GET /admin/audit | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/backups | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/backups/:name | admin | x | x |  |  |  |  |  |  |  |  |
| POST /admin/backups/run | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/export | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/export-all.json | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/export/:table.csv | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/health | admin | x | x |  |  |  |  |  |  |  |  |
| POST /admin/health | admin | x | x |  |  |  |  |  |  |  |  |
| POST /admin/sample/clear | admin | x | x |  |  |  |  |  |  |  |  |
| POST /admin/sample/load | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/sample/status | admin | x | x |  |  |  |  |  |  |  |  |
| GET /admin/scopes | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /admin/scopes/:userId | admin | x | x |  |  |  |  |  |  |  |  |
| GET /batch/ | view | x | x | x | x | x | x | x | x | x | x |
| DELETE /calendar | admin | x | x |  |  |  |  |  |  |  |  |
| GET /calendar | view | x | x | x | x | x | x | x | x | x | x |
| PUT /calendar | admin | x | x |  |  |  |  |  |  |  |  |
| GET /calls/ | view | x | x | x | x | x | x | x | x | x | x |
| POST /calls/ | floor | x |  |  | x |  | x | x | x | x |  |
| POST /calls/:id/ack | floor | x |  |  | x |  | x | x | x | x |  |
| POST /calls/:id/close | floor | x |  |  | x |  | x | x | x | x |  |
| GET /calls/open | view | x | x | x | x | x | x | x | x | x | x |
| GET /calls/report | view | x | x | x | x | x | x | x | x | x | x |
| GET /calls/types | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/assignments | view | x | x | x | x | x | x | x | x | x | x |
| PUT /care/assignments | plan | x |  | x | x | x |  |  |  |  |  |
| POST /care/assignments/copy | plan | x |  | x | x | x |  |  |  |  |  |
| GET /care/blocks | view | x | x | x | x | x | x | x | x | x | x |
| POST /care/blocks | plan | x |  | x | x | x |  |  |  |  |  |
| DELETE /care/blocks/:id | plan | x |  | x | x | x |  |  |  |  |  |
| GET /care/breakdowns | view | x | x | x | x | x | x | x | x | x | x |
| POST /care/breakdowns | floor | x |  |  | x |  | x | x | x | x |  |
| GET /care/breakdowns/:id | view | x | x | x | x | x | x | x | x | x | x |
| PUT /care/breakdowns/:id | edit | x |  | x | x | x |  |  |  |  |  |
| POST /care/breakdowns/:id/close | floor | x |  |  | x |  | x | x | x | x |  |
| POST /care/breakdowns/:id/parts | edit | x |  | x | x | x |  |  |  |  |  |
| GET /care/downtime | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/failure-modes | view | x | x | x | x | x | x | x | x | x | x |
| POST /care/failure-modes | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /care/failure-modes/:id | admin | x | x |  |  |  |  |  |  |  |  |
| GET /care/machines/:code/history | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/overview | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/reasons | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/repeat | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/services | view | x | x | x | x | x | x | x | x | x | x |
| POST /care/services | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /care/services/:id | edit | x |  | x | x | x |  |  |  |  |  |
| POST /care/services/:id/done | floor | x |  |  | x |  | x | x | x | x |  |
| GET /care/services/due | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/services/log | view | x | x | x | x | x | x | x | x | x | x |
| GET /care/spares | view | x | x | x | x | x | x | x | x | x | x |
| POST /care/spares | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /care/spares/:id | edit | x |  | x | x | x |  |  |  |  |  |
| POST /care/spares/:id/adjust | edit | x |  | x | x | x |  |  |  |  |  |
| GET /care/summary | view | x | x | x | x | x | x | x | x | x | x |
| GET /checklists | view | x | x | x | x | x | x | x | x | x | x |
| PUT /checklists/:code | admin | x | x |  |  |  |  |  |  |  |  |
| GET /costing/jobs | money | x | x | x | x | x |  |  |  |  |  |
| GET /costing/jobs/:id | money | x | x | x | x | x |  |  |  |  |  |
| GET /costing/margin | money | x | x | x | x | x |  |  |  |  |  |
| GET /costing/prices | money | x | x | x | x | x |  |  |  |  |  |
| GET /costing/prices/:code | money | x | x | x | x | x |  |  |  |  |  |
| PUT /costing/prices/:code | admin | x | x |  |  |  |  |  |  |  |  |
| GET /costing/product/:code | money | x | x | x | x | x |  |  |  |  |  |
| GET /costing/products | money | x | x | x | x | x |  |  |  |  |  |
| POST /costing/quote | money | x | x | x | x | x |  |  |  |  |  |
| GET /counts | view | x | x | x | x | x | x | x | x | x | x |
| POST /counts | stock | x |  | x | x | x | x | x |  |  |  |
| GET /counts/:id | view | x | x | x | x | x | x | x | x | x | x |
| POST /counts/:id/approve | admin | x | x |  |  |  |  |  |  |  |  |
| POST /counts/:id/cancel | stock | x |  | x | x | x | x | x |  |  |  |
| POST /counts/:id/scan | stock | x |  | x | x | x | x | x |  |  |  |
| GET /customers | view | x | x | x | x | x | x | x | x | x | x |
| POST /customers | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /customers/:id | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /departments/:key | admin | x | x |  |  |  |  |  |  |  |  |
| GET /dispatch | view | x | x | x | x | x | x | x | x | x | x |
| POST /dispatch | stock | x |  | x | x | x | x | x |  |  |  |
| GET /dispatch/:id | view | x | x | x | x | x | x | x | x | x | x |
| POST /dispatch/:id/cancel | stock | x |  | x | x | x | x | x |  |  |  |
| POST /dispatch/:id/return | stock | x |  | x | x | x | x | x |  |  |  |
| POST /dispatch/:id/sign | stock | x |  | x | x | x | x | x |  |  |  |
| GET /dispatch/:id/signed-copy | view | x | x | x | x | x | x | x | x | x | x |
| GET /dispatch/order/:orderId | view | x | x | x | x | x | x | x | x | x | x |
| GET /dispatch/ready-orders | view | x | x | x | x | x | x | x | x | x | x |
| GET /finished/summary | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/changeovers/:id/reason | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/checklists/:code | floor | x |  |  | x |  | x | x | x | x |  |
| GET /floor/checklists/due | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/jobs/:id/finish | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/jobs/:id/output | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/jobs/:id/setup | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/jobs/:id/setup-start | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/jobs/:id/start | floor | x |  |  | x |  | x | x | x | x |  |
| GET /floor/jobs/:id/yarn | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/language | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/login | view | x | x | x | x | x | x | x | x | x | x |
| GET /floor/machines | view | x | x | x | x | x | x | x | x | x | x |
| GET /floor/machines/:code | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/machines/:code/status | plan | x |  | x | x | x |  |  |  |  |  |
| POST /floor/machines/:code/stop | floor | x |  |  | x |  | x | x | x | x |  |
| GET /floor/operator/:clock | view | x | x | x | x | x | x | x | x | x | x |
| GET /floor/people | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/pin | view | x | x | x | x | x | x | x | x | x | x |
| POST /floor/rejects | floor | x |  |  | x |  | x | x | x | x |  |
| PUT /floor/stops/:id | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/stops/:id/resume | floor | x |  |  | x |  | x | x | x | x |  |
| POST /floor/waste | floor | x |  |  | x |  | x | x | x | x |  |
| GET /hr/attendance | view | x | x | x | x | x | x | x | x | x | x |
| PUT /hr/attendance | plan | x |  | x | x | x |  |  |  |  |  |
| POST /hr/attendance/all-present | plan | x |  | x | x | x |  |  |  |  |  |
| GET /hr/attendance/summary | view | x | x | x | x | x | x | x | x | x | x |
| GET /hr/roster | view | x | x | x | x | x | x | x | x | x | x |
| PUT /hr/roster | plan | x |  | x | x | x |  |  |  |  |  |
| POST /hr/roster/copy | plan | x |  | x | x | x |  |  |  |  |  |
| GET /hr/skills | view | x | x | x | x | x | x | x | x | x | x |
| POST /hr/skills | plan | x |  | x | x | x |  |  |  |  |  |
| PUT /hr/skills-level | plan | x |  | x | x | x |  |  |  |  |  |
| PUT /hr/skills/:id | plan | x |  | x | x | x |  |  |  |  |  |
| GET /hr/skills/check | view | x | x | x | x | x | x | x | x | x | x |
| POST /hr/skills/from-machines | plan | x |  | x | x | x |  |  |  |  |  |
| POST /imports/ | admin | x | x |  |  |  |  |  |  |  |  |
| POST /imports/:id/undo | admin | x | x |  |  |  |  |  |  |  |  |
| GET /imports/last | admin | x | x |  |  |  |  |  |  |  |  |
| POST /imports/preview | admin | x | x |  |  |  |  |  |  |  |  |
| GET /inbox/ | view | x | x | x | x | x | x | x | x | x | x |
| POST /inbox/ | edit | x |  | x | x | x |  |  |  |  |  |
| GET /inbox/:id | view | x | x | x | x | x | x | x | x | x | x |
| POST /inbox/:id/converted | edit | x |  | x | x | x |  |  |  |  |  |
| POST /inbox/:id/dismiss | edit | x |  | x | x | x |  |  |  |  |  |
| GET /lookups | view | x | x | x | x | x | x | x | x | x | x |
| GET /machines | view | x | x | x | x | x | x | x | x | x | x |
| POST /machines | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /machines/:code | admin | x | x |  |  |  |  |  |  |  |  |
| GET /materials/ | view | x | x | x | x | x | x | x | x | x | x |
| POST /materials/ | stock | x |  | x | x | x | x | x |  |  |  |
| GET /materials/:code | view | x | x | x | x | x | x | x | x | x | x |
| PUT /materials/:code | stock | x |  | x | x | x | x | x |  |  |  |
| GET /materials/capacity | view | x | x | x | x | x | x | x | x | x | x |
| POST /materials/count | stock | x |  | x | x | x | x | x |  |  |  |
| GET /materials/cover | view | x | x | x | x | x | x | x | x | x | x |
| POST /materials/issue | stock | x |  | x | x | x | x | x |  |  |  |
| GET /materials/job/:id | view | x | x | x | x | x | x | x | x | x | x |
| GET /materials/lot/:id | view | x | x | x | x | x | x | x | x | x | x |
| POST /materials/receive | stock | x |  | x | x | x | x | x |  |  |  |
| GET /materials/recipes | view | x | x | x | x | x | x | x | x | x | x |
| GET /materials/recipes/:code | view | x | x | x | x | x | x | x | x | x | x |
| PUT /materials/recipes/:code | stock | x |  | x | x | x | x | x |  |  |  |
| POST /materials/recipes/import | stock | x |  | x | x | x | x | x |  |  |  |
| POST /materials/return | stock | x |  | x | x | x | x | x |  |  |  |
| GET /materials/shortages | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/ | view | x | x | x | x | x | x | x | x | x | x |
| POST /orders/ | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/:id | view | x | x | x | x | x | x | x | x | x | x |
| PUT /orders/:id | edit | x |  | x | x | x |  |  |  |  |  |
| POST /orders/:id/close-short | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/:id/files | view | x | x | x | x | x | x | x | x | x | x |
| POST /orders/:id/files | edit | x |  | x | x | x |  |  |  |  |  |
| POST /orders/:id/lines | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/aliases | view | x | x | x | x | x | x | x | x | x | x |
| POST /orders/aliases | edit | x |  | x | x | x |  |  |  |  |  |
| DELETE /orders/aliases/:id | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/aliases/search | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/duplicate | view | x | x | x | x | x | x | x | x | x | x |
| DELETE /orders/files/:fid | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/files/:fid | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/groups | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/last | view | x | x | x | x | x | x | x | x | x | x |
| PUT /orders/lines/:id | edit | x |  | x | x | x |  |  |  |  |  |
| POST /orders/lines/:id/reopen | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/links | view | x | x | x | x | x | x | x | x | x | x |
| POST /orders/links | edit | x |  | x | x | x |  |  |  |  |  |
| POST /orders/links/:id/revoke | edit | x |  | x | x | x |  |  |  |  |  |
| GET /orders/otif | view | x | x | x | x | x | x | x | x | x | x |
| POST /orders/parse | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/stock-check | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/summary | view | x | x | x | x | x | x | x | x | x | x |
| GET /orders/usual | view | x | x | x | x | x | x | x | x | x | x |
| GET /owner/ | view | x | x | x | x | x | x | x | x | x | x |
| POST /packaging | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /packaging/:key | admin | x | x |  |  |  |  |  |  |  |  |
| POST /packing/box | pack | x |  |  | x |  | x | x | x |  |  |
| POST /packing/calc | view | x | x | x | x | x | x | x | x | x | x |
| GET /packing/ready | view | x | x | x | x | x | x | x | x | x | x |
| GET /packing/run-label/:jobId | view | x | x | x | x | x | x | x | x | x | x |
| POST /packing/units | pack | x |  |  | x |  | x | x | x |  |  |
| GET /people | view | x | x | x | x | x | x | x | x | x | x |
| POST /people | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /people/:clock | edit | x |  | x | x | x |  |  |  |  |  |
| POST /people/:clock/pin | edit | x |  | x | x | x |  |  |  |  |  |
| POST /people/badges | edit | x |  | x | x | x |  |  |  |  |  |
| GET /places/ | view | x | x | x | x | x | x | x | x | x | x |
| POST /places/ | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /places/:key | admin | x | x |  |  |  |  |  |  |  |  |
| GET /places/:key/count | view | x | x | x | x | x | x | x | x | x | x |
| POST /places/:key/counts | edit | x |  | x | x | x |  |  |  |  |  |
| POST /places/:key/notes | stock | x |  | x | x | x | x | x |  |  |  |
| POST /plan/approve | plan | x |  | x | x | x |  |  |  |  |  |
| GET /plan/board | view | x | x | x | x | x | x | x | x | x | x |
| POST /plan/discard | plan | x |  | x | x | x |  |  |  |  |  |
| POST /plan/draft | plan | x |  | x | x | x |  |  |  |  |  |
| PUT /plan/jobs/:id | plan | x |  | x | x | x |  |  |  |  |  |
| POST /plan/jobs/:id/assign | plan | x |  | x | x | x |  |  |  |  |  |
| POST /plan/jobs/:id/cancel | plan | x |  | x | x | x |  |  |  |  |  |
| GET /plan/jobs/:id/card | view | x | x | x | x | x | x | x | x | x | x |
| GET /plan/jobs/:id/changeover | view | x | x | x | x | x | x | x | x | x | x |
| GET /plan/jobs/:id/machines | view | x | x | x | x | x | x | x | x | x | x |
| POST /plan/jobs/:id/move | plan | x |  | x | x | x |  |  |  |  |  |
| POST /plan/jobs/:id/split | plan | x |  | x | x | x |  |  |  |  |  |
| POST /plan/jobs/:id/unassign | plan | x |  | x | x | x |  |  |  |  |  |
| POST /plan/promise | edit | x |  | x | x | x |  |  |  |  |  |
| GET /plan/quote | view | x | x | x | x | x | x | x | x | x | x |
| POST /plan/recalc | plan | x |  | x | x | x |  |  |  |  |  |
| GET /plan/swaps | view | x | x | x | x | x | x | x | x | x | x |
| GET /products | view | x | x | x | x | x | x | x | x | x | x |
| POST /products | edit | x |  | x | x | x |  |  |  |  |  |
| GET /products/:code | view | x | x | x | x | x | x | x | x | x | x |
| PUT /products/:code | edit | x |  | x | x | x |  |  |  |  |  |
| POST /products/:code/rate | edit | x |  | x | x | x |  |  |  |  |  |
| POST /products/bulk | edit | x |  | x | x | x |  |  |  |  |  |
| GET /products/made-from-suggestions | view | x | x | x | x | x | x | x | x | x | x |
| GET /products/piece-suggestions | view | x | x | x | x | x | x | x | x | x | x |
| GET /purchasing/pos | view | x | x | x | x | x | x | x | x | x | x |
| POST /purchasing/pos | stock | x |  | x | x | x | x | x |  |  |  |
| GET /purchasing/pos/:id | view | x | x | x | x | x | x | x | x | x | x |
| PUT /purchasing/pos/:id | stock | x |  | x | x | x | x | x |  |  |  |
| POST /purchasing/pos/:id/cancel | stock | x |  | x | x | x | x | x |  |  |  |
| POST /purchasing/pos/:id/close | stock | x |  | x | x | x | x | x |  |  |  |
| POST /purchasing/pos/:id/receive | stock | x |  | x | x | x | x | x |  |  |  |
| POST /purchasing/pos/:id/send | stock | x |  | x | x | x | x | x |  |  |  |
| POST /purchasing/pos/from-reorder | stock | x |  | x | x | x | x | x |  |  |  |
| GET /purchasing/price-history | money | x | x | x | x | x |  |  |  |  |  |
| GET /purchasing/quarantine | view | x | x | x | x | x | x | x | x | x | x |
| POST /purchasing/quarantine/:id | plan | x |  | x | x | x |  |  |  |  |  |
| GET /purchasing/scorecard | view | x | x | x | x | x | x | x | x | x | x |
| GET /purchasing/stocktakes | view | x | x | x | x | x | x | x | x | x | x |
| POST /purchasing/stocktakes | stock | x |  | x | x | x | x | x |  |  |  |
| GET /purchasing/stocktakes/:id | view | x | x | x | x | x | x | x | x | x | x |
| POST /purchasing/stocktakes/:id/approve | plan | x |  | x | x | x |  |  |  |  |  |
| POST /purchasing/stocktakes/:id/cancel | stock | x |  | x | x | x | x | x |  |  |  |
| PUT /purchasing/stocktakes/:id/counts | stock | x |  | x | x | x | x | x |  |  |  |
| POST /purchasing/stocktakes/:id/reject | plan | x |  | x | x | x |  |  |  |  |  |
| POST /purchasing/stocktakes/:id/submit | stock | x |  | x | x | x | x | x |  |  |  |
| GET /purchasing/suppliers | view | x | x | x | x | x | x | x | x | x | x |
| POST /purchasing/suppliers | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /purchasing/suppliers/:id | edit | x |  | x | x | x |  |  |  |  |  |
| GET /quality/checks/due | view | x | x | x | x | x | x | x | x | x | x |
| GET /quality/complaints | view | x | x | x | x | x | x | x | x | x | x |
| POST /quality/complaints | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /quality/complaints/:id | edit | x |  | x | x | x |  |  |  |  |  |
| POST /quality/complaints/:id/ncr | edit | x |  | x | x | x |  |  |  |  |  |
| GET /quality/holds | view | x | x | x | x | x | x | x | x | x | x |
| POST /quality/holds | floor | x |  |  | x |  | x | x | x | x |  |
| POST /quality/holds/:id/release | plan | x |  | x | x | x |  |  |  |  |  |
| GET /quality/holds/check/:code | view | x | x | x | x | x | x | x | x | x | x |
| GET /quality/holds/state | view | x | x | x | x | x | x | x | x | x | x |
| POST /quality/inspections | stock | x |  | x | x | x | x | x |  |  |  |
| GET /quality/lots | view | x | x | x | x | x | x | x | x | x | x |
| PUT /quality/lots/:id/dye-lot | stock | x |  | x | x | x | x | x |  |  |  |
| GET /quality/ncrs | view | x | x | x | x | x | x | x | x | x | x |
| POST /quality/ncrs | edit | x |  | x | x | x |  |  |  |  |  |
| PUT /quality/ncrs/:id | edit | x |  | x | x | x |  |  |  |  |  |
| GET /quality/overview | view | x | x | x | x | x | x | x | x | x | x |
| GET /quality/readings | view | x | x | x | x | x | x | x | x | x | x |
| POST /quality/readings | floor | x |  |  | x |  | x | x | x | x |  |
| GET /quality/specs | view | x | x | x | x | x | x | x | x | x | x |
| POST /quality/specs | plan | x |  | x | x | x |  |  |  |  |  |
| PUT /quality/specs/:id | plan | x |  | x | x | x |  |  |  |  |  |
| GET /quality/summary | view | x | x | x | x | x | x | x | x | x | x |
| GET /quality/trace/:code | view | x | x | x | x | x | x | x | x | x | x |
| GET /quality/trend | view | x | x | x | x | x | x | x | x | x | x |
| GET /ready/ | view | x | x | x | x | x | x | x | x | x | x |
| GET /reasons | view | x | x | x | x | x | x | x | x | x | x |
| POST /reasons | admin | x | x |  |  |  |  |  |  |  |  |
| PUT /reasons/:id | admin | x | x |  |  |  |  |  |  |  |  |
| GET /reports/changeovers | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/counters | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/heads | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/home | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/lost-time | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/output | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/overproduction | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/rates | view | x | x | x | x | x | x | x | x | x | x |
| POST /reports/rates/:code/accept | edit | x |  | x | x | x |  |  |  |  |  |
| POST /reports/rates/refresh | edit | x |  | x | x | x |  |  |  |  |  |
| GET /reports/rejects | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/tv | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/uptime | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/value | money | x | x | x | x | x |  |  |  |  |  |
| GET /reports/waste | view | x | x | x | x | x | x | x | x | x | x |
| GET /reports/weekly | view | x | x | x | x | x | x | x | x | x | x |
| PUT /routes/:key | admin | x | x |  |  |  |  |  |  |  |  |
| POST /sage/accept | edit | x |  | x | x | x |  |  |  |  |  |
| POST /sage/match | edit | x |  | x | x | x |  |  |  |  |  |
| GET /sage/unmatched | edit | x |  | x | x | x |  |  |  |  |  |
| GET /settings | view | x | x | x | x | x | x | x | x | x | x |
| PUT /settings/:key | admin | x | x |  |  |  |  |  |  |  |  |
| POST /shift/actions | edit | x |  | x | x | x |  |  |  |  |  |
| POST /shift/actions/:id/done | edit | x |  | x | x | x |  |  |  |  |  |
| GET /shift/auto | view | x | x | x | x | x | x | x | x | x | x |
| GET /shift/find | view | x | x | x | x | x | x | x | x | x | x |
| GET /shift/huddle | view | x | x | x | x | x | x | x | x | x | x |
| GET /shift/morning | view | x | x | x | x | x | x | x | x | x | x |
| GET /shift/reports | view | x | x | x | x | x | x | x | x | x | x |
| POST /shift/reports | edit | x |  | x | x | x |  |  |  |  |  |
| GET /targets/ | view | x | x | x | x | x | x | x | x | x | x |
| PUT /targets/ | admin | x | x |  |  |  |  |  |  |  |  |
| GET /targets/actuals | view | x | x | x | x | x | x | x | x | x | x |
| GET /units | view | x | x | x | x | x | x | x | x | x | x |
| POST /units/:id/allocate | stock | x |  | x | x | x | x | x |  |  |  |
| POST /units/:id/move | stock | x |  | x | x | x | x | x |  |  |  |
| POST /units/:id/unallocate | stock | x |  | x | x | x | x | x |  |  |  |
| POST /units/:id/void | stock | x |  | x | x | x | x | x |  |  |  |
| GET /units/find/:code | view | x | x | x | x | x | x | x | x | x | x |
| GET /units/scan/:label | view | x | x | x | x | x | x | x | x | x | x |

Not behind a sign-in, each with its own key: `POST /api/ax/inbox/ingest` (mail rule, off unless `AX_INBOX_KEY` is set) and `GET /api/ax/public/status/:token` (a customer's own link).
