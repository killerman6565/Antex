// Value chain map: jobs that were dispatched a while ago have been delivered, so someone confirms them (a few recent ones stay on the map as shipped, not yet delivered). Runs after fg and finance.
import { get, post, step, log } from "./lib.mjs";
import { STAFF } from "./cast.mjs";

const S = "chain";
export async function seed() {
  const m = await get("/chain/map", { allowFail: true });
  if (!m.ok) { log(S, "value chain not available, skipping"); return; }
  if (m.data.deliveredCount > 0) { log(S, "already seeded, skipping"); return; }
  const shipped = m.data.stages.find((s) => s.key === "shipped");
  await step(S, "confirm delivery of jobs shipped more than a week ago", async () => {
    let n = 0;
    for (const j of (shipped ? shipped.jobs : []).filter((x) => (x.ageDays ?? 0) >= 8)) { await post("/chain/delivered", { orderId: j.id, by: STAFF[1] }); n++; }
    log(S, `     ${n} confirmed delivered`);
  });
}
