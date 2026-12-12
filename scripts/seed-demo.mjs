#!/usr/bin/env node
/**
 * Fills the BMA demo with dummy data for every module, by calling the running API the way the screens do.
 * Everything here is fictional (see demo/cast.mjs). Dates are relative to today, so the demo always looks current.
 *
 * Run it once, on an empty demo database, with the API server up:
 *   node scripts/seed-demo.mjs                 (all sections)
 *   node scripts/seed-demo.mjs ref mms         (only these sections)
 * Point it elsewhere with API=http://localhost:8080 (the default).
 *
 * Sections run in this order because later ones read what earlier ones created:
 *   ref      Settings: customers, garment types, lines, machine types, operations, operators, absence reasons
 *   mms      Fabric stores: fabric types, deliveries, rolls, issues, jobs, discrepancies, quarantine (runs last, see ORDER)
 *   om       Order Management: orders at every stage, quality, scorecard
 *   robot    Production Robot: time studies, skills, plans, roll call, scores
 *   shifts    Extra shift patterns (Saturday overtime, night shift, two shifts) and a one-off Saturday (after robot)
 *   costing  Costing: settings and proposals
 *   plm      Styles: organisation lists, size scales, styles with BOMs, specs, samples, range plans, sizes on open jobs (needs om)
 *   stockops  RTV, adjustments (approved and waiting), a warehouse transfer, a sale of remnants (last)
 *   maintenance  Machines, service schedule, breakdowns closed by a mechanic (after quality)
 *   aftercost Jobs tied to line-days and proposals, one frozen snapshot (after finance)
 *   kiosk     Tablet stations for the demo lines, cutting, examining, packing and the gate (last)
 *   reports   Shared saved views on the reports (last)
 *   finance   Invoices out and in with matching, payments, CMT operations (after fg)
 *   fg        Product stock: SKUs, sales orders, receipts, picks, cartons, shipments, a return (after quality)
 *   quality   QMS demo records, defects on scanned bundles, measurements, AQL audits (after cutting)
 *   cutting   Cut sheets from job BOMs, fabric issued, lays, units cut, a closed cut sheet, recuts, bundles (after trims)
 *   trims     Trim lots, bins, requisitions from job BOMs, issues, a return and a stock take (after purchasing)
 *   purchasing  Vendors, purchase orders raised from job requirements, receipts, an ASN (runs after mms and plm)
 *   linechanges  Recent changeovers on the demo lines (needs robot and om)

 *   bulletin  Operation bulletins for the styles (needs plm and robot)
 *   cp       Critical path: implied dates for the new steps, assignments, a category template (needs om and plm)
 *   latereasons  A reason on most late steps, an owner and plan on some (needs om and cp)
 *   planboard  Tidies the planning board: running orders tied to real progress, next orders lined up, one job ready to sew, one on the cutting table (runs last)
 *   bundleprogress  Bundle runs on the three running orders, scanned part-way through the stages (after planboard)
 *   sales    Sales: customer terms and ship-to, lost reasons, price lists (needs costing and plm)
 * A failed step is logged and the run carries on, so one problem does not lose the rest.
 */
import { API, get, log } from "./demo/lib.mjs";

const ORDER = ["ref", "om", "robot", "shifts", "plm", "bulletin", "costing", "sales", "cp", "latereasons", "linechanges", "mms", "purchasing", "trims", "cutting", "quality", "maintenance", "assetcare", "flow", "qualityloop", "daily", "sop", "stockops", "fg", "finance", "aftercost", "reports", "kiosk", "portal", "workforce", "safety", "utilities", "chain", "backup", "planboard", "bundleprogress"]; // mms last: once the stores hold products, Settings adopts the stores default garment names
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ORDER;

async function main() {
  log("demo", `API ${API}`);
  const health = await get("/healthz", { allowFail: true });
  if (!health.ok) { console.error(`The API at ${API} is not answering (${health.status}). Start the API server first.`); process.exit(1); }
  for (const name of ORDER.filter((n) => wanted.includes(n))) {
    log("demo", `--- ${name} ---`);
    // The daily facts (job_facts, kpi_daily, bundle_day) are worked out at start-up and every night. A section that reads "what needs attention" needs them current, so they are refreshed before each section after the jobs exist.
    if (!["ref", "om"].includes(name)) await fetch(`${API}/api/mgmt/facts/refresh`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }).catch(() => undefined);
    try {
      const mod = await import(`./demo/${name}.mjs`);
      await mod.seed();
    } catch (e) {
      log(name, `SECTION FAILED: ${e.stack || e.message}`);
    }
  }
  log("demo", "finished. Search the output above for FAIL lines.");
}
main();
