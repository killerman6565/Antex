// Bundle progress for the orders that are running on the planning board, so the line tablet, the Bundles page and the plan hover have something to show:
// each of the three running orders gets a bundle run, scanned part-way through the stages (waiting, on the line, sewn, examined, packed).
// Runs after planboard. Safe to run on its own on a database that already has the planning board: it skips an order that already has a run.
//   node scripts/seed-demo.mjs bundleprogress
import { get, post, put, step, log } from "./lib.mjs";

const S = "bundleprogress";
// [order number, units in this run, share of the bundles at each stage: packed, examined, off the line, on the line (the rest are still waiting)]
const ORDERS = [
  ["SS-26-1028", 360, [0.3, 0.2, 0.15, 0.15]],
  ["KO-26-1021", 300, [0.15, 0.2, 0.2, 0.2]],
  ["SS-26-1070", 480, [0.05, 0.1, 0.2, 0.25]],
];

export async function seed() {
  const existing = (await get("/robot/bundles")).runs || [];
  const plans = (await get("/robot/ext/plan")).plans || [];
  const orders = await get("/om/orders");
  await step(S, "bundle runs on the running orders, scanned part-way through", async () => {
    let made = 0;
    for (const [orderNo, qty, shares] of ORDERS) {
      const o = orders.find((x) => x.orderNo === orderNo);
      const plan = plans.find((p) => p.orderNo === orderNo && p.status !== "cancelled");
      if (!o || !plan) { log(S, `     no order or plan for ${orderNo}`); continue; }
      // A run made earlier by the flow section may sit on another line: move it onto the line the order is planned on.
      const had = existing.filter((r) => r.orderNo === orderNo);
      if (had.length) { for (const r of had) if (r.lineId !== plan.lineId) await put(`/robot/bundles/${r.id}/link`, { lineId: plan.lineId }); log(S, `     ${orderNo} already has a run, now on its planned line`); continue; }
      const r = await post("/robot/bundles", {
        style: o.styleName || "Style", orderNo, customer: o.client, colour: o.colour || "", lineId: plan.lineId, bundleSize: 12,
        sizes: [{ size: "S", qty: Math.round(qty * 0.3) }, { size: "M", qty: Math.round(qty * 0.4) }, { size: "L", qty: qty - Math.round(qty * 0.3) - Math.round(qty * 0.4) }], createdBy: "Demo",
      }, { allowFail: true });
      if (!r.ok) { log(S, `     ${orderNo}: ${JSON.stringify(r.data).slice(0, 120)}`); continue; }
      const id = r.data.run.id; const run = await get("/robot/bundles/" + id); const n = run.bundles.length;
      // Cumulative cut-offs: the first bundles are the furthest on.
      const cuts = []; let acc = 0; for (const s of shares) { acc += s; cuts.push(Math.round(acc * n)); }
      for (const b of run.bundles) {
        const i = b.no - 1; const stage = i < cuts[0] ? 4 : i < cuts[1] ? 3 : i < cuts[2] ? 2 : i < cuts[3] ? 1 : 0;
        if (stage >= 1) await post(`/robot/bundles/${id}/scan`, { no: b.no, event: "on" });
        if (stage >= 2) {
          const rej = b.no % 7 === 0 ? 1 : 0;
          await post(`/robot/bundles/${id}/scan`, { no: b.no, event: "off", perfects: b.qty - rej, rejects: rej, reworks: b.no % 5 === 0 ? 1 : 0, examiner: stage >= 3 ? "Checker" : "", packer: stage >= 4 ? "Packer" : "" });
        }
      }
      made++;
      log(S, `     ${orderNo}: ${n} bundles on ${plan.lineId.slice(0, 4)}, ${cuts[0]} packed, ${cuts[1] - cuts[0]} examined, ${cuts[2] - cuts[1]} off the line, ${cuts[3] - cuts[2]} on the line`);
    }
    if (!made) log(S, "     nothing to add");
  });

  // The job page, the plan hover and the order cards read the counts on the job (online, offline, examined, packed), so they are set to follow the scans:
  // a funnel from what was cut down to what is packed, by size. [order number, share of the cut that is on the line, off the line, examined, packed]
  const FUNNEL = [["SS-26-1028", 0.65, 0.55, 0.45, 0.35], ["KO-26-1021", 0.55, 0.4, 0.3, 0.2], ["SS-26-1070", 0.3, 0.22, 0.15, 0.08]];
  await step(S, "job counts: on the line, off the line, examined and packed", async () => {
    for (const [orderNo, on, off, exam, pack] of FUNNEL) {
      const o = orders.find((x) => x.orderNo === orderNo);
      if (!o) continue;
      const u = await get(`/om/jobs/${o.id}/units`);
      const n = (cut, f) => Math.round(cut * f);
      const colourways = u.colourways.map((c) => ({
        colour: c.colour, productType: c.productType,
        units: c.units.map((x) => {
          const cut = x.cut || x.ordered; const offline = n(cut, off); const rejects = Math.round(offline * 0.03);
          return { size: x.size, ordered: x.ordered, cut: x.cut, online: n(cut, on), offline, perfects: offline - rejects, rejects, examined: n(cut, exam), packed: n(cut, pack), dispatched: 0, sellingPrice: x.sellingPrice, costPrice: x.costPrice };
        }),
      }));
      await put(`/om/jobs/${o.id}/units`, { colourways });
    }
  });
}
