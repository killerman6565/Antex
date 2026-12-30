// The supervisor's morning: one page answers the five questions, and every line has a way to where it is fixed.
// Needs the web app and a throwaway API with sample data: WEB=http://127.0.0.1:5191 AX_API=http://127.0.0.1:8091 node scripts/antex/walk-supervisor.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../../package.json", import.meta.url))("playwright");
const WEB = process.env.WEB || "http://127.0.0.1:5191", B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const get = async (p) => (await fetch(B + p)).json();
let fails = 0; const check = (name, good, seen = "") => { if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const morning = await get("/shift/morning?dept=weaving");
const board = await get("/plan/board?dept=weaving");
check("late on this page is the same count as on the planning board", morning.lateCount === board.jobs.concat(board.queue).filter((j) => j.kind === "main" && j.risk === "late").length, morning.lateCount + " late");
check("every late line says why and where to fix it", morning.late.every((j) => j.why && j.fix && j.href), morning.late.map((j) => j.why).join("; "));
const busy = new Set(board.jobs.filter((j) => ["planned", "ready"].includes(j.status)).map((j) => j.machine));
check("no machine listed as having nothing next has a job lined up", morning.idleNext.every((m) => !busy.has(m.machine)), morning.idleNext.length + " machines");

const browser = await chromium.launch();
const page = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage(); const errors = [];
page.on("pageerror", (e) => errors.push(String(e)));
const t = Date.now(); await page.goto(WEB + "/morning?dept=weaving", { waitUntil: "networkidle" }); await page.getByText("1. Late and why").waitFor();
check("the page is up in a few seconds", Date.now() - t < 8000, Date.now() - t + " ms");
const titles = await page.getByText(/^[1-5]\. [A-Z]/).allInnerTexts();
check("the five questions are there in order", titles.map((x) => x[0]).join("") === "12345", titles.join(" | "));
const small = await page.locator("a, button").evaluateAll((els) => els.filter((e) => e.closest("li") && e.getBoundingClientRect().height < 40).map((e) => e.textContent));
check("every fix button on a phone is at least 40 px high", !small.length, small.join(", "));
check("no sideways scroll on a phone", (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 2);
const before = JSON.stringify((await get("/plan/board?dept=knitting")).jobs.map((j) => j.id + j.status + j.machine));
await page.goto(WEB + "/morning?dept=knitting", { waitUntil: "networkidle" });
const draft = page.getByRole("button", { name: /^Draft the plan/ });
if (await draft.isEnabled()) {
  await draft.click(); await page.getByText("Nothing has changed yet").waitFor({ timeout: 10000 });
  check("drafting shows what would change and changes nothing", JSON.stringify((await get("/plan/board?dept=knitting")).jobs.map((j) => j.id + j.status + j.machine)) === before);
  await page.getByRole("button", { name: "Cancel" }).click();
}
check("no page errors", !errors.length, errors.slice(0, 2).join(" | "));
await browser.close();
process.exit(fails ? 1 : 0);
