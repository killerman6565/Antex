// Planning board demo: the Gantt should look like a factory that is mostly on track, with a couple of late orders and a few at risk, fabric issued and
// waiting to be sewn, and a cut sheet on the cutting table. Everything is relative to the day the seed runs, so it never ages.
//
// What it does (runs last, after cutting, so it can tidy what the earlier sections left):
//   1. The three running demo plans (DEMO-101 to 103) are tied to real open orders and to the line-days already scored, so each shows real progress.
//   2. Plans that overlapped them, or were for orders already dispatched, are cancelled; the next orders for each line are planned one after the other.
//   3. Two jobs get their fabric: one is cut and bundled (ready to sew), one is on the cutting table.
// A failed step is logged and the run carries on.
import { get, post, put, step, log, iso, dayOffset } from "./lib.mjs";
import { SUPPLIERS } from "./cast.mjs";

const S = "planboard";
const MARK = "Plan board demo";

// The nth working day from today (negative = back). 0 is today, or the last working day if today is a weekend.
function wd(n) {
  const d = dayOffset(0); const step = n < 0 ? -1 : 1; let left = Math.abs(n);
  while (d.getDay() === 0 || d.getDay() === 6) d.setDate(d.getDate() - 1);
  while (left > 0) { d.setDate(d.getDate() + step); if (d.getDay() !== 0 && d.getDay() !== 6) left--; }
  return iso(d);
}

// A working day n days after a date (a weekday if the date is not one).
function addWd(day, n) {
  const d = new Date(day + "T00:00:00Z"); let left = n;
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() + 1);
  while (left > 0) { d.setUTCDate(d.getUTCDate() + 1); if (d.getUTCDay() !== 0 && d.getUTCDay() !== 6) left--; }
  return d.toISOString().slice(0, 10);
}

