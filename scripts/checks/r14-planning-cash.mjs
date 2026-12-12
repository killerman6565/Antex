// R14: projections, sales and operations, penalties, runners and strangers, cash cycle, sourcing.  API=http://localhost:8091 node scripts/checks/r14-planning-cash.mjs  (after the sop seed)
const API = (process.env.API || "http://localhost:8080").replace(/\/$/, "") + "/api";
let pass = 0, fail = 0; const ok = (c, m) => { if (c) pass++; else { fail++; console.log("FAIL", m); } };
const j = async (p, o) => { const r = await fetch(API + p, o); return { s: r.status, b: await r.json().catch(() => null) }; };
const send = (m, body) => ({ method: m, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const customers = (await j("/sales/customers")).b; const c = customers[0];
// projections and draw-down
const month = new Date(Date.now() + 40 * 86400e3).toISOString().slice(0, 7);
ok((await j("/sop/projections", send("POST", { customerId: c.id, month: "2027-13", qty: 10 }))).s === 400, "a bad month is refused");
const p = await j("/sop/projections", send("POST", { customerId: c.id, month, qty: 5000, note: "Check" })); ok(p.s === 201, "a projection is added");
const row = (await j("/sop/projections?month=" + month)).b.find((x) => x.id === p.b.id); ok(row && row.qty === 5000 && row.ordered >= 0 && row.remaining === 5000 - row.ordered && row.drawnPct >= 0, "a projection shows what orders have drawn down (" + row.ordered + " of 5000)");
// s&op
const sop = (await j("/sop/month?months=6")).b; ok(sop.months.length === 6 && sop.months.every((m) => m.demandMinutes >= 0 && m.capacityMinutes >= 0), "six months of demand and capacity");
const mm = sop.months.find((m) => m.month === month); ok(mm && mm.projectionUnits >= 5000 - row.ordered, "undrawn projections add to the month's demand");
ok(sop.months.some((m) => m.loadPct !== null) && sop.cashInStock > 0, "load and cash in stock are shown");
const dec = await j("/sop/decisions", send("POST", { month: sop.months[0].month, text: "Check decision", owner: "Test" })); ok(dec.s === 201 && (await j("/sop/month")).b.months[0].decisions.some((d) => d.text === "Check decision"), "a decision is recorded against the month");
// plan vs actual
const pva = (await j("/sop/plan-vs-actual?weeks=6")).b; ok(pva.weeks.length === 6 && pva.lines.every((l) => l.weeks.length === 6), "plan against actual for six weeks");
ok(pva.total.every((t, i) => t.planned === pva.lines.reduce((a, l) => a + l.weeks[i].planned, 0)), "the factory total is the sum of the lines");
// penalties
const jobs = (await j("/om/orders")).b; const pen = await j("/sop/penalties", send("POST", { orderId: Number(jobs[0].id), amount: 1234, note: "Check" })); ok(pen.s === 201, "a penalty is recorded against a job");
const pl = (await j("/sop/penalties")).b; ok(pl.rows.some((r) => r.id === pen.b.id && r.orderNo === jobs[0].orderNo) && pl.total >= 1234 && pl.byReason.length > 0, "penalties are listed with the job's late reason and totals");
ok((await j("/sop/penalties", send("POST", { orderId: Number(jobs[0].id), amount: -5 }))).s === 400, "a negative penalty is refused");
// styles
const st = (await j("/sop/styles")).b; ok(st.classes.length === 3 && st.rows.length > 0 && st.rows.every((r) => ["Runner", "Repeater", "Stranger"].includes(r.class)), "styles are classed runner, repeater or stranger");
ok(st.rows.every((r, i, a) => i === 0 || a[i - 1].units >= r.units), "ranked by volume");
// cash cycle
const cc = (await j("/sop/ccc?months=4")).b; ok(cc.months.length === 4 && "cycleDays" in cc.months[0], "four months of the cash cycle");
const last = cc.months[cc.months.length - 1]; if (last.cycleDays !== null) ok(Math.abs(last.cycleDays - (last.daysToGetPaid + last.daysOfStock - last.daysToPay)) < 0.2, "cycle = days to get paid + days of stock - days to pay (" + last.cycleDays + ")");
else ok(true, "(no cycle yet for the latest month)");
// sourcing
const opts = [{ name: "Local", price: 100, rate: 1, freightPerUnit: 2, dutyPct: 0, otherPerUnit: 0, leadDays: 10, supplierTermsDays: 30 }, { name: "Import", price: 5, rate: 18, freightPerUnit: 4, dutyPct: 12, otherPerUnit: 2, leadDays: 80, supplierTermsDays: 0 }];
const calc = await j("/sop/sourcing/calc", send("POST", { options: opts, customerTermsDays: 45, costOfMoneyPct: 12, usagePerGarment: 2, garmentsPerMonth: 1000 })); ok(calc.s === 200 && calc.b.rows.length === 2, "two options are compared");
const loc = calc.b.rows[0], imp = calc.b.rows[1]; ok(Math.abs(loc.landed - 102) < 0.01 && Math.abs(imp.landed - ((5 * 18 + 4) * 1.12 + 2)) < 0.01, "landed cost = (price x rate + freight) x (1 + duty) + other (" + loc.landed + ", " + imp.landed + ")");
ok(loc.cashDays === 25 && imp.cashDays === 125, "cash days = lead time + customer terms - supplier terms (" + loc.cashDays + ", " + imp.cashDays + ")");
ok(Math.abs(imp.finance - imp.landed * 0.12 * 125 / 365) < 0.02, "finance cost = landed x cost of money x days / 365 (" + imp.finance + ")");
ok(calc.b.cheapest === (loc.total <= imp.total ? "Local" : "Import"), "the cheapest in total is named (" + calc.b.cheapest + ")");
ok((await j("/sop/sourcing/calc", send("POST", { options: [opts[0]] }))).s === 400, "one option is not a comparison");
const sv = await j("/sop/sourcing/calc", send("POST", { options: opts, save: true, name: "Check save" })); ok(sv.b.savedId && (await j("/sop/sourcing")).b.some((s) => s.name === "Check save"), "a comparison can be saved");
console.log(pass + " passed, " + fail + " failed"); process.exit(fail ? 1 : 0);
