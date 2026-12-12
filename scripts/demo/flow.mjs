// Flow: bundle runs for open jobs on the demo lines, partly scanned through the stages (waiting, on the line, sewn, examined, packed), a lost bundle and a split, limits on the lines.
// Runs after plm, om and robot (it reads open jobs and the robot lines); the changeover readiness comes from the plan and the style bulletins.
import { get, post, put, step, log, pick } from "./lib.mjs";

const S = "flow";
export async function seed() {
  const runs = await get("/robot/bundles");
  const list = runs.runs || runs;
  if (list.filter((r) => r.orderNo && !/^PO-/.test(r.orderNo)).length >= 3) { log(S, "already seeded, skipping"); return; }
  const cfg = await get("/robot/config");
  const orders = (await get("/om/orders?scope=open")).filter((o) => o.orderedQuantity > 0).slice(0, 6);
  const lines = cfg.lines.slice(0, 3);
  if (!orders.length || !lines.length) { log(S, "no open jobs or lines, skipping"); return; }
  await step(S, "bundle runs on open jobs, scanned part-way through", async () => {
    let k = 0;
    for (const o of orders) {
      const line = lines[k % lines.length];
      const qty = Math.min(200, Number(o.orderedQuantity) || 100);
      const r = await post("/robot/bundles", { style: o.styleName || "Style", orderNo: o.orderNo, customer: o.client, colour: o.colour || "", lineId: line.id, bundleSize: 10, sizes: [{ size: "S", qty: Math.round(qty * 0.3) }, { size: "M", qty: Math.round(qty * 0.4) }, { size: "L", qty: Math.round(qty * 0.3) }], createdBy: "Demo" }, { allowFail: true });
      if (!r.ok) continue;
      const id = r.data.run.id; const run = await get("/robot/bundles/" + id);
      run.bundles.forEach(() => 0);
      const n = run.bundles.length;
      for (const b of run.bundles) {
        const pos = b.no / n; const stage = pos < 0.25 ? 4 : pos < 0.45 ? 3 : pos < 0.6 ? 2 : pos < 0.75 ? 1 : 0;
        if (stage >= 1) await post("/robot/bundles/" + id + "/scan", { no: b.no, event: "on" });
        if (stage >= 2) await post("/robot/bundles/" + id + "/scan", { no: b.no, event: "off", perfects: b.qty - (b.no % 7 === 0 ? 2 : 0), rejects: b.no % 7 === 0 ? 2 : 0, reworks: b.no % 5 === 0 ? 1 + (b.no % 2) : 0, examiner: stage >= 3 ? "Checker" : "", packer: stage >= 4 ? "Packer" : "" });
      }
      if (n > 6) { await post("/robot/bundles/" + id + "/" + n + "/lost", { note: "Last seen at the finishing table" }, { allowFail: true }); await post("/robot/bundles/" + id + "/" + (n - 1) + "/split", { qty: 3 }, { allowFail: true }); }
      k++;
    }
    log(S, `     ${k} runs`);
  });
  await step(S, "minimum and maximum of cut work on the lines", async () => { for (const l of lines) await put("/robot/flow/limits/" + l.id, { min: 150, max: 600 }); });
}
