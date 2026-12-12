// Line changes: a few recent changeovers on the demo lines (time lost, first bundle off, back to 70%), so the planner sees what a changeover
// costs per line and the prediction has a median to use. Runs after robot. Fictional.
import { get, post, step, log } from "./lib.mjs";

const S = "linechanges";

export async function seed() {
  const have = await get("/robot/line-changes");
  if (have.rows.length > 0) { log(S, "line changes already seeded, skipping"); return; }
  await step(S, "recent changeovers on the demo lines", async () => {
    const cfg = await get("/robot/config");
    const lines = (cfg.lines || []).filter((l) => l.demo || /^demo line/i.test(l.name));
    const orders = await get("/om/orders");
    const list = Array.isArray(orders) ? orders : orders.orders || [];
    if (!lines.length || list.length < 2) { log(S, "     no demo lines or jobs to change between"); return; }
    const today = new Date(Date.now() + 2 * 3600 * 1000);
    const day = (back) => { const d = new Date(today); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };
    const mins = [95, 70, 120, 85, 60, 105];
    let n = 0;
    for (let i = 0; i < lines.length; i++) {
      for (let k = 0; k < 3; k++) {
        const m = mins[(i * 3 + k) % mins.length];
        const startH = 8 + (k % 2);
        await post("/robot/line-changes", {
          lineId: lines[i].id, day: day(3 + k * 4 + i), fromOrderId: String(list[(i + k) % list.length].id), toOrderId: String(list[(i + k + 1) % list.length].id),
          actualStart: String(startH).padStart(2, "0") + ":00", firstBundleOff: String(startH + 1).padStart(2, "0") + ":30", reached70At: String(startH + 3).padStart(2, "0") + ":15", minutesLost: m,
          note: "Seed: changeover",
        });
        n++;
      }
    }
    log(S, `     ${n} changeovers on ${lines.length} lines`);
  });
}
