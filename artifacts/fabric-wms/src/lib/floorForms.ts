import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// The paper that was still missing from the register: roll call, end of shift, downtime log, line change, critical path, sample request, seal card, put-away slip, materials
// picking list, non-conformance form and pro forma invoice. Each is made from the record when it is given one and is a blank sheet (with the right headings and the factory's own
// lists of reasons) when it is not. Every sheet has a barcode that opens the record, and a capture-from-paper screen that writes the same fields back (see lib/paperRegister.ts).
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const day = (s?: string | null) => { const m = String(s || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || ""); };
const money = (n: number | null | undefined) => (n === null || n === undefined ? "" : "R " + n.toLocaleString("en-ZA", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const logo = () => '<img style="height:24px" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const bars = (t: string) => { try { return code128Svg(t, { height: 34 }); } catch { return ""; } };
const CSS = "@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font:11px/1.4 Arial,Helvetica,sans-serif;color:#000;margin:0}h1{font-size:17px;margin:3px 0}.top{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:5px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 20px;margin:10px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:18px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:4px 6px;text-align:left;height:22px}th{background:#eee;font-size:9px;text-transform:uppercase;height:auto}td.n,th.n{text-align:right}.box{border:1px solid #000;min-height:70px;padding:4px;margin-top:4px}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:28px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}.bx{display:inline-block;width:12px;height:12px;border:1px solid #000;margin-right:5px;vertical-align:middle}.tot td{font-weight:700;background:#f4f4f4}.note{margin-top:10px;font-size:10px;color:#333}";
const head = (title: string, code: string) => '<div class="top"><div>' + logo() + "<h1>" + esc(title) + "</h1><div>" + esc(BRAND_NAME) + '</div></div><div style="text-align:right">' + (code ? bars(code) + "<div>" + esc(code) + "</div>" : "") + "</div></div>";
const kv = (k: string, v: unknown) => '<div><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div></div>";
const th = (cols: [string, boolean?][]) => "<thead><tr>" + cols.map(([c, n]) => "<th" + (n ? ' class="n"' : "") + ">" + esc(c) + "</th>").join("") + "</tr></thead>";
const blanks = (cells: number, rows: number) => Array.from({ length: rows }, () => "<tr>" + "<td></td>".repeat(cells) + "</tr>").join("");
const checks = (list: string[]) => list.map((r) => '<span style="display:inline-block;width:32%;margin:2px 0"><span class="bx"></span>' + esc(r) + "</span>").join("");

// Roll call: every operator by line with the choices to tick. Captured on People, Roll call.
export function printRollCallSheet(d: { date?: string; lines?: { name: string; operators: { name: string }[] }[]; reasons?: string[] } = {}): boolean {
  const lines = d.lines && d.lines.length ? d.lines : [{ name: "Line", operators: [] }];
  const body = lines.map((l) => "<h2 style='font-size:12px;margin:10px 0 0'>" + esc(l.name) + "</h2><table>" + th([["Operator"], ["Present"], ["Late (minutes missed)"], ["Absent"], ["Leave"], ["Training"], ["Moved to"], ["Reason"]]) + "<tbody>" + (l.operators.length ? l.operators.map((o) => "<tr><td>" + esc(o.name) + '</td><td><span class="bx"></span></td><td></td><td><span class="bx"></span></td><td><span class="bx"></span></td><td><span class="bx"></span></td><td></td><td></td></tr>').join("") : blanks(8, 8)) + "</tbody></table>").join("");
  return openAndPrint("Roll call", CSS, head("Roll call", "ROLLCALL-" + (d.date || "")) + '<div class="grid">' + kv("Date", day(d.date)) + kv("Taken by", "") + "</div>" + body + (d.reasons && d.reasons.length ? '<div class="note">Reasons for absence: ' + esc(d.reasons.join(", ")) + "</div>" : "") + '<div class="sig"><div>Supervisor</div><div>Checked by (HR)</div><div>Date</div></div>');
}

// End of shift: the day's hours, the lost time by reason (minutes and people affected), quality and the supervisor's signature. Captured on Production, End of shift.
export function printEndOfShiftSheet(d: { date?: string; line?: string; slots?: { label: string; minutes?: number }[]; lostReasons?: string[]; defectNames?: string[] } = {}): boolean {
  const slots = d.slots && d.slots.length ? d.slots : Array.from({ length: 9 }, (_, i) => ({ label: String(7 + i).padStart(2, "0") + ":00", minutes: 60 }));
  const lost = d.lostReasons && d.lostReasons.length ? d.lostReasons : ["Waiting for work", "Machine breakdown", "Style changeover", "Power failure", "Training"];
  return openAndPrint("End of shift", CSS, head("End of shift", "EOS-" + (d.line || "") + "-" + (d.date || "")) + '<div class="grid">' + kv("Line", d.line) + kv("Date", day(d.date)) + kv("Style and job", "") + kv("Operators at work", "") + "</div>" +
    "<table>" + th([["Hour"], ["Minutes", true], ["Units made", true], ["Why under target"]]) + "<tbody>" + slots.map((s) => "<tr><td>" + esc(s.label) + '</td><td class="n">' + esc(s.minutes ?? 60) + "</td><td></td><td></td></tr>").join("") + '<tr class="tot"><td>Total</td><td></td><td></td><td></td></tr></tbody></table>' +
    "<table>" + th([["Lost time reason"], ["Minutes", true], ["Operators affected", true]]) + "<tbody>" + lost.map((r) => "<tr><td>" + esc(r) + "</td><td></td><td></td></tr>").join("") + "</tbody></table>" +
    "<table>" + th([["Quality"], ["Count", true]]) + "<tbody><tr><td>Garments checked</td><td></td></tr><tr><td>Rejected</td><td></td></tr><tr><td>Reworked</td><td></td></tr>" + (d.defectNames || []).slice(0, 8).map((n) => "<tr><td>" + esc(n) + "</td><td></td></tr>").join("") + "</tbody></table>" + '<div class="sig"><div>Supervisor</div><div>Quality</div><div>Date</div></div>');
}

// Downtime log: every stoppage with start, stop, reason and the people affected; a machine that broke down is also reported on the breakdown report.
export function printDowntimeLog(d: { date?: string; line?: string; reasons?: string[] } = {}): boolean {
  return openAndPrint("Downtime log", CSS, head("Downtime log", "DT-" + (d.line || "") + "-" + (d.date || "")) + '<div class="grid">' + kv("Line", d.line) + kv("Date", day(d.date)) + "</div>" +
    "<table>" + th([["Started"], ["Stopped"], ["Minutes", true], ["Reason"], ["Operators affected", true], ["Machine (asset no)"], ["Note"]]) + "<tbody>" + blanks(7, 14) + "</tbody></table>" +
    (d.reasons && d.reasons.length ? '<div class="note"><b>Reasons:</b><br/>' + checks(d.reasons) + "</div>" : "") + '<div class="sig"><div>Operator</div><div>Supervisor</div><div>Date</div></div>');
}

// Line change: one style off, the next on, with the times that show how long it took to reach full speed.
export function printLineChangeSheet(d: { date?: string; line?: string; fromJob?: string; toJob?: string; reasons?: string[] } = {}): boolean {
  return openAndPrint("Line change", CSS, head("Line change", "LC-" + (d.line || "") + "-" + (d.date || "")) + '<div class="grid">' + kv("Line", d.line) + kv("Date", day(d.date)) + kv("From job", d.fromJob) + kv("To job", d.toJob) + kv("Planned start", "") + kv("Actual start", "") + kv("First bundle off", "") + kv("Reached 70% of target at", "") + kv("Minutes lost", "") + kv("Operators affected", "") + "</div>" +
    '<div class="k">Reason</div><div class="box" style="min-height:40px">' + checks(d.reasons && d.reasons.length ? d.reasons : ["Style change", "Waiting for trims", "Waiting for fabric", "Machine set-up", "Training on the new style"]) + '</div><div class="k" style="margin-top:8px">Note</div><div class="box"></div><div class="sig"><div>Supervisor</div><div>Planner</div><div>Date</div></div>');
}

// Critical path: the job's steps with their target, actual date, and who owns each.
export function printCriticalPathSheet(d: { job?: { orderNo?: string; customer?: string; style?: string; delivery?: string }; steps?: { name: string; target?: string; actual?: string; owner?: string }[] } = {}): boolean {
  const j = d.job || {}; const steps = d.steps && d.steps.length ? d.steps : [];
  return openAndPrint("Critical path " + (j.orderNo || ""), CSS, head("Critical path", "CP-" + (j.orderNo || "")) + '<div class="grid">' + kv("Job", j.orderNo) + kv("Customer", j.customer) + kv("Style", j.style) + kv("Delivery date", day(j.delivery)) + "</div>" +
    "<table>" + th([["Step"], ["Target"], ["Done on"], ["Owner"], ["Late reason"], ["Signed"]]) + "<tbody>" + (steps.length ? steps.map((s) => "<tr><td>" + esc(s.name) + "</td><td>" + esc(day(s.target)) + "</td><td>" + esc(day(s.actual)) + "</td><td>" + esc(s.owner) + "</td><td></td><td></td></tr>").join("") : blanks(6, 24)) + "</tbody></table>");
}

export function printSampleRequest(d: { style?: string; customer?: string; colour?: string; sampleType?: string; qty?: number | string; due?: string; sizes?: string; notes?: string } = {}): boolean {
  return openAndPrint("Sample request", CSS, head("Sample request", "SR-" + (d.style || "")) + '<div class="grid">' + kv("Style", d.style) + kv("Customer", d.customer) + kv("Colour", d.colour) + kv("Sample type", d.sampleType) + kv("Sizes", d.sizes) + kv("Quantity", d.qty) + kv("Needed by", day(d.due)) + kv("Pattern maker", "") + "</div>" +
    '<div class="k">Instructions and changes since the last sample</div><div class="box">' + esc(d.notes) + '</div><div class="k" style="margin-top:8px">Fabric and trims to use</div><div class="box"></div><div class="sig"><div>Requested by</div><div>Sample room</div><div>Received on</div></div>');
}

export function printSealCard(d: { style?: string; customer?: string; colour?: string; season?: string; sealedOn?: string } = {}): boolean {
  return openAndPrint("Seal card", CSS, head("Seal card: the approved sample", "SEAL-" + (d.style || "")) + '<div class="grid">' + kv("Style", d.style) + kv("Customer", d.customer) + kv("Colour", d.colour) + kv("Season", d.season) + kv("Sealed on", day(d.sealedOn)) + kv("Seal number", "") + "</div>" +
    '<div class="k">What was approved (fit, fabric, colour, trims, wash, labels)</div><div class="box" style="min-height:120px"></div><div class="k" style="margin-top:8px">Changes to make before bulk</div><div class="box"></div><div style="margin-top:14px"><span class="bx"></span>Fit approved <span class="bx" style="margin-left:18px"></span>Colour approved <span class="bx" style="margin-left:18px"></span>Trims approved <span class="bx" style="margin-left:18px"></span>Pattern graded</div><div class="sig"><div>Customer approval</div><div>Technical (sealed by)</div><div>Date</div></div>');
}

export function printPutAwaySlip(d: { grnNo?: string; vendor?: string; lines?: { item: string; lot?: string; qty?: number; uom?: string; location?: string }[] } = {}): boolean {
  const lines = d.lines && d.lines.length ? d.lines : [];
  return openAndPrint("Put-away " + (d.grnNo || ""), CSS.replace("A4 portrait", "A5 portrait"), head("Put-away slip", d.grnNo || "") + '<div class="grid">' + kv("Goods received note", d.grnNo) + kv("Supplier", d.vendor) + "</div>" + "<table>" + th([["Item"], ["Lot or roll"], ["Qty", true], ["Unit"], ["Put away in bin"], ["Done"]]) + "<tbody>" + (lines.length ? lines.map((l) => "<tr><td>" + esc(l.item) + "</td><td>" + esc(l.lot) + '</td><td class="n">' + esc(l.qty) + "</td><td>" + esc(l.uom) + "</td><td>" + esc(l.location) + '</td><td><span class="bx"></span></td></tr>').join("") : blanks(6, 12)) + '</tbody></table><div class="sig"><div>Stores</div><div>Checked by</div><div>Date</div></div>', { twoUp: true });
}

export function printMaterialPickList(d: { reqNo?: string; job?: string; lines?: { item: string; code?: string; location?: string; qty?: number; uom?: string }[] } = {}): boolean {
  const lines = (d.lines || []).slice().sort((a, b) => String(a.location || "").localeCompare(String(b.location || "")));
  return openAndPrint("Picking list " + (d.reqNo || ""), CSS, head("Materials picking list", d.reqNo || "") + '<div class="grid">' + kv("Requisition", d.reqNo) + kv("Job", d.job) + "</div>" + "<table>" + th([["Bin"], ["Code"], ["Item"], ["Qty to pick", true], ["Unit"], ["Picked", true], ["Done"]]) + "<tbody>" + (lines.length ? lines.map((l) => "<tr><td><b>" + esc(l.location) + "</b></td><td>" + esc(l.code) + "</td><td>" + esc(l.item) + '</td><td class="n">' + esc(l.qty) + "</td><td>" + esc(l.uom) + '</td><td></td><td><span class="bx"></span></td></tr>').join("") : blanks(7, 12)) + '</tbody></table><div class="sig"><div>Picked by</div><div>Checked by</div><div>Date</div></div>', { twoUp: true });
}

// Non-conformance: the problem, the five whys, the fix and who signs it off.
export function printNcForm(d: { ncNo?: string; orderNo?: string; client?: string; problem?: string; stage?: string; qty?: number | string; owner?: string; due?: string; rootCause?: string; solution?: string } = {}): boolean {
  return openAndPrint("Non-conformance", CSS, head("Non-conformance report", d.ncNo ? "NC-" + d.ncNo : "NC") + '<div class="grid">' + kv("Job", d.orderNo) + kv("Customer", d.client) + kv("Found at", d.stage) + kv("Garments affected", d.qty) + kv("Owner", d.owner) + kv("Due", day(d.due)) + "</div>" +
    '<div class="k">What is wrong</div><div class="box">' + esc(d.problem) + "</div>" + [1, 2, 3, 4, 5].map((n) => '<div class="k" style="margin-top:6px">Why ' + n + '?</div><div class="box" style="min-height:26px">' + (n === 1 ? "" : "") + "</div>").join("") + '<div class="k" style="margin-top:6px">Root cause</div><div class="box" style="min-height:40px">' + esc(d.rootCause) + '</div><div class="k" style="margin-top:6px">Corrective action</div><div class="box" style="min-height:50px">' + esc(d.solution) + '</div><div class="sig"><div>Raised by</div><div>Owner</div><div>Verified by (quality)</div></div>');
}

// Pro forma: what the customer would be invoiced, before anything has shipped. It is not a tax invoice.
export function printProForma(o: { soNo?: string; customerName?: string; customerPo?: string; vatNo?: string; requiredBy?: string; lines?: { customerSku?: string; skuCode?: string; style?: string; colour?: string; size?: string; qtyOrdered?: number; unitPrice?: number; lineTotal?: number }[]; goods?: number; vat?: number; total?: number } = {}): boolean {
  const rows = (o.lines || []).map((l) => "<tr><td>" + esc(l.customerSku || l.skuCode) + "</td><td>" + esc([l.style, l.colour, l.size].filter(Boolean).join(" ")) + '</td><td class="n">' + esc(l.qtyOrdered) + '</td><td class="n">' + money(l.unitPrice) + '</td><td class="n">' + money(l.lineTotal) + "</td></tr>").join("");
  return openAndPrint("Pro forma " + (o.soNo || ""), CSS, head("Pro forma invoice", o.soNo || "") + '<div class="grid">' + kv("Customer", o.customerName) + kv("Customer VAT no", o.vatNo) + kv("Customer PO", o.customerPo) + kv("Delivery by", day(o.requiredBy)) + "</div><table>" + th([["Item"], ["Description"], ["Qty", true], ["Price", true], ["Total", true]]) + "<tbody>" + (rows || blanks(5, 8)) + '<tr class="tot"><td colspan="4">Goods</td><td class="n">' + money(o.goods) + '</td></tr><tr class="tot"><td colspan="4">VAT 15%</td><td class="n">' + money(o.vat) + '</td></tr><tr class="tot"><td colspan="4">Total to pay</td><td class="n">' + money(o.total) + '</td></tr></tbody></table><div class="note"><b>This is a pro forma invoice, not a tax invoice.</b> A tax invoice follows when the goods are shipped.</div>');
}
