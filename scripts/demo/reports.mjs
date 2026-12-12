// Reports: a few saved views people would really keep (shared, so every user sees them). Runs last.
import { get, post, step, log } from "./lib.mjs";

const S = "reports";
const VIEWS = [
  { key: "job_master", name: "Open jobs by status", state: { filters: {}, groupBy: "status", sort: { key: "deliveryDate", dir: "asc" } } },
  { key: "ar_aged", name: "Late invoices, worst first", state: { filters: {}, groupBy: "name", sort: { key: "daysOverdue", dir: "desc" } } },
  { key: "stock_movements", name: "Receipts only", state: { filters: { kind: "GRV_IN" }, groupBy: "item", sort: { key: "at", dir: "desc" } } },
  { key: "lost_time_tree", name: "Lost time by line", state: { filters: {}, groupBy: "line", sort: { key: "minutes", dir: "desc" } } },
];

export async function seed() {
  if ((await get("/reports/views?key=job_master")).some((v) => v.name === VIEWS[0].name)) { log(S, "report views already seeded, skipping"); return; }
  await step(S, "shared saved views on the reports people keep coming back to", async () => { for (const v of VIEWS) await post("/reports/views", { ...v, shared: true, by: "Demo user" }); });
}
