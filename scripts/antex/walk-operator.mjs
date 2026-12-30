// The operator's hour on the tablet, tapped as a person would: sign in by badge, open my machine, stop and restart, book, reject, waste, finish, then a breakdown.
// It counts taps (25 or fewer for the hour), checks that everything tapped is big enough for gloves (48 px), and that the workshop is called by the breakdown.
// Needs the web app and a throwaway API with sample data: WEB=http://127.0.0.1:5191 AX_API=http://127.0.0.1:8091 node scripts/antex/walk-operator.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../../package.json", import.meta.url))("playwright");
const WEB = process.env.WEB || "http://127.0.0.1:5191", B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const call = async (m, p, body) => { const r = await fetch(B + p, { method: m, headers: { "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined }); return r.json(); };
let fails = 0; const check = (name, good, seen = "") => { if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };

// whoever was given a one-head machine with a job running today
const today = new Date(Date.now() + 2 * 3600e3).toISOString().slice(0, 10);
const asg = (await call("GET", "/care/assignments?day=" + today));
const tiles = await call("GET", "/floor/machines");
const mineList = (asg.rows || asg.assignments || []).map((a) => ({ clock: a.operator || a.clock, machine: a.machine }));
const pick = mineList.map((a) => ({ ...a, tile: tiles.find((t) => t.code === a.machine) })).filter((a) => a.tile && a.tile.state === "running" && a.tile.running.length === 1 && a.tile.kind === "production").sort((x, y) => x.tile.heads - y.tile.heads)[0];
if (!pick) { console.log("FAIL no operator with a running machine in the sample"); process.exit(1); }
const badge = (await call("POST", "/people/badges", { clocks: [pick.clock] }))[0].badge;

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true });
const page = await ctx.newPage(); const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
let taps = 0; const small = [];
const tap = async (locator, name) => {
  const el = locator.first(); await el.waitFor({ state: "visible", timeout: 10000 });
  const box = await el.boundingBox();
  if (box && (box.height < 48 || box.width < 48)) small.push(name + " " + Math.round(box.width) + "x" + Math.round(box.height));
  taps++; await el.click();
};
const button = (re) => page.getByRole("button", { name: re });
const saved = async (what) => { const ok = await page.getByRole("status").filter({ hasText: /Saved|Running again|Kept/ }).first().waitFor({ timeout: 6000 }).then(() => true, () => false); check("a saved message shows after " + what, ok); };

await page.goto(WEB + "/tablet", { waitUntil: "networkidle" });
// a barcode scanner types the address on the badge and presses Enter
await page.keyboard.type(WEB + "/tablet#badge=" + badge, { delay: 2 }); await page.keyboard.press("Enter");
await page.getByText(/Signed in with clock number/).waitFor({ timeout: 10000 });
check("scanning a badge signs in with no tap and no PIN", true);
const first = page.locator("button", { hasText: pick.machine }).first();
await first.waitFor({ state: "visible", timeout: 10000 }); // allInnerTexts does not wait for the list to draw
const order = await page.locator("div.space-y-3 > button > span:first-child").allInnerTexts();
check("my machines come first", (await call("GET", "/floor/operator/" + pick.clock)).assigned.includes(order[0]), "first is " + order[0]);
await tap(first, "my machine");
check("the word job is used, not order", !(await page.locator("body").innerText()).match(/\border\b/i));
if (pick.tile.heads === 1) check("a one-head machine never says per head", !(await page.locator("body").innerText()).match(/per head/i));
// stop and restart
await tap(button(/^Stopped/), "Stopped");
const reason = page.locator("button", { hasText: /Cleaning|Other|No operator/ }).first();
await tap(reason, "stop reason"); await saved("a stop");
await tap(button(/Machine is running again/), "running again"); await saved("a restart");
// book an hour of metres
await tap(button(/^Book metres/), "Book metres");
if (pick.tile.heads > 1) await tap(button(/Type a total/), "type a total");
for (const d of ["2", "5", "0"]) await tap(button(new RegExp("^" + d + "$")), "digit " + d);
await tap(button(/^Save$/), "Save metres"); await saved("metres");
// a reject
await tap(button(/^Rejects/), "Rejects");
await tap(page.locator("button", { hasText: /Weight|Broken|Fault|Stain|Hole|Run/i }).first(), "reject reason");
await tap(button(/^2$/), "digit 2"); await tap(button(/^Save$/), "Save reject"); await saved("a reject");
// waste
await tap(button(/^Waste/), "Waste");
await tap(page.locator("button", { hasText: /Beam row|Weft|Warping|Bobbins|Spandex|Yarn/i }).first(), "waste type");
await tap(button(/^1$/), "digit 1"); await tap(button(/^Save$/), "Save waste"); await saved("waste");
// finish
await tap(button(/^Finish job/), "Finish job");
await tap(button(/^Finish$/), "Finish");
await page.getByText("Job finished").waitFor({ timeout: 10000 });
check("the operator's hour takes 25 taps or fewer", taps <= 25, taps + " taps");

// a breakdown on the machine calls the workshop by itself
await page.goto(WEB + "/tablet?machine=" + pick.machine, { waitUntil: "networkidle" });
await tap(button(/^Stopped/), "Stopped");
await tap(button(/Break down/), "Break down");
await page.getByText("What failed?").waitFor();
await tap(page.locator("div.lg\\:grid-cols-3 > button"), "what failed");
await tap(button(/Machine is down/), "Machine is down");
await saved("a breakdown");
const open = (await call("GET", "/calls/open")).calls;
check("the workshop was called without a second button", open.some((c) => c.machine === pick.machine && c.kind === "maintenance"));
await tap(button(/Repaired, machine is working/), "Repaired");
await page.waitForTimeout(800);
check("the repair answers the call", !(await call("GET", "/calls/open")).calls.some((c) => c.machine === pick.machine && c.kind === "maintenance"));
check("everything tapped is big enough for gloves", !small.length, small.join(", "));
check("no page errors", !errors.length, errors.slice(0, 2).join(" | "));
await browser.close();
process.exit(fails ? 1 : 0);
