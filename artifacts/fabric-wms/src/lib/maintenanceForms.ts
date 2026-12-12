import { qrSvg } from "@/lib/qr";
import { labelSheetCss } from "@/lib/printKit";
import { openAndPrint } from "@/lib/orderForms";
import { code128Svg } from "@/lib/code128";
import { BRAND_NAME, LOGO_URL } from "@/lib/brand";

// Paper for maintenance: the breakdown report sheet (blank, to be filled at the line and captured afterwards, or printed from a record), the service checklist and the machine card.
const esc = (s: unknown) => String(s === undefined || s === null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const logo = () => '<img style="height:26px" src="' + esc(new URL(LOGO_URL, window.location.href).href) + '" onerror="this.style.display=\'none\'"/>';
const bars = (t: string) => { try { return code128Svg(t); } catch { return ""; } };
const stamp = (s?: string | null) => (s ? String(s).slice(0, 16).replace("T", " ") : "");
const CSS = "@page{size:A4 portrait;margin:12mm}*{box-sizing:border-box}body{font:11px/1.4 Arial,Helvetica,sans-serif;color:#000;margin:0}h1{font-size:17px;margin:3px 0}.top{display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:5px}.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px 20px;margin:10px 0}.k{font-size:9px;text-transform:uppercase;color:#444}.v{font-weight:600;border-bottom:1px solid #999;min-height:18px}.box{border:1px solid #000;min-height:70px;padding:4px;margin-top:4px}table{width:100%;border-collapse:collapse;margin-top:8px}th,td{border:1px solid #000;padding:4px 6px;text-align:left}th{background:#eee;font-size:9px;text-transform:uppercase}.sig{display:grid;grid-template-columns:1fr 1fr 1fr;gap:18px;margin-top:26px}.sig div{border-top:1px solid #000;padding-top:3px;font-size:10px}.bx{display:inline-block;width:12px;height:12px;border:1px solid #000;margin-right:6px;vertical-align:middle}";
const kv = (k: string, v: unknown) => '<div><div class="k">' + esc(k) + '</div><div class="v">' + esc(v) + "</div></div>";
const head = (title: string, code: string) => '<div class="top"><div>' + logo() + "<h1>" + esc(title) + "</h1><div>" + esc(BRAND_NAME) + '</div></div><div style="text-align:right">' + (code ? bars(code) + "<div>" + esc(code) + "</div>" : "") + "</div></div>";

export function printBreakdownReport(b?: any): boolean {
  const x = b || {};
  return openAndPrint("Machine breakdown report", CSS, head("Machine breakdown report", x.brNo || "") + '<div class="grid">' + kv("Line", x.lineName) + kv("Machine (asset number)", x.assetNo ? x.assetNo + " " + (x.typeName || "") : "") + kv("Operator", x.operator) + kv("Operators affected", "") + kv("Problem", x.reason) + kv("Time reported", stamp(x.reportedAt)) + kv("Mechanic", x.mechanic) + kv("Time fixed", stamp(x.fixedAt)) + "</div>" +
    '<div class="k">Problem, in the operator\'s words</div><div class="box">' + esc(x.comment) + '</div><div class="k" style="margin-top:8px">What the mechanic did</div><div class="box"></div><div class="sig"><div>Operator</div><div>Mechanic (signature)</div><div>Supervisor</div></div>');
}

export function printServiceChecklist(s: any): boolean {
  const rows = (s.checklist || []).map((c: string) => '<tr><td><span class="bx"></span>' + esc(c) + "</td><td></td></tr>").join("");
  return openAndPrint("Service checklist", CSS, head("Service checklist", s.assetNo) + '<div class="grid">' + kv("Service", s.service) + kv("Machine", s.assetNo + " " + (s.typeName || "")) + kv("Line", s.lineName) + kv("Due", s.nextDue) + "</div><table><thead><tr><th>Check</th><th>Finding if not OK</th></tr></thead><tbody>" + rows + "</tbody></table>" + '<div class="sig"><div>Done by</div><div>Date</div><div>Checked by</div></div>');
}

export function printMachineCard(m: any): boolean {
  const rows = (m.serviceList || []).slice(0, 12).map((v: any) => "<tr><td>" + esc(v.doneAt) + "</td><td>" + esc(v.schedule) + "</td><td>" + esc(v.by) + "</td><td>" + esc(v.notes) + "</td></tr>").join("");
  return openAndPrint("Machine card " + m.assetNo, CSS, head("Machine card", m.assetNo) + '<div class="grid">' + kv("Type", m.typeName) + kv("Serial", m.serial) + kv("Line", m.lineName || "not on a line") + kv("Status", m.status) + kv("Bought", m.purchasedAt) + kv("Breakdowns on record", m.breakdowns) + "</div><table><thead><tr><th>Serviced</th><th>Service</th><th>By</th><th>Notes</th></tr></thead><tbody>" + rows + "</tbody></table>");
}

/** Labels for machines: the asset number large with a QR code that opens the machine's page (logbook, report a fault, setup). Fifty by twenty-five millimetres each, sixty-four to an A4 sheet. */
export function printMachineLabels(machines: { assetNo: string; typeName: string; lineName?: string }[]): boolean {
  const base = window.location.origin + (import.meta.env.BASE_URL.replace(/\/$/, "") || "");
  const css = labelSheetCss("label-50x25") + " .lbl{display:flex;align-items:center;gap:1mm;padding:1mm;box-sizing:border-box;border:0.1mm dashed #ccc;overflow:hidden} .lbl svg{width:20mm;height:20mm;flex:none} .a{font:700 12pt Arial} .t{font:7pt Arial;color:#333}";
  const body = machines.map((m) => '<div class="lbl"><div>' + qrSvg(base + "/maintenance/machines/" + encodeURIComponent(m.assetNo), { quiet: 1 }) + '</div><div><div class="a">' + esc(m.assetNo) + '</div><div class="t">' + esc(m.typeName) + '</div><div class="t">' + esc(m.lineName || "") + "</div></div></div>").join("");
  return openAndPrint("Machine labels", css, '<div class="sheet">' + body + "</div>");
}
