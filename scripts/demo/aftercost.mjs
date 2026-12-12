// After-costing: puts the demo's line-days onto the jobs they were sewing (so a job has its own minutes), links a job to the costing proposal it was priced from, and
// freezes one after-costing snapshot. The cut sheets, trims issued, recuts, bills and invoices come from the earlier sections. Runs after finance. All names are fictional.
import { get, put, post, step, log, isoOffset } from "./lib.mjs";

const S = "aftercost";

export async function seed() {
  const jobs = await get("/om/orders");
  const boxer = jobs.find((o) => o.orderNo === "SS-26-1014"), golfer = jobs.find((o) => o.orderNo === "SS-26-1028");
  if (!boxer) { log(S, "the demo jobs are not there, skipping"); return; }
  const probe = await get(`/finance/aftercost/jobs/${boxer.id}`);
  if (probe.buckets.find((b) => b.bucket === "cmt" && b.captured)) { log(S, "after-costing already seeded, skipping"); return; }

  await step(S, "line-days put onto the jobs they sewed: the boxer line on the boxer job, the golfer line on the golfer job", async () => {
    const lines = ((await get("/robot/config")).lines || []);
    const want = new Map([["Boxer", boxer], ["Golfers", golfer]].filter(([, j]) => j));
    for (let d = 0; d <= 32; d++) {
      const day = isoOffset(-d);
      const runs = (await get(`/robot/ext/run?date=${day}`)).runs || {};
      for (const [lineId, r] of Object.entries(runs)) {
        const job = want.get(r.garment);
        if (!job || r.orderId) continue;
        await put("/robot/ext/run", { date: day, lineId, orderId: String(job.id), orderNo: job.orderNo, customer: job.client, style: job.styleName, garmentId: r.garmentId, garment: r.garment, smv: r.smv, operators: r.operators, minutes: r.minutes, efficiency: r.efficiency });
      }
    }
    void lines;
  });

  await step(S, "the golfer job linked to the costing proposal it was priced from", async () => {
    if (!golfer) return;
    const props = await get("/costing/proposals");
    const p = props.find((x) => /golfer/i.test(x.style) && x.customer === golfer.client);
    if (p) await put(`/finance/aftercost/jobs/${golfer.id}/proposal`, { proposalId: p.id });
  });

  await step(S, "a frozen snapshot of the boxer job's after-costing", async () => {
    await post(`/finance/aftercost/jobs/${boxer.id}/snapshot`, { note: "Job dispatched and invoiced", by: "Zanele Pillay" }, { allowFail: true });
  });
}
