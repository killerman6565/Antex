import { formatSaDateTime } from "../lib/saTime.js";
import { Router, type IRouter } from "express";
import { rollsDb, historyDb, discrepanciesDb, receivingsDb, pricingDb, settingsDb } from "../lib/stores/index.js";
import { claimsDb } from "../lib/claimsDb.js";
import { jobsDb } from "../lib/jobsDb.js";
import { deliveriesDb } from "../lib/deliveriesDb.js";
import { getCatalogue } from "../lib/fabricCatalogue.js";
import { getLayout } from "./bins.js";

const router: IRouter = Router();

// One workbook with a sheet per kind of record, as a manual backup and for analysis.
// This includes protected history, prices and costs. The /export namespace is
// guarded by authoritative administrator authorization before this router mounts.
type Cell = string | number | null;
type Sheet = { name: string; rows: Cell[][] };

function n(v: any): number | null { const x = Number(v); return v === null || v === undefined || v === "" || isNaN(x) ? null : x; }
function t(v: any): string { return v === null || v === undefined ? "" : String(v); }
function yn(v: any): string { return v ? "Yes" : "No"; }
function dt(iso: any): string {
  if (!iso) return "";
  const d = new Date(String(iso));
  if (isNaN(d.getTime())) return String(iso);
  // South African time, as dd/mm/yyyy hh:mm.
  return formatSaDateTime(d).slice(0, 16).replace(",", "");
}

