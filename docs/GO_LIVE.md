# Antex go-live steps

Nothing here has been run. Do the steps in order. Each PowerShell block is one command, always starting in the repo folder. The line after a block says what the output must look like.

## 1. Check the code is ready

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
git status --short
```
Nothing should print (or only files you expect). If files you did not expect are listed, stop and ask.

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
git branch --show-current
```
Prints `main` (or the branch you are shipping). Replit runs the branch you push to, so note the name.

```powershell
Set-Location C:\Users\WianKellerman\code\Antex\artifacts\api-server
node ../../node_modules/typescript/lib/tsc.js -p tsconfig.json --noEmit --pretty false | Select-String "src/ax"
```
Prints nothing. Any line is an error in the Antex code.

```powershell
Set-Location C:\Users\WianKellerman\code\Antex\artifacts\fabric-wms
node ../../node_modules/typescript/lib/tsc.js -p tsconfig.json --noEmit --pretty false | Select-String "modules/ax"
```
Prints nothing.

## 2. Push

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
git push origin main
```
Ends with `main -> main` and no `rejected`.

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
git fetch origin
```
Prints nothing or a list of branch updates, with no error.

```powershell
Set-Location C:\Users\WianKellerman\code\Antex
git rev-parse HEAD origin/main
```
Two lines, the same code starting with the same seven characters.

## 3. Make the Replit app (first time only)

1. In Replit, create an app from `github.com/killerman6565/Antex` and add a PostgreSQL database (Tools, Database).
   If the Today page says "No database is connected", the database was not added: open Tools, Database, add PostgreSQL, then Stop and Run the app. Replit then sets `DATABASE_URL` for you.
2. In Secrets (the padlock), add the variables below. Without `DEMO_MODE=0` and `VITE_DEMO_MODE=0` the app is open to anyone and everyone is an administrator.

| Variable | Value | Where |
|---|---|---|
| `DATABASE_URL` | The Replit Postgres connection string | Server |
| `CLERK_SECRET_KEY` and `CLERK_PUBLISHABLE_KEY` | From the Clerk dashboard (production instance) | Server |
| `VITE_CLERK_PUBLISHABLE_KEY` | The same publishable key | Web build |
| `DEMO_MODE` | `0` | Server |
| `VITE_DEMO_MODE` | `0` | Web build |
| `AX_AUTO_SAMPLE` | Demo only. A demo (sign-in off) loads labelled sample data once, on first start, when there are no orders. `0` stops that. `1` forces it. Leave unset for the real system | Server |
| `AX_INBOX_KEY` | A long random string. Optional: only when a mailbox forwarding rule will post to `/api/ax/inbox/ingest` | Server |
| `AX_BACKUP_DIR` | A folder for nightly backups. Default is `./backups` next to the server. Optional | Server |
| `AX_BACKUP_OFF` | `1` only to switch the nightly backup off. Normally unset | Server |

3. Replit's disk may not survive a republish. Treat the backup folder as a convenience and keep a second copy somewhere else (see section 7).

## 4. Pull and republish on Replit

Open the Replit Shell and check the branch first.

```bash
git branch --show-current
```
Prints `main`.

```bash
bash scripts/replit-pull.sh
```
Ends with the front-end build finishing and no red errors. A build error shows here.

If this release added tables (the 0040 to 0045 migrations did), read the migration box in Replit before you press Republish. Cancel if it lists dropped tables or columns. The Antex migrations only add.

Press Republish.

## 5. First start checks

Open the live address.

1. You are asked to sign in. If the app opens without a sign-in, `DEMO_MODE` or `VITE_DEMO_MODE` is not `0`: fix that before anything else.
2. Open `/healthz` on the live address. It must show ready with no `startupError`.
3. Sign in as the first administrator (Clerk marks them as admin). Open Today: it loads without red messages.
4. Masters, Products shows about 2,554 products; Machines about 124; People 43. These load by themselves on first start.
5. Settings, Admin: do not load sample data on a live database.
6. Backups and history (Masters menu): press Back up now. A file appears in the list and downloads. Keep that first file.
7. Press Ctrl K and type a customer name: the finder answers. Press the Help button: a panel opens.
8. On a phone: the bottom bar shows five buttons, More opens the full menu, nothing scrolls sideways.

## 6. Roles to create

The first administrator is made in Clerk (the account's public metadata `role` is `admin`, with an email address). Everyone else is added in the app: Settings, Sign-ins (username, a generated password, then a role). `docs/ROLE_ACCESS.md` lists what every role can reach.

| Role | Who | Can do | Sees prices and costs |
|---|---|---|---|
| Administrator | BMA and one Antex owner | Everything, including accounts | Yes |
| Management | The MD | Everything, including settings, backups and history | Yes |
| Planner | Planners | Orders and the planning board | Yes |
| Supervisor | Department heads | Plan, the floor, packing and stores; attendance, skills, roster, shift reports | Yes |
| Back office | Order clerks | Orders, inbox, planning, stores | Yes |
| Stores | Stores | Raw materials, finished stock, despatch, packing | No |
| Despatch | Despatch | Packing and despatch | No |
| Packing station | Packers | Packing and labels | No |
| Tablet at a machine | The shop floor tablet | Tablet only | No |
| Look only | Anyone who only looks | Sees, changes nothing | No |

Operators sign in on the tablet with a badge (print them under People) or a clock number and a PIN. A supervisor can reset a PIN under People. The tablet itself must be a signed-in device in production.

Departments: on the Sign-ins screen, tick the departments a planner or supervisor may change. They can still look at the others. Nothing ticked means all of them.

## 7. After the first start

- Masters: confirm every number marked est. (loom heads, packaging tare weights, beam yield, prep minutes, default speeds, minute rate R3.342) with the factory.
- Set the label size to the sticker rolls Antex buys.
- Nightly backups: a file appears each morning in the backup folder. Download one each Friday and keep it off the server. The browser Friday download (the tick box in the page footer) also works.
- To restore: see the header of `scripts/antex/restore-backup.mjs`. It loads a backup file into an empty database; it is not a button in the app.
- Customer status links: they are public by design. Open `/status/<token>` in a private window while signed out to confirm only that customer's open orders show, with no sign-in screen.

## 8. Roll back

Replit keeps earlier deployments: use Republish history to go back. The data in Postgres is not rolled back by that. Restore it from a backup file only into an empty database.
