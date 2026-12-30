// The owner's page: each figure agrees with the report it comes from, can be redone by hand from its own panel, and works on a phone.
// Needs the web app and a throwaway API with sample data: WEB=http://127.0.0.1:5191 AX_API=http://127.0.0.1:8091 node scripts/antex/walk-owner.mjs
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../../package.json", import.meta.url))("playwright");
const WEB = process.env.WEB || "http://127.0.0.1:5191", B = (process.env.AX_API || "http://127.0.0.1:8091") + "/api/ax";
const get = async (p) => (await fetch(B + p)).json();
let fails = 0; const check = (name, good, seen = "") => { if (!good) fails++; console.log((good ? "ok   " : "FAIL ") + name + (seen ? " (" + seen + ")" : "")); };
const near = (a, b, by = 1) => a !== null && b !== null && Math.abs(a - b) <= by;

const o = await get("/owner"); const q = "?from=" + o.week.from + "&to=" + o.week.to;
const [lost, waste, rej, up] = await Promise.all([get("/reports/lost-time" + q), get("/reports/waste" + q), get("/reports/rejects" + q), get("/reports/uptime" + q)]);
const d = o.delivery.week, l = o.lost.week, y = o.yarn.week, r = o.rejects.week, u = o.uptime.week;
check("last week is a whole week, Monday to Sunday", new Date(o.week.from + "T00:00:00Z").getUTCDay() === 1 && new Date(o.week.to + "T00:00:00Z").getUTCDay() === 0, o.week.from + " to " + o.week.to);
check("on time: " + d.onTime + " of " + d.due + " is " + d.pct + "%", d.pct === (d.due ? Math.round((d.onTime / d.due) * 100) : null));
check("stops: the minutes and rand are the lost-time report's", near(l.minutes, lost.totalMin) && near(l.cost, lost.totalCost), l.minutes + " min, R " + l.cost);
if (o.lost.minuteRate) check("stops: counted minutes x the rate give the rand", near(l.cost, (l.minutes - l.uncostedMin) * o.lost.minuteRate, 20), Math.round((l.minutes - l.uncostedMin) * o.lost.minuteRate) + " against " + l.cost);
check("yarn: kg and rand are the waste report's", near(y.lossKg, waste.total.lossKg, 0.05) && (y.cost === null || near(y.cost, waste.total.cost, 0.05)), y.lossKg + " kg, R " + y.cost);
check("yarn: issued less returned less good is what is missing", near(y.issuedKg - y.returnedKg - y.goodKg, y.lossKg, 0.5) || y.issuedKg - y.returnedKg - y.goodKg < y.lossKg, (y.issuedKg - y.returnedKg - y.goodKg).toFixed(2) + " against " + y.lossKg);
const byDept = rej.byDept.reduce((t, x) => t + x.runningKg + x.setupKg, 0);
check("rejects: kg is the rejects report's", near(r.kg, byDept, 0.05), r.kg + " kg");
check("rejects: running kg / made kg gives the percent", r.pct === null || near(r.pct, (r.runningKg / r.madeKg) * 100, 0.02), r.pct + "%");
check("uptime is the uptime report's and adds up", u && near(u.pct, up.total.uptimePct, 0.05) && near(u.pct, (u.runMin / (u.plannedMin - u.offStdMin)) * 100, 0.1), u?.pct + "%");
check("the department stops add up to the total", near(o.depts.reduce((t, x) => t + x.lostMin, 0), l.minutes, 3));

// change the reject target once, and find it on the other pages that judge rejects; then put it back. Last week keeps the target it had.
const put = (body) => fetch(B + "/targets", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const was = (await get("/targets")).now?.[""]?.reject_pct ?? null;
await put({ kind: "reject_pct", scope: "factory", value: 0.37 });
const [o2, rejNow, rejThen, tg] = await Promise.all([get("/owner"), get("/reports/rejects"), get("/reports/rejects" + q), get("/targets")]);
const seen = { ownerSaysChanged: o2.targetsNow.reject, rejectsReportToday: rejNow.byDept.find((x) => x.dept === "weaving")?.target, targetsPage: tg.now[""].reject_pct.value };
check("a new reject target shows on the owner's page, the rejects report and Targets", Object.values(seen).every((v) => v === 0.37), JSON.stringify(seen));
const oldT = rej.byDept.find((x) => x.dept === "weaving")?.target ?? null, keptT = rejThen.byDept.find((x) => x.dept === "weaving")?.target ?? null;
check("last week is still judged by the target it had", o2.rejects.target === o.rejects.target && keptT === oldT, String(keptT));
await put({ kind: "reject_pct", scope: "factory", value: was ? was.value : null });

const browser = await chromium.launch(); const errors = [];
for (const [w, h] of [[1400, 900], [390, 844]]) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h } })).newPage();
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(WEB + "/dash/management", { waitUntil: "networkidle" }); await page.getByText("Are we delivering on time?").waitFor();
  const asked = await page.getByText(/^(Are we delivering on time\?|Are we losing money, and where\?|What needs me today\?)$/).count();
  const panels = page.locator("details"); const n = await panels.count();
  for (let i = 0; i < n; i++) await panels.nth(i).locator("summary").click();
  const parts = await panels.evaluateAll((els) => els.map((e) => [...e.querySelectorAll("dt")].map((x) => x.textContent).join(",")));
  check(w + " px: three questions, and every figure has its sum, period, target and coverage", asked === 3 && n >= 7 && parts.every((p) => p === "Sum,Period,Target,What it covers"), n + " figures");
  const small = await page.locator("main a, main summary, main button").evaluateAll((els) => els.filter((e) => { const r = e.getBoundingClientRect(); return r.height > 0 && r.height < 40 && e.closest("li, details"); }).map((e) => e.textContent));
  check(w + " px: nothing to tap in a list is under 40 px high", !small.length, small.join(", "));
  check(w + " px: no sideways scroll", (await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)) <= 2);
}
check("no page errors", !errors.length, errors.slice(0, 2).join(" | "));
await browser.close();
process.exit(fails ? 1 : 0);