export async function seed() {
  const existing = (await get("/robot/ext/plan")).plans || [];
  if (!process.env.FORCE_PLANBOARD && existing.some((p) => p.note === MARK)) { log(S, "plan board already tidied, skipping"); return; }

  const cfg = await get("/robot/config");
  const demoLines = (cfg.lines || []).filter((l) => /^demo line/i.test(l.name));
  if (demoLines.length < 3) { log(S, "needs the three demo lines (run the robot section first)"); return; }
  const orders = await get("/om/orders");
  const order = (no) => orders.find((o) => o.orderNo === no);
  const today = iso(dayOffset(0));
  const dash = (await get(`/robot/ext/dash?from=${iso(dayOffset(-20))}&to=${today}`)).rows || [];
  const totals = (lineId) => dash.filter((r) => r.lineId === lineId && r.total > 0 && r.day < today).sort((a, b) => (a.day < b.day ? 1 : -1)); // newest first

  // 1 + 2. The running plan on each line, tied to an order and to the days already scored. [order number, share of the order sewn by now]
  // [order number, share of the order sewn by now, daily goal to plan it at (0 = the line's own)]. Line 1 is on track, line 2 is late, line 3 has just enough room.
  const running = [["SS-26-1028", 0.3, 0], ["KO-26-1021", 0.3, 0], ["SS-26-1070", 0.3, 380]];
  const keep = new Set();
  const ends = {};
  await step(S, "running plans tied to real orders and to the days already scored", async () => {
    // The plan running on each line (the earliest one), as made by the robot demo or by an earlier run of this section.
    const planOf = (lineId) => existing.filter((p) => p.lineId === lineId && p.status === "running" && (/^DEMO-10\d$/.test(p.orderNo) || p.note === MARK)).sort((a, b) => (a.startDay < b.startDay ? -1 : 1))[0];
    for (let i = 0; i < 3; i++) {
      const plan = planOf(demoLines[i].id); const o = order(running[i][0]); const lineId = demoLines[i].id;
      if (!plan || !o) { log(S, `     no plan or order for line ${i + 1}`); continue; }
      // Start on the working day that makes about the wanted share of the order sewn by yesterday.
      let sum = 0; let start = wd(-1);
      for (const r of totals(lineId)) { start = r.day; sum += r.total; if (sum >= o.orderedQuantity * running[i][1]) break; }
      const days = totals(lineId).filter((r) => r.day >= start);
      const body = {
        orderId: String(o.id), orderNo: o.orderNo, customer: o.client, style: o.styleName, garment: o.garmentType, lineId, startDay: start,
        qty: o.orderedQuantity, dailyGoal: running[i][2] || plan.dailyGoal, smv: plan.smv, note: MARK,
      };
      await put("/robot/ext/plan/" + plan.id, body);
      keep.add(plan.id);
      for (const r of days) {
        const run = ((await get("/robot/ext/run?date=" + r.day)).runs || {})[lineId] || {};
        await put("/robot/ext/run", { date: r.day, lineId, orderId: String(o.id), orderNo: o.orderNo, customer: o.client, style: o.styleName, garmentId: run.garmentId || "", garment: run.garment || "" });
      }
      const goal = running[i][2] || plan.dailyGoal;
      ends[lineId] = { goal, smv: plan.smv, free: addWd(start, Math.ceil(o.orderedQuantity / goal)) }; // the first working day the line is free
      log(S, `     ${demoLines[i].name}: ${o.orderNo}, started ${start}, ${days.reduce((a, r) => a + r.total, 0)} of ${o.orderedQuantity} sewn`);
    }
  });

  await step(S, "plans that overlapped, or were for dispatched orders, cancelled", async () => {
    let n = 0;
    for (const p of (await get("/robot/ext/plan")).plans || []) {
      if (keep.has(p.id) || p.status === "cancelled" || p.status === "done") continue;
      await put("/robot/ext/plan/" + p.id, { status: "cancelled" }, { allowFail: true });
      n++;
    }
    log(S, `     ${n} cancelled`);
  });

  // 3. What each line sews next, one after the other. Two of them will finish after their delivery date (late), the rest have room.
  // [order number, line, working days of room before it]. Each starts after the one before it on the line; line 2 gets extra room because its running order is late.
  const next = [
    ["SS-26-1098", 0, 0], ["SS-26-1147", 0, 0],   // Golfers on line 1
    ["PR-26-1063", 1, 3], ["KO-26-1140", 1, 0],    // Girls hot shorts (finishes after its delivery date), then a workwear shirt, on line 2
    ["SS-26-1119", 2, 0],                          // Boxer on line 3
  ];
  await step(S, "the next orders planned on each line, one after the other", async () => {
    for (const [no, li, room] of next) {
      const o = order(no); const lineId = demoLines[li].id; const e = ends[lineId];
      if (!o || !e) { log(S, `     skipped ${no}`); continue; }
      const startDay = addWd(e.free, room);
      await post("/robot/ext/plan", {
        orderId: String(o.id), orderNo: o.orderNo, customer: o.client, style: o.styleName, garment: o.garmentType, lineId, startDay,
        qty: o.orderedQuantity, dailyGoal: e.goal, smv: e.smv, note: MARK,
      });
      e.free = addWd(startDay, Math.ceil(o.orderedQuantity / e.goal));
    }
  });

  // 4. Fabric for two jobs: KO-26-1056 is issued, laid, cut and bundled (ready to sew, not on the plan); HW-26-1035 is issued and started on the cutting table.
  const supplier = SUPPLIERS[0];
  async function stockUp(orderId) {
    const r = await get("/purchasing/requirements?orderId=" + orderId);
    const lines = r.lines.filter((l) => l.kind === "fabric" && l.onHand < l.required).map((l, i) => ({
      type: l.description, colour: "LOT" + (4100 + i), actual: Math.ceil((l.required - l.onHand) * 1.06), rolls: Math.max(1, Math.ceil((l.required - l.onHand) / 110)), storageLoc: "A1",
    }));
    if (lines.length) await post("/receivings", { supplier, dn: "DN-" + orderId + "-" + wd(0).replace(/-/g, ""), receivedBy: "Sipho Dube", mode: "STOCK", location: "Main", qcColour: "PASS", qcWidth: "PASS", qcPackaging: "PASS", lines });
  }
  async function issue(sheetId, { lays, cut }) {
    const d = await get("/cutting/sheets/" + sheetId);
    const lines = [];
    for (let i = 0; i < d.lines.length; i++) {
      const al = await post("/jobs/allocate", { type: d.lines[i].type, requiredMetres: d.lines[i].requiredMetres, markerMetres: 0 });
      lines.push({ lineIndex: i, rollIds: al.rolls.map((r) => r.rollId) });
    }
    await post(`/jobs/${sheetId}/issue`, { operator: "Sipho Dube", lines, shadingApprovalBy: "Megan Fourie", excess: { decision: "REMNANT", approvedBy: "Megan Fourie" } });
    const issued = await get("/cutting/sheets/" + sheetId);
    for (const l of issued.lines) for (const x of l.issued.slice(0, lays === "all" ? 99 : 2)) await post(`/cutting/sheets/${sheetId}/lays`, { marker: "A", rollId: x.rollId, metres: Math.round(x.metres * 0.96 * 100) / 100, plies: 40, endPieceM: Math.round(x.metres * 0.02 * 100) / 100 });
    if (cut) {
      await put(`/cutting/sheets/${sheetId}/units`, { rows: issued.units.map((u) => ({ colourwayId: u.colourwayId, size: u.size, cut: u.ordered, perfects: u.ordered, rejects: 0 })) });
      await post(`/cutting/sheets/${sheetId}/finish`, {});
      await post(`/cutting/sheets/${sheetId}/bundles`, { bundleSize: 12, by: "Thandi Mokoena" });
    }
  }
  const sheetFor = async (o) => {
    const have = (await get("/cutting/sheets")).find((s) => s.orderId === o.id || s.orderNo === o.orderNo);
    if (have) return have;
    const r = await post("/cutting/sheets/from-job", { orderId: o.id, by: "Thandi Mokoena" });
    return r;
  };
  await step(S, "KO-26-1056: fabric issued, laid, cut and bundled (ready to sew)", async () => {
    const o = order("KO-26-1056"); await stockUp(o.id); const sh = await sheetFor(o); await issue(sh.id, { lays: "all", cut: true });
  });
  await step(S, "HW-26-1035: fabric issued and cutting started at the table", async () => {
    const o = order("HW-26-1035"); await stockUp(o.id); const sh = await sheetFor(o); await issue(sh.id, { lays: "some", cut: false });
    const st = await post(`/cutting/sheets/${sh.id}/start`, { cutter: "Sipho Ndebele", stationId: "demo-cutting-table" }, { allowFail: true });
    if (!st.ok) throw new Error("cutting could not be started: " + JSON.stringify(st.data));
  });

  // Tell the board and the facts tables what changed.
  await fetch(`${process.env.API || "http://localhost:8080"}/api/mgmt/facts/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
  log(S, "     planning board: three lines in progress, next orders lined up behind them, one job ready to sew, one on the cutting table");
}