router.get("/export/all", async (_req, res): Promise<void> => {
  try {
    const [rolls, history, receivings, discs, prices, jobs, deliveries, claims, catalogue, layout] = await Promise.all([
      rollsDb.getAll(), historyDb.getAll(), receivingsDb.getAll(), discrepanciesDb.getAll(), pricingDb.getAll(),
      jobsDb.getAll(), deliveriesDb.getAll(), claimsDb.getAll(), getCatalogue(), getLayout(),
    ]);
    const [products, customers, thresholds, dispatchLog, contacts] = await Promise.all([
      settingsDb.get("products"), settingsDb.get("customers"), settingsDb.get("min-thresholds"), settingsDb.get("dispatch-log"), settingsDb.get("supplier-contacts"),
    ]);
    const priceMap: Record<string, any> = prices && typeof prices === "object" ? (prices as any) : {};
    const minMap: Record<string, any> = thresholds && typeof thresholds === "object" ? (thresholds as any) : {};
    const sheets: Sheet[] = [];

    sheets.push({ name: "Rolls", rows: [
      ["Roll ID", "Fabric", "Category", "Dye lot", "Shade", "Bin", "Received", "Length (m)", "Remaining (m)", "Supplier", "Customer", "PO", "Cost per m (R)", "Remnant", "Source roll", "Notes"],
      ...rolls.map((r: any) => [t(r.rollId), t(r.type), t(r.cat), t(r.colour), t(r.shade), t(r.storageLoc), t(r.date), n(r.len), n(r.remain), t(r.supplier), t(r.customer), t(r.po), n(r.cost), yn(r.isRemnant), t(r.sourceRoll), t(r.notes)]),
    ] });

    sheets.push({ name: "History", rows: [
      ["Date", "Roll ID", "Type", "Quantity (m)", "Balance (m)", "Operator", "Notes"],
      ...history.map((h: any) => [t(h.date), t(h.rollId), t(h.type), n(h.qty), n(h.balance), t(h.operator), t(h.notes)]),
    ] });

    sheets.push({ name: "Receivings", rows: [
      ["Date", "Supplier", "Delivery note", "PO", "Received by", "Customer", "Lines", "Discrepancies", "QC colour", "QC shade variation", "QC width", "QC packaging", "QC notes"],
      ...receivings.map((r: any) => [t(r.date), t(r.supplier), t(r.dn), t(r.po), t(r.receivedBy), t(r.customer), n(r.lineCount), n(r.discCount), t(r.qcColour), t(r.qcShade), t(r.qcWidth), t(r.qcPackaging), t(r.qcNotes)]),
    ] });

    sheets.push({ name: "Discrepancies", rows: [
      ["Date", "Roll ID", "Expected (m)", "Counted (m)", "Variance (m)", "Status", "Raised by", "Notes"],
      ...discs.map((d: any) => [t(d.date), t(d.rollId), n(d.expected), n(d.actual), n(d.variance), t(d.status), t(d.raisedBy), t(d.notes)]),
    ] });

    sheets.push({ name: "Jobs", rows: [
      ["Job", "Order", "Customer", "Product", "Delivery date", "Units required", "Status", "Theoretical (m)", "Planned (m)", "Issued (m)", "Planned excess (m)", "Excess decision", "Extra units", "Approved by", "Shading approved by", "Used (m)", "Returned (m)", "Unaccounted (m)", "Units cut", "Created", "Issued", "Closed"],
      ...jobs.map((j: any) => [t(j.jobNo), t(j.orderNo), t(j.customer), t(j.patternStyle), t(j.deliveryDate), n(j.unitsRequired), t(j.status), n(j.theoreticalMetres), n(j.plannedMetres), n(j.issuedMetres), n(j.plannedExcessMetres),
        t(j.excess && j.excess.decision), n(j.excess && j.excess.extraUnits), t(j.excess && j.excess.approvedBy), t(j.shadingApprovalBy), n(j.actualMetresUsed), n(j.reconciliation && j.reconciliation.returned), n(j.reconciliation && j.reconciliation.unaccounted), n(j.actualUnitsCut), dt(j.createdAt), dt(j.issuedAt), dt(j.closedAt)]),
    ] });

    const jobLines: Cell[][] = [["Job", "Order", "Line", "Fabric", "Role", "Rating (m per unit)", "Required (m)", "Marker length (m)", "Actual used (m)", "Rolls issued"]];
    for (const j of jobs) (j.lines || []).forEach((l: any, i: number) => jobLines.push([t(j.jobNo), t(j.orderNo), i + 1, t(l.type), t(l.role), n(l.rating), n(l.requiredMetres), n(l.markerLength), n(l.actualMetres), (l.issued || []).map((r: any) => r.rollId + " (" + r.metres + " m)").join("; ")]));
    sheets.push({ name: "Job lines", rows: jobLines });

    sheets.push({ name: "Deliveries", rows: [
      ["Ref", "Supplier", "Delivery note", "PO", "Expected date", "Customer", "Status", "Rolls expected", "Arrived", "Missing", "Extra rolls", "Received by", "Received", "Imported by", "Imported"],
      ...deliveries.map((d: any) => [t(d.ref), t(d.supplier), t(d.dn), t(d.po), t(d.expectedDate), t(d.customer), t(d.status), (d.rolls || []).length, (d.rolls || []).filter((r: any) => r.state === "ARRIVED").length, (d.rolls || []).filter((r: any) => r.state === "MISSING").length, (d.extras || []).length, t(d.receivedBy), dt(d.receivedAt), t(d.createdBy), dt(d.createdAt)]),
    ] });

    const dRolls: Cell[][] = [["Ref", "Supplier", "Delivery note", "No.", "Fabric", "Supplier roll", "Dye lot", "Expected (m)", "State", "Counted (m)", "Roll ID", "Bin", "Shade"]];
    for (const d of deliveries) for (const r of d.rolls || []) dRolls.push([t(d.ref), t(d.supplier), t(d.dn), n(r.idx), t(r.type), t(r.supplierRollNo), t(r.lot), n(r.metres), t(r.state), n(r.actualMetres), t(r.rollId), t(r.storageLoc), t(r.shade)]);
    for (const d of deliveries) for (const e of d.extras || []) dRolls.push([t(d.ref), t(d.supplier), t(d.dn), null, t(e.type), t(e.supplierRollNo), t(e.lot), null, "EXTRA", n(e.metres), t(e.rollId), t(e.storageLoc), t(e.shade)]);
    sheets.push({ name: "Delivery rolls", rows: dRolls });

    claims.sort((a: any, b: any) => (a.id ?? 0) - (b.id ?? 0));
    sheets.push({ name: "Claims", rows: [
      ["No.", "Date", "Supplier", "Type", "Sent by", "Issues", "Metres", "Value at cost (R)", "Subject"],
      ...claims.map((c: any) => [n(c.id), t(c.date), t(c.supplier), t(c.kind === "MONTHLY" ? "Monthly report" : "Claim"), t(c.channel), n(c.itemCount), n(c.metres), n(c.value), t(c.subject)]),
    ] });

    const prodList: any[] = Array.isArray(products) ? (products as any[]) : [];
    sheets.push({ name: "Products", rows: [
      ["Customer", "Product", "Fabric quality", "Fabric", "Rating (m per unit)", "Minimum stock", "Reorder quantity", "Per kanban box", "Current quantity", "Incoming"],
      ...prodList.map((p: any) => [t(p.customer), t(p.garmentType), t(p.quality), t(p.fabricType), n(p.yieldMetres), n(p.minStock), n(p.reorderQty), n(p.qtyPerKanban), n(p.currentQty), yn(p.incoming)]),
    ] });

    const cat: Cell[][] = [["Fabric quality", "Quality code", "Colour", "Colour code", "Category", "Customer", "Composition", "Supplier", "Archived"]];
    for (const q of catalogue) for (const c of q.colours || []) cat.push([t(q.quality), t(q.code), t(c.colour), t(c.code), t(q.cat), t(q.customer), t(q.composition), t(q.supplier), yn(q.archived || c.archived)]);
    sheets.push({ name: "Fabric catalogue", rows: cat });

    const fabricNames = Array.from(new Set<string>([...Object.keys(priceMap), ...Object.keys(minMap)])).sort();
    sheets.push({ name: "Prices and minimums", rows: [
      ["Fabric", "Price per m (R)", "Minimum stock (m)"],
      ...fabricNames.map((f) => [f, n(priceMap[f] && priceMap[f].price), n(minMap[f])]),
    ] });

    const dl: any[] = Array.isArray(dispatchLog) ? (dispatchLog as any[]) : [];
    sheets.push({ name: "Dispatch log", rows: [["Date", "Customer", "Product", "Quantity"], ...dl.map((e: any) => [t(e.date), t(e.customer), t(e.garmentType), n(e.qty)])] });

    const contactObj: Record<string, any> = contacts && typeof contacts === "object" ? (contacts as any) : {};
    sheets.push({ name: "Supplier contacts", rows: [["Supplier", "Contact", "Email", "WhatsApp"], ...Object.keys(contactObj).sort().map((s) => [s, t(contactObj[s].contact), t(contactObj[s].email), t(contactObj[s].whatsapp)])] });

    const custList: any[] = Array.isArray(customers) ? (customers as any[]) : [];
    sheets.push({ name: "Customers and bins", rows: [["Customers"], ...custList.map((c) => [t(c)]), [""], ["Bin layout"], ["Rows", layout.rows.join(", ")], ["Racks per row", layout.racks], ["Levels", layout.levels], ["Rolls per bin", layout.capacity]] });

    const about: Sheet = { name: "About", rows: [
      ["BMA MMS data export"],
      ["Created", dt(new Date().toISOString())],
      ["Contains prices and costs. Keep it confidential."],
      [""],
      ["Sheet", "Rows"],
      ...sheets.map((s) => [s.name, Math.max(0, s.rows.length - 1)]),
    ] };
    res.json({ generatedAt: new Date().toISOString(), sheets: [about, ...sheets] });
  } catch (e: any) { res.status(500).json({ error: e.message }); }
});

export default router;
