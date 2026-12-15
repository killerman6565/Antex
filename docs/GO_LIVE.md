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

Add each person in Clerk, then give roles in the app's user settings.

| Role | Who | Can do |
|---|---|---|
| Administrator | BMA and one Antex owner | Everything, including Masters, backups and history |
| back_office | Order clerks | Enter and edit orders, the inbox, reports |
| planner | Planners | Plan and approve jobs, edit |
| supervisor | Department heads | Plan, edit, tablet, packing; mark attendance, skills and the roster; sign off shift reports |
| stores | Stores manager | Raw materials, finished stock, dispatch, packing |
| packer | Packers | Packing and labels |
| operator | Operators on tablets | Tablet only |
| management | The MD | View everything |

Operators sign in on the tablet with a clock number and a PIN. A supervisor can reset a PIN under People. The tablet itself must be a signed-in device in production.

Department scope: a supervisor sees and plans only their department. Set it in `ax_user_scope` (department keys: knitting, weaving, braiding, school, decor). Leave blank for back office.

## 7. After the first start

- Masters: confirm every number marked est. (loom heads, packaging tare weights, beam yield, prep minutes, default speeds, minute rate R3.342) with the factory.
- Set the label size to the sticker rolls Antex buys.
- Nightly backups: a file appears each morning in the backup folder. Download one each Friday and keep it off the server. The browser Friday download (the tick box in the page footer) also works.
- To restore: see the header of `scripts/antex/restore-backup.mjs`. It loads a backup file into an empty database; it is not a button in the app.
- Customer status links: they are public by design. Open `/status/<token>` in a private window while signed out to confirm only that customer's open orders show. In production this page must be reachable without sign-in; if the sign-in screen appears, the public route needs allowing in the app's sign-in wrapper.

## 8. Roll back

Replit keeps earlier deployments: use Republish history to go back. The data in Postgres is not rolled back by that. Restore it from a backup file only into an empty database.
